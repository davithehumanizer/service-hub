import { FormEvent, useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Redirect, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Badge, Button, Loader, Modal, Text, TextInput, Textarea } from "@mantine/core";
import { selectUserType } from "../stores/authSlice";
import { useNotification } from "../context/NotificationContext";
import {
  AdminOrganization,
  PendingRequest,
  SentInvitation,
  organizationService,
} from "../services/organizationService";
import InvitationLinkModal from "../components/Tracking/InvitationLinkModal";
import { organizationError } from "../components/Tracking/organizationLabels";
import { CARD, formatDay } from "../components/Tracking/trackingLabels";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE = /^[A-Z0-9]{2,6}$/;

type Editing = { kind: "rename" | "invite"; organization: AdminOrganization; value: string };
type Deciding =
  | { kind: "approve"; request: PendingRequest; name: string; code: string }
  | { kind: "reject"; request: PendingRequest; reason: string };

const requesterOf = (request: PendingRequest) =>
  request.requester.name || request.requester.email || `#${request.requester.userId}`;

/**
 * Organizations, for the Service Hub's administrator
 * (docs/device-tracking.md §6.8): created with their first manager's
 * invitation, renamed, and a manager invited again. No access to their
 * devices. Requests for one are approved or refused here first (§6.16).
 */
