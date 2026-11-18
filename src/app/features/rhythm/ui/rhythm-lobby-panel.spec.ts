import { computed, signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogService } from '../../../core/services/dialog/dialog.service';
import { InputDeviceService, padGlyph } from '../../../core/services/input/input-device.service';
import type {
    RhythmLobby,
    RhythmLobbyMember,
    RhythmRoomRun,
} from '../services/rhythm-session.service';
import {
    RhythmService,
    type RhythmPhase,
    type RhythmSyncStatus,
} from '../services/rhythm.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { lobbyMemberChanges, lobbyMode, lobbyOffer, orderLobbyMembers } from './rhythm-lobby-panel.component';
import { RhythmOverlayComponent, syncNotice } from './rhythm-overlay.component';

/**
 * The Stadium's lobby panel, as the overlay presents it (doc 26 §10.6): the
 * star's choices, the lobby's members and Ready, the host's Start, the
 * all-ready countdown, the refusals — and what the ONE live region says
 * about all of it, which is the part a screen-reader user lives in.
 *
 * Same fakes as `rhythm-party.spec.ts`: `RhythmService` is signals driven by
 * hand (the session's own specs prove the lobby is right; this proves the
 * player can read and drive it), `DialogService` is real over a fake pad,
 * and the translation stub returns the KEY with its params.
 */

const SELF_ID = 'peer-self';
const CFG = BALANCE.stadiumSync;
const PAD = {
    RIGHT: 'pmdDialogRight',
    CONFIRM: 'pmdDialogConfirm',
    CANCEL: 'pmdDialogCancel',
} as const;

function member(peerId: string, over: Partial<RhythmLobbyMember> = {}): RhythmLobbyMember {
    return { peerId, name: `Name-${peerId}`, ready: false, self: false, host: false, ...over };
}
const ME = (over: Partial<RhythmLobbyMember> = {}) => member(SELF_ID, { self: true, name: null, ...over });

function lobbyWith(members: RhythmLobbyMember[], over: Partial<RhythmLobby> = {}): RhythmLobby {
    return {
        runId: 'run-1',
        chartId: 'stadium-rave',
        state: 'open',
        members,
        capacity: 8,
        startAtMs: null,
        playing: false,
        ...over,
    };
}

const ROOM: RhythmRoomRun = {
    runId: 'run-1',
    chartId: 'stadium-rave',
    phase: 'lobby',
    hostId: 'peer-a',
    hostName: 'Azurill',
    members: 2,
    capacity: 8,
};

function fakeRhythm() {
    const phase = signal<RhythmPhase>('idle');
    const syncStatus = signal<RhythmSyncStatus>({ kind: 'off' });
    const lobby = signal<RhythmLobby | null>(null);
    const close = vi.fn(() => {
        phase.set('idle');
        syncStatus.set({ kind: 'off' });
        lobby.set(null);
    });
    return {
        phase,
        syncStatus,
        lobby,
        close,
        roomRun: signal<RhythmRoomRun | null>(null),
        chartId: signal('stadium-rave'),
        result: signal(null),
        resultRunId: signal(null),
        floorCompany: () => 0,
        activeRun: signal(null),
        participants: signal([]),
        peerHits: signal(new Map()),
        isPartyMate: () => true,
        nudge: () => null,
        padNudge: () => null,
        sendNudge: () => false,
        nudgeWaitMs: () => 0,
        chart: signal(null),
        notes: signal([]),
        songMs: signal(0),
        /** In a stub the drawn clock is the clock (`RhythmService.drawMs`). */
        get drawMs() {
            return this.songMs;
        },
        snapshot: signal(null),
        message: signal(''),
        retryAudio: vi.fn(),
        active: computed(() => phase() !== 'idle'),
        running: computed(() => phase() === 'leadIn' || phase() === 'playing'),
        start: vi.fn(async () => undefined),
        openLobby: vi.fn(async () => undefined),
        danceAlone: vi.fn(async () => undefined),
        setReady: vi.fn(),
        startLobby: vi.fn(() => true),
        quit: vi.fn(async () => undefined),
        press: vi.fn(),
    };
}

/** See `rhythm-results-input.spec.ts`: jsdom's null offsetParent hides every control from the walk. */
function makeElementsVisible(): () => void {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
        configurable: true,
        get(this: HTMLElement) {
            return this.parentElement;
        },
    });
    return () => {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, 'offsetParent', descriptor);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)['offsetParent'];
    };
}

