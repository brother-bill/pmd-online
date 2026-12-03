import { isDevMode } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import {
    backgroundChunkLoadsInFlight,
    settleBackgroundChunkLoads,
} from '../../../shared/lib/util/background-chunk-loads';
import { DatabaseService } from './database.service';

/**
 * A real DatabaseService, in a dev build (every spec is one), starts loading
 * RxDB's dev-mode plugin from its constructor and never awaits it. That load
 * must be registered with `background-chunk-loads.ts`, so the unit suite's
 * per-test settle waits for it: 22 spec files build a real DatabaseService,
 * and an unregistered load that outlived its file was reported as an
 * `EnvironmentTeardownError` in the NEXT file (2026-12-03).
 */
describe('DatabaseService — the dev-mode plugin load is tracked', () => {
    it('registers the load it starts, and it settles', async () => {
        expect(isDevMode()).toBe(true);
        await settleBackgroundChunkLoads();
        expect(backgroundChunkLoadsInFlight()).toBe(0);

        TestBed.inject(DatabaseService);

        // Synchronously after construction: even a cached module's import()
        // is a promise that has not settled yet.
        expect(backgroundChunkLoadsInFlight()).toBeGreaterThan(0);
        expect(await settleBackgroundChunkLoads()).toBeGreaterThan(0);
        expect(backgroundChunkLoadsInFlight()).toBe(0);
    });
});
