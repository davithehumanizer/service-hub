import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button, Modal, Switch } from "@mantine/core";
import {
  areConsentSettingsOpen,
  CONSENT_CATEGORIES,
  ConsentChoices,
  getConsent,
  onConsentChange,
  saveConsent,
  showConsentSettings,
} from "../services/consent";

/** Above the map's own buttons, which go up to 1100. */
const Z_INDEX = 1200;

const everything = (agreed: boolean): ConsentChoices =>
  Object.fromEntries(CONSENT_CATEGORIES.map((category) => [category, agreed]));

/** Refusing is as easy as accepting: same place, same size, same colour. */
const RefuseOrAccept = () => {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-2 gap-3">
      <Button onClick={() => saveConsent(everything(false))}>{t("cookies.refuseAll")}</Button>
      <Button onClick={() => saveConsent(everything(true))}>{t("cookies.acceptAll")}</Button>
    </div>
  );
};

// Outside the router, and in a new tab: whatever page is behind stays.
const PolicyLink = () => {
  const { t } = useTranslation();
  return (
    <a href="/privacy#cookies" target="_blank" rel="noopener noreferrer" className="underline">
      {t("legal.learnMore")}
    </a>
  );
};

const Settings = () => {
  const { t, i18n } = useTranslation();
  const consent = getConsent();
  // Nothing is ticked in advance.
  const [draft, setDraft] = useState<ConsentChoices>(() => consent?.choices ?? everything(false));

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600 dark:text-gray-300">
        {t("cookies.settingsText")} <PolicyLink />
      </p>
      <ul className="divide-y divide-gray-200 dark:divide-gray-700 border-t border-b border-gray-200 dark:border-gray-700">
        <li className="py-3">
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm font-semibold text-gray-900 dark:text-white">
              {t("cookies.categories.necessary.name")}
            </span>
            <Badge variant="light" color="gray" style={{ textTransform: "none" }}>
              {t("cookies.alwaysOn")}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">{t("cookies.categories.necessary.text")}</p>
        </li>
        {CONSENT_CATEGORIES.map((category) => (
          <li key={category} className="py-3">
            <Switch
              labelPosition="left"
              label={t(`cookies.categories.${category}.name`)}
              description={t(`cookies.categories.${category}.text`)}
              checked={draft[category] === true}
              onChange={(event) => setDraft({ ...draft, [category]: event.currentTarget.checked })}
              styles={{
                body: { justifyContent: "space-between", gap: 16 },
                label: { fontWeight: 600 },
              }}
            />
          </li>
        ))}
      </ul>
      {consent && (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {t("cookies.savedOn", { date: new Date(consent.date).toLocaleDateString(i18n.language) })}
        </p>
      )}
      <Button fullWidth variant="outline" onClick={() => saveConsent(draft)}>
        {t("cookies.save")}
      </Button>
      <RefuseOrAccept />
    </div>
  );
};

/** The cookie banner until a choice is made, and the choices whenever asked for. */
export default function CookieConsent() {
  const { t, i18n } = useTranslation();
  const consent = useSyncExternalStore(onConsentChange, getConsent);
  const settingsOpen = useSyncExternalStore(onConsentChange, areConsentSettingsOpen);

  return (
    <>
      {!consent && !settingsOpen && (
        <section
          aria-labelledby="cookie-banner-title"
          className="fixed inset-x-0 bottom-0 p-4 font-montserrat bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 shadow-top overflow-y-auto"
          style={{ zIndex: Z_INDEX, maxHeight: "80vh" }}
        >
          <div className="max-w-3xl mx-auto space-y-3">
            <h2 id="cookie-banner-title" className="text-base font-semibold text-gray-900 dark:text-white">
              {t("cookies.title")}
            </h2>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {t("cookies.text", {
                purposes: new Intl.ListFormat(i18n.language).format(
                  CONSENT_CATEGORIES.map((category) => t(`cookies.categories.${category}.purpose`)),
                ),
              })}{" "}
              <PolicyLink />
            </p>
            <RefuseOrAccept />
            <Button fullWidth variant="outline" onClick={() => showConsentSettings(true)}>
              {t("cookies.choose")}
            </Button>
          </div>
        </section>
      )}
      <Modal
        opened={settingsOpen}
        onClose={() => showConsentSettings(false)}
        title={t("cookies.title")}
        zIndex={Z_INDEX}
        centered
      >
        <Settings />
      </Modal>
    </>
  );
}

/** Withdrawing must be as easy as agreeing. */
export const ManageCookiesButton = ({ className = "" }: { className?: string }) => {
  const { t } = useTranslation();
  return (
    <button type="button" onClick={() => showConsentSettings(true)} className={`underline ${className}`}>
      {t("cookies.manage")}
    </button>
  );
};
