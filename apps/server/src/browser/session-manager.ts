import fs from 'node:fs';
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import type {
  AccountAuthState,
  AccountRecord,
  AccountRuntimeStatus,
  AccountWithRuntime,
} from '@stockbit-controller/shared';
import type { AccountsRepo } from '../db/repos/accounts-repo.js';
import type { NetworkObserver } from './network-observer.js';

interface ManagedSession {
  accountId: string;
  context: BrowserContext;
  page: Page;
}

const AUTH_OR_CHALLENGE_URL = /login|auth|signin|captcha|challenge|oauth/i;

export class SessionManager {
  private readonly sessions = new Map<string, ManagedSession>();
  private readonly runtimeStates = new Map<string, AccountRuntimeStatus>();
  private readonly launchingIds = new Set<string>();
  private readonly lastPinWarnAt = new Map<string, number>();
  private authReadyListener:
    | ((accountId: string, authState: AccountAuthState) => void)
    | null = null;

  constructor(
    private readonly accountsRepo: AccountsRepo,
    private readonly networkObserver: NetworkObserver,
    private readonly onStatusChanged: (account: AccountWithRuntime) => void,
    private readonly onToast: (toast: {
      level: 'info' | 'success' | 'warning' | 'error';
      title: string;
      detail?: string;
    }) => void,
  ) {}

  getRuntimeStatus(accountId: string): AccountRuntimeStatus {
    const existing = this.runtimeStates.get(accountId);
    if (existing) {
      return {
        ...existing,
        recording: this.networkObserver.isRecording(accountId),
      };
    }
    return {
      accountId,
      authState: 'CHROME_CLOSED',
      browserOpen: false,
      recording: this.networkObserver.isRecording(accountId),
      currentUrl: null,
      exodusJwtExp: null,
      carinaJwtExp: null,
      lastExodusSeenAt: null,
      lastCarinaSeenAt: null,
      lastError: null,
    };
  }

  listAccountsWithRuntime(): AccountWithRuntime[] {
    return this.accountsRepo.list().map((acc) => ({
      ...acc,
      runtime: this.getRuntimeStatus(acc.id),
    }));
  }

  getAccountWithRuntime(accountId: string): AccountWithRuntime | null {
    const acc = this.accountsRepo.getById(accountId);
    if (!acc) return null;
    return {
      ...acc,
      runtime: this.getRuntimeStatus(acc.id),
    };
  }

  getPage(accountId: string): Page | null {
    const session = this.sessions.get(accountId);
    if (!session) return null;
    if (session.page.isClosed()) {
      const pages = session.context.pages().filter((p) => !p.isClosed());
      if (pages[0]) {
        session.page = pages[0];
      } else {
        return null;
      }
    }
    return session.page;
  }

  isOpen(accountId: string): boolean {
    return this.sessions.has(accountId) || this.launchingIds.has(accountId);
  }

  setAuthReadyListener(
    listener: ((accountId: string, authState: AccountAuthState) => void) | null,
  ): void {
    this.authReadyListener = listener;
  }

  handleAuthPatch(
    accountId: string,
    patch: Partial<AccountRuntimeStatus>,
  ): void {
    const prev = this.getRuntimeStatus(accountId);
    const prevState = prev.authState;
    const next: AccountRuntimeStatus = {
      ...prev,
      ...patch,
      recording: this.networkObserver.isRecording(accountId),
    };
    this.runtimeStates.set(accountId, next);
    this.networkObserver.noteState(accountId, next.authState);
    const full = this.getAccountWithRuntime(accountId);
    if (full) {
      this.onStatusChanged(full);
    }
    if (
      next.authState !== prevState &&
      (next.authState === 'TRADING_READY' || next.authState === 'DATA_ONLY')
    ) {
      this.authReadyListener?.(accountId, next.authState);
    }
  }

  handlePinLockedWarning(accountId: string): void {
    const now = Date.now();
    const last = this.lastPinWarnAt.get(accountId) ?? 0;
    if (now - last < 15_000) return;
    this.lastPinWarnAt.set(accountId, now);
    const acc = this.accountsRepo.getById(accountId);
    this.onToast({
      level: 'warning',
      title: `Trading PIN Locked: ${acc?.label ?? accountId}`,
      detail: 'Focus this Chrome window and unlock your Trading PIN in Stockbit.',
    });
  }

