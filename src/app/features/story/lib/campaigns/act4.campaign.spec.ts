import { ACT4_CAMPAIGN, ACT4_GATE, ACT4_MOVEMENTS, ACT4_TWO_SEATS_AFTER, ACT4_WALK_CLOCK } from './act4.campaign';
import { ACT4_EPILOGUE_CAMPAIGN } from './act4-epilogue.campaign';
import { BUILT_IN_STORY_CAMPAIGNS } from './index';
import { act3CompleteCard } from '../../ui/dialog/act-complete-dialog/act-complete-dialog.component';
import { DUNGEON_REGISTRY, darknessForFloor, dungeonLevel, getDungeonById } from '../../../../shared/config/dungeon-registry';
import { STORY_DESCENTS, descentFloorNote, storyDescentDungeon, storyDescentFor, storyDescentLevel } from '../../config/story-descents.config';
import { placementFor } from '../../../../shared/config/regions/regions.config';
import { bossStoryBeatOf } from '../../../dungeon/config/boss-encounters.config';
import { emptyGateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import type { GateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import { evaluateUnlocks } from '../progression/unlock';
import { isCampaignActive, keyScenes, playableBeats } from '../campaign';
import type { StorySnapshot } from '../campaign';

/**
 * Act 4 (doc 71), lean (owner rule): what can strand a player. The
 * campaign's gates, the map road opening the right doors, and the descent's
 * cap and halfway floors. The director walk of the whole act and its
 * epilogue is in `story-director.service.spec.ts`.
 */

const EIGHT = ['apple-woods', 'tiny-meadow', 'rock-path', 'side-path', 'forest-path', 'uproar-forest', 'crystal-cave-depths', 'silent-chasm'];
const PATHS = ['rock-path', 'side-path', 'forest-path'];

function snapshotWith(beats: readonly string[]): StorySnapshot {
    return { ...emptyGateSnapshot(), beats: new Set(beats), witnessed: new Set() };
}

function opened(patch: Partial<GateSnapshot>): Set<string> {
    return new Set(evaluateUnlocks({ ...emptyGateSnapshot(), ...patch }).dungeons);
}

/** What `patch` opens that the same save without it does not. */
function openedBy(base: Partial<GateSnapshot>, patch: Partial<GateSnapshot>): string[] {
    const before = opened(base);
    return [...opened({ ...base, ...patch })].filter(id => !before.has(id)).sort();
}

describe('Act 4: The Silent Chasm on the registry (doc 71 §1)', () => {
    it('is a released built-in campaign gated on Act 3 being complete, with its epilogue', () => {
        expect(BUILT_IN_STORY_CAMPAIGNS).toContain(ACT4_CAMPAIGN);
        expect(BUILT_IN_STORY_CAMPAIGNS).toContain(ACT4_EPILOGUE_CAMPAIGN);
        expect(ACT4_CAMPAIGN.gate).toEqual(ACT4_GATE);
        expect(ACT4_CAMPAIGN.released).not.toBe(false);
        expect(ACT4_EPILOGUE_CAMPAIGN.released).not.toBe(false);
        expect(isCampaignActive(ACT4_CAMPAIGN, snapshotWith(['act3.map']))).toBe(false);
        expect(isCampaignActive(ACT4_CAMPAIGN, snapshotWith(['act3.complete']))).toBe(true);
        expect(isCampaignActive(ACT4_EPILOGUE_CAMPAIGN, snapshotWith(['act4.complete']))).toBe(true);
        // Act 3's card points on to it (the square passes `released !== false`).
        expect(act3CompleteCard(ACT4_CAMPAIGN.released !== false).nextKey).toBe('story.campaign.act3.card.next');
    });

    it('declares seven movements, every beat in exactly one', () => {
        const beatIds = ACT4_CAMPAIGN.beats.map(b => b.id);
        expect(ACT4_MOVEMENTS.map(m => m.id)).toEqual(['act4.m0', 'act4.m1', 'act4.m2', 'act4.m3', 'act4.m4', 'act4.m5', 'act4.m6']);
        expect([...ACT4_MOVEMENTS.flatMap(m => m.beats)].sort()).toEqual([...beatIds].sort());
        expect(new Set(beatIds).size).toBe(beatIds.length);
        expect(ACT4_MOVEMENTS.flatMap(m => m.requiredDungeons).sort()).toEqual(['apple-woods', 'forest-path', 'rock-path', 'side-path', 'silent-chasm', 'uproar-forest']);
    });

    it('builds every beat of the act and its epilogue: nothing is planned', () => {
        expect(ACT4_CAMPAIGN.beats.filter(b => b.status === 'planned').map(b => b.id)).toEqual([]);
        expect(ACT4_EPILOGUE_CAMPAIGN.beats.filter(b => b.status === 'planned').map(b => b.id)).toEqual([]);
    });

    it('marks the key scenes, and the crossing, the unbinding, the farewell and the return as personal', () => {
        expect(keyScenes(ACT4_CAMPAIGN).map(b => b.id)).toEqual([
            'act4.two-seats',
            'act4.calyrex',
            'act4.hold-it',
            'act4.okidogi',
            'act4.munkidori',
            'act4.fezandipiti',
            'act4.ogerpon',
            'act4.festival',
            'act4.mouth',
            'act4.pecharunt',
            'act4.unbinding',
            'act4.farewell',
            'act4.three-seats',
            'act4.return',
        ]);
        expect(ACT4_CAMPAIGN.beats.filter(b => b.personal).map(b => b.id)).toEqual(['act4.calyrex', 'act4.unbinding', 'act4.farewell', 'act4.return']);
    });

    it("opens after Charizard's letter, then each movement on the last", () => {
        const due = (beats: string[]) => playableBeats(ACT4_CAMPAIGN, snapshotWith(['act3.complete', ...beats])).map(b => b.id);
        expect(due([])).toEqual([]);
        expect(due([ACT4_TWO_SEATS_AFTER])).toEqual(['act4.two-seats']);
        expect(due([ACT4_TWO_SEATS_AFTER, 'act4.two-seats']).sort()).toEqual(['act4.calyrex', 'act4.enamorus', 'act4.harrowfield']);
        // The Paths wait for the night after Calyrex.
        expect(due([ACT4_TWO_SEATS_AFTER, 'act4.two-seats', 'act4.calyrex'])).not.toContain('act4.okidogi');
        const m2 = due([ACT4_TWO_SEATS_AFTER, 'act4.two-seats', 'act4.calyrex', 'act4.hold-it']);
        expect(m2).toEqual(expect.arrayContaining(['act4.lastlight', 'act4.okidogi', 'act4.munkidori', 'act4.fezandipiti']));
        expect(m2).not.toContain('act4.ogerpon');
        const m3 = due([ACT4_TWO_SEATS_AFTER, 'act4.two-seats', 'act4.calyrex', 'act4.hold-it', 'act4.okidogi', 'act4.munkidori', 'act4.fezandipiti']);
        expect(m3).toEqual(expect.arrayContaining(['act4.masks', 'act4.ogerpon', 'act4.terapagos']));
        // Movement 4 opens on Ogerpon: the festival, found at the Landing.
        expect(due([ACT4_TWO_SEATS_AFTER, 'act4.two-seats', 'act4.calyrex', 'act4.hold-it', 'act4.okidogi', 'act4.munkidori', 'act4.fezandipiti', 'act4.ogerpon'])).toContain('act4.festival');
    });

    it('holds the walk to the game day after the festival, with an offline path (doc 71 §16.3)', () => {
        const walk = ACT4_CAMPAIGN.beats.find(b => b.id === 'act4.walk')!;
        expect(walk.clock).toEqual(ACT4_WALK_CLOCK);
        expect(ACT4_WALK_CLOCK).toEqual({ kind: 'next-game-day', after: 'act4.festival', source: 'server-game-day', offline: 'local-game-day' });
    });
});

describe('the map road (doc 71 §1, §17 Q3; R59: each door with its movement)', () => {
    const KING = ['act3.map', 'act4.two-seats'];
    const CHAINS = [...KING, 'act4.calyrex', 'act4.hold-it'];
    const SNAPPED = [...CHAINS, 'act4.okidogi', 'act4.munkidori', 'act4.fezandipiti'];
    const clearedPaths = Object.fromEntries(PATHS.map(id => [id, 1]));

    it('opens no door at act3.map: the road is drawn, the doors wait for their movements', () => {
        expect(openedBy({}, { beats: new Set(['act3.map']) })).toEqual([]);
        for (const id of EIGHT) expect(placementFor(id)?.roadId, id).toBe('the-map-road');
    });

    it("opens each door with the movement whose Keeper it holds, and nothing else of the two regions", () => {
        expect(openedBy({ beats: new Set(['act3.map']) }, { beats: new Set(KING) })).toEqual(['apple-woods', 'tiny-meadow']);
        expect(openedBy({ beats: new Set(KING) }, { beats: new Set(CHAINS) })).toEqual(['forest-path', 'rock-path', 'side-path']);
        expect(openedBy({ beats: new Set(CHAINS), clearedCounts: clearedPaths }, { beats: new Set(SNAPPED) })).toEqual([
            'crystal-cave-depths',
            'uproar-forest',
        ]);
        expect(openedBy({ beats: new Set(SNAPPED), clearedCounts: clearedPaths }, { beats: new Set([...SNAPPED, 'act4.walk']) })).toEqual([
            'silent-chasm',
        ]);
    });

    it('keeps Uproar Forest behind the three Paths cleared as well as their chains', () => {
        expect(opened({ beats: new Set(SNAPPED) }).has('uproar-forest')).toBe(false);
        expect(opened({ beats: new Set(SNAPPED), clearedCounts: clearedPaths }).has('uproar-forest')).toBe(true);
    });

    it('opens the Silent Chasm only with the walk to the gate', () => {
        expect(opened({ beats: new Set(SNAPPED), clearedCounts: clearedPaths }).has('silent-chasm')).toBe(false);
        expect(opened({ beats: new Set([...SNAPPED, 'act4.walk']) }).has('silent-chasm')).toBe(true);
    });

    it("opens a door on the road exactly when its Keeper's beat comes due, so the story's run there is always the descent", () => {
        // Every movement's save: the door is open by the road iff the Keeper beat is due (or played).
        const saves = [['act3.map'], KING, CHAINS, SNAPPED, [...SNAPPED, 'act4.ogerpon', 'act4.festival', 'act4.walk']];
        for (const beats of saves) {
            const snapshot = { ...emptyGateSnapshot(), beats: new Set(beats), clearedCounts: clearedPaths, witnessed: new Set<string>() };
            const open = evaluateUnlocks(snapshot).dungeons;
            const due = new Set(playableBeats(ACT4_CAMPAIGN, { ...snapshot, beats: new Set(['act3.complete', ACT4_TWO_SEATS_AFTER, ...beats]) }).map(b => b.id));
            for (const descent of STORY_DESCENTS) {
                const keeperDueOrPlayed = due.has(descent.beat) || beats.includes(descent.beat);
                expect(open.has(descent.dungeonId), `${descent.dungeonId} at ${beats[beats.length - 1]}`).toBe(keeperDueOrPlayed);
            }
        }
    });

    it('leaves the rest of the two regions to their own travel gates', () => {
        const all = opened({ beats: new Set([...SNAPPED, 'act4.walk']), clearedCounts: clearedPaths });
        const crownAndEdge = DUNGEON_REGISTRY.filter(d => d.index >= 86).map(d => d.id);
        expect(crownAndEdge.filter(id => all.has(id)).sort()).toEqual([...EIGHT].sort());
    });
});

describe('story descents (doc 68 §3.9, doc 71 §1)', () => {
    it('caps every Act 4 dungeon at the table, its Keeper on the last floor, below the act band', () => {
        const table = Object.fromEntries(STORY_DESCENTS.map(d => [d.dungeonId, d.floors]));
        expect(table).toEqual({
            'apple-woods': 20,
            'tiny-meadow': 15,
            'rock-path': 15,
            'side-path': 15,
            'forest-path': 15,
            'uproar-forest': 20,
            'crystal-cave-depths': 20,
            'silent-chasm': 40,
        });
        for (const descent of STORY_DESCENTS) {
            const def = getDungeonById(descent.dungeonId)!;
            // The descent's beat is the dungeon's story Keeper beat.
            expect(bossStoryBeatOf(descent.dungeonId), descent.dungeonId).toBe(descent.beat);
            const capped = storyDescentDungeon(def, descent);
            expect(capped.id).toBe(def.id);
            // N regular floors + the Keeper = the table's total.
            expect(capped.floors + 1, descent.dungeonId).toBe(descent.floors);
            expect(capped.floors).toBeLessThan(def.floors);
            // R59: Act 3's ramp carried on, from just above Vast Ice Mountain (DL 46), far below the dungeon's own band.
            expect(storyDescentLevel(descent)).toBeGreaterThan(46);
            expect(storyDescentLevel(descent)).toBeLessThanOrEqual(53);
        }
    });

    it('climbs from just above Act 3 by the movement, so the step out of Act 3 is no wall (R59)', () => {
        const band = Object.fromEntries(STORY_DESCENTS.map(d => [d.dungeonId, storyDescentLevel(d)]));
        expect(band).toEqual({
            'apple-woods': 48,
            'tiny-meadow': 48,
            'rock-path': 50,
            'side-path': 50,
            'forest-path': 50,
            'uproar-forest': 51,
            'crystal-cave-depths': 52,
            'silent-chasm': 53,
        });
        // Vast Ice Mountain, Act 3's last, is DL 46: the first descent is 2 above it.
        expect(band['apple-woods'] - dungeonLevel(getDungeonById('vast-ice-mountain')!.index)).toBe(2);
    });

    it('leaves the player a choice to grind or press on: several optional dungeons at the band are open beside each door (R59)', () => {
        // A save at Two seats: Act 3 done, Act 4's first doors just opened.
        const beats = new Set(['act3.the-road-north', 'act3.map', 'act3.complete', 'act4.two-seats']);
        // Act 3's last, Kyurem's Vast Ice Mountain, is behind them.
        const clearedCounts = { 'vast-ice-mountain': 1 };
        const open = new Set([...opened({ beats, clearedCounts })].filter(id => !(id in clearedCounts)));
        const band = STORY_DESCENTS.map(storyDescentLevel);
        const lowest = Math.min(...band);
        const optional = DUNGEON_REGISTRY.filter(
            d => open.has(d.id) && !EIGHT.includes(d.id) && dungeonLevel(d.index) >= lowest - 3 && dungeonLevel(d.index) <= lowest + 1,
        ).map(d => d.id);
        // The Northern Reach's last four (DL 45 to 49), all open at once with the road north.
        expect(optional).toEqual(['northern-desert', 'craggy-coast', 'mystifying-forest', 'darknight-relic']);
        // Clearing the last of them opens the Lantern Marches as one cluster, DL 50 to 60, beside Act 4's upper band.
        const marches = openedBy({ beats, clearedCounts }, { beats, clearedCounts: { ...clearedCounts, 'darknight-relic': 1 } });
        expect(marches.length).toBeGreaterThanOrEqual(8);
        for (const id of marches) {
            const dl = dungeonLevel(getDungeonById(id)!.index);
            expect(dl, id).toBeGreaterThanOrEqual(50);
            expect(dl, id).toBeLessThanOrEqual(60);
        }
    });

    describe('the Chasm descent\'s dark floors (doc 71 §8)', () => {
        const chasm = getDungeonById('silent-chasm')!;
        const descent = storyDescentFor('silent-chasm', 'act4.pecharunt')!;
        const floors = (def: Parameters<typeof darknessForFloor>[0], last: number) =>
            Array.from({ length: last }, (_, i) => darknessForFloor(def, i + 1));

        it('declares B30F to B39F, lit by Terapagos\'s beat, the Lamp (doc 71 §21 item 6)', () => {
            expect(descent.dark).toEqual({ floors: [30, 39], litBy: 'act4.terapagos' });
            // The band ends on the last regular floor: the Keeper's B40F is the arena, never dark.
            expect(descent.dark!.floors[1]).toBe(storyDescentDungeon(chasm, descent).floors);
        });

        it('without the Lamp, B30F to B39F play dark and every other floor is lit', () => {
            const capped = storyDescentDungeon(chasm, descent, false);
            const levels = floors(capped, descent.floors);
            levels.forEach((level, i) => expect(level, `B${i + 1}F`).toBe(i + 1 >= 30 && i + 1 <= 39 ? 'dark' : 'none'));
        });

        it('with the Lamp, no floor of the descent is dark', () => {
            const capped = storyDescentDungeon(chasm, descent, true);
            expect(capped.darkness).toBeUndefined();
            expect(new Set(floors(capped, descent.floors))).toEqual(new Set(['none']));
        });

        it('the Lamp changes nothing else: same length, same crew', () => {
            // `toEqual` reads an undefined key as absent: everything but the band agrees.
            const unlit = { ...storyDescentDungeon(chasm, descent, false), darkness: undefined };
            expect(storyDescentDungeon(chasm, descent, true)).toEqual(unlit);
        });

        it('off the descent the Chasm is lit, and no other descent darkens', () => {
            expect(chasm.darkness).toBeUndefined();
            expect(new Set(floors(chasm, chasm.floors))).toEqual(new Set(['none']));
            for (const other of STORY_DESCENTS.filter(d => d !== descent)) {
                expect(other.dark, other.dungeonId).toBeUndefined();
                const capped = storyDescentDungeon(getDungeonById(other.dungeonId)!, other, false);
                expect(new Set(floors(capped, other.floors)), other.dungeonId).toEqual(new Set(['none']));
            }
        });
    });

    it('applies only to the beat it is declared for', () => {
        expect(storyDescentFor('apple-woods', 'act4.calyrex')?.floors).toBe(20);
        expect(storyDescentFor('apple-woods', null)).toBeUndefined();
        expect(storyDescentFor('apple-woods', 'act4.okidogi')).toBeUndefined();
        expect(storyDescentFor('tiny-woods', 'act1.bidoof')).toBeUndefined();
    });

    it('says the stairs keep going on a descent Keeper floor, with the story and the full depth', () => {
        const apple = getDungeonById('apple-woods')!;
        const descent = storyDescentFor('apple-woods', 'act4.calyrex')!;
        const capped = storyDescentDungeon(apple, descent);
        expect(descentFloorNote(capped, descent, 20, true)).toEqual({ key: 'story.act4.descent.roped', params: { story: 20, full: 59 } });
        expect(descentFloorNote(capped, descent, 19, false)).toBeNull();
    });

    it('fills the registry halfway field for the eight, and a free-play run meets it there', () => {
        for (const id of EIGHT) {
            const def = getDungeonById(id)!;
            expect(def.halfway, id).toBeDefined();
            expect(def.halfway!.floor, id).toBeLessThanOrEqual(def.floors);
            expect(def.halfway!.floor, id).toBeGreaterThan(storyDescentFor(id, STORY_DESCENTS.find(d => d.dungeonId === id)!.beat)!.floors);
        }
        const apple = getDungeonById('apple-woods')!;
        expect(descentFloorNote(apple, null, 29, false)).toEqual({ key: 'story.act4.halfway.apple-woods', feast: true });
        expect(descentFloorNote(apple, null, 28, false)).toBeNull();
        expect(descentFloorNote(getDungeonById('rock-path')!, null, 37, false)).toEqual({ key: 'story.act4.halfway.rock-path' });
        // A descent never reaches the halfway floor, and a dungeon without one says nothing.
        expect(descentFloorNote(getDungeonById('tiny-woods')!, null, 2, false)).toBeNull();
    });
});
