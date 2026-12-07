# WebAssembly solver

Run `node main.ts` with Node 22.23.4. The launcher loads `p`, the golfed
JavaScript source. Run `node solver.ts` to use the readable source directly.

`kernel.js` describes the kernel in integer WebAssembly instructions
and encodes the module in memory at startup. The solver initializes the
tables in that module's imported memory. Both entry points use Node's
built-in modules.

The phase-one build selects the current frontier with WebAssembly SIMD.
During depth nine, a small temporary lookup table in linear-memory page
padding folds each reducing move into the byte code. The padding is
cleared after the build. The search and its tables retain their existing
representations.

The startup code reuses decoded twists across symmetries, expands the ten
phase-two table updates in move order, and reads groups of four distinct
depth-nine destinations before storing them.
