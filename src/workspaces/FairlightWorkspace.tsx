import React, { useState } from 'react';
import { AudioLines, ChevronRight, Gauge, Headphones, Info, Layers, Loader2, Mic, Power, RotateCcw, Settings2, SlidersHorizontal, Speaker, TriangleAlert, Volume2, VolumeX, Waves } from 'lucide-react';
import { useStore } from '../store';
import { ProgramMonitor, useCaptionsPref } from '../components/Viewer';
import { Timeline } from '../components/Timeline';
import { Inspector } from '../components/Inspector';
import { AudioMeter } from '../components/AudioMeter';
import { Badge, Button, IconButton, Panel, Select, Slider, Splitter, TextInput, Toggle } from '../components/UI';
import { clamp } from '../lib/time';
import type { LoudnessResult, MixerStrip } from '../types';
import { api } from '../lib/api';

type MixerTab = 'mixer' | 'processors' | 'bus';

function panLabel(pan: number): string { const p = Math.round(pan * 100); return p === 0 ? 'C' : p < 0 ? `L ${Math.abs(p)}` : `R ${p}`; }
function dbLabel(db: number): string { return db <= -59.5 ? '−∞' : `${db > 0 ? '+' : ''}${db.toFixed(1)}`; }

function StripChannel({ strip, selected, onSelect }: { strip: MixerStrip; selected: boolean; onSelect: () => void }) {
  const update = (patch: Partial<MixerStrip>, key: string) => useStore.getState().updateStrip(strip.id, patch, `strip:${strip.id}:${key}`);
  return (
    <div className={`fl-strip ${selected ? 'selected' : ''}`} onClick={onSelect} title={`${strip.name} (${strip.trackId})`}>
      <div className="fl-strip-name" style={{ borderTopColor: strip.color }}><span>{strip.trackId}</span><strong>{strip.name}</strong></div>
      <div className="fl-pan" title="Pan — double-click to centre"><input type="range" min={-1} max={1} step={0.01} value={strip.pan} onChange={e => update({ pan: Number(e.target.value) }, 'pan')} onDoubleClick={() => update({ pan: 0 }, 'pan')} /><em>{panLabel(strip.pan)}</em></div>
      <div className="fl-proc-toggles">
        <button type="button" className={strip.eqEnabled ? 'on' : ''} title={`4-band EQ ${strip.eqEnabled ? 'enabled' : 'bypassed'} — click to toggle`} onClick={e => { e.stopPropagation(); update({ eqEnabled: !strip.eqEnabled }, 'eqEnabled'); }}>EQ</button>
        <button type="button" className={strip.compEnabled ? 'on dyn' : 'dyn'} title={`Compressor ${strip.compEnabled ? 'enabled' : 'bypassed'} — click to toggle`} onClick={e => { e.stopPropagation(); update({ compEnabled: !strip.compEnabled }, 'compEnabled'); }}>DYN</button>
      </div>
      <div className="fl-fader-row">
        <div className="fl-meter"><AudioMeter orientation="vertical" trackId={strip.trackId} height={136} width={18} channels={1} /></div>
        <div className="fl-fader-wrap">
          <input type="range" className="fl-fader" min={-60} max={12} step={0.5} value={strip.faderDb} onChange={e => update({ faderDb: Number(e.target.value) }, 'faderDb')} onDoubleClick={() => update({ faderDb: 0 }, 'faderDb')} title="Fader — double-click for 0 dB" />
          <em className="fl-db">{dbLabel(strip.faderDb)}</em>
        </div>
      </div>
      <div className="fl-strip-btns">
        <button type="button" className={`fl-mute ${strip.muted ? 'active' : ''}`} title="Mute track" onClick={e => { e.stopPropagation(); update({ muted: !strip.muted }, 'muted'); }}>M</button>
        <button type="button" className={`fl-solo ${strip.solo ? 'active' : ''}`} title="Solo track" onClick={e => { e.stopPropagation(); update({ solo: !strip.solo }, 'solo'); }}>S</button>
      </div>
      <div className="fl-strip-out" title="Output routing"><ChevronRight size={10} /><span>Master bus</span></div>
    </div>
  );
}

