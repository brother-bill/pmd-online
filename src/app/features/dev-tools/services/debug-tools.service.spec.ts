import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { computed, signal } from '@angular/core';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import {
    ADMIN_ACCESS_PERMISSION,
    DEBUG_TOOLS_DEV_BUILD,
    DEV_TOOLS_WITHOUT_FLAG,
    DebugToolsService,
    devToolsAllowed,
} from './debug-tools.service';
import { DEV_TOOL_TOGGLES, DEV_TOOL_TOGGLES_KEY, readDevToolToggles } from '../../../core/services/dev-state/dev-tool-toggles';
import { mplog } from '../../multiplayer/lib/mp-debug';

/**
 * Who gets the developer tools (owner, 2026-10-12; one flag and one gate
 * since 2026-11-14): the Dev tools hub and everything in it. BOTH must hold —
 * the page carries the developer flag (`?dev`, or its alias `?debug`) AND
 * the signed-in account is an admin, as api-time's `GET /admin/rbac/me`
 * answers it (`admin:access`, the permission client-time's `/admin` opens
 * on). A non-production build waives the admin half only, so local work
 * needs no sign-in and still plays like production until the flag.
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
    /** The dev server's build (`ng serve`); every other setup is the e2e build or production. */
    devServer?: boolean;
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

