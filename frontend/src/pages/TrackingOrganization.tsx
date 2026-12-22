import { FormEvent, useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Redirect } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Badge, Button, Loader, Menu, Modal, Select, Text, TextInput } from "@mantine/core";
import { RootState } from "../stores/globalStore";
import { selectUserType } from "../stores/authSlice";
import { useNotification } from "../context/NotificationContext";
import {
  Invitation,
  Member,
  ORGANIZATION_ROLES,
  OrganizationRole,
  SentInvitation,
  organizationService,
} from "../services/organizationService";
import { useMembership } from "../components/Tracking/SpaceSelector";
import InvitationLinkModal from "../components/Tracking/InvitationLinkModal";
import OrganizationRequestPanel from "../components/Tracking/OrganizationRequestPanel";
import { memberName, organizationError } from "../components/Tracking/organizationLabels";
import { CARD, formatDay } from "../components/Tracking/trackingLabels";
import { DataNotice } from "../components/LegalLinks";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * An organization's team (docs/device-tracking.md §6.8): any member sees
 * who is in it; a manager changes roles, removes members, and invites.
 * Someone in none asks for one here (§6.16).
 */
const TrackingOrganization = () => {
  const { t, i18n } = useTranslation();
  const { showNotification } = useNotification();
  const user = useSelector((state: RootState) => state.auth.user);
  const userType = useSelector(selectUserType);
  const membership = useMembership();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [failed, setFailed] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrganizationRole>("member");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [link, setLink] = useState<{ email: string; url: string; emailSent: boolean } | null>(null);

  const organizationId = membership?.organizationId;
  const manager = membership?.role === "manager";

  const load = useCallback(async () => {
    if (!organizationId) return;
    setFailed(false);
    try {
      const [team, pending] = await Promise.all([
        organizationService.members(organizationId),
        manager ? organizationService.invitations(organizationId) : Promise.resolve([]),
      ]);
      setMembers(team);
      setInvitations(pending);
    } catch {
      setFailed(true);
    }
  }, [organizationId, manager]);

  useEffect(() => {
    load();
  }, [load]);

  if (!user) return <Redirect to="/login" />;
  if (userType === "contributor") return <Redirect to="/app/home" />;

  const refused = (code: unknown) => showNotification(organizationError(t, code), "error");

  // Each change is the server's to check: the page then reads the team again.
  const act = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await work();
      if (done) showNotification(done, "success");
      await load();
    } catch (code) {
      refused(code);
    } finally {
      setBusy(false);
    }
  };

  const sent = ({ invitation, emailSent, link: url }: SentInvitation, copy = false) => {
    if (emailSent && !copy) {
      showNotification(t("tracking.organization.invite.sent", { email: invitation.email }), "success");
    } else {
      setLink({ email: invitation.email, url, emailSent: emailSent || copy });
    }
  };

  const invite = (e: FormEvent) => {
    e.preventDefault();
    if (!organizationId || busy) return;
    const address = email.trim();
    if (!EMAIL.test(address)) {
      setEmailError(t("tracking.organization.invite.invalidEmail"));
      return;
    }
    setEmailError(null);
    act(async () => {
      sent(await organizationService.invite(organizationId, address, role));
      setEmail("");
    });
  };

  // Someone in none may ask for one, or join one by its invitation (§6.16).
  if (!membership) {
    return (
      <div className="w-full max-w-3xl mx-auto py-8 space-y-6">
        <header className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">
            {t("tracking.organization.none.title")}
          </h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">{t("tracking.organization.none.text")}</p>
        </header>
        <OrganizationRequestPanel />
      </div>
    );
  }

  const roleLabel = (value: OrganizationRole) => t(`tracking.organization.roles.${value}`);
  const day = (date: string) => formatDay(date, i18n.language);

  return (
    <div className="w-full max-w-3xl mx-auto py-8 space-y-6">
      <header className={`${CARD} p-4 sm:p-6 flex items-center gap-4`}>
        <span className="flex flex-shrink-0 items-center justify-center w-11 h-11 rounded-lg bg-gradient-to-br from-blue-50 to-blue-100 text-blue-600 dark:from-blue-900 dark:to-blue-800 dark:text-blue-300">
          <span className="material-symbols-outlined text-2xl" aria-hidden="true">
            apartment
          </span>
        </span>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white break-words">{membership.name}</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            {t("tracking.organization.youAre", { role: roleLabel(membership.role) })}
            {" · "}
            {t("tracking.organization.codePrefix", { code: membership.code })}
          </p>
        </div>
      </header>

      <section className={`${CARD} p-4 sm:p-6 space-y-4`} aria-labelledby="members-title">
        <h2 id="members-title" className="text-lg font-semibold text-gray-900 dark:text-white">
          {t("tracking.organization.members")}
          {members && <span className="ml-2 text-sm font-normal text-gray-500 dark:text-gray-400">{members.length}</span>}
        </h2>
        {failed && (
          <Text c="red" ta="center" py="md">
            {t("tracking.organization.loadFailed")}
          </Text>
        )}
        {!failed && members === null && (
          <div className="flex justify-center py-6">
            <Loader size="sm" />
          </div>
        )}
        {members && (
          <ul className="divide-y divide-gray-200 dark:divide-gray-700">
            {members.map((member) => {
              const self = member.userId === user.id;
              const other: OrganizationRole = member.role === "manager" ? "member" : "manager";
              return (
                <li key={member.userId} className="py-3 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-gray-900 dark:text-gray-100 truncate">
                      {memberName(member)}
                      {self && (
                        <span className="ml-2 text-xs font-normal text-gray-500 dark:text-gray-400">
                          {t("tracking.organization.you")}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                      {member.email && member.email !== memberName(member) ? `${member.email} · ` : ""}
                      {t("tracking.organization.since", { date: day(member.since) })}
                    </p>
                  </div>
                  <Badge
                    variant="light"
                    color={member.role === "manager" ? "blue" : "gray"}
                    style={{ textTransform: "none" }}
                  >
                    {roleLabel(member.role)}
                  </Badge>
                  {manager && !self && (
                    <Menu position="bottom-end" withinPortal>
                      <Menu.Target>
                        <Button
                          variant="subtle"
                          color="gray"
                          size="compact-sm"
                          aria-label={t("tracking.organization.memberActions", { name: memberName(member) })}
                          disabled={busy}
                        >
                          <span className="material-symbols-outlined text-lg" aria-hidden="true">
                            more_vert
                          </span>
                        </Button>
                      </Menu.Target>
                      <Menu.Dropdown>
                        <Menu.Item
                          onClick={() =>
                            act(
                              () => organizationService.changeRole(membership.organizationId, member.userId, other),
                              t("tracking.organization.roleChanged"),
                            )
                          }
                        >
                          {t(`tracking.organization.makeRole.${other}`)}
                        </Menu.Item>
                        <Menu.Item color="red" onClick={() => setRemoving(member)}>
                          {t("tracking.organization.remove")}
                        </Menu.Item>
                      </Menu.Dropdown>
                    </Menu>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {manager && (
        <section className={`${CARD} p-4 sm:p-6 space-y-4`} aria-labelledby="invitations-title">
          <h2 id="invitations-title" className="text-lg font-semibold text-gray-900 dark:text-white">
            {t("tracking.organization.invite.title")}
          </h2>
          <form onSubmit={invite} className="flex flex-col sm:flex-row sm:items-start gap-3" noValidate>
            <TextInput
              className="flex-1 min-w-0"
              type="email"
              label={t("tracking.organization.invite.email")}
              placeholder="name@example.org"
              value={email}
              onChange={(e) => setEmail(e.currentTarget.value)}
              error={emailError}
              autoComplete="off"
            />
            <Select
              label={t("tracking.organization.invite.role")}
              data={ORGANIZATION_ROLES.map((value) => ({ value, label: roleLabel(value) }))}
              value={role}
              onChange={(value) => value && setRole(value as OrganizationRole)}
              allowDeselect={false}
              className="sm:w-40"
            />
            <Button type="submit" className="sm:mt-6 flex-shrink-0" loading={busy}>
              {t("tracking.organization.invite.send")}
            </Button>
          </form>
          <p className="text-xs text-gray-500 dark:text-gray-400">{t("tracking.organization.invite.terms")}</p>
          <DataNotice text={t("legal.notices.invite")} />

          {invitations.length > 0 && (
            <div className="pt-2">
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                {t("tracking.organization.pending")}
              </h3>
              <ul className="mt-2 divide-y divide-gray-200 dark:divide-gray-700">
                {invitations.map((invitation) => (
                  <li key={invitation.id} className="py-3 flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-gray-900 dark:text-gray-100 truncate">{invitation.email}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {roleLabel(invitation.role)}
                        {" · "}
                        {invitation.status === "expired" ? (
                          <span className="text-red-600 dark:text-red-400">{t("tracking.organization.expired")}</span>
                        ) : (
                          t("tracking.organization.expires", { date: day(invitation.expiresAt) })
                        )}
                      </p>
                    </div>
                    <Menu position="bottom-end" withinPortal>
                      <Menu.Target>
                        <Button
                          variant="subtle"
                          color="gray"
                          size="compact-sm"
                          aria-label={t("tracking.organization.invitationActions", { email: invitation.email })}
                          disabled={busy}
                        >
                          <span className="material-symbols-outlined text-lg" aria-hidden="true">
                            more_vert
                          </span>
                        </Button>
                      </Menu.Target>
                      <Menu.Dropdown>
                        <Menu.Item
                          onClick={() =>
                            act(async () =>
                              sent(await organizationService.resend(membership.organizationId, invitation.id, true)),
                            )
                          }
                        >
                          {t("tracking.organization.resend")}
                        </Menu.Item>
                        <Menu.Item
                          onClick={() =>
                            act(async () =>
                              sent(await organizationService.resend(membership.organizationId, invitation.id, false), true),
                            )
                          }
                        >
                          {t("tracking.organization.copyLink")}
                        </Menu.Item>
                        <Menu.Item
                          color="red"
                          onClick={() =>
                            act(
                              () => organizationService.cancel(membership.organizationId, invitation.id),
                              t("tracking.organization.cancelled"),
                            )
                          }
                        >
                          {t("tracking.organization.cancel")}
                        </Menu.Item>
                      </Menu.Dropdown>
                    </Menu>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <Modal
        opened={removing !== null}
        onClose={() => setRemoving(null)}
        title={t("tracking.organization.removeTitle")}
        centered
      >
        {removing && (
          <div className="space-y-4">
            <p className="text-sm text-gray-700 dark:text-gray-300">
              {t("tracking.organization.removeText", { name: memberName(removing), organization: membership.name })}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="default" onClick={() => setRemoving(null)}>
                {t("tracking.organization.dismiss")}
              </Button>
              <Button
                color="red"
                loading={busy}
                onClick={async () => {
                  const member = removing;
                  await act(
                    () => organizationService.removeMember(membership.organizationId, member.userId),
                    t("tracking.organization.removed", { name: memberName(member) }),
                  );
                  setRemoving(null);
                }}
              >
                {t("tracking.organization.remove")}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <InvitationLinkModal
        link={link}
        emailSent={link?.emailSent ?? true}
        onClose={() => setLink(null)}
      />
    </div>
  );
};

export default TrackingOrganization;
