import { ReactNode, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Link, useHistory, useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Badge, Button, Loader, Select } from "@mantine/core";
import { RootState } from "../stores/globalStore";
import { selectUserType } from "../stores/authSlice";
import { trackingService } from "../services/trackingService";
import { Passport, PassportEntry, passportService } from "../services/passportService";
import {
  CARD,
  EVENT_ICONS,
  STATUS_COLORS,
  VISUAL_KEYS,
  eventTile,
  formatDay,
  journeyTitle,
} from "../components/Tracking/trackingLabels";
import { returnToSearch } from "../utils/returnTo";
import { ManageCookiesButton } from "../components/CookieConsent";

const LANGUAGE_OPTIONS = [
  { value: "en", label: "EN" },
  { value: "fr", label: "FR" },
  { value: "nl", label: "NL" },
  { value: "de", label: "DE" },
];

/**
 * A device's public passport (docs/device-tracking.md §6.14), which its QR
 * label opens: someone who reaches the device goes to its full page; anyone
 * else reads what its holder made public, without an account.
 */
const PublicPassport = () => {
  const { t, i18n } = useTranslation();
  const { code } = useParams<{ code: string }>();
  const history = useHistory();
  // "?public": its holder sees it as anyone else does.
  const preview = new URLSearchParams(useLocation().search).has("public");
  const user = useSelector((state: RootState) => state.auth.user);
  const guest = useSelector((state: RootState) => state.auth.guest);
  const userType = useSelector(selectUserType);
  const signedIn = Boolean(user) && !guest && userType !== "contributor";
  const [passport, setPassport] = useState<Passport | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const language = i18n.language?.slice(0, 2);

  useEffect(() => {
    let current = true;
    setPassport(null);
    setMissing(false);
    setFailed(false);
    const readPublic = () =>
      passportService
        .get(code)
        .then((found) => current && setPassport(found))
        .catch((status) => current && (status === 404 ? setMissing(true) : setFailed(true)));
    if (!signedIn || preview) {
      readPublic();
    } else {
      // Whoever reaches the device sees all of it.
      trackingService
        .get(code)
        .then((device) => current && history.replace(`/app/tracking/devices/${device.code}`))
        .catch(() => current && readPublic());
    }
    return () => {
      current = false;
    };
    // The model's category is named in the reader's language.
  }, [code, signedIn, preview, history, language]);

  // A full page load, as the header's: the sign-in page loads reCAPTCHA afresh.
  const signIn = () => {
    window.location.href = `/login${returnToSearch(`/app/tracking/devices/${passport?.code ?? code}`)}`;
  };

  let body: ReactNode;
  if (missing || failed) {
    body = (
      <div className={`${CARD} p-6 text-center space-y-3`}>
        <span className="material-symbols-outlined text-4xl text-gray-400" aria-hidden="true">
          {missing ? "lock" : "cloud_off"}
        </span>
        <h1 className="text-lg font-semibold text-gray-900 dark:text-white">
          {missing ? t("tracking.passport.notFound.title") : t("tracking.passport.failed")}
        </h1>
        {missing && <p className="text-sm text-gray-600 dark:text-gray-300">{t("tracking.passport.notFound.text")}</p>}
      </div>
    );
  } else if (!passport) {
    body = (
      <div className="flex justify-center py-16">
        <Loader size="sm" />
      </div>
    );
  } else {
    body = <PassportView passport={passport} />;
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        <div className="max-w-xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <Link
            to="/app/home"
            className="flex items-center gap-1.5 text-lg font-bold text-customgreen-600 dark:text-customgreen-300"
          >
            <span className="material-symbols-outlined text-2xl" aria-hidden="true">
              build_circle
            </span>
            Service Hub
          </Link>
          <Select
            data={LANGUAGE_OPTIONS}
            value={language}
            onChange={(value) => value && i18n.changeLanguage(value)}
            size="xs"
            w={64}
            aria-label={t("header.language")}
            allowDeselect={false}
          />
        </div>
      </header>
      <main className="max-w-xl mx-auto px-4 py-6 space-y-6">
        {body}
        {passport && !signedIn && (
          <div className={`${CARD} p-4 flex flex-col sm:flex-row sm:items-center gap-3`}>
            <p className="flex-1 text-sm text-gray-600 dark:text-gray-300">{t("tracking.passport.holder")}</p>
            <Button variant="default" onClick={signIn}>
              {t("tracking.passport.signIn")}
            </Button>
          </div>
        )}
        <p className="text-xs text-center text-gray-500 dark:text-gray-400">
          <ManageCookiesButton />
        </p>
      </main>
    </div>
  );
};

