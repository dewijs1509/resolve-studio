// Configurable AI provider proxy. Keys stay on the server and are never returned to clients.
import { loadSettings, publicAIConfig } from './settings.mjs';

function requireConfig() {
  const settings = loadSettings();
  const ai = settings.ai || {};
  const provider = ai.provider;
  const cfg = publicAIConfig(settings);
  if (!cfg.configured) {
    const err = new Error('No AI provider is configured. Open Automation → AI Provider to add a provider, base URL, model and key. Local edit commands and local analysis still work without a provider.');
    err.status = 400; err.code = 'not_configured'; throw err;
  }
  return { ai, provider };
}

export async function testProvider(override) {
  const { ai, provider } = override ? (() => {
    const settings = loadSettings();
    const merged = { ...settings.ai, ...override };
    if (override.apiKey === undefined || override.apiKey === '') merged.apiKey = settings.ai.apiKey;
    if (override.clearKey) merged.apiKey = '';
    const cfg = publicAIConfig({ ...settings, ai: merged });
    if (!cfg.configured) { const err = new Error('Provider is not fully configured. Add a base URL, model and API key.'); err.status = 400; throw err; }
    return { ai: merged, provider: merged.provider };
  })() : requireConfig();
  const start = Date.now();
  const reply = await callChatWith({ ai, provider }, [{ role: 'user', content: 'Reply with exactly: Mylan Resolve Studio connection ready.' }], 'You are a connection test. Be brief.', 40);
  return { ok: true, provider, model: ai.model, reply, latencyMs: Date.now() - start };
}

async function callChatWith(cfg, messages, system, maxTokens = 1200) {
  const { ai, provider } = cfg; const key = ai.apiKey || ''; const base = (ai.baseUrl || '').replace(/\/+$/, '');
  const timeout = AbortSignal.timeout(90000);
  if (provider === 'openai' || provider === 'custom') {
    const res = await fetch(`${base}/chat/completions`, { method: 'POST', signal: timeout, headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify({ model: ai.model, messages: [{ role: 'system', content: system }, ...messages], temperature: 0.4, max_tokens: maxTokens }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw httpError(res.status, data?.error?.message || data?.message || `Provider request failed (${res.status})`);
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw httpError(502, 'The provider returned an empty response.');
    return String(text).trim();
  }
  if (provider === 'anthropic') {
    const sys = system; const msgs = messages.filter(m => m.role !== 'system').map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
    const res = await fetch(`${base}/messages`, { method: 'POST', signal: timeout, headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: ai.model, max_tokens: maxTokens, system: sys, messages: msgs }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw httpError(res.status, data?.error?.message || `Provider request failed (${res.status})`);
    const text = (data?.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
    if (!text) throw httpError(502, 'The provider returned an empty response.');
    return text.trim();
  }
  if (provider === 'google') {
    const contents = messages.filter(m => m.role !== 'system').map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
    const res = await fetch(`${base}/models/${encodeURIComponent(ai.model)}:generateContent?key=${encodeURIComponent(key)}`, { method: 'POST', signal: timeout, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ system_instruction: { parts: [{ text: system }] }, contents, generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens } }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw httpError(res.status, data?.error?.message || `Provider request failed (${res.status})`);
    const text = (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
    if (!text) throw httpError(502, 'The provider returned an empty response.');
    return text.trim();
  }
  if (provider === 'ollama') {
    const res = await fetch(`${base}/api/chat`, { method: 'POST', signal: timeout, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: ai.model, stream: false, messages: [{ role: 'system', content: system }, ...messages], options: { temperature: 0.4, num_predict: maxTokens } }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw httpError(res.status, data?.error || `Ollama request failed (${res.status})`);
    const text = data?.message?.content;
    if (!text) throw httpError(502, 'Ollama returned an empty response.');
    return String(text).trim();
  }
  throw httpError(400, 'Unsupported AI provider.');
}

function httpError(status, message) { const e = new Error(message); e.status = status >= 400 && status < 600 ? (status === 401 || status === 403 ? 401 : 502) : 502; return e; }

export async function aiChat(messages) {
  const { ai, provider } = requireConfig();
  const system = `You are the editing intelligence inside Mylan Resolve Studio, a professional non-linear video editor. You help an editor with story structure, pacing, colour, sound, cinematography and workflow. Keep answers concise, practical and specific to the project context supplied. When the editor asks you to change the timeline, describe the edit, and prefer suggesting one of the built-in edit commands when it fits. Never invent media that is not in the project.`;
  const clean = (messages || []).filter(m => m && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant')).slice(-20);
  const reply = await callChatWith({ ai, provider }, clean, system, 1100);
  return { reply, provider, model: ai.model };
}

/** Extract 16 kHz mono audio and call an OpenAI-compatible transcription endpoint. */
export async function transcribeAudio({ ffmpegPath, mediaPath, language }) {
  const { ai, provider } = requireConfig();
  if (!['openai', 'custom'].includes(provider)) {
    const err = new Error('Automatic transcription needs an OpenAI or OpenAI-compatible (Custom) provider. Anthropic, Google and Ollama do not expose audio transcription here. Choose OpenAI or Custom in AI Provider settings.');
    err.status = 400; throw err;
  }
  if (!ai.apiKey) { const err = new Error('Add an API key for the transcription provider in AI Provider settings.'); err.status = 400; throw err; }
  const fs = await import('node:fs'); const path = await import('node:path'); const { execFile } = await import('node:child_process');
  const tmpDir = path.join(path.dirname(mediaPath), '..', 'tmp'); fs.mkdirSync(tmpDir, { recursive: true });
  const outAudio = path.join(tmpDir, `transcribe_${Date.now()}.mp3`);
  await new Promise((resolve, reject) => {
    execFile(ffmpegPath, ['-y', '-hide_banner', '-loglevel', 'error', '-i', mediaPath, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', outAudio], { maxBuffer: 1024 * 1024 * 16 }, (err) => err ? reject(new Error('Could not extract audio: ' + err.message.slice(0, 200))) : resolve());
  });
  try {
    const buf = await fs.promises.readFile(outAudio);
    const form = new FormData();
    form.append('file', new Blob([buf], { type: 'audio/mpeg' }), 'audio.mp3');
    form.append('model', ai.transcriptionModel || 'whisper-1');
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'segment');
    if (language) form.append('language', language);
    const base = (ai.baseUrl || '').replace(/\/+$/, '');
    const res = await fetch(`${base}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${ai.apiKey}` }, body: form, signal: AbortSignal.timeout(180000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || data?.message || `Transcription failed (${res.status})`);
    const segments = Array.isArray(data.segments) && data.segments.length
      ? data.segments.map((s, i) => ({ id: `seg_${i}_${Math.random().toString(36).slice(2, 6)}`, start: Number(s.start) || 0, end: Number(s.end) || Math.max(0.1, Number(s.start) + 1), text: String(s.text || '').trim(), speaker: s.speaker || undefined })).filter(s => s.text)
      : data.text ? [{ id: `seg_0_${Math.random().toString(36).slice(2, 6)}`, start: 0, end: 0, text: String(data.text).trim() }] : [];
    if (!segments.length) throw new Error('The provider returned no transcript.');
    if (segments[0].start === 0 && segments[0].end === 0 && data.duration) segments[0].end = Number(data.duration) || 1;
    return { segments, language: data.language || language || 'auto', provider, model: ai.transcriptionModel || 'whisper-1' };
  } finally { try { await fs.promises.rm(outAudio, { force: true }); } catch { /* ignore */ } }
}