function MasterStrip() {
  const master = useStore(s => s.project?.mixer.master); const busName = useStore(s => s.project?.mixer.busName || 'Main 1'); if (!master) return null;
  const update = (patch: Partial<typeof master>, key: string) => useStore.getState().updateMaster(patch, `master:${key}`);
  return (
    <div className="fl-strip master">
      <div className="fl-strip-name master" style={{ borderTopColor: '#e8612c' }}><span>MASTER</span><strong>{busName}</strong></div>
      <div className="fl-master-flags"><Badge tone="accent">STEREO 2.0</Badge></div>
      <div className="fl-fader-row">
        <div className="fl-meter"><AudioMeter orientation="vertical" height={136} width={30} channels={2} showScale /></div>
        <div className="fl-fader-wrap">
          <input type="range" className="fl-fader" min={-60} max={12} step={0.5} value={master.faderDb} onChange={e => update({ faderDb: Number(e.target.value) }, 'faderDb')} onDoubleClick={() => update({ faderDb: 0 }, 'faderDb')} title="Master fader" />
          <em className="fl-db">{dbLabel(master.faderDb)}</em>
        </div>
      </div>
      <div className="fl-strip-btns">
        <button type="button" className={`fl-mute ${master.muted ? 'active' : ''}`} title="Mute master" onClick={() => update({ muted: !master.muted }, 'muted')}><VolumeX size={11} /></button>
        <button type="button" className={`fl-solo limiter ${master.limiter ? 'active' : ''}`} title={`Master brick-wall limiter ${master.limiter ? 'on' : 'off'}`} onClick={() => update({ limiter: !master.limiter }, 'limiter')}>LIM</button>
      </div>
      <div className="fl-master-flag">{master.limiter ? 'Limiter on' : 'Limiter off'} · {master.muted ? 'Muted' : 'Live'}</div>
    </div>
  );
}

