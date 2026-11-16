import { afterEach, describe, expect, it, vi, type Mocked } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { InjectionToken, computed, signal } from '@angular/core';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { TestApiHooks } from '../../../core/services/test-api/test-api-hooks.service';
import { spriteLoadMeter } from '../../dungeon/lib/dungeon-player/sprite-load-meter';
import type { TurnEngine } from '../../dungeon/lib/turn-system/turn-engine';
import {
    ADMIN_ACCESS_PERMISSION,
    DEBUG_TOOLS_DEV_BUILD,
    DEV_TOOLS_WITHOUT_FLAG,
    DebugToolsService,
    TEST_API_BUILD,
    TEST_API_LOADER,
    type LoadableTestApi,
} from './debug-tools.service';

/**
 * `__pmdTestApi` is a lazy chunk behind the debug-tools gate (audit PMD-06):
 * `DebugToolsService.installTestApi` fetches it (`TEST_API_LOADER`, the one
 * `import()` of `test-api.service.ts`) only in a dev or e2e build, or for a
 * signed-in admin under `?debug` once `/admin/rbac/me` has said so. A
 * player's boot never fetches it. `test-api-chunk.spec.ts` holds the other
 * half: nothing else imports the file.
 *
 * The loader is a stand-in that counts its calls and hands back a fake API,
 * so what is asserted is the gate's decision and the hand-over to
 * `TestApiHooks`, not the 4,800-line service.
 */

interface Setup {
    url: string;
    /** `TEST_API_BUILD`: a dev or e2e build. */
    testApiBuild: boolean;
    signedIn?: boolean;
    admin?: boolean;
}

function fakeApi(): Mocked<LoadableTestApi> {
    return {
        install: vi.fn<LoadableTestApi['install']>(),
        registerTurnEngine: vi.fn<LoadableTestApi['registerTurnEngine']>(),
        registerBossArenaAmbienceReader: vi.fn<LoadableTestApi['registerBossArenaAmbienceReader']>(),
        noteParticleResolved: vi.fn<LoadableTestApi['noteParticleResolved']>(),
    };
}

function setup({ url, testApiBuild, signedIn = false, admin = false }: Setup) {
    window.history.replaceState(null, '', `/${url}`);
    let answerRbac: () => void = () => undefined;
    const rbacAnswered = new Promise<void>(resolve => (answerRbac = resolve));
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
            if (!String(input).endsWith('/admin/rbac/me')) throw new Error(`unexpected fetch ${String(input)}`);
            await rbacAnswered;
            return new Response(JSON.stringify({ permissions: admin ? [ADMIN_ACCESS_PERMISSION] : [] }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        }),
    );
    const user = signal(signedIn ? { id: 7, email: 'a@example.com' } : null);
    const api = fakeApi();
    // The loader resolves a token; this one stands in for TestApiService.
    const apiToken = new InjectionToken<LoadableTestApi>('fake test API');
    let loads: (token: InjectionToken<LoadableTestApi>) => void = () => undefined;
    let fails: (error: unknown) => void = () => undefined;
    const loader = vi.fn(
        () =>
            new Promise<InjectionToken<LoadableTestApi>>((resolve, reject) => {
                loads = resolve;
                fails = reject;
            }),
    );
    const reported: unknown[] = [];
    const crashReports = {
        reportRejection: (where: string) => (error: unknown) => reported.push({ where, error }),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            // A production build in every case: the ADMIN half of the debug
            // gate is what is being waited on, and TEST_API_BUILD is the
            // dev/e2e waiver under test.
            { provide: DEBUG_TOOLS_DEV_BUILD, useValue: false },
            // …and never the dev server, whose gate needs no flag.
            { provide: DEV_TOOLS_WITHOUT_FLAG, useValue: false },
            { provide: TEST_API_BUILD, useValue: testApiBuild },
            { provide: TEST_API_LOADER, useValue: loader },
            { provide: apiToken, useValue: api },
            { provide: CrashReportService, useValue: crashReports },
            {
                provide: PmdAuthService,
                useValue: {
                    user,
                    isSignedIn: computed(() => user() !== null),
                    sessionReady: Promise.resolve(),
                    renewSession: async () => false,
                },
            },
        ],
    });
    const tools = TestBed.inject(DebugToolsService);
    const hooks = TestBed.inject(TestApiHooks);
    return {
        tools,
        hooks,
        api,
        loader,
        reported,
        user,
        answerRbac,
        load: async () => {
            loads(apiToken);
            await settle();
        },
        fail: async (error: unknown) => {
            fails(error);
            await settle();
        },
    };
}

/** Run pending effects, then let promises (the rbac answer, the load) land. */
async function settle(): Promise<void> {
    TestBed.tick();
    for (let i = 0; i < 4; i++) await new Promise(resolve => setTimeout(resolve, 0));
    TestBed.tick();
}

