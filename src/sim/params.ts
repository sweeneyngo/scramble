export const POLICIES = ['straight', 'social', 'ttc', 'orca', 'vision', 'manual'] as const;
export type PolicyId = (typeof POLICIES)[number];
export type AutoPolicyId = Exclude<PolicyId, 'manual'>;
export const AUTO_POLICIES: readonly AutoPolicyId[] = ['straight', 'social', 'ttc', 'orca', 'vision'];

export const POLICY_LABEL: Record<PolicyId, string> = {
  straight: 'Straight line',
  social: 'Social force',
  ttc: 'Time-to-collision',
  orca: 'ORCA',
  vision: 'Vision heuristic',
  manual: 'You steer',
};

export const POLICY_NOTE: Record<PolicyId, string> = {
  straight: 'Walks at the goal and never avoids anyone. The baseline.',
  social: 'Helbing & Molnár 1995. Others push you away with a force that decays with distance.',
  ttc: 'Karamouzas, Skinner & Guy 2014. Repulsion grows as the predicted time to collision shrinks: E ∝ τ⁻² e^(−τ/τ₀). Fit to real crowd data.',
  orca: 'van den Berg et al. 2011. Picks the velocity closest to the goal that is collision-free for a time horizon, assuming others take half the effort.',
  vision: 'Moussaïd, Helbing & Theraulaz 2011. Scans the visual field for the heading that gets closest to the goal before first contact, and slows to keep a safe gap.',
  manual: 'Arrow keys or WASD set your heading. Hold Shift to slow down.',
};

export const SCENARIO_IDS = ['scramble', 'sidewalk', 'plaza', 'cross'] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

export function isScenarioId(v: string): v is ScenarioId {
  return SCENARIO_IDS.some((id) => id === v);
}

export function isPolicyId(v: string): v is PolicyId {
  return POLICIES.some((id) => id === v);
}

export function isAutoPolicyId(v: string): v is AutoPolicyId {
  return AUTO_POLICIES.some((id) => id === v);
}

export interface Tuning {
  socialA: number;
  socialB: number;
  socialLambda: number;
  ttcK: number;
  ttcTau0: number;
  orcaHorizon: number;
  orcaNeighbors: number;
  visionDmax: number;
  visionTau: number;
}

export const DEFAULT_TUNING: Readonly<Tuning> = {
  socialA: 3,
  socialB: 0.4,
  socialLambda: 0.3,
  ttcK: 1.5,
  ttcTau0: 3,
  orcaHorizon: 2,
  orcaNeighbors: 10,
  visionDmax: 8,
  visionTau: 0.5,
};

export interface Walker {
  policy: PolicyId;
  speed: number;
  maxAccel: number;
  sense: number;
  fov: number;
  margin: number;
  delay: number;
  extrapolate: boolean;
  radius: number;
  tune: Tuning;
}

export const CROWD_WALKER: Readonly<Walker> = {
  policy: 'ttc',
  speed: 1.34,
  maxAccel: 3,
  sense: 6,
  fov: 200,
  margin: 0.05,
  delay: 0,
  extrapolate: false,
  radius: 0.23,
  tune: { ...DEFAULT_TUNING },
};

export interface Params {
  scenario: ScenarioId;
  people: number;
  crowdPolicy: AutoPolicyId;
  distracted: number;
  standing: number;
  waves: boolean;
  seed: number;
  you: Walker;
}

export function defaultYou(): Walker {
  return {
    policy: 'ttc',
    speed: 1.34,
    maxAccel: 3,
    sense: 6,
    fov: 200,
    margin: 0.1,
    delay: 0,
    extrapolate: false,
    radius: 0.23,
    tune: { ...DEFAULT_TUNING },
  };
}

export function defaultParams(): Params {
  return {
    scenario: 'scramble',
    people: 400,
    crowdPolicy: 'ttc',
    distracted: 0.1,
    standing: 0.08,
    waves: true,
    seed: 1,
    you: defaultYou(),
  };
}

export function cloneParams(p: Params): Params {
  return { ...p, you: { ...p.you, tune: { ...p.you.tune } } };
}
