import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines, Bot, Captions, Check, ChevronRight, Clock, Copy, FileText, Film, FolderKanban, FolderPlus, Info, Layers, Lightbulb, Loader2, MessageSquare, Music2, Play, Plus, RefreshCw, Rocket, ScanSearch, Search, Send, Settings, Sparkles, Tag, Terminal, Trash2, TriangleAlert, Wand2, X, Zap,
} from 'lucide-react';
import { useStore } from '../store';
import { api } from '../lib/api';
import { getEditingSuggestions, runNaturalLanguage, NL_EXAMPLES, type Suggestion } from '../lib/aiLocal';
import { executeEditorCommand } from '../lib/editorCommands';
import { detectScenesForClip } from '../lib/sceneDetect';
import { Badge, Button, EmptyState, IconButton, Panel, SearchInput, Segmented, Select, Splitter, TextInput, Toggle } from '../components/UI';
import { clamp, formatClock, timecode, uid } from '../lib/time';
import { clipEnd } from '../lib/edit';
import type { MediaItem, Project, TranscriptSegment } from '../types';

type AITab = 'assistant' | 'search' | 'captions' | 'scenes' | 'suggest' | 'organize' | 'automation';
const AI_TABS: Array<{ id: AITab; label: string; short: string; hint: string; icon: React.ReactNode }> = [
  { id: 'assistant', label: 'Assistant', short: 'Natural-language editing and provider chat', hint: 'Run real edit commands or ask a connected model', icon: <MessageSquare size={15} /> },
  { id: 'search', label: 'Footage Search', short: 'Intelligent footage search', hint: 'Describe what you need; clips are ranked locally', icon: <Search size={15} /> },
  { id: 'captions', label: 'Transcription & Subtitles', short: 'Transcription and caption cues', hint: 'Speech-to-text, transcript editing and timeline captions', icon: <Captions size={15} /> },
  { id: 'scenes', label: 'Scene Detection', short: 'Automatic cut detection', hint: 'Analyse a clip frame-by-frame and add scene markers', icon: <ScanSearch size={15} /> },
  { id: 'suggest', label: 'Editing Suggestions', short: 'Editing suggestions', hint: 'Rule-based review of pacing, audio, looks and titles', icon: <Lightbulb size={15} /> },
  { id: 'organize', label: 'Smart Organize', short: 'AI-assisted media organization', hint: 'Auto-tag picks and build bins from their content', icon: <FolderKanban size={15} /> },
  { id: 'automation', label: 'Automation & MCP', short: 'Automation, batches and MCP bridge', hint: 'Run commands, batch renders and connect agents', icon: <Zap size={15} /> },
];

/* ================= Assistant ================= */
function AssistantPanel() {
  const history = useStore(s => s.project?.aiHistory || []); const provider = useStore(s => s.aiConfig); const project = useStore(s => s.project);
  const [input, setInput] = useState(''); const [thinking, setThinking] = useState(false); const scrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight; }, [history.length, thinking]);
  const send = async (raw?: string) => {
    const text = (raw ?? input).trim(); if (!text || thinking) return; setInput(''); const st = useStore.getState(); st.addChatMessage({ role: 'user', content: text }); setThinking(true);
    try {
      const local = await runNaturalLanguage(text);
      if (local.matched) { useStore.getState().addChatMessage({ role: 'assistant', content: local.reply, actions: local.actions }); return; }
      const cfg = useStore.getState().aiConfig; const p = useStore.getState().project;
      if (cfg?.configured && p) {
        const summary = { name: p.name, fps: p.settings.fps, resolution: `${p.settings.width}x${p.settings.height}`, durationSec: Number((p.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0) / p.settings.fps).toFixed(2)), tracks: p.tracks.map(t => `${t.id}:${t.label}`), clips: p.clips.slice(0, 40).map(c => ({ id: c.id, name: c.name, kind: c.kind, track: c.trackId, start: +(c.start / p.settings.fps).toFixed(2), dur: +(c.duration / p.settings.fps).toFixed(2), look: c.gradeNodes[c.gradeNodes.length - 1]?.grade.lut })), selectedClip: useStore.getState().selectedClipId, markers: p.markers.map(m => m.name), captions: p.captions.length, media: p.media.map(m => `${m.name} (${m.kind})`) };
        try {
          const recent = p.aiHistory.slice(-8).map(m => ({ role: m.role, content: m.content }));
          const res = await api.aiChat([...recent, { role: 'user', content: `[MYLAN RESOLVE STUDIO PROJECT CONTEXT — JSON]\n${JSON.stringify(summary)}\n[USER REQUEST]\n${text}` }]);
          useStore.getState().addChatMessage({ role: 'assistant', content: res.reply, actions: [`${res.provider} · ${res.model}`] });
        } catch (err) {
          const msg = (err as Error).message;
          const fallback = /not configured|api key|provider/i.test(msg) ? '' : '\n\nYou can still use built-in local commands. Type “help” for examples.';
          useStore.getState().addChatMessage({ role: 'assistant', content: `The AI provider request failed: ${msg}${fallback}`, actions: ['provider error'] });
        }
      } else {
        useStore.getState().addChatMessage({ role: 'assistant', content: `I did not recognise that as a built-in local command, and no AI provider is connected.\n\nLocal commands that work right now:\n${NL_EXAMPLES.slice(0, 9).map(e => `• ${e}`).join('\n')}\n\nFor free-form editing advice, open Settings ▸ AI Provider and connect OpenAI, Anthropic, Google, Ollama or a custom OpenAI-compatible endpoint.`, actions: ['local only · no provider'] });
      }
    } finally { setThinking(false); }
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } };
  const examples = NL_EXAMPLES.slice(0, 6);
  return (
    <div className="ai-assistant">
      <div className="ai-chat" ref={scrollRef}>
        {history.length === 0 && (
          <div className="ai-welcome">
            <div className="ai-welcome-mark"><Sparkles size={22} /></div>
            <h3>AI Assistant</h3>
            <p>Ask in plain language. Built-in commands edit the real timeline immediately — markers, trims, splits, titles, grades, transitions, captions, scene detection, workspace switches and renders. Free-form questions use your connected provider.</p>
            <div className="ai-welcome-grid">
              {examples.map(ex => <button key={ex} type="button" onClick={() => setInput(ex)}><ChevronRight size={12} /><span>{ex}</span></button>)}
            </div>
            <div className="ai-welcome-note"><Info size={12} /><span>Transcript, subtitles and editing suggestions work without any provider. Natural-language editing runs locally; a provider adds open-ended chat.</span></div>
          </div>
        )}
        {history.map(m => (
          <div key={m.id} className={`ai-msg ${m.role}`}>
            <div className="ai-msg-avatar">{m.role === 'user' ? 'YOU' : <Bot size={13} />}</div>
            <div className="ai-msg-body"><div className="ai-msg-text">{m.content}</div>{m.actions && m.actions.length > 0 && <div className="ai-msg-actions">{m.actions.map((a, i) => <span key={i} className={/fail|error/i.test(a) ? 'err' : /ok/.test(a) ? 'ok' : ''}>{a}</span>)}</div>}<span className="ai-msg-time">{m.time}</span></div>
          </div>
        ))}
        {thinking && <div className="ai-msg assistant"><div className="ai-msg-avatar"><Bot size={13} /></div><div className="ai-msg-body"><div className="ai-thinking"><Loader2 size={13} className="spin" /><span>Working on it…</span></div></div></div>}
      </div>
      <div className="ai-composer">
        <div className="ai-composer-chips">{['What should I improve?', 'Detect scenes in the selected clip', 'Add marker at 12 seconds named “Title reveal” in cyan', 'Generate subtitles', 'Export in 1080p high quality with subtitles'].map(c => <button key={c} type="button" onClick={() => setInput(c)}>{c}</button>)}</div>
        <div className="ai-composer-row">
          <textarea className="plain-input ai-input" rows={2} value={input} onChange={e => setInput(e.target.value)} onKeyDown={onKeyDown} placeholder="Ask for an edit, or ask a question… (Enter to send, Shift+Enter for a new line)" />
          <Button variant="primary" size="md" icon={thinking ? <Loader2 size={14} className="spin" /> : <Send size={14} />} disabled={!input.trim() || thinking} onClick={() => { void send(); }}>Send</Button>
        </div>
        <div className="ai-composer-foot"><span><b>Local commands</b> run instantly and change the project</span><span><b>Free-form chat</b> {provider?.configured ? `${provider.provider} · ${provider.model}` : 'needs a provider in Settings'}</span></div>
      </div>
    </div>
  );
}

