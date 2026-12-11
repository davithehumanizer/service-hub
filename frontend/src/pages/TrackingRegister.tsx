import { ReactNode, useState } from "react";
import { useSelector } from "react-redux";
import { Link, Redirect } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Alert, Button, CopyButton } from "@mantine/core";
import { RootState } from "../stores/globalStore";
import { selectUserType } from "../stores/authSlice";
import { useNotification } from "../context/NotificationContext";
import { Device } from "../models/device";
import { DeviceModel } from "../models/deviceModel";
import { ATTACHMENT_TYPES, trackingService, NewTrackedDevice, TrackedDevice } from "../services/trackingService";
import PhotoIdentification from "../components/Wizard/Steps/DeviceSearch/PhotoIdentification";
import ManualDeviceEntry from "../components/Wizard/Steps/DeviceSearch/ManualDeviceEntry";
import CatalogueSearch from "../components/Tracking/CatalogueSearch";
import DevicePicture from "../components/Tracking/DevicePicture";
import TrackedDeviceFields, { TrackedDeviceValues } from "../components/Tracking/TrackedDeviceFields";
import { CARD, devicesTitle, modelName } from "../components/Tracking/trackingLabels";
import SpaceSelector from "../components/Tracking/SpaceSelector";
import DeviceLabel from "../components/Tracking/DeviceLabel";
import { selectSpace } from "../stores/trackingSlice";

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

const STEPS = ["identify", "complete", "code"] as const;

/** A method's icon, in the action colour: these are choices, not signs. */
const TILE =
  "flex flex-shrink-0 items-center justify-center w-11 h-11 rounded-lg bg-customgreen-50 text-customgreen-700 dark:bg-customgreen-900 dark:text-customgreen-300";

/**
 * Registering a device (docs/device-tracking.md §6.1): identify it by a
 * photo, the catalogue or by hand, say what one knows of it, and get its
 * code.
 */
