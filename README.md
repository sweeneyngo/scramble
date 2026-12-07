# scramble

A **crowd-walking simulator** for testing how to dodge people.
You are one walker crossing a Shibuya-style scramble, a packed sidewalk, an open plaza or two crossing streams. Pick how you steer, change how you perceive and move, and see how often you bump into people, how far you detour and how much you brake and weave.

scramble is a static TypeScript site: a typed-array crowd simulation, a canvas renderer and a benchmark that runs every steering strategy on the same random seeds across your CPU cores. It keeps no state beyond the URL and talks to no server.

## How it works

- **The crowd.** Everyone else walks with the time-to-collision model by default (switchable live). Each person has a preferred speed drawn from N(1.34, 0.26) m/s and a body radius of 0.20–0.26 m. A configurable share are *not looking*: they walk straight at their goal and never yield. In the plaza, some people stand still.
- **You.** The orange walker steers with one of six strategies, or you steer it yourself with the arrow keys:

  | Strategy | Source | Idea |
  |---|---|---|
  | Straight line | baseline | Walk at the goal and never avoid anyone. |
  | Social force | Helbing & Molnár 1995 | Others push you with a force that decays with *distance*. |
  | Time-to-collision | Karamouzas, Skinner & Guy 2014 | Repulsion grows as the *predicted time to collision* τ shrinks, E ∝ τ⁻² e^(−τ/τ₀). Fit to real crowd data. |
  | ORCA | van den Berg et al. 2011 | Pick the velocity nearest your goal that stays collision-free for a time horizon, assuming others take half the effort. |
  | Vision heuristic | Moussaïd, Helbing & Theraulaz 2011 | Pick the heading that gets you closest to the goal before first contact, and cap your speed to keep a safe gap. |
  | Look-ahead | van den Berg et al. 2008 (RVO sampling cost) | Try 55 velocities (18 headings × 3 speeds, plus standing still). Assume everyone keeps walking as they are, and take the velocity that best trades progress against the soonest predicted contact within 3 s. |

- **Human limits.** Every strategy goes through the same body: a maximum acceleration, a field of view, an attention range, personal space, and a *reaction delay*. With a delay you steer on where people were that long ago. Turn on *extrapolate* to project each person forward by velocity × delay first.
- **Physics.** Fixed 40 Hz steps with semi-implicit Euler integration. Overlapping bodies are separated and lose their closing velocity, so a bump is a real contact event, not just a number.
- **Speed.** Agents live in struct-of-arrays `Float64Array`s. A counting-sort spatial grid stores a cell-ordered copy of the state, and each neighbour query scans one contiguous slice per grid row, clipped to the sensing circle. Nothing allocates on the per-step path. The live view gives the simulation a frame budget and shows the real speed when it falls behind.
- **Metrics per trip.** Bumps (contact onsets), contact time, closest gap, delay and detour against the straight line, mean |Δspeed| per second, and mean |Δheading| per second.

## What the benchmark says so far

Default settings (TTC crowd, 10% not looking, no reaction delay). 32 dev seeds × 2 trips per strategy, mean [95% bootstrap interval over seeds]:

| Scene | Straight | Social force | TTC | ORCA | Vision |
|---|---|---|---|---|---|
| Scramble, bumps/trip | 3.05 [2.38, 3.84] | 2.13 [1.56, 2.78] | 1.86 [1.14, 2.66] | **1.03** [0.56, 1.55] | 1.56 [1.06, 2.17] |
| Scramble, delay | 5% | 33% | 26% | 20% | **14%** |
| Sidewalk, bumps/trip | 5.08 [3.89, 6.36] | 6.03 [4.61, 7.53] | **1.20** [0.73, 1.73] | 2.64 [1.42, 4.13] | **1.20** [0.80, 1.63] |
| Sidewalk, delay | 5% | 63% | 38% | 30% | **15%** |
| Plaza, bumps/trip | 1.00 [0.72, 1.28] | 0.61 [0.41, 0.83] | 0.09 [0.03, 0.17] | **0.03** [0.00, 0.08] | 0.11 [0.02, 0.23] |
| Crossing streams, bumps/trip | 1.69 [1.34, 2.05] | 1.83 [1.45, 2.20] | 0.45 [0.20, 0.77] | **0.14** [0.05, 0.27] | 0.69 [0.45, 0.95] |

- **Anticipation beats proximity.** All three strategies that predict where people are *going* (TTC, ORCA, vision) bump far less than social force, which only reacts to how *close* people are. In the dense two-way sidewalk, social force does worse than not avoiding at all.
- **Turn early, slow late.** The vision heuristic is never clearly the best at avoiding contact, but it has the lowest delay of the avoiding strategies in every scene. It also brakes the least (0.09–0.17 m/s² vs 0.33–0.76 for TTC) and weaves less than TTC and social force everywhere. It mostly adjusts heading and slows only when the gap in front gets short. TTC weaves the most (24–52 °/s).
- **Other people's attention matters as much as yours.** With nobody looking at their phone, bumps in the scramble fall by roughly half for TTC (1.86 → 0.70) and vision (1.56 → 0.89).
- **Reaction time hurts, prediction claws it back.** A 0.4 s delay roughly doubles or triples bumps in the scramble (TTC 1.86 → 6.45, ORCA 1.03 → 3.03, vision 1.56 → 3.44). Extrapolating by velocity × delay recovers part of it (TTC → 3.13, ORCA → 2.05, vision → 2.92).