/* ================= Footage Search ================= */
const SEARCH_SYNONYMS: Record<string, string[]> = {
  rain: ['rain', 'meridian', 'neon', 'city', 'street', 'night', 'wet'], rainy: ['rain', 'meridian', 'neon', 'city', 'night'], city: ['city', 'neon', 'meridian', 'street', 'urban'], night: ['night', 'neon', 'rain', 'dark', 'meridian', 'city'],
  neon: ['neon', 'city', 'night', 'rain'], ocean: ['ocean', 'sea', 'tide', 'basalt', 'wave', 'water', 'coast'], sea: ['sea', 'ocean', 'tide', 'wave', 'water', 'coast'], wave: ['wave', 'tide', 'ocean', 'water'], waves: ['wave', 'tide', 'ocean', 'water'], coast: ['coast', 'ocean', 'tide', 'basalt', 'water'],
  aerial: ['aerial', 'above', 'forest', 'drone', 'treetop'], drone: ['drone', 'aerial', 'above', 'forest'], forest: ['forest', 'tree', 'above', 'aerial', 'green'], trees: ['forest', 'tree', 'above', 'green'],
  desert: ['desert', 'road', 'dusk', 'drive', 'travel', 'out'], road: ['road', 'desert', 'drive', 'travel'], drive: ['drive', 'road', 'desert', 'travel'],
  portrait: ['portrait', 'operator', 'camera', 'person', 'people', 'behind'], person: ['person', 'operator', 'portrait', 'people'], people: ['people', 'operator', 'portrait'], camera: ['camera', 'operator', 'cine', 'arri'], interview: ['interview', 'operator', 'portrait', 'person'],
  mountain: ['mountain', 'ridge', 'peak', 'first', 'light', 'sunrise'], mountains: ['mountain', 'ridge', 'peak'], sunrise: ['sunrise', 'first', 'light', 'golden', 'warm', 'dawn'], sunset: ['sunset', 'golden', 'warm', 'dusk', 'light'], golden: ['golden', 'warm', 'first', 'light', 'sunrise', 'dusk'], warm: ['warm', 'golden', 'first', 'light', 'sunrise', 'amber'],
  music: ['music', 'score', 'soundtrack', 'bed', 'melody'], soundtrack: ['music', 'score', 'melody'], ambience: ['ambience', 'ambient', 'atmos', 'wind', 'water', 'room'], ambient: ['ambience', 'ambient', 'atmos', 'wind'], wind: ['wind', 'ambience', 'atmos', 'water'], sfx: ['sfx', 'riser', 'effect', 'whoosh', 'hit', 'accent'], effect: ['sfx', 'riser', 'effect'], riser: ['riser', 'sfx', 'tension'],
  audio: ['audio', 'music', 'ambience', 'sfx', 'sound'], sound: ['audio', 'music', 'ambience', 'sfx'], video: ['video', 'clip', 'shot'], footage: ['video', 'clip', 'shot', 'footage'], shot: ['video', 'shot', 'clip'], still: ['image', 'still', 'artwork'], image: ['image', 'still'],
};
const SEARCH_STOP = new Set(['a', 'an', 'the', 'of', 'at', 'in', 'on', 'with', 'and', 'or', 'for', 'shot', 'shots', 'clip', 'clips', 'footage', 'find', 'show', 'me', 'some', 'about', 'that', 'is', 'are', 'to', 'from', 'my', 'we', 'need', 'want']);
function searchFootage(project: Project, query: string): Array<{ media: MediaItem; score: number; reasons: string[] }> {
  const rawTokens = query.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(t => t && !SEARCH_STOP.has(t));
  if (!rawTokens.length) return [];
  const used = new Set(project.clips.map(c => c.mediaId).filter(Boolean));
  const results: Array<{ media: MediaItem; score: number; reasons: string[] }> = [];
  for (const m of project.media) {
    const name = m.name.toLowerCase(); const tags = m.tags.map(t => t.toLowerCase()); const desc = `${m.description || ''} ${m.scene || ''} ${m.camera || ''} ${m.lens || ''} ${m.reel || ''}`.toLowerCase(); const hay = `${name} ${tags.join(' ')} ${desc} ${m.kind}`;
    let score = 0; const reasons: string[] = [];
    for (const tok of rawTokens) {
      const terms = [...new Set([tok, ...(SEARCH_SYNONYMS[tok] || [])])]; let matched = false;
      for (const term of terms) {
        const direct = tok === term; const weight = direct ? 1 : 0.62;
        if (name.includes(term)) { score += 5 * weight; if (!reasons.includes(term)) reasons.push(term); matched = true; }
        if (tags.some(t => t.includes(term))) { score += 4 * weight; if (!reasons.includes(term)) reasons.push(term); matched = true; }
        if (desc.includes(term)) { score += 2.5 * weight; if (!reasons.includes(term)) reasons.push(term); matched = true; }
        if (term === m.kind || (term === 'clip' && m.kind === 'video') || (term === 'sound' && m.kind === 'audio')) { score += 2; matched = true; }
      }
      if (matched) score += 1.5;
    }
    if (score > 0) { if (used.has(m.id)) score += 0.25; results.push({ media: m, score, reasons: reasons.slice(0, 6) }); }
  }
  return results.sort((a, b) => b.score - a.score).slice(0, 18);
}
function FootageSearchPanel({ onOpenSource }: { onOpenSource: () => void }) {
  const project = useStore(s => s.project); const [query, setQuery] = useState('rainy city at night'); const [submitted, setSubmitted] = useState('rainy city at night');
  const results = useMemo(() => project ? searchFootage(project, submitted) : [], [project?.media, project?.clips, submitted]);
  if (!project) return null; const used = new Set(project.clips.map(c => c.mediaId).filter(Boolean)); const maxScore = Math.max(1, ...results.map(r => r.score));
  const suggestions = ['rainy city night', 'aerial forest at sunrise', 'ocean waves on basalt', 'portrait behind the camera', 'desert road at dusk', 'music bed', 'wind and water ambience', 'riser for a transition'];
  const open = (m: MediaItem) => { useStore.getState().selectMedia(m.id, { showInSource: true }); onOpenSource(); };
  return (
    <div className="ai-search">
      <div className="ai-search-head">
        <div className="ai-search-bar"><Search size={15} /><input className="ai-search-input" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') setSubmitted(query); }} placeholder="Describe the footage you need, e.g. “warm mountain sunrise” or “music bed”" /><Button variant="primary" size="sm" onClick={() => setSubmitted(query)}>Search</Button></div>
        <div className="ai-search-chips">{suggestions.map(s => <button key={s} type="button" className={submitted === s ? 'active' : ''} onClick={() => { setQuery(s); setSubmitted(s); }}>{s}</button>)}</div>
      </div>
      <div className="ai-search-summary"><span><strong>{results.length}</strong> result{results.length === 1 ? '' : 's'} for “{submitted || '—'}”</span><span>Ranked locally by name, tags, description and semantic synonyms · no provider needed</span></div>
      <div className="ai-search-results">
        {results.length === 0 && <EmptyState icon={<Search size={24} />} title="No footage matches that description" text="Try a simpler phrase such as “night”, “ocean”, “forest”, “portrait”, “music” or “riser”. Search looks at clip names, tags, descriptions and technical metadata." />}
        {results.map(({ media: m, score, reasons }) => (
          <div key={m.id} className="ai-search-card" onClick={() => open(m)} title="Open in Source Viewer">
            <div className="ai-search-thumb"><img src={m.thumbUrl} alt="" /><span className={`mp-kind kind-${m.kind}`}>{m.kind === 'audio' ? <Music2 size={10} /> : m.kind === 'image' ? <Film size={10} /> : <Film size={10} />}</span><em>{m.kind === 'image' ? 'Still' : formatClock(m.duration)}</em></div>
            <div className="ai-search-info">
              <div className="ai-search-title"><strong>{m.name}</strong>{used.has(m.id) ? <Badge tone="green">On timeline</Badge> : <Badge tone="default">Unused</Badge>}</div>
              <p>{m.description || `${m.kind} · ${m.codec}${m.width ? ` · ${m.width}×${m.height}` : ''}`}</p>
              <div className="ai-search-reasons">{reasons.map(r => <span key={r}>#{r}</span>)}</div>
              <div className="ai-search-score"><i style={{ width: `${clamp((score / maxScore) * 100, 8, 100)}%` }} /><em>match {Math.round((score / maxScore) * 100)}</em></div>
            </div>
            <div className="ai-search-actions"><Button size="sm" variant="outline" icon={<Play size={12} />} onClick={e => { e.stopPropagation(); open(m); }}>View</Button><Button size="sm" variant="primary" icon={<Plus size={12} />} onClick={e => { e.stopPropagation(); useStore.getState().addMediaToTimeline(m.id, { mode: 'append' }); useStore.getState().toast(`${m.name} appended to the timeline.`, 'success'); }}>Append</Button></div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ================= Transcription & Subtitles ================= */
function CaptionsPanel({ onOpenSource }: { onOpenSource: () => void }) {
  const project = useStore(s => s.project); const provider = useStore(s => s.aiConfig); const [sourceId, setSourceId] = useState<string>(''); const [language, setLanguage] = useState('English'); const [busy, setBusy] = useState(false); const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const sources = useMemo(() => { if (!project) return []; const withT = new Set(Object.keys(project.transcripts)); return project.media.filter(m => m.kind === 'audio' || m.kind === 'video' || withT.has(m.id)); }, [project?.media, project?.transcripts]);
  useEffect(() => { if (sourceId && sources.some(m => m.id === sourceId)) return; const first = sources.find(m => project?.transcripts[m.id]) || sources[0]; if (first) setSourceId(first.id); }, [sources.length]);
  if (!project) return null;
  const source = sources.find(m => m.id === sourceId) || sources[0] || null; const doc = source ? project.transcripts[source.id] : undefined; const segments = doc?.segments || [];
  const canTranscribe = !!provider?.configured && (provider.provider === 'openai' || provider.provider === 'custom');
  const transcribe = async () => {
    if (!source || busy) return; setMessage(null); setBusy(true);
    try { useStore.getState().selectMedia(source.id); const data = await api.transcribe(source.fileName, language === 'Auto' ? undefined : language); const segs: TranscriptSegment[] = (data.segments || []).map((s, i) => ({ id: s.id || uid('seg'), start: Number(s.start) || 0, end: Number(s.end) || 0, text: String(s.text || '').trim(), speaker: s.speaker })).filter(s => s.text); useStore.getState().setTranscriptSegments(source.id, segs, 'ai', data.language || language); setMessage({ ok: true, text: `${segs.length} segments transcribed with ${data.provider} · ${data.model}.` }); useStore.getState().toast('Transcription complete. Generate subtitles when ready.', 'success'); }
    catch (err) { setMessage({ ok: false, text: (err as Error).message }); } finally { setBusy(false); }
  };
  const updateSeg = (id: string, patch: Partial<TranscriptSegment>) => { if (!source || !doc) return; useStore.getState().setTranscriptSegments(source.id, doc.segments.map(s => s.id === id ? { ...s, ...patch } : s), 'manual', doc.language); };
  const removeSeg = (id: string) => { if (!source || !doc) return; useStore.getState().setTranscriptSegments(source.id, doc.segments.filter(s => s.id !== id), 'manual', doc.language); };
  const addSeg = () => { if (!source) return; const last = segments[segments.length - 1]; const start = last ? last.end + 0.2 : 0; useStore.getState().setTranscriptSegments(source.id, [...segments, { id: uid('seg'), start, end: start + 2.5, text: 'New transcript line' }], 'manual', doc?.language || language); };
  const captions = [...project.captions].sort((a, b) => a.start - b.start); const fps = project.settings.fps;
  return (
    <div className="ai-captions">
      <div className="ai-cap-col transcripts">
        <div className="ai-panel-head"><div><Captions size={14} /><strong>Transcripts</strong><span>{Object.keys(project.transcripts).length} transcript{Object.keys(project.transcripts).length === 1 ? '' : 's'} in project</span></div><Button size="xs" variant="outline" icon={<Play size={11} />} disabled={!source} onClick={() => { if (source) { useStore.getState().selectMedia(source.id, { showInSource: true }); onOpenSource(); } }}>Open in Source Viewer</Button></div>
        <div className="ai-cap-source-row">
          <div className="ai-cap-source-select"><label>Source clip</label><Select value={source?.id || ''} onChange={v => { setSourceId(v); setMessage(null); }} options={sources.map(m => ({ value: m.id, label: `${m.name}${project.transcripts[m.id] ? ' · transcript' : ''}` }))} /></div>
          <div className="ai-cap-lang"><label>Language</label><Select value={language} onChange={setLanguage} options={['Auto', 'English', 'Spanish', 'French', 'German', 'Portuguese', 'Japanese', 'Italian'].map(l => ({ value: l, label: l }))} /></div>
          <Button variant="primary" size="sm" icon={busy ? <Loader2 size={12} className="spin" /> : <Sparkles size={12} />} disabled={!source || !canTranscribe || busy} onClick={() => { void transcribe(); }}>{busy ? 'Transcribing…' : 'Transcribe with AI'}</Button>
        </div>
        {!canTranscribe && <div className="ai-inline-note"><Info size={13} /><span>Automatic transcription needs an OpenAI or Custom OpenAI-compatible provider with a transcription model. <button type="button" onClick={() => useStore.getState().setModal('settings')}>Open AI Provider settings</button>. You can still edit the existing transcript and build subtitles locally.</span></div>}
        {message && <div className={`test-result ${message.ok ? 'ok' : 'fail'}`}>{message.ok ? <Check size={13} /> : <TriangleAlert size={13} />}<span>{message.text}</span></div>}
        <div className="ai-transcript-meta">{doc ? <><Badge tone={doc.source === 'ai' ? 'green' : doc.source === 'manual' ? 'accent' : 'blue'}>{doc.source === 'ai' ? 'AI transcription' : doc.source === 'manual' ? 'Edited manually' : 'Bundled demo transcript'}</Badge><span>{segments.length} segments · {doc.language}</span></> : <><Badge tone="default">No transcript</Badge><span>Transcribe this clip or import a clip with speech.</span></>}</div>
        <div className="ai-transcript-list">
          {segments.map((seg, i) => (
            <div key={seg.id} className="ai-seg">
              <div className="ai-seg-time"><span>{i + 1}</span><em>{formatClock(seg.start)} → {formatClock(seg.end)}</em></div>
              <input className="plain-input sm" defaultValue={seg.text} key={`${seg.id}:${seg.text}`} onBlur={e => { if (e.target.value.trim() !== seg.text) updateSeg(seg.id, { text: e.target.value.trim() }); }} />
              <div className="ai-seg-time-edit"><input className="plain-input xs mono" type="number" step={0.1} min={0} defaultValue={seg.start.toFixed(2)} onBlur={e => { const v = Math.max(0, Number(e.target.value)); if (v !== seg.start) updateSeg(seg.id, { start: Math.min(v, seg.end - 0.1) }); }} /><span>→</span><input className="plain-input xs mono" type="number" step={0.1} min={0.1} defaultValue={seg.end.toFixed(2)} onBlur={e => { const v = Math.max(0.1, Number(e.target.value)); if (v !== seg.end) updateSeg(seg.id, { end: Math.max(v, seg.start + 0.1) }); }} /></div>
              <button type="button" className="mini-icon danger" title="Delete segment" onClick={() => removeSeg(seg.id)}><Trash2 size={11} /></button>
            </div>
          ))}
          {segments.length === 0 && <div className="ai-empty-inline"><FileText size={16} /><span>No transcript segments for “{source?.name || 'this clip'}”.</span></div>}
        </div>
        <div className="ai-transcript-foot"><Button size="sm" variant="outline" icon={<Plus size={12} />} disabled={!source} onClick={addSeg}>Add Segment</Button><span>Edits autosave with the project.</span></div>
      </div>
      <div className="ai-cap-col subtitles">
        <div className="ai-panel-head"><div><Film size={14} /><strong>Timeline Subtitles</strong><span>{captions.length} cue{captions.length === 1 ? '' : 's'} · {captions.filter(c => c.enabled).length} enabled</span></div><div className="ai-cap-head-btns"><Button size="xs" variant="outline" icon={<Plus size={11} />} onClick={() => useStore.getState().addCaption()}>Cue at Playhead</Button><Button size="xs" variant="primary" icon={<Wand2 size={11} />} onClick={() => { useStore.getState().generateCaptions(true); }}>Generate from Transcripts</Button></div></div>
        <div className="ai-inline-note subtle"><Info size={13} /><span>Captions are generated from every transcript segment that overlaps a video clip on the timeline. Subtitle preview follows the viewer caption toggle; burn-in is enabled on the Deliver page.</span></div>
        <div className="ai-subtitle-list">
          {captions.length === 0 && <div className="ai-empty-inline"><Captions size={18} /><span>No subtitle cues yet. Select a clip with a transcript and press “Generate from Transcripts”.</span></div>}
          {captions.map(c => (
            <div key={c.id} className={`ai-cue ${c.enabled ? '' : 'disabled'}`}>
              <div className="ai-cue-head"><span className="ai-cue-tc">{timecode(c.start, fps)} → {timecode(c.end, fps)}</span><em>{(Math.max(0, c.end - c.start) / fps).toFixed(2)} s</em><label className="ai-cue-toggle" title="Enable or disable this cue"><input type="checkbox" checked={c.enabled} onChange={e => useStore.getState().updateCaption(c.id, { enabled: e.target.checked })} />Show</label><button type="button" className="mini-icon danger" title="Delete cue" onClick={() => useStore.getState().removeCaption(c.id)}><Trash2 size={11} /></button></div>
              <textarea className="plain-input ai-cue-text" rows={2} defaultValue={c.text} key={`${c.id}:${c.text}`} onBlur={e => { const v = e.target.value.trim(); if (v && v !== c.text) useStore.getState().updateCaption(c.id, { text: v }); }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ================= Scene Detection ================= */
function ScenesPanel() {
  const project = useStore(s => s.project); const selectedClipId = useStore(s => s.selectedClipId); const [clipId, setClipId] = useState<string>(''); const [running, setRunning] = useState(false); const [progress, setProgress] = useState(0); const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const videoClips = useMemo(() => (project?.clips || []).filter(c => c.kind === 'video').sort((a, b) => a.start - b.start), [project?.clips]);
  useEffect(() => { if (clipId && videoClips.some(c => c.id === clipId)) return; const sel = videoClips.find(c => c.id === selectedClipId); if (sel) setClipId(sel.id); else if (videoClips.length) setClipId(videoClips[0].id); }, [selectedClipId, videoClips.length]);
  if (!project) return null;
  const clip = videoClips.find(c => c.id === clipId) || videoClips[0] || null; const media = clip ? project.media.find(m => m.id === clip.mediaId) : null; const fps = project.settings.fps;
  const sceneMarkers = project.markers.filter(m => m.source === 'scene-detect').sort((a, b) => a.time - b.time);
  const run = async () => { if (!clip || running) return; setRunning(true); setProgress(0); setResult(null); try { const r = await detectScenesForClip(clip.id, p => setProgress(p)); setResult({ ok: r.ok, text: r.message }); if (r.ok) useStore.getState().toast(r.message, r.detected ? 'success' : 'info'); } catch (err) { setResult({ ok: false, text: (err as Error).message }); } finally { setRunning(false); setProgress(0); } };
  return (
    <div className="ai-scenes">
      <div className="ai-scenes-head">
        <div className="ai-scenes-intro"><div className="ai-welcome-mark"><ScanSearch size={20} /></div><div><h3>Scene Detection</h3><p>Real local analysis: the clip is sampled frame-by-frame in the browser and frame-to-frame visual change is scored. Hard cuts above an adaptive threshold become timeline markers. No provider is required.</p></div></div>
        <div className="ai-scenes-controls">
          <div className="ai-scenes-clip"><label>Clip to analyse</label><Select value={clip?.id || ''} onChange={v => { setClipId(v); setResult(null); }} options={videoClips.map(c => ({ value: c.id, label: `${c.trackId} · ${c.name} · ${formatClock(c.duration / fps)}` }))} /></div>
          <Button variant="primary" size="md" icon={running ? <Loader2 size={14} className="spin" /> : <ScanSearch size={14} />} disabled={!clip || running} onClick={() => { void run(); }}>{running ? `Analysing… ${progress}%` : 'Analyse & Add Scene Markers'}</Button>
        </div>
        {clip && <div className="ai-scene-facts"><span><b>Clip</b>{clip.name} ({clip.trackId})</span><span><b>Source</b>{media?.name || '—'}</span><span><b>Duration</b>{formatClock(clip.duration / fps)}</span><span><b>Samples</b>~{Math.max(1, Math.round(Math.min(140, clip.duration / fps / 0.25)))} frames</span><span><b>Browser source</b>{media?.proxyUrl ? '720p proxy' : 'direct media'}</span></div>}
        {running && <div className="ai-progress"><div className="ai-progress-track"><i style={{ width: `${progress}%` }} /></div><span>Sampling frames and scoring discontinuities… {progress}%</span></div>}
        {result && <div className={`test-result ${result.ok ? 'ok' : 'fail'}`}>{result.ok ? <Check size={13} /> : <TriangleAlert size={13} />}<span>{result.text}</span></div>}
        <div className="ai-inline-note"><Info size={13} /><span>Detection finds hard cuts on the sampled grid. Slow fades, dissolves, whip pans and flash frames can be missed, and single-shot clips with camera motion should return no cuts. Existing auto-detected markers on the clip are replaced; user markers are kept.</span></div>
      </div>
      <div className="ai-scenes-markers">
        <div className="ai-panel-head"><div><Lightbulb size={14} /><strong>Detected Scene Markers</strong><span>{sceneMarkers.length} auto marker{sceneMarkers.length === 1 ? '' : 's'}</span></div>{sceneMarkers.length > 0 && <Button size="xs" variant="ghost" icon={<Trash2 size={11} />} onClick={() => { for (const m of sceneMarkers) useStore.getState().removeMarkerById(m.id); useStore.getState().toast('Auto-detected scene markers removed.', 'info'); }}>Clear Auto Markers</Button>}</div>
        {sceneMarkers.length === 0 ? <EmptyState icon={<ScanSearch size={22} />} title="No detected scene markers yet" text="Choose a video clip above and run analysis. Markers appear on the timeline at each detected cut and in this list." /> : (
          <div className="ai-scene-list">{sceneMarkers.map((m, i) => <div key={m.id} className="ai-scene-row"><span className="ai-scene-num">{String(i + 1).padStart(2, '0')}</span><div><strong>{m.name}</strong><em>{timecode(m.time, fps)} · {m.note || 'Detected cut'}</em></div><Button size="xs" variant="outline" onClick={() => useStore.getState().setPlayhead(m.time)}>Go to</Button><Button size="xs" variant="ghost" title="Delete marker" onClick={() => useStore.getState().removeMarkerById(m.id)}><Trash2 size={11} /></Button></div>)}</div>
        )}
        {project.markers.some(m => m.source !== 'scene-detect') && <div className="ai-scene-user"><span className="section-label">User markers on timeline</span>{project.markers.filter(m => m.source !== 'scene-detect').sort((a, b) => a.time - b.time).slice(0, 8).map(m => <button key={m.id} type="button" onClick={() => useStore.getState().setPlayhead(m.time)}><i style={{ background: m.color === 'Cyan' ? '#45c7d6' : '#ff8a3d' }} />{m.name}<em>{timecode(m.time, fps)}</em></button>)}</div>}
      </div>
    </div>
  );
}

/* ================= Suggestions ================= */
function SuggestionsPanel() {
  const project = useStore(s => s.project); const [nonce, setNonce] = useState(0); const [busyId, setBusyId] = useState<string | null>(null); const [last, setLast] = useState<{ ok: boolean; text: string } | null>(null);
  const list = useMemo(() => project ? getEditingSuggestions(project) : [], [project, nonce]);
  if (!project) return null;
  const apply = async (s: Suggestion) => { if (!s.action) return; setBusyId(s.id); setLast(null); const r = await executeEditorCommand(s.action.type, s.action.params || {}); setLast({ ok: r.ok, text: r.ok ? (r.message || `${s.title} applied.`) : (r.error || 'Command failed.') }); setBusyId(null); setNonce(n => n + 1); };
  const counts = { warning: list.filter(s => s.severity === 'warning').length, tip: list.filter(s => s.severity === 'tip').length, info: list.filter(s => s.severity === 'info').length };
  return (
    <div className="ai-suggest">
      <div className="ai-suggest-head"><div><div className="ai-welcome-mark"><Lightbulb size={20} /></div><div><h3>Editing Suggestions</h3><p>Rule-based review of the shared project: pacing, grade consistency, transitions, titles, markers, music coverage, fades, ambience, captions and unused selects. Each suggestion can be applied as a real edit.</p></div></div><div className="ai-suggest-head-actions"><Badge tone="red">{counts.warning} warning{counts.warning === 1 ? '' : 's'}</Badge><Badge tone="accent">{counts.tip} tip{counts.tip === 1 ? '' : 's'}</Badge><Badge tone="blue">{counts.info} insight{counts.info === 1 ? '' : 's'}</Badge><Button size="sm" variant="outline" icon={<RefreshCw size={12} />} onClick={() => setNonce(n => n + 1)}>Re-analyse</Button></div></div>
      {last && <div className={`test-result ${last.ok ? 'ok' : 'fail'}`}>{last.ok ? <Check size={13} /> : <TriangleAlert size={13} />}<span>{last.text}</span></div>}
      <div className="ai-suggest-list">
        {list.length === 0 && <EmptyState icon={<Lightbulb size={22} />} title="No suggestions right now" text="The timeline looks balanced for pacing, sound, titles and captions. Add more material and re-analyse." />}
        {list.map(s => (
          <div key={s.id} className={`ai-suggest-card sev-${s.severity}`}>
            <div className="ai-suggest-icon">{s.severity === 'warning' ? <TriangleAlert size={15} /> : s.severity === 'tip' ? <Lightbulb size={15} /> : <Info size={15} />}</div>
            <div className="ai-suggest-body"><div className="ai-suggest-title"><strong>{s.title}</strong><Badge tone={s.severity === 'warning' ? 'yellow' : s.severity === 'tip' ? 'accent' : 'blue'}>{s.severity === 'warning' ? 'Worth fixing' : s.severity === 'tip' ? 'Suggestion' : 'Insight'}</Badge></div><p>{s.detail}</p>{s.action && <div className="ai-suggest-action"><Button size="sm" variant="primary" icon={busyId === s.id ? <Loader2 size={12} className="spin" /> : <Zap size={12} />} disabled={busyId !== null} onClick={() => { void apply(s); }}>{s.actionLabel || 'Apply'}</Button><code>{s.action.type}</code></div>}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ================= Smart Organize ================= */
const SUBJECT_BINS: Array<{ name: string; color: string; terms: string[] }> = [
  { name: 'Ridge & Sunrise', color: '#c49b4a', terms: ['ridge', 'mountain', 'peak', 'sunrise', 'first', 'light', 'dawn'] },
  { name: 'City & Night', color: '#8b6ee8', terms: ['neon', 'city', 'rain', 'meridian', 'night', 'street'] },
  { name: 'Ocean & Coast', color: '#3b82b8', terms: ['ocean', 'tide', 'basalt', 'sea', 'wave', 'coast', 'water'] },
  { name: 'People & Portrait', color: '#b8694e', terms: ['operator', 'portrait', 'people', 'person', 'camera', 'interview'] },
  { name: 'Roads & Desert', color: '#d1834b', terms: ['desert', 'road', 'dusk', 'drive', 'travel'] },
  { name: 'Aerial & Forest', color: '#3a9d7a', terms: ['forest', 'aerial', 'above', 'tree', 'green'] },
  { name: 'Music & Audio', color: '#3a8f9d', terms: ['music', 'amb', 'wind', 'sfx', 'riser', 'audio'] },
];
const TAG_STOP = new Set(['the', 'and', 'for', 'with', 'from', 'clip', 'video', 'film', 'final', 'export', 'render', 'mp4', 'mov', 'prores', 'h264', 'aac', 'cut', 'take', 'shot', 'scene']);
function OrganizePanel() {
  const project = useStore(s => s.project); const [last, setLast] = useState<{ ok: boolean; text: string } | null>(null);
  if (!project) return null;
  const media = project.media; const bins = project.bins; const untagged = media.filter(m => !m.tags.length); const unassigned = media.filter(m => !m.folderId); const used = new Set(project.clips.map(c => c.mediaId).filter(Boolean));
  const autoTag = () => {
    let tagged = 0, added = 0;
    useStore.getState().mutate('AI Auto-tag Media', p => ({ ...p, media: p.media.map(m => {
      const words = `${m.name} ${m.originalName || ''} ${m.description || ''} ${m.tags.join(' ')}`.toLowerCase().replace(/\.[a-z0-9]+$/g, '').replace(/[^a-z0-9]+/g, ' ').split(/\s+/).filter(w => w.length > 2 && !TAG_STOP.has(w) && !/^\d+$/.test(w) && !/^[a-z]\d{3}$/.test(w) && !/^c\d+$/.test(w));
      const set = new Set(m.tags.map(t => t.toLowerCase())); const before = set.size;
      for (const w of words) set.add(w); set.add(m.kind);
      if (m.kind === 'video') { if (m.width >= 3840) set.add('4k'); else if (m.width >= 1900) set.add('hd'); if (m.fps >= 50) set.add('high-frame-rate'); if (m.proxyUrl) set.add('proxy-ready'); if (/log|raw/i.test(m.colorSpace || '')) set.add('log'); if (m.camera) set.add(m.camera.toLowerCase().split(/\s+/)[0]); }
      if (m.favorite) set.add('favourite');
      const tags = Array.from(set).slice(0, 14); if (tags.length > before) { tagged++; added += tags.length - before; } return { ...m, tags };
    }) }));
    setLast({ ok: true, text: `Auto-tagged ${tagged} clip${tagged === 1 ? '' : 's'} with ${added} new keyword${added === 1 ? '' : 's'} from file names, descriptions, technical metadata and existing tags.` });
  };
  const binsByType = () => {
    const kinds: Array<{ kind: MediaItem['kind']; id: string; name: string; color: string }> = [{ kind: 'video', id: 'bin_type_video', name: 'Video', color: '#3b82b8' }, { kind: 'audio', id: 'bin_type_audio', name: 'Audio', color: '#3a8f9d' }, { kind: 'image', id: 'bin_type_image', name: 'Stills & Artwork', color: '#c49b4a' }];
    useStore.getState().mutate('Organize Bins by Type', p => ({ ...p, bins: [...p.bins.filter(b => !kinds.some(k => k.id === b.id) && !p.media.some(m => m.folderId === b.id) && !['bin_type_video', 'bin_type_audio', 'bin_type_image'].includes(b.id)), ...kinds.map(k => ({ id: k.id, name: k.name, color: k.color, parentId: null }))], media: p.media.map(m => ({ ...m, folderId: kinds.find(k => k.kind === m.kind)?.id || null })) }));
    useStore.getState().setActiveBin('all'); setLast({ ok: true, text: `Created Video, Audio and Stills & Artwork bins and moved ${media.length} clips into them.` });
  };
  const binsBySubject = () => {
    const groups = SUBJECT_BINS.map(s => ({ ...s, media: media.filter(m => s.terms.some(t => `${m.name} ${m.description || ''} ${m.tags.join(' ')}`.toLowerCase().includes(t))) })).filter(g => g.media.length > 0);
    if (!groups.length) { setLast({ ok: false, text: 'No subject keywords matched. Run Auto-tag first, or add descriptive tags to your clips.' }); return; }
    const ids = new Map<string, string>(); groups.forEach((g, i) => ids.set(g.name, `bin_subject_${i}_${Math.abs(g.name.split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7))}`));
    useStore.getState().mutate('Organize Bins by Subject', p => ({ ...p, bins: [...p.bins, ...groups.filter(g => !p.bins.some(b => b.name === g.name)).map(g => ({ id: ids.get(g.name)!, name: g.name, color: g.color, parentId: null }))], media: p.media.map(m => { const g = groups.find(x => x.media.some(mm => mm.id === m.id)); const bin = g ? p.bins.find(b => b.name === g.name) || { id: ids.get(g.name)! } : null; return bin ? { ...m, folderId: bin.id } : m; }) }));
    useStore.getState().setActiveBin('all'); setLast({ ok: true, text: `Sorted clips into ${groups.length} subject bin${groups.length === 1 ? '' : 's'}: ${groups.map(g => `${g.name} (${g.media.length})`).join(' · ')}. Any previous folder placement was replaced for matched clips.` });
  };
  const syncTagsToBins = () => {
    let changed = 0; useStore.getState().mutate('Auto-tag Unused Media', p => ({ ...p, media: p.media.map(m => { if (m.tags.length) return m; changed++; return { ...m, tags: [m.kind, 'unorganised'] }; }) })); setLast({ ok: true, text: changed ? `Tagged ${changed} untagged clip${changed === 1 ? '' : 's'} as “unorganised” so they can be filtered.` : 'Every clip already has at least one tag.' });
  };
  const subjectPreview = SUBJECT_BINS.map(s => ({ name: s.name, color: s.color, items: media.filter(m => s.terms.some(t => `${m.name} ${m.description || ''} ${m.tags.join(' ')}`.toLowerCase().includes(t))) })).filter(g => g.items.length);
  return (
    <div className="ai-organize">
      <div className="ai-organize-head"><div><div className="ai-welcome-mark"><FolderKanban size={20} /></div><div><h3>Smart Organize</h3><p>AI-assisted media organization using local analysis of names, descriptions, tags and technical metadata to tag clips and build bins. No provider is required.</p></div></div></div>
      {last && <div className={`test-result ${last.ok ? 'ok' : 'fail'}`}>{last.ok ? <Check size={13} /> : <TriangleAlert size={13} />}<span>{last.text}</span></div>}
      <div className="ai-org-stats"><div><span>Clips</span><b>{media.length}</b><em>{media.filter(m => m.kind === 'video').length} video · {media.filter(m => m.kind === 'audio').length} audio · {media.filter(m => m.kind === 'image').length} still</em></div><div><span>Bins</span><b>{bins.length}</b><em>{unassigned.length} clips not in a bin</em></div><div><span>Tags</span><b>{media.reduce((n, m) => n + m.tags.length, 0)}</b><em>{untagged.length} clips untagged</em></div><div><span>Unused</span><b>{media.filter(m => !used.has(m.id)).length}</b><em>not on the timeline</em></div></div>
      <div className="ai-org-actions">
        <div className="ai-org-action-card"><div className="ai-org-action-icon"><Tag size={16} /></div><div><strong>Auto-tag clips</strong><p>Extract keywords from names, descriptions and technical metadata (resolution, HDR-style tags, proxy, camera, frame rate).</p><Button size="sm" variant="primary" icon={<Sparkles size={12} />} onClick={autoTag}>Auto-tag All Media</Button></div></div>
        <div className="ai-org-action-card"><div className="ai-org-action-icon"><FolderKanban size={16} /></div><div><strong>Group into subject bins</strong><p>Detect subjects such as Ridge &amp; Sunrise, City &amp; Night, Ocean &amp; Coast, People, Desert Roads and Aerial Forest, then create or reuse bins.</p><Button size="sm" variant="primary" icon={<Sparkles size={12} />} onClick={binsBySubject}>Organize by Subject</Button></div></div>
        <div className="ai-org-action-card"><div className="ai-org-action-icon"><Layers size={16} /></div><div><strong>Bins by media type</strong><p>Create Video, Audio and Stills &amp; Artwork bins and move every clip into the matching bin.</p><Button size="sm" variant="outline" icon={<FolderPlus size={12} />} onClick={binsByType}>Organize by Type</Button></div></div>
        <div className="ai-org-action-card"><div className="ai-org-action-icon"><Tag size={16} /></div><div><strong>Flag unorganised clips</strong><p>Any clip without tags gets an “unorganised” tag so it can be found quickly in the Media Pool search.</p><Button size="sm" variant="outline" icon={<Tag size={12} />} onClick={syncTagsToBins}>Tag Untagged Clips</Button></div></div>
      </div>
      <div className="ai-org-preview">
        <div className="section-label">Suggested subject groups</div>
        <div className="ai-org-groups">{subjectPreview.map(g => <div key={g.name} className="ai-org-group"><div className="ai-org-group-head"><i style={{ background: g.color }} /><strong>{g.name}</strong><em>{g.items.length}</em></div><div className="ai-org-group-items">{g.items.slice(0, 5).map(m => <span key={m.id}>{m.name}</span>)}{g.items.length > 5 && <span>+{g.items.length - 5} more</span>}</div></div>)}{subjectPreview.length === 0 && <span className="muted-sm">No subject groups detected yet. Auto-tag clips or add tags in the Media Pool.</span>}</div>
      </div>
      <div className="ai-org-table"><div className="section-label">Current media organisation</div>{media.map(m => <div key={m.id} className="ai-org-row"><img src={m.thumbUrl} alt="" /><div className="ai-org-row-name"><strong>{m.name}</strong><span>{m.kind} · {m.codec}</span></div><div className="ai-org-row-tags">{m.tags.slice(0, 6).map(t => <span key={t}>#{t}</span>)}{m.tags.length === 0 && <em>No tags</em>}</div><div className="ai-org-row-bin">{m.folderId ? <><FolderKanban size={11} /><span>{bins.find(b => b.id === m.folderId)?.name || 'Bin'}</span></> : <em>No bin</em>}</div><div className="ai-org-row-used">{used.has(m.id) ? <Badge tone="green">Used</Badge> : <Badge tone="default">Unused</Badge>}</div></div>)}</div>
    </div>
  );
}

/* ================= Automation & MCP ================= */
const CMD_EXAMPLES: Record<string, Record<string, unknown>> = {
  'project.get_state': {}, 'project.rename': { name: 'First Light — Festival Cut' }, 'project.save': {}, 'playback.set_playhead': { seconds: 12 }, 'selection.select_clip': { name: 'ridge' },
  'timeline.add_marker': { timeSec: 10, name: 'Act 2', color: 'Cyan', note: 'Added from the command console' }, 'timeline.remove_marker': { name: 'Act 2' }, 'timeline.split': { seconds: 8 },
  'timeline.trim': { edge: 'right', frames: -24 }, 'timeline.move_clip': { startSec: 4 }, 'timeline.delete_clip': { ripple: true },
  'timeline.add_title': { text: 'CHAPTER TWO', subtext: 'THE CITY AT NIGHT', styleId: 'chapter', atSec: 12, durationSec: 3 },
  'timeline.add_media': { mediaName: 'forest', mode: 'append' }, 'timeline.set_clip_grade': { grade: { lut: 'film-teal-orange' } }, 'timeline.add_transition': { type: 'Dip to Black', placement: 'out', durationFrames: 16 },
  'timeline.set_clip_audio': { fadeOutFrames: 36 }, 'captions.generate': {}, 'markers.detect_scenes': {}, 'export.render': { format: 'mp4', codec: 'h264', quality: 'Draft', width: 1280, height: 720, fileName: 'Automation_Test' }, 'workspace.open': { workspace: 'color' }, batch: { commands: [] },
};
const BATCH_EDIT = [{ type: 'timeline.add_title', params: { text: 'CHAPTER TWO', subtext: 'THE CITY AT NIGHT', styleId: 'chapter', atSec: 12, durationSec: 3 } }, { type: 'timeline.add_marker', params: { timeSec: 12, name: 'Chapter Two', color: 'Cyan' } }, { type: 'timeline.set_clip_grade', params: { name: 'neon', grade: { lut: 'nightfall' } } }, { type: 'captions.generate', params: {} }, { type: 'project.save', params: {} }];
const BATCH_RENDER = [...BATCH_EDIT.slice(0, 3), { type: 'export.render', params: { format: 'mp4', codec: 'h264', quality: 'Draft', width: 1280, height: 720, fileName: 'Batch_Render', wait: true } }, { type: 'project.save', params: {} }];
const MCP_SNIPPET = `{\n  "mcpServers": {\n    "resolve-studio": {\n      "command": "node",\n      "args": ["/absolute/path/to/resolve-studio/automation/mcp-server.mjs"]\n    }\n  }\n}`;
function AutomationPanel() {
  const project = useStore(s => s.project); const info = useStore(s => s.automationInfo);
  const [sub, setSub] = useState<'console' | 'batch' | 'bridge' | 'reference'>('console'); const [catalog, setCatalog] = useState<Array<{ type: string; description: string; params: Record<string, unknown> }>>([]);
  const [cmdType, setCmdType] = useState('project.get_state'); const [paramsText, setParamsText] = useState('{}'); const [running, setRunning] = useState(false); const [result, setResult] = useState<{ ok: boolean; text: string; json?: string } | null>(null); const [log, setLog] = useState<Array<{ ok: boolean; text: string; time: string }>>([]);
  const [batchText, setBatchText] = useState(JSON.stringify(BATCH_EDIT, null, 2)); const [batchRunning, setBatchRunning] = useState(false); const [batchLog, setBatchLog] = useState<Array<{ ok: boolean; text: string; detail?: string }>>([]);
  const types = useMemo(() => catalog.length ? catalog.map(c => c.type) : Object.keys(CMD_EXAMPLES), [catalog]);
  useEffect(() => { api.automationCommands().then(r => setCatalog(r.commands || [])).catch(() => { /* fallback examples */ }); useStore.getState().refreshAutomationInfo(); }, []);
  const selectType = (t: string) => { setCmdType(t); setParamsText(JSON.stringify(CMD_EXAMPLES[t] || {}, null, 2)); setResult(null); };
  const runCmd = async () => {
    if (running) return; let params: Record<string, unknown>; try { params = paramsText.trim() ? JSON.parse(paramsText) : {}; } catch (err) { setResult({ ok: false, text: `Invalid JSON in parameters: ${(err as Error).message}` }); return; }
    if (typeof params !== 'object' || Array.isArray(params) || params === null) { setResult({ ok: false, text: 'Parameters must be a JSON object, for example {"seconds": 12}.' }); return; }
    setRunning(true); setResult(null); const started = performance.now();
    const r = await executeEditorCommand(cmdType, params); const ms = Math.round(performance.now() - started);
    const json = JSON.stringify(r.result ?? (r.ok ? null : { error: r.error }), null, 2);
    setResult({ ok: r.ok, text: `${r.ok ? (r.message || 'Command completed.') : (r.error || 'Command failed.')} (${ms} ms)`, json });
    setLog(l => [{ ok: r.ok, text: `${cmdType} — ${r.ok ? (r.message || 'ok') : (r.error || 'failed')} · ${ms} ms`, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) }, ...l].slice(0, 20)); setRunning(false);
  };
  const runBatch = async () => {
    if (batchRunning) return; let commands: Array<{ type: string; params?: Record<string, unknown> }>; try { const parsed = JSON.parse(batchText); commands = Array.isArray(parsed) ? parsed : parsed.commands; if (!Array.isArray(commands)) throw new Error('Expected a JSON array of commands.'); } catch (err) { setBatchLog([{ ok: false, text: `Invalid batch JSON: ${(err as Error).message}` }]); return; }
    if (!commands.length) { setBatchLog([{ ok: false, text: 'The batch has no commands.' }]); return; }
    setBatchRunning(true); const lines: Array<{ ok: boolean; text: string; detail?: string }> = [];
    for (let i = 0; i < commands.length; i++) {
      const cmd = commands[i]; lines.push({ ok: true, text: `▸ ${i + 1}/${commands.length} ${cmd.type} — running…` }); setBatchLog([...lines]);
      const started = performance.now(); const r = await executeEditorCommand(cmd.type, cmd.params || {}, 1); const ms = Math.round(performance.now() - started);
      lines[lines.length - 1] = { ok: r.ok, text: `${r.ok ? '✓' : '✕'} ${i + 1}/${commands.length} ${cmd.type} — ${r.ok ? (r.message || 'ok') : (r.error || 'failed')} · ${ms} ms`, detail: r.ok && r.result ? JSON.stringify(r.result).slice(0, 600) : undefined }; setBatchLog([...lines]);
    }
    const failed = lines.filter(l => !l.ok).length; useStore.getState().toast(failed ? `Batch finished with ${failed} failed command${failed > 1 ? 's' : ''}.` : 'Batch completed. All commands succeeded.', failed ? 'warning' : 'success'); setBatchRunning(false); setRunning(false);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(MCP_SNIPPET); useStore.getState().toast('MCP configuration copied.', 'success'); } catch { useStore.getState().toast('Clipboard is not available here.', 'warning'); } };
  if (!project) return null;
  return (
    <div className="ai-automation">
      <div className="ai-auto-head"><div><div className="ai-welcome-mark"><Zap size={20} /></div><div><h3>Automation &amp; MCP</h3><p>Run scriptable editing actions against the open project, chain them into batches, and let external agents drive the studio through the local MCP bridge. Every command returns the real result.</p></div></div><div className="ai-auto-subtabs">{([['console', 'Command Console'], ['batch', 'Batch Processing'], ['bridge', 'MCP Bridge'], ['reference', 'Command Reference']] as Array<[typeof sub, string]>).map(([id, label]) => <button key={id} type="button" className={sub === id ? 'active' : ''} onClick={() => setSub(id)}>{label}</button>)}</div></div>
      {sub === 'console' && (
        <div className="ai-auto-console">
          <div className="ai-auto-form">
            <div className="ai-auto-field"><label>Command</label><Select value={cmdType} onChange={selectType} options={types.map(t => ({ value: t, label: t }))} /></div>
            <div className="ai-auto-desc">{catalog.find(c => c.type === cmdType)?.description || 'Choose a command. Edit the JSON parameters, then run it on the open project.'}</div>
            <div className="ai-auto-field"><label>Parameters (JSON)</label><textarea className="plain-input mono ai-auto-json" rows={8} value={paramsText} onChange={e => setParamsText(e.target.value)} spellCheck={false} /></div>
            <div className="ai-auto-form-actions"><Button variant="primary" icon={running ? <Loader2 size={13} className="spin" /> : <Play size={13} />} disabled={running} onClick={() => { void runCmd(); }}>{running ? 'Running…' : 'Run Command'}</Button><Button variant="ghost" onClick={() => setParamsText(JSON.stringify(CMD_EXAMPLES[cmdType] || {}, null, 2))}>Reset Example</Button></div>
            {result && <div className={`ai-auto-result ${result.ok ? 'ok' : 'fail'}`}><div className="ai-auto-result-head">{result.ok ? <Check size={13} /> : <TriangleAlert size={13} />}<span>{result.text}</span></div>{result.json && result.json !== 'null' && <pre>{result.json}</pre>}</div>}
          </div>
          <div className="ai-auto-log"><div className="section-label">Session Log</div>{log.length === 0 ? <div className="ai-empty-inline"><Terminal size={15} /><span>No commands run in this session yet.</span></div> : log.map((l, i) => <div key={i} className={`ai-auto-log-row ${l.ok ? 'ok' : 'fail'}`}><span>{l.time}</span><p>{l.text}</p></div>)}</div>
        </div>
      )}
      {sub === 'batch' && (
        <div className="ai-auto-batch">
          <div className="ai-auto-batch-top"><div><strong>Batch script</strong><span>JSON array of {`{ type, params }`} commands, executed sequentially with undo support. Include <code>export.render</code> to batch-render; the queue shows progress on Deliver.</span></div><div className="ai-auto-batch-btns"><Button size="xs" variant="outline" onClick={() => setBatchText(JSON.stringify(BATCH_EDIT, null, 2))}>Load Edit Batch</Button><Button size="xs" variant="outline" onClick={() => setBatchText(JSON.stringify(BATCH_RENDER, null, 2))}>Load Edit + Render Batch</Button><Button size="sm" variant="primary" icon={batchRunning ? <Loader2 size={12} className="spin" /> : <Rocket size={12} />} disabled={batchRunning} onClick={() => { void runBatch(); }}>{batchRunning ? 'Running Batch…' : 'Run Batch'}</Button></div></div>
          <div className="ai-auto-batch-grid"><textarea className="plain-input mono ai-auto-json" rows={16} value={batchText} onChange={e => setBatchText(e.target.value)} spellCheck={false} /><div className="ai-auto-batch-log"><div className="section-label">Batch Results</div>{batchLog.length === 0 ? <div className="ai-empty-inline"><Layers size={15} /><span>Load a batch or write your own, then press Run Batch.</span></div> : batchLog.map((l, i) => <div key={i} className={`ai-batch-line ${l.ok ? 'ok' : 'fail'}`}><span>{l.text}</span>{l.detail && <em>{l.detail}</em>}</div>)}</div></div>
          <div className="ai-inline-note"><Info size={13} /><span>A batch stops reporting at the first failures but continues running later commands so you can see every result. Batch render waits for FFmpeg to finish (up to 5 minutes per render); keep this tab open.</span></div>
        </div>
      )}
      {sub === 'bridge' && (
        <div className="ai-auto-bridge">
          <div className="auto-cards"><div className="auto-card"><span className="auto-card-label">MCP bridge</span><strong>{info?.enabled ? 'Enabled' : 'Disabled'}</strong><em>token ends ····{info?.tokenTail || '—'}</em></div><div className="auto-card"><span className="auto-card-label">Pending commands</span><strong>{info?.pending ?? 0}</strong><em>commands wait up to 90 s</em></div><div className="auto-card"><span className="auto-card-label">Transport</span><strong>stdio + HTTP</strong><em>JSON-RPC 2.0 · POST /api/automation/execute</em></div></div>
          <div className="ai-bridge-block"><div className="ai-bridge-head"><strong><Terminal size={13} />MCP client configuration</strong><Button size="xs" variant="outline" icon={<Copy size={11} />} onClick={() => { void copy(); }}>Copy JSON</Button></div><pre className="code-block">{MCP_SNIPPET}</pre></div>
          <div className="ai-bridge-grid">
            <div className="ai-bridge-card"><strong>1 · Keep the studio open</strong><p>Start the app with <code>npm start</code> or <code>npm run preview</code> and leave the studio open in a browser tab. Commands execute inside that tab against the open project.</p></div>
            <div className="ai-bridge-card"><strong>2 · Register the MCP server</strong><p>Add the JSON above to your agent’s MCP configuration and replace the path with this project folder. The server is <code>automation/mcp-server.mjs</code>; it exposes tools to inspect state, run commands, batch edits and render.</p></div>
            <div className="ai-bridge-card"><strong>3 · Or script it over HTTP</strong><p>Send <code>{`{ "type": "timeline.add_marker", "params": { "timeSec": 12 } }`}</code> to <code>/api/automation/execute</code> with <code>Authorization: Bearer &lt;token&gt;</code>. The token lives in <code>data/settings.json</code> and never leaves the server except when you read that file.</p></div>
            <div className="ai-bridge-card"><strong>4 · Test the stdio server</strong><p>Run <code>npm run mcp</code> for a JSON-RPC session, or ask an MCP-capable agent to call <code>resolve_studio_get_state</code> first to confirm the bridge is live.</p></div>
          </div>
          <div className="ai-inline-note"><Info size={13} /><span>The MCP server reads the local token from <code>data/settings.json</code> and calls the studio at <code>http://127.0.0.1:3000</code>. Set <code>RESOLVE_STUDIO_URL</code> when using another port. Provider keys are never shared with MCP clients.</span></div>
        </div>
      )}
      {sub === 'reference' && (
        <div className="ai-auto-reference"><div className="ai-inline-note subtle"><Info size={13} /><span>{types.length} commands available. Click a command to load it in the console with an example payload.</span></div><div className="ai-ref-list">{catalog.length === 0 && types.map(t => <button key={t} type="button" className="ai-ref-row" onClick={() => { selectType(t); setSub('console'); }}><code>{t}</code><span>Load example →</span></button>)}{catalog.map(c => <button key={c.type} type="button" className="ai-ref-row" onClick={() => { selectType(c.type); setSub('console'); }}><code>{c.type}</code><span>{c.description}</span><ChevronRight size={12} /></button>)}</div></div>
      )}
    </div>
  );
}

/* ================= AI Workspace shell ================= */
export function AIWorkspace() {
  const project = useStore(s => s.project); const provider = useStore(s => s.aiConfig); const layout = useStore(s => s.layout); const setLayout = useStore(s => s.setLayout); const [tab, setTab] = useState<AITab>('assistant');
  useEffect(() => { useStore.getState().refreshAIConfig(); }, []);
  if (!project) return null;
  const current = AI_TABS.find(t => t.id === tab) || AI_TABS[0];
  const openSource = () => useStore.getState().setWorkspace('media');
  const providerLabel = provider?.configured ? `${provider.provider}${provider.model ? ` · ${provider.model}` : ''}` : 'Local tools only';
  return (
    <div className="workspace ws-ai">
      <div className="ws-ai-left" style={{ width: layout.aiLeft }}>
        <div className="ai-side-head"><div className="ai-side-title"><div className="ai-side-mark"><Sparkles size={15} /></div><div><strong>AI Studio</strong><span>Intelligence &amp; automation</span></div></div></div>
        <div className={`ai-provider-card ${provider?.configured ? 'on' : ''}`}><div className="ai-provider-top"><span className="ai-provider-dot" /><strong>{provider?.configured ? 'AI Provider connected' : 'No AI provider'}</strong></div><p>{provider?.configured ? providerLabel : 'Local tools work now. Connect a provider for free-form chat and transcription.'}</p><Button size="xs" variant="outline" icon={<Settings size={11} />} onClick={() => useStore.getState().setModal('settings')}>{provider?.configured ? 'Manage Provider' : 'Configure Provider'}</Button></div>
        <nav className="ai-nav">{AI_TABS.map(t => <button key={t.id} type="button" className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}><span className="ai-nav-icon">{t.icon}</span><span className="ai-nav-text"><strong>{t.label}</strong><em>{t.short}</em></span></button>)}</nav>
        <div className="ai-side-foot"><div className="ai-side-foot-row"><Bot size={12} /><span>Shared project</span><b>{project.clips.length} clips</b></div><div className="ai-side-foot-row"><Captions size={12} /><span>Captions</span><b>{project.captions.length}</b></div><div className="ai-side-foot-row"><ScanSearch size={12} /><span>Scene markers</span><b>{project.markers.filter(m => m.source === 'scene-detect').length}</b></div></div>
      </div>
      <Splitter direction="vertical" onDrag={dx => setLayout({ aiLeft: clamp(layout.aiLeft + dx, 200, 360) })} />
      <div className="ws-ai-main">
        <div className="ai-main-head"><div className="ai-main-title"><span className="ai-main-icon">{current.icon}</span><div><strong>{current.label}</strong><span>{current.hint}</span></div></div><div className="ai-main-head-right"><Badge tone={provider?.configured ? 'green' : 'default'}>{provider?.configured ? 'Provider ready' : 'Local mode'}</Badge>{tab === 'assistant' && project.aiHistory.length > 0 && <Button size="xs" variant="ghost" icon={<Trash2 size={11} />} onClick={() => { if (window.confirm('Clear the assistant conversation for this project?')) useStore.getState().clearChat(); }}>Clear Chat</Button>}</div></div>
        <div className="ai-main-body">
          {tab === 'assistant' && <AssistantPanel />}
          {tab === 'search' && <FootageSearchPanel onOpenSource={openSource} />}
          {tab === 'captions' && <CaptionsPanel onOpenSource={openSource} />}
          {tab === 'scenes' && <ScenesPanel />}
          {tab === 'suggest' && <SuggestionsPanel />}
          {tab === 'organize' && <OrganizePanel />}
          {tab === 'automation' && <AutomationPanel />}
        </div>
      </div>
    </div>
  );
}