const PassportView = ({ passport }: { passport: Passport }) => {
  const { t } = useTranslation();
  const name = [passport.brand, passport.model].filter(Boolean).join(" ") || t("tracking.passport.unknownModel");
  return (
    <>
      <section className={`${CARD} p-4 sm:p-6`}>
        <p className="text-xs font-semibold uppercase tracking-wide text-customgreen-700 dark:text-customgreen-300">
          {t("tracking.passport.kicker")}
        </p>
        <div className="mt-3 flex gap-4">
          <div className="w-20 h-20 flex-shrink-0 rounded-xl bg-gray-50 dark:bg-gray-900 flex items-center justify-center p-1">
            {passport.image ? (
              <img src={passport.image} alt="" className="object-contain w-full h-full" />
            ) : (
              <span className="material-symbols-outlined text-3xl text-gray-300 dark:text-gray-600" aria-hidden="true">
                devices
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold leading-tight text-gray-900 dark:text-white break-words">{name}</h1>
            {passport.category && (
              <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-300">{passport.category}</p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge
                color={STATUS_COLORS[passport.status]}
                variant="light"
                size="lg"
                style={{ textTransform: "none" }}
              >
                {t(`tracking.status.${passport.status}`)}
              </Badge>
              <span className="font-mono text-sm font-semibold tracking-wide text-gray-800 dark:text-gray-100 bg-gray-100 dark:bg-gray-700 rounded-md px-2 py-0.5">
                {passport.code}
              </span>
            </div>
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-200 dark:bg-gray-700">
          <Fact label={t("tracking.device.interventions")} value={passport.interventions} />
          <Fact label={t("tracking.device.partsReplaced")} value={passport.partsReplaced} />
          <Fact
            label={t("personalDevices.visualCondition")}
            value={
              passport.visualCondition === "unknown"
                ? t("tracking.passport.unknown")
                : t(VISUAL_KEYS[passport.visualCondition])
            }
          />
          <Fact
            label={t("tracking.passport.acquired")}
            value={passport.acquiredYear ?? t("tracking.passport.unknown")}
          />
        </dl>
      </section>

      <section className={`${CARD} p-4 sm:p-6`}>
        <h2 className="mb-4 text-base font-semibold text-gray-900 dark:text-white">{t("tracking.passport.history")}</h2>
        {passport.entries.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">{t("tracking.events.empty")}</p>
        ) : (
          <ol>
            {passport.entries.map((entry, i) => (
              <Entry key={i} code={passport.code} entry={entry} last={i === passport.entries.length - 1} />
            ))}
          </ol>
        )}
        <p className="mt-6 text-xs text-gray-500 dark:text-gray-400">{t("tracking.passport.disclaimer")}</p>
      </section>
    </>
  );
};

const Fact = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="bg-white dark:bg-gray-800 px-4 py-3">
    <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</dt>
    <dd className="mt-1 text-base font-semibold text-gray-900 dark:text-white tabular-nums">{value}</dd>
  </div>
);

/** One entry: its date, what happened, who vouches for it, its parts and photos. */
const Entry = ({ code, entry, last }: { code: string; entry: PassportEntry; last: boolean }) => {
  const { t, i18n } = useTranslation();
  const statusBadge = (status: Passport["status"]) => (
    <Badge size="sm" variant="light" color={STATUS_COLORS[status]} style={{ textTransform: "none" }}>
      {t(`tracking.status.${status}`)}
    </Badge>
  );
  const verified = entry.source === "verified";
  return (
    <li className="flex gap-3">
      <div className="flex flex-shrink-0 flex-col items-center">
        <span className={`flex items-center justify-center w-9 h-9 rounded-lg ${eventTile(entry.type)}`}>
          <span className="material-symbols-outlined text-lg" aria-hidden="true">
            {EVENT_ICONS[entry.type]}
          </span>
        </span>
        {!last && <span className="flex-1 w-px my-1 bg-gray-200 dark:bg-gray-700" aria-hidden="true" />}
      </div>
      <div className={`min-w-0 flex-1 pt-1 ${last ? "" : "pb-6"}`}>
        <p className="text-xs text-gray-500 dark:text-gray-400">{formatDay(entry.occurredAt, i18n.language)}</p>
        {entry.status?.to ? (
          <div className="mt-1 space-y-1">
            <p className="text-sm font-medium text-gray-600 dark:text-gray-300">
              {t("tracking.events.types.status_changed")}
            </p>
            <p className="flex flex-wrap items-center gap-1.5">
              {entry.status.from && statusBadge(entry.status.from)}
              {entry.status.from && (
                <span className="material-symbols-outlined text-sm text-gray-400" aria-hidden="true">
                  arrow_forward
                </span>
              )}
              {statusBadge(entry.status.to)}
            </p>
          </div>
        ) : (
          <>
            <p className="mt-0.5 text-sm font-semibold text-gray-900 dark:text-white break-words">
              {entry.description || journeyTitle(entry.journey, t) || t(`tracking.events.types.${entry.type}`)}
            </p>
            {(entry.description || journeyTitle(entry.journey, t)) && (
              <p className="text-xs text-gray-500 dark:text-gray-400">{t(`tracking.events.types.${entry.type}`)}</p>
            )}
          </>
        )}
        {entry.source !== "system" && (
          <p
            className={`mt-1 inline-flex items-center gap-0.5 text-xs ${
              verified
                ? "font-medium text-customgreen-700 dark:text-customgreen-300"
                : "text-gray-500 dark:text-gray-400"
            }`}
          >
            <span className="material-symbols-outlined text-sm" aria-hidden="true">
              {verified ? "verified" : "person"}
            </span>
            {verified
              ? entry.verifiedBy
                ? t("tracking.passport.verifiedBy", { organization: entry.verifiedBy })
                : t("tracking.events.sources.verified")
              : t("tracking.passport.declared")}
          </p>
        )}
        {entry.parts.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {entry.parts.map((part, i) => (
              <li
                key={i}
                className="inline-flex items-center gap-1 rounded-full bg-gray-100 dark:bg-gray-700 px-2.5 py-0.5 text-xs text-gray-700 dark:text-gray-200"
              >
                <span className="material-symbols-outlined text-sm text-gray-500 dark:text-gray-400" aria-hidden="true">
                  settings
                </span>
                <span className="font-medium">{part.name}</span>
                {part.condition && (
                  <span className="text-gray-500 dark:text-gray-400">
                    · {t(`tracking.events.conditions.${part.condition}`)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {entry.photos.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2">
            {entry.photos.map((id, i) => {
              const url = passportService.photoUrl(code, id);
              return (
                <li key={id}>
                  <a href={url} target="_blank" rel="noopener noreferrer" className="block">
                    <img
                      src={url}
                      alt={t("tracking.passport.photo", { n: i + 1 })}
                      loading="lazy"
                      className="w-20 h-20 object-cover rounded-lg border border-gray-200 dark:border-gray-700"
                    />
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </li>
  );
};

export default PublicPassport;
