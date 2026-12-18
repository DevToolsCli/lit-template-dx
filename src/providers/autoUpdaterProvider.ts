import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import {
  LATEST_RELEASE_API_URL,
  PAGES_FALLBACK_VSIX_URL,
  type ReleaseUpdateInfo,
  compareSemver,
  isValidVsixBuffer,
  parseLatestReleasePayload,
  shouldRunBackgroundUpdateCheck,
} from '../core/autoUpdaterCore.ts';

const LAST_CHECK_KEY = 'litTemplateDx.updater.lastCheckedMs';
const SKIPPED_VERSION_KEY = 'litTemplateDx.updater.skippedVersion';
const PENDING_RELOAD_VERSION_KEY = 'litTemplateDx.updater.pendingReloadVersion';

function httpGetBuffer(
  url: string,
  userAgent: string,
  accept: string,
  timeoutMs = 15000,
  redirectsLeft = 5
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const client = parsed.protocol === 'http:' ? http : https;
    const req = client.get(
      parsed,
      {
        headers: {
          'User-Agent': userAgent,
          Accept: accept,
          'Cache-Control': 'no-cache',
        },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error('Demasiadas redirecciones al descargar actualización.'));
            return;
          }
          const nextUrl = new URL(res.headers.location, parsed).toString();
          void httpGetBuffer(nextUrl, userAgent, accept, timeoutMs, redirectsLeft - 1)
            .then(resolve)
            .catch(reject);
          return;
        }

        if (status < 200 || status >= 300) {
          res.resume();
          reject(new Error(`HTTP ${status} al consultar ${parsed.hostname}`));
          return;
        }

        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Tiempo de espera agotado al consultar actualizaciones.'));
    });
    req.on('error', reject);
  });
}

export class LitAutoUpdater implements vscode.Disposable {
  private startupTimer: ReturnType<typeof setTimeout> | null = null;
  private isChecking = false;

  constructor(private readonly context: vscode.ExtensionContext) {}

  private getCurrentVersion(): string {
    const pkg = this.context.extension?.packageJSON as { version?: string } | undefined;
    return typeof pkg?.version === 'string' ? pkg.version : '0.0.0';
  }

  private getUserAgent(): string {
    return `lit-template-dx/${this.getCurrentVersion()}`;
  }

