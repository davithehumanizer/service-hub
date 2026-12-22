import { ReactNode, useEffect } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Select } from "@mantine/core";
import { LegalLinks } from "./LegalLinks";

const LANGUAGE_OPTIONS = [
  { value: "en", label: "EN" },
  { value: "fr", label: "FR" },
  { value: "nl", label: "NL" },
  { value: "de", label: "DE" },
];

/** A text page outside the app's shell, readable before signing in or finishing onboarding. */
const StandalonePage = ({ title, children }: { title: string; children: ReactNode }) => {
  const { t, i18n } = useTranslation();
  const language = i18n.language.slice(0, 2);

  useEffect(() => {
    document.title = `${title} | Service Hub`;
  }, [title]);

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <Link
            to="/app/home"
            className="flex items-center gap-1.5 text-lg font-bold text-customgreen-600 dark:text-customgreen-300"
          >
            <span className="material-symbols-outlined text-2xl" aria-hidden="true">
              build_circle
            </span>
            Service Hub
          </Link>
          <Select
            data={LANGUAGE_OPTIONS}
            value={language}
            onChange={(value) => value && i18n.changeLanguage(value)}
            size="xs"
            w={64}
            aria-label={t("header.language")}
            allowDeselect={false}
          />
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 py-8 text-sm text-gray-700 dark:text-gray-300">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{title}</h1>
        {children}
        <LegalLinks className="mt-10 pt-4 border-t border-gray-200 dark:border-gray-700 text-center" />
      </main>
    </div>
  );
};

export default StandalonePage;
