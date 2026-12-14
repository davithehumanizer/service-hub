import { Fragment, ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Badge, Button, Drawer, Loader, Modal, Select, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useNotification } from "../../context/NotificationContext";
import {
  DeviceEvent,
  DeviceEventSource,
  DeviceEventType,
  DeviceStatus,
  EVENT_SOURCES,
  INTERVENTION_TYPES,
  SYSTEM_EVENT_TYPES,
  TrackedDevice,
  trackingService,
} from "../../services/trackingService";
import EventForm from "./EventForm";
import { AttachmentGallery, AttachmentStrip } from "./Attachments";
import {
  EVENT_ICONS,
  STATUS_COLORS,
  eventTile,
  eventTitle,
  formatCost,
  formatDay,
  formatDuration,
  isSystemEvent,
  journeyOf,
  journeyTitle,
  transferData,
} from "./trackingLabels";

type Props = {
  device: TrackedDevice;
  /** Changed by the page when the history did: it reads it again. */
  refreshKey: number;
  /** The overview's: the latest five, no filters. */
  preview?: boolean;
  onShowAll?: () => void;
  /** An entry was changed or deleted here: the figures change too. */
  onChanged: () => void;
};

const PREVIEW = 5;

const utc = (locale: string, options: Intl.DateTimeFormatOptions) => (day: string) =>
  new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(new Date(day));

