import type { JobResult } from '../bench/run';
import { METRICS, bootstrap, perSeed, type Estimate } from '../bench/stats';
import { AUTO_POLICIES, POLICY_LABEL, type AutoPolicyId, type Params } from '../sim/params';
import { SCENARIOS } from '../sim/scenarios';
import { el } from './controls';
import { bumpMap } from './scene';

type Row = { policy: AutoPolicyId; est: Estimate[] };
const BUMPS = METRICS.findIndex((m) => m.key === 'bumps');

function verdict(contenders: readonly Row[], baseline: Row | undefined): HTMLElement {
  const p = el('p', 'verdict');
  const top = contenders[0];
  if (!Number.isFinite(top.est[BUMPS].mean)) return p;
  const e = top.est[BUMPS];
  const f = (r: Row): string => r.est[BUMPS].mean.toFixed(2);
  if (baseline && baseline.est[BUMPS].hi < e.lo) {
    p.append(el('b', undefined, `Walking straight bumps least: ${f(baseline)} per trip.`), ` Best avoider: ${POLICY_LABEL[top.policy]}, ${f(top)}.`);
    return p;
  }
  const tied = contenders.slice(1).filter((r) => r.est[BUMPS].lo <= e.hi).map((r) => POLICY_LABEL[r.policy]);
  p.append(el('b', undefined, `Fewest bumps: ${POLICY_LABEL[top.policy]}, ${f(top)} per trip.`), tied.length > 0 ? ` Within noise: ${tied.join(', ')}.` : ' Clearly ahead.');
  return p;
}

function cell(e: Estimate, digits: number, best: boolean): HTMLElement {
  const td = el('td');
  td.append(
    el('span', best ? 'best' : undefined, Number.isFinite(e.mean) ? e.mean.toFixed(digits) : '–'),
    el('small', undefined, Number.isFinite(e.lo) ? `${e.lo.toFixed(digits)} to ${e.hi.toFixed(digits)}` : ''),
  );
  return td;
}

export function renderResults(body: HTMLElement, { params: p, seeds, trips }: { params: Params; seeds: number; trips: number }, results: readonly JobResult[]): void {
  const rows: Row[] = AUTO_POLICIES.map((policy) => ({ policy, est: METRICS.map((m) => bootstrap(perSeed(results.filter((r) => r.policy === policy).map((r) => r.trips), m))) }));
  const baseline = rows.find((r) => r.policy === 'straight');
  const contenders = rows.filter((r) => r.policy !== 'straight').toSorted((a, b) => a.est[BUMPS].mean - b.est[BUMPS].mean);
  const best = METRICS.map((m, k) => {
    const means = contenders.map((r) => r.est[k].mean);
    const top = m.better === 'low' ? Math.min(...means) : Math.max(...means);
    return means.filter((v) => v === top).length === 1 ? top : NaN;
  });
  const table = el('table');
  const head = el('tr');
  head.append(el('th', undefined, 'strategy'));
  for (const m of METRICS) {
    const th = Object.assign(el('th'), { title: m.hint });
    th.append(el('span', undefined, m.label), el('small', undefined, m.unit));
    head.append(th);
  }
  table.append(head);
  for (const { policy, est } of baseline ? [...contenders, baseline] : contenders) {
    const isBase = policy === 'straight';
    const tr = el('tr', isBase ? 'baseline' : undefined);
    tr.append(el('th', undefined, POLICY_LABEL[policy]), ...METRICS.map((m, k) => cell(est[k], m.digits, !isBase && est[k].mean === best[k])));
    table.append(tr);
  }
  const note = `${SCENARIOS[p.scenario].label}, ${p.people} people, ${seeds} crowds × ${trips} trip${trips > 1 ? 's' : ''}. Small text: 95% interval.`;
  const maps = el('div', 'maps');
  for (const { policy } of baseline ? [...contenders, baseline] : contenders) {
    const fig = el('figure');
    fig.append(bumpMap(SCENARIOS[p.scenario], results.filter((r) => r.policy === policy).flatMap((r) => r.events), 150), el('figcaption', undefined, POLICY_LABEL[policy]));
    maps.append(fig);
  }
  body.replaceChildren(verdict(contenders, baseline), el('p', 'note', note), table, maps);
}
