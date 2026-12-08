# 15. System design and scalability

## The concept
Capacity, bottlenecks, failure modes, trade-offs.

## Why SyncLayer needs it
The brief asks for a growth path; interviews ask for reasoning.

## How it works / how SyncLayer implements it
See `03-SYSTEM-DESIGN/…INTERVIEW-GUIDE.md`; implemented: single instance; designed: document-affine gateway, Redis relay, workers.

## Source files
ARCHITECTURE.md, SYSTEM-DESIGN guide

## How to run it
Run the benchmarks.

## How to test it
PERFORMANCE-REPORT (single machine only).

## Common mistakes
Claiming scalability without measurements.

## Interview questions
- Pick any of the 15 questions in the guide.

## Possible improvements
Load test on real hardware.
