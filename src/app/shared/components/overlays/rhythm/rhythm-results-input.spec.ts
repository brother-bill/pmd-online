import { computed, signal } from '@angular/core';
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
import { RhythmService } from '../../../../core/services/rhythm/rhythm.service';
import type { RhythmResult } from '../../../lib/minigames/rhythm/rhythm-scoring';
import { RhythmOverlayComponent } from './rhythm-overlay.component';

/**
 * The Stadium's "How you danced" panel, from a controller (owner playtest
 * 2026-09-22: Again/Leave could only be reached with a mouse).
 *
 * The panel is a MENU, and the app has exactly one bridge from a pad button to
 * DOM focus — `DialogService`. It drives the top CDK pane, or a panel that has
 * said `claimInput`; this overlay is mounted inline on the canvas overlay
 * (`base-ui-overlay.component.html`) and so is neither until it claims. That
 * is the whole bug and the whole fix, which is why this spec drives the REAL
 * `DialogService` over a fake pad rather than asserting that `claimInput` was
 * called: "the claim was made" and "Ⓐ presses the button" were two different
 * facts here, and only the second one is the ticket.
 *
 * The action names are the service's own (`pmdDialog*`, namespaced per doc
 * 10's two input worlds); emitting them is what `LibGamepadService`'s poll
 * loop does when a button goes down.
 */

const PAD = {
    LEFT: 'pmdDialogLeft',
    RIGHT: 'pmdDialogRight',
    CONFIRM: 'pmdDialogConfirm',
    CANCEL: 'pmdDialogCancel',
} as const;

const RESULT: RhythmResult = {
    chartId: 'spec-chart',
    tally: { perfect: 8, great: 2, good: 1, miss: 1, stray: 0, skipped: 0 },
    score: 1234,
    maxCombo: 10,
    accuracy: 0.86,
    grade: 'a',
    fullCombo: false,
    money: 120,
    noteCount: 12,
};

const RUN: RhythmActiveRun = {
    runId: 'run-1',
    chartId: 'spec-chart',
    durationMs: 60_000,
    coordinatorId: 'peer-a',
    generation: 0,
    role: 'participant',
    joinPositionMs: 0,
    ended: false,
};

function row(peerId: string, over: Partial<RhythmParticipantRow> = {}): RhythmParticipantRow {
    return {
        peerId,
        self: peerId === 'self-id',
        name: peerId,
        status: 'finished',
        score: 100,
        combo: 0,
        maxCombo: 4,
        judged: 12,
        accountable: 12,
        joinPositionMs: 0,
        ...over,
    };
}

/**
 * Enough of `RhythmService` for the overlay to draw: every signal the template
 * reads, and the commands its buttons call. The real one owns a clock, a
 * chart fetch, the music and a payout — none of which this spec is about, and
 * all of which would make "press Ⓑ" a two-second test.
 */
function fakeRhythm() {
    const phase = signal<'idle' | 'loading' | 'leadIn' | 'playing' | 'results' | 'error'>(
        'idle',
    );
    const result = signal<RhythmResult | null>(null);
    const close = vi.fn(() => {
        phase.set('idle');
        result.set(null);
    });
    return {
        phase,
        result,
        close,
        chart: signal<{ id: string } | null>(null),
        notes: signal([]),
        songMs: signal(0),
        /** In a stub the drawn clock is the clock (`RhythmService.drawMs`). */
        get drawMs() {
            return this.songMs;
        },
        snapshot: signal(null),
        message: signal(''),
        syncStatus: signal({ kind: 'off' }),
        activeRun: signal<RhythmActiveRun | null>(null),
        resultRunId: signal<string | null>(null),
        participants: signal<readonly RhythmParticipantRow[]>([]),
        /** Others on the club floor — what decides Again's lobby. */
        floorCompany: vi.fn(() => 0),
        peerHits: signal(new Map()),
        isPartyMate: () => true,
        nudge: () => null,
        padNudge: () => null,
        sendNudge: () => false,
        nudgeWaitMs: () => 0,
        lobby: signal(null),
        roomRun: signal(null),
        chartId: signal('stadium-rave'),
        retryAudio: vi.fn(),
        active: computed(() => phase() !== 'idle'),
        running: computed(() => phase() === 'leadIn' || phase() === 'playing'),
        start: vi.fn(async () => phase.set('leadIn')),
        openLobby: vi.fn(async () => undefined),
        quit: vi.fn(async () => undefined),
        press: vi.fn(),
    };
}

