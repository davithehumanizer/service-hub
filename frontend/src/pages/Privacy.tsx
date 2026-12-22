import { ReactNode, useEffect } from "react";
import { Link } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import StandalonePage from "../components/StandalonePage";
import { ManageCookiesButton } from "../components/CookieConsent";
import { LEGAL } from "../legal";

type Basis = "contract" | "legitimate" | "consent";

// What is processed, in the order of the page, with its legal basis.
const ITEMS: [string, Basis][] = [
  ["account", "contract"],
  ["repairer", "contract"],
  ["journey", "contract"],
  ["devices", "contract"],
  ["addresses", "legitimate"],
  ["organization", "contract"],
  ["photo", "contract"],
  ["alert", "consent"],
  ["survey", "legitimate"],
  ["contributions", "contract"],
  ["directory", "legitimate"],
  ["logs", "legitimate"],
  ["recaptcha", "legitimate"],
  ["optional", "consent"],
];

const RECIPIENTS = ["google", "agent", "maps", "images", "agentFiles", "users"];

const Section = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => (
  <section id={id} className="mt-8 space-y-3">
    <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{title}</h2>
    {children}
  </section>
);

const Privacy = () => {
  const { t, i18n } = useTranslation();
  const values = { email: LEGAL.privacyEmail, publisher: LEGAL.publisher, host: LEGAL.host };
  const components = {
    email: <a href={`mailto:${LEGAL.privacyEmail}`} className="underline" />,
    cnil: <a href="https://www.cnil.fr" target="_blank" rel="noopener noreferrer" className="underline" />,
    self: <Link to="/app/my-data" className="underline" />,
  };
  const text = (key: string) => <Trans i18nKey={key} values={values} components={components} />;
  const updated = new Intl.DateTimeFormat(i18n.language, { dateStyle: "long" }).format(
    new Date(LEGAL.privacyUpdated),
  );

  // The page loads after the browser looked for the anchor: /privacy#directory.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);

  return (
    <StandalonePage title={t("legal.privacy.title")}>
      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t("legal.privacy.updated", { date: updated })}</p>
      <p className="mt-4">{t("legal.privacy.intro")}</p>

      <Section id="controller" title={t("legal.privacy.who.title")}>
        <p>{text("legal.privacy.who.text")}</p>
      </Section>

      <Section id="data" title={t("legal.privacy.data.title")}>
        {ITEMS.map(([item, basis]) => (
          <article
            key={item}
            id={item}
            className="p-4 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700"
          >
            <h3 className="font-semibold text-gray-900 dark:text-white">{t(`legal.privacy.items.${item}.title`)}</h3>
            <dl className="mt-2 space-y-1">
              {(["data", "purpose", "basis", "kept"] as const).map((field) => (
                <div key={field} className="sm:flex sm:gap-4">
                  <dt className="sm:w-28 flex-shrink-0 font-medium text-gray-500 dark:text-gray-400">
                    {t(`legal.privacy.labels.${field}`)}
                  </dt>
                  <dd>
                    {field === "basis"
                      ? t(`legal.privacy.bases.${basis}`)
                      : text(`legal.privacy.items.${item}.${field}`)}
                  </dd>
                </div>
              ))}
            </dl>
          </article>
        ))}
        <p>{t("legal.privacy.data.backups")}</p>
      </Section>

      <Section id="recipients" title={t("legal.privacy.recipients.title")}>
        <p>{text("legal.privacy.recipients.intro")}</p>
        <ul className="list-disc pl-5 space-y-1">
          {RECIPIENTS.map((key) => (
            <li key={key}>{t(`legal.privacy.recipients.items.${key}`)}</li>
          ))}
        </ul>
        <p>{t("legal.privacy.recipients.noSale")}</p>
      </Section>

      <Section id="transfers" title={t("legal.privacy.transfers.title")}>
        <p>{t("legal.privacy.transfers.text")}</p>
      </Section>

      <Section id="rights" title={t("legal.privacy.rights.title")}>
        <p>{t("legal.privacy.rights.text")}</p>
        <p>{text("legal.privacy.rights.self")}</p>
        <p>{text("legal.privacy.rights.how")}</p>
        <p>{text("legal.privacy.rights.complaint")}</p>
      </Section>

      <Section id="cookies" title={t("legal.privacy.storage.title")}>
        <p>{t("legal.privacy.storage.text")}</p>
        <p>{t("legal.privacy.storage.consent")}</p>
        <p>
          <ManageCookiesButton />
        </p>
      </Section>

      <Section id="security" title={t("legal.privacy.security.title")}>
        <p>{t("legal.privacy.security.text")}</p>
      </Section>

      <Section id="changes" title={t("legal.privacy.changes.title")}>
        <p>{t("legal.privacy.changes.text")}</p>
      </Section>
    </StandalonePage>
  );
};

export default Privacy;
