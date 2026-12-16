import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches } from 'class-validator';
import { DEVICE_STATUSES, SPACES } from './tracked-device.dto';

export class DashboardQueryDto {
  static name = 'TrackingDashboard.Query';

  @ApiPropertyOptional({ enum: SPACES, default: 'personal' })
  @IsOptional()
  @IsIn(SPACES)
  space?: (typeof SPACES)[number];

  @ApiPropertyOptional({
    description:
      "The organization's impact since this day, today at the latest. 30 days ago by default.",
    example: '2026-11-01',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'since must be a day, 2026-11-01' })
  since?: string;

  @ApiPropertyOptional({
    enum: ['auto'],
    description:
      'An automatic re-read, as a display screen does every 15 s: answered alike, and left out of the request logs.',
  })
  @IsOptional()
  @IsIn(['auto'])
  refresh?: 'auto';
}

export class DashboardStatusChangeDto {
  static name = 'TrackingDashboard.StatusChange';

  @ApiProperty({ enum: DEVICE_STATUSES, nullable: true, type: String })
  from: string | null;

  @ApiProperty({ enum: DEVICE_STATUSES })
  to: string;
}

export class DashboardEntryDto {
  static name = 'TrackingDashboard.Entry';

  @ApiProperty({ example: 'RC-7K3F9Q' })
  code: string;

  @ApiProperty({
    description: 'Brand and model, in the catalogue',
    example: 'Moulinex Subito',
    nullable: true,
    type: String,
  })
  device: string | null;

  @ApiProperty({ example: 'Shop window', nullable: true, type: String })
  nickname: string | null;

  @ApiProperty({ example: 'repair' })
  type: string;

  @ApiProperty({ example: '2026-12-02' })
  occurredAt: string;

  @ApiProperty({ description: 'When it was entered' })
  createdAt: Date;

  @ApiProperty({ example: 'Heating element replaced', nullable: true, type: String })
  description: string | null;

  @ApiProperty({ type: DashboardStatusChangeDto, nullable: true })
  status: DashboardStatusChangeDto | null;

  @ApiProperty({
    description: "Who entered it, for an organization's members; null in a person's space",
    example: 'Lea Martin',
    nullable: true,
    type: String,
  })
  author: string | null;

  @ApiProperty({
    description: 'Still in this space. An organization keeps its entries on a device it passed on, without a link to it',
    example: true,
  })
  held: boolean;
}

export class StaleDeviceDto {
  static name = 'TrackingDashboard.StaleDevice';

  @ApiProperty({ example: 'RC-AAAAAA' })
  code: string;

  @ApiProperty({ example: 'Moulinex Subito', nullable: true, type: String })
  device: string | null;

  @ApiProperty({ example: null, nullable: true, type: String })
  nickname: string | null;

  @ApiProperty({ enum: DEVICE_STATUSES })
  status: string;

  @ApiProperty({ description: 'In this status since' })
  since: Date;
}

export class StaleDevicesDto {
  static name = 'TrackingDashboard.StaleDevices';

  @ApiProperty({ type: [StaleDeviceDto], description: 'The 8 oldest' })
  items: StaleDeviceDto[];

  @ApiProperty({ example: 3 })
  total: number;
}

export class MonthFiguresDto {
  static name = 'TrackingDashboard.Month';

  @ApiProperty({ description: 'Devices still held, neither left nor recycled', example: 12 })
  active: number;

  @ApiProperty({ description: 'Registered in the last 30 days', example: 4 })
  received: number;

  @ApiProperty({ description: 'Left or recycled in the last 30 days', example: 2 })
  released: number;

  @ApiProperty({ example: 6 })
  interventions: number;

  @ApiProperty({ description: "The organization's own entries", example: 135 })
  minutesSpent: number;

  @ApiProperty({ description: "In euros, the organization's own entries", example: 42.5 })
  cost: number;
}

export class TimeToSaleDto {
  static name = 'TrackingDashboard.TimeToSale';

  @ApiProperty({
    description: 'From registration to the first "ready for sale", over 90 days',
    example: 3.25,
    nullable: true,
    type: Number,
  })
  averageDays: number | null;

  @ApiProperty({ description: 'The devices the average rests on', example: 2 })
  devices: number;
}

export class ImpactDto {
  static name = 'TrackingDashboard.Impact';

  @ApiProperty({ example: '2026-11-01' })
  since: string;

  @ApiProperty({
    description: 'Devices with a repair or a part replaced since that day',
    example: 5,
  })
  repaired: number;

  @ApiProperty({
    description:
      "CO2e avoided, in kg, estimated with The Restart Project's factors per category; null when no repaired device has one",
    example: 412.6,
    nullable: true,
    type: Number,
  })
  co2Kg: number | null;

  @ApiProperty({ description: 'The repaired devices the CO2e rests on', example: 4 })
  estimatedOn: number;

  @ApiProperty({ description: 'Parts reused or refurbished', example: 3 })
  partsReused: number;
}

export class OrganizationDashboardDto {
  static name = 'TrackingDashboard.Organization';

  @ApiProperty({ type: MonthFiguresDto })
  month: MonthFiguresDto;

  @ApiProperty({ type: TimeToSaleDto })
  timeToSale: TimeToSaleDto;

  @ApiProperty({ type: StaleDevicesDto, description: 'Waiting more than 14 days' })
  stale: StaleDevicesDto;

  @ApiProperty({ type: ImpactDto })
  impact: ImpactDto;
}

export class DashboardDto {
  static name = 'TrackingDashboard.Dashboard';

  @ApiProperty({ enum: SPACES })
  space: string;

  @ApiProperty({
    description: 'Devices held, archived ones aside, by status',
    example: { in_repair: 2, ready_for_sale: 1 },
  })
  byStatus: Record<string, number>;

  @ApiProperty({
    type: [DashboardEntryDto],
    description: "A person's 5 latest interventions, or an organization's 10 latest entries",
  })
  recent: DashboardEntryDto[];

  @ApiProperty({ type: OrganizationDashboardDto, nullable: true })
  organization: OrganizationDashboardDto | null;
}
