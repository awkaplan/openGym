// @vitest-environment happy-dom
// The watch link under random abuse: the second share of the seeds (watch-sim-property.js has the run and what it checks).
// RUN_SEED=<n> replays one seed, WATCH_SIM_RUNS=<n> runs n seeds, SEED_FROM=<k> starts at seed k.
import { propertySuite } from './watch-sim-property.js'

propertySuite(1, 3)