  async launchAccount(accountId: string): Promise<AccountWithRuntime> {
    const account = this.accountsRepo.getById(accountId);
    if (!account) {
      throw new Error(`Account not found: ${accountId}`);
    }

    if (this.sessions.has(accountId)) {
      await this.focusAccount(accountId);
      return this.getAccountWithRuntime(accountId)!;
    }

    if (this.launchingIds.has(accountId)) {
      throw new Error(`Account ${account.label} is already launching`);
    }

    this.launchingIds.add(accountId);
    this.setState(accountId, 'STARTING', { browserOpen: false, lastError: null });

    try {
      fs.mkdirSync(account.profileDir, { recursive: true, mode: 0o700 });

      const args = this.buildChromeArgs(account);
      const context = await chromium.launchPersistentContext(account.profileDir, {
        channel: 'chrome',
        headless: false,
        viewport: null,
        ignoreDefaultArgs: ['--enable-automation'],
        args,
      });

      if (account.blockHeavyMedia) {
        await context.route('**/*', (route) => {
          const req = route.request();
          const rType = req.resourceType();
          const url = req.url();
          if (
            (rType === 'image' || rType === 'media') &&
            !AUTH_OR_CHALLENGE_URL.test(url)
          ) {
            return route.abort();
          }
          return route.continue();
        });
      }

      const existingPages = context.pages();
      const page = existingPages[0] ?? (await context.newPage());

      this.sessions.set(accountId, { accountId, context, page });
      this.networkObserver.attachToContext(accountId, account.label, context);

      context.on('close', () => {
        this.sessions.delete(accountId);
        this.networkObserver.clearAccountMemory(accountId);
        this.setState(accountId, 'CHROME_CLOSED', {
          browserOpen: false,
          currentUrl: null,
          exodusJwtExp: null,
          carinaJwtExp: null,
        });
      });

      this.setState(accountId, 'LOGGED_OUT', {
        browserOpen: true,
        currentUrl: page.url(),
      });

      if (!page.url() || page.url() === 'about:blank') {
        await page
          .goto('https://stockbit.com', { waitUntil: 'domcontentloaded', timeout: 30_000 })
          .catch(() => {
            // Allow user to recover inside open window if network is slow
          });
      }

      return this.getAccountWithRuntime(accountId)!;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.setState(accountId, 'ERROR', {
        browserOpen: false,
        lastError: msg,
      });
      throw err;
    } finally {
      this.launchingIds.delete(accountId);
    }
  }

  async launchAll(
    accountIds?: string[],
    staggerMs = 1200,
  ): Promise<{ launched: string[]; errors: Array<{ accountId: string; error: string }> }> {
    const targets = accountIds
      ? accountIds
      : this.accountsRepo.list().map((a) => a.id);

    const launched: string[] = [];
    const errors: Array<{ accountId: string; error: string }> = [];

    for (let i = 0; i < targets.length; i++) {
      const id = targets[i];
      if (!id) continue;
      if (this.sessions.has(id)) {
        launched.push(id);
        continue;
      }
      try {
        await this.launchAccount(id);
        launched.push(id);
      } catch (err) {
        errors.push({
          accountId: id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      if (i < targets.length - 1) {
        await new Promise((r) => setTimeout(r, staggerMs));
      }
    }

    return { launched, errors };
  }

  async focusAccount(accountId: string): Promise<void> {
    const page = this.getPage(accountId);
    if (!page) {
      throw new Error(`No open Chrome tab for account ${accountId}`);
    }
    await page.bringToFront();
  }

  async closeAccount(accountId: string): Promise<void> {
    const session = this.sessions.get(accountId);
    if (!session) {
      this.setState(accountId, 'CHROME_CLOSED', { browserOpen: false });
      return;
    }
    await session.context.close().catch(() => {});
    this.sessions.delete(accountId);
    this.networkObserver.clearAccountMemory(accountId);
    this.setState(accountId, 'CHROME_CLOSED', {
      browserOpen: false,
      currentUrl: null,
      exodusJwtExp: null,
      carinaJwtExp: null,
    });
  }

  async closeAll(): Promise<void> {
    const ids = Array.from(this.sessions.keys());
    await Promise.allSettled(ids.map((id) => this.closeAccount(id)));
  }

  private buildChromeArgs(account: AccountRecord): string[] {
    // Keep occluded follower windows responsive to page.evaluate() on macOS
    const args = [
      '--disable-blink-features=AutomationControlled',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-sync',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ];

    if (account.lowMemoryMode) {
      args.push(
        '--disable-extensions',
        '--disable-component-extensions-with-background-pages',
        '--disable-gpu-shader-disk-cache',
        '--js-flags=--max-old-space-size=384',
      );
    }

    return args;
  }

  private setState(
    accountId: string,
    authState: AccountAuthState,
    patch: Partial<AccountRuntimeStatus>,
  ): void {
    this.handleAuthPatch(accountId, { authState, ...patch });
  }
}
