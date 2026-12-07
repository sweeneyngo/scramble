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

const ENUMS: Record<string, readonly string[]> = {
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

function assign(obj: Tree, path: string, raw: string): void {
  const keys = path.split('.');
  let node: Tree = obj;
  for (const k of keys.slice(0, -1)) {
    if (!Object.hasOwn(node, k)) return;
    const next = node[k];
    if (typeof next !== 'object') return;
    node = next;
  }
  const last = keys[keys.length - 1];
  if (last === undefined || !Object.hasOwn(node, last)) return;
  const current = node[last];
  if (current === undefined || typeof current === 'object') return;
  if (typeof current === 'number') {
    const v = Number(raw);
    if (Number.isFinite(v)) node[last] = v;
  } else if (typeof current === 'boolean') {
    node[last] = raw === 'true' || raw === '1';
  } else {
    const allowed = ENUMS[path];
    if (!allowed || allowed.includes(raw)) node[last] = raw;
  }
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