async function setup({ url, devBuild, devServer = false, signedIn, rbac = [] }: Setup) {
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
            { provide: DEV_TOOLS_WITHOUT_FLAG, useValue: devServer },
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

describe('devToolsAllowed — the one rule: the dev server, or flag AND (non-production build OR admin)', () => {
    it.each([
        // devServer, flag, devBuild, admin → allowed
        [false, false, false, false, false],
        [false, false, false, true, false],
        [false, false, true, false, false],
        [false, false, true, true, false],
        [false, true, false, false, false],
        [false, true, false, true, true],
        [false, true, true, false, true],
        [false, true, true, true, true],
        // The dev server (always a non-production build) needs no flag.
        [true, false, true, false, true],
        [true, true, true, false, true],
    ])('devServer=%s flag=%s devBuild=%s admin=%s → %s', (devServer, flag, devBuild, admin, allowed) => {
        expect(devToolsAllowed({ devServer, flag, devBuild, admin })).toBe(allowed);
    });
});

describe('DebugToolsService in a production build', () => {
    it.each(['?dev', '?debug'])('signed out + %s → off, and nothing is asked of /admin/rbac/me', async url => {
        const { tools, rbacCalls } = await setup({ url, devBuild: false, signedIn: false });
        expect(tools.canUseDevTools()).toBe(false);
        expect(rbacCalls()).toHaveLength(0);
    });

    it.each(['?dev', '?debug'])('a player (signed in, not an admin) + %s → refused everything', async url => {
        const { tools, rbacCalls } = await setup({ url, devBuild: false, signedIn: true, rbac: ['wiki:moderate'] });
        expect(rbacCalls()).toHaveLength(1);
        expect(tools.admin()).toBe(false);
        expect(tools.canUseDevTools()).toBe(false);
        // …the hub stays shut, and no switch can be turned on.
        expect(tools.openHub()).toBe(false);
        expect(tools.hubOpen()).toBe(false);
        expect(tools.setToggle('tileGrid', true)).toBe(false);
        expect(tools.isOn('tileGrid')).toBe(false);
        expect(localStorage.getItem(DEV_TOOL_TOGGLES_KEY)).toBeNull();
    });

    it('a player with a switch stored by an earlier session still reads it as off', async () => {
        localStorage.setItem(DEV_TOOL_TOGGLES_KEY, JSON.stringify({ colliderMarkers: true }));
        const { tools } = await setup({ url: '?dev', devBuild: false, signedIn: true, rbac: [] });
        expect(tools.stored('colliderMarkers')).toBe(true);
        expect(tools.isOn('colliderMarkers')).toBe(false);
    });

    it('admin without the flag → off, and a player boot never makes the request', async () => {
        const { tools, rbacCalls } = await setup({
            url: '?seed=4',
            devBuild: false,
            signedIn: true,
            rbac: [ADMIN_ACCESS_PERMISSION],
        });
        expect(rbacCalls()).toHaveLength(0);
        expect(tools.canUseDevTools()).toBe(false);
    });

    it('admin + ?dev → on, asked with the cookie session', async () => {
        const { tools, rbacCalls } = await setup({
            url: '?dev',
            devBuild: false,
            signedIn: true,
            rbac: [ADMIN_ACCESS_PERMISSION],
        });
        expect(tools.admin()).toBe(true);
        expect(tools.canUseDevTools()).toBe(true);
        const [, init] = rbacCalls()[0];
        expect(init?.credentials).toBe('include');
        expect(new Headers(init?.headers).has('Authorization')).toBe(false);
    });

    it('?debug is the same flag: an admin under either gets the same answer, by the same one request', async () => {
        for (const url of ['?dev', '?debug', '?debug&dev']) {
            const { tools, rbacCalls } = await setup({ url, devBuild: false, signedIn: true, rbac: [ADMIN_ACCESS_PERMISSION] });
            expect(tools.canUseDevTools(), url).toBe(true);
            expect(rbacCalls(), url).toHaveLength(1);
        }
    });

    it('…and closes the moment the admin signs out, hub included', async () => {
        const { auth, tools } = await setup({
            url: '?dev',
            devBuild: false,
            signedIn: true,
            rbac: [ADMIN_ACCESS_PERMISSION],
        });
        expect(tools.openHub()).toBe(true);
        expect(tools.hubOpen()).toBe(true);
        auth.signOut();
        TestBed.tick();
        expect(tools.canUseDevTools()).toBe(false);
        expect(tools.hubOpen()).toBe(false);
    });

    it('a failed /admin/rbac/me grants nothing', async () => {
        const { tools, rbacCalls } = await setup({
            url: '?dev',
            devBuild: false,
            signedIn: true,
            rbac: 500,
        });
        expect(rbacCalls()).toHaveLength(1);
        expect(tools.canUseDevTools()).toBe(false);
    });
});

describe('DebugToolsService in the dev server\'s build (ng serve)', () => {
    it('opens with no flag and nobody signed in, every switch still off, and no request is made', async () => {
        const { tools, rbacCalls } = await setup({ url: '', devBuild: true, devServer: true, signedIn: false });
        expect(tools.canUseDevTools()).toBe(true);
        expect(tools.openHub()).toBe(true);
        for (const id of DEV_TOOL_TOGGLES) expect(tools.isOn(id), id).toBe(false);
        expect(rbacCalls()).toHaveLength(0);
    });
});

describe('DebugToolsService in the e2e build (non-production, optimised)', () => {
    it.each(['?dev', '?debug'])('%s → on with nobody signed in, and no request is made', async url => {
        const { tools, rbacCalls } = await setup({ url, devBuild: true, signedIn: false });
        expect(tools.canUseDevTools()).toBe(true);
        expect(rbacCalls()).toHaveLength(0);
    });

    it('without the flag it still plays like production → off, hub shut', async () => {
        const { tools } = await setup({ url: '', devBuild: true, signedIn: false });
        expect(tools.canUseDevTools()).toBe(false);
        expect(tools.toggleHub()).toBe(false);
        expect(tools.hubOpen()).toBe(false);
    });

    it('the real build flags: the spec build is not production, and is a dev-mode build', () => {
        TestBed.resetTestingModule();
        expect(TestBed.inject(DEBUG_TOOLS_DEV_BUILD)).toBe(true);
        expect(TestBed.inject(DEV_TOOLS_WITHOUT_FLAG)).toBe(true);
    });
});

/**
 * The hub's switches (owner 2026-11-14): opening the flag turns none of the
 * noisy tools on. Each is off until switched on, and is remembered per
 * browser, fail-soft.
 */
describe('the Dev tools switches', () => {
    it('every switch is off by default, with the gate open', async () => {
        const { tools } = await setup({ url: '?dev', devBuild: true, signedIn: false });
        for (const id of DEV_TOOL_TOGGLES) {
            expect(tools.stored(id), id).toBe(false);
            expect(tools.isOn(id), id).toBe(false);
        }
    });

    it('a switch turned on persists into the next session in this browser', async () => {
        const first = await setup({ url: '?dev', devBuild: true, signedIn: false });
        expect(first.tools.setToggle('floorSkipKeys', true)).toBe(true);
        expect(first.tools.flipToggle('tileGrid')).toBe(true);
        expect(first.tools.isOn('floorSkipKeys')).toBe(true);

        const next = await setup({ url: '?debug', devBuild: true, signedIn: false });
        expect(next.tools.isOn('floorSkipKeys')).toBe(true);
        expect(next.tools.isOn('tileGrid')).toBe(true);
        expect(next.tools.isOn('colliderMarkers')).toBe(false);

        expect(next.tools.flipToggle('tileGrid')).toBe(false);
        const third = await setup({ url: '?dev', devBuild: true, signedIn: false });
        expect(third.tools.isOn('tileGrid')).toBe(false);
        expect(third.tools.isOn('floorSkipKeys')).toBe(true);
    });

    it('a switch is off again the moment the flag leaves the URL', async () => {
        const { tools } = await setup({ url: '?dev', devBuild: true, signedIn: false });
        tools.setToggle('damageTrace', true);
        withUrl('');
        expect(tools.isOn('damageTrace')).toBe(false);
        expect(tools.stored('damageTrace')).toBe(true);
    });

    it('a browser that refuses storage keeps the switch for the session, and never throws', async () => {
        const { tools } = await setup({ url: '?dev', devBuild: true, signedIn: false });
        const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('QuotaExceededError');
        });
        try {
            expect(tools.setToggle('netcodeLog', true)).toBe(true);
            expect(tools.isOn('netcodeLog')).toBe(true);
        } finally {
            setItem.mockRestore();
        }
    });

    it('a broken or foreign stored record reads as every switch off', () => {
        const store = (raw: string | null) => ({ getItem: () => raw });
        for (const raw of [null, '', 'not json', '[true]', '"x"', JSON.stringify({ tileGrid: 'yes', other: true })]) {
            expect(Object.values(readDevToolToggles(store(raw))).every(v => v === false), String(raw)).toBe(true);
        }
        const throwing = { getItem: () => { throw new Error('denied'); } };
        expect(readDevToolToggles(throwing).tileGrid).toBe(false);
    });

    it('the netcode log follows its switch', async () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
        try {
            const { tools } = await setup({ url: '?dev', devBuild: true, signedIn: false });
            mplog('probe', 1);
            expect(log).not.toHaveBeenCalled();
            tools.setToggle('netcodeLog', true);
            TestBed.tick();
            mplog('probe', 2);
            expect(log).toHaveBeenCalledOnce();
            tools.setToggle('netcodeLog', false);
            TestBed.tick();
            mplog('probe', 3);
            expect(log).toHaveBeenCalledOnce();
        } finally {
            log.mockRestore();
        }
    });
});
