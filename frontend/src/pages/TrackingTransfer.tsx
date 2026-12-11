import { ReactNode, useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, useHistory } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Badge, Button, Loader, Radio } from "@mantine/core";
import { AppDispatch, RootState } from "../stores/globalStore";
import { selectUserType } from "../stores/authSlice";
import { setSpace, Space } from "../stores/trackingSlice";
import { useNotification } from "../context/NotificationContext";
import { TransferPreview, TransferRef, trackingService } from "../services/trackingService";
import DevicePicture from "../components/Tracking/DevicePicture";
import {
  CARD,
  EVENT_ICONS,
  STATUS_COLORS,
  VISUAL_KEYS,
  eventTile,
  eventTitle,
  formatDay,
  modelName,
  transferError,
} from "../components/Tracking/trackingLabels";
import { returnToSearch } from "../utils/returnTo";

const PATH = "/app/tracking/transfer";
// Kept across signing in or creating the account, which leave this page.
const STORAGE_KEY = "serviceHub.transferToken";

/** The emailed link's token, after `#`, or the one kept; else an offer's id from the dashboard. */
const readRef = (): TransferRef | null => {
  const fromLink = window.location.hash.slice(1);
  if (fromLink) {
    localStorage.setItem(STORAGE_KEY, fromLink);
    return { token: fromLink };
  }
  const id = new URLSearchParams(window.location.search).get("id");
  if (id) return { id };
  const kept = localStorage.getItem(STORAGE_KEY);
  return kept ? { token: kept } : null;
};

const forget = () => localStorage.removeItem(STORAGE_KEY);

// Where a device restarts, by the space that receives it (§6.9).
const FIRST_STATUS = { personal: "in_use", organization: "received" } as const;

/**
 * Answering a device's transfer (docs/device-tracking.md §6.9): only from the
 * account whose address it was offered to, into one of its spaces.
 */
