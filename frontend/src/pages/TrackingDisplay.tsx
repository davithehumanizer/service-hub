import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Link, Redirect, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ActionIcon, Loader, Tooltip } from "@mantine/core";
import { RootState } from "../stores/globalStore";
import { selectUserType } from "../stores/authSlice";
import { Dashboard, trackingService } from "../services/trackingService";
import { useMembership } from "../components/Tracking/SpaceSelector";
import { EVENT_ICONS, eventTile, eventTitle, formatDay, formatKg, timeAgo } from "../components/Tracking/trackingLabels";

const REFRESH_MS = 15_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * An organization's impact and latest entries on a screen in its workshop or
 * shop (docs/device-tracking.md §6.7): read from afar, refreshed every 15 s,
 * and nothing that is not for anyone passing by to read: no cost, note,
 * duration, nickname, person or photo. The server says who may see it.
 */
const TrackingDisplay = () => {
  const { t, i18n } = useTranslation();
  const asked = new URLSearchParams(useLocation().search).get("since");
  const since = asked && DAY.test(asked) ? asked : undefined;
  const user = useSelector((state: RootState) => state.auth.user);
  const userType = useSelector(selectUserType);
  const membership = useMembership();
  const allowed = Boolean(user) && userType !== "contributor";
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [fullscreen, setFullscreen] = useState(Boolean(document.fullscreenElement));

  const read = useCallback(
    (refresh = false) =>
      trackingService
        .dashboard("organization", since, refresh)
        .then((found) => {
          setDashboard(found);
          setRefusal(null);
          setOffline(false);
          setUpdatedAt(new Date());
        })
        .catch((message: string) => {
          // Refused: not a member, or a day that is none. Otherwise the last figures stay.
          if (message === "NOT_IN_AN_ORGANIZATION" || /day/i.test(message)) setRefusal(message);
          else setOffline(true);
        }),
    [since],
  );

  useEffect(() => {
    if (!allowed) return;
    read();
    const timer = setInterval(() => read(true), REFRESH_MS);
    return () => clearInterval(timer);
  }, [allowed, read]);

  useEffect(() => {
    const changed = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  if (!user) return <Redirect to="/login" />;
  if (!allowed) return <Redirect to="/app/home" />;

  const toggleFullscreen = () =>
    document.fullscreenElement
      ? document.exitFullscreen().catch(() => undefined)
      : document.documentElement.requestFullscreen().catch(() => undefined);

  if (refusal) {
    return (
      <div className="min-h-screen font-montserrat bg-gray-50 dark:bg-gray-900 flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-4">
          <span className="material-symbols-outlined text-5xl text-gray-400 dark:text-gray-500" aria-hidden="true">
            tv_off
          </span>
          <p className="text-lg text-gray-800 dark:text-gray-100">
            {refusal === "NOT_IN_AN_ORGANIZATION" ? t("tracking.display.membersOnly") : t("tracking.display.badDay")}
          </p>
          <Link
            to="/app/tracking"
            className="inline-block text-sm font-semibold text-customgreen-700 dark:text-customgreen-300 hover:underline"
          >
            {t("tracking.display.back")}
          </Link>
        </div>
      </div>
    );
  }

  const impact = dashboard?.organization?.impact;
  const number = (n: number) => new Intl.NumberFormat(i18n.language).format(n);
  const co2Note = !impact
    ? undefined
    : impact.repaired && impact.co2Kg == null
      ? t("tracking.dashboard.co2None")
      : impact.estimatedOn < impact.repaired
        ? t("tracking.dashboard.co2On", { count: impact.estimatedOn, total: impact.repaired })
        : impact.repaired
          ? t("tracking.dashboard.co2Estimate")
          : undefined;

  return (
    <div className="min-h-screen font-montserrat bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white flex flex-col">
      <header className="px-6 lg:px-10 py-5 flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
        <div className="min-w-0">
          <p className="text-2xl lg:text-3xl font-bold truncate">{membership?.name ?? " "}</p>
          <p className="mt-1 text-base lg:text-lg text-gray-600 dark:text-gray-300">
            {impact ? t("tracking.display.since", { date: formatDay(impact.since, i18n.language) }) : " "}
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
          <span aria-live="polite">
            {offline
              ? t("tracking.display.offline")
              : updatedAt &&
                t("tracking.display.updatedAt", {
                  time: updatedAt.toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" }),
                })}
          </span>
          <Tooltip label={fullscreen ? t("tracking.display.exitFullscreen") : t("tracking.display.fullscreen")}>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="lg"
              onClick={toggleFullscreen}
              aria-label={fullscreen ? t("tracking.display.exitFullscreen") : t("tracking.display.fullscreen")}
            >
              <span className="material-symbols-outlined text-xl">{fullscreen ? "fullscreen_exit" : "fullscreen"}</span>
            </ActionIcon>
          </Tooltip>
          {!fullscreen && (
            <Tooltip label={t("tracking.display.back")}>
              <ActionIcon
                component={Link}
                to="/app/tracking"
                variant="subtle"
                color="gray"
                size="lg"
                aria-label={t("tracking.display.back")}
              >
                <span className="material-symbols-outlined text-xl">close</span>
              </ActionIcon>
            </Tooltip>
          )}
        </div>
      </header>

      {!dashboard ? (
        <div className="flex-1 flex items-center justify-center">
          <Loader />
        </div>
      ) : (
        <main className="flex-1 grid grid-cols-1 lg:grid-cols-5 gap-6 lg:gap-10 p-6 lg:p-10">
          <section className="lg:col-span-3 flex flex-col justify-center gap-6 lg:gap-10" aria-label={t("tracking.dashboard.impact")}>
            {impact && (
              <>
                <BigFigure icon="build" label={t("tracking.dashboard.repaired")} value={number(impact.repaired)} />
                <BigFigure
                  icon="eco"
                  label={t("tracking.dashboard.co2")}
                  value={impact.co2Kg != null ? formatKg(impact.co2Kg, i18n.language) : impact.repaired ? "—" : formatKg(0, i18n.language)}
                  note={co2Note}
                />
                <BigFigure icon="recycling" label={t("tracking.dashboard.partsReused")} value={number(impact.partsReused)} />
              </>
            )}
          </section>

          <section className="lg:col-span-2 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-6 lg:p-8">
            <h2 className="text-xl lg:text-2xl font-bold">{t("tracking.display.latest")}</h2>
            {dashboard.recent.length ? (
              <ul className="mt-4 divide-y divide-gray-100 dark:divide-gray-700">
                {dashboard.recent.map((entry, i) => (
                  <li key={`${entry.code}-${entry.createdAt}-${i}`} className="py-4 flex items-center gap-4">
                    <span className={`flex flex-shrink-0 items-center justify-center w-12 h-12 rounded-xl ${eventTile(entry.type)}`}>
                      <span className="material-symbols-outlined text-2xl" aria-hidden="true">
                        {EVENT_ICONS[entry.type]}
                      </span>
                    </span>
                    <div className="min-w-0 flex-1">
                      {/* The kind of entry only: what was typed in is not for a passer-by. */}
                      <p className="text-lg lg:text-xl font-semibold break-words">
                        {eventTitle(
                          {
                            type: entry.type,
                            description: null,
                            data: entry.status && { from: entry.status.from ?? undefined, to: entry.status.to },
                          },
                          t,
                        )}
                      </p>
                      <p className="mt-0.5 text-base text-gray-600 dark:text-gray-300 truncate">
                        {entry.device || t("personalDevices.modelGone")}
                      </p>
                    </div>
                    <p className="flex-shrink-0 text-base text-gray-500 dark:text-gray-400">
                      {timeAgo(entry.createdAt, i18n.language, t)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-lg text-gray-500 dark:text-gray-400">{t("tracking.display.empty")}</p>
            )}
          </section>
        </main>
      )}
    </div>
  );
};

const BigFigure = ({ icon, label, value, note }: { icon: string; label: string; value: string; note?: string }) => (
  <div className="flex items-center gap-6">
    <span className="flex flex-shrink-0 items-center justify-center w-16 h-16 lg:w-20 lg:h-20 rounded-2xl bg-gradient-to-br from-green-50 to-green-100 text-green-700 dark:from-green-900 dark:to-green-800 dark:text-green-300">
      <span className="material-symbols-outlined text-4xl lg:text-5xl" aria-hidden="true">
        {icon}
      </span>
    </span>
    <div className="min-w-0">
      <p className="text-6xl xl:text-8xl font-bold leading-none">{value}</p>
      <p className="mt-2 text-xl lg:text-2xl text-gray-700 dark:text-gray-200">{label}</p>
      {note && <p className="mt-1 text-base text-gray-500 dark:text-gray-400">{note}</p>}
    </div>
  </div>
);

export default TrackingDisplay;
