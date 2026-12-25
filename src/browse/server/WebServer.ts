import {
  ArchiveSearchPolicyError
} from '../../utils/ArchiveSearchPolicy.js';
import express, {
  type ErrorRequestHandler
} from 'express';

import {
  PaginationPolicyError
} from '../../utils/PaginationPolicy.js';
import path from 'path';
import fs from 'fs';
import DB, { type DBInstance } from '../db/index.js';
import { type Server } from 'http';
import getPort from 'get-port';
import { type Logger } from '../../utils/logging/index.js';
import { getRouter } from './Router.js';
import API from '../api/index.js';
import type { AccountConnectionProvider } from '../auth/AccountConnectionProvider.js';
import { createPatreonAccountConnection } from '../auth/PatreonAccountConnection.js';
import {
  DownloadJobManager
} from '../jobs/DownloadJobManager.js';
import { createDownloaderJobExecutor } from '../jobs/DownloaderJobExecutor.js';
import { DownloadJobStore } from '../jobs/DownloadJobStore.js';
import {
  PatreonOAuthProvider,
  readPatreonOAuthClientCredentials
} from '../auth/PatreonOAuthProvider.js';

import {
  createBrowserSecurityMiddleware
} from './BrowserSecurityMiddleware.js';

export const DEFAULT_WEB_SERVER_PORT = 3000;

export type WebServerStartDiagnosticCode =
  | 'archive_directory_missing'
  | 'archive_path_unsafe'
  | 'archive_database_initialization_failed'
  | 'oauth_callback_port_mismatch'
  | 'web_server_bind_failed'
  | 'web_server_start_failed';

export class WebServerStartError extends Error {
  constructor(readonly diagnosticCode: WebServerStartDiagnosticCode) {
    super(diagnosticCode);
    this.name = 'WebServerStartError';
  }
}

export function webServerStartDiagnosticCode(error: unknown): WebServerStartDiagnosticCode {
  return error instanceof WebServerStartError ? error.diagnosticCode : 'web_server_start_failed';
}

export function prepareArchiveDatabasePath(dataDir: string): string {
  const root = path.resolve(dataDir);
  let rootInfo: fs.Stats;
  try {
    if (fs.realpathSync(root) !== root) throw new WebServerStartError('archive_path_unsafe');
    rootInfo = fs.lstatSync(root);
  }
  catch (error) {
    if (error instanceof WebServerStartError) throw error;
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new WebServerStartError('archive_directory_missing');
    throw new WebServerStartError('archive_path_unsafe');
  }
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new WebServerStartError('archive_path_unsafe');

  const dbDirectory = path.join(root, '.patreon-dl');
  try { fs.mkdirSync(dbDirectory, { mode: 0o700 }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw new WebServerStartError('archive_database_initialization_failed');
  }
  try {
    const directoryInfo = fs.lstatSync(dbDirectory);
    if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) throw new WebServerStartError('archive_path_unsafe');
    const dbFile = path.join(dbDirectory, 'db.sqlite');
    try {
      const dbInfo = fs.lstatSync(dbFile);
      if (!dbInfo.isFile() || dbInfo.isSymbolicLink() || dbInfo.nlink !== 1) throw new WebServerStartError('archive_path_unsafe');
    }
    catch (error) {
      if (error instanceof WebServerStartError) throw error;
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new WebServerStartError('archive_database_initialization_failed');
    }
    return dbFile;
  }
  catch (error) {
    if (error instanceof WebServerStartError) throw error;
    throw new WebServerStartError('archive_database_initialization_failed');
  }
}

export async function initializeArchiveDatabase(dataDir: string, logger?: Logger | null) {
  const dbFile = prepareArchiveDatabasePath(dataDir);
  try {
    return { dbFile, db: await DB.getInstance(dbFile, false, logger) };
  }
  catch {
    throw new WebServerStartError('archive_database_initialization_failed');
  }
}

export interface WebServerConfig {
  dataDir?: string;
  port?: number | null;
  bindAddress?: string;
  logger?: Logger | null;
  accountProvider?: AccountConnectionProvider;
  downloadJobManager?: DownloadJobManager;
  patreonOAuthProvider?: PatreonOAuthProvider;
  externalOrigin?: string;
}

export class WebServer {
  name = 'WebServer';

  #config: WebServerConfig;
  #app: express.Express;
  #server: Server | null;
  #status: 'stopped' | 'started';
  #port: number | null;

  #db: DBInstance | null;
  #accountProvider: AccountConnectionProvider;
  #downloadJobManager: DownloadJobManager;
  #patreonOAuthProvider: PatreonOAuthProvider;

