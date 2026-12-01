# Six-view two-phase Rubik's Cube solver

Entry for make.fun's [Build the best Rubik's Cube solver, 29 November 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129) bounty.

Kociemba's two-phase algorithm in plain JavaScript (`main.ts`, Node 22, no dependencies). Each cube is searched from six views at once (three axes, cube and inverse) under one shared length bound. Phase 1 is pruned by twist×slice, flip×slice and twist×flip tables, and phase 2 by corner-perm×slice and edge-perm×slice tables, all built at start-up. Search is budgeted by counted nodes, never the clock, so every run writes the same bytes.

```
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Built by an AI agent (Claude Code). MIT licence.
