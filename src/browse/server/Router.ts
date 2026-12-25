import express, { type Router } from 'express';
import path from 'path';
import CampaignAPIRequestHandler from './handler/CampaignAPIRequesthandler.js';
import { type DBInstance } from '../db/index.js';
import { type Logger } from '../../utils/logging/index.js';
import { type APIInstance } from '../api/index.js';
import ContentAPIRequestHandler from './handler/ContentAPIRequestHandler.js';
import MediaRequestHandler from './handler/MediaRequestHandler.js';
import SettingsAPIRequestHandler from './handler/SettingsAPIRequestHandler.js';
import MediaAPIRequestHandler from './handler/MediaAPIRequestHandler.js';
import AccountAPIRequestHandler from './handler/AccountAPIRequestHandler.js';
import DownloadJobsAPIRequestHandler from './handler/DownloadJobsAPIRequestHandler.js';
import type { AccountConnectionProvider } from '../auth/AccountConnectionProvider.js';
import type { DownloadJobManager } from '../jobs/DownloadJobManager.js';
import PatreonOAuthAPIRequestHandler from './handler/PatreonOAuthAPIRequestHandler.js';
import MemberArchiveImportAPIRequestHandler from './handler/MemberArchiveImportAPIRequestHandler.js';
import { MemberArchiveImportService } from '../import/MemberArchiveImportService.js';
import type { PatreonOAuthProvider } from '../auth/PatreonOAuthProvider.js';

interface RequestHandlers {
  campaignAPI: CampaignAPIRequestHandler;
  contentAPI: ContentAPIRequestHandler;
  media: MediaRequestHandler;
  settingsAPI: SettingsAPIRequestHandler;
  mediaAPI: MediaAPIRequestHandler;
  accountAPI: AccountAPIRequestHandler;
  downloadJobsAPI: DownloadJobsAPIRequestHandler;
  patreonOAuthAPI: PatreonOAuthAPIRequestHandler;
  memberImportAPI: MemberArchiveImportAPIRequestHandler;
}

class _Router {
  #handlers: RequestHandlers;
  #router: Router;

  constructor(handlers: RequestHandlers) {
    this.#handlers = handlers;
    this.#router = express.Router();
    this.initializeRoutes();
  }