  constructor(config: WebServerConfig) {
    this.#config = config;
    this.#app = express();

    this.#app.disable('x-powered-by');
    this.#app.set('trust proxy', false);
    this.#server = null;
    this.#status = 'stopped';
    this.#port = config.port || null;
    this.#db = null;
    this.#accountProvider = config.accountProvider || createPatreonAccountConnection();
    this.#patreonOAuthProvider = config.patreonOAuthProvider || new PatreonOAuthProvider({
      credentials: readPatreonOAuthClientCredentials(process.env.PAH_PATREON_OAUTH_CLIENT_FILE)
    });
    this.#downloadJobManager = config.downloadJobManager || new DownloadJobManager({
      executor: createDownloaderJobExecutor(
        config.dataDir || process.cwd(),
        this.#accountProvider
      )
    });
  }

  async start() {
    if (this.#status === 'started') {
      return;
    }

    try {
      await this.#start();
    }
    catch (error) {
      const diagnosticCode = webServerStartDiagnosticCode(error);
      await this.#cleanupFailedStart();
      throw new WebServerStartError(diagnosticCode);
    }
  }

  async #start() {

    const dataDir = this.#config.dataDir || process.cwd();
    const { dbFile, db } = await initializeArchiveDatabase(dataDir, this.#config.logger);
    this.#downloadJobManager.attachStore(new DownloadJobStore(dbFile));
    this.#downloadJobManager.start();
    const api = API.getInstance(db, this.#config.logger);
    const router = getRouter(
      db,
      api,
      dataDir,
      this.#config.logger,
      this.#accountProvider,
      this.#downloadJobManager,
      this.#patreonOAuthProvider
    );

    this.#app.use(
      createBrowserSecurityMiddleware(
        this.#config.externalOrigin
      )
    );

    this.#app.use(express.json());
    this.#app.use(express.urlencoded({ extended: true }));
    this.#app.use('/assets', express.static(path.resolve(import.meta.dirname, '../web/assets')));
    this.#app.use('/themes', express.static(path.resolve(import.meta.dirname, '../web/themes')));
    this.#app.use('/images', express.static(path.resolve(import.meta.dirname, '../web/images')));
    this.#app.use(router);

    const handleRequestError: ErrorRequestHandler = (
      error,
      _req,
      res,
      next
    ) => {
      if (res.headersSent) {
        next(error);
        return;
      }

      if (error instanceof ArchiveSearchPolicyError) {
        res.status(400).json({
          error: 'Invalid search parameters'
        });
        return;
      }

      if (error instanceof PaginationPolicyError) {
        res.status(400).json({
          error: 'Invalid pagination parameters'
        });
        return;
      }

      if (error?.type === 'entity.parse.failed') {
        res.status(400).json({
          error: 'Invalid request body'
        });
        return;
      }

      if (error?.type === 'entity.too.large') {
        res.status(413).json({
          error: 'Request body too large'
        });
        return;
      }

      res.status(500).json({
        error: 'Internal server error'
      });
    };

    this.#app.use(handleRequestError);

    this.#db = db;
    const port = await this.#getPort();
    if (this.#patreonOAuthProvider.isConfigured() && port !== 3000) {
      throw new WebServerStartError('oauth_callback_port_mismatch');
    }
    this.#port = port;

    return new Promise<void>((resolve, reject) => {
      const bindAddress = this.#config.bindAddress ?? '127.0.0.1';
      // The default remains loopback. Container deployments may bind inside
      // their private network namespace and publish only on host loopback.
      if (bindAddress !== '127.0.0.1' && bindAddress !== '0.0.0.0') {
        reject(new WebServerStartError('web_server_bind_failed'));
        return;
      }
      this.#server = this.#app.listen(port, bindAddress);
      this.#server.once('error', () => reject(new WebServerStartError('web_server_bind_failed')));
      this.#server.once('listening', () => {
        this.#status = 'started';
        resolve();
      });
    });
  }

  async stop() {
    if (this.#status === 'stopped') {
      return;
    }
    this.#downloadJobManager.cancelAll();
    await this.#downloadJobManager.waitForIdle();
    if (this.#server) {
      await new Promise<void>((resolve, reject) => {
        this.#server?.close(error => error ? reject(error) : resolve());
      });
    }
    this.#server = null;
    this.#port = null;
    this.#status = 'stopped';
    this.#downloadJobManager.close();
    if (this.#db) {
      try {
        this.#db.close();
      }
      catch (error) {
        throw error instanceof Error ? error : Error(String(error));
      }
    }
  }

  async #cleanupFailedStart() {
    if (this.#server?.listening) {
      await new Promise<void>(resolve => this.#server?.close(() => resolve()));
    }
    this.#server = null;
    this.#port = null;
    this.#status = 'stopped';
    this.#downloadJobManager.close();
    if (this.#db) {
      try { this.#db.close(); }
      catch { /* A failed startup must not replace its fixed diagnostic code. */ }
      this.#db = null;
    }
  }

  #getPort() {
    if (typeof this.#config.port === 'number') {
      return this.#config.port;
    }
    return getPort({ port: DEFAULT_WEB_SERVER_PORT });
  }

  getConfig(): WebServerConfig {
    return {
      dataDir: this.#config.dataDir,
      logger: this.#config.logger,
      port: this.#port
    };
  }
}
