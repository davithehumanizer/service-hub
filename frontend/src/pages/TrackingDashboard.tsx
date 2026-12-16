import { FormEvent, ReactNode, useContext, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Link, Redirect, useHistory } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ActionIcon, Badge, Button, SegmentedControl, TextInput } from "@mantine/core";
import { WindmillContext } from "@windmill/react-ui";
import { RootState } from "../stores/globalStore";
import { selectUserType } from "../stores/authSlice";
import { selectSpace } from "../stores/trackingSlice";
import {
  DEVICE_STATUSES,
  Dashboard,
  DashboardEntry,
  DeviceStatus,
  OrganizationDashboard,
  StaleDevice,
  Transfer,
  trackingService,
} from "../services/trackingService";
import { OrganizationRequest, organizationService } from "../services/organizationService";
import SpaceSelector from "../components/Tracking/SpaceSelector";
import DevicePicture from "../components/Tracking/DevicePicture";
import {
  CARD,
  EVENT_ICONS,
  STATUS_COLORS,
  daysSince,
  eventTile,
  eventTitle,
  formatCost,
  formatDay,
  formatDuration,
  formatKg,
  modelName,
  timeAgo,
  todayLocal,
} from "../components/Tracking/trackingLabels";

const PERIODS = ["today", "7", "30", "since"] as const;
type Period = (typeof PERIODS)[number];
const INACTIVE: DeviceStatus[] = ["left", "recycled"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** "2024-03-18" less n days. */
const daysBefore = (day: string, n: number) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - n);
  return date.toISOString().slice(0, 10);
};

const sinceOf = (period: Period, chosen: string) =>
  period === "today" ? todayLocal() : period === "since" ? chosen : daysBefore(todayLocal(), Number(period));

const activeOf = (byStatus: Dashboard["byStatus"]) =>
  DEVICE_STATUSES.filter((s) => !INACTIVE.includes(s)).reduce((sum, s) => sum + (byStatus[s] ?? 0), 0);

/**
 * A space at a glance (docs/device-tracking.md §6.7): one's devices and
 * latest interventions; an organization's figures, what waits, what was done
 * and what it avoided.
 */
