# Reconciliation comparison

v22.22.0 · darwin · x64 · moon 0.1.20261218

Median / p95 across 100 calls after 24 warmups per case and engine. Each call includes decoding and encoding.

All fixtures are synthetic. A limit is an abstention. Steps count search operations. Compare timings only when both engines reach the same decision. First fit tries equal-value pairs in input order and cannot certify uniqueness.

| Ledger | Rows | Budget | Truth | First fit | v0.1.0 result / steps | Working tree result / steps | v0.1.0 ms | Working tree ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| single | 2 | 50000 | unique | fit | unique / 3 | unique / 2 | 0.098 / 1.326 | 0.116 / 1.005 |
| first-fit trap | 4 | 50000 | unique | stuck | unique / 13 | unique / 5 | 0.121 / 1.268 | 0.127 / 0.615 |
| row conflict | 6 | 50000 | impossible | stuck | impossible / 24 | impossible / 0 | 0.057 / 0.510 | 0.053 / 0.266 |
| total mismatch | 2 | 50000 | impossible | stuck | impossible / 0 | impossible / 0 | 0.017 / 0.110 | 0.017 / 0.124 |
| pair or merge | 5 | 50000 | ambiguous | stuck | ambiguous / 25 | ambiguous / 25 | 0.044 / 0.232 | 0.071 / 0.527 |
| disjoint days | 256 | 50000 | unique | fit | unique / 33024 | unique / 256 | 0.543 / 0.950 | 0.449 / 0.881 |
| distinct amounts | 256 | 50000 | unique | fit | limit / 50000 | unique / 256 | 0.549 / 0.793 | 0.391 / 0.527 |
| balanced gaps | 256 | 50000 | impossible | stuck | limit / 50000 | impossible / 1 | 0.562 / 0.665 | 0.342 / 0.611 |
| identical amounts | 256 | 200000 | ambiguous | fit | ambiguous / 57536 | ambiguous / 257 | 1.969 / 3.539 | 0.538 / 1.145 |
| merge 85×2 | 255 | 200000 | unique | stuck | limit / 200000 | unique / 43520 | 1.475 / 1.916 | 2.477 / 2.932 |
| split 85×2 | 255 | 200000 | unique | stuck | limit / 200000 | unique / 43520 | 1.409 / 1.610 | 2.387 / 2.678 |
| merge 64×3 | 256 | 200000 | unique | stuck | unique / 162624 | unique / 20608 | 1.714 / 2.143 | 1.312 / 1.684 |
| split 64×3 | 256 | 200000 | unique | stuck | unique / 162624 | unique / 20608 | 1.560 / 3.360 | 1.222 / 2.135 |
| one-step cap | 4 | 1 | ambiguous | fit | limit / 1 | limit / 1 | 0.010 / 0.057 | 0.011 / 0.042 |
| late conflict | 67 | 50000 | impossible | stuck | limit / 50000 | impossible / 156 | 1.374 / 1.688 | 0.109 / 0.184 |
| late conflict with merges | 70 | 50000 | impossible | stuck | limit / 50000 | impossible / 272 | 1.321 / 1.516 | 0.113 / 0.224 |
| dense equal-lot merge | 255 | 50000 | ambiguous | stuck | limit / 50000 | ambiguous / 256 | 2.373 / 3.094 | 0.435 / 0.691 |
| dated equal-lot merge | 255 | 50000 | unique | stuck | unique / 29240 | unique / 339 | 0.610 / 2.008 | 0.590 / 1.946 |
| dense equal-lot split | 255 | 50000 | ambiguous | stuck | limit / 50000 | ambiguous / 256 | 2.121 / 3.562 | 0.459 / 0.956 |
| dated equal-lot split | 255 | 50000 | unique | stuck | unique / 29240 | unique / 339 | 0.452 / 0.668 | 0.351 / 0.586 |

Decisive results out of 20 fixtures — v0.1.0 11, working tree 19. All decisive classifications and returned witnesses passed independent checks.
