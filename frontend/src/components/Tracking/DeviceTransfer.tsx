import { FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Modal, TextInput } from "@mantine/core";
import { useNotification } from "../../context/NotificationContext";
import { PendingTransfer, SentTransfer, TrackedDevice, trackingService } from "../../services/trackingService";
import InvitationLinkModal from "./InvitationLinkModal";
import { formatDay, transferError } from "./trackingLabels";
import { DataNotice } from "../LegalLinks";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Offering a device to someone (docs/device-tracking.md §6.9): the offer's
 * form, and the offer still pending, which its sender renews or withdraws.
 */
const DeviceTransfer = ({
  device,
  offering,
  onClose,
  onChange,
}: {
  device: TrackedDevice;
  offering: boolean;
  onClose: () => void;
  onChange: (transfer: PendingTransfer | null) => void;
}) => {
  const { t, i18n } = useTranslation();
  const { showNotification } = useNotification();
  const [email, setEmail] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<{ email: string; url: string; emailSent: boolean } | null>(null);
  const pending = device.transfer;

  const sent = ({ transfer, emailSent, link: url }: SentTransfer, wanted: boolean) => {
    onChange(transfer);
    if (url && (!emailSent || !wanted)) setLink({ email: transfer.toEmail, url, emailSent: emailSent || !wanted });
    else if (emailSent) showNotification(t("tracking.transfer.sent", { email: transfer.toEmail }), "success");
    else showNotification(t("tracking.transfer.notSentNoLink"), "error");
  };

  const offer = async (event: FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (!EMAIL.test(address)) {
      setInvalid(true);
      return;
    }
    setBusy(true);
    try {
      sent(await trackingService.offer(device.code, address), true);
      setEmail("");
      onClose();
    } catch (code) {
      showNotification(transferError(t, code), "error");
    } finally {
      setBusy(false);
    }
  };

  const renew = async (sendEmail: boolean) => {
    if (!pending) return;
    setBusy(true);
    try {
      sent(await trackingService.renewTransfer(pending.id, sendEmail), sendEmail);
    } catch (code) {
      showNotification(transferError(t, code), "error");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await trackingService.cancelTransfer(pending.id);
      onChange(null);
      showNotification(t("tracking.transfer.cancelled"), "success");
    } catch (code) {
      showNotification(transferError(t, code), "error");
    } finally {
      setBusy(false);
    }
  };

  const date = pending ? formatDay(pending.expiresAt, i18n.language) : "";

  return (
    <>
      {pending && (
        <div
          className={`mt-4 rounded-xl border px-4 py-3 flex flex-col lg:flex-row lg:items-center gap-3 ${
            pending.expired
              ? "border-orange-200 bg-orange-50 dark:border-orange-700 dark:bg-gray-700"
              : "border-blue-200 bg-blue-50 dark:border-blue-700 dark:bg-gray-700"
          }`}
          role="status"
        >
          <div className="min-w-0 flex-1 flex gap-3">
            <span
              className={`material-symbols-outlined text-2xl ${
                pending.expired ? "text-orange-600 dark:text-orange-300" : "text-blue-600 dark:text-blue-300"
              }`}
              aria-hidden="true"
            >
              {pending.expired ? "schedule" : "move_up"}
            </span>
            <div className="min-w-0">
              <p className="font-semibold text-gray-900 dark:text-white">
                {t(pending.expired ? "tracking.transfer.expired.title" : "tracking.transfer.pending.title")}
              </p>
              <p className="text-sm text-gray-700 dark:text-gray-300 break-words">
                {t(pending.expired ? "tracking.transfer.expired.text" : "tracking.transfer.pending.text", {
                  email: pending.toEmail,
                  date,
                })}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="xs" variant="default" disabled={busy} onClick={() => renew(true)}>
              {t("tracking.transfer.resend")}
            </Button>
            <Button size="xs" variant="default" disabled={busy} onClick={() => renew(false)}>
              {t("tracking.transfer.newLink")}
            </Button>
            <Button size="xs" variant="subtle" color="red" disabled={busy} onClick={cancel}>
              {t("tracking.transfer.cancel")}
            </Button>
          </div>
        </div>
      )}

      <Modal opened={offering} onClose={onClose} title={t("tracking.transfer.title")} centered>
        <form onSubmit={offer} className="space-y-4" noValidate>
          <ul className="space-y-2 text-sm text-gray-700 dark:text-gray-300">
            {["link", "stays", "leaves", "passport"].map((key) => (
              <li key={key} className="flex gap-2">
                <span className="material-symbols-outlined text-base text-gray-400" aria-hidden="true">
                  {key === "link" ? "mail" : key === "stays" ? "hourglass_empty" : key === "leaves" ? "move_up" : "public_off"}
                </span>
                <span>{t(`tracking.transfer.points.${key}`)}</span>
              </li>
            ))}
          </ul>
          <TextInput
            type="email"
            label={t("tracking.transfer.email")}
            placeholder={t("tracking.transfer.emailPlaceholder")}
            value={email}
            onChange={(e) => {
              setEmail(e.currentTarget.value);
              setInvalid(false);
            }}
            error={invalid ? t("tracking.transfer.invalidEmail") : undefined}
            autoComplete="email"
            data-autofocus
            required
          />
          <DataNotice text={t("legal.notices.transfer")} />
          <div className="flex justify-end gap-2">
            <Button variant="default" onClick={onClose} disabled={busy}>
              {t("tracking.transfer.back")}
            </Button>
            <Button type="submit" loading={busy}>
              {t("tracking.transfer.send")}
            </Button>
          </div>
        </form>
      </Modal>

      <InvitationLinkModal
        kind="transfer"
        link={link && { email: link.email, url: link.url }}
        emailSent={link?.emailSent ?? true}
        onClose={() => setLink(null)}
      />
    </>
  );
};

export default DeviceTransfer;
