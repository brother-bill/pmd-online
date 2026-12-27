import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { RHYTHM } from '../config/rhythm.config';
import { AudioGraphService } from '../../../core/services/audio-graph/audio-graph.service';
import { MusicService } from '../../../core/services/music/music.service';
import type { SyncedHealth, SyncedPlayResult } from '../../../core/services/music/music.service';
import { SaveService } from '../../../core/services/save/save.service';
import { RHYTHM_CLOCK } from './rhythm-transport';
import { RhythmService } from './rhythm.service';

/**
 * The solo song clock (doc 72 section 4): it follows the music once the music
 * is really playing, and it never freezes the song when the music says it
 * is playing but does not move (no audio device, a fetch that never lands, a
 * stall), which is what a headless browser does with a CDN track.
 */
interface Seams {
    stopLoop(): void;
    tick(): void;
}

const CHART = {
    version: 1,
    id: 'clock-chart',
    track: 'custom/clock-chart',
    title: 'Clock Chart',
    durationSec: 30,
    notes: [{ t: 20, lane: 'down', strength: 1 }],
};
const GRACE = BALANCE.stadiumClock.audioStartGraceMs;

describe('RhythmService: the solo song clock', () => {
    let service: RhythmService;
    let seams: Seams;
    let now = 0;
    let element: number | null = null;
    let current: string | null = null;
    let health: SyncedHealth = 'playing';
    const seekSynced = vi.fn<(positionMs: () => number) => Promise<SyncedPlayResult>>(async () => 'playing');

    beforeEach(async () => {
        now = 10_000;
        element = null;
        current = null;
        health = 'playing';
        seekSynced.mockReset().mockResolvedValue('playing');
        vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => CHART }));
        TestBed.configureTestingModule({
            providers: [
                { provide: SaveService, useValue: { earnMoney: async () => undefined } },
                {
                    provide: MusicService,
                    useValue: {
                        play: () => undefined,
                        stop: async () => undefined,
                        current: () => current,
                        positionMs: () => element,
                        prepareSynced: async () => 'ready',
                        startSynced: async (track: string) => {
                            current = track;
                            element = 0;
                            return 'playing';
                        },
                        seekSynced,
                        syncedHealth: () => health,
                    },
                },
                { provide: AudioGraphService, useValue: { outputLatencyMs: () => 0, contextTimeMs: () => null } },
                {
                    provide: RHYTHM_CLOCK,
                    useValue: {
                        now: () => now,
                        setTimeout: () => 0,
                        clearTimeout: () => undefined,
                        id: () => 'id',
                    },
                },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
            ],
        });
        service = TestBed.inject(RhythmService);
        seams = service as unknown as Seams;
        await service.start(CHART.id);
        seams.stopLoop();
    });

    afterEach(() => {
        service.close();
        vi.unstubAllGlobals();
    });

    /** Move the fake clock to `ms` of song time (0 = the end of the count-in) and run a frame. */
    async function frameAt(songMs: number): Promise<number> {
        now = 10_000 + RHYTHM.leadInMs + songMs;
        seams.tick();
        await Promise.resolve();
        await Promise.resolve();
        return service.songMs();
    }

    it('follows the music once it is playing', async () => {
        await frameAt(0);
        for (const t of [16, 33, 50, 66, 83, 100]) {
            element = t;
            await frameAt(t);
        }
        element = 2_000;
        expect(await frameAt(2_000)).toBeCloseTo(2_000, 0);
    });

    it('does not freeze when the music says playing but never moves', async () => {
        await frameAt(0);
        // The element sits at 0 for the whole grace: the notes wait with it.
        expect(await frameAt(GRACE - 100)).toBeLessThanOrEqual(1);
        // Past the grace the wall clock takes over, from where the song stood.
        await frameAt(GRACE + 50);
        expect(await frameAt(GRACE + 1_050)).toBeCloseTo(1_000, -1);
        expect(await frameAt(GRACE + 5_050)).toBeCloseTo(5_000, -1);
    });

    it('brings music that recovers back to the run, and follows it again', async () => {
        await frameAt(0);
        await frameAt(GRACE + 50);
        expect(await frameAt(GRACE + 1_050)).toBeCloseTo(1_000, -1);
        // The music starts moving: it is seeked to where the run is.
        element = 300;
        await frameAt(GRACE + 1_100);
        expect(seekSynced).toHaveBeenCalledTimes(1);
        // The mock seek lands where the run is; the clock follows the element again.
        element = 1_200;
        expect(await frameAt(GRACE + 1_250)).toBeCloseTo(1_200, -1);
    });

    /** Into the song, then `awayMs` on a hidden page: the music paused under the run, and no frame ran. */
    async function awayFor(awayMs: number): Promise<number> {
        await frameAt(0);
        element = 16;
        await frameAt(16);
        element = 2_000;
        await frameAt(2_000);
        health = 'paused';
        element = null;
        return frameAt(2_000 + awayMs);
    }

    it('goes on from where the clock says after a while in the background, and takes the music there', async () => {
        expect(await awayFor(5_000)).toBeCloseTo(7_000, -1);

        expect(seekSynced).toHaveBeenCalledTimes(1);
        expect(seekSynced.mock.calls[0][0]()).toBeCloseTo(7_000, -1);
        health = 'playing';
        element = 7_050;
        expect(await frameAt(7_050)).toBeCloseTo(7_050, -1);
        element = 7_100;
        expect(await frameAt(7_100)).toBeCloseTo(7_100, -1);
        expect(seekSynced).toHaveBeenCalledTimes(1);
    });

    it('runs on in silence when the browser refuses the music, and asks again on the next press', async () => {
        seekSynced.mockResolvedValue('blocked');
        await awayFor(5_000);
        expect(await frameAt(7_500)).toBeCloseTo(7_500, -1);
        expect(await frameAt(8_000)).toBeCloseTo(8_000, -1);
        // Not every frame: a refusal waits for a gesture.
        expect(seekSynced).toHaveBeenCalledTimes(1);

        seekSynced.mockResolvedValue('playing');
        service.press('left');
        expect(seekSynced).toHaveBeenCalledTimes(2);
    });
});
