import { TFunction } from "i18next";
import { Member } from "../../services/organizationService";

// The codes the server answers with, each worded in the four languages.
const CODES = [
  "LAST_MANAGER",
  "MANAGERS_ONLY",
  "MEMBER_NOT_FOUND",
  "ALREADY_MEMBER",
  "ALREADY_IN_AN_ORGANIZATION",
  "INVITATION_NOT_FOUND",
  "INVITATION_EXPIRED",
  "INVITATION_CLOSED",
  "INVITATION_FOR_ANOTHER_EMAIL",
  "ORGANIZATION_CODE_TAKEN",
  "ORGANIZATION_CODE_INVALID",
];

/** A server's refusal, in words; the generic one for anything else. */
export const organizationError = (t: TFunction, code: unknown) =>
  CODES.includes(String(code))
    ? t(`tracking.organization.errors.${code}`)
    : t("tracking.organization.errors.generic");

export const memberName = (member: Member) =>
  [member.firstName, member.lastName].filter(Boolean).join(" ") || member.email || `#${member.userId}`;
