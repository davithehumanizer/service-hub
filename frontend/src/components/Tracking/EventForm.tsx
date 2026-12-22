import { ReactNode, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionIcon, Badge, Button, Checkbox, FileButton, Modal, NumberInput, Textarea, TextInput } from "@mantine/core";
import { useId, useMediaQuery } from "@mantine/hooks";
import { useNotification } from "../../context/NotificationContext";
import {
  ATTACHMENT_TYPES,
  DEVICE_STATUSES,
  DeviceEvent,
  DeviceEventInput,
  DevicePart,
  DeviceStatus,
  INTERVENTION_TYPES,
  InterventionType,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
  PART_CONDITIONS,
  trackingService,
} from "../../services/trackingService";
import { EVENT_ICONS, STATUS_COLORS, formatDuration, todayLocal } from "./trackingLabels";
import { DocumentTile, LocalFileTile, PhotoTile, RemoveFileButton } from "./Attachments";
import { DataNotice } from "../LegalLinks";

type Props = {
  code: string;
  /** The device's status now, which "after it" may change. */
  status: DeviceStatus;
  /** The event to change; a new one otherwise. */
  event?: DeviceEvent;
  onClose: () => void;
  /** `statusChanged`: the device changed status with it. */
  onSaved: (event: DeviceEvent, statusChanged: boolean) => void;
  /** Its passport now, offered to go public with "Ready for sale". */
  passport?: { public: boolean; organization: boolean };
};

type Detail = "parts" | "cost" | "time" | "notes" | "files";
type When = "today" | "yesterday" | "other";
type NextStatus = DeviceStatus | "keep";

/** What most people log; the others wait behind "More types". */
const COMMON_TYPES: InterventionType[] = ["repair", "part_replacement", "maintenance", "software_update", "issue", "inspection"];
const MORE_TYPES = INTERVENTION_TYPES.filter((type) => !COMMON_TYPES.includes(type));

/** Where the device likely stands after it: the first is suggested, "keep" changes nothing. */
const NEXT: Record<InterventionType, NextStatus[]> = {
  repair: ["in_use", "in_repair", "ready_for_sale"],
  part_replacement: ["in_use", "in_repair", "ready_for_sale"],
  maintenance: ["keep", "in_use"],
  software_update: ["keep", "in_use"],
  upgrade: ["keep", "in_use"],
  issue: ["broken", "in_repair", "recycled"],
  inspection: ["keep", "in_repair", "recycled"],
  quality_check: ["ready_for_sale", "in_use"],
  resale_preparation: ["ready_for_sale", "left"],
  other: ["keep", "in_use", "in_repair"],
};

const DURATIONS = [15, 30, 45, 60, 90, 120];

const DETAILS: { key: Detail; icon: string; label: string }[] = [
  { key: "parts", icon: "settings", label: "tracking.events.fields.parts" },
  { key: "cost", icon: "euro", label: "tracking.events.fields.cost" },
  { key: "time", icon: "schedule", label: "tracking.device.timeSpent" },
  { key: "notes", icon: "notes", label: "tracking.events.fields.notes" },
  { key: "files", icon: "attach_file", label: "tracking.attachments.title" },
];

