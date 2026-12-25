import { type Request, type Response } from 'express';
import { type Logger } from '../../../utils/logging';
import { type APIInstance } from '../../api';

import {
  validateBrowseSettings
} from '../../../utils/BrowseSettingsPolicy.js';

import Basehandler from './BaseHandler.js';

export default class SettingsAPIRequestHandler extends Basehandler {
  name = 'SettingsAPIRequestHandler';

  #api: APIInstance;

  constructor(api: APIInstance, logger?: Logger | null) {
    super(logger);
    this.#api = api;
  }

  handleGetBrowseSettingsRequest(
    _req: Request,
    res: Response
  ) {
    res.json(this.#api.getBrowseSettings());
  }

  handleBrowseSettingOptionsRequest(
    _req: Request,
    res: Response
  ) {
    res.json(this.#api.getBrowseSettingOptions());
  }

  handleSaveBrowseSettingsRequest(
    req: Request,
    res: Response
  ) {
    if (!req.is('application/json')) {
      res.status(415).json({
        error: 'Unsupported content type'
      });
      return;
    }

    const settings = validateBrowseSettings(req.body);

    if (!settings) {
      res.status(400).json({
        error: 'Invalid browse settings'
      });
      return;
    }

    this.#api.saveBrowseSettings(settings);

    res.sendStatus(200);
  }
}
