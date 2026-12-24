import { Link } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import StandalonePage from "../components/StandalonePage";
import { LEGAL } from "../legal";
import { SOURCE_URL } from "../version";

const LegalNotice = () => {
  const { t } = useTranslation();
  const rows: [string, string][] = [
    ["publisher", `${LEGAL.publisher}, ${LEGAL.publisherDetails}`],
    ["address", LEGAL.address],
    ["phone", LEGAL.phone],
    ["registration", LEGAL.registration],
    ["director", LEGAL.director],
    ["editor", LEGAL.editor],
    ["contact", LEGAL.privacyEmail],
    ["host", `${LEGAL.host}, ${LEGAL.hostAddress}`],
  ];

  return (
    <StandalonePage title={t("legal.notice.title")}>
      <dl className="mt-6 space-y-2">
        {rows.map(([key, value]) => (
          <div key={key} className="sm:flex sm:gap-4">
            <dt className="sm:w-48 flex-shrink-0 font-medium text-gray-500 dark:text-gray-400">
              {t(`legal.notice.labels.${key}`)}
            </dt>
            <dd>
              {key === "contact" ? (
                <a href={`mailto:${value}`} className="underline">
                  {value}
                </a>
              ) : (
                value
              )}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-8">{t("legal.notice.project")}</p>
      <p className="mt-3">
        <Trans
          i18nKey="legal.notice.source"
          components={{ repo: <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="underline" /> }}
        />
      </p>
      <p className="mt-3">
        <Trans i18nKey="legal.notice.privacy" components={{ privacy: <Link to="/privacy" className="underline" /> }} />
      </p>
    </StandalonePage>
  );
};

export default LegalNotice;
