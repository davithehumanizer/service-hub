import { API_URL } from "../utils/globals";
import api from "./api";
import i18n from "../i18n";
import { DeviceModel, DeviceModelVariant } from "../models/deviceModel";
import { UsageIntensity, VisualCondition } from "../stores/repairWorkflowSlice";
import type { Space } from "../stores/trackingSlice";

export const DEVICE_STATUSES = [
  "received",
  "in_use",
  "broken",
  "in_repair",
  "ready_for_sale",
  "left",
  "recycled",
] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

/** What a holder may enter, one per event. */
export const INTERVENTION_TYPES = [
  "inspection",
  "repair",
  "part_replacement",
  "maintenance",
  "software_update",
  "upgrade",
  "issue",
  "quality_check",
  "resale_preparation",
  "other",
] as const;
export const SYSTEM_EVENT_TYPES = ["registered", "status_changed", "transferred"] as const;
export type InterventionType = (typeof INTERVENTION_TYPES)[number];
export type DeviceEventType = InterventionType | (typeof SYSTEM_EVENT_TYPES)[number];

export const EVENT_SOURCES = ["verified", "user_reported", "system"] as const;
export type DeviceEventSource = (typeof EVENT_SOURCES)[number];

export const PART_CONDITIONS = ["new", "reused", "refurbished"] as const;
export type PartCondition = (typeof PART_CONDITIONS)[number];

export type DevicePart = {
  name: string;
  partNumber?: string | null;
  condition?: PartCondition | null;
};

export type AttachmentKind = "photo" | "document";

/** What the server takes: images and PDFs, 10 MB each, 10 per event. */
export const ATTACHMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS = 10;

/** A photo or a PDF of a device or of one of its events. */
export type DeviceAttachment = {
  id: string;
  /** Null for the device itself. */
  eventId: string | null;
  kind: AttachmentKind;
  mimeType: string;
  originalName: string;
  sizeBytes: number;
  createdAt: string;
  /** Whether the user may remove it: who added it. */
  deletable: boolean;
  /** In a device's list only. */
  event?: { type: DeviceEventType; occurredAt: string; description: string | null } | null;
};

/** An entry of a device's history. */
export type DeviceEvent = {
  id: string;
  type: DeviceEventType;
  /** A day, "2024-03-18". */
  occurredAt: string;
  description: string | null;
  notes: string | null;
  /** In euros. */
  cost: number | null;
  durationMinutes: number | null;
  /** A status change: `{from, to}`. A transfer: its two holders, and its status change. */
  data: { from?: DeviceStatus; to?: DeviceStatus } | TransferData | null;
  source: DeviceEventSource;
  /** The repair journey that wrote it, for the space it belongs to (§6.15). */
  journeyId: string | null;
  parts: DevicePart[];
  createdAt: string;
  edited: boolean;
  editable: boolean;
  attachments: DeviceAttachment[];
};

export type DeviceEventInput = {
  type?: InterventionType;
  occurredAt?: string;
  description?: string | null;
  notes?: string | null;
  cost?: number | null;
  durationMinutes?: number | null;
  parts?: DevicePart[];
};

export type TimelinePage = { items: DeviceEvent[]; nextOffset: number | null };

export type DeviceIndicators = {
  interventions: number;
  lastIntervention: Pick<DeviceEvent, "type" | "occurredAt" | "description"> | null;
  partsReplaced: number;
  /** What one entered oneself. */
  minutesSpent: number;
  totalCost: number;
};

/** A transfer's holder, as the reader may see it: never a person's name. */
export type TransferParty = { kind: "organization"; name: string | null } | { kind: "you" } | { kind: "person" };
export type TransferData = {
  from: TransferParty;
  to: TransferParty;
  status: { from: DeviceStatus; to: DeviceStatus } | null;
};

/** A device's offer to someone, still pending. */
export type PendingTransfer = {
  id: string;
  toEmail: string;
  expiresAt: string;
  /** Past its 14 days: renew or cancel it. */
  expired: boolean;
};

