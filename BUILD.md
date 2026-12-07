# WebAssembly solver

Run `node main.ts` with Node 22.23.4. The launcher loads `p`, the golfed
JavaScript source. Run `node solver.ts` to use the readable source directly.

`kernel.js` describes the kernel in integer WebAssembly instructions
and encodes the module in memory at startup. The solver initializes the
tables in that module's imported memory. Both entry points use Node's
built-in modules.
