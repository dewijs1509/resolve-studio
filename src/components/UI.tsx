import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, RotateCcw, Search, X } from 'lucide-react';

export function Panel({ title, actions, children, className = '', style, noPad = false, icon, subtitle }: {
  title?: React.ReactNode; subtitle?: string; actions?: React.ReactNode; children?: React.ReactNode; className?: string; style?: React.CSSProperties; noPad?: boolean; icon?: React.ReactNode;
}) {
  return (
    <section className={`panel ${className}`} style={style}>
      {title !== undefined && (
        <header className="panel-head">
          <div className="panel-title">{icon}{title}{subtitle && <span className="panel-subtitle">{subtitle}</span>}</div>
          {actions && <div className="panel-actions">{actions}</div>}
        </header>
      )}
      <div className={`panel-body ${noPad ? 'no-pad' : ''}`}>{children}</div>
    </section>
  );
}

export function IconButton({ title, active, disabled, onClick, children, size = 'md', className = '', tone }: {
  title?: string; active?: boolean; disabled?: boolean; onClick?: (e: React.MouseEvent) => void; children: React.ReactNode; size?: 'sm' | 'md' | 'lg'; className?: string; tone?: 'accent' | 'danger';
}) {
  return (
    <button type="button" className={`icon-btn size-${size} ${active ? 'active' : ''} ${tone ? `tone-${tone}` : ''} ${className}`} title={title} aria-label={title} disabled={disabled} onClick={onClick}>{children}</button>
  );
}

export function Button({ children, onClick, variant = 'default', size = 'md', disabled, active, title, icon, className = '', type = 'button' }: {
  children?: React.ReactNode; onClick?: (e: React.MouseEvent) => void; variant?: 'default' | 'primary' | 'ghost' | 'danger' | 'outline'; size?: 'xs' | 'sm' | 'md' | 'lg'; disabled?: boolean; active?: boolean; title?: string; icon?: React.ReactNode; className?: string; type?: 'button' | 'submit';
}) {
  return <button type={type} className={`btn btn-${variant} btn-${size} ${active ? 'is-active' : ''} ${className}`} onClick={onClick} disabled={disabled} title={title}>{icon}{children && <span>{children}</span>}</button>;
}