export type Transfer = PendingTransfer & {
  code: string;
  model: DeviceModel | null;
  /** The sender's name for it: never given to the recipient. */
  nickname: string | null;
  status: "pending" | "accepted" | "declined" | "cancelled";
  createdAt: string;
  /** Incoming: who offers it, an organization or a person. */
  from: string | null;
};

export type SentTransfer = { transfer: Transfer; emailSent: boolean; link: string | null };

export type TransferPreview = {
  forThisAccount: boolean;
  transfer: Transfer;
  /** For the account invited only. */
  device: {
    status: DeviceStatus;
    visualCondition: VisualCondition;
    interventions: number;
    partsReplaced: number;
    latest: Pick<DeviceEvent, "type" | "occurredAt" | "description">[];
  } | null;
  /** The signed-in user's organization, which can receive it too. */
  organization: string | null;
};

/** The emailed link's token, or an offer's id from the list. */
export type TransferRef = { token: string } | { id: string };

/** A device and its passport, designated by its code. */
export type TrackedDevice = {
  id: string;
  /** "SH-7K3F9Q": fixed for life. */
  code: string;
  /** One's own, or one's organization's. */
  space: Space;
  modelId: number;
  deviceId: number | null;
  nickname: string | null;
  serialNumber: string | null;
  status: DeviceStatus;
  statusChangedAt: string;
  visualCondition: VisualCondition;
  usageIntensity: UsageIntensity;
  /** Null when not given. */
  acquiredAt: string | null;
  createdAt: string;
  /** Anyone can read its passport, without an account, at /p/<code>. */
  passportPublic: boolean;
  /** Null if the model no longer exists. */
  model: DeviceModel | null;
  variant: DeviceModelVariant | null;
  /** On the device's own page. */
  indicators?: DeviceIndicators;
  /** On the device's own page: its offer to someone, still pending. */
  transfer?: PendingTransfer | null;
  /** In the list. */
  interventions?: number;
  lastInterventionAt?: string | null;
};

export type TrackedDeviceChanges = {
  modelId?: number;
  deviceId?: number | null;
  nickname?: string | null;
  serialNumber?: string | null;
  visualCondition?: VisualCondition;
  usageIntensity?: UsageIntensity;
  /** A date, "2023-06-01"; null clears it. */
  acquiredAt?: string | null;
  passportPublic?: boolean;
};

export type NewTrackedDevice = {
  modelId?: number;
  deviceId?: number;
  /** A device typed in by hand, without a model or variant. */
  typed?: { brand: string; name: string; categoryId?: number };
  nickname?: string;
  serialNumber?: string;
  visualCondition?: VisualCondition;
  usageIntensity?: UsageIntensity;
  acquiredAt?: string;
  /** Personal when absent. */
  space?: Space;
};

export type TrackedDevicePage = {
  items: TrackedDevice[];
  total: number;
  page: number;
  limit: number;
  /** The brands of all the space's devices, for the filter. */
  brands: string[];
  /** The device whose code was searched for: open it directly. */
  exactCode: string | null;
};

export type TrackedDeviceQuery = {
  space?: Space;
  q?: string;
  brand?: string;
  status?: DeviceStatus;
  active?: boolean;
  page?: number;
  limit?: number;
};

/** An entry of a space's dashboard, the device named. */
export type DashboardEntry = {
  code: string;
  /** Brand and model; null if the model no longer exists. */
  device: string | null;
  nickname: string | null;
  type: DeviceEventType;
  /** A day, "2024-03-18". */
  occurredAt: string;
  createdAt: string;
  description: string | null;
  status: { from: DeviceStatus | null; to: DeviceStatus } | null;
  /** Who entered it, in an organization's space. */
  author: string | null;
  /** False for an organization's entry on a device it passed on. */
  held: boolean;
};

export type StaleDevice = {
  code: string;
  device: string | null;
  nickname: string | null;
  status: DeviceStatus;
  since: string;
};

