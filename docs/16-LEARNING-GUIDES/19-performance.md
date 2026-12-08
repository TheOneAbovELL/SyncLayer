# 19. Performance optimization

## The concept
Measure, find the bottleneck, change one thing, re-measure.

## Why SyncLayer needs it
Prevent guessing.

## How it works / how SyncLayer implements it
Benchmarks in `scripts/bench`; index + lean + cache improved the task list from 31 to 78.5 rps on one rig; remaining gap analysed, not removed.

## Source files
PERFORMANCE-REPORT, PERFORMANCE-OPTIMIZATION-LOG

## How to run it
`node scripts/bench/bench-api.mjs`

## How to test it
The `explain` guard test.

## Common mistakes
Trusting a benchmark without checking `non2xx` (BUG #7).

## Interview questions
- How would you find the remaining bottleneck?

## Possible improvements
CPU profiles, separate DB host.
