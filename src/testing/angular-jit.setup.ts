// What `@angular/build:unit-test` generates as its own first setup files
// (`init-testbed.js` and `vitest-mock-patch.js`, in that builder's
// `runners/vitest/build-options.js`), for `pnpm run test:dir`, which runs
// plain vitest and so has to bring its own. `ng test` never loads this file:
// it is listed in `vitest.dir.config.ts`, not in `angular.json`.
//
// The default providers are the builder's too: `angular.json`'s
// `providersFile` names `test-providers.ts`, and the TestModule here gives
// the same array.
//
// The one addition is the compiler. `ng test` compiles every component ahead
// of time; `test:dir` hands the decorators to Angular's JIT compiler at first
// use, which has to be loaded before any of them runs.
import '@angular/compiler';
import { NgModule } from '@angular/core';
import { getTestBed, ɵgetCleanupHook as getCleanupHook } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { afterEach, beforeEach, vi } from 'vitest';
import TEST_PROVIDERS from './test-providers';

beforeEach(getCleanupHook(false));
afterEach(getCleanupHook(true));

// With `isolate: false` a setup file runs once per spec FILE in a worker,
// so the one-time parts are guarded on a global, as the builder's are.
const g = globalThis as Record<symbol, unknown>;
const TESTBED_SETUP = Symbol.for('@angular/cli/testbed-setup');
if (!g[TESTBED_SETUP]) {
    g[TESTBED_SETUP] = true;

    @NgModule({ providers: [...TEST_PROVIDERS] })
    class TestModule {}

    getTestBed().initTestEnvironment([BrowserTestingModule, TestModule], platformBrowserTesting(), {
        errorOnUnknownElements: true,
        errorOnUnknownProperties: true,
    });
}

// `ng test` refuses `vi.mock` of a relative path (its specs are bundled, so
// the path would name nothing). Refuse it here too, or a spec could pass
// under `test:dir` and fail the full suite.
const MOCK_PATCH = Symbol.for('@angular/cli/vitest-mock-patch');
if (!g[MOCK_PATCH]) {
    g[MOCK_PATCH] = true;
    const error = new Error(
        'The "vi.mock" and related methods are not supported for relative imports with the Angular unit-test system. ' +
            'Please use Angular TestBed for mocking dependencies.',
    );
    type MockCall = (path: unknown, ...rest: unknown[]) => unknown;
    const methods = vi as unknown as Record<'mock' | 'doMock' | 'importMock' | 'unmock' | 'doUnmock', MockCall>;
    for (const name of ['mock', 'doMock', 'importMock', 'unmock', 'doUnmock'] as const) {
        const original = methods[name];
        methods[name] = (path, ...rest) => {
            if (typeof path === 'string' && /^[./]/.test(path)) throw error;
            return original(path, ...rest);
        };
    }
}
