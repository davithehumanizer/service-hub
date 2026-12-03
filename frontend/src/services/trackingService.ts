import { API_URL } from "../utils/globals";
import api from "./api";
import i18n from "../i18n";
import { DeviceModel, DeviceModelVariant } from "../models/deviceModel";
import { UsageIntensity, VisualCondition } from "../stores/repairWorkflowSlice";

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

/** A device and its passport, designated by its code. */
export type TrackedDevice = {
  id: string;
  /** "SH-7K3F9Q": fixed for life. */
  code: string;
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
  /** Null if the model no longer exists. */
  model: DeviceModel | null;
  variant: DeviceModelVariant | null;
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
};

export type TrackedDevicePage = {
  items: TrackedDevice[];
  total: number;
  page: number;
  limit: number;
  /** The brands of all one's devices, for the filter. */
  brands: string[];
  /** The device whose code was searched for: open it directly. */
  exactCode: string | null;
};

export type TrackedDeviceQuery = {
  q?: string;
  brand?: string;
  status?: DeviceStatus;
  active?: boolean;
  page?: number;
  limit?: number;
};

// The model's categories in the reader's language.
const locale = () => ({ "Accept-Language": i18n.language?.slice(0, 2) || "en" });

const failure = (error: any, fallback: string) => {
  const message = error.response?.data?.message;
  return Array.isArray(message) ? message.join(", ") : message || fallback;
};

const path = (code: string) => `${API_URL}/v1/tracking/devices/${encodeURIComponent(code)}`;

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

  list: async (query: TrackedDeviceQuery): Promise<TrackedDevicePage> => {
    try {
      const response = await api.get(`${API_URL}/v1/tracking/devices`, { params: query, headers: locale() });
      return response.data;
    } catch (error: any) {
      throw failure(error, "Failed to read your devices");
    }
  },

  /** Rejects with the HTTP status, 404 for a device that is not one's own. */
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
};
