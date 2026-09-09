import { TestBed } from '@angular/core/testing';
import { FeatureGateService } from './feature-gate.service';
import { SaveService } from '../save/save.service';
import { StoryStateService } from '../story/story-state.service';
import { ProgressService } from '../progress/progress.service';
import { RANK_TIERS } from '../../../shared/config/rank.config';

/** Minimal save-state stub the snapshot builder reads. */
interface FakeSave {
    beats: Record<string, boolean>;
    rankPoints: number;
    clearedIds: string[];
}

function configure(state: FakeSave): {
    service: FeatureGateService;
    markedBeats: string[];
} {
    const markedBeats: string[] = [];
    TestBed.configureTestingModule({
        providers: [
            {
                provide: SaveService,
                useValue: {
                    getProfile: async () => ({
                        rankPoints: state.rankPoints,
                        story: { beats: state.beats, choices: {}, witnessed: {} },
                    }),
                },
            },
            {
                provide: StoryStateService,
                useValue: {
                    markBeat: async (beat: string) => {
                        markedBeats.push(beat);
                        state.beats[`spine.${beat}`] = true;
                    },
                },
            },
            {
                provide: ProgressService,
                useValue: {
                    whenLoaded: async () => {},
                    isCleared: (id: string) => state.clearedIds.includes(id),
                },
            },
        ],
    });
    return { service: TestBed.inject(FeatureGateService), markedBeats };
}

const rpFor = (tier: number) => RANK_TIERS.find(t => t.tier === tier)!.rpNeeded;

describe('FeatureGateService', () => {
    it('a fresh save has forgotten everything', async () => {
        const { service, markedBeats } = configure({
            beats: {},
            rankPoints: 0,
            clearedIds: [],
        });
        const states = await service.refresh();
        expect(Object.values(states).every(v => v === false)).toBe(true);
        expect(markedBeats).toEqual([]);
        expect(await service.isRemembered('pond')).toBe(false);
    });

    it('an anchor coming true remembers the feature and marks its beat', async () => {
        const { service, markedBeats } = configure({
            beats: { 'spine.square.charter': true },
            rankPoints: 0,
            clearedIds: ['frosty-forest'],
        });
        expect(await service.isRemembered('pond')).toBe(true);
        expect(markedBeats).toContain('square.pond');
        // The signal mirrors the evaluation
        expect(service.remembered()['pond']).toBe(true);
        expect(service.remembered()['dojo']).toBe(false);
    });

    it('the slow path opens the same door without the anchor', async () => {
        const { service } = configure({
            beats: {},
            rankPoints: rpFor(3),
            clearedIds: [],
        });
        // pond's slow path is Silver rank — no charter, nothing cleared
        expect(await service.isRemembered('pond')).toBe(true);
    });

    it('GRANDFATHERING: a set beat keeps the feature remembered when its gate is false', async () => {
        // The beat exists but nothing that could open the gate does:
        // no charter, rank 1, nothing cleared.
        const { service, markedBeats } = configure({
            beats: { 'spine.square.pond': true },
            rankPoints: 0,
            clearedIds: [],
        });
        expect(await service.isRemembered('pond')).toBe(true);
        // No re-marking: the beat was already there
        expect(markedBeats).toEqual([]);
        // And the gate really would be false — its siblings stay forgotten
        expect(await service.isRemembered('yard')).toBe(false);
    });

    it('snapshot() returns one row per registry feature, in order', async () => {
        const { service } = configure({
            beats: { 'spine.act1.guild-induction': true },
            rankPoints: 0,
            clearedIds: [],
        });
        const rows = await service.snapshot();
        expect(rows.map(r => r.def.id)).toEqual([
            'chat',
            'pond',
            'yard',
            'dojo',
            'plot',
            'post',
        ]);
        // chat unlocks straight off guild induction
        expect(rows.find(r => r.def.id === 'chat')!.remembered).toBe(true);
        expect(rows.find(r => r.def.id === 'post')!.remembered).toBe(false);
    });
});
