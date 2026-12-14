import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  REPO_ROOT,
  ROOT_ENV_PATH,
  computeServerConfig,
  getMissingEnvMessage,
} from './config.js';

const ENV_KEYS = [
  'APCA_API_KEY_ID',
  'ALPACA_API_KEY',
  'ALPACA_KEY_ID',
  'APCA_API_SECRET_KEY',
  'ALPACA_SECRET_KEY',
  'ALPACA_API_SECRET',
  'APCA_API_BASE_URL',
  'APCA_DATA_BASE_URL',
];

describe('config loading', () => {
  let tmpDir: string;
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alpaca-config-test-'));
    for (const k of ENV_KEYS) {
      savedEnv[k] = process.env[k];
      delete process.env[k];
    }
  });

  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = savedEnv[k];
      }
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('resolves ROOT_ENV_PATH to the repo root .env', () => {
    expect(ROOT_ENV_PATH).toBe(path.join(REPO_ROOT, '.env'));
    expect(fs.existsSync(path.join(REPO_ROOT, 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(REPO_ROOT, 'server', 'package.json'))).toBe(true);
  });

  it('handles UTF-8 BOM and CRLF line endings', () => {
    const envFile = path.join(tmpDir, '.env');
    const content = '\uFEFFAPCA_API_KEY_ID=PKTEST123456\r\nAPCA_API_SECRET_KEY=SECRETTEST123\r\n';
    fs.writeFileSync(envFile, content, 'utf8');

    const cfg = computeServerConfig(envFile);
    expect(cfg.isConfigured).toBe(true);
    expect(cfg.alpacaKeyId).toBe('PKTEST123456');
    expect(cfg.alpacaSecretKey).toBe('SECRETTEST123');
  });

  it('strips surrounding single/double quotes and whitespace', () => {
    const envFile = path.join(tmpDir, '.env');
    const content = [
      'APCA_API_KEY_ID="  PKQUOTED123  "',
      "APCA_API_SECRET_KEY='  SECRETQUOTED123  '",
    ].join('\n');
    fs.writeFileSync(envFile, content, 'utf8');

    const cfg = computeServerConfig(envFile);
    expect(cfg.isConfigured).toBe(true);
    expect(cfg.alpacaKeyId).toBe('PKQUOTED123');
    expect(cfg.alpacaSecretKey).toBe('SECRETQUOTED123');
  });

  it('resolves alias variable names', () => {
    const envFile = path.join(tmpDir, '.env');
    const content = [
      'ALPACA_KEY_ID=PKALIAS123',
      'ALPACA_API_SECRET=SECRETALIAS123',
    ].join('\n');
    fs.writeFileSync(envFile, content, 'utf8');

    const cfg = computeServerConfig(envFile);
    expect(cfg.isConfigured).toBe(true);
    expect(cfg.alpacaKeyId).toBe('PKALIAS123');
    expect(cfg.alpacaSecretKey).toBe('SECRETALIAS123');
  });

  it('reports missing secret with precise path and variable name', () => {
    const envFile = path.join(tmpDir, '.env');
    fs.writeFileSync(envFile, 'APCA_API_KEY_ID=PKONLY123\n', 'utf8');

    const cfg = computeServerConfig(envFile);
    expect(cfg.isConfigured).toBe(false);
    const msg = getMissingEnvMessage(cfg, envFile);
    expect(msg).toContain(envFile);
    expect(msg).toContain('APCA_API_SECRET_KEY');
    expect(msg).not.toContain('APCA_API_KEY_ID');
  });
});
