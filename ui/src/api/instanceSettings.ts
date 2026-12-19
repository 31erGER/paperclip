import type {
  InstanceExperimentalSettingsWithManaged,
  InstanceGeneralSettings,
  InstanceSettings,
  PatchInstanceSettings,
  PatchInstanceGeneralSettings,
  PatchInstanceExperimentalSettings,
  RunQueuePauseStatus,
  UpdateRunQueuePause,
} from "@paperclipai/shared";
import { api, type RequestOptions } from "./client";

export const instanceSettingsApi = {
  get: () =>
    api.get<InstanceSettings>("/instance/settings"),
  update: (patch: PatchInstanceSettings) =>
    api.patch<InstanceSettings>("/instance/settings", patch),
  getGeneral: () =>
    api.get<InstanceGeneralSettings>("/instance/settings/general"),
  updateGeneral: (patch: PatchInstanceGeneralSettings) =>
    api.patch<InstanceGeneralSettings>("/instance/settings/general", patch),
  getExperimental: (options?: RequestOptions) =>
    api.get<InstanceExperimentalSettingsWithManaged>("/instance/settings/experimental", options),
  updateExperimental: (patch: PatchInstanceExperimentalSettings) =>
    api.patch<InstanceExperimentalSettingsWithManaged>("/instance/settings/experimental", patch),
  // fork 31erGER: instance-wide Run Queue pause status and control.
  getRunQueuePause: () =>
    api.get<RunQueuePauseStatus>("/instance/run-queue/pause"),
  updateRunQueuePause: (patch: UpdateRunQueuePause) =>
    api.patch<RunQueuePauseStatus>("/instance/run-queue/pause", patch),
};
