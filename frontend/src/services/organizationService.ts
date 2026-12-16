import { API_URL } from "../utils/globals";
import api from "./api";
import i18n from "../i18n";

export const ORGANIZATION_ROLES = ["manager", "member"] as const;
export type OrganizationRole = (typeof ORGANIZATION_ROLES)[number];

/** The organization one is in, and as what. */
export type Membership = {
  organizationId: string;
  /** Prefixes its devices' codes. */
  code: string;
  name: string;
  role: OrganizationRole;
};

export type Organization = { id: string; name: string; code: string; createdAt: string };

export type Member = {
  userId: number;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  role: OrganizationRole;
  since: string;
};

export type InvitationStatus = "pending" | "accepted" | "declined" | "cancelled" | "expired";

export type Invitation = {
  id: string;
  email: string;
  role: OrganizationRole;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
};

/** The link comes back to whoever sent it: the way left when the e-mail does not leave. */
export type SentInvitation = { invitation: Invitation; emailSent: boolean; link: string };

export type AdminOrganization = Organization & {
  members: number;
  managers: string[];
  invitations: Invitation[];
};

export type InvitationLookup = {
  organization: Organization;
  role: OrganizationRole;
  email: string;
  status: InvitationStatus;
  /** Whether the signed-in account is the one invited. */
  forThisAccount: boolean;
  /** The organization one is already in. */
  membership: Membership | null;
};

export const ORGANIZATION_TYPES = ["repair_workshop", "refurbisher", "reuse_shop", "other"] as const;
export type OrganizationType = (typeof ORGANIZATION_TYPES)[number];

/** Asking for an organization, which an administrator creates (docs/device-tracking.md §6.16). */
export type OrganizationRequest = {
  id: string;
  name: string;
  code: string;
  type: OrganizationType;
  city: string;
  website: string | null;
  vatNumber: string | null;
  message: string | null;
  status: "pending" | "approved" | "rejected";
  /** Why it was refused. */
  reason: string | null;
  createdAt: string;
  decidedAt: string | null;
};

export type RequestForm = {
  name: string;
  code: string;
  type: OrganizationType;
  city: string;
  website?: string;
  vatNumber?: string;
  message?: string;
};

/** What a repairer's profile already says. */
export type RequestPrefill = Pick<OrganizationRequest, "name" | "city" | "website" | "vatNumber" | "type">;

/** `requested`: another request waits for it. */
export type CodeStatus = "available" | "invalid" | "taken" | "requested";

export type PendingRequest = OrganizationRequest & {
  requester: { userId: number; email: string | null; name: string | null };
};

// E-mails leave in the reader's language.
const locale = () => ({ "Accept-Language": i18n.language?.slice(0, 2) || "en" });

/** The server's code (`LAST_MANAGER`…), for the page to word it. */
const failure = (error: any, fallback: string) => {
  const message = error.response?.data?.message;
  return Array.isArray(message) ? message.join(", ") : message || fallback;
};

const organization = (id: string) => `${API_URL}/v1/organizations/${encodeURIComponent(id)}`;

const call = async <T>(request: () => Promise<{ data: T }>, fallback: string): Promise<T> => {
  try {
    return (await request()).data;
  } catch (error: any) {
    throw failure(error, fallback);
  }
};

