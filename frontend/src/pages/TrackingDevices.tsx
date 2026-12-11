import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Link, Redirect, useHistory, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Badge, Button, Loader, Pagination, SegmentedControl, Select, Text, TextInput } from "@mantine/core";
import { RootState } from "../stores/globalStore";
import { selectUserType } from "../stores/authSlice";
import {
  DEVICE_STATUSES,
  DeviceStatus,
  TrackedDevicePage,
  trackingService,
} from "../services/trackingService";
import DevicePicture from "../components/Tracking/DevicePicture";
import SpaceSelector from "../components/Tracking/SpaceSelector";
import { selectSpace } from "../stores/trackingSlice";
import { CARD, STATUS_COLORS, daysSince, devicesTitle, formatDay, modelName } from "../components/Tracking/trackingLabels";

const DEBOUNCE_MS = 400;
const PAGE_SIZES = ["10", "25", "50"];
type Activity = "active" | "inactive" | "all";
const INACTIVE: DeviceStatus[] = ["left", "recycled"];
const ACTIVITIES: Activity[] = ["active", "inactive", "all"];

/**
 * One's devices, or one's organization's (docs/device-tracking.md §6.2):
 * searched by code, brand, model, name or serial number, filtered, a page at
 * a time. A whole code opens its device, in either space. The dashboard
 * opens it searched (`?q=`), on a status (`?status=`) or on all (`?activity=all`).
 */
