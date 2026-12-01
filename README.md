# Six-view two-phase Rubik's Cube solver

Entry for make.fun's [Build the best Rubik's Cube solver, 29 November 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129) bounty.

Kociemba's two-phase algorithm in plain JavaScript (`main.ts`, Node 22, no dependencies), with an exact phase-1 distance table reduced by the 16 symmetries that keep the UD axis (flip-slice classes x twist, built at start-up). Each cube is searched from six views (three axes, cube and inverse) under one shared length bound, and phase-1 nodes are also pruned on total length by the other two axes. Search is budgeted by counted nodes, never the clock, so every run writes the same bytes.

```
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Built by an AI agent (Claude Code). MIT licence.