/**
 * jsdom pins `offsetParent` to null on every element, and the roving walk
 * filters its ring by exactly that (`focusablesIn` — a control with no offset
 * parent is hidden). Left alone the panel looks to the real service like it
 * has no controls at all and the walk below would pass vacuously. Restored
 * per test: a prototype patch is worker-wide, and specs share workers.
 */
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

describe('the Stadium results panel is reachable with a controller', () => {
    const rhythm = fakeRhythm();
    /**
     * One pad per test. `DialogService` is app-wide and never unsubscribes, so
     * a shared stream would also be feeding every PREVIOUS test's service —
     * which is only harmless while they all happen to be holding no claim.
     */
    let buttons = new Subject<{ action: string; type: 'down' | 'up' }>();

    function padDown(action: string): void {
        buttons.next({ action, type: 'down' });
    }

    function mount() {
        buttons = new Subject();
        TestBed.configureTestingModule({
            providers: [
                { provide: RhythmService, useValue: rhythm as unknown as RhythmService },
                {
                    provide: InputDeviceService,
                    useValue: { choose: (keyboard: string) => keyboard, device: () => 'gamepad' },
                },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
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
        // Instantiated here so its document listener and its pad subscription
        // are live before the panel renders — the app injects it app-wide.
        TestBed.inject(DialogService);
        const fixture = TestBed.createComponent(RhythmOverlayComponent);
        fixture.detectChanges();
        return fixture;
    }

    /** Show the results panel and let the claim effect run. */
    function showResults(fixture: ReturnType<typeof mount>): void {
        rhythm.phase.set('results');
        rhythm.result.set(RESULT);
        fixture.detectChanges();
        fixture.detectChanges();
    }

    const controls = (): HTMLButtonElement[] =>
        Array.from(document.querySelectorAll<HTMLButtonElement>('.results .controls button'));

    let restoreVisibility: () => void = () => undefined;

    beforeEach(() => {
        restoreVisibility = makeElementsVisible();
    });

    afterEach(() => {
        restoreVisibility();
        rhythm.phase.set('idle');
        rhythm.result.set(null);
        rhythm.chart.set(null);
        rhythm.activeRun.set(null);
        rhythm.resultRunId.set(null);
        rhythm.participants.set([]);
        rhythm.floorCompany.mockReset();
        rhythm.floorCompany.mockReturnValue(0);
        rhythm.close.mockClear();
        rhythm.start.mockClear();
        rhythm.openLobby.mockClear();
        TestBed.resetTestingModule();
    });

    it('focuses Again as the panel appears, walks to Leave and activates it with Ⓐ', () => {
        const fixture = mount();
        showResults(fixture);

        const [again, leave] = controls();
        expect(again, fixture.nativeElement.innerHTML).toBeTruthy();
        expect(document.activeElement).toBe(again);

        padDown(PAD.RIGHT);
        expect(document.activeElement).toBe(leave);
        padDown(PAD.LEFT);
        expect(document.activeElement).toBe(again);

        padDown(PAD.RIGHT);
        padDown(PAD.CONFIRM);
        expect(rhythm.close).toHaveBeenCalledTimes(1);
        fixture.destroy();
    });

    it('walks on the arrow keys too, and Enter is the button doing its own job', () => {
        const fixture = mount();
        showResults(fixture);
        const [again, leave] = controls();

        again.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        expect(document.activeElement).toBe(leave);
        leave.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        expect(document.activeElement).toBe(again);
        fixture.destroy();
    });

    it('leaves on Ⓑ — the cancel button is the Leave button', () => {
        const fixture = mount();
        showResults(fixture);

        padDown(PAD.CANCEL);
        expect(rhythm.close).toHaveBeenCalledTimes(1);
        fixture.destroy();
    });

    it('releases the claim when the panel goes, so Ⓑ stops meaning Leave', () => {
        const fixture = mount();
        showResults(fixture);
        expect(controls()).toHaveLength(2);

        // However the panel went — a button, Escape, or the club tearing
        // itself down — the claim goes with the element.
        padDown(PAD.CANCEL);
        fixture.detectChanges();
        expect(controls()).toHaveLength(0);
        expect(rhythm.close).toHaveBeenCalledTimes(1);

        padDown(PAD.CANCEL);
        padDown(PAD.CONFIRM);
        expect(rhythm.close).toHaveBeenCalledTimes(1);
        fixture.destroy();
    });

    it('claims again on a second run: Again re-focuses when the panel comes back', () => {
        const fixture = mount();
        showResults(fixture);
        padDown(PAD.CANCEL);
        fixture.detectChanges();

        showResults(fixture);
        expect(document.activeElement).toBe(controls()[0]);
        padDown(PAD.CANCEL);
        expect(rhythm.close).toHaveBeenCalledTimes(2);
        fixture.destroy();
    });

    it('does not hold the claim past its own teardown', () => {
        const fixture = mount();
        showResults(fixture);
        fixture.destroy();

        // A claim nobody released would swallow every B press in the app.
        padDown(PAD.CANCEL);
        expect(rhythm.close).toHaveBeenCalledTimes(0);
    });

    describe('Again', () => {
        it('starts the same song at once with nobody else on the floor', async () => {
            const fixture = mount();
            rhythm.chart.set({ id: 'spec-chart' });
            showResults(fixture);

            padDown(PAD.CONFIRM);
            await fixture.whenStable();
            expect(rhythm.start).toHaveBeenCalledWith('spec-chart');
            expect(rhythm.openLobby).not.toHaveBeenCalled();
            fixture.destroy();
        });

        it('reopens the lobby on the same chart when others are still in the club', async () => {
            rhythm.floorCompany.mockReturnValue(2);
            const fixture = mount();
            rhythm.chart.set({ id: 'spec-chart' });
            showResults(fixture);

            padDown(PAD.CONFIRM);
            await fixture.whenStable();
            expect(rhythm.openLobby).toHaveBeenCalledWith('spec-chart');
            expect(rhythm.start).not.toHaveBeenCalled();
            fixture.destroy();
        });
    });

    it("keeps the walk Again → Leave with a shared run's standings on the panel", () => {
        const fixture = mount();
        rhythm.activeRun.set(RUN);
        rhythm.resultRunId.set('run-1');
        rhythm.participants.set([
            row('self-id', { score: 50 }),
            row('peer-a', { status: 'playing', score: 10 }),
        ]);
        showResults(fixture);
        expect(document.querySelector('.results app-rhythm-standings table')).not.toBeNull();

        const [again, leave] = controls();
        expect(document.activeElement).toBe(again);
        // A dancer still going overtakes us: the table reorders, focus does not move.
        rhythm.participants.set([
            row('self-id', { score: 50 }),
            row('peer-a', { status: 'playing', score: 900 }),
        ]);
        fixture.detectChanges();
        expect(document.activeElement).toBe(again);

        // The table adds nothing to the walk: Again, Leave, and round again.
        padDown(PAD.RIGHT);
        expect(document.activeElement).toBe(leave);
        padDown(PAD.RIGHT);
        expect(document.activeElement).toBe(again);
        padDown(PAD.CANCEL);
        expect(rhythm.close).toHaveBeenCalledTimes(1);
        fixture.destroy();
    });
});
