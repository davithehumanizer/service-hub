import type { Dispatch } from "@reduxjs/toolkit";
import { DeviceModel } from "../models/deviceModel";
import { deviceModelService } from "../services/deviceModelService";
import type { TrackedDevice } from "../services/trackingService";
import {
  nextStep,
  pickOwnedDevice,
  ProductCondition,
  setAllowNextStep,
  setDevice,
  setSearchSelectedModel,
} from "../stores/repairWorkflowSlice";

type OwnedDevice = Pick<
  TrackedDevice,
  "id" | "deviceId" | "visualCondition" | "usageIntensity" | "acquiredAt"
> & { model: DeviceModel };

/** The end of the wizard's age slider. */
const MAX_AGE = 15;
const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000;

/** "unknown" is the default of a device never described: still to be asked. */
const knownCondition = (owned: OwnedDevice): ProductCondition => {
  const age = owned.acquiredAt
    ? Math.floor((Date.now() - new Date(owned.acquiredAt).getTime()) / YEAR_MS)
    : undefined;
  return {
    estimatedAge: age === undefined ? undefined : Math.min(MAX_AGE, Math.max(0, age)),
    visualCondition: owned.visualCondition === "unknown" ? undefined : owned.visualCondition,
    usageIntensity: owned.usageIntensity === "unknown" ? undefined : owned.usageIntensity,
  };
};

/**
 * Picks one of the user's own devices in the wizard and moves on to its
 * issue, its known condition filled in: the journey goes into that device's
 * history once recorded (docs/device-tracking.md §6.15).
 */
export const pickOwnDevice = async (
  dispatch: Dispatch,
  owned: OwnedDevice,
) => {
  const device = await deviceModelService
    .deviceOf(owned.model, owned.deviceId)
    .catch(() => deviceModelService.modelAlone(owned.model));
  dispatch(setSearchSelectedModel(owned.model));
  // Before the device: another model forgets the one picked before.
  dispatch(setDevice(device));
  dispatch(pickOwnedDevice({ id: owned.id, condition: knownCondition(owned) }));
  dispatch(setAllowNextStep(true));
  dispatch(nextStep());
};