function Processors({ strip }: { strip: MixerStrip | null }) {
  if (!strip) return <div className="fl-empty"><Settings2 size={20} /><strong>No channel selected</strong><span>Select a channel strip to edit its EQ and dynamics.</span></div>;
  const update = (patch: Partial<MixerStrip>, key: string) => useStore.getState().updateStrip(strip.id, patch, `strip:${strip.id}:${key}`);
  const eq = (i: number, patch: Partial<{ gain: number; freq: number; q: number }>, key: string) => useStore.getState().updateEqBand(strip.id, i, patch, `eq:${strip.id}:${i}:${key}`);
  const bandNames = ['Low Shelf', 'Low-Mid', 'High-Mid', 'High Shelf'];
  return (
    <div className="fl-processors">
      <div className="fl-proc-head"><span className="clip-dot" style={{ background: strip.color }} /><div><strong>{strip.name}</strong><span>{strip.trackId} · Channel processing</span></div><Badge tone="default">Non-destructive</Badge></div>
      <div className="fl-proc-section">
        <div className="fl-proc-title"><span><SlidersHorizontal size={12} />4-Band EQ</span><Toggle compact checked={strip.eqEnabled} onChange={v => update({ eqEnabled: v }, 'eqEnabled')} label={strip.eqEnabled ? 'On' : 'Bypass'} /></div>
        {strip.eqBands.map((b, i) => (
          <div key={i} className={`fl-eq-band ${strip.eqEnabled ? '' : 'bypassed'}`}>
            <div className="fl-eq-band-head"><b>{bandNames[i]}</b><em>{b.freq >= 1000 ? `${(b.freq / 1000).toFixed(1)} kHz` : `${Math.round(b.freq)} Hz`} · {b.gain > 0 ? '+' : ''}{b.gain.toFixed(1)} dB · Q {b.q.toFixed(1)}</em></div>
            <div className="fl-eq-rows">
              <label><span>Gain</span><input type="range" min={-15} max={15} step={0.5} value={b.gain} onChange={e => eq(i, { gain: Number(e.target.value) }, 'gain')} onDoubleClick={() => eq(i, { gain: 0 }, 'gain')} /><em>{b.gain > 0 ? '+' : ''}{b.gain.toFixed(1)}</em></label>
              <label><span>Freq</span><input type="range" min={20} max={18000} step={10} value={b.freq} onChange={e => eq(i, { freq: Number(e.target.value) }, 'freq')} onDoubleClick={() => eq(i, { freq: [100, 800, 3500, 10000][i] }, 'freq')} /><em>{b.freq >= 1000 ? `${(b.freq / 1000).toFixed(1)}k` : Math.round(b.freq)}</em></label>
              <label><span>Q</span><input type="range" min={0.3} max={8} step={0.1} value={b.q} onChange={e => eq(i, { q: Number(e.target.value) }, 'q')} onDoubleClick={() => eq(i, { q: [0.9, 1.0, 1.2, 0.8][i] }, 'q')} /><em>{b.q.toFixed(1)}</em></label>
            </div>
          </div>
        ))}
        <div className="fl-hint">Double-click a slider to reset it. EQ is a low shelf, two peaking bands and a high shelf in Web Audio playback; the export path mirrors the band gains in FFmpeg.</div>
      </div>
      <div className="fl-proc-section">
        <div className="fl-proc-title"><span><Waves size={12} />Compressor</span><Toggle compact checked={strip.compEnabled} onChange={v => update({ compEnabled: v }, 'compEnabled')} label={strip.compEnabled ? 'On' : 'Bypass'} /></div>
        <div className={`fl-proc-sliders ${strip.compEnabled ? '' : 'bypassed'}`}>
          <Slider label="Threshold" value={strip.threshold} min={-60} max={0} step={0.5} unit=" dB" onChange={v => update({ threshold: v }, 'threshold')} defaultValue={-18} digits={1} />
          <Slider label="Ratio" value={strip.ratio} min={1} max={20} step={0.1} unit=":1" onChange={v => update({ ratio: v }, 'ratio')} defaultValue={3} digits={1} />
          <Slider label="Attack" value={strip.attack} min={0} max={200} step={1} unit=" ms" onChange={v => update({ attack: v }, 'attack')} defaultValue={10} />
          <Slider label="Release" value={strip.release} min={10} max={1000} step={5} unit=" ms" onChange={v => update({ release: v }, 'release')} defaultValue={160} />
          <Slider label="Make-up Gain" value={strip.makeup} min={-12} max={24} step={0.5} unit=" dB" onChange={v => update({ makeup: v }, 'makeup')} defaultValue={0} digits={1} />
        </div>
      </div>
      <div className="fl-proc-note"><Info size={13} /><span>Insert effects such as reverb, delay, chorus and noise reduction, plus clip-level automation lanes, are not implemented. Processing here is limited to the 4-band EQ, compressor and master limiter.</span></div>
    </div>
  );
}

