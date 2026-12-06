import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { appSourceFiles, appSourceText, APP_ROOT } from '../../../../../testing/app-sources';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { COMMUNITY_LINKS, COMMUNITY_LINKS_CONFIG } from '../../../../shared/config/community-links.config';
import { CommunityLinksService, GET_COMMUNITY_LINKS, parseCommunityLinksAnswer } from './community-links.service';

/**
 * Settings' community links: the build's values until api-time answers and
 * whenever it cannot, api-time's once it does (a null one hidden), one
 * request a session, and none at boot.
 */

const API = { minecraftHost: 'play.example.net:25565', discordInvite: 'https://discord.gg/abcDEF12' };
const URL = '/api/community-links';

function setup(): { links: CommunityLinksService; http: HttpTestingController } {
    TestBed.configureTestingModule({
        providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: COMMUNITY_LINKS, useValue: COMMUNITY_LINKS_CONFIG },
        ],
    });
    return { links: TestBed.inject(CommunityLinksService), http: TestBed.inject(HttpTestingController) };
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
        TestBed.inject(HttpTestingController).verify();
    });

    it("shows the build's links before api-time answers", async () => {
        const { links, http } = setup();
        const loading = links.load();
        const request = http.expectOne(URL);

        expect(links.links()).toEqual(COMMUNITY_LINKS_CONFIG);

        request.flush(API);
        await loading;
        expect(links.links().minecraftHost).toBe(API.minecraftHost);
    });

    it("adopts api-time's links once it answers, keeping the build's edition and server name", async () => {
        const { links, http } = setup();
        const loading = links.load();
        const request = http.expectOne(URL);
        expect(request.request.method).toBe('GET');
        request.flush(API);
        await loading;

        expect(links.links()).toEqual({ ...COMMUNITY_LINKS_CONFIG, ...API });
    });

    it('turns a null link into an empty one, which hides its row', async () => {
        const { links, http } = setup();
        const loading = links.load();
        http.expectOne(URL).flush({ minecraftHost: null, discordInvite: API.discordInvite });
        await loading;

        expect(links.links().minecraftHost).toBe('');
        expect(links.links().discordInvite).toBe(API.discordInvite);
    });

    it.each<[string, (request: TestRequest) => void]>([
        ['an error status', (request) => request.flush({ message: 'down' }, { status: 503, statusText: 'Unavailable' })],
        ['a rate limit', (request) => request.flush({ message: 'slow down' }, { status: 429, statusText: 'Too Many' })],
        ['a refused request', (request) => request.error(new ProgressEvent('error'))],
        ['a malformed body', (request) => request.flush({ minecraftHost: 1, discordInvite: null })],
        ['a body with an extra key', (request) => request.flush({ ...API, updatedBy: 'staff' })],
        ['an empty body', (request) => request.flush(null)],
    ])("keeps the build's links on %s, and load never rejects", async (_what, answer) => {
        const { links, http } = setup();
        const loading = links.load();
        answer(http.expectOne(URL));
        await expect(loading).resolves.toBeUndefined();

        expect(links.links()).toEqual(COMMUNITY_LINKS_CONFIG);
    });

    it('asks exactly once a session, however often Settings asks', async () => {
        const { links, http } = setup();
        const first = links.load();
        const second = links.load();
        http.expectOne(URL).flush(API);
        await Promise.all([first, second]);
        await links.load();

        http.expectNone(URL);
    });

    it('asks once a session even after a failure', async () => {
        const { links, http } = setup();
        const loading = links.load();
        http.expectOne(URL).error(new ProgressEvent('error'));
        await loading;
        await links.load();

        http.expectNone(URL);
        expect(links.links()).toEqual(COMMUNITY_LINKS_CONFIG);
    });

    it("names api-time's public route: GET /community-links, sent through pmdRoute, never a hand-built fetch", () => {
        expect(GET_COMMUNITY_LINKS).toEqual({ operationId: 'getCommunityLinks', method: 'get', path: '/community-links' });
        const source = readFileSync('src/app/features/settings/services/community-links/community-links.service.ts', 'utf8');
        expect(source).toContain('pmdRoute(GET_COMMUNITY_LINKS');
        expect(source).not.toMatch(/\bfetch\(|pmdApi[F]etch\(|pmd[R]equest\(/);
    });

    it('asks nothing until a row loads: injecting it, or reading the links, sends no request', () => {
        const { links, http } = setup();
        expect(links.links()).toEqual(COMMUNITY_LINKS_CONFIG);

        http.expectNone(URL);
    });

    it('is never reached from boot: only Settings imports it', () => {
        const importers = sourceFiles('src')
            .filter((file) => !file.endsWith('.spec.ts'))
            .filter((file) => appSourceText(file).includes('community-links.service'));

        expect(importers.length).toBeGreaterThan(0);
        for (const file of importers) {
            expect(file.replaceAll('\\', '/')).toMatch(/^src\/app\/features\/settings\//);
        }
        for (const boot of ['src/main.ts', 'src/app/app.config.ts', 'src/app/app.component.ts']) {
            expect(readFileSync(boot, 'utf8')).not.toContain('CommunityLinksService');
        }
    });
});

/** Every `.ts` under `dir`, specs included, as a path relative to the app root (`src/...`). */
function sourceFiles(dir: string): string[] {
    return appSourceFiles(dir, { extensions: ['.ts'], specs: true }).map((file) => relative(APP_ROOT, file));
}