const TrackingRegister = () => {
  const { t } = useTranslation();
  const { showNotification } = useNotification();
  const user = useSelector((state: RootState) => state.auth.user);
  const userType = useSelector(selectUserType);
  const space = useSelector(selectSpace);
  const membership = useSelector((state: RootState) => state.tracking.membership);
  const [method, setMethod] = useState<Method | null>(null);
  const [query, setQuery] = useState("");
  const [manual, setManual] = useState<{ brand: string; name: string } | null>(null);
  const [identified, setIdentified] = useState<Identified | null>(null);
  const [values, setValues] = useState<TrackedDeviceValues>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<TrackedDevice | null>(null);
  const [labelling, setLabelling] = useState(false);
  // The photo it was recognised by: its first attachment (§6.1).
  const [photo, setPhoto] = useState<File | null>(null);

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
    if (space === "organization") body.space = space;
    setSaving(true);
    setError(null);
    try {
      const device = await trackingService.register(body);
      setCreated(device);
      if (photo && ATTACHMENT_TYPES.includes(photo.type)) {
        // The device is registered either way.
        trackingService
          .attach(device.code, [photo])
          .catch(() => showNotification(t("tracking.register.photoFailed"), "error"));
      }
    } catch (message: any) {
      setError(String(message));
    } finally {
      setSaving(false);
    }
  };

  // Another way, maybe another device: the photo goes.
  const chooseAgain = () => {
    setMethod(null);
    setPhoto(null);
  };

  const restart = () => {
    chooseAgain();
    setQuery("");
    setIdentified(null);
    setValues(EMPTY);
    setCreated(null);
    setError(null);
  };

  const step = created ? 3 : identified ? 2 : 1;

  // The page's frame: back to the list, the title, and where one is in the three steps.
  const frame = (content: ReactNode) => (
    <div className="w-full max-w-3xl mx-auto py-8 space-y-6">
      <Link
        to="/app/tracking/devices"
        className="inline-flex items-center gap-1 text-sm font-medium text-customgreen-700 dark:text-customgreen-300 hover:underline"
      >
        <span className="material-symbols-outlined text-base" aria-hidden="true">
          arrow_back
        </span>
        {devicesTitle(t, space === "organization" ? membership?.name : null)}
      </Link>

      <header className={`${CARD} p-4 sm:p-6`}>
        <div className="flex items-center gap-4">
          <span className="flex flex-shrink-0 items-center justify-center w-11 h-11 rounded-lg bg-gradient-to-br from-blue-50 to-blue-100 text-blue-600 dark:from-blue-900 dark:to-blue-800 dark:text-blue-300">
            <span className="material-symbols-outlined text-2xl" aria-hidden="true">
              add_circle
            </span>
          </span>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">{t("tracking.register.title")}</h1>
            <p className="text-sm text-gray-600 dark:text-gray-400">{t("tracking.register.subtitle")}</p>
          </div>
        </div>
        {/* The space of the selector, changeable here (§6.1). */}
        {step < 3 && <SpaceSelector className="mt-4" />}
        <ol className="mt-5 pt-4 border-t border-gray-200 dark:border-gray-700 flex items-center gap-2 sm:gap-3">
          {STEPS.map((name, i) => {
            const n = i + 1;
            const done = n < step;
            const current = n === step;
            return (
              <li
                key={name}
                aria-current={current ? "step" : undefined}
                className={`flex min-w-0 items-center gap-2 sm:gap-3 ${i < STEPS.length - 1 ? "flex-1" : ""}`}
              >
                <span
                  className={`flex flex-shrink-0 items-center justify-center w-7 h-7 rounded-full border text-xs font-bold ${
                    current
                      ? "border-customgreen-600 bg-customgreen-600 text-white dark:border-customgreen-700 dark:bg-customgreen-700"
                      : done
                        ? "border-customgreen-500 bg-customgreen-50 text-customgreen-700 dark:bg-customgreen-900 dark:text-customgreen-300"
                        : "border-gray-300 text-gray-500 dark:border-gray-600 dark:text-gray-400"
                  }`}
                >
                  {done ? (
                    <span className="material-symbols-outlined text-base" aria-hidden="true">
                      check
                    </span>
                  ) : (
                    n
                  )}
                </span>
                <span
                  className={`truncate text-sm ${
                    current ? "font-semibold text-gray-900 dark:text-white" : "hidden sm:inline text-gray-500 dark:text-gray-400"
                  }`}
                >
                  {t(`tracking.register.steps.${name}`)}
                </span>
                {i < STEPS.length - 1 && <span className="h-px flex-1 bg-gray-200 dark:bg-gray-700" aria-hidden="true" />}
              </li>
            );
          })}
        </ol>
      </header>

      {content}
    </div>
  );

  // Confirmation: the code, laid out like the label it will become.
  if (created) {
    const name = modelName(created);
    return frame(
      <section className={`${CARD} px-4 py-8 sm:p-10 text-center`}>
        <span className="mx-auto flex w-14 h-14 items-center justify-center rounded-full bg-customgreen-50 text-customgreen-700 dark:bg-customgreen-900 dark:text-customgreen-300">
          <span className="material-symbols-outlined text-3xl" aria-hidden="true">
            check_circle
          </span>
        </span>
        <h2 className="mt-4 text-xl font-bold text-gray-900 dark:text-white">{t("tracking.register.done")}</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{t("tracking.register.codeHint")}</p>

        <div className="mt-6 inline-flex max-w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-600 px-6 py-5 sm:px-12">
          <span className="text-xs font-semibold uppercase tracking-widest text-gray-500 dark:text-gray-400">
            {t("tracking.register.codeLabel")}
          </span>
          <span className="font-mono text-3xl sm:text-4xl font-bold tracking-wider text-gray-900 dark:text-white break-all">
            {created.code}
          </span>
          {name && <span className="text-sm text-gray-600 dark:text-gray-400 break-words">{name}</span>}
          <CopyButton value={created.code}>
            {({ copied, copy }) => (
              <Button
                variant="default"
                size="xs"
                mt={4}
                onClick={copy}
                leftSection={
                  <span className="material-symbols-outlined text-base" aria-hidden="true">
                    {copied ? "check" : "content_copy"}
                  </span>
                }
              >
                {copied ? t("tracking.copied") : t("tracking.copyCode")}
              </Button>
            )}
          </CopyButton>
        </div>

        <div className="mt-8 flex flex-col-reverse sm:flex-row justify-center gap-2">
          <Button variant="default" onClick={restart}>
            {t("tracking.register.another")}
          </Button>
          <Button
            variant="default"
            onClick={() => setLabelling(true)}
            leftSection={
              <span className="material-symbols-outlined text-base" aria-hidden="true">
                print
              </span>
            }
          >
            {t("tracking.register.printLabel")}
          </Button>
          <Button
            component={Link}
            to={`/app/tracking/devices/${created.code}`}
            rightSection={
              <span className="material-symbols-outlined text-base" aria-hidden="true">
                arrow_forward
              </span>
            }
          >
            {t("tracking.register.viewDevice")}
          </Button>
        </div>
        {labelling && (
          <DeviceLabel
            code={created.code}
            brand={created.model?.brand ?? null}
            model={created.model?.name ?? null}
            passportPublic={created.passportPublic}
            onClose={() => setLabelling(false)}
          />
        )}
      </section>,
    );
  }

  // Complete: what one knows of it, all optional.
  if (identified) {
    const model = "model" in identified ? identified.model : null;
    const title =
      "model" in identified
        ? `${identified.model.brand} ${identified.model.name}`
        : `${identified.typed.brand} ${identified.typed.name}`;
    return frame(
      <section className={`${CARD} overflow-hidden`}>
        <div className="p-4 sm:p-6 space-y-6">
          <div className="flex items-center gap-3 sm:gap-4 rounded-xl border border-gray-200 dark:border-gray-700 p-3">
            <DevicePicture model={model} className="w-14 h-14" />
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
          <div>
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("tracking.register.completeTitle")}</h2>
            <p className="text-sm text-gray-600 dark:text-gray-400">{t("tracking.register.completeHint")}</p>
          </div>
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
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-gray-200 dark:border-gray-700 px-4 py-3 sm:px-6">
          <Button variant="default" onClick={() => setIdentified(null)}>
            {t("tracking.back")}
          </Button>
          <Button loading={saving} onClick={register}>
            {t("tracking.register.submit")}
          </Button>
        </div>
      </section>,
    );
  }

  const methodTitle = (m: Method) => (
    <div className="flex items-center gap-3">
      <span className={TILE}>
        <span className="material-symbols-outlined text-2xl" aria-hidden="true">
          {METHODS.find((x) => x.method === m)?.icon}
        </span>
      </span>
      <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t(`tracking.register.methods.${m}`)}</h2>
    </div>
  );

  // Identify: by a photo, the catalogue, or by hand.
  return frame(
    <>
      <section className={`${CARD} p-4 sm:p-6 space-y-5`}>
        {method === null && (
          <>
            <div>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t("tracking.register.identify")}</h2>
              <p className="text-sm text-gray-600 dark:text-gray-400">{t("tracking.register.identifyHint")}</p>
            </div>
            <div className="space-y-3">
              {METHODS.map(({ method: m, icon }) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => (m === "manual" ? setManual({ brand: "", name: query }) : setMethod(m))}
                  className="group flex w-full items-center gap-4 rounded-xl border border-gray-200 dark:border-gray-700 p-4 text-left transition-colors duration-150 hover:border-customgreen-500 hover:bg-gray-50 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-customgreen-500"
                >
                  <span className={TILE}>
                    <span className="material-symbols-outlined text-2xl" aria-hidden="true">
                      {icon}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-gray-900 dark:text-white">
                      {t(`tracking.register.methods.${m}`)}
                    </span>
                    <span className="block text-sm text-gray-600 dark:text-gray-400">
                      {t(`tracking.register.methods.${m}Hint`)}
                    </span>
                  </span>
                  <span
                    className="material-symbols-outlined flex-shrink-0 text-gray-400 group-hover:text-customgreen-600 dark:text-gray-500"
                    aria-hidden="true"
                  >
                    chevron_right
                  </span>
                </button>
              ))}
            </div>
          </>
        )}

        {method === "photo" && (
          <>
            {methodTitle("photo")}
            <PhotoIdentification
              onDeviceSelected={(device, model) => pickModel(model, Number(device.device_id) || null)}
              onCreateNewDevice={(device) => setManual({ brand: device.brand ?? "", name: device.model ?? "" })}
              onRefineSearch={({ brand, model }) => {
                setQuery([brand, model].filter(Boolean).join(" "));
                setMethod("catalogue");
              }}
              guest={false}
              onBack={chooseAgain}
              onPhotoChange={setPhoto}
              showDetailsButton={false}
            />
          </>
        )}

        {method === "catalogue" && (
          <>
            {methodTitle("catalogue")}
            <CatalogueSearch initialQuery={query} onQueryChange={setQuery} onPick={(model) => pickModel(model)} />
            <div className="flex flex-wrap justify-between gap-2 pt-4 border-t border-gray-200 dark:border-gray-700">
              <Button
                variant="default"
                onClick={chooseAgain}
                leftSection={
                  <span className="material-symbols-outlined text-base" aria-hidden="true">
                    arrow_back
                  </span>
                }
              >
                {t("tracking.back")}
              </Button>
              <Button variant="subtle" onClick={() => setManual({ brand: "", name: query })}>
                {t("tracking.register.notFound")}
              </Button>
            </div>
          </>
        )}
      </section>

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
    </>,
  );
};

export default TrackingRegister;
