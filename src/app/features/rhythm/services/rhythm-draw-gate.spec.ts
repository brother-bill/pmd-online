import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AudioGraphService } from '../../../core/services/audio-graph/audio-graph.service';
import { MusicService } from '../../../core/services/music/music.service';
import { SaveService } from '../../../core/services/save/save.service';
import { RhythmEffectsService } from './rhythm-effects.service';
import { RHYTHM_CLOCK } from './rhythm-transport';
import { RhythmService } from './rhythm.service';

/**
 * What a frame DRAWS against what it JUDGES (owner report 2026-11-06: a hot
 * phone). On the low-effects path the highway's notes and its drawn clock
 * are published at most 60 times a second, so a 120 Hz screen redraws them
 * every other frame; the song clock, which presses are judged on, and the
 * notes' misses still move every frame. A desktop draws every frame.
 */
interface Seams {
    stopLoop(): void;
    tick(frameAt?: number): void;
}

const CHART = {
    version: 1,
    id: 'gate-chart',
    track: 'custom/gate-chart',
    title: 'Gate Chart',
    durationSec: 30,
    notes: [{ t: 0.5, lane: 'down', strength: 1 }],
};

describe('RhythmService: the draw gate', () => {
    let service: RhythmService;
    let seams: Seams;
    let now = 0;
    const low = signal(true);

    beforeEach(async () => {
        now = 10_000;
        low.set(true);
        vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => CHART }));
        TestBed.configureTestingModule({
            providers: [
                { provide: SaveService, useValue: { earnMoney: async () => undefined } },
                {
                    provide: MusicService,
                    useValue: {
                        play: () => undefined,
                        stop: async () => undefined,
                        current: () => null,
                        positionMs: () => null,
                        prepareSynced: async () => 'ready',
                        startSynced: async () => 'playing',
                        seekSynced: async () => 'playing',
                    },
                },
                { provide: AudioGraphService, useValue: { outputLatencyMs: () => 0, contextTimeMs: () => null } },
                {
                    provide: RHYTHM_CLOCK,
                    useValue: { now: () => now, setTimeout: () => 0, clearTimeout: () => undefined, id: () => 'id' },
                },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: RhythmEffectsService, useValue: { low } },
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

    /** Twelve frames of a 120 Hz screen, 1.4s into the count-in (the note is falling). */
    function frames120(): { songMs: number[]; drawMs: number[]; progress: number[] } {
        const out = { songMs: [] as number[], drawMs: [] as number[], progress: [] as number[] };
        for (let frame = 0; frame < 12; frame++) {
            now = 11_400 + frame * (1000 / 120);
            seams.tick(now);
            out.songMs.push(service.songMs());
            out.drawMs.push(service.drawMs());
            out.progress.push(service.notes()[0]?.progress ?? -1);
        }
        return out;
    }

    it('on the low-effects path, draws a 120 Hz screen every other frame and keeps the clock every frame', () => {
        const run = frames120();
        expect(new Set(run.songMs).size).toBe(12);
        expect(new Set(run.drawMs).size).toBe(6);
        expect(new Set(run.progress).size).toBe(6);
        // What is drawn is always a reading the clock really gave.
        for (const drawn of run.drawMs) expect(run.songMs).toContain(drawn);
    });

    it('on a desktop, draws every frame', () => {
        low.set(false);
        const run = frames120();
        expect(new Set(run.drawMs).size).toBe(12);
        expect(new Set(run.progress).size).toBe(12);
        expect(run.drawMs).toEqual(run.songMs);
    });

    it('keeps the snapshot signal still on a frame where nothing was judged', () => {
        const before = service.snapshot();
        now = 11_400;
        seams.tick(now);
        now += 16;
        seams.tick(now);
        expect(service.snapshot()).toBe(before);
    });
});
