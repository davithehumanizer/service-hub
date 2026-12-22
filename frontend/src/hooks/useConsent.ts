import { useSyncExternalStore } from "react";
import { ConsentCategory, hasConsent, onConsentChange } from "../services/consent";

/** Whether the visitor agreed to this category, now. */
export const useConsent = (category: ConsentCategory): boolean =>
  useSyncExternalStore(onConsentChange, () => hasConsent(category));
