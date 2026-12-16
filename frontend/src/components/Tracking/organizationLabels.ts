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
  "ORGANIZATION_CODE_REQUESTED",
  "ORGANIZATION_NAME_REQUIRED",
  "ORGANIZATION_CITY_REQUIRED",
  "ORGANIZATION_TYPE_INVALID",
  "REQUEST_ALREADY_PENDING",
  "REQUEST_NOT_FOUND",
  "REQUEST_CLOSED",
];

/** A server's refusal, in words; the generic one for anything else. */
export const organizationError = (t: TFunction, code: unknown) =>
  CODES.includes(String(code))
    ? t(`tracking.organization.errors.${code}`)
    : t("tracking.organization.errors.generic");

export const memberName = (member: Member) =>
  [member.firstName, member.lastName].filter(Boolean).join(" ") || member.email || `#${member.userId}`;

/** An organization code suggested from its name: its words' initials, or a single word's first letters. */
export const suggestCode = (name: string) => {
  const words = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  const code = words.length > 1 ? words.map((word) => word[0]).join("") : words[0]?.slice(0, 4) ?? "";
  return code.slice(0, 6);
};
