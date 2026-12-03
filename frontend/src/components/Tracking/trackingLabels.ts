import { UsageIntensity, VisualCondition } from "../../stores/repairWorkflowSlice";
import { DeviceStatus, TrackedDevice } from "../../services/trackingService";

export const STATUS_COLORS: Record<DeviceStatus, string> = {
  received: "blue",
  in_use: "green",
  broken: "red",
  in_repair: "orange",
  ready_for_sale: "teal",
  left: "gray",
  recycled: "gray",
};

export const VISUAL_KEYS: Record<VisualCondition, string> = {
  unknown: "wizard.condition.visualUnknown",
  as_new: "wizard.condition.visualAsNew",
  good: "wizard.condition.visualGood",
  fair: "wizard.condition.visualFair",
  poor: "wizard.condition.visualPoor",
};

export const USAGE_KEYS: Record<UsageIntensity, string> = {
  unknown: "wizard.condition.usageUnknown",
  hardly_used: "wizard.condition.usageHardlyUsed",
  light: "wizard.condition.usageLight",
  moderate: "wizard.condition.usageModerate",
  heavy: "wizard.condition.usageHeavy",
};

export const modelName = (device: Pick<TrackedDevice, "model">) =>
  device.model ? `${device.model.brand} ${device.model.name}` : "";

/** Days since a date, whole ones. */
export const daysSince = (date: string) =>
  Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 86_400_000));
