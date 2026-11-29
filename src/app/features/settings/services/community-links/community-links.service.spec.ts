import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { COMMUNITY_LINKS, COMMUNITY_LINKS_CONFIG } from '../../../../shared/config/community-links.config';
import {
    COMMUNITY_LINKS_PATH,
    CommunityLinksService,
    parseCommunityLinksAnswer,
} from './community-links.service';

/**
 * Settings' community links: the build's values until api-time answers and
 * whenever it cannot, api-time's once it does (a null one hidden), one
 * request a session, and none at boot.
 */

const API = { minecraftHost: 'play.example.net:25565', discordInvite: 'https://discord.gg/abcDEF12' };

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function stubFetch(answer: () => Promise<Response>): ReturnType<typeof vi.fn> {
    const fetchSpy = vi.fn(answer);
    vi.stubGlobal('fetch', fetchSpy);
    return fetchSpy;
}

function service(): CommunityLinksService {
    TestBed.configureTestingModule({ providers: [{ provide: COMMUNITY_LINKS, useValue: COMMUNITY_LINKS_CONFIG }] });
    return TestBed.inject(CommunityLinksService);
}

describe('parseCommunityLinksAnswer', () => {
    it('reads the two links, strings or null', () => {
        expect(parseCommunityLinksAnswer(API)).toEqual(API);
        expect(parseCommunityLinksAnswer({ minecraftHost: null, discordInvite: null })).toEqual({
            minecraftHost: null,
            discordInvite: null,
        });
    });

    it.each([
        ['null', null],
        ['an array', [API.minecraftHost, API.discordInvite]],
        ['a string', 'play.example.net'],
        ['a missing key', { minecraftHost: API.minecraftHost }],
        ['an extra key', { ...API, updatedAt: null }],
        ['a number', { ...API, minecraftHost: 25565 }],
        ['an undefined value', { minecraftHost: undefined, discordInvite: API.discordInvite }],
        ['a nested object', { ...API, discordInvite: { url: API.discordInvite } }],
    ])('rejects %s', (_what, body) => {
        expect(parseCommunityLinksAnswer(body)).toBeNull();
    });
});

describe('CommunityLinksService', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("shows the build's links before api-time answers", async () => {
        let answer!: (res: Response) => void;
        stubFetch(() => new Promise<Response>((resolve) => (answer = resolve)));
        const links = service();
        const loading = links.load();

        expect(links.links()).toEqual(COMMUNITY_LINKS_CONFIG);

        answer(jsonResponse(API));
        await loading;
        expect(links.links().minecraftHost).toBe(API.minecraftHost);
    });

    it("adopts api-time's links once it answers, keeping the build's edition and server name", async () => {
        const fetchSpy = stubFetch(async () => jsonResponse(API));
        const links = service();
        await links.load();

        expect(links.links()).toEqual({ ...COMMUNITY_LINKS_CONFIG, ...API });
        const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
        expect(url.endsWith(COMMUNITY_LINKS_PATH)).toBe(true);
        expect(init.method ?? 'GET').toBe('GET');
    });

    it('turns a null link into an empty one, which hides its row', async () => {
        stubFetch(async () => jsonResponse({ minecraftHost: null, discordInvite: API.discordInvite }));
        const links = service();
        await links.load();

        expect(links.links().minecraftHost).toBe('');
        expect(links.links().discordInvite).toBe(API.discordInvite);
    });

    it.each([
        ['an error status', async () => jsonResponse({ message: 'down' }, 503)],
        ['a rate limit', async () => jsonResponse({ message: 'slow down' }, 429)],
        ['a refused fetch', async () => Promise.reject(new TypeError('Failed to fetch'))],
        ['a body that is not JSON', async () => new Response('<html>', { status: 200 })],
        ['a malformed body', async () => jsonResponse({ minecraftHost: 1, discordInvite: null })],
        ['a body with an extra key', async () => jsonResponse({ ...API, updatedBy: 'staff' })],
    ])("keeps the build's links on %s, and load never rejects", async (_what, answer) => {
        stubFetch(answer);
        const links = service();
        await expect(links.load()).resolves.toBeUndefined();

        expect(links.links()).toEqual(COMMUNITY_LINKS_CONFIG);
    });

    it('asks exactly once a session, however often Settings asks', async () => {
        const fetchSpy = stubFetch(async () => jsonResponse(API));
        const links = service();
        await Promise.all([links.load(), links.load()]);
        await links.load();

        expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('asks once a session even after a failure', async () => {
        const fetchSpy = stubFetch(async () => Promise.reject(new TypeError('Failed to fetch')));
        const links = service();
        await links.load();
        await links.load();

        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(links.links()).toEqual(COMMUNITY_LINKS_CONFIG);
    });

    it('asks nothing until a row loads: injecting it, or reading the links, sends no request', () => {
        const fetchSpy = stubFetch(async () => jsonResponse(API));
        const links = service();
        expect(links.links()).toEqual(COMMUNITY_LINKS_CONFIG);

        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('is never reached from boot: only Settings imports it', () => {
        const importers = sourceFiles('src')
            .filter((file) => !file.endsWith('.spec.ts'))
            .filter((file) => readFileSync(file, 'utf8').includes('community-links.service'));

        expect(importers.length).toBeGreaterThan(0);
        for (const file of importers) {
            expect(file.replaceAll('\\', '/')).toMatch(/^src\/app\/features\/settings\/ui\//);
        }
        for (const boot of ['src/main.ts', 'src/app/app.config.ts', 'src/app/app.component.ts']) {
            expect(readFileSync(boot, 'utf8')).not.toContain('CommunityLinksService');
        }
    });
});

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sourceFiles(path);
        return path.endsWith('.ts') ? [path] : [];
    });
}
