import { FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Loader, Select, Text, TextInput, Textarea } from "@mantine/core";
import { useNotification } from "../../context/NotificationContext";
import {
  CodeStatus,
  ORGANIZATION_TYPES,
  OrganizationRequest,
  OrganizationType,
  RequestForm,
  organizationService,
} from "../../services/organizationService";
import { organizationError, suggestCode } from "./organizationLabels";
import { CARD, formatDay } from "./trackingLabels";
import { DataNotice } from "../LegalLinks";

const CODE = /^[A-Z0-9]{2,6}$/;

const EMPTY: RequestForm = { name: "", code: "", type: "repair_workshop", city: "", website: "", vatNumber: "", message: "" };

const formOf = (request: Partial<OrganizationRequest>): RequestForm => ({
  name: request.name ?? "",
  code: request.code ?? "",
  type: request.type ?? "repair_workshop",
  city: request.city ?? "",
  website: request.website ?? "",
  vatNumber: request.vatNumber ?? "",
  message: request.message ?? "",
});

/** Malformed or reserved without asking the server. */
const localStatus = (code: string): CodeStatus | null => (!CODE.test(code) || code === "SH" ? "invalid" : null);

/**
 * Asking for an organization, for someone in none (docs/device-tracking.md
 * §6.16): the form, the request waiting, or the reason it was refused.
 */
