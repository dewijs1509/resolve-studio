import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Blend, Circle, CircleDot, Droplet, Eye, EyeOff, Film, Focus, GitMerge, Info, Layers, Maximize, Monitor, Move, Palette, Plus, Route, Sparkles, Sun, Trash2, TriangleAlert, Type as TypeIcon, Unlink, Wand2, RotateCcw,
} from 'lucide-react';
import { useStore } from '../store';
import { ProgramMonitor, useCaptionsPref } from '../components/Viewer';
import { Timeline } from '../components/Timeline';
import { Badge, Button, EmptyState, IconButton, Panel, Select, Slider, Splitter, TextInput, Toggle, useClickOutside } from '../components/UI';
import { clamp, timecode } from '../lib/time';
import { clipEnd } from '../lib/edit';
import { addFusionNode, autoConnectFusion, connectFusion, evalFusionComp } from '../lib/fusion';
import type { FusionComp, FusionEdge, FusionNode, FusionNodeType } from '../types';

const NODE_W = 158; const NODE_H = 58;
const PORT_DEFS: Record<FusionNodeType, Array<{ port: FusionEdge['toPort']; label: string; dy: number }>> = {
  MediaIn: [], Background: [], 'Text+': [], Tracker: [{ port: 'input', label: 'IN', dy: 29 }],
  Blur: [{ port: 'input', label: 'IN', dy: 29 }], Glow: [{ port: 'input', label: 'IN', dy: 29 }], ColorCorrector: [{ port: 'input', label: 'IN', dy: 29 }], Transform: [{ port: 'input', label: 'IN', dy: 29 }],
  Merge: [{ port: 'background', label: 'BG', dy: 18 }, { port: 'foreground', label: 'FG', dy: 42 }], MediaOut: [{ port: 'input', label: 'IN', dy: 29 }],
};
const TOOL_GROUPS: Array<{ label: string; hint?: string; tools: Array<{ type: FusionNodeType; name: string; desc: string; icon: React.ReactNode }> }> = [
  { label: 'Generators', tools: [{ type: 'Background', name: 'Background', desc: 'Solid colour or gradient plate', icon: <Circle size={13} /> }, { type: 'Text+', name: 'Text+', desc: 'Titles and graphics', icon: <TypeIcon size={13} /> }, { type: 'MediaIn', name: 'MediaIn', desc: 'Source picture from the clip', icon: <Film size={13} /> }] },
  { label: '2D Filters', tools: [{ type: 'Blur', name: 'Blur', desc: 'Gaussian-style soften', icon: <Droplet size={13} /> }, { type: 'Glow', name: 'Glow', desc: 'Bloom around highlights', icon: <Sparkles size={13} /> }, { type: 'ColorCorrector', name: 'Color Corrector', desc: 'Exposure, contrast, saturation, temp', icon: <Palette size={13} /> }, { type: 'Transform', name: 'Transform', desc: 'Size, position, angle', icon: <Move size={13} /> }] },
  { label: 'Composite & Output', tools: [{ type: 'Merge', name: 'Merge', desc: 'Composite foreground over background', icon: <GitMerge size={13} /> }, { type: 'MediaOut', name: 'MediaOut', desc: 'Final output of the comp', icon: <Monitor size={13} /> }] },
  { label: 'Tracking', tools: [{ type: 'Tracker', name: 'Tracker', desc: 'Pass-through node in this build', icon: <Focus size={13} /> }] },
];
const NODE_COLORS: Record<FusionNodeType, string> = { MediaIn: '#3f7fb5', MediaOut: '#b8553f', Background: '#7a5bc4', 'Text+': '#b58a35', Blur: '#3b9a8e', Glow: '#c27a36', ColorCorrector: '#428a55', Transform: '#4c74b8', Merge: '#8a55a8', Tracker: '#6b7a8c' };

function nodeIcon(type: FusionNodeType, size = 12) {
  switch (type) { case 'MediaIn': return <Film size={size} />; case 'MediaOut': return <Monitor size={size} />; case 'Background': return <Circle size={size} />; case 'Text+': return <TypeIcon size={size} />; case 'Blur': return <Droplet size={size} />; case 'Glow': return <Sparkles size={size} />; case 'ColorCorrector': return <Palette size={size} />; case 'Transform': return <Move size={size} />; case 'Merge': return <GitMerge size={size} />; case 'Tracker': return <Focus size={size} />; }
}

