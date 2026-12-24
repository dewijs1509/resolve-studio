import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

const PROVIDER_DEFAULTS = {
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', transcriptionModel: 'whisper-1' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-5', transcriptionModel: '' },
  google: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash', transcriptionModel: '' },
  ollama: { baseUrl: 'http://127.0.0.1:11434', model: 'llama3.1:8b', transcriptionModel: '' },
  custom: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', transcriptionModel: 'whisper-1' },
  none: { baseUrl: '', model: '', transcriptionModel: '' },
};

function defaults() {
  return {
    ai: { provider: 'none', baseUrl: '', model: '', apiKey: '', transcriptionModel: '' },
    automation: { enabled: true, token: crypto.randomBytes(24).toString('hex') },
  };
}

export function loadSettings() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let data = defaults();
  if (fs.existsSync(SETTINGS_FILE)) {
    try { const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); data = { ...data, ...raw, ai: { ...data.ai, ...(raw.ai || {}) }, automation: { ...data.automation, ...(raw.automation || {}) } }; } catch { /* keep defaults */ }
  }
  if (!data.automation?.token) data.automation = { enabled: true, token: crypto.randomBytes(24).toString('hex') };
  if (!fs.existsSync(SETTINGS_FILE)) saveSettings(data);
  return data;
}

export function saveSettings(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${SETTINGS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, SETTINGS_FILE);
  try { fs.chmodSync(SETTINGS_FILE, 0o600); } catch { /* ignore */ }
}

export function publicAIConfig(settings = loadSettings()) {
  const ai = settings.ai || {};
  const provider = ai.provider || 'none';
  const hasKey = !!ai.apiKey;
  const isLocal = provider === 'ollama';
  const configured = provider !== 'none' && !!ai.baseUrl && !!ai.model && (hasKey || isLocal);
  return { provider, baseUrl: ai.baseUrl || '', model: ai.model || '', hasKey, configured, transcriptionModel: ai.transcriptionModel || '', transcriptionReady: configured && hasKey && ['openai', 'custom'].includes(provider) };
}

export function updateAIConfig(input) {
  const settings = loadSettings();
  const provider = ['none', 'openai', 'anthropic', 'google', 'ollama', 'custom'].includes(input.provider) ? input.provider : settings.ai.provider;
  const def = PROVIDER_DEFAULTS[provider] || PROVIDER_DEFAULTS.none;
  const prev = settings.ai || {};
  const providerChanged = provider !== prev.provider;
  let baseUrl = String(input.baseUrl ?? (providerChanged ? def.baseUrl : prev.baseUrl) ?? '').trim().replace(/\/+$/, '');
  let model = String(input.model ?? (providerChanged ? def.model : prev.model) ?? '').trim();
  let transcriptionModel = String(input.transcriptionModel ?? (providerChanged ? def.transcriptionModel : prev.transcriptionModel) ?? '').trim();
  if (!baseUrl && provider !== 'none') baseUrl = def.baseUrl;
  if (!model && provider !== 'none') model = def.model;
  let apiKey = prev.apiKey || '';
  if (typeof input.apiKey === 'string' && input.apiKey.trim()) apiKey = input.apiKey.trim();
  if (input.clearKey) apiKey = '';
  if (provider === 'none' || provider === 'ollama') apiKey = provider === 'ollama' ? '' : apiKey;
  settings.ai = { provider, baseUrl, model, apiKey, transcriptionModel };
  saveSettings(settings);
  return publicAIConfig(settings);
}

export { PROVIDER_DEFAULTS };
