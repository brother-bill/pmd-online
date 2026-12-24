// The worker thread of `pnpm run test`'s spec compile: @angular/build's own
// `parallel-worker.js`, with the AOT compilation it creates swapped for the
// one in scripts/ng-test-compilation.mjs. scripts/ng-test.mjs has the
// builder's worker pool start this file instead of that one.

import { createRequire } from 'node:module';
import { join } from 'node:path';
import process from 'node:process';
import { createOneShotAotCompilation } from './ng-test-compilation.mjs';
import { angularBuildRoot, AOT_COMPILATION, checkedLine, PARALLEL_WORKER } from './ng-test.mjs';

const require = createRequire(import.meta.url);
const root = angularBuildRoot();

// `parallel-worker.js` reads the class off this module when it builds.
require(join(root, AOT_COMPILATION)).AotCompilation = createOneShotAotCompilation(root, {
    onChecked: checkers => process.stderr.write(`${checkedLine(checkers)}\n`),
});

export const { initialize, diagnose, emit, update } = require(join(root, PARALLEL_WORKER));