function NodeInspector({ clipId, comp, node }: { clipId: string; comp: FusionComp; node: FusionNode | null }) {
  if (!node) return <div className="fusion-insp-empty"><Info size={16} /><strong>No node selected</strong><span>Select a node in the graph to edit its parameters. Changes preview immediately in the viewer and are rendered on export.</span></div>;
  const setParam = (key: string, value: string | number | boolean) => useStore.getState().updateFusion(clipId, c => ({ ...c, nodes: c.nodes.map(n => n.id === node.id ? { ...n, params: { ...n.params, [key]: value } } : n) }), `fusion:${node.id}:${key}`);
  const setNode = (patch: Partial<FusionNode>, key: string) => useStore.getState().updateFusion(clipId, c => ({ ...c, nodes: c.nodes.map(n => n.id === node.id ? { ...n, ...patch } : n) }), `fusion:${node.id}:${key}`);
  const p = node.params; const num = (k: string, d: number) => typeof p[k] === 'number' ? p[k] as number : d;
  const outNode = comp.nodes.find(n => n.type === 'MediaOut');
  const removeNode = () => { useStore.getState().updateFusion(clipId, c => ({ ...c, nodes: c.nodes.filter(n => n.id !== node.id), edges: c.edges.filter(e => e.from !== node.id && e.to !== node.id), activeNodeId: c.nodes.find(n => n.id !== node.id)?.id }), `fusiondel:${node.id}`); useStore.getState().toast(`${node.name} deleted.`, 'info'); };
  const connectToOut = () => { if (!outNode) { useStore.getState().toast('Add a MediaOut node first.', 'info'); return; } if (outNode.id === node.id) return; useStore.getState().updateFusion(clipId, c => connectFusion(c, node.id, outNode.id, 'input'), `fusionout:${node.id}`); useStore.getState().toast(`${node.name} → MediaOut connected.`, 'success'); };
  const incoming = comp.edges.filter(e => e.to === node.id); const outgoing = comp.edges.filter(e => e.from === node.id);
  return (
    <div className="fusion-insp">
      <div className="fusion-insp-head">
        <span className="fusion-insp-icon" style={{ background: NODE_COLORS[node.type] }}>{nodeIcon(node.type, 14)}</span>
        <div><strong>{node.name}</strong><span>{node.type}</span></div>
        <Toggle compact checked={node.enabled} onChange={v => setNode({ enabled: v }, 'enabled')} label={node.enabled ? 'On' : 'Bypassed'} />
      </div>
      <div className="fusion-insp-body">
        {node.type === 'Blur' && <><Slider label="Blur Amount" value={num('amount', 14)} min={0} max={80} step={0.5} unit=" px" onChange={v => setParam('amount', v)} defaultValue={14} digits={1} /></>}
        {node.type === 'Glow' && <><Slider label="Glow Amount" value={num('amount', 22)} min={0} max={80} step={1} unit=" px" onChange={v => setParam('amount', v)} defaultValue={22} /><Slider label="Blend" value={num('blend', 45)} min={0} max={100} step={1} unit="%" onChange={v => setParam('blend', v)} defaultValue={45} /></>}
        {node.type === 'ColorCorrector' && <><Slider label="Exposure" value={num('exposure', 0)} min={-3} max={3} step={0.05} unit=" stops" onChange={v => setParam('exposure', v)} defaultValue={0} digits={2} /><Slider label="Contrast" value={num('contrast', 0)} min={-100} max={100} onChange={v => setParam('contrast', v)} defaultValue={0} /><Slider label="Saturation" value={num('saturation', 0)} min={-100} max={100} onChange={v => setParam('saturation', v)} defaultValue={0} /><Slider label="Temperature" value={num('temperature', 0)} min={-100} max={100} onChange={v => setParam('temperature', v)} defaultValue={0} /></>}
        {node.type === 'Transform' && <><Slider label="Size" value={num('size', 100)} min={10} max={300} step={1} unit="%" onChange={v => setParam('size', v)} defaultValue={100} /><Slider label="Center X" value={num('centerX', 0)} min={-100} max={100} step={0.5} unit="%" onChange={v => setParam('centerX', v)} defaultValue={0} digits={1} /><Slider label="Center Y" value={num('centerY', 0)} min={-100} max={100} step={0.5} unit="%" onChange={v => setParam('centerY', v)} defaultValue={0} digits={1} /><Slider label="Angle" value={num('angle', 0)} min={-180} max={180} step={0.5} unit="°" onChange={v => setParam('angle', v)} defaultValue={0} digits={1} /></>}
        {node.type === 'Merge' && <><Slider label="Blend" value={num('blend', 100)} min={0} max={100} step={1} unit="%" onChange={v => setParam('blend', v)} defaultValue={100} /><Slider label="Center X" value={num('centerX', 0)} min={-100} max={100} step={1} unit="%" onChange={v => setParam('centerX', v)} defaultValue={0} /><Slider label="Center Y" value={num('centerY', 0)} min={-100} max={100} step={1} unit="%" onChange={v => setParam('centerY', v)} defaultValue={0} /><Slider label="Size" value={num('size', 100)} min={10} max={300} step={1} unit="%" onChange={v => setParam('size', v)} defaultValue={100} /></>}
        {node.type === 'Background' && <><div className="field-row"><span className="field-label">Colour</span><div className="fusion-color-row"><input type="color" value={String(p.color || '#121a26')} onChange={e => setParam('color', e.target.value)} /><code>{String(p.color || '#121a26')}</code></div></div><Slider label="Alpha" value={num('alpha', 100)} min={0} max={100} step={1} unit="%" onChange={v => setParam('alpha', v)} defaultValue={100} /></>}
        {node.type === 'Text+' && <><TextInput label="Text" value={String(p.text ?? 'YOUR TITLE')} onChange={v => setParam('text', v)} /><div className="field-row"><span className="field-label">Colour</span><div className="fusion-color-row"><input type="color" value={String(p.color || '#ffffff')} onChange={e => setParam('color', e.target.value)} /><code>{String(p.color || '#ffffff')}</code></div></div><Slider label="Size" value={num('size', 64)} min={12} max={220} step={1} unit=" px" onChange={v => setParam('size', v)} defaultValue={64} /><Slider label="Position X" value={num('x', 0.5)} min={0} max={1} step={0.01} unit="" onChange={v => setParam('x', v)} defaultValue={0.5} digits={2} /><Slider label="Position Y" value={num('y', 0.5)} min={0} max={1} step={0.01} unit="" onChange={v => setParam('y', v)} defaultValue={0.5} digits={2} /><Slider label="Tracking" value={num('tracking', 0)} min={-5} max={40} step={0.5} unit=" px" onChange={v => setParam('tracking', v)} defaultValue={0} digits={1} /></>}
        {node.type === 'Tracker' && <div className="fusion-note warn"><TriangleAlert size={14} /><div><strong>Tracker — pass-through node</strong><span>Point tracking, planar tracking and stabilisation are not implemented in this build. A Tracker node passes its input through unchanged so the graph stays valid and exportable. Use manual Transform animation planning instead.</span></div></div>}
        {(node.type === 'MediaIn' || node.type === 'MediaOut') && <div className="fusion-note"><Info size={14} /><div><strong>{node.type === 'MediaIn' ? 'Source picture' : 'Comp output'}</strong><span>{node.type === 'MediaIn' ? 'MediaIn supplies the graded timeline clip to the node graph. Connect its output to the first tool, or use Merge to keep the source under a Text+ or Background layer.' : 'MediaOut is the final result sent to the viewer and the render pipeline. If several MediaOut nodes exist, the last one in the list is used.'}</span></div></div>}
        {(node.type === 'Blur' || node.type === 'Glow' || node.type === 'ColorCorrector' || node.type === 'Transform' || node.type === 'Merge' || node.type === 'Tracker' || node.type === 'MediaOut') && (
          <div className="fusion-connect-list">
            <div className="section-label">Connections</div>
            {incoming.length === 0 && outgoing.length === 0 && <span className="muted-sm">No wires. Click the node’s output dot, then MediaOut’s input dot.</span>}
            {incoming.map(e => <div key={e.id} className="fusion-wire-row"><span>{comp.nodes.find(n => n.id === e.from)?.name || '?'}</span><em>→ {e.toPort === 'background' ? 'Background' : e.toPort === 'foreground' ? 'Foreground' : 'Input'}</em><button type="button" title="Disconnect" onClick={() => useStore.getState().updateFusion(clipId, c => ({ ...c, edges: c.edges.filter(x => x.id !== e.id) }), `fusionedge:${e.id}`)}><Unlink size={11} /></button></div>)}
            {outgoing.map(e => <div key={e.id} className="fusion-wire-row"><span>{comp.nodes.find(n => n.id === e.to)?.name || '?'}</span><em>out →</em><button type="button" title="Disconnect" onClick={() => useStore.getState().updateFusion(clipId, c => ({ ...c, edges: c.edges.filter(x => x.id !== e.id) }), `fusionedge:${e.id}`)}><Unlink size={11} /></button></div>)}
          </div>
        )}
      </div>
      <div className="fusion-insp-foot">
        {node.type !== 'MediaOut' && <Button size="sm" variant="outline" icon={<Route size={12} />} onClick={connectToOut} disabled={!outNode}>Send to MediaOut</Button>}
        <Button size="sm" variant="ghost" icon={<Trash2 size={12} />} onClick={removeNode} disabled={comp.nodes.length <= 1}>Delete Node</Button>
      </div>
    </div>
  );
}

