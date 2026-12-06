# Rubik's Cube Solver

Deterministic pure-TypeScript Rubik's Cube solver targeting short HTM solutions (`make.fun` `rubiks-cube-solver-01-run-20261206`).

## Algorithm
- **Symmetry-reduced pruning tables** (16-way `D4h` symmetry):
  - Phase 1 `FlipSlice × Twist` (`pFST`, 70.5 MB, 4-bit packed, exact depths `0..9` + `>=10`)
  - Corner `CornerPerm × Twist` (`pCorner`, 6.1 MB, exact `0..11`)
  - Phase 2 `CornerPerm × UDEdgePerm` (`pCPEP`, 55.8 MB, 4-bit packed, exact `0..9` + `>=10`), plus `CornerPerm × Slice2` (66 KB) and `UDEdgePerm × Slice2` (968 KB)
- **Middle-G1 Shifted Two-Phase (`S = A · G · B`)** across all 6 views (3 axes × forward/inverse) with compact `Int32`-packed suffix buckets (`|B| <= 5`), zero-closure hot loops, and prime-strided traversal.
- **Deterministic 4-Wave Adaptive Global Budget** controlled strictly by node counts (zero wall-clock or RNG reads), plus built-in solution verification before writing `solution.txt`.

## Usage
```bash
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License
MIT (see `LICENSE`).
