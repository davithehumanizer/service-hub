import { useState } from "react";
import { useSelector } from "react-redux";
import { Link, Redirect } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Alert, Button, CopyButton, Text, UnstyledButton } from "@mantine/core";
import { RootState } from "../stores/globalStore";
import { selectUserType } from "../stores/authSlice";
import { Device } from "../models/device";
import { DeviceModel } from "../models/deviceModel";
import { trackingService, NewTrackedDevice, TrackedDevice } from "../services/trackingService";
import PhotoIdentification from "../components/Wizard/Steps/DeviceSearch/PhotoIdentification";
import ManualDeviceEntry from "../components/Wizard/Steps/DeviceSearch/ManualDeviceEntry";
import CatalogueSearch from "../components/Tracking/CatalogueSearch";
import DevicePicture from "../components/Tracking/DevicePicture";
import TrackedDeviceFields, { TrackedDeviceValues } from "../components/Tracking/TrackedDeviceFields";

type Method = "photo" | "catalogue";

/** What the device is: a model of the catalogue, or one typed in by hand. */
type Identified =
  | { model: DeviceModel; variantId: number | null }
  | { typed: { brand: string; name: string; categoryId?: number; categoryName?: string } };

const EMPTY: TrackedDeviceValues = {
  nickname: "",
  serialNumber: "",
  acquired: null,
  visualCondition: "unknown",
  usageIntensity: "unknown",
  variantId: null,
  variant: null,
};

const METHODS: { method: Method | "manual"; icon: string }[] = [
  { method: "photo", icon: "photo_camera" },
  { method: "catalogue", icon: "search" },
  { method: "manual", icon: "edit" },
];

/**
 * Registering a device (docs/device-tracking.md §6.1): identify it by a
 * photo, the catalogue or by hand, say what one knows of it, and get its
 * code.
 */
