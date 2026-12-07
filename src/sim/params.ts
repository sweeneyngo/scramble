export const POLICIES = ['straight', 'social', 'ttc', 'orca', 'vision', 'plan', 'manual'] as const;
export type PolicyId = (typeof POLICIES)[number];
export type AutoPolicyId = Exclude<PolicyId, 'manual'>;
export const AUTO_POLICIES: readonly AutoPolicyId[] = ['straight', 'social', 'ttc', 'orca', 'vision', 'plan'];

export const POLICY_LABEL: Record<PolicyId, string> = {
  straight: 'Straight line',
  social: 'Social force',
  ttc: 'Time-to-collision',
  orca: 'ORCA',
  vision: 'Vision heuristic',
  plan: 'Look-ahead',
  manual: 'You steer',
};

export const POLICY_NOTE: Record<PolicyId, string> = {
  straight: 'Walks straight at the goal and never dodges anyone. The baseline to beat.',
  social: 'Reacts to how close people are: everyone nearby pushes you away, harder the closer they get. Helbing & Molnár 1995.',
  ttc: 'Reacts to how soon you would collide: the sooner a predicted crash, the harder you turn or slow. Fit to real crowds. Karamouzas, Skinner & Guy 2014.',
  orca: 'Picks the velocity nearest your goal that stays collision-free for the next couple of seconds, trusting others to dodge half. van den Berg et al. 2011.',
  vision: 'Looks for the heading that gets you closest to the goal before you would touch anyone, and slows only when the gap ahead is short. Moussaïd et al. 2011.',
  plan: 'Tries dozens of headings and speeds, including standing still, and plays each a few seconds forward assuming everyone keeps walking as they are. Takes the one that best trades progress against the soonest predicted contact. RVO sampling cost, van den Berg et al. 2008.',
  manual: 'You steer with the arrow keys or WASD. Hold Shift to slow down.',
};

export const SCENARIO_IDS = ['scramble', 'sidewalk', 'plaza', 'cross'] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

const oneOf =
  <T extends string>(ids: readonly T[]) =>
  (v: string): v is T =>
    ids.some((id) => id === v);

export const isScenarioId = oneOf(SCENARIO_IDS);
export const isPolicyId = oneOf(POLICIES);
export const isAutoPolicyId = oneOf(AUTO_POLICIES);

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
  planHorizon: number;
  planCaution: number;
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
  planHorizon: 3,
  planCaution: 2,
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

export const CROWD_WALKER: Readonly<Walker> = { ...defaultYou(), margin: 0.05 };

export function cloneParams(p: Params): Params {
  return structuredClone(p);
}
