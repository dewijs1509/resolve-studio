#!/usr/bin/env node
// Mylan Resolve Studio — MCP stdio server.
// Speaks JSON-RPC 2.0 over stdin/stdout and forwards commands to the running studio window
// through POST /api/automation/execute (authenticated with the local token from data/settings.json).
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SETTINGS_FILE = path.join(__dirname, '..', 'data', 'settings.json');
const PKG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

function loadLocalSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { return {}; }
}
function studioConfig() {
  const s = loadLocalSettings(); const port = process.env.RESOLVE_STUDIO_PORT || process.env.PORT || s.automation?.port || 3000;
  return { url: (process.env.RESOLVE_STUDIO_URL || `http://127.0.0.1:${port}`).replace(/\/$/, ''), token: s.automation?.token || '' };
}

const COMMAND_TYPES = ['project.get_state', 'project.rename', 'project.save', 'playback.set_playhead', 'selection.select_clip', 'timeline.add_marker', 'timeline.remove_marker', 'timeline.split', 'timeline.trim', 'timeline.move_clip', 'timeline.delete_clip', 'timeline.add_title', 'timeline.add_media', 'timeline.set_clip_grade', 'timeline.add_transition', 'timeline.set_clip_audio', 'captions.generate', 'markers.detect_scenes', 'export.render', 'workspace.open', 'batch'];

const TOOLS = [
  {
    name: 'resolve_studio_get_state',
    description: 'Get the state of the project open in Mylan Resolve Studio: name, fps, duration, playhead, tracks, clips, markers, media, selected clip and caption count.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'resolve_studio_command',
    description: `Run one editing command in the open Mylan Resolve Studio window. Command types: ${COMMAND_TYPES.join(', ')}. Returns the real result from the app. Requires the studio tab to be open.`,
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: COMMAND_TYPES, description: 'Command type.' },
        params: { type: 'object', description: 'Command parameters. Examples: timeline.add_marker {timeSec, name, color, note}; timeline.add_title {text, subtext, styleId, atSec, durationSec}; timeline.trim {clipId?, edge:"left"|"right", frames, ripple?} (negative trims, positive extends); timeline.set_clip_grade {clipId?, grade:{lut, temperature, exposure, contrast, saturation, highlights, shadows}}; timeline.add_transition {clipId?, type, placement:"in"|"out", durationFrames}; export.render {format, codec, width, height, quality, burnSubtitles}; workspace.open {workspace}; captions.generate {}; markers.detect_scenes {clipId?}.', additionalProperties: true },
      },
      required: ['type'],
    },
  },
  {
    name: 'resolve_studio_batch',
    description: 'Run several Mylan Resolve Studio commands in order, for example add a title, add a marker, generate captions, then render.',
    inputSchema: {
      type: 'object',
      properties: { commands: { type: 'array', items: { type: 'object', properties: { type: { type: 'string' }, params: { type: 'object' } }, required: ['type'] } } },
      required: ['commands'],
    },
  },
  {
    name: 'resolve_studio_render',
    description: 'Queue a render in Mylan Resolve Studio and wait for FFmpeg to finish. Returns the output URL, file name and size. Optional overrides: format (mp4|mov|webm|wav|mp3), codec (h264|h265|prores|vp9|pcm|mp3), width, height, quality, burnSubtitles.',
    inputSchema: { type: 'object', properties: { format: { type: 'string' }, codec: { type: 'string' }, width: { type: 'number' }, height: { type: 'number' }, quality: { type: 'string' }, burnSubtitles: { type: 'boolean' }, fileName: { type: 'string' } }, additionalProperties: true },
  },
];

async function execute(type, params = {}) {
  const { url, token } = studioConfig();
  if (!fs.existsSync(SETTINGS_FILE)) return { ok: false, error: `Studio settings not found at ${SETTINGS_FILE}. Start the studio once (npm start) so it creates its local token.` };
  if (!token) return { ok: false, error: 'No automation token in data/settings.json. Start the studio once to create it.' };
  try {
    const res = await fetch(`${url}/api/automation/execute`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ type, params, source: 'mcp' }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && data.error) return { ok: false, error: data.error };
    return data;
  } catch (err) {
    return { ok: false, error: `Cannot reach the studio at ${url}. Start it with "npm start" (or "npm run preview" after a build) and keep the studio open in a browser. (${err.message})` };
  }
}

async function callTool(name, args = {}) {
  if (name === 'resolve_studio_get_state') return execute('project.get_state', {});
  if (name === 'resolve_studio_command') { if (!args.type) return { ok: false, error: 'type is required.' }; return execute(args.type, args.params || {}); }
  if (name === 'resolve_studio_batch') { if (!Array.isArray(args.commands)) return { ok: false, error: 'commands array is required.' }; return execute('batch', { commands: args.commands }); }
  if (name === 'resolve_studio_render') { const { wait: _ignored, ...rest } = args; return execute('export.render', { ...rest, wait: true }); }
  return { ok: false, error: `Unknown tool: ${name}` };
}

function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }
function reply(id, result) { send({ jsonrpc: '2.0', id, result }); }
function replyError(id, code, message) { send({ jsonrpc: '2.0', id, error: { code, message } }); }

async function handle(msg) {
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;
  if (method === 'initialize') {
    const protocolVersion = params?.protocolVersion || '2025-03-26';
    return reply(id, { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'mylan-resolve-studio', version: PKG.version }, instructions: 'Control the open Mylan Resolve Studio window: inspect state, edit the timeline, grade clips, add titles and markers, detect scenes, generate captions, switch workspaces and render with FFmpeg. The studio must be running and open in a browser tab.' });
  }
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;
  if (method === 'ping') return reply(id, {});
  if (method === 'tools/list') return reply(id, { tools: TOOLS });
  if (method === 'tools/call') {
    try {
      const out = await callTool(params?.name, params?.arguments || {});
      const ok = out && out.ok !== false && !out.error;
      const payload = { ...out }; delete payload.id;
      return reply(id, { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }], isError: !ok });
    } catch (err) { return reply(id, { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: err.message }) }], isError: true }); }
  }
  if (method === 'resources/list') return reply(id, { resources: [] });
  if (method === 'prompts/list') return reply(id, { prompts: [] });
  if (!isNotification) replyError(id, -32601, `Method not found: ${method}`);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let pending = 0; let inputClosed = false;
const exitWhenIdle = () => { if (inputClosed && pending === 0) process.exit(0); };
rl.on('line', (line) => {
  const text = line.trim(); if (!text) return;
  let msg; try { msg = JSON.parse(text); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); return; }
  pending++;
  void handle(msg)
    .catch((err) => { if (msg && msg.id !== undefined) replyError(msg.id, -32603, err.message || 'Internal error'); })
    .finally(() => { pending--; exitWhenIdle(); });
});
// Finish in-flight tool calls even when the client closes stdin early (for example piped requests).
rl.on('close', () => { inputClosed = true; exitWhenIdle(); });
process.on('uncaughtException', (err) => { process.stderr.write(`[resolve-mcp] ${err.message}\n`); });
process.on('unhandledRejection', (err) => { process.stderr.write(`[resolve-mcp] ${err?.message || err}\n`); });
