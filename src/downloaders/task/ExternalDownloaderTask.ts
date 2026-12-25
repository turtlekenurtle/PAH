import { type ChildProcess } from 'child_process';
import { type PostEmbed } from '../../entities/Post.js';
import Formatter from '../../utils/Formatter.js';
import URLHelper from '../../utils/URLHelper.js';
import {type LogLevel} from '../../utils/logging/Logger.js';
import type Logger from '../../utils/logging/Logger.js';
import { type EmbedDownloader } from '../DownloaderOptions.js';
import DownloadTask, { type DownloadTaskCallbacks, type DownloadTaskParams } from './DownloadTask.js';
import spawn from '@patrickkfkan/cross-spawn';
import split from 'argv-split'; // Switched from 'string-argv' which does not split nested quotes properly
import { type DownloaderConfig } from '../Downloader.js';
import fs from 'fs';
import { fileTypeFromFile } from 'file-type';
import path from 'path';

export interface ExternalDownloaderTaskParams extends DownloadTaskParams {
  name: string;
  destDir: string;
  exec: {
    command: string;
    args: string[];
  };
}

export default class ExternalDownloaderTask extends DownloadTask {

  protected name: string;

  #destDir: string;
  #exec: ExternalDownloaderTaskParams['exec'];
  #proc: ChildProcess | null;
  #abortController: AbortController | null;
  #abortingCallback: (() => void) | null;

  constructor(params: ExternalDownloaderTaskParams) {
    super(params);
    this.#destDir = params.destDir;
    this.#exec = params.exec;
    this.#abortController = null;
    this.#abortingCallback = null;
    this.#proc = null;
    this.name = params.name;
  }

  protected resolveDestPath() {
    return Promise.resolve('(not applicable)');
  }  

  protected doStart() {
    return new Promise<void>((resolve) => {

      if (this.status === 'aborted') {
        resolve();
        return;
      }

      try {
        this.#abortController = new AbortController();

        if (this.dryRun) {
          this.notifyStart();
          this.log('debug', 'External downloader skipped (dry run)');
          this.notifyComplete();
          resolve();
          return;
        }

        this.log('debug', 'Starting external downloader');
        const proc = spawn(this.#exec.command, this.#exec.args);
        this.log('debug', `[pid: ${proc.pid}] External downloader started`);
        let resolved = false;
        let lastErrMsg: string | null = null;

        proc.stdout?.on('data', () => undefined);

        proc.stderr?.on('data', (data) => {
          lastErrMsg = data;
        });

        proc.on('error', (err) => {
          resolved = true;
          if (this.#abortingCallback) {
            this.#abortingCallback();
            return;
          }
          this.notifyError(err);
          resolve();
        });

        proc.on('exit', (code, signal) => {
          if (resolved) {
            return;
          }
          resolved = true;
          if (this.#abortingCallback) {
            this.log('debug', `[pid: ${proc.pid}] Process exit due to abort`);
            this.#abortingCallback();
            return;
          }
          const signalStr = signal !== null ? `; signal: ${signal}` : '';
          this.log('debug', `[pid: ${proc.pid}] Process exit (code: ${code}${signalStr})`);
          if (code === 0) {
            void this.#findAndSetDownloaded().then(() => {
              this.notifyComplete();
              resolve();
            });
            return;
          }
          else {
            const e = lastErrMsg ? `. Last captured error message: ${lastErrMsg}` : '';
            this.notifyError(`Process failed with exit code ${code} (pid: ${proc.pid})${e}`);
          }
          resolve();
        });

        this.#proc = proc;
        this.notifyStart();

        this.#abortController.signal.onabort = () => {
          if (proc.pid) {
            proc.kill('SIGKILL');
          }
          else if (this.#abortingCallback) {
            this.#abortingCallback();
            resolve();
          }
        };
      }
      catch (error: any) {
        if (this.#abortingCallback) {
          this.#abortingCallback();
          return;
        }
        this.notifyError(error);
        resolve();
      }
    })
      .finally(() => {
        if (this.#proc) {
          this.#proc.removeAllListeners();
          this.#proc.stdout?.removeAllListeners();
          this.#proc.stderr?.removeAllListeners();
          this.#proc = null;
        }
        this.#abortController = null;
      });
  }

  protected async doAbort() {
    return new Promise<void>((resolve) => {
      if (this.#abortController) {
        this.#abortingCallback = () => {
          this.#abortingCallback = null;
          this.notifyAbort();
          resolve();
        };
        this.#abortController.abort();
      }
      else {
        resolve();
      }
    });
  }

  protected async doDestroy() {
    this.#proc?.removeAllListeners();
    this.#proc = null;
    return Promise.resolve();
  }

  protected doGetProgress() {
    return undefined;
  }

  async #findAndSetDownloaded() {
    if (!fs.existsSync(this.#destDir)) {
      return null;
    }
    try {
      this.log('debug', `Find video files in "${this.#destDir}"`);
      const files = fs.readdirSync(this.#destDir)
        .reduce<{ path: string; modified: number; }[]>((result, file) => {
          const filePath = path.resolve(this.#destDir, file);
          const stats = fs.statSync(filePath);
          if (stats.isFile()) {
            result.push({
              path: filePath,
              modified: stats.mtime.getTime()
            });
          }
          return result;
        }, [])
        .sort((f1, f2) => f2.modified - f1.modified);
      
      for (const file of files) {
        const filePath = file.path;
        const fileType = await fileTypeFromFile(filePath);
        if (fileType?.mime.startsWith('video/')) {
          this.log('debug', `Found video file "${filePath}"`);
          await this.setDownloaded(filePath);
          return;
        }
      }
      this.log('debug', `No video file found in "${this.#destDir}"`);
    }
    catch (error) {
      this.log('warn', `Error finding files in "${this.#destDir}":`, error);
    }
  }

  static fromEmbedDownloader(
    config: DownloaderConfig<any>,
    dl: EmbedDownloader,
    embed: PostEmbed,
    destDir: string,
    callbacks: DownloadTaskCallbacks | null,
    logger: Logger | null | undefined
  ) {
    if (!embed.url) {
      return null;
    }
    const originator = `embed.downloader.${embed.provider}`;
    const __log = (level: LogLevel, ...message: any[]) => {
      logger?.log({
        level,
        originator,
        message
      });
    };
    if (!URLHelper.validateURL(embed.url)) {
      __log('warn', `Could not create task: invalid URL "${embed.url}"`);
      return null;
    }
    const dict = {
      'post.id': embed.postId,
      'post.url': embed.postURL,
      'embed.provider': embed.provider,
      'embed.provider.url': embed.providerURL,
      'embed.url': embed.url,
      'embed.subject': embed.subject,
      'embed.html': embed.html,
      'dest.dir': destDir
    };

    if (/\{cookie\}/i.test(dl.exec)) {
      __log('warn', 'Security policy: cookie interpolation blocked');
      return null;
    }
    const args = split(dl.exec);
    const cmd = args.shift();
    if (!cmd) {
      __log('warn', 'Could not create task: no command specified');
      return null;
    }
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      const interpolated = Formatter.format(arg, dict).result.trim();
      if (!interpolated) {
        __log('warn', `Could not create task: got empty string for command arg '${arg}'`);
        return null;
      }
      args[i] = interpolated;
    }

    return new ExternalDownloaderTask({
      downloadType: 'main',
      name: originator,
      destDir,
      exec: {
        command: cmd,
        args
      },
      config,
      callbacks,
      logger,
      src: embed.url,
      srcEntity: embed
    });
  }
}
