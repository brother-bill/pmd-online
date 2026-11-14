import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { computed, signal } from '@angular/core';
import { PmdAuthService } from '../auth/pmd-auth.service';
import {
    ADMIN_ACCESS_PERMISSION,
    DEBUG_TOOLS_DEV_BUILD,
    DebugToolsService,
    debugToolsAllowed,
    devSettingsAllowed,
    spriteViewerAllowed,
} from './debug-tools.service';

/**
 * Who gets the developer tools (owner, 2026-10-12): the dungeon's P species
 * swap and the rest of the debug hotkeys, the F3 menu, placeholder markers,
 * the tile grid. BOTH must hold — the page is in debug mode (`?debug`) AND
 * the signed-in account is an admin, as api-time's `GET /admin/rbac/me`
 * answers it (`admin:access`, the permission client-time's `/admin` opens
 * on). A non-production build waives the admin half only, so local work
 * needs no sign-in and still plays like production until `?debug`.
 *
 * The service is driven over a stubbed `fetch` for `/admin/rbac/me`, and a
 * session that is `PmdAuthService` as the game reads it: a user once the
 * server has named one, gone on sign-out.
 */

/** `PmdAuthService`'s face: `user`, `isSignedIn`, `signOut`, the API session. */
function fakeSession(signedIn: boolean) {
    const user = signal<{ id: number; email: string } | null>(signedIn ? { id: 7, email: 'a@example.com' } : null);
    return {
        user,
        isSignedIn: computed(() => user() !== null),
        sessionReady: Promise.resolve(),
        signOut: () => user.set(null),
        renewSession: async () => false,
    };
}

function withUrl(search: string): void {
    window.history.replaceState(null, '', `/${search}`);
}

interface Setup {
    url: string;
    devBuild: boolean;
    signedIn: boolean;
    /** What `/admin/rbac/me` answers: its permission list, or a status. */
    rbac?: string[] | number;
}

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

