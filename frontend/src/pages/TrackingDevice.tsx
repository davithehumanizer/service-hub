import { ReactNode, useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, Redirect, useHistory, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Badge, Button, Checkbox, CopyButton, Loader, Menu, Modal, Switch, Tabs, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { AppDispatch, RootState } from "../stores/globalStore";
import { selectUserType } from "../stores/authSlice";
import { selectSpace, setSpace } from "../stores/trackingSlice";
import { setSearchFoundModels } from "../stores/repairWorkflowSlice";
import { startNewJourney } from "../utils/journeySession";
import { pickOwnDevice } from "../utils/journeyFromDevice";
import { useNotification } from "../context/NotificationContext";
import {
  DEVICE_STATUSES,
  DeviceStatus,
  TrackedDevice,
  TrackedDeviceChanges,
  trackingService,
} from "../services/trackingService";
import { repairJourneyService } from "../services/repairJourneyService";
import DevicePicture from "../components/Tracking/DevicePicture";
import TrackedDeviceFields, { TrackedDeviceValues } from "../components/Tracking/TrackedDeviceFields";
import DeviceTimeline from "../components/Tracking/DeviceTimeline";
import EventForm from "../components/Tracking/EventForm";
import DeviceAttachments from "../components/Tracking/DeviceAttachments";
import DeviceLabel from "../components/Tracking/DeviceLabel";
import DeviceTransfer from "../components/Tracking/DeviceTransfer";
import { passportAddress } from "../services/passportService";
import {
  CARD,
  STATUS_COLORS,
  USAGE_KEYS,
  VISUAL_KEYS,
  daysSince,
  devicesTitle,
  formatCost,
  formatDay,
  formatDuration,
  modelName,
} from "../components/Tracking/trackingLabels";
import { variantName } from "../components/Devices/VariantPicker";

/**
 * A device's report (docs/device-tracking.md §6.3): its overview, its
 * history, its details and its attachments.
 */
const TrackingDevice = () => {
  const { t, i18n } = useTranslation();
  const { code } = useParams<{ code: string }>();
  const history = useHistory();
  const dispatch = useDispatch<AppDispatch>();
  const { showNotification } = useNotification();
  const user = useSelector((state: RootState) => state.auth.user);
  const userType = useSelector(selectUserType);
  const membership = useSelector((state: RootState) => state.tracking.membership);
  // Until the device is known, the list it goes back to is the current space's.
  const space = useSelector(selectSpace);
  const [device, setDevice] = useState<TrackedDevice | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [journeys, setJourneys] = useState(0);
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [changingStatus, setChangingStatus] = useState(false);
  const [labelling, setLabelling] = useState(false);
  const [transferring, setTransferring] = useState(false);
  // "Ready for sale" offers to make the passport public (§2.5).
  const [offering, setOffering] = useState(false);
  const [publishOnSale, setPublishOnSale] = useState(false);
  const [savingPassport, setSavingPassport] = useState(false);
  const [tab, setTab] = useState<string | null>("overview");
  // Bumped when the history changed, for the timelines to read it again.
  const [refreshKey, setRefreshKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const allowed = Boolean(user) && userType !== "contributor";

  useEffect(() => {
    if (!allowed) return;
    let current = true;
    setDevice(null);
    setMissing(false);
    setFailed(false);
    trackingService
      .get(code)
      .then((found) => {
        if (!current) return;
        // Typed any way, the code is shown as stored.
        if (found.code !== code) history.replace(`/app/tracking/devices/${found.code}`);
        // Opened from its QR code, say: the space becomes the device's.
        dispatch(setSpace(found.space));
        setDevice(found);
      })
      .catch((status) => current && (status === 404 ? setMissing(true) : setFailed(true)));
    return () => {
      current = false;
    };
  }, [allowed, code, history, dispatch]);

  // The repair journeys tied to it: a bonus, the device shows without them.
  const deviceId = device?.id;
  useEffect(() => {
    if (!deviceId) return;
    let current = true;
    repairJourneyService
      .list([])
      .then((all) => current && setJourneys(all.filter((j) => j.ownershipId === deviceId).length))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [deviceId]);

  if (!user) return <Redirect to="/login" />;
  if (!allowed) return <Redirect to="/app/home" />;

  const formatDate = (date: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(i18n.language, options).format(new Date(date));
  // The first of a month at midnight UTC, as entered: read locally, west of
  // Greenwich, the month before.
  const month = (date: string | null) =>
    date ? formatDate(date, { month: "long", year: "numeric", timeZone: "UTC" }) : t("tracking.device.acquiredUnknown");
  const day = (date: string) => formatDate(date, { day: "numeric", month: "long", year: "numeric" });

  // The figures and the status follow the history.
  const historyChanged = () => {
    setRefreshKey((n) => n + 1);
    trackingService
      .get(code)
      .then(setDevice)
      .catch(() => undefined);
  };

  const changeStatus = async (status: DeviceStatus, publish = false) => {
    if (!device || changingStatus || status === device.status) return;
    setChangingStatus(true);
    try {
      let saved = await trackingService.changeStatus(device.code, status);
      setRefreshKey((n) => n + 1);
      showNotification(t("tracking.device.statusSaved"), "success");
      if (publish) {
        const changed = saved;
        saved = await trackingService.update(device.code, { passportPublic: true }).catch(() => {
          showNotification(t("tracking.passport.toggleFailed"), "error");
          return changed;
        });
      }
      // The figures and the pending transfer come with the device's own page only.
      setDevice((was) => ({ ...saved, indicators: was?.indicators, transfer: was?.transfer }));
    } catch {
      showNotification(t("tracking.device.statusFailed"), "error");
    } finally {
      setChangingStatus(false);
    }
  };

  const pickStatus = (status: DeviceStatus) => {
    if (!device) return;
    if (status === "ready_for_sale" && !device.passportPublic) {
      // Ticked for an organization, which sells; a person decides.
      setPublishOnSale(device.space === "organization");
      setOffering(true);
    } else {
      changeStatus(status);
    }
  };

  const setPassportPublic = async (on: boolean) => {
    if (!device || savingPassport) return;
    setSavingPassport(true);
    try {
      const saved = await trackingService.update(device.code, { passportPublic: on });
      setDevice((was) => ({ ...saved, indicators: was?.indicators, transfer: was?.transfer }));
      showNotification(t(on ? "tracking.passport.madePublic" : "tracking.passport.madePrivate"), "success");
    } catch {
      showNotification(t("tracking.passport.toggleFailed"), "error");
    } finally {
      setSavingPassport(false);
    }
  };

  // The wizard, this device picked: the journey goes into its history (§6.15).
  const diagnose = async () => {
    if (!device?.model) return;
    startNewJourney(dispatch);
    dispatch(setSearchFoundModels([]));
    await pickOwnDevice(dispatch, { id: device.id, model: device.model, deviceId: device.deviceId });
    history.push("/app/wizard");
  };

  const archive = async () => {
    if (!device || busy) return;
    setBusy(true);
    try {
      await trackingService.archive(device.code);
      showNotification(t("tracking.device.archived", { code: device.code }), "success");
      history.push("/app/tracking/devices");
    } catch {
      showNotification(t("tracking.device.archiveFailed"), "error");
      setBusy(false);
    }
  };

  const deletePermanently = async () => {
    if (!device || busy) return;
    setBusy(true);
    try {
      await trackingService.deletePermanently(device.code);
      showNotification(t("tracking.device.deleted", { code: device.code }), "success");
      history.push("/app/tracking/devices");
    } catch {
      showNotification(t("tracking.device.deleteFailed"), "error");
      setBusy(false);
    }
  };

  if (missing || failed) {
    return (
      <div className="w-full py-10">
        <div className={`${CARD} p-6 text-center space-y-4`}>
          <p className="text-gray-700 dark:text-gray-300">
            {missing ? t("tracking.device.notFound", { code }) : t("tracking.device.loadFailed")}
          </p>
          <Button component={Link} to="/app/tracking/devices" variant="light">
            {devicesTitle(t, space === "organization" ? membership?.name : null)}
          </Button>
        </div>
      </div>
    );
  }

  if (!device) {
    return (
      <div className="flex justify-center py-10">
        <Loader size="sm" />
      </div>
    );
  }

  const name = device.nickname || modelName(device) || t("personalDevices.modelGone");
  const category = device.model?.categories[0];
  // A person's own device, still in use somewhere; a repairer's wizard is about a customer's.
  const diagnosable =
    device.space === "personal" &&
    Boolean(device.model) &&
    userType !== "repairer" &&
    device.status !== "left" &&
    device.status !== "recycled";
  const figures = device.indicators;

  return (
    <div className="w-full py-8 space-y-6">
      <Link
        to="/app/tracking/devices"
        className="inline-flex items-center gap-1 text-sm font-medium text-customgreen-700 dark:text-customgreen-300 hover:underline"
      >
        <span className="material-symbols-outlined text-base" aria-hidden="true">
          arrow_back
        </span>
        {devicesTitle(t, device.space === "organization" ? membership?.name : null)}
      </Link>

      <section className={`${CARD} p-4 sm:p-6`}>
        <div className="flex gap-4 sm:gap-5">
          <DevicePicture model={device.model} className="w-20 h-20 sm:w-24 sm:h-24 flex-shrink-0" />
          <div className="min-w-0 flex-1">
            <h1 className="text-xl sm:text-2xl font-bold leading-tight text-gray-900 dark:text-white break-words">{name}</h1>
            {device.nickname && (
              <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-300 break-words">{modelName(device)}</p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <Badge color={STATUS_COLORS[device.status]} variant="light" size="lg" style={{ textTransform: "none" }}>
                {t(`tracking.status.${device.status}`)}
              </Badge>
              {device.space === "organization" && (
                <Badge
                  color="blue"
                  variant="outline"
                  size="lg"
                  style={{ textTransform: "none" }}
                  leftSection={
                    <span className="material-symbols-outlined text-sm" aria-hidden="true">
                      apartment
                    </span>
                  }
                >
                  {membership?.name ?? t("tracking.space.organization")}
                </Badge>
              )}
              <span className="text-xs text-gray-500 dark:text-gray-400">
                {t("tracking.forDays", { count: daysSince(device.statusChangedAt) })}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-semibold tracking-wide text-gray-800 dark:text-gray-100 bg-gray-100 dark:bg-gray-700 rounded-md px-2 py-0.5">
                {device.code}
              </span>
              <CopyButton value={device.code}>
                {({ copied, copy }) => (
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    color={copied ? undefined : "gray"}
                    leftSection={
                      <span className="material-symbols-outlined text-sm" aria-hidden="true">
                        {copied ? "check" : "content_copy"}
                      </span>
                    }
                    onClick={copy}
                  >
                    {copied ? t("tracking.copied") : t("tracking.copyCode")}
                  </Button>
                )}
              </CopyButton>
            </div>
          </div>
        </div>

        {/* On a phone: the two actions on the history across, the device's own side by side. */}
        <div className="mt-5 pt-4 border-t border-gray-200 dark:border-gray-700 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <Button
            className="col-span-2"
            leftSection={<span className="material-symbols-outlined text-base">add</span>}
            onClick={() => setAdding(true)}
          >
            {t("tracking.events.add")}
          </Button>
          <Menu position="bottom-start" shadow="md" width={220}>
            <Menu.Target>
              <Button
                variant="default"
                className="col-span-2 sm:w-auto"
                loading={changingStatus}
                rightSection={<span className="material-symbols-outlined text-base">expand_more</span>}
              >
                {t("tracking.device.changeStatus")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>{t("tracking.device.newStatus")}</Menu.Label>
              {DEVICE_STATUSES.map((value) => (
                <Menu.Item
                  key={value}
                  disabled={value === device.status}
                  leftSection={
                    <span
                      className="block w-2 h-2 rounded-full"
                      style={{ background: `var(--mantine-color-${STATUS_COLORS[value]}-6)` }}
                      aria-hidden="true"
                    />
                  }
                  rightSection={
                    value === device.status ? (
                      <span className="material-symbols-outlined text-base" aria-hidden="true">
                        check
                      </span>
                    ) : null
                  }
                  onClick={() => pickStatus(value)}
                >
                  {t(`tracking.status.${value}`)}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
          {diagnosable && (
            <Button
              variant="default"
              className="col-span-2 sm:w-auto"
              leftSection={<span className="material-symbols-outlined text-base">build</span>}
              onClick={diagnose}
            >
              {t("tracking.device.diagnose")}
            </Button>
          )}
          <Button
            variant="default"
            className="w-full sm:w-auto"
            leftSection={<span className="material-symbols-outlined text-base">edit</span>}
            onClick={() => setEditing(true)}
          >
            {t("tracking.device.edit")}
          </Button>
          <Button
            variant="default"
            className="w-full sm:w-auto"
            leftSection={<span className="material-symbols-outlined text-base">qr_code_2</span>}
            onClick={() => setLabelling(true)}
          >
            {t("tracking.label.open")}
          </Button>
          <Button
            variant="default"
            className="w-full sm:w-auto"
            disabled={Boolean(device.transfer && !device.transfer.expired)}
            leftSection={<span className="material-symbols-outlined text-base">move_up</span>}
            onClick={() => setTransferring(true)}
          >
            {t("tracking.transfer.open")}
          </Button>
          <Button
            variant="subtle"
            color="gray"
            className="w-full sm:w-auto sm:ml-auto"
            leftSection={<span className="material-symbols-outlined text-base">inventory_2</span>}
            onClick={() => setArchiving(true)}
          >
            {t("tracking.device.archive")}
          </Button>
          {device.space === "personal" && (
            <Button
              variant="subtle"
              color="red"
              className="w-full sm:w-auto"
              leftSection={<span className="material-symbols-outlined text-base">delete_forever</span>}
              onClick={() => setDeleting(true)}
            >
              {t("tracking.device.delete")}
            </Button>
          )}
        </div>

        <DeviceTransfer
          device={device}
          offering={transferring}
          onClose={() => setTransferring(false)}
          onChange={(transfer) => setDevice((was) => was && { ...was, transfer })}
        />

        <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700 flex flex-col sm:flex-row sm:items-center gap-3">
          <Switch
            className="flex-1"
            checked={device.passportPublic}
            disabled={savingPassport}
            onChange={(e) => setPassportPublic(e.currentTarget.checked)}
            label={t("tracking.passport.switch")}
            description={t(device.passportPublic ? "tracking.passport.isPublic" : "tracking.passport.isPrivate")}
          />
          {device.passportPublic && (
            <div className="flex flex-wrap gap-2">
              <CopyButton value={passportAddress(device.code)}>
                {({ copied, copy }) => (
                  <Button
                    size="xs"
                    variant="default"
                    leftSection={
                      <span className="material-symbols-outlined text-sm" aria-hidden="true">
                        {copied ? "check" : "link"}
                      </span>
                    }
                    onClick={copy}
                  >
                    {copied ? t("tracking.copied") : t("tracking.passport.copyLink")}
                  </Button>
                )}
              </CopyButton>
              <Button
                size="xs"
                variant="subtle"
                component="a"
                href={`/p/${device.code}?public`}
                target="_blank"
                rel="noopener noreferrer"
                rightSection={
                  <span className="material-symbols-outlined text-sm" aria-hidden="true">
                    open_in_new
                  </span>
                }
              >
                {t("tracking.passport.preview")}
              </Button>
            </div>
          )}
        </div>
      </section>

      <section className={`${CARD} p-4 sm:p-6`}>
        {/* One line on a phone too: tighter tabs, and the line scrolls when they still do not fit. */}
        <Tabs
          value={tab}
          onChange={setTab}
          styles={{
            list: { flexWrap: "nowrap", overflowX: "auto", overflowY: "hidden", scrollbarWidth: "none" },
            tab: { paddingInline: 12, flexShrink: 0 },
          }}
        >
          <Tabs.List>
            <Tabs.Tab value="overview">{t("tracking.device.overview")}</Tabs.Tab>
            <Tabs.Tab value="timeline">{t("tracking.device.timeline")}</Tabs.Tab>
            <Tabs.Tab value="details">{t("tracking.device.details")}</Tabs.Tab>
            <Tabs.Tab value="attachments">{t("tracking.device.attachments")}</Tabs.Tab>
          </Tabs.List>

          <Tabs.Panel value="overview" pt="lg">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-px overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-200 dark:bg-gray-700">
              <Stat
                label={t("tracking.device.interventions")}
                value={figures ? figures.interventions : "—"}
                hint={
                  figures?.lastIntervention
                    ? t("tracking.devices.lastOn", {
                        date: formatDay(figures.lastIntervention.occurredAt, i18n.language),
                      })
                    : undefined
                }
              />
              <Stat label={t("tracking.device.partsReplaced")} value={figures ? figures.partsReplaced : "—"} />
              <Stat
                label={t("tracking.device.timeSpent")}
                value={figures?.minutesSpent ? formatDuration(figures.minutesSpent, t) : "—"}
              />
              <Stat
                label={t("tracking.device.totalCost")}
                value={figures?.totalCost ? formatCost(figures.totalCost, i18n.language) : "—"}
              />
            </div>
            <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
              <div className="flex gap-1.5">
                <dt className="text-gray-500 dark:text-gray-400">{t("tracking.device.registeredOn")}</dt>
                <dd className="font-medium text-gray-900 dark:text-white">{day(device.createdAt)}</dd>
              </div>
              <div className="flex gap-1.5">
                <dt className="text-gray-500 dark:text-gray-400">{t("tracking.fields.acquiredAt")}</dt>
                <dd className="font-medium text-gray-900 dark:text-white">{month(device.acquiredAt)}</dd>
              </div>
            </dl>

            <h2 className="mt-8 mb-4 text-base font-semibold text-gray-900 dark:text-white">{t("tracking.device.recent")}</h2>
            <DeviceTimeline
              device={device}
              refreshKey={refreshKey}
              preview
              onShowAll={() => setTab("timeline")}
              onChanged={historyChanged}
            />
            {journeys > 0 && (
              <Link
                to="/app/my-repairs"
                className="mt-6 flex items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 px-4 py-3 text-sm font-medium text-customgreen-700 dark:text-customgreen-300 hover:border-customgreen-500 transition-colors duration-150"
              >
                <span className="material-symbols-outlined text-base" aria-hidden="true">
                  build
                </span>
                {t("tracking.device.journeys", { count: journeys })}
                <span className="material-symbols-outlined text-base ml-auto" aria-hidden="true">
                  arrow_forward
                </span>
              </Link>
            )}
          </Tabs.Panel>

          <Tabs.Panel value="timeline" pt="lg">
            <DeviceTimeline device={device} refreshKey={refreshKey} onChanged={historyChanged} />
          </Tabs.Panel>

          <Tabs.Panel value="details" pt="lg">
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4 text-sm">
              <Detail label={t("tracking.fields.brand")} value={device.model?.brand} />
              <Detail label={t("tracking.fields.model")} value={device.model?.name} />
              <Detail
                label={t("tracking.fields.variant")}
                value={device.variant ? variantName(device.variant) : t("personalDevices.variantUnknown")}
              />
              <Detail label={t("tracking.fields.category")} value={category?.name} />
              <Detail label={t("tracking.fields.serialNumber")} value={device.serialNumber} />
              <Detail label={t("tracking.fields.acquiredAt")} value={month(device.acquiredAt)} />
              <Detail label={t("personalDevices.visualCondition")} value={t(VISUAL_KEYS[device.visualCondition])} />
              <Detail label={t("personalDevices.usageIntensity")} value={t(USAGE_KEYS[device.usageIntensity])} />
              <Detail label={t("tracking.fields.code")} value={device.code} />
              <Detail label={t("tracking.device.registeredOn")} value={day(device.createdAt)} />
            </dl>
            {device.modelId != null && device.model && (
              <Link
                to={`/app/model/${device.modelId}${device.deviceId ? `?variant=${device.deviceId}` : ""}`}
                className="mt-6 inline-flex items-center gap-1 text-sm font-medium text-customgreen-700 dark:text-customgreen-300 hover:underline"
              >
                {t("tracking.device.modelSheet")}
                <span className="material-symbols-outlined text-base" aria-hidden="true">
                  arrow_forward
                </span>
              </Link>
            )}
          </Tabs.Panel>

          <Tabs.Panel value="attachments" pt="lg">
            {/* Its files load when it is opened, not with the page. */}
            {tab === "attachments" && (
              <DeviceAttachments device={device} refreshKey={refreshKey} onChanged={historyChanged} />
            )}
          </Tabs.Panel>
        </Tabs>
      </section>

      {editing && (
        <EditTrackedDevice
          device={device}
          onClose={() => setEditing(false)}
          onSaved={(saved) => {
            // The figures and the pending transfer come with the device's own page only.
            setDevice((was) => ({ ...saved, indicators: was?.indicators, transfer: was?.transfer }));
            setEditing(false);
          }}
        />
      )}

      {adding && (
        <EventForm
          code={device.code}
          status={device.status}
          passport={{ public: device.passportPublic, organization: device.space === "organization" }}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            historyChanged();
          }}
        />
      )}

      {labelling && (
        <DeviceLabel
          code={device.code}
          brand={device.model?.brand ?? null}
          model={device.model?.name ?? null}
          passportPublic={device.passportPublic}
          onClose={() => setLabelling(false)}
        />
      )}

      <Modal opened={offering} onClose={() => setOffering(false)} title={t("tracking.status.ready_for_sale")} centered>
        <div className="space-y-4">
          <Checkbox
            checked={publishOnSale}
            onChange={(e) => setPublishOnSale(e.currentTarget.checked)}
            label={t("tracking.passport.offer.label")}
            description={t("tracking.passport.offer.text")}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="default" onClick={() => setOffering(false)}>
              {t("personalDevices.cancel")}
            </Button>
            <Button
              onClick={() => {
                setOffering(false);
                changeStatus("ready_for_sale", publishOnSale);
              }}
            >
              {t("tracking.passport.offer.confirm")}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal opened={archiving} onClose={() => setArchiving(false)} title={t("tracking.device.archiveTitle")} centered>
        <Text size="sm" mb="md">
          {t("tracking.device.archiveConfirm", { name })}
        </Text>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="default" onClick={() => setArchiving(false)}>
            {t("personalDevices.cancel")}
          </Button>
          <Button color="red" loading={busy} onClick={archive}>
            {t("tracking.device.archive")}
          </Button>
        </div>
      </Modal>

      <Modal opened={deleting} onClose={() => setDeleting(false)} title={t("tracking.device.delete")} centered>
        <Text size="sm" mb="md">
          {t("tracking.device.deleteConfirm", { name })}
        </Text>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="default" onClick={() => setDeleting(false)}>
            {t("personalDevices.cancel")}
          </Button>
          <Button color="red" loading={busy} onClick={deletePermanently}>
            {t("tracking.device.delete")}
          </Button>
        </div>
      </Modal>
    </div>
  );
};

/** One figure of the overview's strip, in the cells of a hairline grid. */
const Stat = ({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) => (
  <div className="bg-white dark:bg-gray-800 px-4 py-3">
    <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</p>
    <p className="mt-1 text-xl font-semibold text-gray-900 dark:text-white tabular-nums">{value}</p>
    {hint && <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
  </div>
);

const Detail = ({ label, value }: { label: string; value?: string | null }) => (
  <div>
    <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
    <dd className="mt-0.5 font-medium text-gray-900 dark:text-white break-words">{value || "—"}</dd>
  </div>
);

/** Everything one may change of a device, together; never its code. */
const EditTrackedDevice = ({
  device,
  onClose,
  onSaved,
}: {
  device: TrackedDevice;
  onClose: () => void;
  onSaved: (device: TrackedDevice) => void;
}) => {
  const { t } = useTranslation();
  const { showNotification } = useNotification();
  const phone = useMediaQuery("(max-width: 640px)");
  const [values, setValues] = useState<TrackedDeviceValues>({
    nickname: device.nickname ?? "",
    serialNumber: device.serialNumber ?? "",
    acquired: device.acquiredAt?.slice(0, 7) ?? null,
    visualCondition: device.visualCondition,
    usageIntensity: device.usageIntensity,
    variantId: device.deviceId,
    variant: device.variant,
  });
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    // Only what changed: the variant is checked against the model when sent.
    const changes: TrackedDeviceChanges = {};
    const nickname = values.nickname.trim();
    if (nickname !== (device.nickname ?? "")) changes.nickname = nickname || null;
    const serialNumber = values.serialNumber.trim();
    if (serialNumber !== (device.serialNumber ?? "")) changes.serialNumber = serialNumber || null;
    if (values.visualCondition !== device.visualCondition) changes.visualCondition = values.visualCondition;
    if (values.usageIntensity !== device.usageIntensity) changes.usageIntensity = values.usageIntensity;
    if (values.acquired !== (device.acquiredAt?.slice(0, 7) ?? null)) {
      changes.acquiredAt = values.acquired ? `${values.acquired}-01` : null;
    }
    if (values.variantId !== device.deviceId) changes.deviceId = values.variantId;
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      onSaved(await trackingService.update(device.code, changes));
      showNotification(t("personalDevices.saved"), "success");
    } catch {
      showNotification(t("personalDevices.saveFailed"), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal opened onClose={onClose} title={t("tracking.device.editTitle")} size="lg" fullScreen={phone}>
      <div className="space-y-4">
        <TrackedDeviceFields
          model={device.model}
          values={values}
          onChange={(changes) => setValues((v) => ({ ...v, ...changes }))}
        />
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="default" onClick={onClose}>
            {t("personalDevices.cancel")}
          </Button>
          <Button loading={saving} onClick={save}>
            {t("personalDevices.save")}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

export default TrackingDevice;
