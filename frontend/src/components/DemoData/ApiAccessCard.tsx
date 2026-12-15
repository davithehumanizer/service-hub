import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, CopyButton, Popover, Text, TextInput } from "@mantine/core";
import { ApiAccess, demoDataService } from "../../services/demoDataService";

/** A read-only value with its copy button. */
const Copyable = ({ label, value }: { label: string; value: string }) => {
  const { t } = useTranslation();
  return (
    <div className="flex items-end gap-2">
      <TextInput
        readOnly
        label={label}
        value={value}
        className="flex-1 min-w-0"
        styles={{ input: { fontFamily: "monospace" } }}
        onFocus={(e) => e.currentTarget.select()}
      />
      <CopyButton value={value}>
        {({ copied, copy }) => (
          <Button
            variant="default"
            onClick={copy}
            leftSection={
              <span className="material-symbols-outlined text-base" aria-hidden="true">
                {copied ? "check" : "content_copy"}
              </span>
            }
          >
            {copied ? t("adminContributors.apiAccess.copied") : t("adminContributors.apiAccess.copy")}
          </Button>
        )}
      </CopyButton>
    </div>
  );
};

/**
 * A contributor's API access: an OAuth2 client acting for the account, so
 * that what the company enters through the API is marked and purged like
 * what it enters on the site. The secret is shown once, when created.
 */
const ApiAccessCard = ({ contributorId }: { contributorId: number }) => {
  const { t, i18n } = useTranslation();
  const [access, setAccess] = useState<ApiAccess | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let current = true;
    demoDataService
      .apiAccess(contributorId)
      .then((found) => current && setAccess(found))
      .catch(() => current && setError(t("adminContributors.apiAccess.loadError")));
    return () => {
      current = false;
    };
  }, [contributorId, t]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      setAccess(await demoDataService.createApiAccess(contributorId));
    } catch {
      setError(t("adminContributors.apiAccess.createError"));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    setBusy(true);
    setError(null);
    try {
      await demoDataService.revokeApiAccess(contributorId);
      setAccess(null);
      setConfirming(false);
    } catch {
      setError(t("adminContributors.apiAccess.revokeError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-5 space-y-4">
      <p className="text-sm text-gray-600 dark:text-gray-400">{t("adminContributors.apiAccess.explain")}</p>
      {error && <Text c="red" size="sm">{error}</Text>}
      {access === undefined && !error && <div className="text-sm">{t("common.loading")}</div>}

      {access === null && (
        <Button
          onClick={create}
          loading={busy}
          leftSection={<span className="material-symbols-outlined text-base" aria-hidden="true">key</span>}
        >
          {t("adminContributors.apiAccess.create")}
        </Button>
      )}

      {access && (
        <>
          {access.client_secret && (
            <Alert color="orange" variant="light">
              {t("adminContributors.apiAccess.secretOnce")}
            </Alert>
          )}
          <Copyable label={t("adminContributors.apiAccess.clientId")} value={access.client_id} />
          {access.client_secret && (
            <Copyable label={t("adminContributors.apiAccess.secret")} value={access.client_secret} />
          )}
          <p className="text-sm text-gray-600 dark:text-gray-400">{t("adminContributors.apiAccess.howTo")}</p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {t("adminContributors.createdOn")} {new Date(access.created_at).toLocaleDateString(i18n.language)}
              {" · "}
              {t("adminContributors.apiAccess.renew")}
            </p>
            <Popover
              opened={confirming}
              onChange={(open) => !open && setConfirming(false)}
              position="bottom-start"
              withArrow
              shadow="md"
            >
              <Popover.Target>
                <Button
                  color="red"
                  variant="light"
                  disabled={busy}
                  onClick={() => setConfirming((c) => !c)}
                  leftSection={<span className="material-symbols-outlined text-base" aria-hidden="true">key_off</span>}
                >
                  {t("adminContributors.apiAccess.revoke")}
                </Button>
              </Popover.Target>
              <Popover.Dropdown>
                <Text size="sm" mb="sm" maw={280}>
                  {t("adminContributors.apiAccess.revokeConfirm")}
                </Text>
                <div className="flex gap-2 justify-end">
                  <Button size="xs" variant="default" disabled={busy} onClick={() => setConfirming(false)}>
                    {t("common.cancel")}
                  </Button>
                  <Button size="xs" color="red" loading={busy} onClick={revoke}>
                    {t("adminContributors.apiAccess.revoke")}
                  </Button>
                </div>
              </Popover.Dropdown>
            </Popover>
          </div>
        </>
      )}
    </div>
  );
};

export default ApiAccessCard;
