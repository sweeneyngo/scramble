interface Common {
  label: string;
  hint?: string;
  visible?: () => boolean;
}

export interface NumControl extends Common {
  kind: 'num';
  min: number;
  max: number | (() => number);
  step: number;
  show(v: number): string;
  get(): number;
  set(v: number): void;
}

export interface SelControl extends Common {
  kind: 'sel';
  options(): readonly (readonly [string, string])[];
  get(): string;
  set(v: string): void;
}

export interface CheckControl extends Common {
  kind: 'chk';
  get(): boolean;
  set(v: boolean): void;
}

export type Control = NumControl | SelControl | CheckControl;

interface NumSpec {
  min: number;
  max: number | (() => number);
  step: number;
  unit?: string;
  hint?: string;
  show?: (v: number) => string;
  visible?: () => boolean;
  after?: () => void;
}

export function num<K extends string>(obj: Record<K, number>, key: K, label: string, spec: NumSpec): NumControl {
  const digits = [1, 0.1].filter((s) => spec.step < s).length;
  return {
    kind: 'num',
    label,
    ...spec,
    show: spec.show ?? ((v) => `${v.toFixed(digits)}${spec.unit ?? ''}`),
    get: () => obj[key],
    set: (v) => {
      obj[key] = v;
      spec.after?.();
    },
  };
}

export function chk<K extends string>(obj: Record<K, boolean>, key: K, label: string, spec: Omit<Common, 'label'> & { after?: () => void } = {}): CheckControl {
  return {
    kind: 'chk',
    label,
    ...spec,
    get: () => obj[key],
    set: (v) => {
      obj[key] = v;
      spec.after?.();
    },
  };
}

export interface Mounted {
  readonly root: HTMLElement;
  readonly refresh: () => void;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls !== undefined) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function input(c: Control, onChange: () => void): { field: HTMLElement; value?: HTMLElement; refresh: () => void } {
  switch (c.kind) {
    case 'num': {
      const range = Object.assign(el('input'), { type: 'range', min: String(c.min), step: String(c.step) });
      const out = el('output', 'value');
      range.addEventListener('input', () => {
        c.set(Number(range.value));
        onChange();
      });
      return {
        field: range,
        value: out,
        refresh: () => {
          range.max = String(typeof c.max === 'function' ? c.max() : c.max);
          range.value = String(c.get());
          out.textContent = c.show(c.get());
        },
      };
    }
    case 'sel': {
      const select = el('select');
      select.addEventListener('change', () => {
        c.set(select.value);
        onChange();
      });
      return {
        field: select,
        refresh: () => {
          const opts = c.options();
          if (select.options.length !== opts.length) select.replaceChildren(...opts.map(([v, t]) => Object.assign(el('option', undefined, t), { value: v })));
          select.value = c.get();
        },
      };
    }
    case 'chk': {
      const box = Object.assign(el('input'), { type: 'checkbox' });
      box.addEventListener('change', () => {
        c.set(box.checked);
        onChange();
      });
      return {
        field: box,
        refresh: () => {
          box.checked = c.get();
        },
      };
    }
    default:
      return c satisfies never;
  }
}

function row(c: Control, onChange: () => void): { c: Control; row: HTMLElement; refresh: () => void } {
  const wrap = el('div', `row row-${c.kind}`);
  const label = el('label', 'label', c.label);
  if (c.hint !== undefined) label.title = c.hint;
  const { field, value, refresh } = input(c, onChange);
  field.setAttribute('aria-label', c.label);
  if (value) label.append(value);
  if (c.kind === 'chk') label.prepend(field);
  wrap.append(label);
  if (c.kind !== 'chk') wrap.append(field);
  return { c, row: wrap, refresh };
}

export function mountSection(title: string, controls: readonly Control[], onChange: () => void, more?: { label: string; controls: readonly Control[]; extra?: readonly HTMLElement[] }): Mounted {
  const root = el('section');
  if (title) root.append(el('h2', undefined, title));
  const rows = controls.map((c) => row(c, onChange));
  root.append(...rows.map((r) => r.row));
  if (more) {
    const details = el('details', 'more');
    const inner = more.controls.map((c) => row(c, onChange));
    details.append(el('summary', undefined, more.label), ...inner.map((r) => r.row), ...(more.extra ?? []));
    root.append(details);
    rows.push(...inner);
  }
  return {
    root,
    refresh: () => {
      for (const r of rows) {
        r.row.hidden = !(r.c.visible?.() ?? true);
        if (!r.row.hidden) r.refresh();
      }
    },
  };
}