  initializeRoutes() {
    this.#router.get([
      '/api/campaigns/:id/posts/filter_options',
      '/api/campaigns/:id/products/filter_options',
      '/api/campaigns/:id/media/filter_options'
    ], (req, res) => {
      const paramContentType = req.path.split('/')[4];
      const contentType =
        paramContentType === 'posts' ? 'post'
        : paramContentType === 'products' ? 'product'
        : 'media';
      switch (contentType) {
        case 'media':
          return this.#handlers.mediaAPI.handleFilterOptionsRequest(req, res, req.params.id);
        default:
          return this.#handlers.contentAPI.handleFilterOptionsRequest(req, res, req.params.id, contentType)
      }
    });

    this.#router.get([
      '/api/campaigns/:id/posts',
      '/api/campaigns/:id/products',
      '/api/campaigns/:id/media',
      '/api/campaigns/:id/content',
      '/api/campaigns/:id/collections',
      '/api/campaigns/:id/post_tags'
    ], (req, res) => {
      const paramContentType = req.path.split('/')[4];
      const contentType =
        paramContentType === 'posts' ? 'post'
        : paramContentType === 'products' ? 'product'
        : paramContentType === 'media' ? 'media'
        : paramContentType === 'collections' ? 'collections'
        : paramContentType === 'post_tags' ? 'post_tags'
        : undefined;
      switch (contentType) {
        case 'media':
          return this.#handlers.mediaAPI.handleListRequest(req, res, req.params.id);
        case 'collections':
          return this.#handlers.contentAPI.handleCollectionListRequest(req, res, req.params.id);
        case 'post_tags':
          return this.#handlers.contentAPI.handlePostTagListRequest(req, res, req.params.id);
        default:
          return this.#handlers.contentAPI.handleListRequest(req, res, req.params.id, contentType)
      }
    });

    this.#router.get('/api/collections/:id', (req, res) => {
      return this.#handlers.contentAPI.handleCollectionRequest(req, res, req.params.id);
    });

    this.#router.get('/api/campaigns/:id', (req, res) =>
      this.#handlers.campaignAPI.handleGetRequest(req, res, req.params.id)
    );

    this.#router.get('/api/campaigns', (req, res) =>
      this.#handlers.campaignAPI.handleListRequest(req, res)
    );

    this.#router.get('/api/posts/:id', (req, res) =>
      this.#handlers.contentAPI.handleGetRequest(req, res, 'post', req.params.id)
    );

    this.#router.get('/api/products/:id', (req, res) =>
      this.#handlers.contentAPI.handleGetRequest(req, res, 'product', req.params.id)
    );

    this.#router.get('/api/settings/browse/options', (req, res) =>
      this.#handlers.settingsAPI.handleBrowseSettingOptionsRequest(req, res)
    );

    this.#router.get('/api/settings/browse', (req, res) =>
      this.#handlers.settingsAPI.handleGetBrowseSettingsRequest(req, res)
    );

    this.#router.post('/api/settings/browse', (req, res) =>
      this.#handlers.settingsAPI.handleSaveBrowseSettingsRequest(req, res)
    );

    this.#router.get('/api/account', (req, res) =>
      this.#handlers.accountAPI.getStatus(req, res)
    );

    this.#router.post('/api/account/connect', (req, res) =>
      void this.#handlers.accountAPI.connect(req, res)
    );

    this.#router.get('/api/patreon-oauth/status', (req, res) =>
      this.#handlers.patreonOAuthAPI.status(req, res)
    );
    this.#router.get('/auth/patreon/start', (req, res) =>
      this.#handlers.patreonOAuthAPI.start(req, res)
    );
    this.#router.get('/auth/patreon/callback', (req, res) =>
      void this.#handlers.patreonOAuthAPI.callback(req, res)
    );
    this.#router.get('/auth/patreon/complete', (req, res) =>
      this.#handlers.patreonOAuthAPI.complete(req, res)
    );

    this.#router.get('/api/download-jobs', (req, res) =>
      this.#handlers.downloadJobsAPI.list(req, res)
    );
    this.#router.get('/api/download-jobs/storage', (req, res) =>
      this.#handlers.downloadJobsAPI.storageUsage(req, res)
    );

    this.#router.post('/api/download-jobs', (req, res) =>
      this.#handlers.downloadJobsAPI.submit(req, res)
    );

    this.#router.post('/api/download-jobs/:id/cancel', (req, res) =>
      this.#handlers.downloadJobsAPI.cancel(req, res)
    );

    this.#router.post('/api/download-jobs/:id/retry', (req, res) =>
      this.#handlers.downloadJobsAPI.retry(req, res)
    );

    this.#router.post('/api/member-imports', (req, res) =>
      this.#handlers.memberImportAPI.create(req, res)
    );
    this.#router.post('/api/member-imports/:id/file', (req, res) =>
      void this.#handlers.memberImportAPI.upload(req, res)
    );

    this.#router.get('/media/:id', (req, res) =>
      this.#handlers.media.handleMediaRequest(req, res, req.params.id)
    );

    this.#router.get(/(.*)/, (_req, res) => {
      res.sendFile(
        path.resolve(import.meta.dirname, '../web/index.html'),
        { dotfiles: 'allow' }
      )
    });
  }

  get router() {
    return this.#router;
  }
}

export function getRouter(
  db: DBInstance,
  api: APIInstance,
  dataDir: string,
  logger?: Logger | null,
  accountProvider?: AccountConnectionProvider,
  jobManager?: DownloadJobManager,
  patreonOAuthProvider?: PatreonOAuthProvider
) {
  if (!accountProvider || !jobManager || !patreonOAuthProvider) {
    throw new Error('Download workflow services are required');
  }
  return new _Router({
    campaignAPI: new CampaignAPIRequestHandler(api, logger),
    contentAPI: new ContentAPIRequestHandler(api, logger),
    media: new MediaRequestHandler(db, dataDir, logger),
    settingsAPI: new SettingsAPIRequestHandler(api, logger),
    mediaAPI: new MediaAPIRequestHandler(api, logger),
    accountAPI: new AccountAPIRequestHandler(accountProvider),
    downloadJobsAPI: new DownloadJobsAPIRequestHandler(jobManager, dataDir),
    patreonOAuthAPI: new PatreonOAuthAPIRequestHandler(patreonOAuthProvider),
    memberImportAPI: new MemberArchiveImportAPIRequestHandler(new MemberArchiveImportService(db, dataDir))
  }).router;
}