  /**
   * Schedules a lightweight, non-blocking background update check shortly after activation.
   */
  public scheduleStartupCheck(): void {
    const mode = vscode.workspace
      .getConfiguration('litTemplateDx')
      .get<'auto' | 'notify' | 'off'>('autoUpdate', 'auto');
    if (mode === 'off') return;

    const lastChecked = this.context.globalState.get<number>(LAST_CHECK_KEY);
    if (!shouldRunBackgroundUpdateCheck(lastChecked, Date.now(), 12)) {
      return;
    }

    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      void this.checkForUpdates(false);
    }, 4500);
    this.startupTimer.unref?.();
  }

  private async fetchLatestRelease(): Promise<ReleaseUpdateInfo> {
    const buf = await httpGetBuffer(
      LATEST_RELEASE_API_URL,
      this.getUserAgent(),
      'application/vnd.github+json',
      10000
    );
    const parsed = parseLatestReleasePayload(JSON.parse(buf.toString('utf8')));
    if (!parsed) {
      throw new Error('No se pudo leer la información del último release en GitHub.');
    }
    return parsed;
  }

  private async downloadAndInstallVsix(release: ReleaseUpdateInfo): Promise<void> {
    const ua = this.getUserAgent();
    let vsixBuf: Buffer;
    try {
      vsixBuf = await httpGetBuffer(release.vsixUrl, ua, 'application/octet-stream', 30000);
    } catch {
      vsixBuf = await httpGetBuffer(
        `${PAGES_FALLBACK_VSIX_URL}?t=${Date.now()}`,
        ua,
        'application/octet-stream',
        30000
      );
    }

    if (!isValidVsixBuffer(vsixBuf)) {
      throw new Error('El paquete .vsix descargado no es válido.');
    }

    const tmpVsix = path.join(os.tmpdir(), `lit-template-dx-${release.version}-${Date.now()}.vsix`);
    fs.writeFileSync(tmpVsix, vsixBuf);

    try {
      await vscode.commands.executeCommand(
        'workbench.extensions.installExtension',
        vscode.Uri.file(tmpVsix)
      );
      await this.context.globalState.update(PENDING_RELOAD_VERSION_KEY, release.version);
    } finally {
      try {
        if (fs.existsSync(tmpVsix)) fs.unlinkSync(tmpVsix);
      } catch {
        // Ignore cleanup failure
      }
    }
  }

  private async promptReload(release: ReleaseUpdateInfo): Promise<void> {
    const choice = await vscode.window.showInformationMessage(
      `Lit Template DX se actualizó a v${release.version}. Recarga la ventana para activar la nueva versión.`,
      'Recargar ahora',
      'Ver novedades'
    );
    if (choice === 'Recargar ahora') {
      await vscode.commands.executeCommand('workbench.action.reloadWindow');
    } else if (choice === 'Ver novedades') {
      await vscode.env.openExternal(vscode.Uri.parse(release.releaseUrl));
    }
  }

  /**
   * Checks GitHub Releases for a newer version.
   * - `manual = false`: respects `litTemplateDx.autoUpdate` (`auto` / `notify` / `off`), skipped version, and silent failure.
   * - `manual = true`: always runs with progress indicator and clear feedback to the user.
   */
  public async checkForUpdates(manual: boolean): Promise<void> {
    if (this.isChecking) {
      if (manual) {
        vscode.window.showInformationMessage('Lit Template DX: Ya hay una búsqueda de actualizaciones en curso.');
      }
      return;
    }

    this.isChecking = true;
    const currentVersion = this.getCurrentVersion();
    const mode = vscode.workspace
      .getConfiguration('litTemplateDx')
      .get<'auto' | 'notify' | 'off'>('autoUpdate', 'auto');

    try {
      const release = manual
        ? await vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Notification,
              title: 'Lit Template DX: Buscando actualizaciones…',
              cancellable: false,
            },
            () => this.fetchLatestRelease()
          )
        : await this.fetchLatestRelease();

      await this.context.globalState.update(LAST_CHECK_KEY, Date.now());

      if (compareSemver(release.version, currentVersion) <= 0) {
        if (manual) {
          vscode.window.showInformationMessage(
            `Lit Template DX está actualizado (v${currentVersion}).`
          );
        }
        return;
      }

      if (!manual) {
        const skipped = this.context.globalState.get<string>(SKIPPED_VERSION_KEY);
        const pendingReload = this.context.globalState.get<string>(PENDING_RELOAD_VERSION_KEY);
        if (skipped === release.version || pendingReload === release.version) {
          return;
        }
      }

      if (manual || mode === 'auto') {
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: `Lit Template DX: Instalando actualización v${release.version}…`,
            cancellable: false,
          },
          () => this.downloadAndInstallVsix(release)
        );
        await this.promptReload(release);
        return;
      }

      if (mode === 'notify') {
        const choice = await vscode.window.showInformationMessage(
          `Hay una nueva versión de Lit Template DX disponible: v${release.version} (actual: v${currentVersion}).`,
          'Actualizar ahora',
          'Ver novedades',
          'Omitir esta versión'
        );
        if (choice === 'Actualizar ahora') {
          await vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Notification,
              title: `Lit Template DX: Instalando actualización v${release.version}…`,
              cancellable: false,
            },
            () => this.downloadAndInstallVsix(release)
          );
          await this.promptReload(release);
        } else if (choice === 'Ver novedades') {
          await vscode.env.openExternal(vscode.Uri.parse(release.releaseUrl));
        } else if (choice === 'Omitir esta versión') {
          await this.context.globalState.update(SKIPPED_VERSION_KEY, release.version);
        }
      }
    } catch (err) {
      if (manual) {
        const msg = err instanceof Error ? err.message : String(err);
        vscode.window.showWarningMessage(
          `Lit Template DX: No se pudo comprobar actualizaciones (${msg}).`
        );
      }
    } finally {
      this.isChecking = false;
    }
  }

  public dispose(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
  }
}
