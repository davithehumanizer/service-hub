import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ManageCookiesButton } from "./CookieConsent";

/** Privacy policy, legal notice and cookie choices, at the foot of a page. */
export const LegalLinks = ({ className = "" }: { className?: string }) => {
  const { t } = useTranslation();
  return (
    <p className={`text-xs text-gray-500 dark:text-gray-400 ${className}`}>
      <Link to="/privacy" className="underline">
        {t("legal.links.privacy")}
      </Link>
      {" · "}
      <Link to="/legal" className="underline">
        {t("legal.links.notice")}
      </Link>
      {" · "}
      <ManageCookiesButton />
    </p>
  );
};

/**
 * The sentence beside a form that collects personal data. The policy opens
 * in a new tab, so that what was typed stays.
 */
export const DataNotice = ({
  text,
  className = "",
  section,
}: {
  text: string;
  className?: string;
  /** The policy's entry to open at. */
  section?: string;
}) => {
  const { t } = useTranslation();
  return (
    <p className={`text-xs text-gray-500 dark:text-gray-400 ${className}`}>
      {text}{" "}
      <a href={section ? `/privacy#${section}` : "/privacy"} target="_blank" rel="noopener noreferrer" className="underline">
        {t("legal.learnMore")}
      </a>
    </p>
  );
};