const OrganizationRequestPanel = () => {
  const { t, i18n } = useTranslation();
  const { showNotification } = useNotification();
  const [request, setRequest] = useState<OrganizationRequest | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState<RequestForm>(EMPTY);
  const [prefilled, setPrefilled] = useState(false);
  // The suggestion follows the name until the code is typed in.
  const [codeTouched, setCodeTouched] = useState(false);
  const [codeStatus, setCodeStatus] = useState<CodeStatus | "checking" | null>(null);
  const [errors, setErrors] = useState<{ name?: string; city?: string }>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    organizationService.requests
      .mine()
      .then(({ request: found, prefill }) => {
        if (!current) return;
        setRequest(found);
        if (found?.status === "rejected") {
          setForm(formOf(found));
          setCodeTouched(true);
        } else if (prefill) {
          setForm({ ...formOf(prefill), code: suggestCode(prefill.name) });
          setPrefilled(true);
        }
      })
      .catch(() => current && setFailed(true))
      .finally(() => current && setLoaded(true));
    return () => {
      current = false;
    };
  }, []);

  // Checked while typing, and again by the server on sending.
  useEffect(() => {
    const code = form.code;
    if (!code) return setCodeStatus(null);
    const known = localStatus(code);
    if (known) return setCodeStatus(known);
    setCodeStatus("checking");
    let current = true;
    const timer = setTimeout(() => {
      organizationService.requests
        .codeStatus(code)
        .then((answer) => current && setCodeStatus(answer.status))
        .catch(() => current && setCodeStatus(null));
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [form.code]);

  const day = (date: string) => formatDay(date, i18n.language);
  const field = (key: keyof RequestForm) => t(`tracking.organization.request.fields.${key}`);
  const optional = (key: keyof RequestForm) => `${field(key)} (${t("tracking.organization.request.optional")})`;

  const setName = (name: string) =>
    setForm((before) => ({ ...before, name, code: codeTouched ? before.code : suggestCode(name) }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const found: typeof errors = {};
    if (!form.name.trim()) found.name = t("tracking.organization.errors.ORGANIZATION_NAME_REQUIRED");
    if (!form.city.trim()) found.city = t("tracking.organization.errors.ORGANIZATION_CITY_REQUIRED");
    setErrors(found);
    if (Object.keys(found).length || localStatus(form.code)) {
      if (localStatus(form.code)) setCodeStatus("invalid");
      return;
    }
    setBusy(true);
    try {
      setRequest(await organizationService.requests.submit(form));
      showNotification(t("tracking.organization.request.sent"), "success");
    } catch (code) {
      showNotification(organizationError(t, code), "error");
    } finally {
      setBusy(false);
    }
  };

  if (!loaded) {
    return (
      <div className="flex justify-center py-10">
        <Loader size="sm" />
      </div>
    );
  }

  if (failed) {
    return (
      <Text c="red" ta="center" py="md">
        {t("tracking.organization.loadFailed")}
      </Text>
    );
  }

  if (request?.status === "pending") {
    return (
      <section className={`${CARD} p-4 sm:p-6 space-y-4`} aria-labelledby="request-title">
        <div className="flex items-start gap-3">
          <span className="material-symbols-outlined text-2xl text-blue-500 dark:text-blue-300" aria-hidden="true">
            hourglass_top
          </span>
          <div className="min-w-0">
            <h2 id="request-title" className="text-lg font-semibold text-gray-900 dark:text-white">
              {t("tracking.organization.request.pendingTitle")}
            </h2>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {t("tracking.organization.request.pendingText", { date: day(request.createdAt) })}
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-2 text-sm">
          {(
            [
              ["name", request.name],
              ["code", request.code],
              ["type", t(`tracking.organization.request.types.${request.type}`)],
              ["city", request.city],
              ["website", request.website],
              ["vatNumber", request.vatNumber],
              ["message", request.message],
            ] as Array<[keyof RequestForm, string | null]>
          )
            .filter(([, value]) => value)
            .map(([key, value]) => (
              <div key={key} className={key === "message" ? "sm:col-span-3" : undefined}>
                <dt className="text-xs text-gray-500 dark:text-gray-400">{field(key)}</dt>
                <dd
                  className={`text-gray-900 dark:text-gray-100 break-words whitespace-pre-line ${
                    key === "code" ? "font-mono" : ""
                  }`}
                >
                  {value}
                </dd>
              </div>
            ))}
        </dl>
      </section>
    );
  }

  const codeHint =
    codeStatus === "checking"
      ? t("tracking.organization.request.codeChecking")
      : codeStatus === "available"
        ? t("tracking.organization.request.codeAvailable")
        : null;
  const codeError =
    codeStatus === "invalid"
      ? t("tracking.organization.errors.ORGANIZATION_CODE_INVALID")
      : codeStatus === "taken"
        ? t("tracking.organization.errors.ORGANIZATION_CODE_TAKEN")
        : codeStatus === "requested"
          ? t("tracking.organization.errors.ORGANIZATION_CODE_REQUESTED")
          : null;

  return (
    <section className={`${CARD} p-4 sm:p-6 space-y-5`} aria-labelledby="request-title">
      <div className="flex items-start gap-3">
        <span className="material-symbols-outlined text-2xl text-blue-500 dark:text-blue-300" aria-hidden="true">
          apartment
        </span>
        <div className="min-w-0 space-y-1">
          <h2 id="request-title" className="text-lg font-semibold text-gray-900 dark:text-white">
            {t("tracking.organization.request.title")}
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-400">{t("tracking.organization.request.intro")}</p>
        </div>
      </div>

      {request?.status === "rejected" && (
        <div className="rounded-lg border border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-900 dark:bg-opacity-20 p-3 text-sm space-y-1">
          <p className="font-semibold text-red-800 dark:text-red-200">{t("tracking.organization.request.rejectedTitle")}</p>
          {request.reason && (
            <p className="text-red-800 dark:text-red-200 whitespace-pre-line break-words">
              {t("tracking.organization.request.rejectedReason", { reason: request.reason })}
            </p>
          )}
          <p className="text-red-700 dark:text-red-300">{t("tracking.organization.request.rejectedAgain")}</p>
        </div>
      )}

      {prefilled && <p className="text-xs text-gray-500 dark:text-gray-400">{t("tracking.organization.request.prefilled")}</p>}

      <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-start" noValidate>
        <TextInput
          className="sm:col-span-4"
          label={field("name")}
          value={form.name}
          onChange={(e) => setName(e.currentTarget.value)}
          error={errors.name}
          maxLength={255}
          required
        />
        <TextInput
          className="sm:col-span-2"
          label={field("code")}
          value={form.code}
          onChange={(e) => {
            const code = e.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
            setCodeTouched(true);
            setForm((before) => ({ ...before, code }));
          }}
          error={codeError}
          description={codeHint}
          inputWrapperOrder={["label", "input", "description", "error"]}
          maxLength={6}
          required
          styles={{ input: { fontFamily: "monospace", letterSpacing: "0.05em" } }}
        />
        <p className="sm:col-span-6 -mt-1 text-xs text-gray-600 dark:text-gray-400">
          {t("tracking.organization.request.codeWarning")}
        </p>
        <Select
          className="sm:col-span-3"
          label={field("type")}
          data={ORGANIZATION_TYPES.map((value) => ({ value, label: t(`tracking.organization.request.types.${value}`) }))}
          value={form.type}
          onChange={(value) => value && setForm((before) => ({ ...before, type: value as OrganizationType }))}
          allowDeselect={false}
          required
        />
        <TextInput
          className="sm:col-span-3"
          label={field("city")}
          value={form.city}
          onChange={(e) => {
            const city = e.currentTarget.value;
            setForm((before) => ({ ...before, city }));
          }}
          error={errors.city}
          maxLength={255}
          required
        />
        <TextInput
          className="sm:col-span-3"
          label={optional("website")}
          value={form.website}
          onChange={(e) => {
            const website = e.currentTarget.value;
            setForm((before) => ({ ...before, website }));
          }}
          maxLength={255}
        />
        <TextInput
          className="sm:col-span-3"
          label={optional("vatNumber")}
          value={form.vatNumber}
          onChange={(e) => {
            const vatNumber = e.currentTarget.value;
            setForm((before) => ({ ...before, vatNumber }));
          }}
          maxLength={50}
        />
        <Textarea
          className="sm:col-span-6"
          label={optional("message")}
          value={form.message}
          onChange={(e) => {
            const message = e.currentTarget.value;
            setForm((before) => ({ ...before, message }));
          }}
          maxLength={1000}
          autosize
          minRows={3}
        />
        <DataNotice text={t("legal.notices.organization")} className="sm:col-span-6" />
        <div className="sm:col-span-6 flex justify-end">
          <Button type="submit" loading={busy} disabled={codeStatus === "checking"}>
            {t("tracking.organization.request.send")}
          </Button>
        </div>
      </form>
    </section>
  );
};

export default OrganizationRequestPanel;
