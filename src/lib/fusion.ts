import type { FusionComp, FusionEdge, FusionNode, FusionNodeType } from '../types';
import { createDefaultFusionComp, createFusionNode } from './defaults';
import { clamp, uid } from './time';

export interface FxFilters { blur: number; exposure: number; contrast: number; saturation: number; temperature: number; }
export const emptyFilters = (): FxFilters => ({ blur: 0, exposure: 0, contrast: 0, saturation: 0, temperature: 0 });

export interface FxTransform { scale: number; x: number; y: number; angle: number; }
export const identityFxTransform = (): FxTransform => ({ scale: 100, x: 0, y: 0, angle: 0 });

export interface FxLayer {
  id: string;
  kind: 'source' | 'solid' | 'text';
  filters: FxFilters;
  opacity: number; // 0..1
  transform: FxTransform;
  color?: string;
  alpha?: number;
  text?: { text: string; size: number; color: string; x: number; y: number; tracking: number };
}

export interface FxPlan {
  usesSource: boolean;
  baseFilters: FxFilters;
  baseOpacity: number;
  baseTransform: FxTransform;
  layers: FxLayer[];
}

const emptyPlan = (): FxPlan => ({ usesSource: false, baseFilters: emptyFilters(), baseOpacity: 1, baseTransform: identityFxTransform(), layers: [] });

export function fusionFilterCss(f: FxFilters): string {
  const parts: string[] = [];
  if (f.blur > 0.05) parts.push(`blur(${f.blur.toFixed(1)}px)`);
  const brightness = Math.pow(2, f.exposure * 0.65) * (1 + f.temperature * 0.0012);
  if (Math.abs(brightness - 1) > 0.005) parts.push(`brightness(${brightness.toFixed(3)})`);
  if (Math.abs(f.contrast) > 0.5) parts.push(`contrast(${(1 + f.contrast / 100 * 0.7).toFixed(3)})`);
  if (Math.abs(f.saturation) > 0.5) parts.push(`saturate(${(1 + f.saturation / 100 * 0.85).toFixed(3)})`);
  if (Math.abs(f.temperature) > 0.5) parts.push(`sepia(${clamp(Math.abs(f.temperature) / 220, 0, 0.5).toFixed(3)})`);
  return parts.join(' ');
}

function mergeFilters(a: FxFilters, b: FxFilters): FxFilters {
  return { blur: a.blur + b.blur, exposure: a.exposure + b.exposure, contrast: (1 + a.contrast / 100) * (1 + b.contrast / 100) * 100 - 100, saturation: (1 + a.saturation / 100) * (1 + b.saturation / 100) * 100 - 100, temperature: a.temperature + b.temperature };
}