/** A device's history, the latest first, read like a service log (docs/device-tracking.md §6.6). */
const DeviceTimeline = ({ device, refreshKey, preview = false, onShowAll, onChanged }: Props) => {
  const { t, i18n } = useTranslation();
  const { showNotification } = useNotification();
  const phone = useMediaQuery("(max-width: 640px)");
  const [items, setItems] = useState<DeviceEvent[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [type, setType] = useState<DeviceEventType | null>(null);
  const [source, setSource] = useState<DeviceEventSource | null>(null);
  const [selected, setSelected] = useState<DeviceEvent | null>(null);
  const [editing, setEditing] = useState<DeviceEvent | null>(null);
  const [deleting, setDeleting] = useState<DeviceEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setFailed(false);
    trackingService
      .timeline(device.code, { type: type ?? undefined, source: source ?? undefined })
      .then((page) => {
        if (!current) return;
        setItems(page.items);
        setNextOffset(page.nextOffset);
      })
      .catch(() => current && setFailed(true))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [device.code, type, source, refreshKey, reload]);

  const loadMore = async () => {
    if (nextOffset == null || busy) return;
    setBusy(true);
    try {
      const page = await trackingService.timeline(device.code, {
        type: type ?? undefined,
        source: source ?? undefined,
        offset: nextOffset,
      });
      setItems((all) => [...all, ...page.items]);
      setNextOffset(page.nextOffset);
    } catch {
      showNotification(t("tracking.events.loadFailed"), "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleting || busy) return;
    setBusy(true);
    try {
      await trackingService.removeEvent(deleting.id);
      showNotification(t("tracking.events.deleted"), "success");
      setDeleting(null);
      setSelected(null);
      setReload((n) => n + 1);
      onChanged();
    } catch {
      showNotification(t("tracking.events.deleteFailed"), "error");
    } finally {
      setBusy(false);
    }
  };

  const shown = preview ? items.slice(0, PREVIEW) : items;
  // The purchase is not an entry: it closes the whole history, unfiltered.
  const purchase = !preview && nextOffset == null && !type && !source && device.acquiredAt;
  const years = new Set(shown.map((e) => e.occurredAt.slice(0, 4)));
  const byYear = !preview && years.size > 1;
  const dayMonth = utc(i18n.language, { day: "numeric", month: "short" });
  const month = utc(i18n.language, { month: "long", year: "numeric" });
  const monthShort = utc(i18n.language, { month: "short" });

  return (
    <div className="space-y-5">
      {!preview && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            aria-label={t("tracking.events.fields.type")}
            placeholder={t("tracking.events.anyType")}
            data={[...INTERVENTION_TYPES, ...SYSTEM_EVENT_TYPES].map((value) => ({
              value,
              label: t(`tracking.events.types.${value}`),
            }))}
            value={type}
            onChange={(value) => setType(value as DeviceEventType | null)}
            leftSection={<span className="material-symbols-outlined text-base">filter_list</span>}
            clearable
          />
          <Select
            aria-label={t("tracking.events.source")}
            placeholder={t("tracking.events.anySource")}
            data={EVENT_SOURCES.map((value) => ({ value, label: t(`tracking.events.sources.${value}`) }))}
            value={source}
            onChange={(value) => setSource(value as DeviceEventSource | null)}
            clearable
          />
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-8">
          <Loader size="sm" />
        </div>
      ) : failed ? (
        <p className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
          <span className="material-symbols-outlined text-base">error</span>
          {t("tracking.events.loadFailed")}
        </p>
      ) : shown.length === 0 && !purchase ? (
        <p className="rounded-xl border border-dashed border-gray-300 dark:border-gray-600 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
          {t("tracking.events.empty")}
        </p>
      ) : (
        <ol>
          {shown.map((event, i) => {
            const year = event.occurredAt.slice(0, 4);
            const newYear = byYear && (i === 0 || shown[i - 1].occurredAt.slice(0, 4) !== year);
            const last = i === shown.length - 1 && !purchase;
            return (
              <Fragment key={event.id}>
                {newYear && (
                  <li className="flex items-center gap-3 pb-4 sm:pl-20">
                    <span className="text-sm font-bold text-gray-700 dark:text-gray-200 tabular-nums">{year}</span>
                    <span className="flex-1 h-px bg-gray-200 dark:bg-gray-700" aria-hidden="true" />
                  </li>
                )}
                <Entry
                  icon={EVENT_ICONS[event.type]}
                  tile={eventTile(event.type)}
                  day={dayMonth(event.occurredAt)}
                  year={byYear ? null : year}
                  last={last}
                >
                  {event.type === "status_changed" || transferData(event) ? (
                    <StatusChange event={event} date={formatDay(event.occurredAt, i18n.language)} />
                  ) : isSystemEvent(event.type) ? (
                    <>
                      <p className="text-sm font-medium text-gray-600 dark:text-gray-300">{eventTitle(event, t)}</p>
                      <p className="sm:hidden text-xs text-gray-500 dark:text-gray-400">
                        {formatDay(event.occurredAt, i18n.language)}
                      </p>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="text-left font-semibold text-gray-900 dark:text-white hover:text-customgreen-700 dark:hover:text-customgreen-300 hover:underline focus:outline-none focus:underline break-words"
                        onClick={() => setSelected(event)}
                      >
                        {eventTitle(event, t)}
                      </button>
                      <EntrySummary event={event} onOpen={() => setSelected(event)} />
                    </>
                  )}
                </Entry>
              </Fragment>
            );
          })}
          {purchase && (
            <Entry
              icon="shopping_bag"
              tile="bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-300"
              day={monthShort(device.acquiredAt as string)}
              year={(device.acquiredAt as string).slice(0, 4)}
              last
            >
              <p className="text-sm font-medium text-gray-600 dark:text-gray-300">{t("tracking.events.purchase")}</p>
              <p className="sm:hidden text-xs text-gray-500 dark:text-gray-400">{month(device.acquiredAt as string)}</p>
            </Entry>
          )}
        </ol>
      )}

      {preview && items.length > 0 && onShowAll && (
        <Button
          variant="default"
          className="w-full sm:w-auto"
          onClick={onShowAll}
          rightSection={
            <span className="material-symbols-outlined text-base" aria-hidden="true">
              arrow_forward
            </span>
          }
        >
          {t("tracking.events.showAll")}
        </Button>
      )}
      {!preview && nextOffset != null && !loading && (
        <div className="flex justify-center">
          <Button variant="default" loading={busy} onClick={loadMore}>
            {t("tracking.events.loadMore")}
          </Button>
        </div>
      )}

      <Drawer
        opened={selected != null}
        onClose={() => setSelected(null)}
        position={phone ? "bottom" : "right"}
        size={phone ? "85%" : "md"}
        title={
          selected && (
            <span className="flex items-center gap-3">
              <span
                className={`flex flex-shrink-0 items-center justify-center w-9 h-9 rounded-lg ${eventTile(selected.type)}`}
              >
                <span className="material-symbols-outlined text-lg">{EVENT_ICONS[selected.type]}</span>
              </span>
              <span className="font-semibold text-gray-900 dark:text-white break-words">{eventTitle(selected, t)}</span>
            </span>
          )
        }
      >
        {selected && <EventDetail event={selected} onEdit={() => setEditing(selected)} onDelete={() => setDeleting(selected)} />}
      </Drawer>

      {editing && (
        <EventForm
          code={device.code}
          status={device.status}
          event={editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            setSelected(saved);
            setReload((n) => n + 1);
            onChanged();
          }}
        />
      )}

      <Modal opened={deleting != null} onClose={() => setDeleting(null)} title={t("tracking.events.deleteTitle")} centered>
        <Text size="sm" mb="lg">
          {t("tracking.events.deleteConfirm")}
          {deleting && deleting.attachments.length > 0 && (
            <> {t("tracking.attachments.goWithEvent", { count: deleting.attachments.length })}</>
          )}
        </Text>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="default" onClick={() => setDeleting(null)}>
            {t("personalDevices.cancel")}
          </Button>
          <Button color="red" loading={busy} onClick={remove}>
            {t("tracking.events.delete")}
          </Button>
        </div>
      </Modal>
    </div>
  );
};

