# Holdout ledger

Dev seeds 1–32 are read freely. Holdout seeds start at 10000 and each block is read **once**, after the rule below is committed. A block that has been read is spent; the next decision needs a fresh block.

## 1. Look-ahead as the default strategy for "you"

**Committed before reading.** Block: seeds 10000–10031, all four scenes at their default settings, 2 trips per seed. Look-ahead at default tuning (horizon 3 s, caution 2) against time-to-collision, the current default.

- **Unit:** one seed × scene, bumps per trip. Paired difference, look-ahead minus TTC, over 128 units. 95% percentile bootstrap, 2000 resamples.
- **Ships as the default if** all three hold:
  1. the upper end of the bootstrap interval is below 0;
  2. look-ahead has no more stuck trips (timeouts) than TTC;
  3. pooled delay is at most 10 percentage points above TTC's.
- **Otherwise** look-ahead stays an opt-in strategy, and TTC stays the default.
- Vision and ORCA are reported alongside. They don't decide anything.

**Dev evidence behind the rule** (tuned on seeds 1–16, checked on untouched seeds 17–32):

| | Bumps/trip, seeds 1–16 | Bumps/trip, seeds 17–32 | Delay | Turn rate | Mean \|Δspeed\| |
|---|---|---|---|---|---|
| TTC | 0.88 | 0.92 | 32% / 26% | 40 °/s | 0.57 m/s² |
| Look-ahead | 0.63 | 0.62 | 32% / 35% | 15 °/s | 0.23 m/s² |
| Vision | 0.88 | 0.91 | 13% / 13% | 14 °/s | 0.14 m/s² |

The paired difference against TTC was −0.24 [−0.56, +0.01] on seeds 1–16 and −0.31 [−0.63, +0.05] on seeds 17–32, at 64 units each. The noise floor at 128 units is about ±0.25.

**Negative results on dev seeds 1–16**, pooled bumps/trip:

| Idea | Result |
|---|---|
| Seeing 360° instead of 200° | TTC 0.81, vision 1.30, ORCA 1.05, look-ahead 0.77. No gain, so the gap to the oracle is not blindness. |
| Reciprocal prediction (others take 30–50% of the dodge) | 1.38–2.09, and the sidewalk triples. Deleted. |
| Cost on velocity change (smoothing) | 0.73–0.81, slightly smoother. Earned nothing. Deleted. |
| Horizon 2 s / 5 s | 1.00 / 0.96 at caution 1, and 0.85 for 5 s at caution 2. |
| Caution 0.5 / 1 / 3 / 4 | 1.06 / 1.04 / 0.61 (41% delay) / 0.90 (51% delay, 3 stuck). |

**Read once on 2026-12-06.** Block 10000–10031 is now spent.

| | Bumps/trip | Scramble | Sidewalk | Plaza | Crossing | Delay | Stuck | Turn rate | Mean \|Δspeed\| |
|---|---|---|---|---|---|---|---|---|---|
| TTC | 0.95 | 1.16 | 1.92 | 0.05 | 0.66 | 28% | 0 | 39 °/s | 0.55 m/s² |
| Look-ahead | **0.62** | 0.95 | 1.05 | 0.09 | 0.38 | 35% | 0 | 15 °/s | 0.23 m/s² |
| Vision | 1.02 | 1.44 | 1.75 | 0.13 | 0.77 | 13% | 0 | 14 °/s | 0.14 m/s² |
| ORCA | 0.95 | 1.56 | 2.17 | 0.02 | 0.06 | 19% | 0 | 18 °/s | 0.32 m/s² |

Paired difference, look-ahead minus TTC: **−0.33 [−0.80, +0.02]**. Criterion 1 **fails** by a hair; criteria 2 and 3 pass.

**Decision:** look-ahead stays opt-in, and TTC stays the default. On three separate seed blocks the reduction is the same, 31–35%. But the interval was required to exclude zero and it doesn't, so the rule holds as committed.

Next time: confirm on a fresh block (10032 and up) with 64 seeds. The per-unit spread is heavy-tailed, so 128 units aren't enough to resolve an effect of about −0.3.
