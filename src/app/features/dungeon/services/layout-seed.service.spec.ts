import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ConnectionHealthService } from '@singularity/ngx-ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { offlineSeeds, saltedSeeds } from '../../../shared/lib/run-seeds/run-seeds';
import { GENERATOR_VERSION } from '../lib/dungeon-generator/generator-version';
import { LayoutSeedService } from './layout-seed.service';

/**
 * Salted layout seeds (doc 87 §9.2.3): the table of what a run plays on.
 * A fresh run with no answer plays offline; a salted code with no answer is
 * refused by name (a 410 as an out-of-date build); an offline code asks
 * nothing.
 */

const ROUTE = '/api/pmd/seeds/layout';

function setup(online = true) {
    const record = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: ConnectionHealthService, useValue: { record } },
            { provide: ONLINE_FEATURES, useValue: online },
        ],
    });
    return {
        seeds: TestBed.inject(LayoutSeedService),
        http: TestBed.inject(HttpTestingController),
        record,
    };
}

/** The one layout request in flight, once it has been sent. */
async function nextAsk(http: HttpTestingController): Promise<TestRequest> {
    let found: TestRequest[] = [];
    await vi.waitFor(() => {
        found = http.match(req => req.url.endsWith(ROUTE));
        expect(found).toHaveLength(1);
    });
    return found[0];
}

function answer(request: TestRequest, layoutSeed: number): void {
    const seed = Number(request.request.params.get('seed'));
    request.flush({ generator: GENERATOR_VERSION, seed, layoutSeed });
}

afterEach(() => {
    vi.useRealTimers();
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
});

describe('LayoutSeedService: a fresh run', () => {
    it("asks for its own generator and the public seed unsigned, and plays the server's layout seed", async () => {
        const { seeds, http } = setup();
        const run = seeds.takeFresh();
        const request = await nextAsk(http);
        expect(request.request.method).toBe('GET');
        expect(request.request.params.get('generator')).toBe(String(GENERATOR_VERSION));
        const publicSeed = Number(request.request.params.get('seed'));
        expect(Number.isInteger(publicSeed)).toBe(true);
        // A layout seed past 2^31 arrives unsigned and is held as the int32.
        answer(request, 0xfedcba98);
        expect(await run).toEqual(saltedSeeds(publicSeed, 0xfedcba98 | 0));
        expect((await run).layoutSeed).toBe(0xfedcba98 | 0);
    });

    it('asks as the gate opens, and the start takes that answer without asking again', async () => {
        const { seeds, http } = setup();
        seeds.prepareFresh();
        const request = await nextAsk(http);
        const publicSeed = Number(request.request.params.get('seed'));
        answer(request, 777);
        // A second opening of the gate keeps the answered seed.
        seeds.prepareFresh();
        expect(http.match(req => req.url.endsWith(ROUTE))).toHaveLength(0);
        expect(await seeds.takeFresh()).toEqual(saltedSeeds(publicSeed, 777));
        // Taken: the next run draws and asks for a new one.
        const next = seeds.takeFresh();
        answer(await nextAsk(http), 1);
        expect((await next).publicSeed).not.toBe(publicSeed);
    });

    it('asks again at the next gate when the last answer was none', async () => {
        const { seeds, http } = setup();
        seeds.prepareFresh();
        (await nextAsk(http)).flush(null, { status: 503, statusText: 'Unavailable' });
        await vi.waitFor(async () => {
            seeds.prepareFresh();
            expect(http.match(req => req.url.endsWith(ROUTE))).toHaveLength(1);
        });
    });

    it.each([
        ['a 5xx', { status: 503, statusText: 'Unavailable' }],
        ['a 429', { status: 429, statusText: 'Too Many Requests' }],
        ['a 410: those are this build’s own floors', { status: 410, statusText: 'Gone' }],
        ['a 400', { status: 400, statusText: 'Bad Request' }],
    ])('plays the public seed offline on %s', async (_what, status) => {
        const { seeds, http } = setup();
        const run = seeds.takeFresh();
        const request = await nextAsk(http);
        const publicSeed = Number(request.request.params.get('seed'));
        request.flush({ code: 'x', message: 'x' }, status);
        expect(await run).toEqual(offlineSeeds(publicSeed));
    });

    it('plays offline on an answer for another generator or another seed', async () => {
        const { seeds, http } = setup();
        const run = seeds.takeFresh();
        const request = await nextAsk(http);
        const publicSeed = Number(request.request.params.get('seed'));
        request.flush({ generator: GENERATOR_VERSION - 1, seed: publicSeed, layoutSeed: 5 });
        expect(await run).toEqual(offlineSeeds(publicSeed));
    });

    it('plays offline after the bound, and reports the timeout to the connection banner', async () => {
        vi.useFakeTimers();
        const { seeds, http, record } = setup();
        const run = seeds.takeFresh();
        const request = await nextAsk(http);
        const publicSeed = Number(request.request.params.get('seed'));
        await vi.advanceTimersByTimeAsync(BALANCE.layoutSeedTimeoutMs + 1);
        expect(await run).toEqual(offlineSeeds(publicSeed));
        expect(record).toHaveBeenCalledWith('timeout', expect.any(Number));
        expect(request.cancelled).toBe(true);
    });

    it('asks nothing in a build with no server, and plays offline', async () => {
        const { seeds, http } = setup(false);
        expect(seeds.salts()).toBe(false);
        const run = await seeds.takeFresh();
        expect(run.layoutSource).toBe('offline');
        expect(run.layoutSeed).toBe(run.publicSeed);
        http.expectNone(req => req.url.endsWith(ROUTE));
    });
});

describe('LayoutSeedService: a code', () => {
    it('plays an offline code as its own layout seed, with no request', async () => {
        const { seeds, http } = setup();
        expect(await seeds.resolveCode({ seed: 4294967295, offline: true })).toEqual(offlineSeeds(-1));
        http.expectNone(req => req.url.endsWith(ROUTE));
    });

    it("plays a salted code on the server's layout seed", async () => {
        const { seeds, http } = setup();
        const run = seeds.resolveCode({ seed: 4294967295, offline: false });
        const request = await nextAsk(http);
        expect(request.request.params.get('seed')).toBe('4294967295');
        answer(request, 12);
        expect(await run).toEqual(saltedSeeds(-1, 12));
    });

    it('refuses a salted code with no answer by name, never playing it unsalted', async () => {
        const { seeds, http } = setup();
        const run = seeds.resolveCode({ seed: 9, offline: false });
        (await nextAsk(http)).error(new ProgressEvent('error'));
        expect(await run).toBe('seed-unreachable');
    });

    it('refuses a salted code on a 410 as an out-of-date build', async () => {
        const { seeds, http } = setup();
        const run = seeds.resolveCode({ seed: 9, offline: false });
        (await nextAsk(http)).flush({ code: 'generator_retired', message: 'old', oldestLive: GENERATOR_VERSION + 1 }, { status: 410, statusText: 'Gone' });
        expect(await run).toBe('seed-retired');
    });

    it('refuses every salted code in a build with no server', async () => {
        const { seeds } = setup(false);
        expect(await seeds.resolveCode({ seed: 9, offline: false })).toBe('seed-unreachable');
    });
});
