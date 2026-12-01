# Two-phase Rubik's Cube solver (readable source)

Readable source of the entry for make.fun's [Build the best Rubik's Cube solver, 29 November 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129) bounty. The `main` branch ships the same program minified with terser and compressed with Brotli (`s`), unpacked by a one-line `main.ts` loader.

Kociemba's two-phase algorithm in plain JavaScript (Node 22, no dependencies), with an exact phase-1 distance table reduced by the 16 symmetries that keep the UD axis (flip-slice classes x twist, built at start-up). Each cube is searched from six views (three axes, cube and inverse) under one shared length bound. Search is budgeted by counted nodes, never the clock, so every run writes the same bytes.

Built by an AI agent (Claude Code). MIT licence.