These are exploratory numbers on dev seeds 1–32. The in-app comparison uses seeds from 1000 up. Before treating a difference as settled, write down the decision rule, then rerun it once on a fresh seed block and log the read in [docs/holdout.md](docs/holdout.md). Seeds 10000–10031 are spent, so the next block starts at `--seed0=10032`. The crowd here walks by TTC, so a TTC walker is among its own kind. Try a different crowd model before generalising.

## Performance

Benchmarking was performed on a 12th Gen Intel Core i7-1270P under Node 23 on the bundled build (`pnpm prof`). Each cell is the mean wall-clock time of one 25 ms simulation step after a 5 s warm-up, single-threaded.

| Crowd model | Scramble (400) | Sidewalk (260) | Plaza (350) | Crossing (300) |
|---|---|---|---|---|
| Social force | 1.27 ms | 1.02 ms | 0.77 ms | 0.83 ms |
| Time-to-collision | 1.25 ms | 0.91 ms | 0.70 ms | 0.70 ms |
| ORCA | 1.53 ms | 1.16 ms | 0.92 ms | 0.89 ms |
| Vision heuristic | 9.80 ms | 7.15 ms | 5.85 ms | 5.80 ms |
| Look-ahead | 12.2 ms | 8.95 ms | 6.28 ms | 7.09 ms |

At the default TTC crowd, real time uses about 5% of one core. The vision heuristic scores ~70 headings per walker every step, and look-ahead scores 55 velocities. Both are costly as whole-crowd models but cheap for one walker. The comparison benchmark runs 192 simulations (6 strategies × 32 seeds, 2 trips each) in about a minute on 15 threads.

---

## Installation

Clone the repo and install dependencies:

```bash
git clone https://github.com/sweeneyngo/scramble.git
cd scramble
pnpm install
```

## Usage

Run the Vite dev server, then open the app:

```bash
pnpm dev
```

```
space            pause
R                restart
N                new seed
B                replay your last bump (again to return)
arrows / WASD    steer (strategy "You steer"), Shift to slow down
```

Every setting is mirrored in the URL, so a configuration can be shared as a link.

Three tools help you see *why* bumps happen:
- **Replay bump** rewinds the last 3 s before your most recent bump and plays them at a third of the speed. The person you hit is ringed.
- **Ghost** runs a second you in the same crowd and seed with another strategy. It's drawn dashed, and both bump counts sit in the legend.
- **Bump spots** (under display) marks where you've bumped since the last restart. The comparison also draws a bump map for each strategy under its table.

The ghost's crowd reacts to the ghost, not to you, so the two crowds drift apart over time. Compare the counts over a few minutes, not single encounters.

Run the headless comparison from the command line. It uses the same simulation code, on worker threads:

```bash
pnpm bench --scenario=scramble --seeds=32 --trips=2
pnpm bench --scenario=sidewalk --policies=ttc,vision --delay=0.4 --extrapolate=on
pnpm bench --scenario=plaza --crowd=orca --distracted=0 --seed0=10000 --json=out.json
```

Check correctness and speed:

```bash
pnpm test        # grid vs brute force, ORCA feasibility, determinism, invariants, worker pool
pnpm typecheck
pnpm lint        # oxlint, type-aware, warnings are errors
pnpm prof        # ms per step for each crowd model and scene
```

## Research: fewest bumps

Two tools dig into where bumps come from and how many are avoidable:

```bash
pnpm taxonomy --seeds=32           # each bump: who closed the gap, from which side, against whom
pnpm oracle --seeds=16 --trips=2   # a planner that sees the future, as a ceiling
```

On dev seeds 1–16 at default settings, the oracle replans every 0.25 s by simulating 19 heading and speed choices 2 s ahead on a copy of the world. It averages **0.05 bumps per trip** with 6% delay, against 0.88 for the best strategies (TTC and vision). About 94% of their bumps are avoidable in principle. The taxonomy shows where they come from: with TTC and vision, 66–76% of bumps are closed by the *other* walker, mostly phone users arriving from behind or the side.

What closes part of that gap, and what doesn't (pooled over all four scenes, 2 trips per seed; full numbers in [docs/holdout.md](docs/holdout.md)):

- **Blindness isn't the problem.** Seeing 360° instead of 200° doesn't reduce bumps for any strategy. TTC goes 0.88 → 0.81, within noise; vision and ORCA get worse.
- **Look-ahead cuts bumps by a third.** Scoring sampled velocities against straight-line predictions gives 0.62–0.63 bumps per trip on every seed block, against 0.88–0.95 for TTC. Delay is about the same (32–35% vs 26–32%), and it weaves less than half as much (15 vs 40 °/s).
  - On the held-back seeds 10000–10031 the paired difference was −0.33 [−0.80, +0.02]. The pre-committed rule needed the interval to exclude zero, so **look-ahead is opt-in and TTC stays the default** until a fresh, larger block confirms it.
- **Assuming others share the dodge backfires.** Reciprocal prediction, where people are assumed to take 30–50% of the avoidance as in RVO, raises bumps to 1.4–2.1 and triples them on the sidewalk. Phone users never yield, and the planner bets on them.
- **What's left is reaction modelling.** The oracle wins by knowing how attentive walkers will respond to *you*. Straight-line prediction treats them as obstacles that won't move, which costs delay; reciprocal prediction trusts everyone, which costs bumps. Telling the two kinds of walker apart is the open problem.

## Deployment

Pushing to `main` runs `.github/workflows/deploy-build.yml`, which tests, builds and publishes `dist/` to GitHub Pages at [ifuxyl.dev/scramble](https://ifuxyl.dev/scramble/).

## Credits

Set in [Allo](https://joshpuckett.me) by Josh Puckett, derived from Inter, under the SIL Open Font License (`src/fonts/Allo/OFL.txt`).