describe('the Stadium lobby panel', () => {
    let rhythm = fakeRhythm();
    let buttons = new Subject<{ action: string; type: 'down' | 'up' }>();
    let fixture: ComponentFixture<RhythmOverlayComponent>;
    let restoreVisibility: () => void = () => undefined;
    let now = 1_000_000;
    let perf = 50_000;

    function mount(): void {
        TestBed.configureTestingModule({
            providers: [
                { provide: RhythmService, useValue: rhythm as unknown as RhythmService },
                {
                    provide: InputDeviceService,
                    useValue: { choose: (keyboard: string) => keyboard, device: () => 'keyboard', padGlyph: (button: number) => padGlyph(button) },
                },
                {
                    provide: TranslationService,
                    useValue: {
                        instant: (key: string, params?: Record<string, unknown>) =>
                            params ? `${key}${JSON.stringify(params)}` : key,
                    },
                },
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: () => undefined,
                        unregisterAction: () => undefined,
                        buttonEvents: () => buttons.asObservable(),
                    },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
            ],
        });
        TestBed.inject(DialogService);
        fixture = TestBed.createComponent(RhythmOverlayComponent);
        render();
    }

    function render(): void {
        fixture.detectChanges();
        fixture.detectChanges();
    }

    const $ = <T extends Element = HTMLElement>(selector: string): T | null =>
        (fixture.nativeElement as HTMLElement).querySelector<T>(selector);
    const $$ = <T extends Element = HTMLElement>(selector: string): T[] =>
        Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<T>(selector));
    const live = (): string => $('.rhythm > [role="status"][aria-live="polite"]')!.textContent!.trim();
    const floor = (): string => $('.floor-notice')!.textContent!.trim();
    const controls = (): HTMLButtonElement[] => $$<HTMLButtonElement>('app-rhythm-lobby-panel .controls button');
    const labels = (): string[] => controls().map(button => button.textContent!.trim());
    const press = (init: KeyboardEventInit): void => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
    };

    function choose(room: RhythmRoomRun | null = null): void {
        rhythm.roomRun.set(room);
        rhythm.phase.set('choose');
        render();
    }

    /** In an open lobby with these members. */
    function inLobby(members: RhythmLobbyMember[], over: Partial<RhythmLobby> = {}): void {
        rhythm.lobby.set(lobbyWith(members, over));
        rhythm.syncStatus.set({ kind: 'off' });
        rhythm.phase.set('lobby');
        render();
    }

    function update(members: RhythmLobbyMember[]): void {
        rhythm.lobby.set(lobbyWith(members));
        render();
    }

    beforeEach(() => {
        rhythm = fakeRhythm();
        buttons = new Subject();
        restoreVisibility = makeElementsVisible();
        now = 1_000_000;
        perf = 50_000;
        vi.spyOn(Date, 'now').mockImplementation(() => now);
        vi.spyOn(performance, 'now').mockImplementation(() => perf);
        mount();
    });

    afterEach(() => {
        fixture.destroy();
        restoreVisibility();
        vi.useRealTimers();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    describe('the pure parts', () => {
        it('maps a full refusal to its own notice, not to an incompatible chart', () => {
            expect(syncNotice({ kind: 'refused', reason: 'full' })).toBe('refused-full');
            expect(syncNotice({ kind: 'refused', reason: 'chart' })).toBe('refused-chart');
        });

        it('picks the mode from the phase, the notice and the lobby', () => {
            const open = lobbyWith([ME()]);
            expect(lobbyMode('idle', 'off', null)).toBeNull();
            expect(lobbyMode('playing', 'synced', open)).toBeNull();
            expect(lobbyMode('choose', 'off', null)).toBe('choose');
            expect(lobbyMode('lobby', 'off', open)).toBe('open');
            expect(lobbyMode('lobby', 'lobby-started', open)).toBe('started');
            expect(lobbyMode('lobby', 'refused-full', null)).toBe('full');
            expect(lobbyMode('lobby', 'refused-chart', null)).toBe('incompatible');
            expect(lobbyMode('lobby', 'off', lobbyWith([], { state: 'cancelled' }))).toBe('closed');
        });

        it('offers what the room advertises', () => {
            expect(lobbyOffer(null)).toBe('none');
            expect(lobbyOffer(ROOM)).toBe('lobby');
            expect(lobbyOffer({ ...ROOM, phase: 'playing' })).toBe('song');
        });

        it('lists us first, then by peer id, whatever the readiness or the names', () => {
            const ordered = orderLobbyMembers([member('peer-c', { ready: true }), ME(), member('peer-a', { name: 'Zubat' })]);
            expect(ordered.map(m => m.peerId)).toEqual([SELF_ID, 'peer-a', 'peer-c']);
        });

        it('tells arrivals, readies and departures apart, and never reports our own row', () => {
            const before = new Map([
                ['peer-a', member('peer-a')],
                ['peer-b', member('peer-b', { ready: true })],
            ]);
            const change = lobbyMemberChanges(before, [
                ME({ ready: true }),
                member('peer-a', { ready: true }),
                member('peer-c'),
            ]);
            expect(change.joined.map(m => m.peerId)).toEqual(['peer-c']);
            expect(change.ready.map(m => m.peerId)).toEqual(['peer-a']);
            expect(change.left.map(m => m.peerId)).toEqual(['peer-b']);
        });
    });

    describe('the star\'s choices', () => {
        it('opens a lobby on a floor with nobody advertising one, focused on that first', () => {
            choose(null);
            expect($('#rh-lobby-title')!.textContent!.trim()).toBe('story.rhythm.lobby.chooseTitle');
            expect(labels()).toEqual([
                'story.rhythm.lobby.open',
                'story.rhythm.lobby.alone',
                'story.rhythm.ui.leave',
            ]);
            expect(document.activeElement).toBe(controls()[0]);

            controls()[0].click();
            expect(rhythm.openLobby).toHaveBeenCalledWith('stadium-rave');
        });

        it("offers to join somebody's lobby by name", () => {
            choose(ROOM);
            expect(labels()[0]).toBe('story.rhythm.lobby.joinLobby{"name":"Azurill"}');
            controls()[0].click();
            expect(rhythm.openLobby).toHaveBeenCalledWith('stadium-rave');
        });

        it('offers the song already playing — the late join', () => {
            choose({ ...ROOM, phase: 'playing' });
            expect(labels()[0]).toBe('story.rhythm.lobby.joinSong');
            controls()[0].click();
            expect(rhythm.start).toHaveBeenCalledWith('stadium-rave');
        });

        it('dances alone, or leaves', () => {
            choose(null);
            controls()[1].click();
            expect(rhythm.danceAlone).toHaveBeenCalledWith('stadium-rave');
            controls()[2].click();
            expect(rhythm.close).toHaveBeenCalledTimes(1);
        });

        it('every control is a real button with a 2.5.8 target', () => {
            choose(ROOM);
            for (const button of controls()) {
                expect(button.type).toBe('button');
                expect(button.classList).toContain('action');
            }
        });
    });

    describe('in the lobby', () => {
        it('lists the members with their readiness and the host as TEXT', () => {
            inLobby([member('peer-a', { host: true, ready: true, name: 'Azurill' }), ME()]);
            const rows = $$('app-rhythm-lobby-panel .member');
            expect(rows).toHaveLength(2);
            expect(rows[0].textContent).toContain('story.rhythm.party.you');
            expect(rows[0].textContent).toContain('story.rhythm.lobby.statusWaiting');
            expect(rows[1].textContent).toContain('Azurill');
            expect(rows[1].textContent).toContain('story.rhythm.lobby.host');
            expect(rows[1].textContent).toContain('story.rhythm.lobby.statusReady');
            expect($('app-rhythm-lobby-panel .line')!.textContent).toContain(
                'story.rhythm.lobby.count{"count":2,"capacity":8}',
            );
        });

        it('Ready is a toggle button with aria-pressed, and Start is only the host\'s', () => {
            inLobby([member('peer-a', { host: true }), ME()]);
            expect(labels()).toEqual(['story.rhythm.lobby.ready', 'story.rhythm.lobby.alone', 'story.rhythm.ui.leave']);
            const ready = controls()[0];
            expect(ready.getAttribute('aria-pressed')).toBe('false');
            ready.click();
            expect(rhythm.setReady).toHaveBeenCalledWith(true);

            update([member('peer-a', { host: true }), ME({ ready: true })]);
            expect(controls()[0].getAttribute('aria-pressed')).toBe('true');
            controls()[0].click();
            expect(rhythm.setReady).toHaveBeenLastCalledWith(false);
        });

        it('gives the host Start', () => {
            inLobby([ME({ host: true }), member('peer-b')]);
            expect(labels()).toEqual([
                'story.rhythm.lobby.ready',
                'story.rhythm.lobby.start',
                'story.rhythm.lobby.alone',
                'story.rhythm.ui.leave',
            ]);
            controls()[1].click();
            expect(rhythm.startLobby).toHaveBeenCalledTimes(1);
        });

        it('counts down once everybody is ready, and says "Starting in 3" ONCE', () => {
            vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
            inLobby([ME({ host: true, ready: true }), member('peer-b')]);
            expect($('app-rhythm-lobby-panel .countdown')).toBeNull();

            perf += CFG.lobbyArrivalQuietMs;
            update([ME({ host: true, ready: true }), member('peer-b', { ready: true })]);
            const sec = Math.ceil(CFG.lobbyAllReadyDelayMs / 1000);
            expect($('app-rhythm-lobby-panel .countdown')!.textContent).toContain(`{"sec":${sec}}`);
            expect(live()).toBe(
                `story.rhythm.lobby.memberReady{"name":"Name-peer-b"} story.rhythm.lobby.startingIn{"sec":${sec}}`,
            );

            // The ticks redraw the number; the live region is left alone.
            const said = live();
            perf += 1_100;
            vi.advanceTimersByTime(CFG.lobbyCountdownTickMs);
            render();
            expect($('app-rhythm-lobby-panel .countdown')!.textContent).toContain(`{"sec":${sec - 1}}`);
            expect(live()).toBe(said);

            // Somebody un-readies: the countdown goes, without a word.
            update([ME({ host: true, ready: true }), member('peer-b')]);
            expect($('app-rhythm-lobby-panel .countdown')).toBeNull();
            expect(live()).toBe(said);
        });

        it('does not move focus for anybody else\'s doing', () => {
            inLobby([member('peer-a', { host: true }), ME()]);
            const leave = controls()[2];
            leave.focus();
            perf += CFG.lobbyArrivalQuietMs;
            update([member('peer-a', { host: true, ready: true }), ME(), member('peer-c')]);
            rhythm.syncStatus.set({ kind: 'lobby-started' });
            render();
            expect(document.activeElement).toBe(leave);
        });
    });

    describe('the live region', () => {
        it('says the lobby opened', () => {
            inLobby([ME({ host: true })]);
            expect(live()).toBe('story.rhythm.lobby.opened');
        });

        it("says whose lobby we joined, and lists — not announces — the members already in it", () => {
            rhythm.roomRun.set(ROOM);
            inLobby([ME()]);
            expect(live()).toBe('story.rhythm.lobby.joined{"name":"Azurill"}');
            // The host and another member answer us inside the quiet window.
            perf += CFG.lobbyArrivalQuietMs / 2;
            update([ME(), member('peer-a', { host: true, name: 'Azurill' }), member('peer-b', { ready: true })]);
            expect(live()).toBe('story.rhythm.lobby.joined{"name":"Azurill"}');
            expect($$('app-rhythm-lobby-panel .member')).toHaveLength(3);
        });

        it('announces arrivals, readies and departures; several at once is one line', () => {
            inLobby([ME({ host: true })]);
            update([ME({ host: true }), member('peer-b', { name: 'Bonsly' })]);
            expect(live()).toBe('story.rhythm.lobby.memberJoined{"name":"Bonsly"}');

            update([ME({ host: true }), member('peer-b', { name: 'Bonsly' }), member('peer-c'), member('peer-d')]);
            expect(live()).toBe('story.rhythm.lobby.memberJoinedMany{"count":2}');

            update([ME({ host: true }), member('peer-b', { name: 'Bonsly', ready: true }), member('peer-d')]);
            expect(live()).toBe(
                'story.rhythm.lobby.memberReady{"name":"Bonsly"} story.rhythm.lobby.memberLeft{"name":"Name-peer-c"}',
            );
        });

        it('says the song started without us, the full refusal, and the lobby closing', () => {
            inLobby([member('peer-a', { host: true }), ME()]);
            rhythm.syncStatus.set({ kind: 'lobby-started' });
            render();
            expect(live()).toBe('story.rhythm.lobby.startedWithoutYou');
            expect($('app-rhythm-lobby-panel .line')!.textContent).toContain('story.rhythm.lobby.started');
            expect(labels()[0]).toBe('story.rhythm.lobby.joinSong');
            controls()[0].click();
            expect(rhythm.start).toHaveBeenCalledWith('stadium-rave');

            rhythm.syncStatus.set({ kind: 'refused', reason: 'full' });
            render();
            expect(live()).toBe('story.rhythm.lobby.full');

            rhythm.syncStatus.set({ kind: 'off' });
            rhythm.lobby.set(lobbyWith([], { state: 'cancelled' }));
            render();
            expect(live()).toBe('story.rhythm.lobby.closed');
            expect(labels()[0]).toBe('story.rhythm.lobby.open');
        });

        it('a lobby that turned us away offers Dance alone first', () => {
            rhythm.syncStatus.set({ kind: 'refused', reason: 'full' });
            rhythm.phase.set('lobby');
            render();
            expect($('app-rhythm-lobby-panel .line.warn')!.textContent).toContain('story.rhythm.lobby.full');
            expect(labels()).toEqual(['story.rhythm.lobby.alone', 'story.rhythm.ui.leave']);
            expect(document.activeElement).toBe(controls()[0]);
            expect(live()).toBe('story.rhythm.lobby.full');
        });

        it('a solo run after a full refusal says so, on the board too', () => {
            rhythm.syncStatus.set({ kind: 'refused', reason: 'full' });
            rhythm.phase.set('leadIn');
            render();
            expect(live()).toContain('story.rhythm.lobby.fullSolo');
            expect($('.party-note')!.textContent).toContain('story.rhythm.lobby.fullSolo');
        });
    });

    describe('the floor notice', () => {
        it("says once that somebody opened a lobby, while we are on the floor", () => {
            expect(floor()).toBe('');
            rhythm.roomRun.set(ROOM);
            render();
            expect(floor()).toBe('story.rhythm.lobby.floorNotice{"name":"Azurill"}');
            const node = $('.floor-notice')!;
            expect(node.getAttribute('role')).toBe('status');
            expect(node.getAttribute('aria-live')).toBe('polite');

            // A member count changing is not news.
            rhythm.roomRun.set({ ...ROOM, members: 3 });
            render();
            expect(floor()).toBe('story.rhythm.lobby.floorNotice{"name":"Azurill"}');

            rhythm.roomRun.set(null);
            render();
            expect(floor()).toBe('');
        });

        it('waits for us to step off the panel, and is quiet about the lobby we were in', () => {
            rhythm.phase.set('choose');
            rhythm.roomRun.set(ROOM);
            render();
            expect(floor()).toBe('');
            rhythm.phase.set('idle');
            render();
            expect(floor()).toBe('story.rhythm.lobby.floorNotice{"name":"Azurill"}');

            rhythm.roomRun.set(null);
            render();
            rhythm.roomRun.set({ ...ROOM, runId: 'run-2' });
            inLobby([member('peer-a', { host: true }), ME()], { runId: 'run-2' });
            rhythm.close();
            render();
            expect(floor()).toBe('');
        });

        it('is never about a song under way', () => {
            rhythm.roomRun.set({ ...ROOM, phase: 'playing' });
            render();
            expect(floor()).toBe('');
        });
    });

    describe('the controller and the keyboard', () => {
        it('claims the pad: the walk reaches every control, Ⓑ leaves', () => {
            choose(ROOM);
            const [join, alone] = controls();
            expect(document.activeElement).toBe(join);
            buttons.next({ action: PAD.RIGHT, type: 'down' });
            expect(document.activeElement).toBe(alone);
            buttons.next({ action: PAD.CANCEL, type: 'down' });
            expect(rhythm.close).toHaveBeenCalledTimes(1);
        });

        it('does not let the press that opened it answer it, and Ⓐ works after the grace', () => {
            choose(ROOM);
            buttons.next({ action: PAD.CONFIRM, type: 'down' });
            expect(rhythm.openLobby).not.toHaveBeenCalled();

            now += BALANCE.confirmGraceMs + 1;
            buttons.next({ action: PAD.CONFIRM, type: 'up' });
            buttons.next({ action: PAD.CONFIRM, type: 'down' });
            expect(rhythm.openLobby).toHaveBeenCalledTimes(1);
        });

        it('Escape leaves the choices and the lobby, and Ⓑ leaves the lobby', () => {
            choose(null);
            press({ key: 'Escape' });
            expect(rhythm.close).toHaveBeenCalledTimes(1);

            inLobby([ME({ host: true })]);
            press({ key: 'Escape' });
            expect(rhythm.close).toHaveBeenCalledTimes(2);

            inLobby([ME({ host: true })]);
            buttons.next({ action: PAD.CANCEL, type: 'down' });
            expect(rhythm.close).toHaveBeenCalledTimes(3);
        });
    });
});