const yesterdayLocal = () => {
  const day = new Date(Date.now() - 86_400_000);
  return new Date(day.getTime() - day.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

const whenOf = (day: string): When => (day === todayLocal() ? "today" : day === yesterdayLocal() ? "yesterday" : "other");

const BLANK_PART = { name: "", partNumber: "" };

/** A round toggle: the form's one way of picking among a few. */
const Pill = ({
  pressed,
  onClick,
  icon,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  icon?: string;
  children: ReactNode;
}) => (
  <button
    type="button"
    aria-pressed={pressed}
    onClick={onClick}
    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm text-left transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-customgreen-500 ${
      pressed
        ? "border-customgreen-500 bg-customgreen-50 text-customgreen-700 font-semibold dark:bg-customgreen-900 dark:text-customgreen-300"
        : "border-gray-300 text-gray-700 hover:border-customgreen-500 dark:border-gray-600 dark:text-gray-200"
    }`}
  >
    {icon && (
      <span className="material-symbols-outlined flex-shrink-0 text-lg" aria-hidden="true">
        {icon}
      </span>
    )}
    {children}
  </button>
);

const LINK = "inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-semibold text-customgreen-700 dark:text-customgreen-300 hover:bg-gray-100 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-customgreen-500";
const HEADING = "text-sm font-semibold text-gray-900 dark:text-white";

/** Adds an intervention to a device, or changes one (docs/device-tracking.md §6.4). */
const EventForm = ({ code, status, event, onClose, onSaved, passport }: Props) => {
  const { t, i18n } = useTranslation();
  const { showNotification } = useNotification();
  const phone = useMediaQuery("(max-width: 640px)");
  const whenId = useId();
  const statusId = useId();
  const partNameRef = useRef<HTMLInputElement>(null);
  const resetFiles = useRef<() => void>(null);
  // The language's decimal mark: "12,50" typed in French is not 1250. A "." is taken too.
  const decimalSeparator = (1.5).toLocaleString(i18n.language).charAt(1);
  const [type, setType] = useState<InterventionType | null>((event?.type as InterventionType) ?? null);
  const [showMore, setShowMore] = useState(false);
  const [occurredAt, setOccurredAt] = useState(event?.occurredAt ?? todayLocal());
  const [when, setWhen] = useState<When>(whenOf(occurredAt));
  const [description, setDescription] = useState(event?.description ?? "");
  const [parts, setParts] = useState<DevicePart[]>(event?.parts ?? []);
  const [draft, setDraft] = useState(BLANK_PART);
  const [condition, setCondition] = useState<DevicePart["condition"]>(null);
  const [cost, setCost] = useState<number | string>(event?.cost ?? "");
  const [duration, setDuration] = useState<number | "">(event?.durationMinutes ?? "");
  const [customTime, setCustomTime] = useState(
    event?.durationMinutes != null && !DURATIONS.includes(event.durationMinutes),
  );
  const [notes, setNotes] = useState(event?.notes ?? "");
  // Sent once the event is saved; those removed go then too.
  const [files, setFiles] = useState<File[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [open, setOpen] = useState<Record<Detail, boolean>>({
    parts: Boolean(event?.parts.length),
    cost: event?.cost != null,
    time: event?.durationMinutes != null,
    notes: Boolean(event?.notes),
    files: Boolean(event?.attachments.length),
  });
  const [nextStatus, setNextStatus] = useState<NextStatus>("keep");
  const [otherStatuses, setOtherStatuses] = useState(false);
  // Ticked for an organization, which sells; a person decides (§2.5).
  const [publish, setPublish] = useState(passport?.organization ?? false);
  const offerPassport = !event && nextStatus === "ready_for_sale" && passport != null && !passport.public;
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [saving, setSaving] = useState(false);

  // An error goes as soon as its field is changed.
  const clearError = (field: string) => setErrors((all) => ({ ...all, [field]: undefined }));

  const pickType = (value: InterventionType) => {
    setType(value);
    clearError("type");
    // A suggestion that is already the status suggests nothing.
    const next = NEXT[value][0];
    setNextStatus(next === status ? "keep" : next);
    setOtherStatuses(false);
    if (value === "part_replacement") setOpen((all) => ({ ...all, parts: true }));
  };

  const pickWhen = (value: When) => {
    setWhen(value);
    clearError("date");
    if (value === "today") setOccurredAt(todayLocal());
    if (value === "yesterday") setOccurredAt(yesterdayLocal());
  };

  /** Taking a detail away takes what was typed in it too. */
  const closeDetail = (key: Detail) => {
    setOpen((all) => ({ ...all, [key]: false }));
    if (key === "parts") {
      setParts([]);
      setDraft(BLANK_PART);
      setCondition(null);
      clearError("part");
    }
    if (key === "cost") setCost("");
    if (key === "time") {
      setDuration("");
      setCustomTime(false);
    }
    if (key === "notes") setNotes("");
    if (key === "files") {
      setFiles([]);
      setRemoved((event?.attachments ?? []).filter((a) => a.deletable).map((a) => a.id));
      clearError("files");
    }
  };

  const kept = (event?.attachments ?? []).filter((a) => !removed.includes(a.id));

  /** What the server would refuse is refused here, with its name. */
  const addFiles = (picked: File[]) => {
    resetFiles.current?.();
    const problems: string[] = [];
    const accepted = picked.filter((file) => {
      if (!ATTACHMENT_TYPES.includes(file.type)) {
        problems.push(t("tracking.attachments.errors.type", { name: file.name }));
        return false;
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        problems.push(t("tracking.attachments.errors.size", { name: file.name }));
        return false;
      }
      return true;
    });
    const room = MAX_ATTACHMENTS - kept.length - files.length;
    if (accepted.length > room) problems.push(t("tracking.attachments.errors.tooMany", { max: MAX_ATTACHMENTS }));
    setFiles((all) => [...all, ...accepted.slice(0, Math.max(0, room))]);
    setErrors((all) => ({ ...all, files: problems.join(" ") || undefined }));
  };

  /** The part being typed, if any; `false` when it has a reference and no name. */
  const pendingPart = (): DevicePart | null | false => {
    const name = draft.name.trim();
    const partNumber = draft.partNumber.trim();
    if (!name) return partNumber ? false : null;
    return { name, partNumber: partNumber || null, condition };
  };

  const addPart = () => {
    const part = pendingPart();
    if (part === false || part === null) {
      setErrors((all) => ({ ...all, part: t("tracking.events.errors.partNameRequired") }));
    } else {
      setParts((all) => [...all, part]);
      setDraft(BLANK_PART);
      setCondition(null);
      clearError("part");
    }
    partNameRef.current?.focus();
  };

  const setTime = (hours: number | string, minutes: number | string) => {
    const total = (Number(hours) || 0) * 60 + (Number(minutes) || 0);
    setDuration(total > 0 ? total : "");
  };

  const save = async () => {
    if (saving) return;
    // A part typed and not yet added is taken as it is.
    const pending = pendingPart();
    const found: Record<string, string> = {};
    if (!type) found.type = t("tracking.events.errors.typeRequired");
    if (!occurredAt) found.date = t("tracking.events.errors.dateRequired");
    else if (occurredAt > todayLocal()) found.date = t("tracking.events.errors.dateFuture");
    if (pending === false) found.part = t("tracking.events.errors.partNameRequired");
    setErrors(found);
    if (Object.keys(found).length || !type || pending === false) return;

    const entered: DeviceEventInput = {
      type,
      occurredAt,
      description: description.trim() || null,
      notes: notes.trim() || null,
      cost: cost === "" ? null : Number(cost),
      durationMinutes: duration === "" ? null : duration,
      parts: [...parts, ...(pending ? [pending] : [])].map((p) => ({
        name: p.name,
        partNumber: p.partNumber ?? null,
        condition: p.condition ?? null,
      })),
    };
    // A change sends only what changed: saved untouched, it would show as edited.
    const changes = event ? changed(event, entered) : entered;
    const filesChanged = files.length > 0 || removed.length > 0;
    if (event && Object.keys(changes).length === 0 && !filesChanged) {
      onClose();
      return;
    }
    const newStatus = !event && nextStatus !== "keep" ? nextStatus : null;
    const goPublic = offerPassport && publish;
    setSaving(true);
    try {
      let saved = !event
        ? await trackingService.addEvent(code, {
            ...entered,
            type,
            occurredAt,
            ...(newStatus ? { status: newStatus } : {}),
          })
        : Object.keys(changes).length
          ? await trackingService.updateEvent(event.id, changes)
          : event;
      // The event is saved: a file that fails does not undo it.
      let filesSaved = true;
      try {
        for (const id of removed) await trackingService.removeAttachment(id);
        const added = files.length ? await trackingService.attach(code, files, saved.id) : [];
        saved = { ...saved, attachments: [...saved.attachments.filter((a) => !removed.includes(a.id)), ...added] };
      } catch {
        filesSaved = false;
      }
      if (filesSaved) showNotification(t(event ? "tracking.events.updated" : "tracking.events.saved"), "success");
      else showNotification(t("tracking.attachments.failed"), "error");
      if (goPublic) {
        await trackingService
          .update(code, { passportPublic: true })
          .catch(() => showNotification(t("tracking.passport.toggleFailed"), "error"));
      }
      onSaved(saved, Boolean(newStatus));
    } catch {
      showNotification(t("tracking.events.saveFailed"), "error");
    } finally {
      setSaving(false);
    }
  };

  const shownTypes = showMore
    ? [...COMMON_TYPES, ...MORE_TYPES]
    : [...COMMON_TYPES, ...(type && MORE_TYPES.includes(type) ? [type] : [])];
  const optional = (
    <span className="font-normal text-gray-500 dark:text-gray-400">{t("tracking.events.fields.optional")}</span>
  );
  const spelledDay = occurredAt
    ? new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
        new Date(occurredAt),
      )
    : "";

  // Suggesting the status it already has is suggesting to leave it.
  const suggested = type ? (NEXT[type][0] === status ? "keep" : NEXT[type][0]) : null;
  const statusOptions: NextStatus[] = type
    ? ["keep", ...NEXT[type].filter((s): s is DeviceStatus => s !== "keep" && s !== status)]
    : [];
  const otherOptions = DEVICE_STATUSES.filter((s) => s !== status && !statusOptions.includes(s));
  const statusPill = (value: NextStatus) => {
    const color = STATUS_COLORS[value === "keep" ? status : value];
    return (
      <Pill key={value} pressed={nextStatus === value} onClick={() => setNextStatus(value)}>
        <span
          className="w-2 h-2 rounded-full flex-shrink-0"
          style={{ background: `var(--mantine-color-${color}-6)` }}
          aria-hidden="true"
        />
        {value === "keep" ? t("tracking.events.fields.statusUnchanged") : t(`tracking.status.${value}`)}
        {value === suggested && (
          <span className="rounded-full border border-customgreen-500 px-1.5 text-xs font-semibold text-customgreen-700 dark:text-customgreen-300">
            {t("tracking.events.fields.suggested")}
          </span>
        )}
      </Pill>
    );
  };

  const detailBody = (key: Detail) => {
    if (key === "files") {
      const room = MAX_ATTACHMENTS - kept.length - files.length;
      return (
        <>
          {(kept.length > 0 || files.length > 0) && (
            <ul className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {kept.map((a) => (
                <li key={a.id} className="relative">
                  {a.kind === "photo" ? (
                    <PhotoTile attachment={a} className="w-full h-20" />
                  ) : (
                    <DocumentTile name={a.originalName} className="w-full h-20" />
                  )}
                  {a.deletable && (
                    <RemoveFileButton name={a.originalName} onClick={() => setRemoved((all) => [...all, a.id])} />
                  )}
                </li>
              ))}
              {files.map((file, i) => (
                <li key={`${i}-${file.name}`} className="relative">
                  <LocalFileTile file={file} className="w-full h-20" />
                  <RemoveFileButton
                    name={file.name}
                    onClick={() => {
                      setFiles((all) => all.filter((_, j) => j !== i));
                      clearError("files");
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <FileButton resetRef={resetFiles} multiple accept={ATTACHMENT_TYPES.join(",")} onChange={addFiles}>
              {(props) => (
                <Button
                  {...props}
                  variant="default"
                  disabled={room <= 0}
                  leftSection={
                    <span className="material-symbols-outlined text-base" aria-hidden="true">
                      add_photo_alternate
                    </span>
                  }
                >
                  {t("tracking.attachments.add")}
                </Button>
              )}
            </FileButton>
            <span className="text-xs text-gray-500 dark:text-gray-400">
              {t("tracking.attachments.hint", { max: MAX_ATTACHMENTS })}
            </span>
          </div>
          {errors.files && <p className="text-xs text-red-600 dark:text-red-400">{errors.files}</p>}
        </>
      );
    }
    if (key === "parts") {
      return (
        <>
          {parts.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {parts.map((p, i) => (
                <li
                  key={`${i}-${p.name}`}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 py-0.5 pl-2.5 pr-1 text-sm"
                >
                  <span className="material-symbols-outlined text-base text-gray-500 dark:text-gray-400" aria-hidden="true">
                    settings
                  </span>
                  <span className="min-w-0 break-words font-medium text-gray-900 dark:text-white">{p.name}</span>
                  {p.condition && (
                    <span className="text-gray-500 dark:text-gray-400">{t(`tracking.events.conditions.${p.condition}`)}</span>
                  )}
                  {p.partNumber && <span className="font-mono text-xs text-gray-500 dark:text-gray-400">{p.partNumber}</span>}
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size="sm"
                    radius="xl"
                    aria-label={t("tracking.events.fields.removeDetail", { name: p.name })}
                    onClick={() => setParts((all) => all.filter((_, j) => j !== i))}
                  >
                    <span className="material-symbols-outlined text-base">close</span>
                  </ActionIcon>
                </li>
              ))}
            </ul>
          )}
          {parts.length < 20 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <TextInput
                ref={partNameRef}
                className="sm:col-span-2"
                aria-label={t("tracking.events.fields.partName")}
                placeholder={t("tracking.events.fields.partName")}
                value={draft.name}
                maxLength={255}
                onChange={(e) => {
                  const name = e.currentTarget.value;
                  setDraft((d) => ({ ...d, name }));
                  clearError("part");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addPart();
                  }
                }}
                error={errors.part}
              />
              <TextInput
                aria-label={t("tracking.events.fields.partNumber")}
                placeholder={t("tracking.events.fields.partNumberOptional")}
                value={draft.partNumber}
                maxLength={100}
                onChange={(e) => {
                  const partNumber = e.currentTarget.value;
                  setDraft((d) => ({ ...d, partNumber }));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addPart();
                  }
                }}
              />
              <div
                role="group"
                aria-label={t("tracking.events.fields.partCondition")}
                className="sm:col-span-2 flex flex-wrap gap-1 self-start rounded-lg border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 p-1"
              >
                {PART_CONDITIONS.map((value) => {
                  const on = condition === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setCondition(on ? null : value)}
                      className={`flex-1 rounded-md px-3 py-1 text-sm transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-customgreen-500 ${
                        on
                          ? "bg-white dark:bg-gray-600 font-semibold text-gray-900 dark:text-white shadow-sm"
                          : "text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
                      }`}
                    >
                      {t(`tracking.events.conditions.${value}`)}
                    </button>
                  );
                })}
              </div>
              <div className="flex sm:justify-end">
                <Button
                  variant="default"
                  className="w-full sm:w-auto"
                  leftSection={<span className="material-symbols-outlined text-base">add</span>}
                  onClick={addPart}
                >
                  {t("tracking.events.fields.addPart")}
                </Button>
              </div>
            </div>
          )}
        </>
      );
    }
    if (key === "cost") {
      return (
        <NumberInput
          className="sm:w-48"
          aria-label={t("tracking.events.fields.cost")}
          placeholder="0"
          value={cost}
          onChange={setCost}
          min={0}
          max={99999999.99}
          decimalScale={2}
          decimalSeparator={decimalSeparator}
          allowNegative={false}
          rightSection={<span className="text-sm text-gray-500 dark:text-gray-400">€</span>}
        />
      );
    }
    if (key === "time") {
      const hours = duration === "" ? "" : Math.floor(duration / 60);
      const minutes = duration === "" ? "" : duration % 60;
      return (
        <>
          <div role="group" aria-label={t("tracking.device.timeSpent")} className="flex flex-wrap gap-2">
            {DURATIONS.map((value) => (
              <Pill
                key={value}
                pressed={!customTime && duration === value}
                onClick={() => {
                  setCustomTime(false);
                  setDuration(value);
                }}
              >
                {formatDuration(value, t)}
              </Pill>
            ))}
            <Pill pressed={customTime} onClick={() => setCustomTime(true)}>
              {t("tracking.events.fields.otherDuration")}
            </Pill>
          </div>
          {customTime && (
            <div className="grid grid-cols-2 gap-2 sm:w-64">
              <NumberInput
                aria-label={t("tracking.events.fields.hours")}
                value={hours}
                onChange={(value) => setTime(value, minutes)}
                min={0}
                max={165}
                allowDecimal={false}
                allowNegative={false}
                rightSection={<span className="text-sm text-gray-500 dark:text-gray-400">{t("tracking.events.fields.hoursUnit")}</span>}
              />
              <NumberInput
                aria-label={t("tracking.events.fields.minutes")}
                value={minutes}
                onChange={(value) => setTime(hours, value)}
                min={0}
                max={59}
                allowDecimal={false}
                allowNegative={false}
                rightSection={<span className="text-sm text-gray-500 dark:text-gray-400">{t("tracking.events.fields.minutesUnit")}</span>}
              />
            </div>
          )}
        </>
      );
    }
    return (
      <Textarea
        aria-label={t("tracking.events.fields.notes")}
        value={notes}
        maxLength={5000}
        autosize
        minRows={3}
        maxRows={8}
        onChange={(e) => setNotes(e.currentTarget.value)}
      />
    );
  };

  const closedDetails = DETAILS.filter((d) => !open[d.key]);

  return (
    <Modal
      opened
      onClose={onClose}
      title={<span className="font-semibold">{t(event ? "tracking.events.editTitle" : "tracking.events.addTitle")}</span>}
      size="lg"
      fullScreen={phone}
    >
      <div className="space-y-6">
        <fieldset>
          <legend className={`mb-2 ${HEADING}`}>{t("tracking.events.fields.typeQuestion")}</legend>
          <div className="flex flex-wrap gap-2">
            {shownTypes.map((value) => (
              <Pill key={value} pressed={type === value} onClick={() => pickType(value)} icon={EVENT_ICONS[value]}>
                {t(`tracking.events.types.${value}`)}
              </Pill>
            ))}
            {!showMore && (
              <button type="button" className={LINK} onClick={() => setShowMore(true)}>
                <span className="material-symbols-outlined text-lg" aria-hidden="true">
                  expand_more
                </span>
                {t("tracking.events.fields.moreTypes")}
              </button>
            )}
          </div>
          {errors.type && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{errors.type}</p>}
        </fieldset>

        <TextInput
          size="md"
          label={
            <>
              {t("tracking.events.fields.inAFewWords")} {optional}
            </>
          }
          placeholder={t(type ? `tracking.events.placeholders.${type}` : "tracking.events.fields.descriptionPlaceholder")}
          value={description}
          maxLength={255}
          onChange={(e) => setDescription(e.currentTarget.value)}
        />
        <DataNotice text={t("legal.notices.history")} />

        <div>
          <p id={whenId} className={`mb-2 ${HEADING}`}>
            {t("tracking.events.fields.when")}
          </p>
          <div role="group" aria-labelledby={whenId} className="flex flex-wrap items-center gap-2">
            <Pill pressed={when === "today"} onClick={() => pickWhen("today")}>
              {t("tracking.events.fields.today")}
            </Pill>
            <Pill pressed={when === "yesterday"} onClick={() => pickWhen("yesterday")}>
              {t("tracking.events.fields.yesterday")}
            </Pill>
            <Pill pressed={when === "other"} onClick={() => pickWhen("other")}>
              {t("tracking.events.fields.otherDate")}
            </Pill>
            {when === "other" && (
              <TextInput
                type="date"
                aria-label={t("tracking.events.fields.date")}
                value={occurredAt}
                max={todayLocal()}
                onChange={(e) => {
                  setOccurredAt(e.currentTarget.value);
                  clearError("date");
                }}
              />
            )}
            {spelledDay && <span className="text-sm text-gray-500 dark:text-gray-400">{spelledDay}</span>}
          </div>
          {errors.date && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{errors.date}</p>}
        </div>

        {DETAILS.filter((d) => open[d.key]).map((d) => (
          <section key={d.key} className="rounded-xl border border-gray-200 dark:border-gray-600 p-3 sm:p-4 space-y-3">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-lg text-customgreen-700 dark:text-customgreen-300" aria-hidden="true">
                {d.icon}
              </span>
              <h3 className={HEADING}>{t(d.label)}</h3>
              <ActionIcon
                className="ml-auto"
                variant="subtle"
                color="gray"
                aria-label={t("tracking.events.fields.removeDetail", { name: t(d.label) })}
                onClick={() => closeDetail(d.key)}
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </ActionIcon>
            </div>
            {detailBody(d.key)}
          </section>
        ))}

        {closedDetails.length > 0 && (
          <div>
            <p className="mb-2 text-sm text-gray-500 dark:text-gray-400">{t("tracking.events.fields.addIfNeeded")}</p>
            <div className="flex flex-wrap gap-2">
              {closedDetails.map((d) => (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setOpen((all) => ({ ...all, [d.key]: true }))}
                  className="inline-flex items-center gap-1 rounded-full border border-dashed border-gray-300 dark:border-gray-600 px-3 py-1.5 text-sm font-medium text-customgreen-700 dark:text-customgreen-300 hover:border-customgreen-500 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-customgreen-500"
                >
                  <span className="material-symbols-outlined text-base" aria-hidden="true">
                    add
                  </span>
                  {t(d.label)}
                </button>
              ))}
            </div>
          </div>
        )}

        {!event && type && (
          <section aria-labelledby={statusId} className="rounded-xl bg-gray-50 dark:bg-gray-700 p-4 space-y-3">
            <div>
              <h3 id={statusId} className={HEADING}>
                {t("tracking.events.fields.statusQuestion")}
              </h3>
              <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
                {t("tracking.events.fields.statusNow")}
                <Badge size="sm" variant="light" color={STATUS_COLORS[status]}>
                  {t(`tracking.status.${status}`)}
                </Badge>
                <span>{t("tracking.events.fields.statusHistoryNote")}</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {statusOptions.map(statusPill)}
              {otherStatuses ? (
                otherOptions.map(statusPill)
              ) : (
                <button type="button" className={LINK} onClick={() => setOtherStatuses(true)}>
                  {t("tracking.events.fields.otherStatus")}
                </button>
              )}
            </div>
            {offerPassport && (
              <Checkbox
                checked={publish}
                onChange={(e) => setPublish(e.currentTarget.checked)}
                label={t("tracking.passport.offer.label")}
                description={t("tracking.passport.offer.text")}
              />
            )}
          </section>
        )}

        {/* On a phone the form scrolls: its actions stay in reach. */}
        <div
          className="sticky bottom-0 -mx-4 px-4 py-3 border-t border-gray-200 dark:border-gray-700 flex flex-wrap justify-end gap-2"
          style={{ background: "var(--mantine-color-body)" }}
        >
          <Button variant="default" onClick={onClose}>
            {t("personalDevices.cancel")}
          </Button>
          <Button loading={saving} onClick={save}>
            {t("tracking.events.save")}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

/** What differs from the event as stored; parts are sent whole or not at all. */
const changed = (event: DeviceEvent, entered: DeviceEventInput): DeviceEventInput => {
  const changes: DeviceEventInput = {};
  if (entered.type !== event.type) changes.type = entered.type;
  if (entered.occurredAt !== event.occurredAt) changes.occurredAt = entered.occurredAt;
  if (entered.description !== event.description) changes.description = entered.description;
  if (entered.notes !== event.notes) changes.notes = entered.notes;
  if (entered.cost !== event.cost) changes.cost = entered.cost;
  if (entered.durationMinutes !== event.durationMinutes) changes.durationMinutes = entered.durationMinutes;
  const samePart = (a: DeviceEvent["parts"][number], b: DeviceEvent["parts"][number]) =>
    a.name === b.name && (a.partNumber ?? null) === (b.partNumber ?? null) && (a.condition ?? null) === (b.condition ?? null);
  const parts = entered.parts ?? [];
  if (parts.length !== event.parts.length || parts.some((p, i) => !samePart(p, event.parts[i]))) {
    changes.parts = parts;
  }
  return changes;
};

export default EventForm;