/** What an organization sees more than a person (docs/device-tracking.md §6.7). */
export type OrganizationDashboard = {
  /** The last 30 days; `active`, now. */
  month: {
    active: number;
    received: number;
    released: number;
    interventions: number;
    minutesSpent: number;
    cost: number;
  };
  /** Over 90 days. */
  timeToSale: { averageDays: number | null; devices: number };
  /** Waiting more than 14 days, the oldest first. */
  stale: { items: StaleDevice[]; total: number };
  impact: {
    since: string;
    repaired: number;
    /** Null when no repaired device's category has a factor. */
    co2Kg: number | null;
    /** The repaired devices the CO2e rests on. */
    estimatedOn: number;
    partsReused: number;
  };
};

export type Dashboard = {
  space: Space;
  byStatus: Partial<Record<DeviceStatus, number>>;
  /** A person's 5 latest interventions, or an organization's 10 latest entries. */
  recent: DashboardEntry[];
  organization: OrganizationDashboard | null;
};

// The model's categories in the reader's language.
const locale = () => ({ "Accept-Language": i18n.language?.slice(0, 2) || "en" });

const failure = (error: any, fallback: string) => {
  const message = error.response?.data?.message;
  return Array.isArray(message) ? message.join(", ") : message || fallback;
};

const path = (code: string) => `${API_URL}/v1/tracking/devices/${encodeURIComponent(code)}`;
const transfer = (id: string) => `${API_URL}/v1/tracking/transfers/${encodeURIComponent(id)}`;

/** A transfer's refusal as the server words it (`TRANSFER_EXPIRED`…); not found as such. */
const transferCall = async <T>(request: () => Promise<{ data: T }>): Promise<T> => {
  try {
    return (await request()).data;
  } catch (error: any) {
    throw error.response?.status === 404 ? "TRANSFER_NOT_FOUND" : failure(error, "generic");
  }
};