const TrackingDashboard = () => {
  const { t } = useTranslation();
  const history = useHistory();
  const user = useSelector((state: RootState) => state.auth.user);
  const userType = useSelector(selectUserType);
  const membership = useSelector((state: RootState) => state.tracking.membership);
  const space = useSelector(selectSpace);
  const allowed = Boolean(user) && userType !== "contributor";
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [period, setPeriod] = useState<Period>("30");
  const [chosen, setChosen] = useState(() => daysBefore(todayLocal(), 30));
  const [pending, setPending] = useState(0);
  const [incoming, setIncoming] = useState<Transfer[]>([]);
  const [outgoing, setOutgoing] = useState<Transfer[]>([]);
  const [typed, setTyped] = useState("");
  const [asked, setAsked] = useState<OrganizationRequest | null>(null);
  const since = sinceOf(period, chosen);
  const sinceValid = DAY.test(since) && since <= todayLocal();
  const manager = space === "organization" && membership?.role === "manager";

  useEffect(() => {
    if (!allowed || (space === "organization" && !sinceValid)) return;
    let current = true;
    setLoading(true);
    setFailed(false);
    trackingService
      .dashboard(space, space === "organization" ? since : undefined)
      .then((found) => current && setDashboard(found))
      .catch(() => current && setFailed(true))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [allowed, space, since, sinceValid, attempt]);

  // Invitations are a manager's to see.
  useEffect(() => {
    setPending(0);
    if (!manager || !membership) return;
    let current = true;
    organizationService
      .invitations(membership.organizationId)
      .then((list) => current && setPending(list.filter((i) => i.status === "pending").length))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [manager, membership]);

  // Someone in no organization may ask for one: the card says when a request waits.
  const inNone = allowed && !membership;
  useEffect(() => {
    setAsked(null);
    if (!inNone) return;
    let current = true;
    organizationService.requests
      .mine()
      .then(({ request }) => current && setAsked(request))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [inNone]);

  // Offers to the account, whatever the space; and this space's own, still pending.
  useEffect(() => {
    setOutgoing([]);
    if (!allowed) return;
    let current = true;
    trackingService
      .transfers("incoming")
      .then((list) => current && setIncoming(list))
      .catch(() => undefined);
    trackingService
      .transfers("outgoing", space)
      .then((list) => current && setOutgoing(list))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [allowed, space]);

  if (!user) return <Redirect to="/login" />;
  if (!allowed) return <Redirect to="/app/home" />;

  // What another space answered is not shown in this one.
  const shown = dashboard?.space === space ? dashboard : null;
  const active = shown ? activeOf(shown.byStatus) : null;

  const find = (event: FormEvent) => {
    event.preventDefault();
    const q = typed.trim();
    history.push(q ? `/app/tracking/devices?q=${encodeURIComponent(q)}` : "/app/tracking/devices");
  };

  return (
    <div className="w-full py-8 space-y-6">
      <div className={`${CARD} p-4 sm:p-6 space-y-5`}>
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-4">
          <div className="flex flex-shrink-0 items-center gap-4">
            <span className="flex flex-shrink-0 items-center justify-center w-11 h-11 rounded-lg bg-gradient-to-br from-blue-50 to-blue-100 text-blue-600 dark:from-blue-900 dark:to-blue-800 dark:text-blue-300">
              <span className="material-symbols-outlined text-2xl" aria-hidden="true">
                space_dashboard
              </span>
            </span>
            <div>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{t("tracking.dashboard.title")}</h1>
              <p className="text-sm text-gray-600 dark:text-gray-400">
                {space === "organization" && membership
                  ? t("tracking.dashboard.subtitleOrganization", { name: membership.name })
                  : t("tracking.dashboard.subtitlePersonal")}
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <SpaceSelector />
            {/* The list opens on the active ones, counted here; on all of them when none is. */}
            {!(shown && !Object.values(shown.byStatus).some(Boolean)) && (
              <Button
                component={Link}
                to={active === 0 ? "/app/tracking/devices?activity=all" : "/app/tracking/devices"}
                variant="default"
                leftSection={<span className="material-symbols-outlined text-base">devices</span>}
                rightSection={active ? <span className="text-xs font-semibold tabular-nums">{active}</span> : null}
              >
                {t("tracking.dashboard.seeDevices")}
              </Button>
            )}
            <Button
              component={Link}
              to="/app/tracking/new"
              leftSection={<span className="material-symbols-outlined text-base">add</span>}
            >
              {t("tracking.registerDevice")}
            </Button>
          </div>
        </div>
        <form role="search" onSubmit={find}>
          <TextInput
            aria-label={t("tracking.dashboard.find")}
            placeholder={t("tracking.dashboard.findPlaceholder")}
            value={typed}
            onChange={(e) => setTyped(e.currentTarget.value)}
            leftSection={<span className="material-symbols-outlined text-base">search</span>}
            rightSection={
              <ActionIcon type="submit" variant="subtle" color="gray" aria-label={t("tracking.dashboard.findSubmit")}>
                <span className="material-symbols-outlined text-base">arrow_forward</span>
              </ActionIcon>
            }
          />
        </form>
      </div>

      {pending > 0 && (
        <div className={`${CARD} px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2`}>
          <span className="material-symbols-outlined text-xl text-gray-500 dark:text-gray-400" aria-hidden="true">
            mail
          </span>
          <p className="flex-1 text-sm text-gray-700 dark:text-gray-200">
            {t("tracking.dashboard.pendingInvitations", { count: pending })}
          </p>
          <Link
            to="/app/tracking/organization"
            className="text-sm font-semibold text-customgreen-700 dark:text-customgreen-300 hover:underline focus:outline-none focus:ring-2 focus:ring-customgreen-500 rounded"
          >
            {t("tracking.dashboard.manage")}
          </Link>
        </div>
      )}

      {incoming.length > 0 && <Transfers transfers={incoming} incoming />}
      {outgoing.length > 0 && <Transfers transfers={outgoing} />}

      {failed && !shown && (
        <div className={`${CARD} p-6 text-center space-y-3`}>
          <p className="text-gray-700 dark:text-gray-300">{t("tracking.dashboard.loadFailed")}</p>
          <Button variant="default" onClick={() => setAttempt((n) => n + 1)}>
            {t("tracking.dashboard.retry")}
          </Button>
        </div>
      )}

      {!failed && !shown && <Skeleton organization={space === "organization"} />}

      {shown && !shown.organization && <Personal dashboard={shown} />}

      {shown && !shown.organization && inNone && <AskOrganization asked={asked} />}

      {shown?.organization && (
        <OrganizationView
          dashboard={shown}
          organization={shown.organization}
          impact={
            <Impact
              impact={shown.organization.impact}
              period={period}
              onPeriod={setPeriod}
              chosen={chosen}
              onChosen={setChosen}
              refreshing={loading}
            />
          }
        />
      )}
    </div>
  );
};

/* ---------- One's own space ---------- */

const Personal = ({ dashboard }: { dashboard: Dashboard }) => {
  const { t } = useTranslation();
  const held = Object.values(dashboard.byStatus).reduce((sum, n) => sum + (n ?? 0), 0);

  if (!held) {
    return (
      <section className={`${CARD} px-6 py-10 text-center`}>
        <span className="material-symbols-outlined text-4xl text-blue-500 dark:text-blue-300" aria-hidden="true">
          devices
        </span>
        <h2 className="mt-3 text-lg font-semibold text-gray-900 dark:text-white">{t("tracking.dashboard.emptyTitle")}</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-300 max-w-md mx-auto">{t("tracking.dashboard.emptyText")}</p>
      </section>
    );
  }

  return (
    <>
      <section className={`${CARD} p-4 sm:p-6`}>
        <h2 className="mb-4 text-base font-semibold text-gray-900 dark:text-white">{t("tracking.dashboard.yourDevices")}</h2>
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-200 dark:bg-gray-700">
          <Figure label={t("tracking.dashboard.followed")} value={activeOf(dashboard.byStatus)} to="/app/tracking/devices" />
          <Figure
            label={t("tracking.status.broken")}
            value={dashboard.byStatus.broken ?? 0}
            to="/app/tracking/devices?status=broken"
          />
          <Figure
            label={t("tracking.status.in_repair")}
            value={dashboard.byStatus.in_repair ?? 0}
            to="/app/tracking/devices?status=in_repair"
          />
        </div>
      </section>

      <section className={`${CARD} p-4 sm:p-6`}>
        <h2 className="mb-2 text-base font-semibold text-gray-900 dark:text-white">{t("tracking.dashboard.latestInterventions")}</h2>
        {dashboard.recent.length ? (
          <ul className="divide-y divide-gray-100 dark:divide-gray-700">
            {dashboard.recent.map((entry, i) => (
              <Entry key={`${entry.code}-${entry.createdAt}-${i}`} entry={entry} />
            ))}
          </ul>
        ) : (
          <p className="py-4 text-sm text-gray-500 dark:text-gray-400">{t("tracking.dashboard.noInterventions")}</p>
        )}
      </section>
    </>
  );
};

/** For someone in no organization (docs/device-tracking.md §6.16). */
const AskOrganization = ({ asked }: { asked: OrganizationRequest | null }) => {
  const { t } = useTranslation();
  const pending = asked?.status === "pending";
  return (
    <section className={`${CARD} p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4`}>
      <span className="flex flex-shrink-0 items-center justify-center w-11 h-11 rounded-lg bg-gradient-to-br from-blue-50 to-blue-100 text-blue-600 dark:from-blue-900 dark:to-blue-800 dark:text-blue-300">
        <span className="material-symbols-outlined text-2xl" aria-hidden="true">
          {pending ? "hourglass_top" : "apartment"}
        </span>
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">
          {pending
            ? t("tracking.dashboard.askOrganization.pending", { name: asked.name })
            : t("tracking.dashboard.askOrganization.title")}
        </h2>
        {!pending && (
          <p className="text-sm text-gray-600 dark:text-gray-400">{t("tracking.dashboard.askOrganization.text")}</p>
        )}
      </div>
      <Button component={Link} to="/app/tracking/organization" variant={pending ? "default" : "filled"} className="flex-shrink-0">
        {pending ? t("tracking.dashboard.askOrganization.see") : t("tracking.dashboard.askOrganization.button")}
      </Button>
    </section>
  );
};

/* ---------- An organization's space ---------- */

const OrganizationView = ({
  dashboard,
  organization,
  impact,
}: {
  dashboard: Dashboard;
  organization: OrganizationDashboard;
  impact: ReactNode;
}) => {
  const { t, i18n } = useTranslation();
  const { month, timeToSale } = organization;
  const number = (n: number) => new Intl.NumberFormat(i18n.language).format(n);

  return (
    <>
      <section className={`${CARD} p-4 sm:p-6`}>
        <h2 className="mb-4 text-base font-semibold text-gray-900 dark:text-white">{t("tracking.dashboard.lastDays")}</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-px overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-200 dark:bg-gray-700">
          <Figure
            label={t("tracking.dashboard.active")}
            value={number(month.active)}
            hint={t("tracking.dashboard.now")}
            to="/app/tracking/devices"
          />
          <Figure label={t("tracking.dashboard.received")} value={number(month.received)} />
          <Figure label={t("tracking.dashboard.released")} value={number(month.released)} />
          <Figure label={t("tracking.dashboard.interventions")} value={number(month.interventions)} />
          <Figure
            label={t("tracking.dashboard.timeSpent")}
            value={month.minutesSpent ? formatDuration(month.minutesSpent, t) : "—"}
          />
          <Figure label={t("tracking.dashboard.cost")} value={month.cost ? formatCost(month.cost, i18n.language) : "—"} />
        </div>
        <p className="mt-4 text-sm text-gray-600 dark:text-gray-300">
          <span className="text-gray-500 dark:text-gray-400">{t("tracking.dashboard.timeToSale")} </span>
          {timeToSale.averageDays != null ? (
            <>
              <span className="font-semibold text-gray-900 dark:text-white">
                {timeToSale.averageDays < 1
                  ? t("tracking.dashboard.underADay")
                  : t("tracking.dashboard.days", {
                      count: timeToSale.averageDays,
                      days: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(
                        timeToSale.averageDays,
                      ),
                    })}
              </span>{" "}
              · {t("tracking.dashboard.timeToSaleOn", { count: timeToSale.devices })}
            </>
          ) : (
            t("tracking.dashboard.timeToSaleNone")
          )}
        </p>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Stale stale={organization.stale} />
        <ByStatus byStatus={dashboard.byStatus} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className={`${CARD} p-4 sm:p-6 lg:col-span-2`}>
          <h2 className="mb-2 text-base font-semibold text-gray-900 dark:text-white">{t("tracking.dashboard.activity")}</h2>
          {dashboard.recent.length ? (
            <ul className="divide-y divide-gray-100 dark:divide-gray-700">
              {dashboard.recent.map((entry, i) => (
                <Entry key={`${entry.code}-${entry.createdAt}-${i}`} entry={entry} organization />
              ))}
            </ul>
          ) : (
            <p className="py-4 text-sm text-gray-500 dark:text-gray-400">{t("tracking.dashboard.noActivity")}</p>
          )}
        </section>
        {impact}
      </div>
    </>
  );
};

/** What has waited too long in one status, the oldest first. */
const Stale = ({ stale }: { stale: OrganizationDashboard["stale"] }) => {
  const { t } = useTranslation();
  return (
    <section className={`${CARD} p-4 sm:p-6 lg:col-span-2`}>
      <div className="flex items-center gap-2">
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">{t("tracking.dashboard.stale")}</h2>
        {stale.total > 0 && (
          <span className="px-2 rounded-full bg-gray-100 dark:bg-gray-700 text-xs font-semibold leading-5 text-gray-700 dark:text-gray-200 tabular-nums">
            {stale.total}
          </span>
        )}
      </div>
      <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">{t("tracking.dashboard.staleHint")}</p>
      {stale.items.length ? (
        <>
          <ul className="mt-3 divide-y divide-gray-100 dark:divide-gray-700">
            {stale.items.map((device) => (
              <li key={device.code}>
                <StaleRow device={device} />
              </li>
            ))}
          </ul>
          {stale.total > stale.items.length && (
            <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
              {t("tracking.dashboard.staleMore", { shown: stale.items.length, total: stale.total })}
            </p>
          )}
        </>
      ) : (
        <p className="mt-4 flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
          <span className="material-symbols-outlined text-xl text-gray-400 dark:text-gray-500" aria-hidden="true">
            task_alt
          </span>
          {t("tracking.dashboard.staleNone")}
        </p>
      )}
    </section>
  );
};

const StaleRow = ({ device }: { device: StaleDevice }) => {
  const { t } = useTranslation();
  const name = device.nickname || device.device || t("personalDevices.modelGone");
  return (
    <Link
      to={`/app/tracking/devices/${device.code}`}
      className="-mx-2 px-2 py-3 flex items-center gap-3 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-customgreen-500"
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{name}</p>
        <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400 truncate">
          <span className="font-mono">{device.code}</span>
          {device.nickname && device.device ? ` · ${device.device}` : ""}
        </p>
      </div>
      <div className="flex-shrink-0 text-right space-y-1">
        <Badge color={STATUS_COLORS[device.status]} variant="light" style={{ textTransform: "none" }}>
          {t(`tracking.status.${device.status}`)}
        </Badge>
        <p className="text-xs text-gray-500 dark:text-gray-400">{t("tracking.forDays", { count: daysSince(device.since) })}</p>
      </div>
    </Link>
  );
};

/**
 * Ring colours: the badges' hues, stepped so that neighbours stay apart in
 * both themes and under colour-blindness; the two inactive statuses in grey.
 */
const RING: Record<"light" | "dark", Record<DeviceStatus, string>> = {
  light: {
    received: "#257de0",
    in_use: "#008a17",
    broken: "#ec4647",
    in_repair: "#f2a600",
    ready_for_sale: "#00b894",
    left: "#5c5c5c",
    recycled: "#b4b4b4",
  },
  dark: {
    received: "#338ced",
    in_use: "#08931d",
    broken: "#f07575",
    in_repair: "#e0a512",
    ready_for_sale: "#00a888",
    left: "#c4c4c4",
    recycled: "#767676",
  },
};
const RING_SIZE = 176;
const RING_WIDTH = 22;
const RING_GAP = 2;

/** The share of each status as a ring; a segment or a legend row opens the list filtered on it. */
const ByStatus = ({ byStatus }: { byStatus: Dashboard["byStatus"] }) => {
  const { t, i18n } = useTranslation();
  const history = useHistory();
  const { mode } = useContext(WindmillContext);
  const [hovered, setHovered] = useState<DeviceStatus | null>(null);
  const colors = RING[mode === "dark" ? "dark" : "light"];
  const total = DEVICE_STATUSES.reduce((sum, s) => sum + (byStatus[s] ?? 0), 0);
  const percent = (n: number) =>
    new Intl.NumberFormat(i18n.language, { style: "percent", maximumFractionDigits: 0 }).format(total ? n / total : 0);
  const listOf = (status: DeviceStatus) => `/app/tracking/devices?status=${status}`;

  const radius = (RING_SIZE - RING_WIDTH) / 2;
  const circumference = 2 * Math.PI * radius;
  const present = DEVICE_STATUSES.filter((s) => (byStatus[s] ?? 0) > 0);
  const gap = present.length > 1 ? RING_GAP : 0;
  let offset = 0;
  const segments = present.map((status) => {
    const length = ((byStatus[status] ?? 0) / total) * circumference;
    const segment = { status, offset, length: Math.max(length - gap, 1) };
    offset += length;
    return segment;
  });
  const shown = hovered ? byStatus[hovered] ?? 0 : total;

  return (
    <section className={`${CARD} p-4 sm:p-6`}>
      <h2 className="text-base font-semibold text-gray-900 dark:text-white">{t("tracking.dashboard.byStatus")}</h2>
      <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">{t("tracking.dashboard.byStatusHint")}</p>
      <div className="mt-4 relative mx-auto" style={{ width: RING_SIZE, height: RING_SIZE }}>
        <svg width={RING_SIZE} height={RING_SIZE} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`} aria-hidden="true">
          <g transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}>
            {!segments.length && (
              <circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={radius}
                fill="none"
                strokeWidth={RING_WIDTH}
                className="text-gray-100 dark:text-gray-700"
                stroke="currentColor"
              />
            )}
            {segments.map(({ status, offset: start, length }) => (
              <circle
                key={status}
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={radius}
                fill="none"
                stroke={colors[status]}
                strokeWidth={RING_WIDTH}
                strokeDasharray={`${length} ${circumference - length}`}
                strokeDashoffset={-start}
                className="cursor-pointer transition-opacity duration-150"
                style={{ opacity: hovered && hovered !== status ? 0.3 : 1 }}
                onMouseEnter={() => setHovered(status)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => history.push(listOf(status))}
              />
            ))}
          </g>
        </svg>
        {/* The hole opens them all, those gone or recycled included, as the total counts them. */}
        {total > 0 && (
          <Link
            to="/app/tracking/devices?activity=all"
            aria-label={t("tracking.dashboard.seeAll", { count: total })}
            title={t("tracking.dashboard.seeAll", { count: total })}
            className="absolute rounded-full hover:bg-gray-50 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-customgreen-500 transition-colors duration-150"
            style={{ inset: RING_WIDTH + RING_GAP }}
          />
        )}
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none" aria-hidden="true">
          <span className="text-3xl font-semibold text-gray-900 dark:text-white tabular-nums">{shown}</span>
          <span className="mt-0.5 max-w-full px-8 text-xs text-gray-500 dark:text-gray-400 truncate">
            {hovered ? t(`tracking.status.${hovered}`) : t("tracking.dashboard.devicesWord", { count: total })}
          </span>
        </div>
      </div>
      <ul className="mt-4">
        {DEVICE_STATUSES.map((status) => {
          const count = byStatus[status] ?? 0;
          const label = t(`tracking.status.${status}`);
          const row = (
            <>
              <span
                className="w-2.5 h-2.5 flex-shrink-0 rounded-sm"
                style={{ backgroundColor: count ? colors[status] : "transparent", boxShadow: count ? undefined : `inset 0 0 0 1px ${colors[status]}` }}
                aria-hidden="true"
              />
              <span className={`flex-1 min-w-0 truncate ${count ? "text-gray-800 dark:text-gray-100" : "text-gray-400 dark:text-gray-500"}`}>
                {label}
              </span>
              {count > 0 && <span className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">{percent(count)}</span>}
              <span
                className={`w-8 text-right font-semibold tabular-nums ${count ? "text-gray-900 dark:text-white" : "text-gray-400 dark:text-gray-500"}`}
              >
                {count}
              </span>
            </>
          );
          return (
            <li key={status}>
              {count ? (
                <Link
                  to={listOf(status)}
                  aria-label={t("tracking.dashboard.openStatus", { status: label, count })}
                  onMouseEnter={() => setHovered(status)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(status)}
                  onBlur={() => setHovered(null)}
                  className={`-mx-2 px-2 py-1.5 flex items-center gap-3 rounded-lg text-sm transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-customgreen-500 ${
                    hovered === status ? "bg-gray-50 dark:bg-gray-700" : ""
                  }`}
                >
                  {row}
                </Link>
              ) : (
                <div className="-mx-2 px-2 py-1.5 flex items-center gap-3 text-sm">{row}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

/** Repairs, CO2e and parts since the day chosen. */
const Impact = ({
  impact,
  period,
  onPeriod,
  chosen,
  onChosen,
  refreshing,
}: {
  impact: OrganizationDashboard["impact"];
  period: Period;
  onPeriod: (period: Period) => void;
  chosen: string;
  onChosen: (day: string) => void;
  refreshing: boolean;
}) => {
  const { t, i18n } = useTranslation();
  const number = (n: number) => new Intl.NumberFormat(i18n.language).format(n);
  const co2Note =
    impact.repaired === 0
      ? undefined
      : impact.co2Kg == null
        ? t("tracking.dashboard.co2None")
        : impact.estimatedOn < impact.repaired
          ? t("tracking.dashboard.co2On", { count: impact.estimatedOn, total: impact.repaired })
          : t("tracking.dashboard.co2Estimate");
  return (
    <section className={`${CARD} p-4 sm:p-6`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex flex-shrink-0 items-center justify-center w-9 h-9 rounded-lg bg-gradient-to-br from-green-50 to-green-100 text-green-700 dark:from-green-900 dark:to-green-800 dark:text-green-300">
            <span className="material-symbols-outlined text-xl" aria-hidden="true">
              eco
            </span>
          </span>
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">{t("tracking.dashboard.impact")}</h2>
        </div>
        <Link
          to={`/app/tracking/display?since=${impact.since}`}
          className="flex items-center gap-1 text-sm font-medium text-customgreen-700 dark:text-customgreen-300 hover:underline focus:outline-none focus:ring-2 focus:ring-customgreen-500 rounded"
        >
          <span className="material-symbols-outlined text-base" aria-hidden="true">
            tv
          </span>
          {t("tracking.dashboard.display")}
        </Link>
      </div>

      <SegmentedControl
        className="mt-4"
        fullWidth
        size="xs"
        aria-label={t("tracking.dashboard.period")}
        value={period}
        onChange={(value) => onPeriod(value as Period)}
        data={PERIODS.map((value) => ({ value, label: t(`tracking.dashboard.periods.${value}`) }))}
      />
      {period === "since" ? (
        <TextInput
          className="mt-2"
          type="date"
          size="xs"
          aria-label={t("tracking.dashboard.sinceDay")}
          value={chosen}
          max={todayLocal()}
          onChange={(e) => onChosen(e.currentTarget.value)}
        />
      ) : null}
      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
        {t("tracking.dashboard.since", { date: formatDay(impact.since, i18n.language) })}
      </p>

      <dl
        className={`mt-3 divide-y divide-gray-100 dark:divide-gray-700 transition-opacity duration-150 ${refreshing ? "opacity-60" : ""}`}
        aria-busy={refreshing}
      >
        <ImpactFigure
          label={t("tracking.dashboard.repaired")}
          value={number(impact.repaired)}
          note={t("tracking.dashboard.repairedHint")}
        />
        <ImpactFigure
          label={t("tracking.dashboard.co2")}
          value={impact.co2Kg != null ? formatKg(impact.co2Kg, i18n.language) : impact.repaired ? "—" : formatKg(0, i18n.language)}
          note={co2Note}
        />
        <ImpactFigure
          label={t("tracking.dashboard.partsReused")}
          value={number(impact.partsReused)}
          note={t("tracking.dashboard.partsReusedHint")}
        />
      </dl>
    </section>
  );
};

const ImpactFigure = ({ label, value, note }: { label: string; value: string; note?: string }) => (
  <div className="py-3">
    <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</dt>
    <dd className="mt-0.5 text-3xl font-bold leading-tight text-gray-900 dark:text-white">{value}</dd>
    {note && <dd className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{note}</dd>}
  </div>
);

/* ---------- Shared pieces ---------- */

/** Devices offered to the account, to answer; or offered by this space, still pending. */
const Transfers = ({ transfers, incoming = false }: { transfers: Transfer[]; incoming?: boolean }) => {
  const { t, i18n } = useTranslation();
  return (
    <section className={`${CARD} p-4 sm:p-6`}>
      <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-white">
        <span className="material-symbols-outlined text-xl text-blue-600 dark:text-blue-300" aria-hidden="true">
          {incoming ? "move_down" : "move_up"}
        </span>
        {t(incoming ? "tracking.dashboard.transfers.incoming" : "tracking.dashboard.transfers.outgoing", {
          count: transfers.length,
        })}
      </h2>
      <ul className="mt-2">
        {transfers.map((transfer) => (
          <li key={transfer.id}>
            <Link
              to={incoming ? `/app/tracking/transfer?id=${transfer.id}` : `/app/tracking/devices/${transfer.code}`}
              className="-mx-2 px-2 py-3 flex items-center gap-3 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-customgreen-500"
            >
              <DevicePicture model={transfer.model} className="w-10 h-10" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                  {transfer.nickname || modelName(transfer) || t("personalDevices.modelGone")}
                </p>
                <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400 truncate">
                  <span className="font-mono">{transfer.code}</span>
                  {" · "}
                  {incoming
                    ? transfer.from
                      ? t("tracking.dashboard.transfers.from", { from: transfer.from })
                      : t("tracking.dashboard.transfers.fromSomeone")
                    : t("tracking.dashboard.transfers.to", { email: transfer.toEmail })}
                </p>
              </div>
              <div className="flex-shrink-0 text-right text-xs text-gray-500 dark:text-gray-400">
                {transfer.expired ? (
                  <Badge color="orange" variant="light" style={{ textTransform: "none" }}>
                    {t("tracking.dashboard.transfers.expired")}
                  </Badge>
                ) : (
                  t("tracking.dashboard.transfers.until", { date: formatDay(transfer.expiresAt, i18n.language) })
                )}
              </div>
              <span className="material-symbols-outlined text-base text-gray-400" aria-hidden="true">
                chevron_right
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
};

/** An entry of the history, on its device's page. */
const Entry = ({ entry, organization }: { entry: DashboardEntry; organization?: boolean }) => {
  const { t, i18n } = useTranslation();
  const title = eventTitle(
    {
      type: entry.type,
      description: entry.description,
      data: entry.status && { from: entry.status.from ?? undefined, to: entry.status.to },
    },
    t,
  );
  const device = entry.nickname || entry.device || t("personalDevices.modelGone");
  const row = "-mx-2 px-2 py-3 flex items-start gap-3 rounded-lg";
  const content = (
    <>
      <span className={`flex flex-shrink-0 items-center justify-center w-9 h-9 rounded-lg ${eventTile(entry.type)}`}>
        <span className="material-symbols-outlined text-lg" aria-hidden="true">
          {EVENT_ICONS[entry.type]}
        </span>
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-gray-900 dark:text-white break-words">{title}</p>
        <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400 truncate">
          {device} · <span className="font-mono">{entry.code}</span>
        </p>
      </div>
      <div className="flex-shrink-0 max-w-xs text-right text-xs text-gray-500 dark:text-gray-400">
        {organization ? (
          <>
            <p title={new Date(entry.createdAt).toLocaleString(i18n.language)}>
              {timeAgo(entry.createdAt, i18n.language, t)}
            </p>
            <p className="mt-0.5 truncate">{entry.author ?? t("tracking.dashboard.formerMember")}</p>
          </>
        ) : (
          <p>{formatDay(entry.occurredAt, i18n.language)}</p>
        )}
      </div>
    </>
  );
  // A device the organization passed on: its entry stays, its page is no longer theirs.
  return (
    <li>
      {entry.held ? (
        <Link
          to={`/app/tracking/devices/${entry.code}`}
          className={`${row} hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-customgreen-500`}
        >
          {content}
        </Link>
      ) : (
        <div className={row}>{content}</div>
      )}
    </li>
  );
};

const Figure = ({ label, value, hint, to }: { label: string; value: ReactNode; hint?: string; to?: string }) => {
  const body = (
    <>
      <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-gray-900 dark:text-white">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
    </>
  );
  return to ? (
    <Link
      to={to}
      className="relative bg-white dark:bg-gray-800 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-customgreen-500"
    >
      {body}
      <span
        className="material-symbols-outlined absolute top-3 right-3 text-base text-gray-400 dark:text-gray-500"
        aria-hidden="true"
      >
        chevron_right
      </span>
    </Link>
  ) : (
    <div className="bg-white dark:bg-gray-800 px-4 py-3">{body}</div>
  );
};

/** The page's frame while it loads, at its height (DESIGN.md, Layout). */
const Skeleton = ({ organization }: { organization: boolean }) => {
  const block = "bg-gray-100 dark:bg-gray-700 rounded-lg animate-pulse";
  return (
    <div className="space-y-6" aria-hidden="true">
      <div className={`${CARD} p-4 sm:p-6`}>
        <div className={`${block} h-5 w-40`} />
        <div className={`${block} mt-4 h-20`} />
      </div>
      <div className={organization ? "grid grid-cols-1 lg:grid-cols-3 gap-6" : ""}>
        <div className={`${CARD} p-4 sm:p-6 space-y-3 ${organization ? "lg:col-span-2" : ""}`}>
          <div className={`${block} h-5 w-48`} />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`${block} h-12`} />
          ))}
        </div>
        {organization && (
          <div className={`${CARD} p-4 sm:p-6 space-y-3`}>
            <div className={`${block} h-5 w-32`} />
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`${block} h-8`} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default TrackingDashboard;
