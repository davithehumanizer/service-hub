import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { User } from 'src/users/user.entity';
import { UserService } from 'src/users/user.service';
import { Organization } from './organization.entity';
import { OrganizationMember } from './organization-member.entity';
import {
  ORGANIZATION_TYPES,
  OrganizationRequest,
  OrganizationType,
  RequestStatus,
} from './organization-request.entity';
import {
  ORGANIZATION_CODE,
  PERSONAL_CODE,
  clashOn,
} from './organizations.service';
import {
  organizationRequestEmail,
  requestApprovedEmail,
  requestRejectedEmail,
} from './organization-request-email';

export type CodeStatus = 'available' | 'invalid' | 'taken' | 'requested';

/** Why a code cannot be asked for, as the page words it. */
const REFUSAL: Record<Exclude<CodeStatus, 'available'>, () => Error> = {
  invalid: () => new BadRequestException('ORGANIZATION_CODE_INVALID'),
  taken: () => new ConflictException('ORGANIZATION_CODE_TAKEN'),
  requested: () => new ConflictException('ORGANIZATION_CODE_REQUESTED'),
};

export interface RequestInput {
  name: string;
  code: string;
  type: OrganizationType;
  city: string;
  website?: string | null;
  vatNumber?: string | null;
  message?: string | null;
}

export interface RequestView {
  id: string;
  name: string;
  code: string;
  type: OrganizationType;
  city: string;
  website: string | null;
  vatNumber: string | null;
  message: string | null;
  status: RequestStatus;
  reason: string | null;
  createdAt: Date;
  decidedAt: Date | null;
}

/** What a repairer's profile already says, to fill the form with. */
export type Prefill = Pick<
  RequestView,
  'name' | 'city' | 'website' | 'vatNumber' | 'type'
>;

const codeOf = (code: string) => (code ?? '').trim().toUpperCase();
const optional = (value?: string | null) => value?.trim() || null;

/**
 * Requests for an organization (docs/device-tracking.md §6.16): any account
 * in none may ask, every administrator is told, and one of them creates the
 * organization, its author as manager, or refuses it.
 */
@Injectable()
export class OrganizationRequestsService {
  private readonly logger = new Logger(OrganizationRequestsService.name);

  constructor(
    @InjectRepository(OrganizationRequest)
    private readonly requests: Repository<OrganizationRequest>,
    @InjectRepository(Organization)
    private readonly organizations: Repository<Organization>,
    @InjectRepository(OrganizationMember)
    private readonly members: Repository<OrganizationMember>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly userService: UserService,
    private readonly config: ConfigService,
  ) {}

  /** Free, or why not: codes are public already, on passports and labels. */
  async codeStatus(rawCode: string, exceptRequestId?: string): Promise<CodeStatus> {
    const code = codeOf(rawCode);
    if (!ORGANIZATION_CODE.test(code) || code === PERSONAL_CODE) return 'invalid';
    if (await this.organizations.findOne({ where: { code } })) return 'taken';
    const requested = await this.requests.findOne({
      where: { code, status: 'pending' },
    });
    return requested && requested.id !== exceptRequestId ? 'requested' : 'available';
  }

  /** One's pending request, or the last one refused; and what to fill a new one with. */
  async mine(userId: number): Promise<{ request: RequestView | null; prefill: Prefill | null }> {
    const [request, user] = await Promise.all([
      this.requests.findOne({
        where: { userId, status: In(['pending', 'rejected']) },
        order: { createdAt: 'DESC' },
      }),
      this.users.findOne({
        where: { id: userId },
        relations: { repairerProfile: true },
      }),
    ]);
    const profile = user?.repairerProfile;
    return {
      request: request ? this.viewOf(request) : null,
      prefill: profile
        ? {
            name: profile.businessName ?? '',
            city: profile.city ?? '',
            website: profile.website ?? null,
            vatNumber: profile.vatNumber ?? null,
            type: 'repair_workshop',
          }
        : null,
    };
  }