function BusPanel() {
  const project = useStore(s => s.project); const strips = project?.mixer.strips || []; const master = project?.mixer.master; const busName = project?.mixer.busName || 'Main 1';
  const [loud, setLoud] = useState<LoudnessResult | null>(null); const [measuring, setMeasuring] = useState(false); const [target, setTarget] = useState(-14); const [measureError, setMeasureError] = useState<string | null>(null);
  if (!project || !master) return null;
  const setBus = (name: string) => useStore.getState().mutate('Rename Bus', p => ({ ...p, mixer: { ...p.mixer, busName: name || 'Main 1' } }), 'bus-name');
  const measure = async () => {
    const st = useStore.getState(); const p = st.project; if (!p) return;
    setMeasuring(true); setMeasureError(null);
    try {
      const range = st.inPoint !== null && st.outPoint !== null && st.outPoint > st.inPoint ? { startFrame: st.inPoint, endFrame: st.outPoint } : null;
      const r = await api.loudness(p, range); setLoud(r.loudness);
      useStore.getState().toast(`Measured ${r.loudness.integratedLufs.toFixed(1)} LUFS (${range ? 'In–Out range' : 'entire timeline mix'}).`, 'success');
    } catch (err) { const msg = (err as Error).message; setMeasureError(msg); useStore.getState().toast(msg, 'error'); }
    finally { setMeasuring(false); }
  };
  const normalize = () => {
    if (!loud) return; const delta = target - loud.integratedLufs; const cur = useStore.getState().project?.mixer.master.faderDb ?? 0;
    const next = Math.round(clamp(cur + delta, -24, 12) * 10) / 10;
    useStore.getState().updateMaster({ faderDb: next }, 'loudness');
    useStore.getState().toast(`Master fader set to ${next.toFixed(1)} dB (${delta >= 0 ? '+' : ''}${delta.toFixed(1)} dB against ${loud.integratedLufs.toFixed(1)} LUFS). Measure again to confirm.`, 'success');
  };
  return (
    <div className="fl-processors">
      <div className="fl-proc-head"><span className="fl-bus-icon"><Speaker size={14} /></span><div><strong>Bus & Monitoring</strong><span>Master output routing</span></div><Badge tone="accent">2.0 STEREO</Badge></div>
      <div className="fl-proc-section">
        <TextInput label="Main bus name" value={busName} onChange={setBus} placeholder="Main 1" />
        <div className="slider-grid" style={{ marginTop: 10 }}>
          <Slider label="Master Fader" value={master.faderDb} min={-60} max={12} step={0.5} unit=" dB" onChange={v => useStore.getState().updateMaster({ faderDb: v }, 'faderDb')} defaultValue={0} digits={1} />
        </div>
        <div className="fl-bus-toggles"><Toggle checked={!master.muted} onChange={v => useStore.getState().updateMaster({ muted: !v }, 'muted')} label={master.muted ? 'Master muted' : 'Master unmuted'} /><Toggle checked={master.limiter} onChange={v => useStore.getState().updateMaster({ limiter: v }, 'limiter')} label="Master limiter" /></div>
      </div>
      <div className="fl-proc-section">
        <div className="fl-proc-title"><span><Layers size={12} />Bus Routing</span></div>
        <div className="fl-bus-list">
          {strips.map(s => <div key={s.id} className="fl-bus-row"><span className="clip-dot" style={{ background: s.color }} /><strong>{s.trackId} · {s.name}</strong><em>{s.output || 'Main'}</em><ChevronRight size={11} /><b>{busName}</b></div>)}
        </div>
        <div className="fl-hint">All channels feed the single stereo master bus. Track output selectors are fixed to this bus.</div>
      </div>
      <div className="fl-proc-section">
        <div className="fl-proc-title"><span><Gauge size={12} />Loudness · EBU R128</span><Button size="xs" variant="outline" icon={measuring ? <Loader2 size={11} className="spin" /> : <Gauge size={11} />} disabled={measuring} onClick={() => { void measure(); }}>{measuring ? 'Measuring mix…' : 'Measure timeline mix'}</Button></div>
        <div className="fl-hint">Renders the real FFmpeg audio mix of the {useStore.getState().inPoint !== null && useStore.getState().outPoint !== null && (useStore.getState().outPoint || 0) > (useStore.getState().inPoint || 0) ? 'In–Out range' : 'entire timeline'} to a temporary WAV and measures it with ebur128 (integrated LUFS, loudness range, true peak). Nothing is changed by measuring.</div>
        {measureError && <div className="fl-hint" style={{ color: 'var(--red, #ef5350)' }}>{measureError}</div>}
        {loud && (
          <>
            <div className="fl-loud-grid">
              <div><span>Integrated</span><b>{loud.integratedLufs.toFixed(1)} <em>LUFS</em></b></div>
              <div><span>Loudness range</span><b>{loud.lra.toFixed(1)} <em>LU</em></b></div>
              <div><span>True peak</span><b>{loud.truePeakDbfs.toFixed(1)} <em>dBFS</em></b></div>
              <div><span>Mix duration</span><b>{loud.durationSec.toFixed(2)} <em>s</em></b></div>
            </div>
            <div className="fl-loud-row">
              <Select value={target} onChange={v => setTarget(Number(v))} options={[{ value: -14, label: 'Target −14 LUFS · streaming' }, { value: -16, label: 'Target −16 LUFS · podcast / web' }, { value: -18, label: 'Target −18 LUFS · broadcast / film TV' }, { value: -23, label: 'Target −23 LUFS · EBU R128' }]} />
              <Button size="sm" variant="primary" onClick={normalize} disabled={master.muted}>Normalize master to target</Button>
            </div>
            <div className="fl-hint">Normalise applies the measured difference to the master fader (range −24 to +12 dB) as a static gain. The master limiter continues to work in exports. Measure again after normalising to confirm the result.</div>
          </>
        )}
      </div>
      <div className="fl-proc-note warn"><TriangleAlert size={13} /><span><b>Surround workflows are not implemented.</b> 5.1 / 7.1 track layouts, multi-bus stems, send/return effects and hardware monitoring are not available in this build. The master bus is stereo and exports as a stereo mixdown.</span></div>
    </div>
  );
}