/** Organizations and invitations (docs/device-tracking.md §6.8). */
export const organizationService = {
  me: () =>
    call<{ membership: Membership | null }>(
      () => api.get(`${API_URL}/v1/organizations/me`),
      "Failed to read your organization",
    ),

  members: (id: string) =>
    call<Member[]>(() => api.get(`${organization(id)}/members`), "Failed to read the members"),

  changeRole: (id: string, userId: number, role: OrganizationRole) =>
    call(() => api.patch(`${organization(id)}/members/${userId}`, { role }), "Failed to change the role"),

  removeMember: (id: string, userId: number) =>
    call(() => api.delete(`${organization(id)}/members/${userId}`), "Failed to remove the member"),

  invitations: (id: string) =>
    call<Invitation[]>(() => api.get(`${organization(id)}/invitations`), "Failed to read the invitations"),

  invite: (id: string, email: string, role: OrganizationRole) =>
    call<SentInvitation>(
      () => api.post(`${organization(id)}/invitations`, { email, role }, { headers: locale() }),
      "Failed to invite",
    ),

  /** `sendEmail: false` gives a link to copy; the former one stops working either way. */
  resend: (id: string, invitationId: string, sendEmail: boolean) =>
    call<SentInvitation>(
      () =>
        api.post(
          `${organization(id)}/invitations/${encodeURIComponent(invitationId)}/resend`,
          { sendEmail },
          { headers: locale() },
        ),
      "Failed to send the invitation again",
    ),

  cancel: (id: string, invitationId: string) =>
    call(
      () => api.delete(`${organization(id)}/invitations/${encodeURIComponent(invitationId)}`),
      "Failed to cancel the invitation",
    ),

  // The token travels in the body, never in an address.
  lookup: (token: string) =>
    call<InvitationLookup>(() => api.post(`${API_URL}/v1/invitations/lookup`, { token }), "INVITATION_NOT_FOUND"),

  accept: (token: string) =>
    call<Membership>(() => api.post(`${API_URL}/v1/invitations/accept`, { token }), "Failed to accept"),

  decline: (token: string) =>
    call(() => api.post(`${API_URL}/v1/invitations/decline`, { token }), "Failed to decline"),

  requests: {
    mine: () =>
      call<{ request: OrganizationRequest | null; prefill: RequestPrefill | null }>(
        () => api.get(`${API_URL}/v1/organization-requests/mine`),
        "Failed to read your request",
      ),

    codeStatus: (code: string) =>
      call<{ code: string; status: CodeStatus }>(
        () => api.get(`${API_URL}/v1/organization-requests/code-availability`, { params: { code } }),
        "Failed to check the code",
      ),

    submit: (body: RequestForm) =>
      call<OrganizationRequest>(
        () => api.post(`${API_URL}/v1/organization-requests`, body),
        "Failed to send the request",
      ),
  },

  admin: {
    requests: () =>
      call<PendingRequest[]>(
        () => api.get(`${API_URL}/v1/admin/organization-requests`),
        "Failed to read the requests",
      ),

    approve: (id: string, body: { name?: string; code?: string }) =>
      call<{ request: OrganizationRequest; organization: Organization; emailSent: boolean }>(
        () => api.post(`${API_URL}/v1/admin/organization-requests/${encodeURIComponent(id)}/approve`, body),
        "Failed to approve the request",
      ),

    reject: (id: string, reason?: string) =>
      call<{ request: OrganizationRequest; emailSent: boolean }>(
        () => api.post(`${API_URL}/v1/admin/organization-requests/${encodeURIComponent(id)}/reject`, { reason }),
        "Failed to refuse the request",
      ),

    list: () =>
      call<AdminOrganization[]>(() => api.get(`${API_URL}/v1/admin/organizations`), "Failed to read the organizations"),

    create: (body: { name: string; code: string; managerEmail: string }) =>
      call<SentInvitation & { organization: Organization }>(
        () => api.post(`${API_URL}/v1/admin/organizations`, body, { headers: locale() }),
        "Failed to create the organization",
      ),

    rename: (id: string, name: string) =>
      call<Organization>(
        () => api.patch(`${API_URL}/v1/admin/organizations/${encodeURIComponent(id)}`, { name }),
        "Failed to rename the organization",
      ),

    inviteManager: (id: string, email: string) =>
      call<SentInvitation>(
        () =>
          api.post(
            `${API_URL}/v1/admin/organizations/${encodeURIComponent(id)}/invitations`,
            { email },
            { headers: locale() },
          ),
        "Failed to invite",
      ),
  },
};