const AdminOrganizationsPage = () => {
  const { t, i18n } = useTranslation();
  const { showNotification } = useNotification();
  const userType = useSelector(selectUserType);
  const [organizations, setOrganizations] = useState<AdminOrganization[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [managerEmail, setManagerEmail] = useState("");
  const [errors, setErrors] = useState<{ name?: string; code?: string; managerEmail?: string }>({});
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [link, setLink] = useState<{ email: string; url: string; emailSent: boolean } | null>(null);
  const [requests, setRequests] = useState<PendingRequest[] | null>(null);
  const [deciding, setDeciding] = useState<Deciding | null>(null);
  const admin = userType === "admin";
  // The request an administrator's e-mail links to.
  const linked = new URLSearchParams(useLocation().search).get("request");

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [list, pending] = await Promise.all([organizationService.admin.list(), organizationService.admin.requests()]);
      setOrganizations(list);
      setRequests(pending);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (linked && requests?.some((r) => r.id === linked)) {
      document.getElementById(`request-${linked}`)?.scrollIntoView({ block: "center" });
    }
  }, [linked, requests]);

  useEffect(() => {
    if (admin) load();
  }, [admin, load]);

  if (!admin) return <Redirect to="/app/home" />;

  const sent = ({ invitation, emailSent, link: url }: SentInvitation) => {
    if (emailSent) {
      showNotification(t("tracking.organization.invite.sent", { email: invitation.email }), "success");
    } else {
      setLink({ email: invitation.email, url, emailSent });
    }
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      await load();
    } catch (failure) {
      showNotification(organizationError(t, failure), "error");
    } finally {
      setBusy(false);
    }
  };

  const create = (e: FormEvent) => {
    e.preventDefault();
    const found: typeof errors = {};
    if (!name.trim()) found.name = t("tracking.adminOrganizations.nameRequired");
    if (!CODE.test(code) || code === "SH") found.code = t("tracking.organization.errors.ORGANIZATION_CODE_INVALID");
    if (!EMAIL.test(managerEmail.trim())) found.managerEmail = t("tracking.organization.invite.invalidEmail");
    setErrors(found);
    if (Object.keys(found).length || busy) return;
    run(async () => {
      const created = await organizationService.admin.create({
        name: name.trim(),
        code,
        managerEmail: managerEmail.trim(),
      });
      showNotification(t("tracking.adminOrganizations.created", { name: created.organization.name }), "success");
      sent(created);
      setName("");
      setCode("");
      setManagerEmail("");
    });
  };

  const decide = () => {
    if (!deciding || busy) return;
    if (deciding.kind === "approve" && (!deciding.name.trim() || !CODE.test(deciding.code) || deciding.code === "SH")) {
      return;
    }
    const current = deciding;
    run(async () => {
      if (current.kind === "approve") {
        const done = await organizationService.admin.approve(current.request.id, {
          name: current.name.trim(),
          code: current.code,
        });
        showNotification(
          t("tracking.adminOrganizations.requests.approved", {
            name: done.organization.name,
            who: requesterOf(current.request),
          }),
          "success",
        );
        if (!done.emailSent) showNotification(t("tracking.adminOrganizations.requests.emailLost"), "warning");
      } else {
        const done = await organizationService.admin.reject(current.request.id, current.reason.trim() || undefined);
        showNotification(t("tracking.adminOrganizations.requests.rejected"), "success");
        if (!done.emailSent) showNotification(t("tracking.adminOrganizations.requests.emailLost"), "warning");
      }
      setDeciding(null);
    });
  };

  const save = () => {
    if (!editing || busy) return;
    const value = editing.value.trim();
    if (editing.kind === "invite" && !EMAIL.test(value)) return;
    if (!value) return;
    const { organization, kind } = editing;
    run(async () => {
      if (kind === "rename") {
        await organizationService.admin.rename(organization.id, value);
      } else {
        sent(await organizationService.admin.inviteManager(organization.id, value));
      }
      setEditing(null);
    });
  };

  return (
    <div className="w-full max-w-4xl mx-auto py-8 space-y-6">
      <header className={`${CARD} p-4 sm:p-6 flex items-center gap-4`}>
        <span className="flex flex-shrink-0 items-center justify-center w-11 h-11 rounded-lg bg-gradient-to-br from-red-50 to-red-100 text-red-600 dark:from-red-900 dark:to-red-800 dark:text-red-300">
          <span className="material-symbols-outlined text-2xl" aria-hidden="true">
            apartment
          </span>
        </span>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">
            {t("tracking.adminOrganizations.title")}
          </h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">{t("tracking.adminOrganizations.subtitle")}</p>
        </div>
      </header>

      <section className={`${CARD} p-4 sm:p-6 space-y-4`} aria-labelledby="requests-title">
        <h2 id="requests-title" className="text-lg font-semibold text-gray-900 dark:text-white">
          {t("tracking.adminOrganizations.requests.title")}
          {requests && <span className="ml-2 text-sm font-normal text-gray-500 dark:text-gray-400">{requests.length}</span>}
        </h2>
        {requests?.length === 0 && (
          <p className="text-sm text-gray-600 dark:text-gray-400">{t("tracking.adminOrganizations.requests.none")}</p>
        )}
        {requests && requests.length > 0 && (
          <ul className="space-y-3">
            {requests.map((request) => (
              <li
                key={request.id}
                id={`request-${request.id}`}
                className={`rounded-lg border p-3 sm:p-4 space-y-2 ${
                  request.id === linked
                    ? "border-blue-400 ring-2 ring-blue-200 dark:border-blue-500 dark:ring-blue-800"
                    : "border-gray-200 dark:border-gray-700"
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-gray-900 dark:text-gray-100 break-words">{request.name}</span>
                  <Badge variant="light" color="gray" style={{ textTransform: "none", fontFamily: "monospace" }}>
                    {request.code}
                  </Badge>
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {t(`tracking.organization.request.types.${request.type}`)} · {request.city}
                  </span>
                  <div className="ml-auto flex gap-1">
                    <Button
                      size="compact-sm"
                      onClick={() => setDeciding({ kind: "approve", request, name: request.name, code: request.code })}
                    >
                      {t("tracking.adminOrganizations.requests.approve")}
                    </Button>
                    <Button
                      size="compact-sm"
                      variant="subtle"
                      color="red"
                      onClick={() => setDeciding({ kind: "reject", request, reason: "" })}
                    >
                      {t("tracking.adminOrganizations.requests.reject")}
                    </Button>
                  </div>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {t("tracking.adminOrganizations.requests.by", {
                    who:
                      request.requester.name && request.requester.email
                        ? `${request.requester.name} (${request.requester.email})`
                        : requesterOf(request),
                    date: formatDay(request.createdAt, i18n.language),
                  })}
                </p>
                {(request.website || request.vatNumber) && (
                  <p className="text-sm text-gray-700 dark:text-gray-300 break-words">
                    {[
                      request.website && `${t("tracking.organization.request.fields.website")}: ${request.website}`,
                      request.vatNumber && `${t("tracking.organization.request.fields.vatNumber")}: ${request.vatNumber}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
                {request.message && (
                  <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-line break-words border-l-2 border-gray-200 dark:border-gray-600 pl-3">
                    {request.message}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={`${CARD} p-4 sm:p-6 space-y-4`} aria-labelledby="create-title">
        <h2 id="create-title" className="text-lg font-semibold text-gray-900 dark:text-white">
          {t("tracking.adminOrganizations.create")}
        </h2>
        <form onSubmit={create} className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-start" noValidate>
          <TextInput
            className="sm:col-span-3"
            label={t("tracking.adminOrganizations.name")}
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            error={errors.name}
            maxLength={255}
          />
          <TextInput
            className="sm:col-span-1"
            label={t("tracking.adminOrganizations.code")}
            value={code}
            onChange={(e) => setCode(e.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
            error={errors.code}
            maxLength={6}
            styles={{ input: { fontFamily: "monospace", letterSpacing: "0.05em" } }}
          />
          <TextInput
            className="sm:col-span-2"
            type="email"
            label={t("tracking.adminOrganizations.managerEmail")}
            value={managerEmail}
            onChange={(e) => setManagerEmail(e.currentTarget.value)}
            error={errors.managerEmail}
            autoComplete="off"
          />
          <p className="sm:col-span-4 text-xs text-gray-500 dark:text-gray-400">
            {t("tracking.adminOrganizations.codeHelp")}
          </p>
          <Button type="submit" className="sm:col-span-2" loading={busy}>
            {t("tracking.adminOrganizations.createAndInvite")}
          </Button>
        </form>
      </section>

      <section className={`${CARD} p-4 sm:p-6 space-y-4`} aria-labelledby="list-title">
        <h2 id="list-title" className="text-lg font-semibold text-gray-900 dark:text-white">
          {t("tracking.adminOrganizations.list")}
        </h2>
        {failed && (
          <Text c="red" ta="center" py="md">
            {t("tracking.organization.loadFailed")}
          </Text>
        )}
        {!failed && organizations === null && (
          <div className="flex justify-center py-6">
            <Loader size="sm" />
          </div>
        )}
        {organizations?.length === 0 && (
          <p className="text-center py-6 text-gray-600 dark:text-gray-400">{t("tracking.adminOrganizations.empty")}</p>
        )}
        {organizations && organizations.length > 0 && (
          <ul className="divide-y divide-gray-200 dark:divide-gray-700">
            {organizations.map((organization) => (
              <li key={organization.id} className="py-4 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-gray-900 dark:text-gray-100 break-words">{organization.name}</span>
                  <Badge variant="light" color="gray" style={{ textTransform: "none", fontFamily: "monospace" }}>
                    {organization.code}
                  </Badge>
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {t("tracking.adminOrganizations.members", { count: organization.members })}
                  </span>
                  <div className="ml-auto flex gap-1">
                    <Button
                      size="compact-sm"
                      variant="subtle"
                      onClick={() => setEditing({ kind: "rename", organization, value: organization.name })}
                    >
                      {t("tracking.adminOrganizations.rename")}
                    </Button>
                    <Button
                      size="compact-sm"
                      variant="subtle"
                      onClick={() => setEditing({ kind: "invite", organization, value: "" })}
                    >
                      {t("tracking.adminOrganizations.inviteManager")}
                    </Button>
                  </div>
                </div>
                <p className="text-sm text-gray-700 dark:text-gray-300">
                  {organization.managers.length
                    ? t("tracking.adminOrganizations.managers", { emails: organization.managers.join(", ") })
                    : t("tracking.adminOrganizations.noManager")}
                </p>
                {organization.invitations.map((invitation) => (
                  <p key={invitation.id} className="text-xs text-gray-500 dark:text-gray-400">
                    {t("tracking.adminOrganizations.invited", {
                      email: invitation.email,
                      role: t(`tracking.organization.roles.${invitation.role}`),
                    })}
                    {" · "}
                    {invitation.status === "expired" ? (
                      <span className="text-red-600 dark:text-red-400">{t("tracking.organization.expired")}</span>
                    ) : (
                      t("tracking.organization.expires", { date: formatDay(invitation.expiresAt, i18n.language) })
                    )}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Modal
        opened={editing !== null}
        onClose={() => setEditing(null)}
        title={
          editing?.kind === "rename"
            ? t("tracking.adminOrganizations.renameTitle")
            : t("tracking.adminOrganizations.inviteTitle", { name: editing?.organization.name })
        }
        centered
      >
        {editing && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <TextInput
              data-autofocus
              type={editing.kind === "invite" ? "email" : "text"}
              label={
                editing.kind === "rename"
                  ? t("tracking.adminOrganizations.name")
                  : t("tracking.adminOrganizations.managerEmail")
              }
              value={editing.value}
              onChange={(e) => setEditing({ ...editing, value: e.currentTarget.value })}
              maxLength={255}
            />
            {editing.kind === "rename" && (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t("tracking.adminOrganizations.codeStays", { code: editing.organization.code })}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="default" onClick={() => setEditing(null)}>
                {t("tracking.organization.dismiss")}
              </Button>
              <Button type="submit" loading={busy}>
                {editing.kind === "rename"
                  ? t("tracking.adminOrganizations.save")
                  : t("tracking.organization.invite.send")}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        opened={deciding !== null}
        onClose={() => setDeciding(null)}
        title={
          deciding?.kind === "approve"
            ? t("tracking.adminOrganizations.requests.approveTitle", { name: deciding.request.name })
            : t("tracking.adminOrganizations.requests.rejectTitle", { name: deciding?.request.name })
        }
        centered
      >
        {deciding && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              decide();
            }}
          >
            {deciding.kind === "approve" ? (
              <>
                <TextInput
                  data-autofocus
                  label={t("tracking.adminOrganizations.name")}
                  value={deciding.name}
                  onChange={(e) => setDeciding({ ...deciding, name: e.currentTarget.value })}
                  error={deciding.name.trim() ? null : t("tracking.adminOrganizations.nameRequired")}
                  maxLength={255}
                />
                <TextInput
                  label={t("tracking.adminOrganizations.code")}
                  value={deciding.code}
                  onChange={(e) =>
                    setDeciding({ ...deciding, code: e.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })
                  }
                  error={
                    CODE.test(deciding.code) && deciding.code !== "SH"
                      ? null
                      : t("tracking.organization.errors.ORGANIZATION_CODE_INVALID")
                  }
                  maxLength={6}
                  styles={{ input: { fontFamily: "monospace", letterSpacing: "0.05em" } }}
                />
                <p className="text-sm text-gray-700 dark:text-gray-300">
                  {t("tracking.adminOrganizations.requests.approveText", { who: requesterOf(deciding.request) })}
                </p>
              </>
            ) : (
              <Textarea
                data-autofocus
                label={t("tracking.adminOrganizations.requests.reason")}
                value={deciding.reason}
                onChange={(e) => setDeciding({ ...deciding, reason: e.currentTarget.value })}
                maxLength={1000}
                autosize
                minRows={3}
              />
            )}
            <div className="flex justify-end gap-2">
              <Button variant="default" onClick={() => setDeciding(null)}>
                {t("tracking.organization.dismiss")}
              </Button>
              <Button type="submit" loading={busy} color={deciding.kind === "reject" ? "red" : undefined}>
                {deciding.kind === "approve"
                  ? t("tracking.adminOrganizations.requests.approve")
                  : t("tracking.adminOrganizations.requests.reject")}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <InvitationLinkModal link={link} emailSent={link?.emailSent ?? true} onClose={() => setLink(null)} />
    </div>
  );
};

export default AdminOrganizationsPage;