export function FairlightWorkspace() {
  const project = useStore(s => s.project); const layout = useStore(s => s.layout); const setLayout = useStore(s => s.setLayout); const [caps, toggleCaps] = useCaptionsPref();
  const [tab, setTab] = useState<MixerTab>('mixer'); const [selStrip, setSelStrip] = useState<string>('strip_A2');
  const strips = project?.mixer.strips || []; const selected = strips.find(s => s.id === selStrip) || strips[0] || null;
  const selectStrip = (id: string) => { setSelStrip(id); };
  if (!project) return null;
  return (
    <div className="workspace ws-fairlight">
      <div className="ws-fl-main">
        <div className="ws-fl-top" style={{ height: layout.fairlightViewerHeight }}>
          <div className="ws-fl-viewer"><ProgramMonitor showCaptions={caps} onToggleCaptions={toggleCaps} guides={false} label="FAIRLIGHT · PROGRAM" overlay={<div className="fl-ov-tag"><Headphones size={11} /><span>Monitor mix · {project.mixer.busName}</span></div>} /></div>
          <div className="ws-fl-inspector"><Panel title="Clip Inspector" icon={<AudioLines size={13} />} className="fl-insp-panel" noPad><Inspector defaultTab="audio" showTabs={false} /></Panel></div>
        </div>
        <Splitter direction="horizontal" onDrag={dy => setLayout({ fairlightViewerHeight: clamp(layout.fairlightViewerHeight - dy, 170, 430) })} />
        <div className="ws-fl-timeline"><Timeline variant="fairlight" tracksMode="audio" showToolbar /></div>
      </div>
      <Splitter direction="vertical" onDrag={dx => setLayout({ fairlightRight: clamp(layout.fairlightRight - dx, 320, 600) })} />
      <div className="ws-fl-mixer" style={{ width: layout.fairlightRight }}>
        <div className="fl-mixer-head"><div><SlidersHorizontal size={14} /><strong>Fairlight Mixer</strong></div><div className="fl-mixer-tabs">{(['mixer', 'processors', 'bus'] as MixerTab[]).map(t => <button key={t} type="button" className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t === 'mixer' ? 'Mixer' : t === 'processors' ? 'EQ · Dynamics' : 'Bus'}</button>)}</div></div>
        {tab === 'mixer' && (
          <div className="fl-mixer-body">
            <div className="fl-strips-scroll"><div className="fl-strips">{strips.map(s => <StripChannel key={s.id} strip={s} selected={selected?.id === s.id} onSelect={() => selectStrip(s.id)} />)}<MasterStrip /></div></div>
            <div className="fl-mixer-foot"><span><Mic size={11} />{strips.length} channels · {strips.filter(s => s.eqEnabled).length} EQ active · {strips.filter(s => s.compEnabled).length} comp active</span><span>Click a strip to inspect · live meters</span></div>
          </div>
        )}
        {tab === 'processors' && (
          <div className="fl-mixer-body">
            <div className="fl-strip-chips">{strips.map(s => <button key={s.id} type="button" className={selected?.id === s.id ? 'active' : ''} onClick={() => selectStrip(s.id)}><i style={{ background: s.color }} />{s.trackId}<em>{s.name}</em></button>)}</div>
            <div className="fl-mixer-scroll"><Processors strip={selected} /></div>
          </div>
        )}
        {tab === 'bus' && <div className="fl-mixer-scroll"><BusPanel /></div>}
      </div>
    </div>
  );
}