export function Toggle({ checked, onChange, label, compact }: { checked: boolean; onChange: (v: boolean) => void; label?: string; compact?: boolean }) {
  return (
    <label className={`toggle-row ${compact ? 'compact' : ''}`}>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`toggle ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}><span /></button>
      {label && <span className="toggle-label">{label}</span>}
    </label>
  );
}

export function Select({ value, onChange, options, className = '', title, disabled }: {
  value: string | number; onChange: (v: string) => void; options: Array<{ value: string | number; label: string }>; className?: string; title?: string; disabled?: boolean;
}) {
  return (
    <span className={`select-wrap ${className} ${disabled ? 'disabled' : ''}`} title={title}>
      <select value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
      <ChevronDown size={12} />
    </span>
  );
}

export function Slider({ label, value, min, max, step = 1, unit = '', onChange, defaultValue, digits, accent, compact, disabled }: {
  label?: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; defaultValue?: number; digits?: number; accent?: string; compact?: boolean; disabled?: boolean;
}) {
  const shown = digits !== undefined ? value.toFixed(digits) : Number.isInteger(step) ? String(Math.round(value)) : value.toFixed(2);
  return (
    <div className={`slider-row ${compact ? 'compact' : ''} ${accent ? 'with-accent' : ''}`} style={accent ? { ['--sl-accent' as string]: accent } : undefined}>
      {label && <span className="slider-label" title={label}>{label}</span>}
      <input type="range" className="slider" min={min} max={max} step={step} value={value} disabled={disabled}
        onChange={e => onChange(Number(e.target.value))} onDoubleClick={() => { if (defaultValue !== undefined) onChange(defaultValue); }} />
      <span className={`slider-val ${step < 1 || digits !== undefined ? 'num' : ''}`}>
        <input type="number" value={shown} min={min} max={max} step={step} disabled={disabled}
          onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v))); }} />
        {unit && <em>{unit}</em>}
      </span>
    </div>
  );
}

export function NumberField({ label, value, onChange, min = -Infinity, max = Infinity, step = 1, unit, width, disabled }: {
  label?: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string; width?: number; disabled?: boolean;
}) {
  return (
    <label className="num-field" style={width ? { width } : undefined}>
      {label && <span>{label}</span>}
      <input type="number" value={Number.isFinite(value) ? value : 0} min={min} max={max} step={step} disabled={disabled}
        onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v))); }} />
      {unit && <em>{unit}</em>}
    </label>
  );
}

export function TextInput({ label, value, onChange, placeholder, multiline, rows = 3, className = '', disabled, mono, onBlur }: {
  label?: string; value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean; rows?: number; className?: string; disabled?: boolean; mono?: boolean; onBlur?: () => void;
}) {
  return (
    <label className={`text-field ${className}`}>
      {label && <span className="field-label">{label}</span>}
      {multiline
        ? <textarea value={value} rows={rows} placeholder={placeholder} disabled={disabled} onChange={e => onChange(e.target.value)} onBlur={onBlur} spellCheck={false} />
        : <input type="text" className={mono ? 'mono' : ''} value={value} placeholder={placeholder} disabled={disabled} onChange={e => onChange(e.target.value)} onBlur={onBlur} />}
    </label>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…', className = '' }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <div className={`search-input ${className}`}>
      <Search size={13} />
      <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} />
      {value && <button type="button" onClick={() => onChange('')} aria-label="Clear search"><X size={11} /></button>}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, size = 'md', className = '' }: {
  value: T; onChange: (v: T) => void; options: Array<{ value: T; label?: string; icon?: React.ReactNode; title?: string }>; size?: 'sm' | 'md'; className?: string;
}) {
  return (
    <div className={`segmented seg-${size} ${className}`} role="tablist">
      {options.map(o => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} title={o.title || o.label} className={value === o.value ? 'active' : ''} onClick={() => onChange(o.value)}>{o.icon}{o.label && <span>{o.label}</span>}</button>
      ))}
    </div>
  );
}

export function Tabs({ tabs, value, onChange, className = '', size = 'md' }: {
  tabs: Array<{ id: string; label: string; icon?: React.ReactNode; badge?: string | number }>; value: string; onChange: (id: string) => void; className?: string; size?: 'sm' | 'md';
}) {
  return (
    <div className={`tabs tabs-${size} ${className}`} role="tablist">
      {tabs.map(t => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} className={`tab ${value === t.id ? 'active' : ''}`} onClick={() => onChange(t.id)}>
          {t.icon}{t.label}{t.badge !== undefined && <span className="tab-badge">{t.badge}</span>}
        </button>
      ))}
    </div>
  );
}

export function Splitter({ direction = 'vertical', onDrag, className = '' }: { direction?: 'vertical' | 'horizontal'; onDrag: (delta: number) => void; className?: string }) {
  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault(); const start = direction === 'vertical' ? e.clientX : e.clientY; let last = start;
    document.body.classList.add(direction === 'vertical' ? 'resizing-col' : 'resizing-row');
    const move = (ev: PointerEvent) => { const pos = direction === 'vertical' ? ev.clientX : ev.clientY; const d = pos - last; last = pos; onDrag(d); };
    const up = () => { document.body.classList.remove(direction === 'vertical' ? 'resizing-col' : 'resizing-row'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  return <div className={`splitter splitter-${direction} ${className}`} onPointerDown={onPointerDown} role="separator" aria-orientation={direction} />;
}

export function FieldRow({ label, children, hint, stacked }: { label: React.ReactNode; children: React.ReactNode; hint?: string; stacked?: boolean }) {
  return (
    <div className={`field-row ${stacked ? 'stacked' : ''}`}>
      <div className="field-row-label" title={hint}>{label}</div>
      <div className="field-row-control">{children}</div>
    </div>
  );
}

export function Badge({ children, tone = 'default', title }: { children: React.ReactNode; tone?: 'default' | 'accent' | 'green' | 'blue' | 'yellow' | 'red' | 'purple' | 'teal'; title?: string }) {
  return <span className={`badge badge-${tone}`} title={title}>{children}</span>;
}

export function EmptyState({ icon, title, text, action }: { icon?: React.ReactNode; title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="empty-state">
      {icon && <div className="empty-icon">{icon}</div>}
      <div className="empty-title">{title}</div>
      {text && <div className="empty-text">{text}</div>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function InlineReset({ onClick, title = 'Reset' }: { onClick: () => void; title?: string }) {
  return <button type="button" className="inline-reset" title={title} onClick={onClick}><RotateCcw size={11} /></button>;
}

export function useClickOutside<T extends HTMLElement>(onOutside: () => void, active = true) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    if (!active) return;
    const handler = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onOutside(); };
    window.addEventListener('pointerdown', handler, true);
    return () => window.removeEventListener('pointerdown', handler, true);
  }, [active, onOutside]);
  return ref;
}

export function Kbd({ children }: { children: React.ReactNode }) { return <kbd className="kbd">{children}</kbd>; }

export function Collapsible({ title, children, defaultOpen = true, right }: { title: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean; right?: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`collapsible ${open ? 'open' : ''}`}>
      <div className="collapsible-head">
        <button type="button" onClick={() => setOpen(!open)}><ChevronDown size={13} className="chev" /><span>{title}</span></button>
        {right && <div className="collapsible-right">{right}</div>}
      </div>
      {open && <div className="collapsible-body">{children}</div>}
    </div>
  );
}

export function SectionLabel({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return <div className="section-label"><span>{children}</span>{right}</div>;
}