/** One line of the log: its date in the margin, its tile on the rail, then what happened. */
const Entry = ({
  icon,
  tile,
  day,
  year,
  last,
  children,
}: {
  icon: string;
  tile: string;
  day: string;
  year: string | null;
  last: boolean;
  children: ReactNode;
}) => (
  <li className="flex gap-3 sm:gap-4">
    <div className="hidden sm:block w-16 flex-shrink-0 pt-1.5 text-right">
      <p className="text-sm font-semibold text-gray-700 dark:text-gray-200 tabular-nums">{day}</p>
      {year && <p className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">{year}</p>}
    </div>
    <div className="flex flex-shrink-0 flex-col items-center">
      <span className={`flex items-center justify-center w-9 h-9 rounded-lg ${tile}`}>
        <span className="material-symbols-outlined text-lg" aria-hidden="true">
          {icon}
        </span>
      </span>
      {!last && <span className="flex-1 w-px my-1 bg-gray-200 dark:bg-gray-700" aria-hidden="true" />}
    </div>
    <div className={`min-w-0 flex-1 pt-1.5 ${last ? "" : "pb-6"}`}>{children}</div>
  </li>
);

/** "In use → Broken", in the statuses' own colours; under a transfer, the status it restarted from. */
const StatusChange = ({ event, date }: { event: DeviceEvent; date: string }) => {
  const { t } = useTranslation();
  const transfer = transferData(event);
  const change = transfer ? transfer.status : (event.data as { from?: DeviceStatus; to?: DeviceStatus } | null);
  const from = change?.from;
  const to = change?.to;
  const badge = (status: DeviceStatus) => (
    <Badge size="sm" variant="light" color={STATUS_COLORS[status]} style={{ textTransform: "none" }}>
      {t(`tracking.status.${status}`)}
    </Badge>
  );
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium text-gray-600 dark:text-gray-300">
        {transfer ? eventTitle(event, t) : t("tracking.events.types.status_changed")}
      </p>
      {to && (
        <p
          className="flex flex-wrap items-center gap-1.5"
          aria-label={
            transfer
              ? t("tracking.events.statusChanged", {
                  from: from ? t(`tracking.status.${from}`) : "?",
                  to: t(`tracking.status.${to}`),
                })
              : eventTitle(event, t)
          }
        >
          {from && badge(from)}
          {from && (
            <span className="material-symbols-outlined text-sm text-gray-400" aria-hidden="true">
              arrow_forward
            </span>
          )}
          {badge(to)}
        </p>
      )}
      <p className="sm:hidden text-xs text-gray-500 dark:text-gray-400">{date}</p>
    </div>
  );
};

/** Who vouches for it: verified stands out, reported stays quiet. */
const SourceMark = ({ source }: { source: DeviceEventSource }) => {
  const { t } = useTranslation();
  const verified = source === "verified";
  return (
    <span
      className={`inline-flex items-center gap-0.5 ${
        verified ? "font-medium text-customgreen-700 dark:text-customgreen-300" : ""
      }`}
    >
      <span className="material-symbols-outlined text-sm" aria-hidden="true">
        {verified ? "verified" : "person"}
      </span>
      {t(`tracking.events.sources.${source}`)}
    </span>
  );
};