/** Evaluates a Fusion node graph into a drawable plan: base filters plus layered foreground elements. */
export function evalFusionComp(comp: FusionComp | undefined): FxPlan {
  if (!comp || !comp.nodes.length) return emptyPlan();
  const memo = new Map<string, FxPlan>(); const visiting = new Set<string>();
  const byId = new Map(comp.nodes.map(n => [n.id, n]));
  const incoming = (id: string, ports: FusionEdge['toPort'][]) => comp.edges.filter(e => e.to === id && ports.includes(e.toPort));

  const visit = (id: string): FxPlan => {
    if (memo.has(id)) return memo.get(id)!;
    if (visiting.has(id)) return emptyPlan();
    const node = byId.get(id); if (!node) return emptyPlan();
    visiting.add(id);
    const plan = evalNode(node);
    visiting.delete(id); memo.set(id, plan); return plan;
  };

  const unaryInput = (node: FusionNode): FxPlan => {
    const ins = comp.edges.filter(e => e.to === node.id);
    return ins.length ? visit(ins[0].from) : emptyPlan();
  };

  const applyToPlan = (plan: FxPlan, fn: (f: FxFilters) => void, fnT?: (t: FxTransform) => void): FxPlan => {
    const next: FxPlan = structuredClone(plan);
    if (next.usesSource) { fn(next.baseFilters); if (fnT) fnT(next.baseTransform); return next; }
    if (next.layers.length) {
      const layer = next.layers[next.layers.length - 1]; fn(layer.filters); if (fnT) fnT(layer.transform);
    }
    return next;
  };

  const evalNode = (node: FusionNode): FxPlan => {
    if (!node.enabled) return emptyPlan();
    const p = node.params;
    switch (node.type as FusionNodeType) {
      case 'MediaIn': {
        const plan = emptyPlan(); plan.usesSource = true; return plan;
      }
      case 'Background': {
        const plan = emptyPlan();
        plan.layers.push({ id: node.id, kind: 'solid', filters: emptyFilters(), opacity: clamp(Number(p.alpha ?? 100) / 100, 0, 1), transform: identityFxTransform(), color: String(p.color || '#000000'), alpha: 1 });
        return plan;
      }
      case 'Text+': {
        const plan = emptyPlan();
        plan.layers.push({
          id: node.id, kind: 'text', filters: emptyFilters(), opacity: 1, transform: identityFxTransform(), color: String(p.color || '#ffffff'),
          text: { text: String(p.text ?? 'TEXT'), size: Number(p.size ?? 64), color: String(p.color || '#ffffff'), x: Number(p.x ?? 0.5), y: Number(p.y ?? 0.5), tracking: Number(p.tracking ?? 0) },
        });
        return plan;
      }
      case 'Blur': {
        const plan = unaryInput(node); const amount = clamp(Number(p.amount ?? 12), 0, 80);
        return applyToPlan(plan, f => { f.blur += amount; });
      }
      case 'Glow': {
        const plan = unaryInput(node); const amount = clamp(Number(p.amount ?? 20), 0, 80); const blend = clamp(Number(p.blend ?? 45) / 100, 0, 1);
        return applyToPlan(plan, f => { f.blur += amount * 0.09; f.exposure += 0.06 * blend; f.contrast = f.contrast * (1 - blend * 0.12); });
      }
      case 'ColorCorrector': {
        const plan = unaryInput(node);
        const ex = Number(p.exposure ?? 0); const con = Number(p.contrast ?? 0); const sat = Number(p.saturation ?? 0); const temp = Number(p.temperature ?? 0);
        return applyToPlan(plan, f => { f.exposure += ex; f.contrast = (1 + f.contrast / 100) * (1 + con / 100) * 100 - 100; f.saturation = (1 + f.saturation / 100) * (1 + sat / 100) * 100 - 100; f.temperature += temp; });
      }
      case 'Transform': {
        const plan = unaryInput(node);
        const size = Number(p.size ?? 100) / 100; const cx = Number(p.centerX ?? 0) / 100; const cy = Number(p.centerY ?? 0) / 100; const angle = Number(p.angle ?? 0);
        return applyToPlan(plan, () => {}, t => { t.scale *= size; t.x += cx * 100; t.y += cy * 100; t.angle += angle; });
      }
      case 'Merge': {
        const bgEdges = incoming(node.id, ['background']); const fgEdges = incoming(node.id, ['foreground']);
        const all = comp.edges.filter(e => e.to === node.id);
        const bg = bgEdges.length ? visit(bgEdges[0].from) : emptyPlan();
        const fgEdge = fgEdges[0] || all.find(e => !bgEdges.includes(e));
        const fg = fgEdge ? visit(fgEdge.from) : emptyPlan();
        const blend = clamp(Number(p.blend ?? 100) / 100, 0, 1);
        const mcx = Number(p.centerX ?? 0); const mcy = Number(p.centerY ?? 0); const msize = Number(p.size ?? 100) / 100;
        let base: FxPlan;
        if (bg.usesSource) base = { ...structuredClone(bg) };
        else if (fg.usesSource) { base = { usesSource: true, baseFilters: structuredClone(fg.baseFilters), baseOpacity: fg.baseOpacity, baseTransform: fg.baseTransform, layers: [] }; }
        else base = emptyPlan();
        base.usesSource = bg.usesSource || fg.usesSource;
        if (!bg.usesSource) base.layers.push(...structuredClone(bg.layers));
        base.layers.push(...structuredClone(bg.layers).filter(() => false));
        if (fg.usesSource) {
          const layer: FxLayer = {
            id: `merge_src_${node.id}`, kind: 'source', filters: structuredClone(fg.baseFilters), opacity: fg.baseOpacity * blend,
            transform: { scale: fg.baseTransform.scale * msize, x: fg.baseTransform.x + mcx, y: fg.baseTransform.y + mcy, angle: fg.baseTransform.angle },
          };
          // If the only source is the foreground and there is no background source, it is already the base.
          if (bg.usesSource) base.layers.push(layer);
          else { base.baseFilters = structuredClone(fg.baseFilters); base.baseTransform = layer.transform; base.baseOpacity = fg.baseOpacity; }
        }
        for (const l of structuredClone(fg.layers)) {
          l.opacity *= blend; l.transform.x += mcx; l.transform.y += mcy; l.transform.scale *= msize; base.layers.push(l);
        }
        return base;
      }
      case 'Tracker': {
        return unaryInput(node);
      }
      case 'MediaOut': {
        const plan = unaryInput(node); return plan;
      }
      default: return unaryInput(node);
    }
  };

  const outNodes = comp.nodes.filter(n => n.type === 'MediaOut');
  if (outNodes.length) return visit(outNodes[outNodes.length - 1].id) || emptyPlan();
  const sink = [...comp.nodes].reverse().find(n => !comp.edges.some(e => e.from === n.id && byId.get(e.to)?.type !== 'Merge')) || comp.nodes[comp.nodes.length - 1];
  return visit(sink.id) || emptyPlan();
}

