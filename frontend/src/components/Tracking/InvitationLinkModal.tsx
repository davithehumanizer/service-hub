import { useTranslation } from "react-i18next";
import { Alert, Button, CopyButton, Modal, TextInput } from "@mantine/core";

/**
 * An invitation's link, to pass on by hand: when its e-mail did not leave,
 * or when asked for. Only the invited address can accept it (§6.8).
 */
const InvitationLinkModal = ({
  link,
  emailSent,
  onClose,
}: {
  link: { email: string; url: string } | null;
  emailSent: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <Modal opened={link !== null} onClose={onClose} title={t("tracking.organization.link.title")} centered>
      {link && (
        <div className="space-y-4">
          {!emailSent && (
            <Alert color="orange" variant="light">
              {t("tracking.organization.link.notSent", { email: link.email })}
            </Alert>
          )}
          <p className="text-sm text-gray-700 dark:text-gray-300">
            {t("tracking.organization.link.explain", { email: link.email })}
          </p>
          <TextInput
            readOnly
            value={link.url}
            aria-label={t("tracking.organization.link.title")}
            onFocus={(e) => e.currentTarget.select()}
          />
          <div className="flex justify-end gap-2">
            <Button variant="default" onClick={onClose}>
              {t("tracking.organization.close")}
            </Button>
            <CopyButton value={link.url}>
              {({ copied, copy }) => (
                <Button
                  onClick={copy}
                  leftSection={
                    <span className="material-symbols-outlined text-base" aria-hidden="true">
                      {copied ? "check" : "content_copy"}
                    </span>
                  }
                >
                  {copied ? t("tracking.copied") : t("tracking.organization.link.copy")}
                </Button>
              )}
            </CopyButton>
          </div>
        </div>
      )}
    </Modal>
  );
};

export default InvitationLinkModal;
