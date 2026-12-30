import { TestBed } from '@angular/core/testing';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RHYTHM } from '../config/rhythm.config';
import {
    setVirtualButton,
    setVirtualPadEnabled,
} from '../../../shared/lib/input/virtual-pad';
import { hearVisits } from '../../../../testing/heard-visits';
import { MusicService } from '../../../core/services/music/music.service';
import { SaveService } from '../../../core/services/save/save.service';
import { RhythmService } from './rhythm.service';

/**
 * Leaving a run, which a phone could not do at all (owner, 2026-09-21: *"On
 * mobile, I couldn't leave the rhythm game until it was over"*).
 *
 * The rules live in `RhythmMachine` and are specced there; this file is about
 * the ONE thing only the service can get wrong — paying for a run that was
 * walked out of, exactly once, however many times the way out is taken. Two
 * quits on one run is not a hypothetical: START is edge-detected per frame and
 * the Leave control can be tapped in the same frame the last note retires.
 *
 * The clock is driven by hand (`stopLoop` + `_songMs`) rather than by
 * `requestAnimationFrame`: a run is judged against wall/audio time, and a spec
 * that waited 2.6 seconds of lead-in for a note at 200ms would be asserting on
 * the runner's spare cycles. See the turn-pacing note in CLAUDE.md.
 */
interface RhythmSeams {
    stopLoop(): void;
    tick(): void;
    readonly _songMs: { set(value: number): void };
}

/** One note, 200ms in, so a single press can earn a full combo. */
const CHART = {
    version: 1,
    id: 'spec-chart',
    track: 'custom/spec-chart',
    title: 'Spec Chart',
    durationSec: 2,
    notes: [{ t: 0.2, lane: 'down', strength: 1 }],
};

/** What one perfect note on a one-note chart is worth. */
const ONE_PERFECT = RHYTHM.payout.perfect + RHYTHM.payout.fullComboBonus;