export function FusionWorkspace() {
  const project = useStore(s => s.project); const layout = useStore(s => s.layout); const setLayout = useStore(s => s.setLayout); const selectedClipId = useStore(s => s.selectedClipId); const playhead = useStore(s => s.playhead);
  const [caps, toggleCaps] = useCaptionsPref(); const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const dragRef = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number } | null>(null);
  const clip = useMemo(() => { if (!project) return null; return project.clips.find(c => c.id === selectedClipId && (c.kind === 'video' || c.kind === 'title' && c.fusion)) || project.clips.find(c => c.kind === 'video') || null; }, [project?.clips, selectedClipId]);
  const comp = clip?.fusion && clip.fusion.nodes.length ? clip.fusion : null;
  const activeNodeId = comp?.activeNodeId || comp?.nodes[0]?.id || null; const activeNode = comp?.nodes.find(n => n.id === activeNodeId) || null;
  useEffect(() => {
    if (!clip) return; const st = useStore.getState(); st.ensureFusion(clip.id); /* create the graph lazily when Fusion opens */
    // Bring the playhead inside the active clip so the viewer shows the picture this graph is compositing.
    const end = clipEnd(clip); const cur = useStore.getState().playhead;
    if (cur < clip.start || cur >= end) useStore.getState().setPlayhead(clip.start + Math.min(Math.max(0, clip.duration - 1), Math.floor(clip.duration * 0.25)));
  }, [clip?.id]);
  useEffect(() => { const up = () => { dragRef.current = null; }; window.addEventListener('pointerup', up); return () => window.removeEventListener('pointerup', up); }, []);
  if (!project) return null;
  if (!clip) return (
    <div className="workspace ws-fusion empty-workspace"><EmptyState icon={<GitMerge size={28} />} title="No picture clip to composite" text="Add a video clip to the timeline, then select it here to build a Fusion node graph. Titles can also hold a Fusion graph once added." action={<Button variant="primary" onClick={() => useStore.getState().setWorkspace('edit')}>Open Edit</Button>} /></div>
  );
  const workComp: FusionComp = comp || { nodes: [], edges: [], activeNodeId: undefined };
  const graphH = Math.max(300, ...workComp.nodes.map(n => n.y + NODE_H + 70)); const graphW = Math.max(620, ...workComp.nodes.map(n => n.x + NODE_W + 90));
  const outNode = workComp.nodes.find(n => n.type === 'MediaOut');
  const selectedId = workComp.activeNodeId || workComp.nodes[0]?.id;
  const setActive = (id: string) => useStore.getState().updateFusion(clip.id, c => ({ ...c, activeNodeId: id }), `fusionactive:${clip.id}`);
  const addNode = (type: FusionNodeType) => {
    const st = useStore.getState();
    if (type === 'MediaOut' && workComp.nodes.some(n => n.type === 'MediaOut')) { st.toast('This comp already has a MediaOut node.', 'info'); return; }
    const maxX = workComp.nodes.reduce((m, n) => Math.max(m, n.x), 40); const col = workComp.nodes.length % 3; const x = clamp(60 + col * 40 + (workComp.nodes.filter(n => n.type === type).length % 4) * 24 + (maxX > 520 ? 0 : 26), 20, graphW); const y = type === 'MediaOut' ? 150 : clamp(40 + (workComp.nodes.length % 4) * 66, 20, 230);
    const activeId = workComp.activeNodeId || workComp.nodes[0]?.id || '';
    let next = workComp;
    // Place the new node meaningfully: filters insert into the chain feeding MediaOut; generators stay free unless the comp has no source yet.
    if (outNode && activeId === outNode.id) {
      const outEdge = workComp.edges.find(e => e.to === outNode.id && e.toPort === 'input');
      if (['Blur', 'Glow', 'ColorCorrector', 'Transform', 'Tracker'].includes(type)) {
        const { comp: c1 } = addFusionNode(workComp, type, x, y); const added = c1.nodes[c1.nodes.length - 1];
        next = { ...c1, edges: [...c1.edges.filter(e => !(e.to === outNode.id && e.toPort === 'input')), ...(outEdge ? [{ id: `e_${added.id}_in`, from: outEdge.from, to: added.id, toPort: 'input' as const }] : []), { id: `e_${added.id}_out`, from: added.id, to: outNode.id, toPort: 'input' as const }] };
      } else if (type === 'Merge') {
        const { comp: c1 } = addFusionNode(workComp, type, x, y); const added = c1.nodes[c1.nodes.length - 1];
        next = { ...c1, edges: [...c1.edges.filter(e => !(e.to === outNode.id && e.toPort === 'input')), ...(outEdge ? [{ id: `e_${added.id}_bg`, from: outEdge.from, to: added.id, toPort: 'background' as const }] : []), { id: `e_${added.id}_out`, from: added.id, to: outNode.id, toPort: 'input' as const }] };
      } else if (type === 'Background' || type === 'Text+') {
        const { comp: c1, node: added } = addFusionNode(workComp, type, x, y);
        // A generator added while viewing MediaOut becomes the new output only if nothing else feeds it; otherwise let the user wire it into a Merge.
        next = c1.edges.some(e => e.to === outNode.id) ? c1 : connectFusion(c1, added.id, outNode.id, 'input');
        if (c1.edges.some(e => e.to === outNode.id)) next = c1;
      } else { next = addFusionNode(workComp, type, x, y).comp; }
    } else { next = addFusionNode(workComp, type, x, y).comp; }
    useStore.getState().updateFusion(clip.id, () => next, `fusionadd:${type}:${Date.now()}`);
    const addedNode = next.nodes[next.nodes.length - 1];
    const isWired = next.edges.some(e => e.from === addedNode.id || e.to === addedNode.id);
    if (type === 'MediaIn' || type === 'Background' || type === 'Text+') { if (isWired) useStore.getState().toast(`${addedNode.name} added and wired.`, 'success'); else useStore.getState().toast(`${addedNode.name} added. Wire it from its output dot to a Merge FG input, or click “Send to MediaOut”.`, 'info'); }
    else if (!isWired) useStore.getState().toast(`${addedNode.name} added to the graph. It is not wired yet: click its output dot, then an input dot, or select it and press “Send to MediaOut”.`, 'info');
    else if (['Blur', 'Glow', 'ColorCorrector', 'Transform', 'Tracker', 'Merge'].includes(type)) useStore.getState().toast(`${addedNode.name} inserted into the MediaOut chain.`, 'success');
  };
  const removeEdge = (edgeId: string) => useStore.getState().updateFusion(clip.id, c => ({ ...c, edges: c.edges.filter(e => e.id !== edgeId) }), `fusionedge:${edgeId}`);
  const onNodePointerDown = (e: React.PointerEvent, node: FusionNode) => {
    if (e.button !== 0) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); dragRef.current = { id: node.id, sx: e.clientX, sy: e.clientY, ox: node.x, oy: node.y }; if (selectedId !== node.id) setActive(node.id);
  };
  const onNodePointerMove = (e: React.PointerEvent) => { const d = dragRef.current; if (!d) return; const nx = Math.max(8, d.ox + (e.clientX - d.sx)); const ny = Math.max(8, d.oy + (e.clientY - d.sy)); useStore.getState().updateFusion(clip.id, c => ({ ...c, nodes: c.nodes.map(n => n.id === d.id ? { ...n, x: Math.round(nx), y: Math.round(ny) } : n) }), `fusiondrag:${d.id}`); };
  const onNodePointerUp = () => { dragRef.current = null; };
  const onInputClick = (e: React.MouseEvent, nodeId: string, port: FusionEdge['toPort']) => { e.stopPropagation(); if (!linkFrom) { useStore.getState().toast('Click an output dot first, then click this input dot.', 'info'); return; } if (linkFrom === nodeId) { setLinkFrom(null); useStore.getState().toast('A node cannot connect to itself.', 'warning'); return; } useStore.getState().updateFusion(clip.id, c => connectFusion(c, linkFrom, nodeId, port), `fusionconnect:${linkFrom}:${nodeId}:${port}`); const fromName = workComp.nodes.find(n => n.id === linkFrom)?.name || 'Node'; setLinkFrom(null); useStore.getState().toast(`${fromName} → ${workComp.nodes.find(n => n.id === nodeId)?.name} (${port}) connected.`, 'success'); };
  const videoClips = project.clips.filter(c => c.kind === 'video' || c.fusion);
  const plan = evalFusionComp(workComp);
  const fps = project.settings.fps; const localFrame = clamp(playhead - clip.start, 0, Math.max(0, clip.duration - 1));

  return (
    <div className="workspace ws-fusion">
      <div className="ws-fusion-top">
        <div className="ws-fusion-left" style={{ width: layout.fusionLeft }}>
          <Panel title="Fusion Tools" icon={<Wand2 size={13} />} className="fusion-tools-panel">
            <div className="fusion-tools-scroll">
              {TOOL_GROUPS.map(g => (
                <div key={g.label} className="fusion-tool-group">
                  <div className="section-label">{g.label}</div>
                  <div className="fusion-tool-list">
                    {g.tools.map(t => <button key={t.type} type="button" className="fusion-tool" onClick={() => addNode(t.type)} title={`Add ${t.name}: ${t.desc}`}><span className="fusion-tool-icon" style={{ background: `${NODE_COLORS[t.type]}33`, color: '#e6edf5' }}>{t.icon}</span><span><strong>{t.name}</strong><em>{t.desc}</em></span><Plus size={12} className="fusion-tool-add" /></button>)}
                  </div>
                </div>
              ))}
              <div className="fusion-tool-group">
                <div className="section-label">Not implemented</div>
                <div className="cut-limitation"><Info size={13} /><span><b>3D tools, Delta keying, roto masks and point tracking</b> are not implemented. This build composites 2D layers, text, colour and filters; Tracker passes through. Unsupported buttons are not shown.</span></div>
              </div>
            </div>
          </Panel>
        </div>
        <Splitter direction="vertical" onDrag={dx => setLayout({ fusionLeft: clamp(layout.fusionLeft + dx, 160, 340) })} />
        <div className="fusion-center">
          <div className="fusion-viewer-bar">
            <div className="fusion-viewer-title"><span className="viewer-rec-dot" /><span>Fusion Viewer</span><Badge tone="purple">NODE OUTPUT</Badge></div>
            <div className="fusion-clip-select"><span>Active clip</span><Select value={clip.id} onChange={v => { useStore.getState().selectClip(v, { seek: true }); setLinkFrom(null); }} options={videoClips.map(c => ({ value: c.id, label: `${c.trackId} · ${c.name}` }))} /></div>
          </div>
          <div className="fusion-viewer-stage">
            <ProgramMonitor showCaptions={false} onToggleCaptions={toggleCaps} guides={false} label="FUSION OUTPUT" className="fusion-program" overlay={<div className="fusion-ov-tag"><span>{clip.name}</span><em>{timecode(clip.start + localFrame, fps)} · {workComp.nodes.length} nodes</em></div>} />
          </div>
          <div className="fusion-plan-strip">
            <span><CircleDot size={11} />{plan.usesSource ? 'MediaIn source connected' : plan.layers.length ? 'Generated layers only' : 'No visible output — wire a node to MediaOut'}</span>
            <span>{plan.layers.length} layer{plan.layers.length === 1 ? '' : 's'}</span>
            <span>Graph changes preview live and are mirrored by the FFmpeg render path.</span>
          </div>
        </div>
        <Splitter direction="vertical" onDrag={dx => setLayout({ fusionRight: clamp(layout.fusionRight - dx, 270, 480) })} />
        <div className="ws-fusion-right" style={{ width: layout.fusionRight }}>
          <Panel title="Inspector" icon={<Blend size={13} />} className="fusion-inspector-panel"><NodeInspector clipId={clip.id} comp={workComp} node={workComp.nodes.find(n => n.id === selectedId) || null} /></Panel>
        </div>
      </div>
      <Splitter direction="horizontal" onDrag={dy => setLayout({ fusionBottom: clamp(layout.fusionBottom - dy, 230, 620) })} />
      <div className="ws-fusion-bottom" style={{ height: layout.fusionBottom }}>
        <div className="fusion-graph-wrap">
          <div className="fusion-graph-bar">
            <div><GitMerge size={13} /><strong>Node Graph</strong><span className="fusion-graph-hint">{linkFrom ? 'Now click an input dot on the target node…' : 'Drag nodes to arrange · click an output dot then an input dot to connect · click a wire to cut it'}</span></div>
            {linkFrom && <Button size="xs" variant="outline" onClick={() => setLinkFrom(null)}>Cancel Link</Button>}
          </div>
          <div className="fusion-graph-scroll" onPointerDown={() => { if (linkFrom) setLinkFrom(null); }}>
            <div className="fusion-graph" style={{ width: graphW, height: graphH }}>
              <svg className="fusion-edges" width={graphW} height={graphH}>
                {workComp.edges.map(e => {
                  const from = workComp.nodes.find(n => n.id === e.from); const to = workComp.nodes.find(n => n.id === e.to); if (!from || !to) return null;
                  const x1 = from.x + NODE_W, y1 = from.y + 29; const port = PORT_DEFS[to.type].find(p => p.port === e.toPort) || PORT_DEFS[to.type][0]; const x2 = to.x, y2 = to.y + (port?.dy ?? 29);
                  const d = `M ${x1} ${y1} C ${x1 + 56} ${y1}, ${x2 - 56} ${y2}, ${x2} ${y2}`; const active = linkFrom === from.id;
                  return <g key={e.id}><path d={d} className={`fusion-edge ${active ? 'active' : ''}`} /><path d={d} className="fusion-edge-hit" onClick={(ev) => { ev.stopPropagation(); removeEdge(e.id); useStore.getState().toast('Connection removed.', 'info'); }}><title>Click to disconnect</title></path></g>;
                })}
              </svg>
              {workComp.nodes.map(n => {
                const sel = n.id === selectedId; const ports = PORT_DEFS[n.type];
                return (
                  <div key={n.id} className={`fusion-node ${sel ? 'selected' : ''} ${n.enabled ? '' : 'bypassed'}`} style={{ left: n.x, top: n.y, width: NODE_W, height: NODE_H, ['--node-color' as string]: NODE_COLORS[n.type] }}
                    onPointerDown={e => { if ((e.target as HTMLElement).closest('.fusion-port')) return; onNodePointerDown(e, n); }} onPointerMove={onNodePointerMove} onPointerUp={onNodePointerUp} onClick={e => { e.stopPropagation(); if (selectedId !== n.id) setActive(n.id); }} title={`${n.name} · ${n.type}`}>
                    <div className="fusion-node-stripe" />
                    <span className="fusion-node-icon" style={{ background: NODE_COLORS[n.type] }}>{nodeIcon(n.type, 12)}</span>
                    <div className="fusion-node-text"><strong>{n.name}</strong><em>{n.type}{n.type === 'Text+' ? ` · ${String(n.params.text || '').slice(0, 16)}` : n.type === 'Blur' || n.type === 'Glow' ? ` · ${n.params.amount ?? ''}` : ''}</em></div>
                    {!n.enabled && <EyeOff size={11} className="fusion-node-off" />}
                    {ports.map(p => (
                      <button key={p.port} type="button" className={`fusion-port input port-${p.port} ${linkFrom ? 'ready' : ''}`} style={{ top: p.dy }} title={linkFrom ? `Connect ${linkFrom === n.id ? 'this node' : 'here'} (${p.label})` : `${p.label} input — click after an output`} onClick={e => onInputClick(e, n.id, p.port)}><i /></button>
                    ))}
                    {n.type !== 'MediaOut' && <button type="button" className={`fusion-port output ${linkFrom === n.id ? 'active' : ''}`} style={{ top: 29 }} title="Click output, then click a target input" onClick={e => { e.stopPropagation(); if (sel) { /* keep selection */ } if (selectedId !== n.id) setActive(n.id); setLinkFrom(linkFrom === n.id ? null : n.id); }}><i /></button>}
                  </div>
                );
              })}
              {workComp.nodes.length === 0 && <div className="fusion-graph-empty">No nodes. Add tools from the left panel.</div>}
            </div>
          </div>
        </div>
        <div className="fusion-timeline-wrap">
          <Timeline variant="edit" tracksMode="video" showToolbar={false} />
        </div>
      </div>
    </div>
  );
}
