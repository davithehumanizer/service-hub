import { FormEvent, ReactNode, useCallback, useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, useHistory } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import { Button, Modal, PasswordInput, Select, Text, TextInput } from "@mantine/core";
import { AppDispatch, RootState } from "../stores/globalStore";
import { logoutUser, updateProfile } from "../stores/authSlice";
import { setMembership } from "../stores/trackingSlice";
import { useNotification } from "../context/NotificationContext";
import { accountService, ConnectedApp } from "../services/accountService";
import { useMembership } from "../components/Tracking/SpaceSelector";
import { organizationError } from "../components/Tracking/organizationLabels";
import { CARD, formatDay } from "../components/Tracking/trackingLabels";
import { translateError } from "../utils/errorTranslation";
import { LEGAL } from "../legal";

const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "fr", label: "Français" },
  { value: "nl", label: "Nederlands" },
  { value: "de", label: "Deutsch" },
];

// The server took the request, but its e-mail did not leave.
const MAIL_FAILED = new Error("mailFailed");

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className={`${CARD} p-5 space-y-3`}>
    <h2 className="text-base font-semibold text-gray-900 dark:text-white">{title}</h2>
    {children}
  </section>
);

const Hint = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-gray-600 dark:text-gray-300">{children}</p>
);

/** What the site holds about the signed-in account, and what its owner can do with it. */
const MyData = () => {
  const { t, i18n } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const history = useHistory();
  const { showNotification } = useNotification();
  const user = useSelector((state: RootState) => state.auth.user);
  const membership = useMembership();

  const [language, setLanguage] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailSentTo, setEmailSentTo] = useState<string | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [apps, setApps] = useState<ConnectedApp[] | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [deletionSent, setDeletionSent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const loadApps = useCallback(() => {
    accountService.apps().then(setApps, () => setApps([]));
  }, []);
  useEffect(loadApps, [loadApps]);

  useEffect(() => {
    document.title = `${t("myData.title")} | Service Hub`;
  }, [t]);

  if (!user) return null;

  const run = async (name: string, action: () => Promise<void>, failure = translateError) => {
    setBusy(name);
    try {
      await action();
    } catch (code) {
      showNotification(code === MAIL_FAILED ? t("myData.mailFailed") : failure(String(code)), "error");
    } finally {
      setBusy(null);
    }
  };

  const download = () => run("export", () => accountService.download());

  const saveLanguage = (value: string | null) =>
    value &&
    run("language", async () => {
      await accountService.setLanguage(value);
      setLanguage(value);
      dispatch(updateProfile({ ...user.profile, language: value }));
      showNotification(t("myData.language.saved"), "success");
    });

  const changeEmail = (event: FormEvent) => {
    event.preventDefault();
    run("email", async () => {
      const { sent } = await accountService.requestEmailChange(newEmail.trim(), emailPassword);
      if (!sent) throw MAIL_FAILED;
      setEmailSentTo(newEmail.trim());
      setEmailPassword("");
    });
  };

  const changePassword = (event: FormEvent) => {
    event.preventDefault();
    if (next !== again) {
      showNotification(t("myData.password.mismatch"), "error");
      return;
    }
    run("password", async () => {
      await accountService.changePassword(current, next);
      showNotification(t("myData.password.done"), "success");
      // Every session ended on the server, this one with them.
      await dispatch(logoutUser());
      history.push("/login");
    });
  };

  const revoke = (app: ConnectedApp) =>
    run(`app:${app.clientId}`, async () => {
      await accountService.revokeApp(app.clientId);
      showNotification(t("myData.apps.revoked", { name: app.clientId }), "success");
      loadApps();
    });

  const leave = () =>
    run(
      "leave",
      async () => {
        await accountService.leaveOrganization();
        showNotification(t("myData.organization.left", { name: membership?.name }), "success");
        dispatch(setMembership(null));
        setLeaving(false);
      },
      (code) => organizationError(t, code),
    );

  const askDeletion = () =>
    run("deletion", async () => {
      const { sent } = await accountService.requestDeletion();
      if (!sent) throw MAIL_FAILED;
      setDeletionSent(true);
    });

  const day = (date: string) => formatDay(date, i18n.language);
  const social = (
    <Hint>
      <Trans
        i18nKey="myData.password.social"
        components={{ forgot: <Link to="/forgot-password" className="underline" /> }}
      />
    </Hint>
  );

  return (
    <div className="w-full max-w-3xl mx-auto py-8 space-y-6">
      <div className="space-y-2">
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">{t("myData.title")}</h1>
        <Hint>
          <Trans
            i18nKey="myData.intro"
            values={{ email: LEGAL.privacyEmail }}
            components={{
              email: <a href={`mailto:${LEGAL.privacyEmail}`} className="underline" />,
              privacy: <Link to="/privacy" className="underline" />,
            }}
          />
        </Hint>
      </div>

      <Section title={t("myData.export.title")}>
        <Hint>{t("myData.export.text")}</Hint>
        <Button
          onClick={download}
          loading={busy === "export"}
          leftSection={<span className="material-symbols-outlined text-base">download</span>}
        >
          {t("myData.export.button")}
        </Button>
      </Section>

      <Section title={t("myData.email.title")}>
        <Hint>{t("myData.email.current", { email: user.email })}</Hint>
        {emailSentTo ? (
          <p className="text-sm font-medium text-customgreen-700 dark:text-customgreen-300">
            {t("myData.email.sent", { email: emailSentTo })}
          </p>
        ) : (
          <form onSubmit={changeEmail} className="space-y-3">
            <TextInput
              type="email"
              required
              label={t("myData.email.new")}
              value={newEmail}
              onChange={(event) => setNewEmail(event.currentTarget.value)}
            />
            <PasswordInput
              required
              label={t("myData.password.current")}
              value={emailPassword}
              onChange={(event) => setEmailPassword(event.currentTarget.value)}
            />
            <Button type="submit" loading={busy === "email"}>
              {t("myData.email.submit")}
            </Button>
          </form>
        )}
      </Section>

      <Section title={t("myData.password.title")}>
        <Hint>{t("myData.password.text")}</Hint>
        <form onSubmit={changePassword} className="space-y-3">
          <PasswordInput
            required
            label={t("myData.password.current")}
            value={current}
            onChange={(event) => setCurrent(event.currentTarget.value)}
          />
          <PasswordInput
            required
            label={t("myData.password.next")}
            description={t("errors.PASSWORD_TOO_WEAK")}
            value={next}
            onChange={(event) => setNext(event.currentTarget.value)}
          />
          <PasswordInput
            required
            label={t("myData.password.again")}
            value={again}
            onChange={(event) => setAgain(event.currentTarget.value)}
          />
          <Button type="submit" loading={busy === "password"}>
            {t("myData.password.submit")}
          </Button>
        </form>
        {social}
      </Section>

      <Section title={t("myData.language.title")}>
        <Hint>{t("myData.language.text")}</Hint>
        <Select
          data={LANGUAGES}
          value={language ?? user.profile?.language ?? null}
          placeholder={t("myData.language.unset")}
          onChange={saveLanguage}
          disabled={busy === "language"}
          allowDeselect={false}
          className="max-w-xs"
          aria-label={t("myData.language.title")}
        />
      </Section>

      {membership && (
        <Section title={t("myData.organization.title")}>
          <Hint>
            {t("myData.organization.text", {
              name: membership.name,
              role: t(`tracking.organization.roles.${membership.role}`),
            })}
          </Hint>
          <Button variant="default" onClick={() => setLeaving(true)}>
            {t("myData.organization.leave")}
          </Button>
        </Section>
      )}

      <Section title={t("myData.apps.title")}>
        <Hint>{t("myData.apps.text")}</Hint>
        {apps !== null && apps.length === 0 && (
          <p className="text-sm text-gray-500 dark:text-gray-400">{t("myData.apps.none")}</p>
        )}
        {apps?.map((app) => (
          <div
            key={app.clientId}
            className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 dark:border-gray-700 pt-3"
          >
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-white">{app.clientId}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t("myData.apps.since", { since: day(app.since), lastUsed: day(app.lastUsed) })}
              </p>
            </div>
            <Button
              variant="default"
              size="xs"
              loading={busy === `app:${app.clientId}`}
              onClick={() => revoke(app)}
            >
              {t("myData.apps.revoke")}
            </Button>
          </div>
        ))}
      </Section>

      <Section title={t("myData.deletion.title")}>
        <Hint>{t("myData.deletion.goes")}</Hint>
        <Hint>{t("myData.deletion.stays")}</Hint>
        {deletionSent ? (
          <p className="text-sm font-medium text-customgreen-700 dark:text-customgreen-300">
            {t("myData.deletion.sent", { email: user.email })}
          </p>
        ) : (
          <Button color="red" variant="outline" loading={busy === "deletion"} onClick={askDeletion}>
            {t("myData.deletion.button")}
          </Button>
        )}
      </Section>

      <Modal opened={leaving} onClose={() => setLeaving(false)} title={t("myData.organization.leave")} centered>
        <Text size="sm" mb="md">
          {t("myData.organization.confirm", { name: membership?.name })}
        </Text>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="default" onClick={() => setLeaving(false)}>
            {t("personalDevices.cancel")}
          </Button>
          <Button color="red" loading={busy === "leave"} onClick={leave}>
            {t("myData.organization.leave")}
          </Button>
        </div>
      </Modal>
    </div>
  );
};

export default MyData;