async function setup({ url, devBuild, signedIn, rbac = [] }: Setup) {
    withUrl(url);
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
        const path = String(input);
        if (path.endsWith('/admin/rbac/me')) {
            return typeof rbac === 'number'
                ? json({ message: 'nope' }, rbac)
                : json({ user_id: 7, mode: 'roles', permissions: rbac, roles: [] });
        }
        throw new Error(`unexpected fetch ${path}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DEBUG_TOOLS_DEV_BUILD, useValue: devBuild },
            { provide: PmdAuthService, useValue: fakeSession(signedIn) },
        ],
    });
    const auth = TestBed.inject(PmdAuthService);
    const tools = TestBed.inject(DebugToolsService);
    await auth.sessionReady;
    await settle();
    const rbacCalls = () =>
        fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/admin/rbac/me'));
    return { auth, tools, rbacCalls };
}

/** Run pending effects, then let the `/admin/rbac/me` load land. */
async function settle(): Promise<void> {
    TestBed.tick();
    for (let i = 0; i < 3; i++) await new Promise(resolve => setTimeout(resolve, 0));
}

afterEach(() => {
    withUrl('');
    vi.unstubAllGlobals();
});

describe('debugToolsAllowed — the rule', () => {
    it.each([
        // debugMode, devBuild, admin → allowed
        [true, false, false, false],
        [false, false, true, false],
        [true, false, true, true],
        [true, true, false, true],
        [false, true, false, false],
        [false, true, true, false],
    ])('debugMode=%s devBuild=%s admin=%s → %s', (debugMode, devBuild, admin, allowed) => {
        expect(debugToolsAllowed({ debugMode, devBuild, admin })).toBe(allowed);
    });
});

describe('DebugToolsService in a production build', () => {
    it('signed out + ?debug → off, and nothing is asked of /admin/rbac/me', async () => {
        const { tools, rbacCalls } = await setup({ url: '?debug', devBuild: false, signedIn: false });
        expect(tools.canUseDebugTools()).toBe(false);
        expect(rbacCalls()).toHaveLength(0);
    });

    it('signed in, not an admin + ?debug → off', async () => {
        const { tools, rbacCalls } = await setup({
            url: '?debug',
            devBuild: false,
            signedIn: true,
            rbac: ['wiki:moderate'],
        });
        expect(rbacCalls()).toHaveLength(1);
        expect(tools.admin()).toBe(false);
        expect(tools.canUseDebugTools()).toBe(false);
    });

    it('admin without ?debug → off, and a player boot never makes the request', async () => {
        const { tools, rbacCalls } = await setup({
            url: '?seed=4',
            devBuild: false,
            signedIn: true,
            rbac: [ADMIN_ACCESS_PERMISSION],
        });
        expect(rbacCalls()).toHaveLength(0);
        expect(tools.canUseDebugTools()).toBe(false);
    });

    it('admin + ?debug → on, asked with the cookie session', async () => {
        const { tools, rbacCalls } = await setup({
            url: '?debug',
            devBuild: false,
            signedIn: true,
            rbac: [ADMIN_ACCESS_PERMISSION],
        });
        expect(tools.admin()).toBe(true);
        expect(tools.canUseDebugTools()).toBe(true);
        const [, init] = rbacCalls()[0];
        expect(init?.credentials).toBe('include');
        expect(new Headers(init?.headers).has('Authorization')).toBe(false);
    });

    it('…and closes the moment the admin signs out', async () => {
        const { auth, tools } = await setup({
            url: '?debug',
            devBuild: false,
            signedIn: true,
            rbac: [ADMIN_ACCESS_PERMISSION],
        });
        expect(tools.canUseDebugTools()).toBe(true);
        auth.signOut();
        TestBed.tick();
        expect(tools.canUseDebugTools()).toBe(false);
    });

    it('a failed /admin/rbac/me grants nothing', async () => {
        const { tools, rbacCalls } = await setup({
            url: '?debug',
            devBuild: false,
            signedIn: true,
            rbac: 500,
        });
        expect(rbacCalls()).toHaveLength(1);
        expect(tools.canUseDebugTools()).toBe(false);
    });
});

describe('DebugToolsService in a dev build', () => {
    it('?debug → on with nobody signed in, and no request is made', async () => {
        const { tools, rbacCalls } = await setup({ url: '?debug', devBuild: true, signedIn: false });
        expect(tools.canUseDebugTools()).toBe(true);
        expect(rbacCalls()).toHaveLength(0);
    });

    it('without ?debug it still plays like production → off', async () => {
        const { tools } = await setup({ url: '', devBuild: true, signedIn: false });
        expect(tools.canUseDebugTools()).toBe(false);
    });

    it('the real build flag: the spec build is not production', () => {
        TestBed.resetTestingModule();
        expect(TestBed.inject(DEBUG_TOOLS_DEV_BUILD)).toBe(true);
    });
});

/**
 * The developer SETTINGS (owner, 2026-10-20): Settings rows that preview work
 * not yet the default — the native-density square first. `?dev` AND a
 * signed-in admin; `?debug` does not open them and they do not open the
 * debug tools.
 */
describe('devSettingsAllowed — the rule', () => {
    it.each([
        // devMode, devBuild, admin → allowed
        [true, false, false, false],
        [false, false, true, false],
        [true, false, true, true],
        [true, true, false, true],
        [false, true, true, false],
    ])('devMode=%s devBuild=%s admin=%s → %s', (devMode, devBuild, admin, allowed) => {
        expect(devSettingsAllowed({ devMode, devBuild, admin })).toBe(allowed);
    });
});

describe('DebugToolsService.canUseDevSettings in a production build', () => {
    it('admin + ?dev → on, and the debug tools stay shut', async () => {
        const { tools, rbacCalls } = await setup({
            url: '?dev',
            devBuild: false,
            signedIn: true,
            rbac: [ADMIN_ACCESS_PERMISSION],
        });
        expect(rbacCalls()).toHaveLength(1);
        expect(tools.canUseDevSettings()).toBe(true);
        expect(tools.canUseDebugTools()).toBe(false);
    });

    it('signed in, not an admin + ?dev → off', async () => {
        const { tools } = await setup({ url: '?dev', devBuild: false, signedIn: true, rbac: ['wiki:moderate'] });
        expect(tools.canUseDevSettings()).toBe(false);
    });

    it('signed out + ?dev → off, with no request', async () => {
        const { tools, rbacCalls } = await setup({ url: '?dev', devBuild: false, signedIn: false });
        expect(tools.canUseDevSettings()).toBe(false);
        expect(rbacCalls()).toHaveLength(0);
    });

    it('admin + ?debug alone → off: ?debug is not ?dev', async () => {
        const { tools } = await setup({
            url: '?debug',
            devBuild: false,
            signedIn: true,
            rbac: [ADMIN_ACCESS_PERMISSION],
        });
        expect(tools.canUseDebugTools()).toBe(true);
        expect(tools.canUseDevSettings()).toBe(false);
    });
});

/**
 * The sprite viewer (owner request 2026-11-14), reached from the F3 menu and
 * from Settings under `?dev`: a dev or e2e build opens it with no flag, as it
 * opens the F3 menu; production wants a signed-in admin under either flag.
 * A player, with or without a flag, never gets it.
 */
describe('spriteViewerAllowed — the rule', () => {
    it.each([
        // debugMode, devMode, devBuild, admin → allowed
        [false, false, true, false, true],
        [false, false, false, false, false],
        [true, false, false, false, false],
        [false, true, false, false, false],
        [false, false, false, true, false],
        [true, false, false, true, true],
        [false, true, false, true, true],
    ])('debug=%s dev=%s devBuild=%s admin=%s → %s', (debugMode, devMode, devBuild, admin, allowed) => {
        expect(spriteViewerAllowed({ debugMode, devMode, devBuild, admin })).toBe(allowed);
    });
});

describe('DebugToolsService.canUseSpriteViewer', () => {
    it('a player in production, even with both flags → off', async () => {
        const { tools } = await setup({ url: '?debug&dev', devBuild: false, signedIn: true, rbac: [] });
        expect(tools.canUseSpriteViewer()).toBe(false);
    });

    it('signed out in production + ?dev → off, with no request', async () => {
        const { tools, rbacCalls } = await setup({ url: '?dev', devBuild: false, signedIn: false });
        expect(tools.canUseSpriteViewer()).toBe(false);
        expect(rbacCalls()).toHaveLength(0);
    });

    it('an admin in production under ?dev → on', async () => {
        const { tools } = await setup({ url: '?dev', devBuild: false, signedIn: true, rbac: [ADMIN_ACCESS_PERMISSION] });
        expect(tools.canUseSpriteViewer()).toBe(true);
    });

    it('a dev build, no flag, signed out → on', async () => {
        const { tools } = await setup({ url: '', devBuild: true, signedIn: false });
        expect(tools.canUseSpriteViewer()).toBe(true);
    });
});
