import type { ComponentChildren } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import type { Signal } from '@preact/signals';
import { project } from '../state';

const IN = 25.4;

export function fmtLen(mm: number, digits?: number): string {
  const u = project.value.ui.units;
  if (u === 'in') return `${(mm / IN).toFixed(digits ?? 2)}″`;
  return `${mm.toFixed(digits ?? 1)} mm`;
}

/** Number input for a length stored in mm, shown in the current units. */
export function Len(props: { label: string; value: number; onChange: (mm: number) => void; min?: number; step?: number; title?: string; mmOnly?: boolean }) {
  const u = props.mmOnly ? 'mm' : project.value.ui.units;
  const f = u === 'in' ? IN : 1;
  const step = props.step ?? (u === 'in' ? 0.05 : 0.5);
  return (
    <Num
      label={props.label}
      title={props.title}
      unit={u === 'in' ? 'in' : 'mm'}
      value={props.value / f}
      step={step}
      min={props.min !== undefined ? props.min / f : undefined}
      onChange={(v) => props.onChange(v * f)}
    />
  );
}

export function Num(props: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; unit?: string; title?: string }) {
  const [text, setText] = useState(fmt(props.value));
  useEffect(() => setText(fmt(props.value)), [props.value]);
  const commit = (t: string) => {
    const v = parseFloat(t);
    if (!isFinite(v)) return setText(fmt(props.value));
    const c = Math.min(props.max ?? Infinity, Math.max(props.min ?? -Infinity, v));
    if (Math.abs(c - props.value) > 1e-9) props.onChange(c);
    else setText(fmt(props.value));
  };
  return (
    <label class="field" title={props.title}>
      <span>{props.label}</span>
      <input
        type="number"
        value={text}
        step={props.step ?? 0.1}
        min={props.min}
        max={props.max}
        onInput={(e) => setText((e.target as HTMLInputElement).value)}
        onChange={(e) => commit((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => e.key === 'Enter' && commit((e.target as HTMLInputElement).value)}
      />
      {props.unit && <em>{props.unit}</em>}
    </label>
  );
}

function fmt(v: number): string {
  return String(Math.round(v * 10000) / 10000);
}

export function Slider(props: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; display?: string; format?: (v: number) => string; title?: string }) {
  const [v, setV] = useState(props.value);
  useEffect(() => setV(props.value), [props.value]);
  return (
    <label class="field slider" title={props.title}>
      <span>{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={v}
        onInput={(e) => setV(parseFloat((e.target as HTMLInputElement).value))}
        onChange={(e) => props.onChange(parseFloat((e.target as HTMLInputElement).value))}
      />
      <em>{props.format ? props.format(v) : (props.display ?? v)}</em>
    </label>
  );
}

export function Section(props: { title: string; children: ComponentChildren; open?: boolean; badge?: ComponentChildren }) {
  const key = `namejig.sec.${props.title}`;
  const [open, setOpen] = useState(() => {
    const s = localStorage.getItem(key);
    return s === null ? (props.open ?? false) : s === '1';
  });
  return (
    <section class={`sec ${open ? 'open' : ''}`}>
      <h3
        onClick={() => {
          setOpen(!open);
          localStorage.setItem(key, open ? '0' : '1');
        }}
      >
        <span class="caret">{open ? '▾' : '▸'}</span> {props.title} {props.badge}
      </h3>
      {open && <div class="sec-body">{props.children}</div>}
    </section>
  );
}

export function Select<T extends string>(props: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <label class="field">
      <span>{props.label}</span>
      <select value={props.value} onChange={(e) => props.onChange((e.target as HTMLSelectElement).value as T)}>
        {props.options.map((o) => (
          <option value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}

/**
 * A highlight checkbox with a length threshold (stored in mm, shown in the current units), e.g.
 * "Highlight pieces where either dimension is less than [x] in (n)". Setting a threshold turns it on.
 */
export function ThresholdToggle(props: {
  on: Signal<boolean>;
  min: Signal<number>;
  color: string;
  /** how many items the highlight picks out, when it is on */
  count: number | null;
  lead: string;
  cmp: string;
  /** what the threshold is, for its input's accessible name */
  what: string;
  title: string;
  /** input step in inches (mm steps are 10× it, at most 0.5) */
  stepIn?: number;
}) {
  const inches = project.value.ui.units === 'in';
  const f = inches ? IN : 1;
  const min = props.min.value;
  const stepIn = props.stepIn ?? 0.05;
  const fmt = (mm: number) => `${+(mm / f).toFixed(inches ? (stepIn < 0.05 ? 3 : 2) : 1)}`;
  const [text, setText] = useState(fmt(min));
  useEffect(() => setText(fmt(min)), [min, inches]);
  const commit = (t: string) => {
    const v = parseFloat(t);
    if (!(v > 0)) return setText(fmt(min));
    props.min.value = v * f;
    // setting a threshold means the user wants to see it
    props.on.value = true;
  };
  return (
    <div class="threshold" title={props.title}>
      <label>
        <input type="checkbox" checked={props.on.value} onChange={() => (props.on.value = !props.on.value)} />
        <i class="swatch" style={{ background: props.color }} /> {props.lead}
      </label>{' '}
      <span class="nowrap">
        {props.cmp}{' '}
        <input
          type="number"
          value={text}
          step={inches ? stepIn : Math.min(0.5, stepIn * 10)}
          min={0}
          aria-label={`${props.what} (${inches ? 'in' : 'mm'})`}
          onInput={(e) => setText((e.target as HTMLInputElement).value)}
          onChange={(e) => commit((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => e.key === 'Enter' && commit((e.target as HTMLInputElement).value)}
        />{' '}
        {inches ? 'in' : 'mm'}
        {props.count !== null && <b> ({props.count})</b>}
      </span>
    </div>
  );
}