afterEach(() => {
    window.history.replaceState(null, '', '/');
    vi.unstubAllGlobals();
});

describe('DebugToolsService.installTestApi — a dev or e2e build', () => {
    it('loads the chunk at once, with no ?debug, installs it and attaches it to the hooks', async () => {
        const { tools, hooks, api, loader, load } = setup({ url: '', testApiBuild: true });
        tools.installTestApi();
        expect(loader).toHaveBeenCalledTimes(1);
        expect(hooks.attached).toBe(false);

        await load();
        expect(api.install).toHaveBeenCalledTimes(1);
        expect(hooks.attached).toBe(true);
    });

    it('switches the sprite meter on before the chunk lands, so the first scene entry is measured', () => {
        const { tools } = setup({ url: '', testApiBuild: true });
        expect(spriteLoadMeter.isEnabled()).toBe(false);
        tools.installTestApi();
        expect(spriteLoadMeter.isEnabled()).toBe(true);
    });

    it('replays the floor already playing, then forwards what the scene reports', async () => {
        const { tools, hooks, api, load } = setup({ url: '', testApiBuild: true });
        const engine = {} as TurnEngine;
        hooks.registerTurnEngine(engine);
        hooks.noteParticleResolved('Ember', ['fire'], false);
        tools.installTestApi();
        await load();

        expect(api.registerTurnEngine).toHaveBeenCalledExactlyOnceWith(engine);
        // A particle before the API existed is dropped, never queued.
        expect(api.noteParticleResolved).not.toHaveBeenCalled();
        hooks.noteParticleResolved('Ember', ['fire'], true);
        expect(api.noteParticleResolved).toHaveBeenCalledExactlyOnceWith('Ember', ['fire'], true);
        hooks.registerTurnEngine(undefined);
        expect(api.registerTurnEngine).toHaveBeenLastCalledWith(undefined);
    });

    it('a chunk that lands after the app was torn down installs nothing and reports nothing', async () => {
        const { tools, hooks, api, reported, load } = setup({ url: '', testApiBuild: true });
        tools.installTestApi();
        TestBed.resetTestingModule();
        await load();
        expect(api.install).not.toHaveBeenCalled();
        expect(hooks.attached).toBe(false);
        expect(reported).toEqual([]);
    });

    it('a chunk that fails to load is reported, and a second call may try again', async () => {
        const { tools, hooks, loader, reported, fail } = setup({ url: '', testApiBuild: true });
        tools.installTestApi();
        const error = new Error('Failed to fetch dynamically imported module');
        await fail(error);
        expect(reported).toEqual([{ where: 'debug-tools/test-api', error }]);
        expect(hooks.attached).toBe(false);

        tools.installTestApi();
        expect(loader).toHaveBeenCalledTimes(2);
    });
});

describe('DebugToolsService.installTestApi — a production build', () => {
    it('a player (no ?debug) never fetches the chunk, signed in as an admin or not', async () => {
        const { tools, loader, answerRbac } = setup({ url: '?seed=4', testApiBuild: false, signedIn: true, admin: true });
        tools.installTestApi();
        answerRbac();
        await settle();
        expect(loader).not.toHaveBeenCalled();
        expect(spriteLoadMeter.isEnabled()).toBe(false);
    });

    it('?debug, signed out → never fetched', async () => {
        const { tools, loader } = setup({ url: '?debug', testApiBuild: false });
        tools.installTestApi();
        await settle();
        expect(loader).not.toHaveBeenCalled();
    });

    it('?debug, signed in but not an admin → never fetched', async () => {
        const { tools, loader, answerRbac } = setup({ url: '?debug', testApiBuild: false, signedIn: true });
        tools.installTestApi();
        answerRbac();
        await settle();
        expect(loader).not.toHaveBeenCalled();
    });

    it('?debug, an admin → fetched once the grant lands, and only once', async () => {
        const { tools, hooks, api, loader, answerRbac, load, user } = setup({
            url: '?debug',
            testApiBuild: false,
            signedIn: true,
            admin: true,
        });
        tools.installTestApi();
        await settle();
        // The grant is a round trip after boot: nothing is fetched before it.
        expect(loader).not.toHaveBeenCalled();

        answerRbac();
        await settle();
        expect(loader).toHaveBeenCalledTimes(1);
        await load();
        expect(api.install).toHaveBeenCalledTimes(1);
        expect(hooks.attached).toBe(true);

        // The grant dropping and coming back (a sign-out and back in) does
        // not load or install it again.
        user.set(null);
        await settle();
        user.set({ id: 7, email: 'a@example.com' });
        await settle();
        expect(tools.canUseDevTools()).toBe(true);
        expect(loader).toHaveBeenCalledTimes(1);
        expect(api.install).toHaveBeenCalledTimes(1);
    });
});