/** What the entry carries under its title: kind, cost, time, source, parts, files. */
const EntrySummary = ({ event, onOpen }: { event: DeviceEvent; onOpen: () => void }) => {
  const { t, i18n } = useTranslation();
  const facts: ReactNode[] = [
    <span key="date" className="sm:hidden">
      {formatDay(event.occurredAt, i18n.language)}
    </span>,
    // Unless it is the title already.
    (event.description || journeyTitle(journeyOf(event), t)) && (
      <span key="type">{t(`tracking.events.types.${event.type}`)}</span>
    ),
    event.cost != null && (
      <span key="cost" className="tabular-nums">
        {formatCost(event.cost, i18n.language)}
      </span>
    ),
    event.durationMinutes != null && (
      <span key="time" className="tabular-nums">
        {formatDuration(event.durationMinutes, t)}
      </span>
    ),
    <SourceMark key="source" source={event.source} />,
    event.edited && (
      <span key="edited" className="italic">
        {t("tracking.events.edited")}
      </span>
    ),
    event.journeyId && (
      <Link
        key="journey"
        to="/app/my-repairs"
        className="inline-flex items-center gap-0.5 font-medium text-customgreen-700 dark:text-customgreen-300 hover:underline"
      >
        <span className="material-symbols-outlined text-sm" aria-hidden="true">
          build
        </span>
        {t("tracking.journey.see")}
      </Link>
    ),
  ].filter(Boolean);
  return (
    <div className="mt-1 space-y-2">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
        {facts.map((fact, i) => (
          <Fragment key={i}>
            {/* The date comes first on a phone only: so does the dot after it. */}
            {i > 0 && (
              <span className={i === 1 ? "sm:hidden" : ""} aria-hidden="true">
                ·
              </span>
            )}
            {fact}
          </Fragment>
        ))}
      </p>
      {event.parts.length > 0 && <PartChips parts={event.parts} />}
      <AttachmentStrip attachments={event.attachments} onOpen={onOpen} />
    </div>
  );
};

const PartChips = ({ parts }: { parts: DeviceEvent["parts"] }) => {
  const { t } = useTranslation();
  return (
    <ul className="flex flex-wrap gap-1.5">
      {parts.map((part, i) => (
        <li
          key={i}
          className="inline-flex items-center gap-1 rounded-full bg-gray-100 dark:bg-gray-700 px-2.5 py-0.5 text-xs text-gray-700 dark:text-gray-200"
        >
          <span className="material-symbols-outlined text-sm text-gray-500 dark:text-gray-400" aria-hidden="true">
            settings
          </span>
          <span className="font-medium">{part.name}</span>
          {[part.partNumber, part.condition && t(`tracking.events.conditions.${part.condition}`)]
            .filter(Boolean)
            .map((extra) => (
              <span key={String(extra)} className="text-gray-500 dark:text-gray-400">
                · {extra}
              </span>
            ))}
        </li>
      ))}
    </ul>
  );
};

/** The drawer: every fact of the entry, its notes and files, and what its author may do. */
const EventDetail = ({
  event,
  onEdit,
  onDelete,
}: {
  event: DeviceEvent;
  onEdit: () => void;
  onDelete: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const facts: [string, ReactNode][] = [
    [t("tracking.events.fields.date"), formatDay(event.occurredAt, i18n.language)],
    [t("tracking.events.fields.type"), t(`tracking.events.types.${event.type}`)],
    [t("tracking.events.source"), <SourceMark source={event.source} />],
  ];
  if (event.cost != null) facts.push([t("tracking.events.fields.cost"), formatCost(event.cost, i18n.language)]);
  if (event.durationMinutes != null) {
    facts.push([t("tracking.device.timeSpent"), formatDuration(event.durationMinutes, t)]);
  }
  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
            <dd className="mt-0.5 text-sm font-medium text-gray-900 dark:text-white tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {event.parts.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t("tracking.events.fields.parts")}</h3>
          <PartChips parts={event.parts} />
        </section>
      )}
      {event.notes && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t("tracking.events.fields.notes")}</h3>
          <p className="rounded-xl bg-gray-50 dark:bg-gray-700 p-3 text-sm text-gray-800 dark:text-gray-100 whitespace-pre-wrap break-words">
            {event.notes}
          </p>
        </section>
      )}
      {event.attachments.length > 0 && <AttachmentGallery attachments={event.attachments} />}
      {event.edited && <p className="text-xs italic text-gray-500 dark:text-gray-400">{t("tracking.events.edited")}</p>}
      {event.editable && (
        <div className="flex flex-wrap gap-2 pt-4 border-t border-gray-200 dark:border-gray-700">
          <Button
            variant="default"
            leftSection={<span className="material-symbols-outlined text-base">edit</span>}
            onClick={onEdit}
          >
            {t("tracking.events.edit")}
          </Button>
          <Button
            variant="subtle"
            color="red"
            leftSection={<span className="material-symbols-outlined text-base">delete</span>}
            onClick={onDelete}
          >
            {t("tracking.events.delete")}
          </Button>
        </div>
      )}
    </div>
  );
};

export default DeviceTimeline;
