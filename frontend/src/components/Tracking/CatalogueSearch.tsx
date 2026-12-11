import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader, Text, TextInput, UnstyledButton } from "@mantine/core";
import { DeviceModel } from "../../models/deviceModel";
import { deviceModelService } from "../../services/deviceModelService";
import DevicePicture from "./DevicePicture";

const DEBOUNCE_MS = 400;
const SHOWN = 10;

type Props = {
  initialQuery?: string;
  /** What is typed, for a device not found to start from. */
  onQueryChange?: (query: string) => void;
  onPick: (model: DeviceModel) => void;
};

/** A model of the catalogue, searched by brand and name. */
const CatalogueSearch = ({ initialQuery = "", onQueryChange, onPick }: Props) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState(initialQuery);
  const [models, setModels] = useState<DeviceModel[] | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const search = query.trim();
    if (search.length < 2) {
      setModels(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      deviceModelService
        .search({ search, limit: SHOWN, signal: controller.signal })
        .then((page) => setModels(page.data))
        .catch(() => !controller.signal.aborted && setModels([]))
        .finally(() => !controller.signal.aborted && setLoading(false));
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return (
    <div className="space-y-3">
      <TextInput
        label={t("tracking.register.searchLabel")}
        placeholder={t("tracking.register.searchPlaceholder")}
        value={query}
        onChange={(e) => {
          setQuery(e.currentTarget.value);
          onQueryChange?.(e.currentTarget.value);
        }}
        rightSection={loading ? <Loader size="xs" /> : null}
        autoFocus
      />
      {models !== null && models.length === 0 && !loading && (
        <Text size="sm" c="dimmed">
          {t("tracking.register.noModel")}
        </Text>
      )}
      <div className="space-y-2">
        {models?.map((model) => (
          <UnstyledButton
            key={model.id}
            onClick={() => onPick(model)}
            className="w-full flex items-center gap-3 rounded-xl border border-gray-200 dark:border-gray-700 p-2 hover:bg-gray-50 dark:hover:bg-gray-700"
          >
            <DevicePicture model={model} className="w-12 h-12" />
            <div className="min-w-0">
              <p className="font-medium text-gray-900 dark:text-white break-words">
                {model.brand} {model.name}
              </p>
              {model.categories[0] && (
                <p className="text-xs text-gray-500 dark:text-gray-400">{model.categories[0].name}</p>
              )}
            </div>
          </UnstyledButton>
        ))}
      </div>
    </div>
  );
};

export default CatalogueSearch;