const TrackingDevices = () => {
  const { t, i18n } = useTranslation();
  const history = useHistory();
  const location = useLocation();
  const user = useSelector((state: RootState) => state.auth.user);
  const userType = useSelector(selectUserType);
  const space = useSelector(selectSpace);
  const membership = useSelector((state: RootState) => state.tracking.membership);
  const [asked] = useState(() => {
    const params = new URLSearchParams(location.search);
    const status = params.get("status") as DeviceStatus | null;
    const activity = params.get("activity") as Activity | null;
    return {
      q: params.get("q")?.trim() ?? "",
      status: status && DEVICE_STATUSES.includes(status) ? status : null,
      activity: activity && ACTIVITIES.includes(activity) ? activity : null,
    };
  });
  const [typed, setTyped] = useState(asked.q);
  const [q, setQ] = useState(asked.q);
  const [status, setStatus] = useState<DeviceStatus | null>(asked.status);
  // A device that left is not among the active ones.
  const [activity, setActivity] = useState<Activity>(
    asked.activity ?? (asked.status && INACTIVE.includes(asked.status) ? "all" : "active"),
  );
  const [brand, setBrand] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState("25");
  const [found, setFound] = useState<TrackedDevicePage | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const allowed = Boolean(user) && userType !== "contributor";

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(typed.trim());
      setPage(1);
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  // Another space, other brands and other pages.
  useEffect(() => {
    setBrand(null);
    setPage(1);
  }, [space]);

  useEffect(() => {
    if (!allowed) return;
    let current = true;
    setLoading(true);
    setFailed(false);
    trackingService
      .list({
        space,
        q: q || undefined,
        brand: brand ?? undefined,
        status: status ?? undefined,
        active: activity === "all" ? undefined : activity === "active",
        page,
        limit: Number(limit),
      })
      .then((result) => {
        if (!current) return;
        if (result.exactCode) {
          history.push(`/app/tracking/devices/${result.exactCode}`);
          return;
        }
        setFound(result);
      })
      .catch(() => current && setFailed(true))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [allowed, space, q, brand, status, activity, page, limit, history]);

  if (!user) return <Redirect to="/login" />;
  if (!allowed) return <Redirect to="/app/home" />;

  const filtered = Boolean(q || brand || status) || activity !== "active";
  const pages = found ? Math.max(1, Math.ceil(found.total / found.limit)) : 1;
  const organization = space === "organization" ? membership?.name : null;

  return (
    <div className="w-full py-8 space-y-6">
      <div className={`${CARD} p-4 sm:p-6 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-4`}>
        <div className="flex flex-shrink-0 items-center gap-4">
          <span className="flex flex-shrink-0 items-center justify-center w-11 h-11 rounded-lg bg-gradient-to-br from-blue-50 to-blue-100 text-blue-600 dark:from-blue-900 dark:to-blue-800 dark:text-blue-300">
            <span className="material-symbols-outlined text-2xl" aria-hidden="true">
              devices
            </span>
          </span>
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{devicesTitle(t, organization)}</h1>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {t(organization ? "tracking.devices.subtitleOrganization" : "tracking.devices.subtitle")}
            </p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <SpaceSelector />
          <Button
            component={Link}
            to="/app/tracking/new"
            leftSection={<span className="material-symbols-outlined text-base">add</span>}
          >
            {t("tracking.registerDevice")}
          </Button>
        </div>
      </div>

      <div className={`${CARD} p-4 sm:p-6 space-y-4`}>
        <TextInput
          aria-label={t("tracking.devices.search")}
          placeholder={t("tracking.devices.search")}
          value={typed}
          onChange={(e) => setTyped(e.currentTarget.value)}
          leftSection={<span className="material-symbols-outlined text-base">search</span>}
          rightSection={loading ? <Loader size="xs" /> : null}
        />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <SegmentedControl
            value={activity}
            onChange={(value) => {
              setActivity(value as Activity);
              setPage(1);
            }}
            data={(["active", "inactive", "all"] as Activity[]).map((value) => ({
              value,
              label: t(`tracking.devices.activity.${value}`),
            }))}
          />
          <Select
            aria-label={t("tracking.devices.status")}
            placeholder={t("tracking.devices.anyStatus")}
            data={DEVICE_STATUSES.map((value) => ({ value, label: t(`tracking.status.${value}`) }))}
            value={status}
            onChange={(value) => {
              setStatus(value as DeviceStatus | null);
              setPage(1);
            }}
            clearable
          />
          <Select
            aria-label={t("tracking.devices.brand")}
            placeholder={t("tracking.devices.anyBrand")}
            data={found?.brands ?? []}
            value={brand}
            onChange={(value) => {
              setBrand(value);
              setPage(1);
            }}
            searchable
            clearable
          />
        </div>

        {failed && (
          <Text c="red" ta="center" py="md">
            {t("tracking.devices.loadFailed")}
          </Text>
        )}

        {!failed && found === null && (
          <div className="flex justify-center py-6">
            <Loader size="sm" />
          </div>
        )}

        {!failed && found && found.items.length === 0 && (
          <div className="text-center py-8 space-y-4">
            <p className="text-gray-700 dark:text-gray-300">
              {filtered ? t("tracking.devices.noMatch") : t("tracking.devices.empty")}
            </p>
            {!filtered && (
              <Button component={Link} to="/app/tracking/new">
                {t("tracking.registerDevice")}
              </Button>
            )}
          </div>
        )}

        {!failed && found && found.items.length > 0 && (
          <>
            <Text size="sm" c="dimmed">
              {t("tracking.devices.count", { count: found.total })}
            </Text>
            <div className="space-y-2">
              {found.items.map((device) => (
                <Link
                  key={device.id}
                  to={`/app/tracking/devices/${device.code}`}
                  className="flex items-center gap-3 sm:gap-4 rounded-xl border border-gray-200 dark:border-gray-700 p-3 hover:border-customgreen-500 hover:shadow-sm transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-customgreen-500"
                >
                  <DevicePicture model={device.model} className="w-14 h-14 flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-gray-900 dark:text-white break-words">
                      {device.nickname || modelName(device) || t("personalDevices.modelGone")}
                    </p>
                    {device.nickname && (
                      <p className="text-sm text-gray-600 dark:text-gray-300 break-words">{modelName(device)}</p>
                    )}
                    <p className="mt-0.5 font-mono text-xs text-gray-500 dark:text-gray-400">{device.code}</p>
                    {device.interventions ? (
                      <p className="mt-1 flex items-center gap-1 text-xs text-gray-600 dark:text-gray-300">
                        <span className="material-symbols-outlined text-sm text-customgreen-700 dark:text-customgreen-300" aria-hidden="true">
                          build
                        </span>
                        {t("tracking.devices.interventions", { count: device.interventions })}
                        {device.lastInterventionAt &&
                          ` · ${t("tracking.devices.lastOn", {
                            date: formatDay(device.lastInterventionAt, i18n.language),
                          })}`}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex-shrink-0 text-right space-y-1">
                    <Badge color={STATUS_COLORS[device.status]} variant="light" style={{ textTransform: "none" }}>
                      {t(`tracking.status.${device.status}`)}
                    </Badge>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {t("tracking.forDays", { count: daysSince(device.statusChangedAt) })}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <Pagination total={pages} value={page} onChange={setPage} size="sm" />
              <Select
                aria-label={t("tracking.devices.perPage")}
                data={PAGE_SIZES.map((value) => ({ value, label: t("tracking.devices.perPageValue", { n: Number(value) }) }))}
                value={limit}
                onChange={(value) => {
                  if (!value) return;
                  setLimit(value);
                  setPage(1);
                }}
                allowDeselect={false}
                className="w-40"
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
};

// Opened again with other filters, from the menu say: it starts over on them.
const TrackingDevicesPage = () => {
  const { search } = useLocation();
  return <TrackingDevices key={search} />;
};

export default TrackingDevicesPage;