  async submit(userId: number, input: RequestInput): Promise<RequestView> {
    const name = input.name?.trim();
    const city = input.city?.trim();
    const code = codeOf(input.code);
    if (!name) throw new BadRequestException('ORGANIZATION_NAME_REQUIRED');
    if (!city) throw new BadRequestException('ORGANIZATION_CITY_REQUIRED');
    if (!ORGANIZATION_TYPES.includes(input.type)) {
      throw new BadRequestException('ORGANIZATION_TYPE_INVALID');
    }
    if (await this.members.findOne({ where: { userId } })) {
      throw new ConflictException('ALREADY_IN_AN_ORGANIZATION');
    }
    if (await this.requests.findOne({ where: { userId, status: 'pending' } })) {
      throw new ConflictException('REQUEST_ALREADY_PENDING');
    }
    const status = await this.codeStatus(code);
    if (status !== 'available') throw REFUSAL[status]();

    let saved: OrganizationRequest;
    try {
      saved = await this.requests.save(
        this.requests.create({
          userId,
          name,
          code,
          type: input.type,
          city,
          website: optional(input.website),
          vatNumber: optional(input.vatNumber),
          message: optional(input.message),
          status: 'pending',
        }),
      );
    } catch (error) {
      // Two requests sent at once: the indexes decide.
      if (clashOn(error, 'IDX_organization_requests_pending_user')) {
        throw new ConflictException('REQUEST_ALREADY_PENDING');
      }
      if (clashOn(error, 'IDX_organization_requests_pending_code')) {
        throw new ConflictException('ORGANIZATION_CODE_REQUESTED');
      }
      throw error;
    }
    await this.tellAdministrators(saved);
    return this.viewOf(saved);
  }

  /** What waits, oldest first, with who asked. */
  async pending() {
    const waiting = await this.requests.find({
      where: { status: 'pending' },
      relations: { user: { profile: true } },
      order: { createdAt: 'ASC' },
    });
    return waiting.map((request) => ({
      ...this.viewOf(request),
      requester: {
        userId: request.userId,
        email: request.user?.email ?? null,
        name: this.nameOf(request.user) ?? null,
      },
    }));
  }

  /**
   * Creates the organization, its author as manager, in one transaction.
   * The name and the code may be corrected first; the code stays for life.
   */
  async approve(
    requestId: string,
    decidedByUserId: number,
    corrected: { name?: string; code?: string } = {},
  ) {
    const request = await this.waiting(requestId);
    const name = (corrected.name ?? request.name).trim();
    const code = codeOf(corrected.code ?? request.code);
    if (!name) throw new BadRequestException('ORGANIZATION_NAME_REQUIRED');
    const status = await this.codeStatus(code, request.id);
    if (status !== 'available') throw REFUSAL[status]();
    if (await this.members.findOne({ where: { userId: request.userId } })) {
      throw new ConflictException('ALREADY_IN_AN_ORGANIZATION');
    }

    let organization: Organization;
    try {
      organization = await this.requests.manager.transaction(async (manager) => {
        const created = await manager.save(manager.create(Organization, { name, code }));
        await manager.save(
          manager.create(OrganizationMember, {
            organizationId: created.id,
            userId: request.userId,
            role: 'manager',
          }),
        );
        await manager.update(OrganizationRequest, request.id, {
          name,
          code,
          status: 'approved',
          organizationId: created.id,
          decidedByUserId,
          decidedAt: new Date(),
        });
        return created;
      });
    } catch (error) {
      if (clashOn(error, 'IDX_organizations_code')) {
        throw new ConflictException('ORGANIZATION_CODE_TAKEN');
      }
      if (clashOn(error, 'IDX_organization_members_user')) {
        throw new ConflictException('ALREADY_IN_AN_ORGANIZATION');
      }
      throw error;
    }

    const decided = await this.waiting(requestId, false);
    const emailSent = await this.tellAuthor(decided, (language) =>
      requestApprovedEmail(language, {
        name,
        code,
        url: `${this.frontendUrl()}/app/tracking`,
      }),
    );
    return {
      request: this.viewOf(decided),
      organization: {
        id: organization.id,
        name: organization.name,
        code: organization.code,
        createdAt: organization.createdAt,
      },
      emailSent,
    };
  }

