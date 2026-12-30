/** Resolve and bound the Piano Studio Host configuration. */
import { homedir } from 'node:os';
import path from 'node:path';
import { DEFAULT_DURATION_SEC, MAX_DURATION_SEC, MIN_DURATION_SEC } from './prompt.js';

export const PLUGIN_VERSION = '1.0.0';
export const DURATION_OPTIONS = Object.freeze([30, 45, 60, 90, 120, 180, 240, 300]);

function integer(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function number(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function bool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function pathValue(value, fallback) {
  return typeof value === 'string' && value.trim().length > 0 ? path.resolve(value.trim()) : fallback;
}

/**
 * @param {Record<string, unknown>} raw - loader row config.
 * @param {{ env?: NodeJS.ProcessEnv }} [options]
 */
export function resolveConfig(raw = {}, { env = process.env } = {}) {
  const home = env.DSH_HOME && env.DSH_HOME.trim().length > 0 ? env.DSH_HOME : path.join(homedir(), '.dsh');
  const defaultRoot = path.join(home, 'piano-studio');
  const maxDurationSec = integer(raw.maxDurationSec, 300, MIN_DURATION_SEC, 600);
  const configuredOptions = Array.isArray(raw.durationOptions)
    ? raw.durationOptions.map((value) => Math.round(Number(value))).filter((value) => Number.isFinite(value) && value >= MIN_DURATION_SEC && value <= maxDurationSec)
    : [];
  const options = [...new Set(configuredOptions.length > 0 ? configuredOptions : DURATION_OPTIONS.filter((value) => value <= maxDurationSec))].sort((a, b) => a - b);
  if (options.length === 0) options.push(...DURATION_OPTIONS.filter((value) => value <= maxDurationSec));
  const defaultDurationSec = integer(raw.defaultDurationSec, DEFAULT_DURATION_SEC, MIN_DURATION_SEC, maxDurationSec);
  return {
    sampleDir: pathValue(raw.sampleDir, path.join(defaultRoot, 'samples')),
    outputDir: pathValue(raw.outputDir, path.join(defaultRoot, 'outputs')),
    // First-run sample pack (tar.gz) for public installs: when the local sample
    // folder is incomplete and samplePackUrl is set, the plugin downloads,
    // verifies and extracts it into sampleDir.
    samplePackUrl: typeof raw.samplePackUrl === 'string' && /^https?:\/\//u.test(raw.samplePackUrl.trim()) ? raw.samplePackUrl.trim() : '',
    samplePackSha256: typeof raw.samplePackSha256 === 'string' && /^[0-9a-f]{64}$/iu.test(raw.samplePackSha256.trim()) ? raw.samplePackSha256.trim().toLowerCase() : '',
    autoDownloadSamples: bool(raw.autoDownloadSamples, true),
    sampleDownloadTimeoutMs: integer(raw.sampleDownloadTimeoutMs, 1800000, 30000, 7200000),
    provider: typeof raw.provider === 'string' && raw.provider.trim() ? raw.provider.trim() : undefined,
    model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : undefined,
    historyLimit: integer(raw.historyLimit, 24, 1, 100),
    maxNotes: integer(raw.maxNotes, 900, 24, 1500),
    maxOutputTokens: integer(raw.maxOutputTokens, 65536, 512, 131072),
    planMaxTokens: integer(raw.planMaxTokens, 8192, 512, 32768),
    generationTimeoutMs: integer(raw.generationTimeoutMs, 420000, 10000, 900000),
    maxPromptChars: integer(raw.maxPromptChars, 3000, 100, 20000),
    defaultDurationSec,
    durationOptions: options,
    maxDurationSec,
    maxConcurrentJobs: integer(raw.maxConcurrentJobs, 2, 1, 8),
    temperature: number(raw.temperature, 0.85, 0, 2),
    maxAttempts: integer(raw.maxAttempts, 2, 1, 3),
    planAttempts: integer(raw.planAttempts, 2, 1, 3),
    renderReleaseSec: number(raw.renderReleaseSec, 0.8, 0.05, 3),
    targetPeak: number(raw.targetPeak, 0.92, 0.1, 0.99),
    engraveStaff: bool(raw.engraveStaff, true),
  };
}

export { MAX_DURATION_SEC, MIN_DURATION_SEC };
