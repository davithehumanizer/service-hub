import { useState } from "react";
import { useSelector } from "react-redux";
import { useHistory } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import { Button, Modal, Text } from "@mantine/core";
import { Repairer } from "../../models/repairer";
import { repairerService, RepairerRefusal } from "../../services/repairerService";
import { useNotification } from "../../context/NotificationContext";
import { RootState } from "../../stores/globalStore";
import { DataNotice } from "../LegalLinks";
import { LEGAL } from "../../legal";

/**
 * Below a repairer's page: where it comes from, and how whoever runs the
 * business corrects or removes it. An administrator removes it on request.
 */
const RepairerClaim = ({ repairer }: { repairer: Repairer }) => {
  const { t, i18n } = useTranslation();
  const history = useHistory();
  const { showNotification } = useNotification();
  const admin = useSelector((state: RootState) => state.auth.user?.role?.name === "admin");
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await repairerService.startClaim(repairer.repairer_id, i18n.language.slice(0, 2));
      setSent(true);
    } catch (refusal) {
      const { statusCode } = refusal as RepairerRefusal;
      setError(t(statusCode === 429 ? "repairerClaim.tooSoon" : "errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await repairerService.removeOnRequest(repairer.repairer_id);
      showNotification(t("repairerClaim.admin.removed"), "success");
      history.push("/app/repair-map");
    } catch {
      showNotification(t("errors.generic"), "error");
      setBusy(false);
    }
  };

  return (
    <div className="mt-6 space-y-2">
      <DataNotice text={t("repairerClaim.notice")} section="directory" />
      <div className="flex flex-wrap gap-2">
        <Button variant="subtle" size="xs" onClick={() => setOpen(true)}>
          {t("repairerClaim.ask")}
        </Button>
        {admin && (
          <Button variant="subtle" color="red" size="xs" onClick={() => setRemoving(true)}>
            {t("repairerClaim.admin.remove")}
          </Button>
        )}
      </div>

      <Modal opened={open} onClose={() => setOpen(false)} title={t("repairerClaim.title")} centered>
        {!repairer.email ? (
          <Text size="sm">
            <Trans
              i18nKey="repairerClaim.withoutEmail"
              values={{ email: LEGAL.privacyEmail }}
              components={{ email: <a href={`mailto:${LEGAL.privacyEmail}`} className="underline" /> }}
            />
          </Text>
        ) : sent ? (
          <Text size="sm">{t("repairerClaim.sent")}</Text>
        ) : (
          <>
            <Text size="sm" mb="md">
              {t("repairerClaim.withEmail")}
            </Text>
            {error && (
              <Text size="sm" c="red" mb="md">
                {error}
              </Text>
            )}
            <div className="flex justify-end">
              <Button onClick={send} loading={busy}>
                {t("repairerClaim.send")}
              </Button>
            </div>
          </>
        )}
      </Modal>

      <Modal opened={removing} onClose={() => setRemoving(false)} title={t("repairerClaim.admin.remove")} centered>
        <Text size="sm" mb="md">
          {t("repairerClaim.admin.confirm", { name: repairer.name })}
        </Text>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="default" onClick={() => setRemoving(false)}>
            {t("common.cancel")}
          </Button>
          <Button color="red" onClick={remove} loading={busy}>
            {t("repairerClaim.admin.remove")}
          </Button>
        </div>
      </Modal>
    </div>
  );
};

export default RepairerClaim;
