import { ACT3_CAMPAIGN, ACT3_GATE, ACT3_M6_OPENS, ACT3_MOVEMENTS, ACT3_REQUIRED_CLEARS, LONG_WALK_CLOCK } from './act3.campaign';
import { ACT3_EPILOGUE_CAMPAIGN } from './act3-epilogue.campaign';
import { BUILT_IN_STORY_CAMPAIGNS } from './index';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { STORY_RUNS } from '../../config/story-runs.config';
import { evaluateGate, emptyGateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import {
    clockAllows,
    isBeatBuilt,
    isBeatSatisfied,
    isCampaignActive,
    isCampaignComplete,
    keyScenes,
    playableBeats,
    requiredBeats,
} from '../campaign';
import type { StoryBeatDef, StoryClockReading, StorySnapshot } from '../campaign';

function snapshotWith(
    beats: readonly string[],
    witnessed: readonly string[] = [],
    clock?: StoryClockReading,
    cleared: readonly string[] = [],
): StorySnapshot {
    const clearedCounts = Object.fromEntries(cleared.map(id => [id, 1]));
    return { ...emptyGateSnapshot(), beats: new Set(beats), witnessed: new Set(witnessed), clearedCounts, ...(clock ? { clock } : {}) };
}

/** The act's eight required dungeons, the dragon being Wyvern Hill. */
const EIGHT = ['temporal-tower', 'spacial-rift', 'world-abyss', 'the-nightmare', 'dark-crater', 'hidden-land', 'wyvern-hill', 'vast-ice-mountain'];

const movement = (id: string) => {
    const found = ACT3_MOVEMENTS.find(m => m.id === id);
    if (!found) throw new Error(`no movement ${id}`);
    return found;
};

const beatDef = (id: string): StoryBeatDef => {
    const found = ACT3_CAMPAIGN.beats.find(b => b.id === id);
    if (!found) throw new Error(`no beat ${id}`);
    return found;
};

/**
 * The mid-run story encounters (doc 70 §8.1, A3-5c), built last: the
 * mochi-bound mini-bosses and the dreaming star. Every one is trimmable,
 * never required, and played only at its own floor.
 */
const FLOOR_ENCOUNTER_BEATS = ['act3.corsola-bound', 'act3.star-dreaming', 'act3.wingull-bound', 'act3.pachirisu-bound'];

const M1_DONE = ['act2.complete', 'act2.epilogue.kecleon-dinner', 'act3.square-skips', 'act3.briefing', 'act3.dialga', 'act3.palkia'];

describe('Act 3: Not Chosen. Called. on the registry (doc 70 §1)', () => {
    it('is a built-in campaign gated on Act 2 being complete, and released', () => {
        expect(BUILT_IN_STORY_CAMPAIGNS).toContain(ACT3_CAMPAIGN);
        expect(ACT3_CAMPAIGN.gate).toEqual(ACT3_GATE);
        expect(ACT3_CAMPAIGN.released).not.toBe(false);
        expect(isCampaignActive(ACT3_CAMPAIGN, snapshotWith(['act2.old-well']))).toBe(false);
        expect(isCampaignActive(ACT3_CAMPAIGN, snapshotWith(['act2.complete']))).toBe(true);
    });

    it('declares the eight movements in order, every beat in one of them', () => {
        expect(ACT3_MOVEMENTS.map(m => m.id)).toEqual(['act3.m0', 'act3.m1', 'act3.m2', 'act3.m3', 'act3.m4', 'act3.m5', 'act3.m6', 'act3.m7']);
        const beatIds = ACT3_CAMPAIGN.beats.map(b => b.id);
        const inMovements = ACT3_MOVEMENTS.flatMap(m => m.beats);
        expect([...inMovements].sort()).toEqual([...beatIds].sort());
        expect(new Set(beatIds).size).toBe(beatIds.length);
    });

    it('reuses the inert road-north anchor as A3-7a', () => {
        expect(beatDef('act3.the-road-north').key).toBe(true);
        expect(movement('act3.m7').beats).toContain('act3.the-road-north');
    });

    it('names only dungeons the registry (or a story run) has: 8 required, 3 optional plus the unpicked dragon', () => {
        const known = new Set([...DUNGEON_REGISTRY.map(d => d.id), ...Object.keys(STORY_RUNS)]);
        const required = ACT3_MOVEMENTS.flatMap(m => m.requiredDungeons);
        const optional = ACT3_MOVEMENTS.flatMap(m => m.optionalDungeons);
        const homes = ACT3_CAMPAIGN.beats.flatMap(b => (b.home.kind === 'boss' || b.home.kind === 'floor' ? [b.home.dungeonId] : []));
        expect([...required, ...optional, ...homes].filter(id => !known.has(id))).toEqual([]);
        // Seven listed as required, plus one of the two dragons (the pick).
        expect(required).toHaveLength(7);
        expect(optional.sort()).toEqual(['concealed-ruins', 'far-amp-plains', 'miracle-sea', 'sky-peak-summit', 'wyvern-hill'].sort());
    });

    it('marks the key scenes doc 70 §1 names, and only the refusal is personal', () => {
        expect(keyScenes(ACT3_CAMPAIGN).map(b => b.id).sort()).toEqual(
            [
                'act3.briefing',
                'act3.dialga',
                'act3.palkia',
                'act3.offer',
                'act3.long-walk',
                'act3.empty-post',
                'act3.stash',
                'act3.chime',
                'act3.nib',
                'act3.giratina',
                'act3.grief-talk',
                'act3.darkrai',
                'act3.arceus',
                'act3.the-road-north',
                'act3.charizard-goes',
                'act3.kyurem',
                'act3.map',
            ].sort(),
        );
        expect(ACT3_CAMPAIGN.beats.filter(b => b.personal).map(b => b.id)).toEqual(['act3.offer']);
    });

    it('builds every beat; the mid-run encounters are trimmable, never required, and never pushed', () => {
        expect(ACT3_CAMPAIGN.beats.filter(b => !isBeatBuilt(b)).map(b => b.id)).toEqual([]);
        for (const id of FLOOR_ENCOUNTER_BEATS) {
            expect(beatDef(id).required, id).toBe(false);
            expect(beatDef(id).home.kind, id).toBe('floor');
            expect(beatDef(id).pushAt, id).toEqual([]);
        }
    });

    it('opens the act on the square: the stutter, then the Refrain', () => {
        // The stutter needs only the act card: the Kecleon dinner is optional
        // (a customer's, which outranks it; act2-epilogue.spec.ts).
        const start = snapshotWith(['act2.complete']);
        expect(playableBeats(ACT3_CAMPAIGN, start).map(b => b.id)).toEqual(['act3.square-skips']);
        const dinner = snapshotWith(['act2.complete', 'act2.epilogue.kecleon-dinner']);
        expect(playableBeats(ACT3_CAMPAIGN, dinner).map(b => b.id)).toEqual(['act3.square-skips']);
        const skipped = snapshotWith(['act2.complete', 'act2.epilogue.kecleon-dinner', 'act3.square-skips']);
        expect(playableBeats(ACT3_CAMPAIGN, skipped).map(b => b.id)).toEqual(['act3.briefing']);
    });

    it('opens Movement 1 at the Refrain, Movement 2 at both Keepers, Movement 3 at the Long Walk', () => {
        const refrain = snapshotWith(['act2.complete', 'act2.epilogue.kecleon-dinner', 'act3.square-skips', 'act3.briefing']);
        expect(playableBeats(ACT3_CAMPAIGN, refrain).map(b => b.id).sort()).toEqual(
            // Corsola, mid-run in Spacial Rift (§8.1), opens with the Keepers.
            ['act3.halfturn', 'act3.dialga', 'act3.corsola-bound', 'act3.palkia', 'act3.phione'].sort(),
        );
        expect(playableBeats(ACT3_CAMPAIGN, snapshotWith([...M1_DONE.slice(0, -1)])).map(b => b.id)).not.toContain('act3.offer');
        expect(playableBeats(ACT3_CAMPAIGN, snapshotWith(M1_DONE)).map(b => b.id)).toContain('act3.offer');
        const walked = snapshotWith([...M1_DONE, 'act3.offer', 'act3.long-walk']);
        expect(playableBeats(ACT3_CAMPAIGN, walked).map(b => b.id)).toContain('act3.empty-post');
        const stash = snapshotWith([...M1_DONE, 'act3.offer', 'act3.long-walk', 'act3.empty-post', 'act3.stash']);
        // The stash opens Movement 4 (Giratina, Regigigas) beside Movement 5
        // (the Long Walk's), whose floor encounters wait at their floors.
        expect(playableBeats(ACT3_CAMPAIGN, stash).map(b => b.id).sort()).toEqual(
            [
                'act3.chime', 'act3.soul-dew', 'act3.halfturn', 'act3.phione', 'act3.giratina', 'act3.regigigas', 'act3.cresselia', 'act3.darkrai',
                'act3.corsola-bound', 'act3.star-dreaming', 'act3.wingull-bound', 'act3.pachirisu-bound',
            ].sort(),
        );
        const chime = snapshotWith([...M1_DONE, 'act3.offer', 'act3.long-walk', 'act3.empty-post', 'act3.stash', 'act3.chime']);
        expect(playableBeats(ACT3_CAMPAIGN, chime).map(b => b.id)).toContain('act3.nib');
    });

    it('opens Movement 6 only when Movements 4 and 5 are both done', () => {
        const m4 = ['act3.giratina', 'act3.grief-talk'];
        expect(evaluateGate(ACT3_M6_OPENS, snapshotWith(m4))).toBe(false);
        expect(evaluateGate(ACT3_M6_OPENS, snapshotWith(['act3.darkrai']))).toBe(false);
        expect(evaluateGate(ACT3_M6_OPENS, snapshotWith([...m4, 'act3.darkrai']))).toBe(true);
    });

    it('lets Charizard go after either dragon, and the first dragon taken shuts the other', () => {
        const gate = beatDef('act3.charizard-goes').requires!;
        expect(evaluateGate(gate, snapshotWith(['act3.reshiram']))).toBe(true);
        expect(evaluateGate(gate, snapshotWith(['act3.zekrom']))).toBe(true);
        expect(evaluateGate(gate, snapshotWith(['act3.the-road-north']))).toBe(false);
        expect(beatDef('act3.reshiram').required).toBe(false);
        expect(beatDef('act3.zekrom').required).toBe(false);
        const road = ['act2.complete', 'act3.giratina', 'act3.grief-talk', 'act3.darkrai', 'act3.arceus', 'act3.the-road-north'];
        const ids = (beats: string[]) => playableBeats(ACT3_CAMPAIGN, snapshotWith(beats)).map(b => b.id);
        expect(ids(road)).toEqual(expect.arrayContaining(['act3.reshiram', 'act3.zekrom']));
        expect(ids([...road, 'act3.reshiram'])).not.toContain('act3.zekrom');
        expect(ids([...road, 'act3.zekrom'])).not.toContain('act3.reshiram');
    });

    it('plays the map after Kyurem only with the eight required dungeons cleared', () => {
        const map = beatDef('act3.map');
        const beats = ['act3.kyurem'];
        expect(evaluateGate(map.requires!, snapshotWith(beats, [], undefined, EIGHT.slice(0, -1)))).toBe(false);
        expect(evaluateGate(map.requires!, snapshotWith(beats, [], undefined, EIGHT))).toBe(true);
        // Either dragon's dungeon is the eighth.
        const amp = EIGHT.map(id => (id === 'wyvern-hill' ? 'far-amp-plains' : id));
        expect(evaluateGate(ACT3_REQUIRED_CLEARS, snapshotWith([], [], undefined, amp))).toBe(true);
    });

    it('is complete only with every key scene witnessed (the refusal PLAYED) and every other required beat played', () => {
        const keys = keyScenes(ACT3_CAMPAIGN).map(b => b.id);
        const nonKeyRequired = requiredBeats(ACT3_CAMPAIGN).filter(b => !b.key).map(b => b.id);
        const othersKeys = keys.filter(id => id !== 'act3.offer');
        // Every key scene witnessed in someone else's party, the refusal on
        // your own save, and the eight dungeons cleared yourself.
        expect(isCampaignComplete(ACT3_CAMPAIGN, snapshotWith([...nonKeyRequired, 'act3.offer'], othersKeys, undefined, EIGHT))).toBe(true);
        // Witnessing is not walking: without the clears, not complete.
        expect(isCampaignComplete(ACT3_CAMPAIGN, snapshotWith([...nonKeyRequired, 'act3.offer'], othersKeys))).toBe(false);
        // The refusal only witnessed: a replay, not credit (doc 70 §17 Q2).
        expect(isCampaignComplete(ACT3_CAMPAIGN, snapshotWith(nonKeyRequired, keys, undefined, EIGHT))).toBe(false);
        expect(isBeatSatisfied(beatDef('act3.offer'), snapshotWith([], ['act3.offer']))).toBe(false);
        expect(isBeatSatisfied(beatDef('act3.dialga'), snapshotWith([], ['act3.dialga']))).toBe(true);
    });
});

describe('the Long Walk waits for the next dusk (doc 70 §15.3)', () => {
    const walk = beatDef('act3.long-walk');
    const reading = (today: string, dusk: string, playedIn: string | undefined): StoryClockReading => ({
        today,
        dusk,
        source: 'server',
        playedOn: playedIn ? { 'act3.offer': playedIn } : {},
    });

    it('declares a next-dusk clock anchored on the refusal, with the device clock offline', () => {
        expect(walk.clock).toEqual(LONG_WALK_CLOCK);
        expect(LONG_WALK_CLOCK).toEqual({ kind: 'next-dusk', after: 'act3.offer', source: 'server-dusk', offline: 'local-dusk' });
    });

    it('holds within the evening the refusal played in, and opens at the next one', () => {
        // Refusal at noon on the 3rd (still the evening of the 2nd): due at 19:00 on the 3rd.
        expect(clockAllows(walk, snapshotWith([], [], reading('2026-11-03', '2026-11-02', '2026-11-02')))).toBe(false);
        expect(clockAllows(walk, snapshotWith([], [], reading('2026-11-03', '2026-11-03', '2026-11-02')))).toBe(true);
        // Refusal at 21:00 on the 3rd: not that night, nor the next morning, but at the next dusk.
        expect(clockAllows(walk, snapshotWith([], [], reading('2026-11-04', '2026-11-03', '2026-11-03')))).toBe(false);
        expect(clockAllows(walk, snapshotWith([], [], reading('2026-11-04', '2026-11-04', '2026-11-03')))).toBe(true);
    });

    it('plays at once when the refusal has no recorded evening (a story-browser save)', () => {
        expect(clockAllows(walk, snapshotWith([], [], reading('2026-11-03', '2026-11-02', undefined)))).toBe(true);
    });
});

describe("Act 3's epilogue campaign (doc 70 §10.1)", () => {
    it('is gated on the act, released, and built: the letter, then the charter', () => {
        expect(BUILT_IN_STORY_CAMPAIGNS).toContain(ACT3_EPILOGUE_CAMPAIGN);
        expect(ACT3_EPILOGUE_CAMPAIGN.released).not.toBe(false);
        expect(isCampaignActive(ACT3_EPILOGUE_CAMPAIGN, snapshotWith(['act2.complete']))).toBe(false);
        expect(isCampaignActive(ACT3_EPILOGUE_CAMPAIGN, snapshotWith(['act3.complete']))).toBe(true);
        expect(ACT3_EPILOGUE_CAMPAIGN.beats.every(isBeatBuilt)).toBe(true);
        const after = snapshotWith(['act3.complete']);
        expect(playableBeats(ACT3_EPILOGUE_CAMPAIGN, after).map(b => b.id)).toEqual(['act3.epilogue.charizard-letter']);
        const read = snapshotWith(['act3.complete', 'act3.epilogue.charizard-letter']);
        expect(playableBeats(ACT3_EPILOGUE_CAMPAIGN, read).map(b => b.id)).toEqual(['act3.epilogue.charter']);
    });
});
