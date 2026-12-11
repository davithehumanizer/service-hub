/** Where a tracked device stands (docs/device-tracking.md §6.5). */
export enum DeviceStatus {
  Received = 'received',
  InUse = 'in_use',
  Broken = 'broken',
  InRepair = 'in_repair',
  ReadyForSale = 'ready_for_sale',
  Left = 'left',
  Recycled = 'recycled',
}

/** Still consultable, but out of the "active" filter. */
export const INACTIVE_STATUSES: string[] = [
  DeviceStatus.Left,
  DeviceStatus.Recycled,
];
