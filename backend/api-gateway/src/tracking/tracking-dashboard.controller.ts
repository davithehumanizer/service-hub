import {
  Controller,
  Get,
  Headers,
  Inject,
  Logger,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { firstValueFrom } from 'rxjs';
import { FlexibleAuthGuard } from 'src/auth/flexible-auth.guard';
import { PermissionsGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permission.decorator';
import { DeviceModelResolver } from 'src/devices/device-model-resolver.service';
import { DeviceModelDto } from 'src/devices/dto/device-model.dto';
import { Actor, ActorResolver } from 'src/organizations/actor';
import { callService, localeOf, NOT_SIGNED_IN, User } from './tracking-rpc';
import { DashboardDto, DashboardQueryDto, MonthFiguresDto } from './dto/dashboard.dto';

type Entry = {
  code: string;
  modelId: number | null;
  nickname: string | null;
  type: string;
  occurredAt: string;
  createdAt: Date;
  description: string | null;
  data: { from?: string | null; to?: string } | null;
  authorUserId: number;
  held: boolean;
};

type Stored = {
  space: string;
  byStatus: Record<string, number>;
  recent: Entry[];
  organization: {
    month: Omit<MonthFiguresDto, 'active'>;
    timeToSale: { averageDays: number | null; devices: number };
    stale: {
      items: {
        code: string;
        modelId: number | null;
        nickname: string | null;
        status: string;
        statusChangedAt: Date;
      }[];
      total: number;
    };
    impact: { since: string; repairedModelIds: (number | null)[]; partsReused: number };
  } | null;
};

type Member = {
  userId: number;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
};

const INACTIVE = ['left', 'recycled'];

/**
 * A space's dashboard (docs/device-tracking.md §6.7): ownership-service
 * counts, the catalogue names the devices, user-management the members who
 * entered what, and the Fixometer reference data turns repairs into CO2e.
 */
@ApiTags('Device tracking')
@Controller('tracking/dashboard')
@UseGuards(FlexibleAuthGuard, PermissionsGuard)
export class TrackingDashboardController {
  private readonly logger = new Logger(TrackingDashboardController.name);
  /** CO2e avoided per category, null without a factor: reference data, kept. */
  private readonly factors = new Map<string, number | null>();

  constructor(
    @Inject('OWNERSHIP_SERVICE') private readonly ownership: ClientProxy,
    @Inject('USER_SERVICE') private readonly users: ClientProxy,
    @Inject('EXTERNAL_ADAPTERS_SERVICE') private readonly adapters: ClientProxy,
    private readonly resolver: DeviceModelResolver,
    private readonly actors: ActorResolver,
  ) {}

  @Permissions('tracking.use')
  @Get()
  @ApiOperation({
    summary: "One of the signed-in user's spaces at a glance",
    description:
      "A person's devices by status and latest interventions. An organization's also get the last 30 days in figures, the average time to sale, the devices waiting more than 14 days, and its impact since `since`: devices repaired, CO2e avoided and parts reused. Archived devices count no more.",
  })
  @ApiResponse({ status: 200, type: DashboardDto })
  @ApiResponse({ status: 400, description: 'A day that is none, or to come.' })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({
    status: 403,
    description: 'NOT_IN_AN_ORGANIZATION, for the organization space.',
  })
  async dashboard(
    @Request() req: User,
    @Query() query: DashboardQueryDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<DashboardDto> {
    const actor = await this.actors.of(req);
    const stored = await callService<Stored>(this.logger, this.ownership, 'tracking_dashboard', {
      actor,
      space: query.space,
      since: query.since,
    });
    const org = stored.organization;
    const ids = [
      ...stored.recent.map((e) => e.modelId),
      ...(org?.stale.items.map((d) => d.modelId) ?? []),
      ...(org?.impact.repairedModelIds ?? []),
    ].filter((id): id is number => id != null);
    const models = await this.resolver.models([...new Set(ids)], localeOf(acceptLanguage));
    const byId = new Map(models.map((m) => [m.id, m]));
    const named = (id: number | null) => {
      const model = id == null ? undefined : byId.get(id);
      return model ? `${model.brand} ${model.name}`.trim() : null;
    };
    const [authors, co2] = await Promise.all([
      org && stored.recent.length ? this.authors(actor) : new Map<number, string>(),
      org ? this.co2(org.impact.repairedModelIds, byId) : { co2Kg: null, estimatedOn: 0 },
    ]);
    return {
      space: stored.space,
      byStatus: stored.byStatus,
      recent: stored.recent.map((e) => ({
        code: e.code,
        device: named(e.modelId),
        nickname: e.nickname,
        type: e.type,
        occurredAt: e.occurredAt,
        createdAt: e.createdAt,
        description: e.description,
        status:
          e.type === 'status_changed' && e.data?.to
            ? { from: e.data.from ?? null, to: e.data.to }
            : null,
        author: org ? (authors.get(e.authorUserId) ?? null) : null,
        held: e.held,
      })),
      organization: org && {
        month: {
          active: Object.entries(stored.byStatus)
            .filter(([status]) => !INACTIVE.includes(status))
            .reduce((sum, [, count]) => sum + count, 0),
          ...org.month,
        },
        timeToSale: org.timeToSale,
        stale: {
          items: org.stale.items.map((d) => ({
            code: d.code,
            device: named(d.modelId),
            nickname: d.nickname,
            status: d.status,
            since: d.statusChangedAt,
          })),
          total: org.stale.total,
        },
        impact: {
          since: org.impact.since,
          repaired: org.impact.repairedModelIds.length,
          ...co2,
          partsReused: org.impact.partsReused,
        },
      },
    };
  }

  /** Its members' names, as its members page gives them; a former member's entry shows none. */
  private async authors(actor: Actor): Promise<Map<number, string>> {
    try {
      const members = await firstValueFrom(
        this.users.send<Member[]>(
          { cmd: 'organization_members' },
          { organizationId: actor.organizationId, userId: actor.userId },
        ),
      );
      return new Map(
        members.map((m) => [
          m.userId,
          [m.firstName, m.lastName].filter(Boolean).join(' ') || m.email || `#${m.userId}`,
        ]),
      );
    } catch (error) {
      this.logger.warn(`No members' names: ${error?.message}`);
      return new Map();
    }
  }

  /**
   * CO2e avoided by the repaired devices, each counted with the first of its
   * categories that has a factor. A device without one is left out, and the
   * answer says on how many the figure rests: never a zero for "unknown".
   */
  private async co2(
    modelIds: (number | null)[],
    models: Map<number, DeviceModelDto>,
  ): Promise<{ co2Kg: number | null; estimatedOn: number }> {
    let kg = 0;
    let estimatedOn = 0;
    for (const id of modelIds) {
      const categories = (id != null && models.get(id)?.categories) || [];
      for (const category of categories) {
        const factor = await this.factor(category.canonicalName);
        if (factor != null) {
          kg += factor;
          estimatedOn += 1;
          break;
        }
      }
    }
    return { co2Kg: estimatedOn ? Math.round(kg * 10) / 10 : null, estimatedOn };
  }

  private async factor(category: string): Promise<number | null> {
    if (this.factors.has(category)) return this.factors.get(category) ?? null;
    try {
      const impact = await firstValueFrom(
        this.adapters.send<{ co2: number } | null>(
          { cmd: 'fetch-impact-metrics' },
          { deviceType: category },
        ),
      );
      const co2 = typeof impact?.co2 === 'number' ? impact.co2 : null;
      this.factors.set(category, co2);
      return co2;
    } catch (error) {
      // Not kept: the next call asks again.
      this.logger.warn(`No CO2e factor for ${category}: ${error?.message}`);
      return null;
    }
  }
}
