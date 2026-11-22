import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Component, computed, signal } from '@angular/core';
import { BrowserPlatformLocation, PlatformLocation } from '@angular/common';
import { Router, provideRouter } from '@angular/router';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import {
    DEBUG_TOOLS_DEV_BUILD,
    DEV_TOOLS_ACCESS_PATH,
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
 * the signed-in account is an admin, as api-time's `GET /pmd/dev-tools`
 * answers it (`devTools: true` for an account holding `admin:access`, the
 * permission client-time's `/admin` opens on). A non-production build waives
 * the admin half only, so local work needs no sign-in and still plays like
 * production until the flag.
 *
 * The service is driven over a stubbed `fetch` for `/pmd/dev-tools`, which
 * refuses any `/admin` route the way api-time's admin origin check refuses
 * pmd-online.com, and a session that is `PmdAuthService` as the game reads
 * it: a user once the server has named one, gone on sign-out.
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
    /** What `/pmd/dev-tools` answers: its `devTools`, a status, a status and body, or no answer at all. */
    access?: boolean | number | { status: number; body: unknown } | 'unreachable';
}

/** The game's one route, plus a second for a navigation to land on. */
@Component({ template: '' })
class BlankRoute {}

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

async function setup({ url, devBuild, devServer = false, signedIn, access = false }: Setup) {
    withUrl(url);
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
        const path = new URL(String(input), window.location.origin).pathname;
        // api-time's admin origin check: no cookie /admin request from this site.
        if (path.includes('/admin/')) {
            return json({ code: 'admin_origin_not_allowed', message: 'A signed-in admin request must come from the admin origin' }, 403);
        }
        if (path.endsWith(DEV_TOOLS_ACCESS_PATH)) {
            if (access === 'unreachable') throw new TypeError('Failed to fetch');
            if (typeof access === 'number') return json({ message: 'nope' }, access);
            if (typeof access !== 'boolean') return json(access.body, access.status);
            return json({ devTools: access });
        }
        throw new Error(`unexpected fetch ${path}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const session = fakeSession(signedIn);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DEBUG_TOOLS_DEV_BUILD, useValue: devBuild },
            { provide: DEV_TOOLS_WITHOUT_FLAG, useValue: devServer },
            { provide: PmdAuthService, useValue: session },
            provideRouter([
                { path: 'wiki', component: BlankRoute },
                { path: '', component: BlankRoute },
            ]),
            // The browser's own address bar, not TestBed's mock: a navigation
            // here rewrites window.location as it does in the game.
            { provide: PlatformLocation, useClass: BrowserPlatformLocation },
        ],
    });
    const auth = TestBed.inject(PmdAuthService);
    const tools = TestBed.inject(DebugToolsService);
    await auth.sessionReady;
    await settle();
    const accessCalls = () =>
        fetchMock.mock.calls.filter(([input]) => String(input).endsWith(DEV_TOOLS_ACCESS_PATH));
    const adminCalls = () => fetchMock.mock.calls.filter(([input]) => String(input).includes('/admin/'));
    return { auth, session, tools, accessCalls, adminCalls, router: TestBed.inject(Router) };
}

/** Run pending effects, then let the `/pmd/dev-tools` load land. */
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
    it.each(['?dev', '?debug'])('signed out + %s → off, and nothing is asked of /pmd/dev-tools', async url => {
        const { tools, accessCalls } = await setup({ url, devBuild: false, signedIn: false });
        expect(tools.canUseDevTools()).toBe(false);
        expect(accessCalls()).toHaveLength(0);
    });

    it.each(['?dev', '?debug'])('a player (signed in, not an admin) + %s → refused everything', async url => {
        const { tools, accessCalls } = await setup({ url, devBuild: false, signedIn: true, access: false });
        expect(accessCalls()).toHaveLength(1);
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
        const { tools } = await setup({ url: '?dev', devBuild: false, signedIn: true, access: false });
        expect(tools.stored('colliderMarkers')).toBe(true);
        expect(tools.isOn('colliderMarkers')).toBe(false);
    });

    it('admin without the flag → off, and a player boot never makes the request', async () => {
        const { tools, accessCalls } = await setup({
            url: '?seed=4',
            devBuild: false,
            signedIn: true,
            access: true,
        });
        expect(accessCalls()).toHaveLength(0);
        expect(tools.canUseDevTools()).toBe(false);
    });

    it('admin + ?dev → on, asked of /pmd/dev-tools with the cookie session, never of /admin', async () => {
        const { tools, accessCalls, adminCalls } = await setup({
            url: '?dev',
            devBuild: false,
            signedIn: true,
            access: true,
        });
        expect(tools.admin()).toBe(true);
        expect(tools.canUseDevTools()).toBe(true);
        expect(accessCalls()).toHaveLength(1);
        expect(adminCalls()).toHaveLength(0);
        const [, init] = accessCalls()[0];
        expect(init?.credentials).toBe('include');
        expect(new Headers(init?.headers).has('Authorization')).toBe(false);
    });

    it('?debug is the same flag: an admin under either gets the same answer, by the same one request', async () => {
        for (const url of ['?dev', '?debug', '?debug&dev']) {
            const { tools, accessCalls } = await setup({ url, devBuild: false, signedIn: true, access: true });
            expect(tools.canUseDevTools(), url).toBe(true);
            expect(accessCalls(), url).toHaveLength(1);
        }
    });

    it('…and closes the moment the admin signs out, hub included', async () => {
        const { auth, tools } = await setup({
            url: '?dev',
            devBuild: false,
            signedIn: true,
            access: true,
        });
        expect(tools.openHub()).toBe(true);
        expect(tools.hubOpen()).toBe(true);
        auth.signOut();
        TestBed.tick();
        expect(tools.canUseDevTools()).toBe(false);
        expect(tools.hubOpen()).toBe(false);
    });

    it('folds the hub to its tab and opens it again; close and a shut gate take the tab too', async () => {
        const { auth, tools } = await setup({ url: '?dev', devBuild: false, signedIn: true, access: true });
        tools.minimizeHub();
        expect(tools.hubMinimized()).toBe(false);
        tools.openHub();
        tools.minimizeHub();
        expect(tools.hubOpen()).toBe(false);
        expect(tools.hubMinimized()).toBe(true);
        // F3 from the tab opens the hub, not shuts it.
        expect(tools.toggleHub()).toBe(true);
        expect(tools.hubOpen()).toBe(true);
        expect(tools.hubMinimized()).toBe(false);
        tools.minimizeHub();
        tools.closeHub();
        expect(tools.hubMinimized()).toBe(false);
        tools.openHub();
        tools.minimizeHub();
        auth.signOut();
        TestBed.tick();
        expect(tools.hubMinimized()).toBe(false);
    });

    /**
     * Owner report 2026-11-20 (production 2026.11.20+4c329df): signed in as
     * an admin, in the hub world, `?dev` opened nothing. The flag the page
     * was loaded with lasts the page: a router navigation that drops the
     * query, or anything else that rewrites the address bar, keeps the gate.
     */
    it.each(['?dev', '?debug'])('admin + %s at load → still on after a navigation drops the query', async url => {
        const { tools, router, accessCalls } = await setup({
            url,
            devBuild: false,
            signedIn: true,
            access: true,
        });
        expect(tools.canUseDevTools()).toBe(true);
        expect(await router.navigateByUrl('/wiki')).toBe(true);
        expect(window.location.search).toBe('');
        await settle();
        expect(tools.canUseDevTools()).toBe(true);
        expect(tools.openHub()).toBe(true);
        expect(tools.hubOpen()).toBe(true);
        // …and back again, still one grant asked for.
        await router.navigateByUrl('/');
        await settle();
        expect(tools.hubOpen()).toBe(true);
        expect(accessCalls()).toHaveLength(1);
    });

    it('admin + ?dev at load, then a URL rewritten without it → still on', async () => {
        const { tools } = await setup({ url: '?dev', devBuild: false, signedIn: true, access: true });
        withUrl('?seed=4');
        expect(tools.canUseDevTools()).toBe(true);
    });

    it('admin who signs in after a ?dev load → the grant is asked then, and the gate opens', async () => {
        const { session, tools, router, accessCalls } = await setup({
            url: '?dev',
            devBuild: false,
            signedIn: false,
            access: true,
        });
        await router.navigateByUrl('/');
        expect(accessCalls()).toHaveLength(0);
        session.user.set({ id: 7, email: 'a@example.com' });
        await settle();
        expect(accessCalls()).toHaveLength(1);
        expect(tools.canUseDevTools()).toBe(true);
    });

    it('a flag that arrives on a router navigation after boot → the grant is asked then', async () => {
        const { tools, router, accessCalls } = await setup({
            url: '',
            devBuild: false,
            signedIn: true,
            access: true,
        });
        expect(accessCalls()).toHaveLength(0);
        await router.navigateByUrl('/?dev');
        await settle();
        expect(accessCalls()).toHaveLength(1);
        expect(tools.canUseDevTools()).toBe(true);
        // …and it lasts the page from then on, as a boot flag does.
        await router.navigateByUrl('/wiki');
        expect(tools.canUseDevTools()).toBe(true);
    });

    it('a player whose ?dev load survives a navigation still gets nothing', async () => {
        const { tools, router } = await setup({ url: '?dev', devBuild: false, signedIn: true, access: false });
        await router.navigateByUrl('/wiki');
        await settle();
        expect(tools.canUseDevTools()).toBe(false);
        expect(tools.openHub()).toBe(false);
    });

    it('a refused /pmd/dev-tools grants nothing, and says why (status and code) on the console only', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const { tools } = await setup({
                url: '?dev',
                devBuild: false,
                signedIn: true,
                access: { status: 429, body: { code: 'throttled', message: 'Too many requests' } },
            });
            expect(tools.canUseDevTools()).toBe(false);
            expect(tools.adminFailure()).toEqual({ kind: 'status', status: 429, code: 'throttled' });
            expect(warn).toHaveBeenCalledOnce();
            const line = String(warn.mock.calls[0][0]);
            expect(line).toContain('[dev-tools]');
            expect(line).toContain(DEV_TOOLS_ACCESS_PATH);
            expect(line).toContain('429 throttled');
        } finally {
            warn.mockRestore();
        }
    });

    it('a 2xx that is not { devTools: boolean } grants nothing and warns', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const { tools } = await setup({
                url: '?dev',
                devBuild: false,
                signedIn: true,
                // A permission list is the retired route's shape, not this one's.
                access: { status: 200, body: { permissions: ['admin:access'] } },
            });
            expect(tools.canUseDevTools()).toBe(false);
            expect(tools.adminFailure()).toEqual({ kind: 'malformed', status: 200 });
            expect(warn).toHaveBeenCalledOnce();
        } finally {
            warn.mockRestore();
        }
    });

    it('an unreachable api-time grants nothing and warns', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const { tools, accessCalls } = await setup({ url: '?dev', devBuild: false, signedIn: true, access: 'unreachable' });
            expect(accessCalls()).toHaveLength(1);
            expect(tools.canUseDevTools()).toBe(false);
            expect(tools.adminFailure()).toEqual({ kind: 'network' });
            expect(warn).toHaveBeenCalledOnce();
            expect(String(warn.mock.calls[0][0])).toContain('got no answer');
        } finally {
            warn.mockRestore();
        }
    });

    it('a player answered devTools: false records no failure and warns nothing', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const { tools } = await setup({ url: '?dev', devBuild: false, signedIn: true, access: false });
            expect(tools.canUseDevTools()).toBe(false);
            expect(tools.adminFailure()).toBeNull();
            expect(warn).not.toHaveBeenCalled();
        } finally {
            warn.mockRestore();
        }
    });

    it('an admin with the grant records no failure and warns nothing', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const { tools } = await setup({ url: '?dev', devBuild: false, signedIn: true, access: true });
            expect(tools.adminFailure()).toBeNull();
            expect(warn).not.toHaveBeenCalled();
        } finally {
            warn.mockRestore();
        }
    });

    it('a failed /pmd/dev-tools grants nothing', async () => {
        const { tools, accessCalls } = await setup({
            url: '?dev',
            devBuild: false,
            signedIn: true,
            access: 500,
        });
        expect(accessCalls()).toHaveLength(1);
        expect(tools.canUseDevTools()).toBe(false);
    });
});

describe('DebugToolsService in the dev server\'s build (ng serve)', () => {
    it('opens with no flag and nobody signed in, every switch still off, and no request is made', async () => {
        const { tools, accessCalls } = await setup({ url: '', devBuild: true, devServer: true, signedIn: false });
        expect(tools.canUseDevTools()).toBe(true);
        expect(tools.openHub()).toBe(true);
        for (const id of DEV_TOOL_TOGGLES) expect(tools.isOn(id), id).toBe(false);
        expect(accessCalls()).toHaveLength(0);
    });
});

describe('DebugToolsService in the e2e build (non-production, optimised)', () => {
    it.each(['?dev', '?debug'])('%s → on with nobody signed in, and no request is made', async url => {
        const { tools, accessCalls } = await setup({ url, devBuild: true, signedIn: false });
        expect(tools.canUseDevTools()).toBe(true);
        expect(accessCalls()).toHaveLength(0);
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

    it('a flag put on the address bar after boot (the e2e specs\' replaceState) shuts again when taken off', async () => {
        const { tools } = await setup({ url: '', devBuild: true, signedIn: false });
        withUrl('?dev');
        expect(tools.setToggle('damageTrace', true)).toBe(true);
        expect(tools.isOn('damageTrace')).toBe(true);
        withUrl('');
        expect(tools.isOn('damageTrace')).toBe(false);
        expect(tools.stored('damageTrace')).toBe(true);
    });

    it('a flag the page loaded with lasts the page: a switch stays on when the URL loses it', async () => {
        const { tools } = await setup({ url: '?dev', devBuild: true, signedIn: false });
        tools.setToggle('damageTrace', true);
        withUrl('');
        expect(tools.isOn('damageTrace')).toBe(true);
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