describe('RhythmService: leaving a run (doc 26 §10.4)', () => {
    let service: RhythmService;
    let seams: RhythmSeams;
    let hears: ReturnType<typeof hearVisits>;
    const earnMoney = vi.fn(async () => undefined);
    const stop = vi.fn(async () => undefined);
    const play = vi.fn();

    beforeEach(async () => {
        earnMoney.mockClear();
        hears = hearVisits();
        stop.mockClear();
        play.mockClear();
        setVirtualPadEnabled(false);
        vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => CHART }));

        TestBed.configureTestingModule({
            providers: [
                { provide: SaveService, useValue: { earnMoney } },
                hears.provider,
                {
                    provide: MusicService,
                    useValue: {
                        play,
                        stop,
                        current: () => null,
                        positionMs: () => null,
                        prepareSynced: async () => 'ready',
                        startSynced: async () => 'playing',
                    },
                },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
            ],
        });
        service = TestBed.inject(RhythmService);
        seams = service as unknown as RhythmSeams;

        await service.start(CHART.id);
        // The loop is the clock; from here the spec is.
        seams.stopLoop();
    });

    afterEach(() => {
        service.close();
        setVirtualPadEnabled(false);
        vi.unstubAllGlobals();
    });

    /** Play the chart's one note dead on, so there is money to pay out. */
    function hitTheNote(): void {
        seams._songMs.set(200);
        service.press('down');
    }

    it('pays for the notes played, and only for them', async () => {
        hitTheNote();
        await service.quit();

        expect(service.phase()).toBe('results');
        expect(service.result()?.money).toBe(ONE_PERFECT);
        expect(earnMoney).toHaveBeenCalledTimes(1);
        expect(earnMoney).toHaveBeenCalledWith(ONE_PERFECT);
    });

    it('pays once when two quits land on the same frame', async () => {
        hitTheNote();
        // Ⓑ… START tapped twice, or Leave tapped as the song ends: both calls
        // are made before either has awaited anything.
        await Promise.all([service.quit(), service.quit()]);

        expect(earnMoney).toHaveBeenCalledTimes(1);
        expect(service.result()?.money).toBe(ONE_PERFECT);
    });

    it('pays once, and keeps the results, when quit is called twice in a row', async () => {
        hitTheNote();
        await service.quit();
        await service.quit();

        expect(earnMoney).toHaveBeenCalledTimes(1);
        // The second call must NOT fall through to `close()`: a player who
        // double-tapped the way out still earned a results panel.
        expect(service.phase()).toBe('results');
        expect(service.result()?.money).toBe(ONE_PERFECT);
    });

    it('hands the room back its own ambience on the way out', async () => {
        hitTheNote();
        await service.quit();

        expect(stop).toHaveBeenCalled();
    });

    it('walks out of an untouched song without touching the save', async () => {
        await service.quit();

        expect(service.phase()).toBe('results');
        expect(service.result()?.money).toBe(0);
        expect(earnMoney).not.toHaveBeenCalled();
    });

    it('closes the results panel, which quit deliberately does not', async () => {
        hitTheNote();
        await service.quit();
        expect(service.phase()).toBe('results');

        // The panel's own Leave button, and Escape on it: dismissing results is
        // `close()`'s job, which is why `quit()` can afford to be a no-op there.
        service.close();

        expect(service.phase()).toBe('idle');
        expect(service.active()).toBe(false);
    });

    it('a song danced alone and left early is one visit left, paid as before', async () => {
        hitTheNote();
        await service.abandon();
        service.closeDiscovery();
        service.closeDiscovery();
        expect(hears.heard).toEqual([{ game: 'rhythm', end: 'left', rounds: 0, players: 1 }]);
        expect(earnMoney).toHaveBeenCalledExactlyOnceWith(ONE_PERFECT);
    });

    it('settles and closes when the room itself goes away', async () => {
        hitTheNote();
        await service.abandon();

        expect(earnMoney).toHaveBeenCalledTimes(1);
        // No panel left floating over whatever scene replaced the club.
        expect(service.phase()).toBe('idle');
    });

    describe('the pad’s way out', () => {
        it('leaves the run on START, through the same quit', async () => {
            hitTheNote();
            setVirtualPadEnabled(true);
            setVirtualButton(LibGamepadButton.START, true);

            seams.tick();
            await flushMicrotasks();

            expect(service.phase()).toBe('results');
            expect(earnMoney).toHaveBeenCalledTimes(1);
        });

        it('leaves the run on SELECT too', async () => {
            setVirtualPadEnabled(true);
            setVirtualButton(LibGamepadButton.SELECT, true);

            seams.tick();
            await flushMicrotasks();

            expect(service.phase()).toBe('results');
        });

        it('is an EDGE: a held START leaves once, not every frame', async () => {
            setVirtualPadEnabled(true);
            setVirtualButton(LibGamepadButton.START, true);

            seams.tick();
            await flushMicrotasks();
            // Still held. The run is over; a second settle must not happen and
            // the results must survive the rest of the hold.
            seams.tick();
            await flushMicrotasks();

            expect(service.phase()).toBe('results');
            expect(stop).toHaveBeenCalledTimes(1);
        });

        it('does not leave on a START still held from whatever launched the run', async () => {
            service.close();
            setVirtualPadEnabled(true);
            setVirtualButton(LibGamepadButton.START, true);
            // The station's own press, still down when the chart finishes
            // loading: `start()` re-arms the edge rather than inheriting it.
            await service.start(CHART.id);
            seams.stopLoop();

            seams.tick();
            await flushMicrotasks();

            expect(service.running()).toBe(true);
        });

        it('leaves the lanes alone — every face button is an ARROW here', async () => {
            for (const button of [
                LibGamepadButton.A,
                LibGamepadButton.B,
                LibGamepadButton.X,
                LibGamepadButton.Y,
            ]) {
                setVirtualPadEnabled(true);
                setVirtualButton(button, true);

                seams.tick();
                await flushMicrotasks();

                expect(service.running()).toBe(true);
                setVirtualButton(button, false);
            }
        });
    });
});

/** Let a `void`ed quit() finish settling before the assertions read it. */
async function flushMicrotasks(): Promise<void> {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
}
