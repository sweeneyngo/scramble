import { AUTO_POLICIES, POLICIES, SCENARIO_IDS, defaultParams, type Params } from '../sim/params';
import { SCENARIOS } from '../sim/scenarios';

type Leaf = number | string | boolean;
type Tree = { [k: string]: Leaf | Tree };

function isTree(v: unknown): v is Tree {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  return Object.values(v).every((x) => typeof x === 'number' || typeof x === 'string' || typeof x === 'boolean' || isTree(x));
}

function asTree(p: Params): Tree {
  if (!isTree(p)) throw new Error('params are not a plain tree');
  return p;
}

const ENUMS: Partial<Record<string, readonly string[]>> = {
  scenario: SCENARIO_IDS,
  crowdPolicy: AUTO_POLICIES,
  'you.policy': POLICIES,
};

function leaves(obj: Tree, prefix: string, out: Map<string, Leaf>): Map<string, Leaf> {
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'object') leaves(v, path, out);
    else out.set(path, v);
  }
  return out;
}

function coerce(current: Leaf | Tree, raw: string, allowed: readonly string[] | undefined): Leaf | undefined {
  if (typeof current === 'number') return Number.isFinite(Number(raw)) ? Number(raw) : undefined;
  if (typeof current === 'boolean') return raw === 'true' || raw === '1';
  if (typeof current === 'string' && (allowed === undefined || allowed.includes(raw))) return raw;
  return undefined;
}

function assign(obj: Tree, path: string, raw: string): void {
  const keys = path.split('.');
  const last = keys.pop() ?? '';
  let node: Tree = obj;
  for (const k of keys) {
    const next = Object.hasOwn(node, k) ? node[k] : undefined;
    if (typeof next !== 'object') return;
    node = next;
  }
  if (!Object.hasOwn(node, last)) return;
  const v = coerce(node[last], raw, ENUMS[path]);
  if (v !== undefined) node[last] = v;
}

function defaultsFor(p: Params): Params {
  const d = defaultParams();
  d.scenario = p.scenario;
  d.people = SCENARIOS[p.scenario].people;
  return d;
}

export function encodeParams(p: Params): string {
  const base = leaves(asTree(defaultsFor(p)), '', new Map());
  base.set('scenario', defaultParams().scenario);
  const now = leaves(asTree(p), '', new Map());
  const q = new URLSearchParams();
  for (const [k, v] of now) {
    if (base.get(k) === v) continue;
    q.set(k, typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v));
  }
  return q.toString();
}

export function decodeParams(s: string): Params {
  const p = defaultParams();
  const tree = asTree(p);
  const q = new URLSearchParams(s);
  for (const [k, v] of q) assign(tree, k, v);
  const sc = SCENARIOS[p.scenario];
  p.people = q.has('people') ? Math.min(sc.maxPeople, Math.max(1, Math.round(p.people))) : sc.people;
  return p;
}