const TrackingRegister = () => {
  const { t } = useTranslation();
  const user = useSelector((state: RootState) => state.auth.user);
  const userType = useSelector(selectUserType);
  const [method, setMethod] = useState<Method | null>(null);
  const [query, setQuery] = useState("");
  const [manual, setManual] = useState<{ brand: string; name: string } | null>(null);
  const [identified, setIdentified] = useState<Identified | null>(null);
  const [values, setValues] = useState<TrackedDeviceValues>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<TrackedDevice | null>(null);

  if (!user) return <Redirect to="/login" />;
  if (userType === "contributor") return <Redirect to="/app/home" />;

  const pickModel = (model: DeviceModel, variantId: number | null = null) => {
    setManual(null);
    setIdentified({ model, variantId });
    setValues({ ...EMPTY, variantId });
  };

  const pickTyped = (device: Device) => {
    setManual(null);
    const category = device.categories?.[0];
    setIdentified({
      typed: { brand: device.brand, name: device.model, categoryId: category?.id, categoryName: category?.name },
    });
    setValues(EMPTY);
  };

  const register = async () => {
    if (!identified || saving) return;
    const body: NewTrackedDevice =
      "model" in identified
        ? { modelId: identified.model.id, deviceId: values.variantId ?? undefined }
        : { typed: identified.typed };
    if (values.nickname.trim()) body.nickname = values.nickname.trim();
    if (values.serialNumber.trim()) body.serialNumber = values.serialNumber.trim();
    if (values.acquired) body.acquiredAt = `${values.acquired}-01`;
    if (values.visualCondition !== "unknown") body.visualCondition = values.visualCondition;
    if (values.usageIntensity !== "unknown") body.usageIntensity = values.usageIntensity;
    setSaving(true);
    setError(null);
    try {
      setCreated(await trackingService.register(body));
    } catch (message: any) {
      setError(String(message));
    } finally {
      setSaving(false);
    }
  };

  const restart = () => {
    setMethod(null);
    setQuery("");
    setIdentified(null);
    setValues(EMPTY);
    setCreated(null);
    setError(null);
  };

  const header = (
    <div className="bg-white dark:bg-gray-800 p-6 rounded-2xl shadow-lg flex items-center">
      <span className="material-symbols-outlined text-3xl text-blue-600 dark:text-blue-400 mr-3">add_circle</span>
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{t("tracking.register.title")}</h1>
        <p className="text-sm text-gray-600 dark:text-gray-400">{t("tracking.register.subtitle")}</p>
      </div>
    </div>
  );

  // Confirmation: the code, big, to copy or write on a label later.
  if (created) {
    return (
      <div className="w-full py-10 space-y-6">
        {header}
        <div className="bg-white dark:bg-gray-800 p-6 rounded-2xl shadow-lg text-center space-y-4">
          <span className="material-symbols-outlined text-5xl text-green-600 dark:text-green-400">check_circle</span>
          <p className="text-lg font-semibold text-gray-900 dark:text-white">{t("tracking.register.done")}</p>
          <p className="text-sm text-gray-600 dark:text-gray-400">{t("tracking.register.codeHint")}</p>
          <p className="font-mono text-3xl sm:text-4xl font-bold tracking-wider text-gray-900 dark:text-white break-all">
            {created.code}
          </p>
          <CopyButton value={created.code}>
            {({ copied, copy }) => (
              <Button variant="light" color={copied ? "green" : "blue"} onClick={copy}>
                {copied ? t("tracking.copied") : t("tracking.copyCode")}
              </Button>
            )}
          </CopyButton>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <Button component={Link} to={`/app/tracking/devices/${created.code}`} color="blue">
              {t("tracking.register.viewDevice")}
            </Button>
            <Button variant="default" onClick={restart}>
              {t("tracking.register.another")}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Complete: what one knows of it, all optional.
  if (identified) {
    const model = "model" in identified ? identified.model : null;
    const title =
      "model" in identified
        ? `${identified.model.brand} ${identified.model.name}`
        : `${identified.typed.brand} ${identified.typed.name}`;
    return (
      <div className="w-full py-10 space-y-6">
        {header}
        <div className="bg-white dark:bg-gray-800 p-6 rounded-2xl shadow-lg space-y-5">
          <div className="flex items-center gap-3">
            <DevicePicture model={model} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-gray-900 dark:text-white break-words">{title}</p>
              {!model && (
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {"typed" in identified && identified.typed.categoryName
                    ? `${identified.typed.categoryName} · ${t("tracking.register.typedNote")}`
                    : t("tracking.register.typedNote")}
                </p>
              )}
            </div>
            <Button variant="subtle" size="xs" onClick={() => setIdentified(null)}>
              {t("tracking.register.change")}
            </Button>
          </div>
          <p className="text-sm text-gray-600 dark:text-gray-400">{t("tracking.register.completeHint")}</p>
          <TrackedDeviceFields
            model={model}
            values={values}
            onChange={(changes) => setValues((v) => ({ ...v, ...changes }))}
          />
          {error && (
            <Alert color="red" variant="light">
              {error}
            </Alert>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="default" onClick={() => setIdentified(null)}>
              {t("tracking.back")}
            </Button>
            <Button color="blue" loading={saving} onClick={register}>
              {t("tracking.register.submit")}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Identify: by a photo, the catalogue, or by hand.
  return (
    <div className="w-full py-10 space-y-6">
      {header}
      <div className="bg-white dark:bg-gray-800 p-6 rounded-2xl shadow-lg space-y-4">
        {method === null && (
          <>
            <Text fw={600}>{t("tracking.register.identify")}</Text>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {METHODS.map(({ method: m, icon }) => (
                <UnstyledButton
                  key={m}
                  onClick={() => (m === "manual" ? setManual({ brand: "", name: query }) : setMethod(m))}
                  className="rounded-2xl border border-gray-200 dark:border-gray-700 p-4 text-left hover:bg-gray-50 dark:hover:bg-gray-700"
                >
                  <span className="material-symbols-outlined text-3xl text-blue-600 dark:text-blue-400">{icon}</span>
                  <p className="font-semibold text-gray-900 dark:text-white mt-2">{t(`tracking.register.methods.${m}`)}</p>
                  <p className="text-sm text-gray-600 dark:text-gray-400">{t(`tracking.register.methods.${m}Hint`)}</p>
                </UnstyledButton>
              ))}
            </div>
          </>
        )}

        {method === "photo" && (
          <PhotoIdentification
            onDeviceSelected={(device, model) => pickModel(model, Number(device.device_id) || null)}
            onCreateNewDevice={(device) => setManual({ brand: device.brand ?? "", name: device.model ?? "" })}
            onRefineSearch={({ brand, model }) => {
              setQuery([brand, model].filter(Boolean).join(" "));
              setMethod("catalogue");
            }}
            guest={false}
            onBack={() => setMethod(null)}
            showDetailsButton={false}
          />
        )}

        {method === "catalogue" && (
          <>
            <CatalogueSearch initialQuery={query} onQueryChange={setQuery} onPick={(model) => pickModel(model)} />
            <div className="flex flex-wrap justify-between gap-2 pt-2">
              <Button variant="default" onClick={() => setMethod(null)}>
                {t("tracking.back")}
              </Button>
              <Button variant="subtle" onClick={() => setManual({ brand: "", name: query })}>
                {t("tracking.register.notFound")}
              </Button>
            </div>
          </>
        )}
      </div>

      <ManualDeviceEntry
        opened={manual !== null}
        initialBrand={manual?.brand ?? ""}
        initialName={manual?.name ?? ""}
        initialCategory={null}
        onClose={() => setManual(null)}
        onContinue={pickTyped}
        onPickModel={(model) => pickModel(model)}
        hint={t("tracking.register.manualHint")}
      />
    </div>
  );
};

export default TrackingRegister;
