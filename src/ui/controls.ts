export interface NumControl {
  kind: 'num';
  label: string;
  hint?: string;
  min: number;
  max: number | (() => number);
  step: number;
  unit?: string;
  digits?: number;
  show?(v: number): string;
  get(): number;
  set(v: number): void;
  visible?(): boolean;
}

export interface SelControl {
  kind: 'sel';
  label: string;
  hint?: string;
  options(): readonly (readonly [string, string])[];
  get(): string;
  set(v: string): void;
  visible?(): boolean;
}

export interface CheckControl {
  kind: 'chk';
  label: string;
  hint?: string;
  get(): boolean;
  set(v: boolean): void;
  visible?(): boolean;
}

export interface NoteControl {
  kind: 'note';
  text(): string;
  visible?(): boolean;
}

export type Control = NumControl | SelControl | CheckControl | NoteControl;

export interface Mounted {
  readonly root: HTMLElement;
  refresh(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function format(c: NumControl, v: number): string {
  if (c.show) return c.show(v);
  const digits = c.digits ?? (c.step >= 1 ? 0 : c.step >= 0.1 ? 1 : 2);
  return `${v.toFixed(digits)}${c.unit ?? ''}`;
}

function mountOne(c: Control, onChange: () => void): { row: HTMLElement; refresh(): void } {
  const row = el('div', `row row-${c.kind}`);
  if (c.kind === 'note') {
    const p = el('p', 'note');
    row.append(p);
    return {
      row,
      refresh() {
        p.textContent = c.text();
      },
    };
  }
  const label = el('label', 'label', c.label);
  if (c.hint) label.title = c.hint;
  row.append(label);
  if (c.kind === 'num') {
    const out = el('output', 'value');
    const input = el('input');
    input.type = 'range';
    input.min = String(c.min);
    input.step = String(c.step);
    input.setAttribute('aria-label', c.label);
    input.addEventListener('input', () => {
      c.set(Number(input.value));
      out.textContent = format(c, Number(input.value));
      onChange();
    });
    label.append(out);
    row.append(input);
    return {
      row,
      refresh() {
        const v = c.get();
        input.max = String(typeof c.max === 'function' ? c.max() : c.max);
        input.value = String(v);
        out.textContent = format(c, v);
      },
    };
  }
  if (c.kind === 'sel') {
    const select = el('select');
    select.setAttribute('aria-label', c.label);
    select.addEventListener('change', () => {
      c.set(select.value);
      onChange();
    });
    row.append(select);
    let last = '';
    return {
      row,
      refresh() {
        const opts = c.options();
        const sig = opts.map((o) => o[0]).join('|');
        if (sig !== last) {
          select.replaceChildren(...opts.map(([v, t]) => Object.assign(el('option', undefined, t), { value: v })));
          last = sig;
        }
        select.value = c.get();
      },
    };
  }
  const box = el('input');
  box.type = 'checkbox';
  box.setAttribute('aria-label', c.label);
  box.addEventListener('change', () => {
    c.set(box.checked);
    onChange();
  });
  label.prepend(box);
  return {
    row,
    refresh() {
      box.checked = c.get();
    },
  };
}

export interface More {
  label: string;
  controls: readonly Control[];
  extra?: readonly HTMLElement[];
}

export function mountSection(title: string, controls: readonly Control[], onChange: () => void, more?: More): Mounted {
  const root = el('section');
  if (title) root.append(el('h2', undefined, title));
  const rows = controls.map((c) => ({ c, ...mountOne(c, onChange) }));
  for (const r of rows) root.append(r.row);
  if (more) {
    const details = el('details', 'more');
    details.append(el('summary', undefined, more.label));
    const inner = more.controls.map((c) => ({ c, ...mountOne(c, onChange) }));
    for (const r of inner) details.append(r.row);
    details.append(...(more.extra ?? []));
    root.append(details);
    rows.push(...inner);
  }
  return {
    root,
    refresh() {
      for (const r of rows) {
        const show = r.c.visible ? r.c.visible() : true;
        r.row.hidden = !show;
        if (show) r.refresh();
      }
    },
  };
}

export { el };
