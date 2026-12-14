import type { Dispatch } from "@reduxjs/toolkit";
import { DeviceModel } from "../models/deviceModel";
import { deviceModelService } from "../services/deviceModelService";
import {
  nextStep,
  setAllowNextStep,
  setDevice,
  setSearchSelectedModel,
  setWizardOwnership,
} from "../stores/repairWorkflowSlice";

/**
 * Picks one of the user's own devices in the wizard and moves on to its
 * issue: the journey goes into that device's history once recorded
 * (docs/device-tracking.md §6.15).
 */
export const pickOwnDevice = async (
  dispatch: Dispatch,
  owned: { id: string; model: DeviceModel; deviceId: number | null },
) => {
  const device = await deviceModelService
    .deviceOf(owned.model, owned.deviceId)
    .catch(() => deviceModelService.modelAlone(owned.model));
  dispatch(setSearchSelectedModel(owned.model));
  // Before the device: another model forgets the one picked before.
  dispatch(setDevice(device));
  dispatch(setWizardOwnership(owned.id));
  dispatch(setAllowNextStep(true));
  dispatch(nextStep());
};
