import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import { SceneService } from '../../../core/services/scene/scene.service';
import { UUID_V4 } from '../lib/presence/uuid-v4';
import { formatServerNoticeHeader, type ServerNotice } from '@singularity/pmd-contracts';
import {
    PRESENCE_SESSION_KEY,
    PresenceHeartbeatService,
    heartbeatServerReport,
    isPastTitle,
    presenceSessionId,
} from './presence-heartbeat.service';
import { ServerNoticeService } from './server-notice.service';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';

const NOTICE: ServerNotice = {
    id: 'restart-1',
    kind: 'restart',
    startsAt: '2026-12-03T12:05:00.000Z',
    seconds: 120,
    release: 'rel-a',
};

const { heartbeatIntervalMs, hiddenPauseAfterMs } = BALANCE.presence;

function setVisibility(state: 'visible' | 'hidden'): void {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    document.dispatchEvent(new Event('visibilitychange'));
}

describe('isPastTitle', () => {
    it('is false on the boot, the film and the title, true from the menu on', () => {
        for (const key of [undefined, Scenes.Boot, Scenes.Preloader, Scenes.Intro, Scenes.Title]) expect(isPastTitle(key), String(key)).toBe(false);
        for (const key of [Scenes.MainMenu, Scenes.HubWorld, Scenes.Dungeon, Scenes.PersonalityQuiz]) expect(isPastTitle(key), key).toBe(true);
    });
});

describe('presenceSessionId', () => {
    it('mints a v4 UUID once per tab and keeps it in sessionStorage', () => {
        sessionStorage.removeItem(PRESENCE_SESSION_KEY);
        const first = presenceSessionId(sessionStorage);
        expect(first).toMatch(UUID_V4);
        expect(sessionStorage.getItem(PRESENCE_SESSION_KEY)).toBe(first);
        expect(presenceSessionId(sessionStorage)).toBe(first);
        sessionStorage.removeItem(PRESENCE_SESSION_KEY);
    });

    it('replaces a stored value api-time would refuse', () => {
        sessionStorage.setItem(PRESENCE_SESSION_KEY, 'session-abc');
        const sid = presenceSessionId(sessionStorage);
        expect(sid).toMatch(UUID_V4);
        expect(sessionStorage.getItem(PRESENCE_SESSION_KEY)).toBe(sid);
        sessionStorage.removeItem(PRESENCE_SESSION_KEY);
    });

    it('still answers where storage is refused', () => {
        const refusing = {
            getItem: () => {
                throw new DOMException('denied', 'SecurityError');
            },
            setItem: () => undefined,
        };
        expect(presenceSessionId(refusing)).toMatch(UUID_V4);
        expect(presenceSessionId(null)).toMatch(UUID_V4);
    });
});

describe('heartbeatServerReport', () => {
    it('reads the notice and the release off the 204', () => {
        const headers = new Headers({ 'X-PMD-Notice': formatServerNoticeHeader(NOTICE), 'X-PMD-Release': 'rel-a' });
        expect(heartbeatServerReport({ status: 204, headers })).toEqual({ notice: NOTICE, release: 'rel-a' });
    });

    it('reads no notice and no release from a server that sends neither', () => {
        expect(heartbeatServerReport({ status: 204, headers: new Headers() })).toEqual({ notice: null, release: null });
    });

    it('drops a malformed notice or release, keeping the other', () => {
        const headers = new Headers({ 'X-PMD-Notice': '{"id":"x","kind":"outage"}', 'X-PMD-Release': 'not a release' });
        expect(heartbeatServerReport({ status: 204, headers })).toEqual({ notice: null, release: null });
        const good = new Headers({ 'X-PMD-Notice': 'nope', 'X-PMD-Release': 'rel-b' });
        expect(heartbeatServerReport({ status: 204, headers: good })).toEqual({ notice: null, release: 'rel-b' });
    });

    it('says nothing for an answer that is not the 204', () => {
        const headers = new Headers({ 'X-PMD-Notice': formatServerNoticeHeader(NOTICE), 'X-PMD-Release': 'rel-a' });
        expect(heartbeatServerReport({ status: 502, headers })).toBeNull();
        expect(heartbeatServerReport({ status: 400, headers })).toBeNull();
    });
});

