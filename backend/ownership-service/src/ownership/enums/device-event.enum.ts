/** What can happen to a device (docs/device-tracking.md §2.3), one per entry. */
export enum DeviceEventType {
  Inspection = 'inspection',
  Repair = 'repair',
  PartReplacement = 'part_replacement',
  Maintenance = 'maintenance',
  SoftwareUpdate = 'software_update',
  Upgrade = 'upgrade',
  Issue = 'issue',
  QualityCheck = 'quality_check',
  ResalePreparation = 'resale_preparation',
  Other = 'other',
  // Recorded by the system, never entered.
  Registered = 'registered',
  StatusChanged = 'status_changed',
  Transferred = 'transferred',
}

export const SYSTEM_EVENT_TYPES: string[] = [
  DeviceEventType.Registered,
  DeviceEventType.StatusChanged,
  DeviceEventType.Transferred,
];

export const INTERVENTION_TYPES: string[] = Object.values(
  DeviceEventType,
).filter((type) => !SYSTEM_EVENT_TYPES.includes(type));

/** Who vouches for an entry: deduced by the server, never sent. */
export enum DeviceEventSource {
  Verified = 'verified',
  UserReported = 'user_reported',
  System = 'system',
}

export enum PartCondition {
  New = 'new',
  Reused = 'reused',
  Refurbished = 'refurbished',
}
