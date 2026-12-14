import React, { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { RootState } from "../../../../stores/globalStore";
import { TrackedDevice, trackingService } from "../../../../services/trackingService";
import { modelName } from "../../../Tracking/trackingLabels";

/** A page size the list accepts (10, 25, 50); the others are a search away. */
const SHOWN = 10;

/**
 * The signed-in user's own active devices, to start the journey from one: it
 * then goes into that device's history (docs/device-tracking.md §6.15).
 * Nothing for a guest, nor when a repairer helps a customer.
 */
const MyDevicesPicker: React.FC<{
  onPick: (device: TrackedDevice) => void;
}> = ({ onPick }) => {
  const { t } = useTranslation();
  const user = useSelector((state: RootState) => state.auth.user);
  const repairer = useSelector(
    (state: RootState) => state.repairWorkflow.repairContext === "repairer",
  );
  const [mine, setMine] = useState<TrackedDevice[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user || repairer) return;
    let current = true;
    trackingService
      .list({ space: "personal", active: true, limit: SHOWN })
      // A model gone from the catalogue gives the wizard nothing to go on.
      .then((page) => current && setMine(page.items.filter((d) => d.model)))
      // A role without tracking simply has nothing to offer here.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [user, repairer]);

  if (!user || repairer || mine.length === 0) return null;

  return (
    <div className="max-w-4xl mx-auto mb-6">
      <p className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-2">
        {t("wizard.deviceSearch.myDevices")}
      </p>
      <div className="flex flex-wrap gap-2">
        {mine.map((device) => (
          <button
            key={device.id}
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              onPick(device);
            }}
            className="flex items-center gap-2 max-w-full rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 hover:border-customgreen-500 px-3 py-2 text-left disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-base text-customgreen-600 dark:text-customgreen-400" aria-hidden="true">
              devices
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-gray-800 dark:text-gray-100 truncate">
                {device.nickname || modelName(device)}
              </span>
              {device.nickname && (
                <span className="block text-xs text-gray-500 dark:text-gray-400 truncate">
                  {modelName(device)}
                </span>
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};

export default MyDevicesPicker;
