import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ServerConfig {
  host: '127.0.0.1';
  port: number;
  webDevPort: number;
  repoRoot: string;
  dataDir: string;
  profilesDir: string;
  dbPath: string;
  secretPath: string;
  webDistDir: string;
  sessionSecret: string;
  allowedOrigins: Set<string>;
  isProduction: boolean;
}

export interface ConfigOverrides {
  port?: number;
  dataDir?: string;
  sessionSecret?: string;
  isProduction?: boolean;
}

function resolveRepoRoot(): string {
  const thisDir = path.dirname(fileURLToPath(import.meta.url));
  // Works from both apps/server/src and apps/server/dist
  return path.resolve(thisDir, '../../..');
}

function ensureSecureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  }
  try {
    fs.chmodSync(dirPath, 0o700);
  } catch {
    // Ignore chmod errors on non-POSIX or restricted filesystems
  }
}

function loadOrCreateSessionSecret(secretPath: string): string {
  if (fs.existsSync(secretPath)) {
    const existing = fs.readFileSync(secretPath, 'utf8').trim();
    if (/^[a-f0-9]{64}$/i.test(existing)) {
      return existing;
    }
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretPath, `${secret}\n`, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(secretPath, 0o600);
  } catch {
    // Best-effort permissions
  }
  return secret;
}

export function loadConfig(overrides?: ConfigOverrides): ServerConfig {
  const repoRoot = resolveRepoRoot();
  const port = overrides?.port ?? (Number(process.env.PORT) || 4100);
  const webDevPort = Number(process.env.WEB_DEV_PORT) || 4101;
  const dataDir =
    overrides?.dataDir ??
    (process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(repoRoot, '.data'));
  const profilesDir = path.join(dataDir, 'chrome-profiles');
  const dbPath = path.join(dataDir, 'controller.db');
  const secretPath = path.join(dataDir, 'session-secret');
  const webDistDir = path.join(repoRoot, 'apps', 'web', 'dist');

  ensureSecureDir(dataDir);
  ensureSecureDir(profilesDir);

  const sessionSecret =
    overrides?.sessionSecret ?? loadOrCreateSessionSecret(secretPath);

  const allowedOrigins = new Set<string>([
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`,
    `http://127.0.0.1:${webDevPort}`,
    `http://localhost:${webDevPort}`,
  ]);

  return {
    host: '127.0.0.1',
    port,
    webDevPort,
    repoRoot,
    dataDir,
    profilesDir,
    dbPath,
    secretPath,
    webDistDir,
    sessionSecret,
    allowedOrigins,
    isProduction: overrides?.isProduction ?? process.env.NODE_ENV === 'production',
  };
}
