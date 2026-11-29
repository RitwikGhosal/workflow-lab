# Comparing saved experiments and intervention branches

Issue #12 adds `compareSavedExperiments(artifacts)` to the shared experiment
interface. It reads detached JSON values without advancing a world, running new
trials, selecting controllers, or changing Learning Dynamics. The result exposes
histories, per-sample individual evaluation deltas, pairwise comparability checks,
original artifacts, and interpretation limitations. Rendering uses this result.

In the browser, use **Load saved experiments** to select multiple JSON files at
once. A new selection replaces the previous comparison atomically. Invalid input
clears the comparison and reports an error. The simulation worker and live
experiment remain separate. Loading/validation runs in a dedicated worker;
rendering large records can still cost memory and UI time.

Accepted artifacts are batch JSON reports, complete checkpoints (including nested
intervention provenance), browser/headless run records, and failure records with
a last valid state. HTML reports and Learning Dynamics research output have
separate schemas and are not comparison inputs. Use their existing viewers.
Unsupported schema/simulation/measurement versions and inconsistent provenance
are rejected, rather than silently converting definitions or applying defaults.

For headless comparison, save a JSON array of artifact paths as `saved.json`:

```json
["batch.json", "original-checkpoint.json", "branch-checkpoint.json"]
```

Paths resolve relative to the manifest. Existing inputs are read only:

```sh
npm run headless -- --compare saved.json --output comparison.json --report comparison.html
```

Only `--output` and `--report` may accompany `--compare`. Omit `--output` for
structured JSON on stdout. The standalone HTML works offline. Comparisons of
saved failure outcomes succeed: a recorded failure is data, not a failure of the
comparison tool. Invalid input fails with a diagnostic. Do not overwrite input
artifacts; input, manifest and output paths must differ.

## Scientific interpretation

Each history retains its artifact index, run ID, evolutionary seed, outcome,
requested and actual horizon where present, configuration and sampling policy.
For headless resumed records, the start tick is actual tick minus recorded
advanced ticks; the absolute requested horizon adds requested ticks to that start.
Both requested additional ticks and absolute horizon remain inspectable.
Each evaluated sample retains controller identities and weights, source ancestry,
local and scoped trial IDs, environment seeds, and complete effective evaluation
conditions. Checkpoints retain the full parent state and random state. Nested
interventions expose parent/branch identities, tick, simulated seconds and changes.
The original configuration remains inspectable in the preserved parent checkpoint.

Ecological series use their recorded simulated seconds and sampling interval,
with terminal/current observations retained. Lifetime food acquisition and
movement-plus-metabolism expenditure are cumulative energy means over all
organisms born, including deaths. Reproduction and population describe the shared
ecosystem. They are displayed separately from isolated reproduction-disabled
individual trials. No resampling, interpolation, common horizon or normalization
is invented. Configuration differences and unequal horizons are explicit.

Individual results retain survival seconds, food acquired in energy units and
movement-plus-metabolism expenditure in energy units for both controllers in each
trial. Death is retained, with survival censored at death or the fixed horizon.
Per-sample differences are descendant minus baseline, averaged over paired trials;
zero, negative and mixed results remain valid. Missing evaluations are unavailable,
never zero. Saved batch summaries and deltas are preserved as original input but
are not used as trusted comparison aggregates; displayed deltas are recomputed
from the saved trial metrics.

A pair is labelled as having a matched evaluation protocol only when effective
protocols (including evaluation configuration, seeds, starting energy, duration
and playback interval), evolutionary sample ticks, baseline ID and sampling policy
agree, and seeds are held out from both evolutionary histories. This intentionally
conservative check may reject equivalent protocols with reordered seeds or
different playback sampling. It establishes recorded protocol equality, not
statistical significance, equal controllers or competitive superiority. Branch
condition changes can also change the evaluation environment; these are flagged
as unmatched instead of attributing the difference to evolved controllers alone.
No new common-environment evaluations are run by this slice.

No histories are pooled and no winner is selected. Repeated records, evaluation
trials, multiple sampling ticks and intervention branches do not add independent
evolutionary histories. The count of distinct evolutionary seeds is only an upper
bound on independent histories; same-seed runs are treated conservatively as
potentially dependent even with different names or configurations. Seeds alone
cannot prove statistical independence. Extinction, ceiling interruptions, software
failures and missing descendants stay visible, including completed samples before
a later failure. Checkpoint-only comparisons cannot invent behavioural results.

Validation checks recorded schema, identities, measurement consistency and
protocol invariants. It does not authenticate files or replay their history.
Historical foraging values cannot be reconstructed exactly from final totals.
Cross-version/platform bitwise replay is not promised. Existing simulation,
evaluation, measurement and retention bounds remain in effect; comparison adds no
new scientific numerical defaults or learning algorithms. Large files, histories,
trial playback and all pairwise checks can consume substantial memory; use bounded
saved experiments on the target laptop.
