import { UsageIntensity, VisualCondition } from "../../stores/repairWorkflowSlice";
import {
  DeviceEvent,
  DeviceEventType,
  DeviceStatus,
  SYSTEM_EVENT_TYPES,
  TrackedDevice,
  TransferData,
  TransferParty,
} from "../../services/trackingService";
import { ISSUE_CATEGORIES } from "../../utils/issueMapping";

/** A page block: flat at rest, drawn by its rule (DESIGN.md, Elevation). */
export const CARD = "bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm";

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

/** A Material Symbols name per kind of entry. */
export const EVENT_ICONS: Record<DeviceEventType, string> = {
  inspection: "search",
  repair: "build",
  part_replacement: "memory",
  maintenance: "cleaning_services",
  software_update: "system_update",
  upgrade: "upgrade",
  issue: "report_problem",
  quality_check: "verified",
  resale_preparation: "sell",
  other: "more_horiz",
  registered: "add_circle",
  status_changed: "swap_horiz",
  transferred: "move_up",
};

/** What the system records reads quieter than what was done to the device. */
export const isSystemEvent = (type: DeviceEventType) => (SYSTEM_EVENT_TYPES as readonly string[]).includes(type);

/** An entry's icon tile: interventions in olive, a problem in red, the system in grey. */
export const eventTile = (type: DeviceEventType) =>
  type === "issue"
    ? "bg-red-50 text-red-600 dark:bg-red-900 dark:text-red-200"
    : isSystemEvent(type)
      ? "bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-300"
      : "bg-customgreen-50 text-customgreen-700 dark:bg-customgreen-900 dark:text-customgreen-300";

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** The device list's name: one's own, or, in its space, the organization's. */
export const devicesTitle = (t: Translate, organization?: string | null) =>
  organization ? t("tracking.devices.titleOrganization", { name: organization }) : t("tracking.devices.title");

/** "Screen replaced", or the kind of entry; a status change says which. */
/** An organization by its name; the reader as "you"; anyone else as a private owner. */
export const partyName = (party: TransferParty, t: Translate) =>
  party.kind === "organization"
    ? party.name || t("tracking.transfer.parties.organization")
    : t(`tracking.transfer.parties.${party.kind}`);

export const transferData = (event: Pick<DeviceEvent, "type" | "data">): TransferData | null =>
  event.type === "transferred" && event.data && typeof event.data.from === "object"
    ? (event.data as TransferData)
    : null;

const ISSUE_LABELS: Record<string, string> = Object.fromEntries(
  ISSUE_CATEGORIES.flatMap((category) => category.issues.map((issue) => [issue.key, issue.label])),
);

/** What an owner's repair journey said, in an entry it wrote (§6.15). */
export type JourneySaid = { issues?: unknown; outcome?: unknown; solutionTag?: unknown };

/** Its symptoms, or how the repair went; null when it said neither. */
export const journeyTitle = (journey: JourneySaid | null | undefined, t: Translate): string | null => {
  if (!journey) return null;
  if (typeof journey.outcome === "string") {
    return t(`myRepairs.outcomes.${journey.outcome}`, { defaultValue: "" }) || null;
  }
  const issues = Array.isArray(journey.issues)
    ? journey.issues.filter((key): key is string => typeof key === "string" && key in ISSUE_LABELS)
    : [];
  return issues.length
    ? issues.map((key) => t(`wizard.issue.issues.${key}`, { defaultValue: ISSUE_LABELS[key] })).join(", ")
    : null;
};

/** The journey's words of an entry a repair journey wrote: an intervention's data is never anything else. */
export const journeyOf = (event: Pick<DeviceEvent, "type" | "data">): JourneySaid | null =>
  !isSystemEvent(event.type) && event.data ? (event.data as JourneySaid) : null;

export const eventTitle = (event: Pick<DeviceEvent, "type" | "description" | "data">, t: Translate) => {
  const transfer = transferData(event);
  if (transfer) {
    return t("tracking.events.transferred", { from: partyName(transfer.from, t), to: partyName(transfer.to, t) });
  }
  if (event.type === "status_changed" && event.data && typeof event.data.to === "string") {
    return t("tracking.events.statusChanged", {
      from: typeof event.data.from === "string" ? t(`tracking.status.${event.data.from}`) : "?",
      to: t(`tracking.status.${event.data.to}`),
    });
  }
  return event.description || journeyTitle(journeyOf(event), t) || t(`tracking.events.types.${event.type}`);
};

/** 75 → "1 h 15", 45 → "45 min". */
export const formatDuration = (minutes: number, t: Translate) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return t("tracking.events.duration.minutes", { m });
  if (!m) return t("tracking.events.duration.hours", { h });
  return t("tracking.events.duration.hoursMinutes", { h, m: String(m).padStart(2, "0") });
};

export const formatCost = (amount: number, locale: string) =>
  new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(amount);

/** A day without a time, read as UTC: west of Greenwich it would be the day before. */
export const formatDay = (day: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(day),
  );

/** "à l'instant", "il y a 3 h", "hier"; past a week, the day. */
export const timeAgo = (date: string, locale: string, t: Translate) => {
  const seconds = (Date.now() - new Date(date).getTime()) / 1000;
  if (seconds < 60) return t("tracking.dashboard.justNow");
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
  if (seconds < 3600) return relative.format(-Math.floor(seconds / 60), "minute");
  if (seconds < 86_400) return relative.format(-Math.floor(seconds / 3600), "hour");
  if (seconds < 7 * 86_400) return relative.format(-Math.floor(seconds / 86_400), "day");
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).format(new Date(date));
};

/** 412.6 → "413 kg", 8.25 → "8,3 kg". */
export const formatKg = (kg: number, locale: string) =>
  new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "kilogram",
    maximumFractionDigits: kg < 100 ? 1 : 0,
  }).format(kg);

/** The user's today, "2024-03-18". */
export const todayLocal = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

// A transfer's refusals, each worded in the four languages.
const TRANSFER_CODES = [
  "TRANSFER_NOT_FOUND",
  "TRANSFER_PENDING",
  "TRANSFER_FOR_ANOTHER_EMAIL",
  "TRANSFER_CLOSED",
  "TRANSFER_EXPIRED",
  "ALREADY_HOLDER",
  "NOT_IN_AN_ORGANIZATION",
];

export const transferError = (t: Translate, code: unknown) =>
  TRANSFER_CODES.includes(String(code))
    ? t(`tracking.transfer.errors.${code}`)
    : t("tracking.transfer.errors.generic");
