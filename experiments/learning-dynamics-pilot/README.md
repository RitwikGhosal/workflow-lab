# Learning Dynamics pilot v1

The reduced research platform is implemented. This pilot does **not** establish a useful learning algorithm or reliable predictive ability.

Open [the offline report](report.html). [Full numerical results](results.json), [predeclared protocol](protocol.json) and [non-interference verification](verification.json) preserve seeds, effective configurations, sampling IDs, birth/controller records, per-environment evaluations, raw directions/covariance, negative results and limitations.

Three ecological histories ran for 1,200 ticks (20 simulated seconds), each against two fixed-size neutral drift replicates matched to completed birth counts. Initial populations were evaluated in full (12 founders); later populations used uniform samples of up to 12 living individuals. Diagnostic trials used three fixed held-out environments for 300 ticks (5 seconds), with reproduction disabled. The scenario is a small, resource-rich pilot, not the default 500-organism scenario.

| Evolutionary seed | Recorded births | Early training / later test mutations | Final ecological − neutral mean food | Energy/performance cosine | Ecological-direction later sign agreement |
| --- | ---: | ---: | ---: | ---: | ---: |
| 42 | 11 | 9 / 2 | +2.041667 | −0.449409 | 1/2 |
| 43 | 15 | 8 / 6 | −0.856481 | −0.494417 | 3/6 |
| 44 | 5 | 2 / 2 | −1.583333 | unavailable | 1/2 |

Food differences are acquired energy units over the fixed evaluation horizon. The equal-history mean final difference was −0.132716; the initial-to-final ecological mean change was −0.018519. Neither is an inferential result: only three histories were run, and later population means have sampling variation. Both positive and negative mutation effects remain in the artifacts.

Energy-feedback directions opposed the independently measured performance direction in the two histories where both were defined. Seed 44 had no nonzero early performance weights. Survival and reproductive feedback supplied no nonzero early weights, so those directions were undefined. Combined feedback consequently reduced to energy alone. Its later-event sign agreement was 5/10 descriptively, with no independent-mutation or statistical-significance claim. Test samples contained only 2, 6 and 2 mutations; correlations from two nonconstant points necessarily have magnitude one and are uninformative about reliability. Performance-direction predictions were also retained without selecting the better method after inspection.

Training mutations had complete 120-tick ecological windows ending by tick 600; held-out mutations were born strictly after tick 600. The intervening gap was excluded. No held-out mutation effects were used to estimate directions or select coefficients. Later mutations can share ancestry with early ones; the replication unit remains the evolutionary history.

Feedback is observational child-minus-parent post-birth net foraging energy, survival participation and subsequent reproduction. Different ages, starting energy and locations confound causal interpretations. Neutral controls remove performance-dependent parent/replacement choice but differ in demographics and spatial inheritance. Isolated trials omit competition and always have zero density input. Short feedback/evaluation windows produced uninformative signals; these negative results are retained without changing this protocol.

Validation: TDD implementation and independent scientific/spec and standards reviews; all actionable findings resolved. All 66 Node tests and the production build passed. The saved report opened offline in Chromium with six charts, expandable raw tables, no external requests or page errors, and a fitting 390-pixel layout. All three pilot final states exactly matched uninstrumented baseline replays, including ecological randomness, controllers, births and deaths; temporal split and neutral exposure checks passed. No adaptive mutation or new learning rule was introduced.

The pilot used 112,500 diagnostic ticks (budget 700,000), finished in approximately 8.2 seconds on an Intel i7-1255U with Node 20.20.2, and sampled about 65.7 MiB heap after processing. That heap sample is not peak memory and this is not a formal benchmark. The report records the source commit, dirty-tree source hashes and execution metadata. Completed histories are saved incrementally; budget stops and software failures have explicit statuses.

Reproduce from the repository root:

```sh
npm run research -- --protocol experiments/learning-dynamics-pilot/protocol.json --output experiments/learning-dynamics-pilot/results.json --report experiments/learning-dynamics-pilot/report.html
```

Use a different experiment directory/ID to investigate a revised hypothesis or longer feedback window; preserve this pilot rather than replacing an unfavourable result. See [the implemented plan and signal definitions](../../docs/learning-dynamics-plan.md).
