import { type APIConstructor } from ".";
import {
  type BrowseSettingOptions,
  type BrowseSettings
} from "../types/Settings.js";

import {
  getDefaultBrowseSettings,
  getBrowseSettingOptions,
  normalizeStoredBrowseSettings,
  validateBrowseSettings
} from "../../utils/BrowseSettingsPolicy.js";

const BROWSE_SETTINGS_ENV_KEY = 'browse_settings';

export function SettingsAPIMixin<TBase extends APIConstructor>(
  Base: TBase
) {
  return class SettingsAPI extends Base {
    getBrowseSettings(): BrowseSettings {
      let settings: unknown;

      try {
        settings = this.db.getEnvValue<unknown>(
          BROWSE_SETTINGS_ENV_KEY
        );
      }
      catch (error) {
        if (!(error instanceof SyntaxError)) {
          throw error;
        }

        this.log(
          'warn',
          'Invalid stored browse settings; using defaults'
        );

        return getDefaultBrowseSettings();
      }

      return normalizeStoredBrowseSettings(settings);
    }

    saveBrowseSettings(settings: unknown) {
      const validated = validateBrowseSettings(settings);

      if (!validated) {
        throw new Error('Invalid browse settings');
      }

      return this.db.saveEnvValue(
        BROWSE_SETTINGS_ENV_KEY,
        validated
      );
    }

    getBrowseSettingOptions(): BrowseSettingOptions {
      return getBrowseSettingOptions();
    }
  }
}