describe('PresenceHeartbeatService (#3524)', () => {
    let beats: { sid: string }[];
    let heard: ReturnType<typeof vi.fn>;
    let scene: ReturnType<typeof signal<{ scene: { key: string } } | undefined>>;

    beforeEach(() => {
        vi.useFakeTimers();
        sessionStorage.removeItem(PRESENCE_SESSION_KEY);
        setVisibility('visible');
        beats = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string, init: RequestInit) => {
                expect(url).toBe('/api/pmd/presence/heartbeat');
                expect(init.method).toBe('POST');
                // Guests and signed-in players alike: never an Authorization header.
                expect(new Headers(init.headers).has('Authorization')).toBe(false);
                beats.push(JSON.parse(String(init.body)));
                return new Response(null, { status: 204 });
            }),
        );
        scene = signal<{ scene: { key: string } } | undefined>({ scene: { key: Scenes.Title } });
        heard = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: SceneService, useValue: { currentScene: scene } },
                { provide: ServerNoticeService, useValue: { heard } },
            ],
        });
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        vi.useRealTimers();
        // Back to jsdom's own getter: specs share this document.
        delete (document as { visibilityState?: unknown }).visibilityState;
        sessionStorage.removeItem(PRESENCE_SESSION_KEY);
    });

    function start(): PresenceHeartbeatService {
        const service = TestBed.inject(PresenceHeartbeatService);
        service.start();
        TestBed.tick();
        return service;
    }

    it('says nothing on the title screen, then beats at once on the menu and every minute', () => {
        start();
        vi.advanceTimersByTime(5 * heartbeatIntervalMs);
        expect(beats).toEqual([]);

        scene.set({ scene: { key: Scenes.MainMenu } });
        TestBed.tick();
        expect(beats).toHaveLength(1);
        vi.advanceTimersByTime(heartbeatIntervalMs);
        expect(beats).toHaveLength(2);
        vi.advanceTimersByTime(heartbeatIntervalMs);
        expect(beats).toHaveLength(3);
    });

    it('sends the same sessionStorage sid every beat, and nothing else', () => {
        scene.set({ scene: { key: Scenes.HubWorld } });
        start();
        vi.advanceTimersByTime(heartbeatIntervalMs);
        const sid = sessionStorage.getItem(PRESENCE_SESSION_KEY);
        expect(sid).toMatch(UUID_V4);
        expect(beats).toEqual([{ sid }, { sid }]);
    });

    it('starts once: a scene change after the first does not add a second schedule', () => {
        scene.set({ scene: { key: Scenes.MainMenu } });
        start();
        scene.set({ scene: { key: Scenes.HubWorld } });
        TestBed.tick();
        scene.set({ scene: { key: Scenes.Title } });
        TestBed.tick();
        scene.set({ scene: { key: Scenes.MainMenu } });
        TestBed.tick();
        expect(beats).toHaveLength(1);
        vi.advanceTimersByTime(heartbeatIntervalMs);
        expect(beats).toHaveLength(2);
    });

    it('pauses after two minutes hidden and resumes on show or focus', () => {
        scene.set({ scene: { key: Scenes.HubWorld } });
        start();
        setVisibility('hidden');
        vi.advanceTimersByTime(hiddenPauseAfterMs);
        const atPause = beats.length;
        vi.advanceTimersByTime(20 * heartbeatIntervalMs);
        expect(beats).toHaveLength(atPause);

        // Back by focus (a window focused while the tab reads visible again).
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
        window.dispatchEvent(new Event('focus'));
        expect(beats).toHaveLength(atPause + 1);
        vi.advanceTimersByTime(heartbeatIntervalMs);
        expect(beats).toHaveLength(atPause + 2);

        // And by the tab being shown.
        setVisibility('hidden');
        vi.advanceTimersByTime(hiddenPauseAfterMs + heartbeatIntervalMs);
        const second = beats.length;
        setVisibility('visible');
        expect(beats).toHaveLength(second + 1);
    });

    it('keeps beating through a hidden spell shorter than two minutes', () => {
        scene.set({ scene: { key: Scenes.HubWorld } });
        start();
        setVisibility('hidden');
        vi.advanceTimersByTime(heartbeatIntervalMs);
        setVisibility('visible');
        expect(beats).toHaveLength(2);
        vi.advanceTimersByTime(heartbeatIntervalMs);
        expect(beats).toHaveLength(3);
    });

    it('a failed beat is dropped quietly', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => {
            throw new TypeError('Failed to fetch');
        }));
        scene.set({ scene: { key: Scenes.HubWorld } });
        start();
        await vi.advanceTimersByTimeAsync(heartbeatIntervalMs);
        expect(fetch).toHaveBeenCalledTimes(2);
        // A failed beat changes nothing about the server notice.
        expect(heard).not.toHaveBeenCalled();
    });

    it('in the community build (no API) beats nothing and so hears no notice', async () => {
        TestBed.overrideProvider(ONLINE_FEATURES, { useValue: false });
        scene.set({ scene: { key: Scenes.HubWorld } });
        start();
        await vi.advanceTimersByTimeAsync(3 * heartbeatIntervalMs);
        expect(fetch).not.toHaveBeenCalled();
        expect(heard).not.toHaveBeenCalled();
    });

    it('hands each answered beat\'s notice and release to the server notice, and a 5xx nothing', async () => {
        const answers = [
            new Response(null, { status: 204, headers: { 'X-PMD-Notice': formatServerNoticeHeader(NOTICE), 'X-PMD-Release': 'rel-a' } }),
            new Response(null, { status: 503 }),
            new Response(null, { status: 204, headers: { 'X-PMD-Release': 'rel-b' } }),
        ];
        vi.stubGlobal('fetch', vi.fn(async () => answers.shift()));
        scene.set({ scene: { key: Scenes.HubWorld } });
        start();
        await vi.advanceTimersByTimeAsync(0);
        expect(heard).toHaveBeenLastCalledWith({ notice: NOTICE, release: 'rel-a' });
        await vi.advanceTimersByTimeAsync(heartbeatIntervalMs);
        expect(heard).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(heartbeatIntervalMs);
        expect(heard).toHaveBeenLastCalledWith({ notice: null, release: 'rel-b' });
        expect(heard).toHaveBeenCalledTimes(2);
    });
});
