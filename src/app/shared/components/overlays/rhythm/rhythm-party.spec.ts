import { computed, signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import type {
    RhythmActiveRun,
    RhythmParticipantRow,
} from '../../../../core/services/rhythm/rhythm-session.service';
import {
    RhythmService,
    type RhythmPhase,
    type RhythmSyncStatus,
} from '../../../../core/services/rhythm/rhythm.service';
import { BALANCE } from '../../../config/balance.config';
import type { Beatmap } from '../../../lib/minigames/rhythm/beatmap';
import type { RhythmResult } from '../../../lib/minigames/rhythm/rhythm-scoring';
import type { RhythmHit } from '../../../lib/minigames/rhythm/rhythm-sync';
import {
    RhythmOverlayComponent,
    lateJoinTime,
    orderPartyRows,
    syncNotice,
} from './rhythm-overlay.component';

/**
 * The Stadium's dance party, as the overlay presents it (doc 26 §10.6): the
 * board of who is dancing, the joining panel, music trouble, and what the
 * live region says about all of it.
 *
 * The session and the run are FAKE signals, driven by hand — the overlay only
 * presents them, and the point is to put it through every state the real
 * services can reach without standing up a party room, a clock and an mp3.
 * `RhythmSessionService`'s own specs prove the rows are right; this proves
 * the player can read them. `DialogService` is the real one, over a fake pad,
 * for the same reason `rhythm-results-input.spec.ts` gives: "the claim was
 * made" and "Ⓐ presses the button" are different facts.
 *
 * The translation stub returns the KEY with its params, so an assertion names
 * the line it expects rather than an English sentence that may be reworded.
 */

const RUN: RhythmActiveRun = {
    runId: 'run-1',
    chartId: 'stadium-rave',
    durationMs: 60_000,
    coordinatorId: 'peer-a',
    generation: 0,
    role: 'participant',
    joinPositionMs: 0,
    ended: false,
};

const RESULT: RhythmResult = {
    chartId: 'stadium-rave',
    tally: { perfect: 8, great: 2, good: 1, miss: 1, stray: 0, skipped: 0 },
    score: 1234,
    maxCombo: 10,
    accuracy: 0.86,
    grade: 'a',
    fullCombo: false,
    money: 120,
    noteCount: 12,
};

function row(peerId: string, over: Partial<RhythmParticipantRow> = {}): RhythmParticipantRow {
    return {
        peerId,
        self: false,
        name: `Name-${peerId}`,
        status: 'playing',
        score: 0,
        combo: 0,
        maxCombo: 0,
        judged: 0,
        accountable: 0,
        joinPositionMs: 0,
        ...over,
    };
}

const SELF = (over: Partial<RhythmParticipantRow> = {}) =>
    row('self-id', { self: true, name: null, ...over });

function fakeRhythm() {
    const phase = signal<RhythmPhase>('idle');
    const result = signal<RhythmResult | null>(null);
    const syncStatus = signal<RhythmSyncStatus>({ kind: 'off' });
    const close = vi.fn(() => {
        phase.set('idle');
        result.set(null);
        syncStatus.set({ kind: 'off' });
    });
    return {
        phase,
        result,
        syncStatus,
        close,
        activeRun: signal<RhythmActiveRun | null>(null),
        resultRunId: signal<string | null>(null),
        floorCompany: vi.fn(() => 0),
        openLobby: vi.fn(async () => undefined),
        participants: signal<readonly RhythmParticipantRow[]>([]),
        peerHits: signal<ReadonlyMap<string, readonly RhythmHit[]>>(new Map()),
        isPartyMate: (_peerId: string) => true,
        nudge: () => null,
        padNudge: () => null,
        sendNudge: () => false,
        nudgeWaitMs: () => 0,
        lobby: signal(null),
        roomRun: signal(null),
        chartId: signal('stadium-rave'),
        chart: signal<Beatmap | null>(null),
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
        start: vi.fn(async () => phase.set('leadIn')),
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

describe('the Stadium overlay in a party', () => {
    let rhythm = fakeRhythm();
    let buttons = new Subject<{ action: string; type: 'down' | 'up' }>();
    let fixture: ComponentFixture<RhythmOverlayComponent>;
    let restoreVisibility: () => void = () => undefined;
    let now = 1_000_000;

    function mount(): void {
        TestBed.configureTestingModule({
            providers: [
                { provide: RhythmService, useValue: rhythm as unknown as RhythmService },
                {
                    provide: InputDeviceService,
                    useValue: { choose: (keyboard: string) => keyboard, device: () => 'keyboard' },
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

    /** Two passes: one for the template, one for the effects it fed (claim, focus). */
    function render(): void {
        fixture.detectChanges();
        fixture.detectChanges();
    }

    function padDown(action: string): void {
        buttons.next({ action, type: 'down' });
    }

    const $ = <T extends Element = HTMLElement>(selector: string): T | null =>
        (fixture.nativeElement as HTMLElement).querySelector<T>(selector);
    const $$ = <T extends Element = HTMLElement>(selector: string): T[] =>
        Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<T>(selector));
    /** A key pressed with nothing in particular focused (the body, as in a browser). */
    const press = (init: KeyboardEventInit): void => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
    };
    const live = (): string => $('[role="status"][aria-live="polite"]')!.textContent!.trim();
    const rowSummaries = (): string[] => $$('.party-row .sr-only').map(el => el.textContent!.trim());

    /** In a shared run, mid-song, with the given rows. */
    function dancing(rows: RhythmParticipantRow[]): void {
        rhythm.activeRun.set(RUN);
        rhythm.participants.set(rows);
        rhythm.syncStatus.set({ kind: 'synced', role: 'participant', driftMs: 0 });
        rhythm.phase.set('playing');
        render();
    }

    beforeEach(() => {
        rhythm = fakeRhythm();
        buttons = new Subject();
        restoreVisibility = makeElementsVisible();
        now = 1_000_000;
        vi.spyOn(Date, 'now').mockImplementation(() => now);
        mount();
    });

    afterEach(() => {
        fixture.destroy();
        restoreVisibility();
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    describe('the board', () => {
        it('lists every dancer, ours first and marked, in a labelled list', () => {
            dancing([
                row('peer-c', { name: 'Chikorita', score: 300, combo: 4 }),
                SELF({ score: 500, combo: 9 }),
                row('peer-a', { name: 'Azurill', status: 'ready', score: 0 }),
            ]);

            const section = $('section.party')!;
            const title = $('#rh-party-title')!;
            expect(section.getAttribute('aria-labelledby')).toBe('rh-party-title');
            expect(title.textContent!.trim()).toBe('story.rhythm.party.title');
            // Semantic list: an <ol> of <li>, nothing role-less pretending.
            expect($$('section.party ol > li.party-row')).toHaveLength(3);

            const [self, first, second] = $$('.party-row');
            expect(self.classList).toContain('self');
            expect(self.querySelector('.party-name')!.textContent).toBe('story.rhythm.party.you');
            expect(first.querySelector('.party-name')!.textContent).toBe('Azurill');
            expect(second.querySelector('.party-name')!.textContent).toBe('Chikorita');

            // Each row reads as one sentence: name, status, score, combo.
            const summaries = rowSummaries();
            expect(summaries[0]).toContain('story.rhythm.party.row');
            expect(summaries[0]).toContain('"name":"story.rhythm.party.you"');
            expect(summaries[0]).toContain('"status":"story.rhythm.party.status.playing"');
            expect(summaries[0]).toContain('"score":500');
            expect(summaries[0]).toContain('"combo":9');
            expect(summaries[1]).toContain('"status":"story.rhythm.party.status.ready"');
            // The compact visual lines are hidden from the tree, so nothing is read twice.
            expect(self.querySelector('.party-line')!.getAttribute('aria-hidden')).toBe('true');
            expect(self.querySelector('.party-stats')!.getAttribute('aria-hidden')).toBe('true');
        });

        it('keeps rows where they are — and the very same elements — as scores change', () => {
            dancing([SELF(), row('peer-b'), row('peer-a')]);
            const before = $$('.party-row');
            const said = live();

            // peer-b overtakes everybody, repeatedly: no reordering, no new nodes.
            for (let score = 100; score <= 1000; score += 100) {
                rhythm.participants.set([
                    SELF({ score: score / 2, combo: score / 100 }),
                    row('peer-b', { score: score * 3, combo: score / 50 }),
                    row('peer-a', { score }),
                ]);
                render();
            }
            const after = $$('.party-row');
            expect(after).toHaveLength(3);
            after.forEach((element, index) => expect(element).toBe(before[index]));
            expect(rowSummaries()[2]).toContain('"score":3000');
            // And not one word of it went to the live region.
            expect(live()).toBe(said);
        });

        it('shows where a late dancer came in, so a smaller score makes sense', () => {
            dancing([SELF(), row('peer-a', { joinPositionMs: 32_400, score: 120 })]);

            const late = $$('.party-row')[1];
            expect(late.querySelector('.party-stats')!.textContent).toContain(
                'story.rhythm.party.statsLate',
            );
            expect(late.querySelector('.party-stats')!.textContent).toContain('"time":"0:32"');
            expect(rowSummaries()[1]).toContain('story.rhythm.party.rowLate');
            // Ours joined at the top: no "in at" at all.
            expect($$('.party-row')[0].querySelector('.party-stats')!.textContent).toContain(
                'story.rhythm.party.stats{',
            );
        });

        it('names a dancer the party has no name for yet', () => {
            dancing([SELF(), row('peer-a', { name: null })]);
            expect($$('.party-name')[1].textContent).toBe('story.rhythm.party.unnamed');
        });

        it('keeps a dancer who left in place, marked Left, and says so once', () => {
            dancing([SELF(), row('peer-a', { name: 'Azurill' }), row('peer-b', { name: 'Bonsly' })]);
            const before = $$('.party-row');

            rhythm.participants.set([
                SELF(),
                row('peer-a', { name: 'Azurill', status: 'left', score: 40 }),
                row('peer-b', { name: 'Bonsly' }),
            ]);
            render();
            expect($$('.party-row')[1]).toBe(before[1]);
            expect($$('.party-row')[1].getAttribute('data-status')).toBe('left');
            expect($$('.party-state')[1].textContent).toBe('story.rhythm.party.status.left');
            expect(live()).toBe('story.rhythm.party.left{"name":"Azurill"}');

            // More score updates for everybody else: the leave is not said again.
            rhythm.participants.set([
                SELF({ score: 10 }),
                row('peer-a', { name: 'Azurill', status: 'left', score: 40 }),
                row('peer-b', { name: 'Bonsly', score: 99 }),
            ]);
            render();
            rhythm.participants.set([
                SELF({ score: 20 }),
                row('peer-a', { name: 'Azurill', status: 'left', score: 40 }),
                row('peer-b', { name: 'Bonsly', status: 'failed' }),
            ]);
            render();
            expect(live()).toBe('story.rhythm.party.left{"name":"Bonsly"}');
        });

        it('shows nothing of a run we already left (the next start must not inherit it)', () => {
            rhythm.activeRun.set({ ...RUN, role: 'left' });
            rhythm.participants.set([row('peer-a'), row('peer-b')]);
            rhythm.syncStatus.set({ kind: 'discovering' });
            rhythm.phase.set('loading');
            render();

            expect($('.panel.joining')).not.toBeNull();
            expect($('section.party')).toBeNull();
        });

        it('is not drawn for a solo run outside a party', () => {
            rhythm.phase.set('playing');
            render();
            expect($('section.party')).toBeNull();
            expect($('.sync-overlay')).toBeNull();
        });

        it('is drawn while joining, under the joining panel', () => {
            rhythm.activeRun.set(RUN);
            rhythm.participants.set([SELF({ status: 'ready' }), row('peer-a')]);
            rhythm.syncStatus.set({ kind: 'loading' });
            rhythm.phase.set('loading');
            render();

            expect($('.panel.joining .notice')!.textContent!.trim()).toBe('story.rhythm.sync.loading');
            expect($$('.party-row')).toHaveLength(2);
        });

        it('steps aside for the results', () => {
            dancing([SELF(), row('peer-a')]);
            rhythm.syncStatus.set({ kind: 'off' });
            rhythm.result.set(RESULT);
            rhythm.phase.set('results');
            render();

            expect($('section.party')).toBeNull();
            expect($('.panel.results')).not.toBeNull();
        });
    });

    describe('the live region', () => {
        it('announces a dancer joining mid-song once, and never moves focus for it', () => {
            dancing([SELF(), row('peer-a', { name: 'Azurill' })]);
            const receptor = $<HTMLButtonElement>('.receptor[data-lane="left"]')!;
            receptor.focus();

            rhythm.participants.set([
                SELF(),
                row('peer-a', { name: 'Azurill' }),
                row('peer-b', { name: 'Bonsly' }),
            ]);
            render();
            expect(live()).toBe('story.rhythm.party.joined{"name":"Bonsly"}');
            expect(document.activeElement).toBe(receptor);
        });

        it('says several arrivals as one line, not one each', () => {
            dancing([SELF()]);
            rhythm.participants.set([SELF(), row('peer-a'), row('peer-b'), row('peer-c')]);
            render();
            expect(live()).toBe('story.rhythm.party.joinedMany{"count":3}');
        });

        it('keeps quiet about the dancers already there while we were joining', () => {
            rhythm.activeRun.set(RUN);
            rhythm.syncStatus.set({ kind: 'loading' });
            rhythm.phase.set('loading');
            render();
            rhythm.participants.set([SELF({ status: 'ready' }), row('peer-a'), row('peer-b')]);
            render();
            expect(live()).not.toContain('story.rhythm.party.joined');

            rhythm.syncStatus.set({ kind: 'synced', role: 'participant', driftMs: 3 });
            rhythm.phase.set('playing');
            render();
            expect(live()).toBe('story.rhythm.ui.go');
        });

        it('says nothing for a drift reading, however often it changes', () => {
            dancing([SELF(), row('peer-a')]);
            const said = live();
            for (let drift = -40; drift <= 40; drift += 5) {
                rhythm.syncStatus.set({ kind: 'synced', role: 'participant', driftMs: drift });
                render();
            }
            expect(live()).toBe(said);
        });

        it('explains a stall, and the recovery, each once', () => {
            dancing([SELF(), row('peer-a')]);

            rhythm.syncStatus.set({ kind: 'stalled' });
            render();
            expect(live()).toBe('story.rhythm.sync.stalled');
            expect($('.sync-overlay')!.textContent).toContain('story.rhythm.sync.stalled');
            // Judging is paused: the overlay offers nothing to press.
            expect($('.sync-overlay button')).toBeNull();

            rhythm.syncStatus.set({ kind: 'synced', role: 'participant', driftMs: 12 });
            render();
            expect(live()).toBe('story.rhythm.sync.recovered');
            expect($('.sync-overlay')).toBeNull();
        });

        it('explains losing the room, and keeps saying it on the board', () => {
            dancing([SELF(), row('peer-a')]);
            rhythm.syncStatus.set({ kind: 'synced', role: 'alone', driftMs: 0 });
            render();
            expect(live()).toBe('story.rhythm.sync.alone');
            expect($('.party-note')!.textContent!.trim()).toBe('story.rhythm.sync.alone');
        });

        it('explains an incompatible chart, before the count-in, on a board with no dancers', () => {
            rhythm.syncStatus.set({ kind: 'discovering' });
            rhythm.phase.set('loading');
            render();
            expect(live()).toBe('story.rhythm.sync.discovering');

            // RhythmService's refusal: a solo count-in, then the reason.
            rhythm.phase.set('leadIn');
            rhythm.syncStatus.set({ kind: 'refused', reason: 'fingerprint' });
            render();
            expect(live()).toBe('story.rhythm.sync.incompatible story.rhythm.ui.getReady');
            expect($('.party-note')!.textContent!.trim()).toBe('story.rhythm.sync.incompatible');
            expect($('.party-list')).toBeNull();

            // …and it is still on screen once the song is going.
            rhythm.phase.set('playing');
            render();
            expect($('.party-note')).not.toBeNull();
        });

        it('says why the results are early when the music gave up, with the results', () => {
            dancing([SELF(), row('peer-a')]);
            rhythm.syncStatus.set({ kind: 'failed' });
            rhythm.result.set(RESULT);
            rhythm.phase.set('results');
            render();

            expect(live()).toMatch(/^story\.rhythm\.sync\.failed story\.rhythm\.ui\.summary/);
            expect($('.result-note')!.textContent!.trim()).toBe('story.rhythm.sync.failed');
            // The results panel's own focus rule is untouched: Again.
            expect(document.activeElement!.textContent!.trim()).toBe('story.rhythm.ui.again');
        });

        it('shows a run already paid for as its results, saying so', () => {
            rhythm.syncStatus.set({ kind: 'discovering' });
            rhythm.phase.set('loading');
            render();
            rhythm.syncStatus.set({ kind: 'settled', runId: 'run-1' });
            rhythm.result.set(RESULT);
            rhythm.phase.set('results');
            render();

            expect(live()).toMatch(/^story\.rhythm\.sync\.settled story\.rhythm\.ui\.summary/);
            expect($('.result-note')!.textContent!.trim()).toBe('story.rhythm.sync.settled');
        });
    });

    describe('a start the browser refused', () => {
        function blockedWhileJoining(): void {
            rhythm.activeRun.set(RUN);
            rhythm.participants.set([SELF({ status: 'ready' }), row('peer-a')]);
            rhythm.syncStatus.set({ kind: 'loading' });
            rhythm.phase.set('loading');
            render();
            rhythm.syncStatus.set({ kind: 'blocked' });
            render();
        }

        const joiningButtons = () => $$<HTMLButtonElement>('.panel.joining .controls button');

        it('offers a real button, focused, that retries the music', () => {
            blockedWhileJoining();
            const [start, leave] = joiningButtons();
            expect(start.textContent!.trim()).toBe('story.rhythm.sync.startMusic');
            expect(leave.textContent!.trim()).toBe('story.rhythm.ui.leave');
            expect(document.activeElement).toBe(start);
            expect($('.panel.joining .notice')!.textContent!.trim()).toBe('story.rhythm.ui.tapToPlay');
            expect(live()).toBe('story.rhythm.ui.tapToPlay');

            start.click();
            expect(rhythm.retryAudio).toHaveBeenCalledTimes(1);
        });

        it('takes any key as the gesture — but not Tab, and not Enter on Leave', () => {
            blockedWhileJoining();
            const [, leave] = joiningButtons();

            press({ key: 'Tab' });
            expect(rhythm.retryAudio).not.toHaveBeenCalled();

            leave.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            expect(rhythm.retryAudio).not.toHaveBeenCalled();
            leave.click();
            expect(rhythm.close).toHaveBeenCalledTimes(1);
        });

        it('retries on any other key — the walk keys walk the panel instead', () => {
            blockedWhileJoining();
            // WASD and the arrows rove between the panel's two buttons (the
            // claim), and the focused button's Enter is the retry anyway.
            press({ key: 'x', code: 'KeyX' });
            expect(rhythm.retryAudio).toHaveBeenCalledTimes(1);
        });

        it('mid-song: a button over the lanes, not focused, receptors still live', () => {
            dancing([SELF(), row('peer-a')]);
            const receptor = $<HTMLButtonElement>('.receptor[data-lane="up"]')!;
            receptor.focus();

            rhythm.syncStatus.set({ kind: 'blocked' });
            render();
            const button = $<HTMLButtonElement>('.sync-overlay button')!;
            expect(button.textContent!.trim()).toBe('story.rhythm.sync.startMusic');
            expect(document.activeElement).toBe(receptor);
            expect(live()).toBe('story.rhythm.ui.tapToPlay');

            button.click();
            expect(rhythm.retryAudio).toHaveBeenCalledTimes(1);
            // A receptor tap is the service's gesture path (`press` retries).
            receptor.dispatchEvent(new Event('pointerdown', { bubbles: true }));
            // Judged at the event's own stamp (doc 72 section 4).
            expect(rhythm.press).toHaveBeenCalledWith('up', expect.any(Number));
        });

        it('a refused count-in hides the count, not the reason', () => {
            rhythm.activeRun.set(RUN);
            rhythm.participants.set([SELF({ status: 'ready' })]);
            rhythm.syncStatus.set({ kind: 'synced', role: 'coordinator', driftMs: 0 });
            rhythm.phase.set('leadIn');
            render();
            expect($('.countdown')).not.toBeNull();

            rhythm.syncStatus.set({ kind: 'blocked' });
            render();
            expect($('.countdown')).toBeNull();
            expect($('.sync-overlay button')).not.toBeNull();
        });
    });

    describe('the controller, on the joining panel', () => {
        const PAD = {
            RIGHT: 'pmdDialogRight',
            LEFT: 'pmdDialogLeft',
            CONFIRM: 'pmdDialogConfirm',
            CANCEL: 'pmdDialogCancel',
        } as const;

        function joining(): HTMLButtonElement[] {
            rhythm.activeRun.set(RUN);
            rhythm.syncStatus.set({ kind: 'blocked' });
            rhythm.phase.set('loading');
            render();
            return $$<HTMLButtonElement>('.panel.joining .controls button');
        }

        it('walks Start the music → Leave, and Ⓐ leaves once the grace has passed', () => {
            const [start, leave] = joining();
            expect(document.activeElement).toBe(start);

            padDown(PAD.RIGHT);
            expect(document.activeElement).toBe(leave);
            padDown(PAD.LEFT);
            expect(document.activeElement).toBe(start);
            padDown(PAD.RIGHT);

            now += BALANCE.confirmGraceMs + 1;
            buttons.next({ action: PAD.CONFIRM, type: 'up' });
            padDown(PAD.CONFIRM);
            expect(rhythm.close).toHaveBeenCalledTimes(1);
        });

        it('does not let the press that started the run answer the panel', () => {
            joining();
            padDown(PAD.RIGHT);
            // Ⓐ still down from the club's prompt, inside the grace.
            padDown(PAD.CONFIRM);
            expect(rhythm.close).not.toHaveBeenCalled();
        });

        it('leaves on Ⓑ', () => {
            joining();
            padDown(PAD.CANCEL);
            expect(rhythm.close).toHaveBeenCalledTimes(1);
        });

        it('lets go of the pad when the song starts — Ⓑ is a lane again', () => {
            joining();
            rhythm.syncStatus.set({ kind: 'synced', role: 'participant', driftMs: 0 });
            rhythm.phase.set('playing');
            render();

            padDown(PAD.CANCEL);
            expect(rhythm.close).not.toHaveBeenCalled();
        });

        it('the error panel takes the pad too, with Leave focused', () => {
            rhythm.message.set('story.rhythm.ui.syncTooLate');
            rhythm.phase.set('error');
            render();
            const leave = $<HTMLButtonElement>('.panel .controls button')!;
            expect(document.activeElement).toBe(leave);
            padDown(PAD.CANCEL);
            expect(rhythm.close).toHaveBeenCalledTimes(1);
        });
    });

    describe("the others' preview lanes", () => {
        const CHART: Beatmap = {
            id: 'stadium-rave',
            track: 'custom/stadium-rave',
            title: 'Stadium Rave',
            durationMs: 60_000,
            notes: [
                { timeMs: 9_000, lane: 'left', strength: 1 },
                { timeMs: 9_500, lane: 'up', strength: 1 },
            ],
        };

        it('draws one strip per peer beside the board, in the stage, never for us', () => {
            rhythm.chart.set(CHART);
            rhythm.songMs.set(10_000);
            rhythm.peerHits.set(new Map([['peer-a', [{ note: 0, judgement: 'perfect' }]]]));
            dancing([SELF(), row('peer-a', { name: 'Azurill', score: 120, combo: 3 }), row('peer-b')]);

            // Board and lanes share the one strip, both inside the stage.
            const top = $('.stage > .stage-top')!;
            expect(top.querySelector('section.party')).not.toBeNull();
            const lanes = top.querySelector('section.peers')!;
            // Each preview is a named shake button now (doc 72 section 6).
            expect(lanes.querySelector('button.peer')!.getAttribute('aria-label')).toMatch(/nudge\.shake/);
            expect($$('.peer').map(el => el.dataset['peer'])).toEqual(['peer-a', 'peer-b']);
            expect($('.peer .peer-name')!.textContent).toBe('Azurill');

            // The note was played 1 s ago: a third of the way down a 3 s window.
            const pip = $<HTMLElement>('.peer[data-peer="peer-a"] .lane[data-lane="left"] .pip')!;
            expect(pip.dataset['judgement']).toBe('perfect');
            expect(parseFloat(pip.style.top)).toBeCloseTo(100 / 3, 3);
        });

        it('is not drawn solo, nor with nobody else in the run', () => {
            rhythm.phase.set('playing');
            render();
            expect($('.stage-top')).toBeNull();

            dancing([SELF()]);
            expect($('section.party')).not.toBeNull();
            expect($('section.peers')).toBeNull();
        });

        it('leaves the live region and the board sentences alone', () => {
            dancing([SELF(), row('peer-a')]);
            const said = live();
            const summaries = rowSummaries();
            rhythm.chart.set(CHART);
            rhythm.songMs.set(10_000);
            rhythm.peerHits.set(new Map([['peer-a', [{ note: 1, judgement: 'miss' }]]]));
            render();

            expect($('.pip[data-judgement="miss"]')).not.toBeNull();
            expect(live()).toBe(said);
            expect(rowSummaries()).toEqual(summaries);
        });
    });

    describe('play is untouched by the board', () => {
        it('lanes still answer the keyboard, WASD and the pointer', () => {
            dancing([SELF(), row('peer-a'), row('peer-b')]);

            press({ key: 'ArrowLeft', code: 'ArrowLeft' });
            press({ key: 'd', code: 'KeyD' });
            $('.receptor[data-lane="down"]')!.dispatchEvent(new Event('pointerdown'));
            expect(rhythm.press.mock.calls.map(([lane]) => lane)).toEqual(['left', 'right', 'down']);
        });

        it('the topbar Leave still quits mid-song', () => {
            dancing([SELF(), row('peer-a')]);
            $<HTMLButtonElement>('.topbar .leave')!.click();
            expect(rhythm.quit).toHaveBeenCalledTimes(1);
        });
    });
});

describe('dance-party helpers', () => {
    it('orders ours first, then by peer id — never by score or name', () => {
        const rows = [
            row('peer-c', { score: 9_999, name: 'Aaa' }),
            row('peer-a', { score: 1 }),
            row('self', { self: true }),
            row('peer-b', { score: 50, name: 'Zzz' }),
        ];
        expect(orderPartyRows(rows).map(r => r.peerId)).toEqual(['self', 'peer-a', 'peer-b', 'peer-c']);
    });

    it('formats a late join as m:ss, and a join at the top as none', () => {
        expect(lateJoinTime(0)).toBeNull();
        expect(lateJoinTime(-2_000)).toBeNull();
        expect(lateJoinTime(999)).toBeNull();
        expect(lateJoinTime(32_400)).toBe('0:32');
        expect(lateJoinTime(65_000)).toBe('1:05');
    });

    it('coarsens every sync status to what a player is told', () => {
        expect(syncNotice({ kind: 'synced', role: 'participant', driftMs: 30 })).toBe('synced');
        expect(syncNotice({ kind: 'synced', role: 'coordinator', driftMs: -4 })).toBe('synced');
        expect(syncNotice({ kind: 'synced', role: 'alone', driftMs: 0 })).toBe('alone');
        for (const reason of ['chart', 'fingerprint', 'rules', 'duration'] as const) {
            expect(syncNotice({ kind: 'refused', reason })).toBe('refused-chart');
        }
        expect(syncNotice({ kind: 'refused', reason: 'clock' })).toBe('refused-clock');
        expect(syncNotice({ kind: 'refused', reason: 'too-late' })).toBe('refused-late');
        expect(syncNotice({ kind: 'settled', runId: 'x' })).toBe('settled');
        expect(syncNotice({ kind: 'stalled' })).toBe('stalled');
    });
});