/** The device tracking module, /api/v1/tracking. */
export const trackingService = {
  register: async (device: NewTrackedDevice): Promise<TrackedDevice> => {
    try {
      const response = await api.post(`${API_URL}/v1/tracking/devices`, device, { headers: locale() });
      return response.data;
    } catch (error: any) {
      throw failure(error, "Failed to register the device");
    }
  },

  /**
   * A space at a glance; an organization's impact since `since`, 30 days ago
   * by default. `refresh`: an automatic re-read, left out of the request logs.
   */
  dashboard: async (space: Space, since?: string, refresh = false): Promise<Dashboard> => {
    try {
      const response = await api.get(`${API_URL}/v1/tracking/dashboard`, {
        params: { space, since, refresh: refresh ? "auto" : undefined },
        headers: locale(),
      });
      return response.data;
    } catch (error: any) {
      throw failure(error, "Failed to read the dashboard");
    }
  },

  list: async (query: TrackedDeviceQuery): Promise<TrackedDevicePage> => {
    try {
      const response = await api.get(`${API_URL}/v1/tracking/devices`, { params: query, headers: locale() });
      return response.data;
    } catch (error: any) {
      throw failure(error, "Failed to read your devices");
    }
  },

  /** Rejects with the HTTP status, 404 for a device out of one's reach. */
  get: async (code: string): Promise<TrackedDevice> => {
    try {
      const response = await api.get(path(code), { headers: locale() });
      return response.data;
    } catch (error: any) {
      throw error.response?.status ?? 0;
    }
  },

  update: async (code: string, changes: TrackedDeviceChanges): Promise<TrackedDevice> => {
    try {
      const response = await api.patch(path(code), changes, { headers: locale() });
      return response.data;
    } catch (error: any) {
      throw failure(error, "Failed to change the device");
    }
  },

  archive: async (code: string): Promise<void> => {
    try {
      await api.delete(path(code));
    } catch (error: any) {
      throw failure(error, "Failed to archive the device");
    }
  },

  /** A personal device, its history, files and transfers: gone for good. */
  deletePermanently: async (code: string): Promise<void> => {
    try {
      await api.delete(`${path(code)}/permanently`);
    } catch (error: any) {
      throw failure(error, "Failed to delete the device");
    }
  },

  changeStatus: async (code: string, status: DeviceStatus): Promise<TrackedDevice> => {
    try {
      const response = await api.post(`${path(code)}/status`, { status }, { headers: locale() });
      return response.data;
    } catch (error: any) {
      throw failure(error, "Failed to change the status");
    }
  },

  timeline: async (
    code: string,
    query: { type?: DeviceEventType; source?: DeviceEventSource; offset?: number } = {},
  ): Promise<TimelinePage> => {
    try {
      const response = await api.get(`${path(code)}/timeline`, { params: query });
      return response.data;
    } catch (error: any) {
      throw failure(error, "Failed to read the history");
    }
  },

  /** With `status`, the device changes status after it. */
  addEvent: async (
    code: string,
    event: DeviceEventInput & { type: InterventionType; occurredAt: string; status?: DeviceStatus },
  ): Promise<DeviceEvent> => {
    try {
      const response = await api.post(`${path(code)}/events`, event);
      return response.data;
    } catch (error: any) {
      throw failure(error, "Failed to add the event");
    }
  },

  updateEvent: async (id: string, changes: DeviceEventInput): Promise<DeviceEvent> => {
    try {
      const response = await api.patch(`${API_URL}/v1/tracking/events/${encodeURIComponent(id)}`, changes);
      return response.data;
    } catch (error: any) {
      throw failure(error, "Failed to change the event");
    }
  },

  removeEvent: async (id: string): Promise<void> => {
    try {
      await api.delete(`${API_URL}/v1/tracking/events/${encodeURIComponent(id)}`);
    } catch (error: any) {
      throw failure(error, "Failed to delete the event");
    }
  },

  /** To the device itself, or to one of its events. */
  attach: async (code: string, files: File[], eventId?: string): Promise<DeviceAttachment[]> => {
    try {
      const form = new FormData();
      files.forEach((file) => form.append("files", file));
      if (eventId) form.append("eventId", eventId);
      const response = await api.post(`${path(code)}/attachments`, form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return response.data;
    } catch (error: any) {
      throw failure(error, "Failed to attach the files");
    }
  },

  attachments: async (code: string): Promise<DeviceAttachment[]> => {
    try {
      const response = await api.get(`${path(code)}/attachments`);
      return response.data;
    } catch (error: any) {
      throw failure(error, "Failed to read the attachments");
    }
  },

  /** The file itself: private, it needs the token an <img src> could not send. */
  attachmentFile: async (id: string): Promise<Blob> => {
    const response = await api.get(`${API_URL}/v1/tracking/attachments/${encodeURIComponent(id)}`, {
      responseType: "blob",
    });
    return response.data;
  },

  removeAttachment: async (id: string): Promise<void> => {
    try {
      await api.delete(`${API_URL}/v1/tracking/attachments/${encodeURIComponent(id)}`);
    } catch (error: any) {
      throw failure(error, "Failed to remove the file");
    }
  },

  // Transfers (§6.9): they throw the server's code, for the page to word it.

  offer: (code: string, email: string) =>
    transferCall<SentTransfer>(() => api.post(`${path(code)}/transfers`, { email }, { headers: locale() })),

  /** A new link, emailed unless `sendEmail` is false. */
  renewTransfer: (id: string, sendEmail: boolean) =>
    transferCall<SentTransfer>(() =>
      api.post(`${transfer(id)}/resend`, { sendEmail }, { headers: locale() }),
    ),

  cancelTransfer: (id: string) => transferCall<void>(() => api.delete(transfer(id))),

  /** Offered to the signed-in account, or by one of its spaces. */
  transfers: (direction: "incoming" | "outgoing", space?: Space) =>
    transferCall<Transfer[]>(() =>
      api.get(`${API_URL}/v1/tracking/transfers`, { params: { direction, space }, headers: locale() }),
    ),

  lookupTransfer: (ref: TransferRef) =>
    transferCall<TransferPreview>(() =>
      api.post(`${API_URL}/v1/tracking/transfers/lookup`, ref, { headers: locale() }),
    ),

  acceptTransfer: (ref: TransferRef, space: Space) =>
    transferCall<{ code: string; space: Space }>(() =>
      api.post(`${API_URL}/v1/tracking/transfers/accept`, { ...ref, space }),
    ),

  declineTransfer: (ref: TransferRef) =>
    transferCall<void>(() => api.post(`${API_URL}/v1/tracking/transfers/decline`, ref)),
};
