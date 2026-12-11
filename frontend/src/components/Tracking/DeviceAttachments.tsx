import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Loader, Modal, Select, Text } from "@mantine/core";
import { useNotification } from "../../context/NotificationContext";
import { DeviceAttachment, TrackedDevice, trackingService } from "../../services/trackingService";
import { AttachmentGallery } from "./Attachments";
import { formatDay } from "./trackingLabels";

type Props = {
  device: TrackedDevice;
  refreshKey: number;
  /** A file was removed: the history shows it no more. */
  onChanged: () => void;
};

const DEVICE_ITSELF = "device";

/** A device's photos and PDFs, filterable by event (docs/device-tracking.md §6.3). */
const DeviceAttachments = ({ device, refreshKey, onChanged }: Props) => {
  const { t, i18n } = useTranslation();
  const { showNotification } = useNotification();
  const [items, setItems] = useState<DeviceAttachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<string | null>(null);
  const [removing, setRemoving] = useState<DeviceAttachment | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setFailed(false);
    trackingService
      .attachments(device.code)
      .then((found) => current && setItems(found))
      .catch(() => current && setFailed(true))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [device.code, refreshKey]);

  const remove = async () => {
    if (!removing || busy) return;
    setBusy(true);
    try {
      await trackingService.removeAttachment(removing.id);
      setItems((all) => all.filter((a) => a.id !== removing.id));
      showNotification(t("tracking.attachments.removed"), "success");
      setRemoving(null);
      if (removing.eventId) onChanged();
    } catch {
      showNotification(t("tracking.attachments.removeFailed"), "error");
    } finally {
      setBusy(false);
    }
  };

  const origin = (a: DeviceAttachment) =>
    a.event
      ? `${formatDay(a.event.occurredAt, i18n.language)} · ${a.event.description || t(`tracking.events.types.${a.event.type}`)}`
      : t("tracking.attachments.deviceItself");

  // One choice per event that has files, in the order they come.
  const choices = new Map<string, string>();
  for (const a of items) choices.set(a.eventId ?? DEVICE_ITSELF, origin(a));
  const shown = filter ? items.filter((a) => (a.eventId ?? DEVICE_ITSELF) === filter) : items;

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Loader size="sm" />
      </div>
    );
  }
  if (failed) {
    return (
      <p className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
        <span className="material-symbols-outlined text-base">error</span>
        {t("tracking.attachments.loadFailed")}
      </p>
    );
  }
  if (!items.length) {
    return (
      <p className="rounded-xl border border-dashed border-gray-300 dark:border-gray-600 py-8 px-4 text-center text-sm text-gray-500 dark:text-gray-400">
        {t("tracking.attachments.empty")}
      </p>
    );
  }
  return (
    <div className="space-y-5">
      {choices.size > 1 && (
        <Select
          className="sm:max-w-sm"
          aria-label={t("tracking.attachments.filter")}
          placeholder={t("tracking.attachments.all")}
          data={[...choices].map(([value, label]) => ({ value, label }))}
          value={filter}
          onChange={setFilter}
          leftSection={<span className="material-symbols-outlined text-base">filter_list</span>}
          clearable
        />
      )}
      <AttachmentGallery attachments={shown} meta={origin} onRemove={setRemoving} />

      <Modal opened={removing != null} onClose={() => setRemoving(null)} title={t("tracking.attachments.removeTitle")} centered>
        <Text size="sm" mb="lg" className="break-words">
          {t("tracking.attachments.removeConfirm", { name: removing?.originalName })}
        </Text>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="default" onClick={() => setRemoving(null)}>
            {t("personalDevices.cancel")}
          </Button>
          <Button color="red" loading={busy} onClick={remove}>
            {t("tracking.attachments.removeAction")}
          </Button>
        </div>
      </Modal>
    </div>
  );
};

export default DeviceAttachments;
