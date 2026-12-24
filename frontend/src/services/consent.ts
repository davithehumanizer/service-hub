/**
 * What the visitor agreed to on the cookie banner. Kept in their browser only:
 * nothing here is sent to anyone.
 */
import { ASSISTANT_ENABLED } from "../assistant";

export type ConsentCategory = "audience" | "location" | "assistant" | "external";
export type ConsentChoices = Partial<Record<ConsentCategory, boolean>>;

export interface Consent {
  version: number;
  date: string;
  choices: ConsentChoices;
}

/** The agent has no category on a platform that runs without it. */
export const CONSENT_CATEGORIES: ConsentCategory[] = [
  "audience",
  "location",
  ...(ASSISTANT_ENABLED ? (["assistant"] as const) : []),
  "external",
];

const STORAGE_KEY = "cookie-consent";
/** Raise it when a purpose or a recipient is added: everyone is asked again. */
const TEXT_VERSION = 1;
const KEPT_FOR_MONTHS = 6;

const read = (): Consent | null => {
  try {
    const stored: Consent | null = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (stored?.version !== TEXT_VERSION || !stored.choices) return null;
    const expiry = new Date(stored.date);
    expiry.setMonth(expiry.getMonth() + KEPT_FOR_MONTHS);
    // Written this way round, an unreadable date counts as expired.
    return expiry.getTime() > Date.now() ? stored : null;
  } catch {
    return null;
  }
};

let consent = read();
let settingsOpen = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

/** Null until a choice is made. */
export const getConsent = () => consent;

export const hasConsent = (category: ConsentCategory) => consent?.choices[category] === true;

export const saveConsent = (choices: ConsentChoices) => {
  consent = { version: TEXT_VERSION, date: new Date().toISOString(), choices };
  settingsOpen = false;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(consent));
  } catch {
    // Storage refused or full: the choice holds until the page is left.
  }
  notify();
};

export const areConsentSettingsOpen = () => settingsOpen;

export const showConsentSettings = (open: boolean) => {
  settingsOpen = open;
  notify();
};

export const onConsentChange = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** What the agent's framework keeps in the browser goes with the agreement. */
const forgetAssistant = () => {
  if (!hasConsent("assistant")) window.indexedDB?.deleteDatabase("retorik-framework-db");
};
forgetAssistant();
onConsentChange(forgetAssistant);

// Withdrawn in another tab, it stops here too. No key: the storage was cleared.
window.addEventListener("storage", (event) => {
  if (event.key !== null && event.key !== STORAGE_KEY) return;
  consent = read();
  notify();
});