  /** Its author is told why, when a reason is given, and may ask again. */
  async reject(requestId: string, decidedByUserId: number, reason?: string | null) {
    const request = await this.waiting(requestId);
    request.status = 'rejected';
    request.reason = optional(reason);
    request.decidedByUserId = decidedByUserId;
    request.decidedAt = new Date();
    const decided = await this.requests.save(request);
    const emailSent = await this.tellAuthor(decided, (language) =>
      requestRejectedEmail(language, {
        name: decided.name,
        reason: decided.reason,
        url: `${this.frontendUrl()}/app/tracking/organization`,
      }),
    );
    return { request: this.viewOf(decided), emailSent };
  }

  /** A request still waiting for a decision, unless `pendingOnly` is false. */
  private async waiting(id: string, pendingOnly = true): Promise<OrganizationRequest> {
    const request = await this.requests.findOne({ where: { id } });
    if (!request) throw new NotFoundException('REQUEST_NOT_FOUND');
    if (pendingOnly && request.status !== 'pending') {
      throw new ConflictException('REQUEST_CLOSED');
    }
    return request;
  }

  /** Every administrator, each in their language. One e-mail lost does not undo the request. */
  private async tellAdministrators(request: OrganizationRequest): Promise<void> {
    const [admins, author] = await Promise.all([
      this.userService.findByRole('admin'),
      this.users.findOne({ where: { id: request.userId }, relations: { profile: true } }),
    ]);
    const url = `${this.frontendUrl()}/app/admin/organizations?request=${request.id}`;
    const requester = this.nameOf(author) ?? author?.email ?? `#${request.userId}`;
    const sent = await Promise.all(
      admins.map((admin) =>
        this.userService
          .sendAwaited({
            to: admin.email,
            ...organizationRequestEmail(admin.profile?.language, {
              ...this.viewOf(request),
              requester,
              url,
            }),
            language: admin.profile?.language,
          })
          .catch(() => false),
      ),
    );
    const lost = sent.filter((left) => !left).length;
    if (lost || !admins.length) {
      this.logger.warn(
        `Organization request ${request.id}: ${lost} of ${admins.length} administrator e-mails did not leave`,
      );
    }
  }

  private async tellAuthor(
    request: OrganizationRequest,
    mail: (language: string | null | undefined) => { subject: string; text: string; html: string },
  ): Promise<boolean> {
    const author = await this.users.findOne({
      where: { id: request.userId },
      relations: { profile: true },
    });
    if (!author) return false;
    return this.userService
      .sendAwaited({
        to: author.email,
        ...mail(author.profile?.language),
        language: author.profile?.language,
      })
      .catch(() => false);
  }

  private nameOf(user?: User | null): string | null {
    const name = [user?.profile?.firstName, user?.profile?.lastName]
      .filter(Boolean)
      .join(' ');
    return name || null;
  }

  private frontendUrl(): string {
    return this.config.get<string>('FRONTEND_URL') || 'http://localhost:3010';
  }

  private viewOf(request: OrganizationRequest): RequestView {
    return {
      id: request.id,
      name: request.name,
      code: request.code,
      type: request.type,
      city: request.city,
      website: request.website ?? null,
      vatNumber: request.vatNumber ?? null,
      message: request.message ?? null,
      status: request.status,
      reason: request.reason ?? null,
      createdAt: request.createdAt,
      decidedAt: request.decidedAt ?? null,
    };
  }
}