const TrackingTransfer = () => {
  const { t, i18n } = useTranslation();
  const history = useHistory();
  const dispatch = useDispatch<AppDispatch>();
  const { showNotification } = useNotification();
  const user = useSelector((state: RootState) => state.auth.user);
  const userType = useSelector(selectUserType);
  const [ref] = useState(readRef);
  const [preview, setPreview] = useState<TransferPreview | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [into, setInto] = useState<Space | null>(null);
  const [busy, setBusy] = useState(false);
  const [declined, setDeclined] = useState(false);
  const signedIn = Boolean(user) && userType !== "contributor";

  // The token out of the address bar and the history once read.
  useEffect(() => {
    if (window.location.hash) history.replace(PATH);
  }, [history]);

  useEffect(() => {
    if (!ref || !signedIn) return;
    let current = true;
    trackingService
      .lookupTransfer(ref)
      .then((found) => {
        if (!current) return;
        setPreview(found);
        // One space only: nothing to choose.
        if (!found.organization) setInto("personal");
        if (found.transfer.status !== "pending" || found.transfer.expired) forget();
      })
      .catch((code) => {
        if (!current) return;
        setFailure(String(code));
        forget();
      });
    return () => {
      current = false;
    };
  }, [ref, signedIn]);

  const accept = async () => {
    if (!ref || !into) return;
    setBusy(true);
    try {
      const { code, space } = await trackingService.acceptTransfer(ref, into);
      forget();
      dispatch(setSpace(space));
      showNotification(t("tracking.transfer.page.accepted"), "success");
      history.push(`/app/tracking/devices/${code}`);
    } catch (code) {
      showNotification(transferError(t, code), "error");
      setBusy(false);
    }
  };

  const decline = async () => {
    if (!ref) return;
    setBusy(true);
    try {
      await trackingService.declineTransfer(ref);
      forget();
      setDeclined(true);
    } catch (code) {
      showNotification(transferError(t, code), "error");
    } finally {
      setBusy(false);
    }
  };

  const frame = (icon: string, title: string, body: ReactNode) => (
    <div className="w-full max-w-xl mx-auto py-8">
      <section className={`${CARD} px-4 py-8 sm:p-10 space-y-5`}>
        <div className="text-center space-y-3">
          <span className="material-symbols-outlined text-4xl text-blue-600 dark:text-blue-300" aria-hidden="true">
            {icon}
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white break-words">{title}</h1>
        </div>
        {body}
      </section>
    </div>
  );
  const text = (content: ReactNode) => <p className="text-center text-gray-700 dark:text-gray-300">{content}</p>;
  const toDashboard = (
    <div className="flex justify-center">
      <Button component={Link} to="/app/tracking" variant="light">
        {t("tracking.transfer.page.toDashboard")}
      </Button>
    </div>
  );

  if (!ref) {
    return frame("link_off", t("tracking.transfer.page.noLink.title"), text(t("tracking.transfer.page.noLink.text")));
  }

  // A full page load, as the header's: the sign-in page loads reCAPTCHA afresh.
  if (!signedIn) {
    const back = returnToSearch(PATH);
    return frame(
      "move_up",
      t("tracking.transfer.page.signIn.title"),
      <>
        {text(t("tracking.transfer.page.signIn.text"))}
        <div className="flex flex-col sm:flex-row justify-center gap-3">
          <Button onClick={() => (window.location.href = `/login${back}`)}>
            {t("tracking.transfer.page.signIn.login")}
          </Button>
          <Button variant="default" onClick={() => (window.location.href = `/create-account${back}`)}>
            {t("tracking.transfer.page.signIn.create")}
          </Button>
        </div>
      </>,
    );
  }

  if (failure) {
    return frame("link_off", t("tracking.transfer.page.unusable"), <>{text(transferError(t, failure))}{toDashboard}</>);
  }

  if (!preview) {
    return (
      <div className="flex justify-center py-16">
        <Loader size="sm" />
      </div>
    );
  }

  const { transfer, device } = preview;
  const title = transfer.from
    ? t("tracking.transfer.page.title", { from: transfer.from })
    : t("tracking.transfer.page.titleAnonymous");

  if (declined) {
    return frame(
      "do_not_disturb_on",
      t("tracking.transfer.page.declined.title"),
      <>{text(t("tracking.transfer.page.declined.text"))}{toDashboard}</>,
    );
  }
  if (transfer.status !== "pending") {
    return frame("link_off", t("tracking.transfer.page.unusable"), <>{text(t("tracking.transfer.page.closed"))}{toDashboard}</>);
  }
  if (transfer.expired) {
    return frame("schedule", t("tracking.transfer.page.unusable"), <>{text(t("tracking.transfer.page.expired"))}{toDashboard}</>);
  }
  if (!preview.forThisAccount || !device) {
    return frame(
      "alternate_email",
      t("tracking.transfer.page.titleAnonymous"),
      text(t("tracking.transfer.page.otherAccount", { email: transfer.toEmail })),
    );
  }

  const spaceName = (space: Space) =>
    space === "organization" && preview.organization ? preview.organization : t("tracking.transfer.page.personal");

  return frame(
    "move_up",
    title,
    <>
      <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-4 space-y-4">
        <div className="flex gap-4">
          <DevicePicture model={transfer.model} className="w-16 h-16 sm:w-20 sm:h-20" />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="font-semibold text-gray-900 dark:text-white break-words">
              {modelName(transfer) || t("personalDevices.modelGone")}
            </p>
            <span className="inline-block font-mono text-sm font-semibold tracking-wide text-gray-800 dark:text-gray-100 bg-gray-100 dark:bg-gray-700 rounded-md px-2 py-0.5">
              {transfer.code}
            </span>
            <div>
              <Badge color={STATUS_COLORS[device.status]} variant="light" style={{ textTransform: "none" }}>
                {t(`tracking.status.${device.status}`)}
              </Badge>
            </div>
          </div>
        </div>
        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-px overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-200 dark:bg-gray-700 text-center">
          {[
            [t("tracking.device.interventions"), device.interventions],
            [t("tracking.device.partsReplaced"), device.partsReplaced],
            [
              t("personalDevices.visualCondition"),
              device.visualCondition === "unknown"
                ? t("tracking.passport.unknown")
                : t(VISUAL_KEYS[device.visualCondition]),
            ],
          ].map(([label, value], i) => (
            <div
              key={String(label)}
              className={`bg-white dark:bg-gray-800 px-2 py-2 flex flex-col justify-between ${
                i === 2 ? "col-span-2 sm:col-span-1" : ""
              }`}
            >
              <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
              <dd className="mt-1 font-bold text-gray-900 dark:text-white tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <div>
          <h2 className="mb-2 text-sm font-semibold text-gray-900 dark:text-white">{t("tracking.transfer.page.latest")}</h2>
          {device.latest.length ? (
            <ul className="space-y-2">
              {device.latest.map((entry, i) => (
                <li key={i} className="flex items-center gap-3">
                  <span className={`flex flex-shrink-0 items-center justify-center w-8 h-8 rounded-lg ${eventTile(entry.type)}`}>
                    <span className="material-symbols-outlined text-base" aria-hidden="true">
                      {EVENT_ICONS[entry.type]}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1 text-sm text-gray-800 dark:text-gray-200 break-words">
                    {eventTitle({ ...entry, data: null }, t)}
                  </span>
                  <span className="flex-shrink-0 text-xs text-gray-500 dark:text-gray-400">
                    {formatDay(entry.occurredAt, i18n.language)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400">{t("tracking.transfer.page.noLatest")}</p>
          )}
        </div>
      </div>

      <p className="text-sm text-gray-600 dark:text-gray-400">{t("tracking.transfer.page.privacy")}</p>

      {preview.organization && (
        <Radio.Group
          value={into}
          onChange={(value) => setInto(value as Space)}
          label={t("tracking.transfer.page.into")}
          required
        >
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {(["personal", "organization"] as Space[]).map((space) => (
              <Radio.Card
                key={space}
                value={space}
                className="rounded-lg border border-gray-200 dark:border-gray-700 p-3"
                style={into === space ? { borderColor: "var(--mantine-primary-color-filled)" } : undefined}
              >
                <div className="flex items-center gap-3">
                  <Radio.Indicator />
                  <span className="material-symbols-outlined text-base text-gray-500 dark:text-gray-400" aria-hidden="true">
                    {space === "organization" ? "apartment" : "person"}
                  </span>
                  <span className="text-sm font-medium text-gray-900 dark:text-white break-words">{spaceName(space)}</span>
                </div>
              </Radio.Card>
            ))}
          </div>
        </Radio.Group>
      )}

      {into && (
        <p className="text-sm text-gray-700 dark:text-gray-300">
          {into === "organization"
            ? t("tracking.transfer.page.consequenceOrganization", {
                name: preview.organization,
                status: t(`tracking.status.${FIRST_STATUS.organization}`),
              })
            : t("tracking.transfer.page.consequencePersonal", { status: t(`tracking.status.${FIRST_STATUS.personal}`) })}
        </p>
      )}

      <div className="flex flex-col sm:flex-row justify-center gap-3">
        <Button onClick={accept} loading={busy} disabled={!into}>
          {t("tracking.transfer.page.accept")}
        </Button>
        <Button variant="default" onClick={decline} disabled={busy}>
          {t("tracking.transfer.page.decline")}
        </Button>
      </div>
    </>,
  );
};

export default TrackingTransfer;
