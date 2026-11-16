import { TestBed } from '@angular/core/testing';
import { FeatureGateService } from './feature-gate.service';
import { SaveService } from '../../../core/services/save/save.service';
import { StoryStateService } from '../../../core/services/story/story-state.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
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
    saveWrites: string[];
} {
    const markedBeats: string[] = [];
    /** Every write the service attempts through the save layer, by method. */
    const saveWrites: string[] = [];
    TestBed.configureTestingModule({
        providers: [
            {
                provide: SaveService,
                useValue: {
                    getProfile: async () => ({
                        rankPoints: state.rankPoints,
                        story: { beats: state.beats, choices: {}, witnessed: {} },
                    }),
                    updateProfile: async () => void saveWrites.push('updateProfile'),
                    setStoryFlag: async () => void saveWrites.push('setStoryFlag'),
                    updateHome: async () => void saveWrites.push('updateHome'),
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
                    // Signals, as the real service exposes them: the shared
                    // snapshot builder (doc 21 §2.1) reads the SETS now, not
                    // a per-dungeon predicate over the whole registry.
                    clearedIds: () => new Set(state.clearedIds),
                    arrivedRegionIds: () => new Set<string>(),
                },
            },
        ],
    });
    return { service: TestBed.inject(FeatureGateService), markedBeats, saveWrites };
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

    it('an anchor coming true remembers the feature WITHOUT marking its beat', async () => {
        const { service, markedBeats } = configure({
            beats: { 'spine.act1.first-graypatch': true },
            rankPoints: 0,
            clearedIds: ['tiny-woods'],
        });
        expect(await service.isRemembered('pond')).toBe(true);
        // The beat stays the unlock scene's to write — stamping it here is
        // what disarmed Whiscash's scene (audit 2026-09-11 §F2)
        expect(markedBeats).toEqual([]);
        // The signal mirrors the evaluation
        expect(service.remembered()['pond']).toBe(true);
        expect(service.remembered()['dojo']).toBe(false);
    });

    it('the slow path opens the same door without the anchor', async () => {
        const { service } = configure({
            beats: {},
            rankPoints: rpFor(2),
            clearedIds: [],
        });
        // pond's slow path is Bronze rank — no story beat, nothing cleared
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
        // The beat is read, never re-written
        expect(markedBeats).toEqual([]);
        // And the gate really would be false — its siblings stay forgotten
        expect(await service.isRemembered('yard')).toBe(false);
    });

    it('REGRESSION: evaluating is a pure read — every gate open, nothing written', async () => {
        // The state that used to be maximally destructive: the charter plus
        // Gold rank plus every anchor dungeon, so all six rows evaluate true
        // on the very first refresh and all six beats look "newly satisfied".
        const beats = {
            'spine.square.charter': true,
            'spine.act1.guild-induction': true,
            'spine.act1.first-graypatch': true,
            'spine.act1.lugia': true,
            // The old well (doc 68 A2-5d) is remembered from Jirachi's day 7
            'spine.act2.jirachi-day-7': true,
        };
        const { service, markedBeats, saveWrites } = configure({
            beats,
            rankPoints: rpFor(4),
            clearedIds: [
                'tiny-woods',
                'frosty-forest',
                'mt-thunder',
                'mt-blaze',
                'western-cave',
                'buried-relic',
            ],
        });
        const before = JSON.stringify(beats);

        const states = await service.refresh();
        expect(Object.values(states).every(v => v === true)).toBe(true);

        // `square.plot` marked here is Persian's grant cutscene never
        // playing, and a home ladder stuck at ownedTier -1 forever
        // (audit 2026-09-11 §F1) — the read must not write.
        expect(markedBeats).toEqual([]);
        expect(saveWrites).toEqual([]);
        expect(JSON.stringify(beats)).toBe(before);

        // ...and it stays a read on every later pass, not just the first
        await service.refresh();
        await service.snapshot();
        await service.isRemembered('plot');
        expect(markedBeats).toEqual([]);
        expect(saveWrites).toEqual([]);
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
            'restaurant',
        ]);
        // chat unlocks straight off guild induction
        expect(rows.find(r => r.def.id === 'chat')!.remembered).toBe(true);
        expect(rows.find(r => r.def.id === 'post')!.remembered).toBe(false);
    });
});
