import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { Scenes } from '../../../shared/enums/scenes';
import { StoryStateService } from '../../story/services/story-state.service';
import { FeatureGateService } from './feature-gate.service';
import { TownTravelService } from './town-travel.service';

function configure(opts: { beats?: readonly string[]; features?: readonly string[]; failBeats?: boolean } = {}) {
    const hasBeat = vi.fn(async (beat: string) => {
        if (opts.failBeats) throw new Error('save unreadable');
        return (opts.beats ?? []).includes(beat);
    });
    const isRemembered = vi.fn(async (id: string) => (opts.features ?? []).includes(id));
    TestBed.configureTestingModule({
        providers: [
            { provide: StoryStateService, useValue: { hasBeat } },
            { provide: FeatureGateService, useValue: { isRemembered } },
        ],
    });
    return TestBed.inject(TownTravelService);
}

describe('TownTravelService', () => {
    it('opens the square, the Guild Grounds, the hall and the Landing from the start, and marks where the player stands', async () => {
        const rows = await configure().rows(Scenes.HubWorld);
        expect(rows.map(row => row.stop.id)).toEqual(['square', 'grounds', 'guild', 'landing']);
        expect(rows.filter(row => row.here).map(row => row.stop.id)).toEqual(['square']);
    });

    it('opens the camp on the west road\'s beat and the café on its town feature', async () => {
        const rows = await configure({ beats: ['square.plot'], features: ['restaurant'] }).rows(Scenes.Plot);
        expect(rows.map(row => row.stop.id)).toEqual(['square', 'camp', 'grounds', 'guild', 'cafe', 'landing']);
        expect(rows.find(row => row.here)?.stop.id).toBe('camp');
    });

    it('shuts a gated stop when the save cannot be read, and never throws', async () => {
        const rows = await configure({ failBeats: true, features: ['restaurant'] }).rows(Scenes.DistrictNorth);
        expect(rows.map(row => row.stop.id)).toEqual(['square', 'grounds', 'guild', 'cafe', 'landing']);
        expect(rows.find(row => row.here)?.stop.id).toBe('grounds');
    });
});
