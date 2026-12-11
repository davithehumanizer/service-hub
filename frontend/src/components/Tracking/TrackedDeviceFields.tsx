import { useTranslation } from "react-i18next";
import { Select, TextInput } from "@mantine/core";
import { DeviceModel, DeviceModelVariant } from "../../models/deviceModel";
import { UsageIntensity, VisualCondition } from "../../stores/repairWorkflowSlice";
import VariantConfigurator from "../Devices/VariantConfigurator";
import MonthYearSelect from "./MonthYearSelect";
import { USAGE_KEYS, VISUAL_KEYS } from "./trackingLabels";

export type TrackedDeviceValues = {
  nickname: string;
  serialNumber: string;
  /** "2023-06", or null when unknown. */
  acquired: string | null;
  visualCondition: VisualCondition;
  usageIntensity: UsageIntensity;
  /** The variant chosen; its id alone when it comes from elsewhere, a photo. */
  variantId: number | null;
  variant: DeviceModelVariant | null;
};

type Props = {
  model: DeviceModel | null;
  values: TrackedDeviceValues;
  onChange: (changes: Partial<TrackedDeviceValues>) => void;
};

/** What one says of a device of one's own, all of it optional. */
const TrackedDeviceFields = ({ model, values, onChange }: Props) => {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <TextInput
        label={t("personalDevices.nickname")}
        description={t("personalDevices.nicknameHint")}
        value={values.nickname}
        maxLength={100}
        onChange={(e) => onChange({ nickname: e.currentTarget.value })}
      />
      <TextInput
        label={t("tracking.fields.serialNumber")}
        value={values.serialNumber}
        maxLength={100}
        onChange={(e) => onChange({ serialNumber: e.currentTarget.value })}
      />
      <MonthYearSelect
        label={t("tracking.fields.acquiredAt")}
        value={values.acquired}
        onChange={(acquired) => onChange({ acquired })}
        optional
      />
      <Select
        label={t("personalDevices.visualCondition")}
        data={(Object.keys(VISUAL_KEYS) as VisualCondition[]).map((value) => ({
          value,
          label: t(VISUAL_KEYS[value]),
        }))}
        value={values.visualCondition}
        onChange={(value) => value && onChange({ visualCondition: value as VisualCondition })}
        allowDeselect={false}
      />
      <Select
        label={t("personalDevices.usageIntensity")}
        data={(Object.keys(USAGE_KEYS) as UsageIntensity[]).map((value) => ({
          value,
          label: t(USAGE_KEYS[value]),
        }))}
        value={values.usageIntensity}
        onChange={(value) => value && onChange({ usageIntensity: value as UsageIntensity })}
        allowDeselect={false}
      />
      {model && model.variant_count >= 2 && (
        <div className="space-y-2">
          <div>
            <p className="text-sm font-medium text-gray-800 dark:text-gray-200">{t("modelDetails.chooseVariant")}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">{t("personalDevices.variantHelp")}</p>
          </div>
          <VariantConfigurator
            modelId={model.id}
            modelBrand={model.brand}
            modelName={model.name}
            variantCount={model.variant_count}
            chosenId={values.variantId}
            chosen={values.variant}
            onChoose={(variant) => onChange({ variant, variantId: variant?.device_id ?? null })}
          />
        </div>
      )}
    </div>
  );
};

export default TrackedDeviceFields;
