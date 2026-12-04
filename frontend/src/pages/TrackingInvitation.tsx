import { ReactNode, useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, useHistory } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Loader } from "@mantine/core";
import { AppDispatch, RootState } from "../stores/globalStore";
import { selectUserType } from "../stores/authSlice";
import { setMembership, setSpace } from "../stores/trackingSlice";
import { useNotification } from "../context/NotificationContext";
import { InvitationLookup, organizationService } from "../services/organizationService";
import { organizationError } from "../components/Tracking/organizationLabels";
import { CARD } from "../components/Tracking/trackingLabels";
import { returnToSearch } from "../utils/returnTo";

const PATH = "/app/tracking/invitation";
// Kept across signing in or creating the account, which leave this page.
const STORAGE_KEY = "serviceHub.invitationToken";

/** The token after `#`, which the browser never sends to a server; or the one kept. */
const readToken = (): string | null => {
  const fromLink = window.location.hash.slice(1);
  if (fromLink) {
    localStorage.setItem(STORAGE_KEY, fromLink);
    return fromLink;
  }
  return localStorage.getItem(STORAGE_KEY);
};

const forget = () => localStorage.removeItem(STORAGE_KEY);

/**
 * Answering an invitation to an organization (docs/device-tracking.md §6.8):
 * only from the account whose address was invited, and in no organization
 * yet.
 */
const TrackingInvitation = () => {
  const { t } = useTranslation();
  const history = useHistory();
  const dispatch = useDispatch<AppDispatch>();
  const { showNotification } = useNotification();
  const user = useSelector((state: RootState) => state.auth.user);
  const userType = useSelector(selectUserType);
  const [token] = useState(readToken);
  const [lookup, setLookup] = useState<InvitationLookup | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [declined, setDeclined] = useState(false);
  const signedIn = Boolean(user) && userType !== "contributor";

  // Out of the address bar and the history once read.
  useEffect(() => {
    if (window.location.hash) history.replace(PATH);
  }, [history]);

  useEffect(() => {
    if (!token || !signedIn) return;
    let current = true;
    organizationService
      .lookup(token)
      .then((found) => {
        if (!current) return;
        setLookup(found);
        if (found.status !== "pending") forget();
      })
      .catch((code) => {
        if (!current) return;
        setFailure(String(code));
        forget();
      });
    return () => {
      current = false;
    };
  }, [token, signedIn]);

  const accept = async () => {
    if (!token) return;
    setBusy(true);
    try {
      const membership = await organizationService.accept(token);
      forget();
      dispatch(setMembership(membership));
      dispatch(setSpace("organization"));
      showNotification(t("tracking.invitation.welcome", { name: membership.name }), "success");
      history.push("/app/tracking/devices");
    } catch (code) {
      showNotification(organizationError(t, code), "error");
      setBusy(false);
    }
  };

  const decline = async () => {
    if (!token) return;
    setBusy(true);
    try {
      await organizationService.decline(token);
      forget();
      setDeclined(true);
    } catch (code) {
      showNotification(organizationError(t, code), "error");
    } finally {
      setBusy(false);
    }
  };

  const frame = (icon: string, title: string, body: ReactNode) => (
    <div className="w-full max-w-xl mx-auto py-8">
      <section className={`${CARD} px-4 py-8 sm:p-10 text-center space-y-4`}>
        <span className="material-symbols-outlined text-4xl text-blue-600 dark:text-blue-300" aria-hidden="true">
          {icon}
        </span>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white break-words">{title}</h1>
        {body}
      </section>
    </div>
  );
  const text = (content: ReactNode) => <p className="text-gray-700 dark:text-gray-300">{content}</p>;
  const toDevices = (
    <Button component={Link} to="/app/tracking/devices" variant="light">
      {t("tracking.invitation.toDevices")}
    </Button>
  );

  if (!token) {
    return frame("link_off", t("tracking.invitation.noLink.title"), text(t("tracking.invitation.noLink.text")));
  }

  // A full page load, as the header's: the sign-in page loads reCAPTCHA afresh.
  if (!signedIn) {
    const back = returnToSearch(PATH);
    return frame(
      "mail",
      t("tracking.invitation.signIn.title"),
      <>
        {text(t("tracking.invitation.signIn.text"))}
        <div className="flex flex-col sm:flex-row justify-center gap-3">
          <Button onClick={() => (window.location.href = `/login${back}`)}>{t("tracking.invitation.signIn.login")}</Button>
          <Button variant="default" onClick={() => (window.location.href = `/create-account${back}`)}>
            {t("tracking.invitation.signIn.create")}
          </Button>
        </div>
      </>,
    );
  }

  if (failure) {
    return frame("link_off", t("tracking.invitation.unusable"), text(organizationError(t, failure)));
  }

  if (!lookup) {
    return (
      <div className="flex justify-center py-16">
        <Loader size="sm" />
      </div>
    );
  }

  const name = lookup.organization.name;
  const role = t(`tracking.organization.roles.${lookup.role}`);

  if (declined) {
    return frame("do_not_disturb_on", t("tracking.invitation.declined.title"), text(t("tracking.invitation.declined.text", { name })));
  }
  if (lookup.status === "expired") {
    return frame("schedule", t("tracking.invitation.unusable"), text(t("tracking.invitation.expired", { name })));
  }
  if (lookup.status !== "pending") {
    return frame("link_off", t("tracking.invitation.unusable"), text(t("tracking.invitation.closed")));
  }
  if (lookup.membership?.organizationId === lookup.organization.id) {
    return frame("apartment", name, <>{text(t("tracking.invitation.alreadyHere", { name }))}{toDevices}</>);
  }
  if (lookup.membership) {
    return frame(
      "apartment",
      t("tracking.invitation.title", { name }),
      text(t("tracking.invitation.alreadyElsewhere", { name: lookup.membership.name })),
    );
  }
  if (!lookup.forThisAccount) {
    return frame(
      "alternate_email",
      t("tracking.invitation.title", { name }),
      text(t("tracking.invitation.otherAccount", { email: lookup.email })),
    );
  }

  return frame(
    "apartment",
    t("tracking.invitation.title", { name }),
    <>
      {text(t("tracking.invitation.text", { name, role }))}
      <p className="text-sm text-gray-500 dark:text-gray-400">{t("tracking.invitation.consequence", { name })}</p>
      <div className="flex flex-col sm:flex-row justify-center gap-3">
        <Button onClick={accept} loading={busy}>
          {t("tracking.invitation.accept")}
        </Button>
        <Button variant="default" onClick={decline} disabled={busy}>
          {t("tracking.invitation.decline")}
        </Button>
      </div>
    </>,
  );
};

export default TrackingInvitation;
