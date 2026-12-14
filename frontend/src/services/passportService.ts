import { API_URL } from "../utils/globals";
import api from "./api";
import i18n from "../i18n";
import type {
  DeviceEventSource,
  DeviceEventType,
  DeviceStatus,
  PartCondition,
} from "./trackingService";
import type { VisualCondition } from "../stores/repairWorkflowSlice";

export type PassportEntry = {
  type: DeviceEventType;
  /** A day, "2026-12-02". */
  occurredAt: string;
  description: string | null;
  status: { from: DeviceStatus | null; to: DeviceStatus | null } | null;
  /** What the owner's repair journey said, never its free text (§6.15). */
  journey: { issues: string[]; outcome: string | null; solutionTag: string | null } | null;
  parts: { name: string; condition: PartCondition | null }[];
  source: DeviceEventSource;
  /** The organization's name. */
  verifiedBy: string | null;
  /** Photo ids. */
  photos: string[];
};

/** What anyone may read of a device whose holder made it public. */
export type Passport = {
  code: string;
  brand: string | null;
  model: string | null;
  category: string | null;
  image: string | null;
  status: DeviceStatus;
  visualCondition: VisualCondition;
  acquiredYear: number | null;
  interventions: number;
  partsReplaced: number;
  /** The latest first. */
  entries: PassportEntry[];
};

const path = (code: string) => `${API_URL}/v1/passports/${encodeURIComponent(code)}`;

/** Public passports, /api/v1/passports: no account needed. */
export const passportService = {
  /** Rejects with the HTTP status: 404 for a private or unknown passport alike. */
  get: async (code: string): Promise<Passport> => {
    try {
      const response = await api.get(path(code), {
        headers: { "Accept-Language": i18n.language?.slice(0, 2) || "en" },
      });
      return response.data;
    } catch (error: any) {
      throw error.response?.status ?? 0;
    }
  },

  photoUrl: (code: string, id: string) => `${path(code)}/photos/${encodeURIComponent(id)}`,
};

/** The address a label's QR opens: short, for a QR legible when small. */
export const passportAddress = (code: string) => `${window.location.origin}/p/${code}`;