export function ensureFusion(comp: FusionComp | undefined): FusionComp {
  return comp && comp.nodes.length ? comp : createDefaultFusionComp();
}

export function addFusionNode(comp: FusionComp, type: FusionNodeType, x: number, y: number): { comp: FusionComp; node: FusionNode } {
  const existing = comp.nodes.filter(n => n.type === type).length;
  const name = type === 'MediaIn' ? `MediaIn${existing + 1}` : type === 'MediaOut' ? 'MediaOut' : type === 'Text+' ? `Text${existing + 1}` : type === 'Blur' ? `Blur${existing + 1}` : type === 'ColorCorrector' ? `ColorCorrector${existing + 1}` : type === 'Transform' ? `Transform${existing + 1}` : type === 'Merge' ? `Merge${existing + 1}` : type === 'Glow' ? `Glow${existing + 1}` : type === 'Tracker' ? `Tracker${existing + 1}` : `Background${existing + 1}`;
  const node = createFusionNode(type, Math.round(x), Math.round(y), name);
  const next: FusionComp = { ...comp, nodes: [...comp.nodes, node], activeNodeId: node.id };
  return { comp: next, node };
}

/** Adds an edge, replacing any existing edge into the same input port. */
export function connectFusion(comp: FusionComp, from: string, to: string, toPort: FusionEdge['toPort']): FusionComp {
  if (from === to) return comp;
  const edges = comp.edges.filter(e => !(e.to === to && e.toPort === toPort));
  return { ...comp, edges: [...edges, { id: uid('edge'), from, to, toPort }] };
}

export function autoConnectFusion(comp: FusionComp, node: FusionNode): FusionComp {
  const outputs = comp.nodes.filter(n => n.type === 'MediaIn' || n.type === 'Text+' || n.type === 'ColorCorrector' || n.type === 'Blur');
  const outNode = comp.nodes.find(n => n.type === 'MediaOut');
  const first = outputs.find(n => n.id !== node.id);
  if (!first) return comp;
  let next = comp;
  if (node.type === 'MediaOut' && outNode) next = connectFusion(comp, first.id, outNode.id, 'input');
  else if (['Blur', 'ColorCorrector', 'Transform', 'Glow', 'Merge', 'Text+', 'Background', 'Tracker'].includes(node.type) && outNode) {
    // Insert into the chain feeding MediaOut where possible.
    const outEdge = comp.edges.find(e => e.to === outNode.id);
    if (outEdge) {
      next = connectFusion(comp, outEdge.from, node.id, node.type === 'Merge' ? 'background' : 'input');
      next = connectFusion(next, node.id, outNode.id, 'input');
    }
  }
  return next;
}
