export const DT = 0.025;
export const RELAX = 0.5;
export const SPEED_MEAN = 1.34;
export const SPEED_SD = 0.26;
export const SPEED_CAP = 1.3;
export const MAX_DELAY = 1;
export const CELL = 1.5;
export const NEIGHBOR_CAP = 1024;
export const WALL_A = 4;
export const WALL_B = 0.15;
export const TOUCH_SENSE = 0.6;

export const KIND_CROWD = 0;
export const KIND_DISTRACTED = 1;
export const KIND_STANDING = 2;
export const KIND_YOU = 3;
export type Kind = typeof KIND_CROWD | typeof KIND_DISTRACTED | typeof KIND_STANDING | typeof KIND_YOU;

export function isKind(v: number): v is Kind {
  return v === KIND_CROWD || v === KIND_DISTRACTED || v === KIND_STANDING || v === KIND_YOU;
}

export const GOAL_POINT = 0;
export const GOAL_DIR = 1;
export type GoalMode = typeof GOAL_POINT | typeof GOAL_DIR;

export const ARRIVE_PASS = 0;
export const ARRIVE_STOP = 1;
export type Arrival = typeof ARRIVE_PASS | typeof ARRIVE_STOP;
