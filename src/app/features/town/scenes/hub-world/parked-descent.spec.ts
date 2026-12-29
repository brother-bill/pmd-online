import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import { DungeonScene } from '../../../dungeon/scenes/dungeon.scene';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { parkedDescentBeat } from './parked-descent';
import { startPartyRun, type PartyRunStartDeps } from './party-run-start';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { darknessForFloor, getDungeonById, type DungeonDef } from '../../../../shared/config/dungeon-registry';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import { emptyGateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import { evaluateUnlocks } from '../../../story/lib/progression/unlock';
import { playableBeats } from '../../../story/lib/campaign';
import { ACT4_CAMPAIGN, ACT4_MOVEMENTS, ACT4_TWO_SEATS_AFTER } from '../../../story/lib/campaigns/act4.campaign';
import { STORY_DESCENTS } from '../../../story/config/story-descents.config';
import { PLAYED_BEATS } from '../../../../core/services/story/played-beats';

/**
 * A parked expedition resumes as what it WAS (owner 2026-11-04): a
 * full-depth Side Path run rested at B77F came back as a 15-floor story
 * descent on B14F, because the resume asked the director for the beat due
 * NOW (act4.munkidori had fallen due meanwhile) instead of the descent the
 * run was parked as.
 */

const SIDE_PATH = getDungeonById('side-path')!;
const CHASM = getDungeonById('silent-chasm')!;
const MUNKIDORI = 'act4.munkidori';
const PECHARUNT = 'act4.pecharunt';

function parked(def: DungeonDef, floorNumber: number, storyDescentBeat?: string | null): PmdRunState {
    return {
        id: def.id,
        dungeonId: def.id,
        runSeed: 777,
        floorNumber,
        belly: 80,
        inventory: [],
        status: 'active',
        updatedAt: '2026-11-04T00:00:00.000Z',
        ...(storyDescentBeat !== undefined ? { storyDescentBeat } : {}),
    };
}

describe('a parked expedition resumes as the descent it was parked as', () => {
    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    afterEach(() => TestBed.resetTestingModule());

    async function resume(def: DungeonDef, state: PmdRunState, dueBeat: string | null) {
        const hub = {
            run,
            session: { isActive: () => false },
            packForRun: vi.fn(async () => undefined),
            resumeWithParty: async () => false,
            sentHomeLeads: async () => false,
            settleFloorBoosts: vi.fn(async () => undefined),
            storyDirector: { bossBeatAt: async () => dueBeat },
            signalCarriedRescues: vi.fn(),
            changeScene: vi.fn(),
        } as unknown as HubWorldScene;
        await HubWorldScene.prototype['launchFrozenRun'].call(hub, def, state);
        return run.consumeResume()!;
    }

    // Side Path is 76 floors and its boss is on B77F, where the owner rested.
    // A run parked on the boss floor resumes one staircase above it
    // (`withParkedFloorInRange`), so full depth comes back on B76F.
    const BOSS_REST = SIDE_PATH.floors + 1;

    it('the registry still has the depth this spec leans on', () => {
        expect(SIDE_PATH.floors).toBe(76);
        expect(CHASM.floors).toBeGreaterThan(40);
    });

    it('a full-depth run rested at the B77F boss stays full depth, one floor above it, when the beat has since fallen due', async () => {
        const resumed = await resume(SIDE_PATH, parked(SIDE_PATH, BOSS_REST, null), MUNKIDORI);
        expect(resumed.floor).toBe(SIDE_PATH.floors);
        expect(run.descent()).toBeNull();
        expect(run.totalFloors()).toBe(SIDE_PATH.floors);
        expect(run.dungeon()?.boss).toEqual(SIDE_PATH.boss);
    });

    it('keeps the original boss too: a full-depth Chasm is not handed the Keeper crew mid-run', async () => {
        const resumed = await resume(CHASM, parked(CHASM, 41, null), PECHARUNT);
        expect(resumed.floor).toBe(41);
        expect(run.descent()).toBeNull();
        expect(run.dungeon()?.boss).toEqual(CHASM.boss);
    });

    it('a descent parked at 10 resumes as the descent even when its beat is no longer due', async () => {
        const resumed = await resume(SIDE_PATH, parked(SIDE_PATH, 10, MUNKIDORI), null);
        expect(resumed.floor).toBe(10);
        expect(run.descent()?.beat).toBe(MUNKIDORI);
        expect(run.totalFloors()).toBe(14);
    });

    it('a legacy row (no field) rested at B77F resumes at full depth: it is deeper than the descent goes', async () => {
        const resumed = await resume(SIDE_PATH, parked(SIDE_PATH, BOSS_REST), MUNKIDORI);
        expect(resumed.floor).toBe(SIDE_PATH.floors);
        expect(run.descent()).toBeNull();
        expect(run.totalFloors()).toBe(SIDE_PATH.floors);
    });

    it('a legacy row that fits inside the descent keeps the old rule: the beat due now', () => {
        expect(parkedDescentBeat(parked(SIDE_PATH, 10), MUNKIDORI)).toBe(MUNKIDORI);
        // The Keeper's own floor (B15F) still fits a 15-floor descent.
        expect(parkedDescentBeat(parked(SIDE_PATH, 15), MUNKIDORI)).toBe(MUNKIDORI);
        expect(parkedDescentBeat(parked(SIDE_PATH, 16), MUNKIDORI)).toBeNull();
        expect(parkedDescentBeat(parked(SIDE_PATH, 10), null)).toBeNull();
    });

    it.each([MUNKIDORI, null])('the quicksave records the descent it was (%s)', async beat => {
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        run.startRun(SIDE_PATH, 1);
        await run.applyStoryDescent(beat);
        const saveRunState = vi.fn(async (_state: Omit<PmdRunState, 'id' | 'updatedAt'>) => {});
        const scene = {
            run,
            dungeonTurnStore: store,
            db: { saveRunState },
            dungeonState: { getLootedTiles: () => [], getTrapUses: () => ({}) },
            snapshotPartyVitals: () => [],
        } as unknown as DungeonScene;
        await DungeonScene.prototype['quicksaveRun'].call(scene);
        expect(saveRunState).toHaveBeenCalledOnce();
        expect(saveRunState.mock.calls[0][0].storyDescentBeat).toBe(beat);
    });

    it('a party resume carries the parked descent in the starter’s word, not the beat due now (doc 71 §16.1)', async () => {
        run.startRun(SIDE_PATH, 777);
        const sent: Omit<RunStartPayload, 'dungeonId' | 'runSeed'>[] = [];
        const deps: PartyRunStartDeps = {
            session: {
                supportsPartyVotes: () => true,
                collectMissionOffers: async () => ({ offers: [], membersCleared: true }),
                broadcastRunStart: (_dungeonId, _seed, extras) => { sent.push(extras ?? {}); },
            },
            answer: { acceptedMissions: async () => [], isCleared: async () => true },
            run,
            story: { bossBeatAt: async () => MUNKIDORI },
            chooseStory: async () => undefined,
        };
        await startPartyRun(deps, SIDE_PATH.id, { floor: 77, descentBeat: null });
        expect(sent[0].storyBeat).toBe('');
        expect(sent[0].floor).toBe(77);
        expect(run.descent()).toBeNull();
        expect(run.totalFloors()).toBe(SIDE_PATH.floors);
    });
});

/**
 * One save at each Act 4 movement (R59). The map road used to open all
 * eight doors at `act3.map`; each now opens with its movement. A save from
 * before keeps every door it had (`UnlockSeed`, doc 21 §3.5), its story
 * runs are still the descents, and a descent it parked resumes as one.
 */
describe('a save at each Act 4 movement, across the per-movement road (R59)', () => {
    const PATHS = ['rock-path', 'side-path', 'forest-path'];
    const ACT3_DONE = ['act3.map', 'act3.complete', ACT4_TWO_SEATS_AFTER, 'act3.epilogue.charter'];
    const M1 = [...ACT3_DONE, 'act4.two-seats'];
    const M2 = [...M1, 'act4.harrowfield', 'act4.calyrex', 'act4.hold-it'];
    const M3 = [...M2, 'act4.lastlight', ...['act4.okidogi', 'act4.munkidori', 'act4.fezandipiti']];
    const M4 = [...M3, 'act4.masks', 'act4.ogerpon'];
    const M5 = [...M4, 'act4.festival', 'act4.walk'];
    const M6 = [...M5, 'act4.mouth', 'act4.pecharunt', 'act4.unbinding', 'act4.farewell'];

    /** What the build before R59 opened on the road: six doors at the map, Uproar with the Paths, the Chasm with the walk. */
    function oldRoad(beats: readonly string[], clears: readonly string[]): string[] {
        if (!beats.includes('act3.map')) return [];
        const open = ['apple-woods', 'tiny-meadow', ...PATHS, 'crystal-cave-depths'];
        if (PATHS.every(id => clears.includes(id))) open.push('uproar-forest');
        if (beats.includes('act4.walk')) open.push('silent-chasm');
        return open;
    }

    interface MovementSave {
        movement: string;
        beats: readonly string[];
        clears: readonly string[];
        /** The Keeper's dungeon this save is walking (or has parked) as a descent, and the floor. */
        parked: { dungeonId: string; floor: number } | null;
    }

    const SAVES: readonly MovementSave[] = [
        { movement: 'M0 Two Seats (the map in hand)', beats: ACT3_DONE, clears: [], parked: null },
        { movement: 'M1 The Forgotten King', beats: M1, clears: [], parked: { dungeonId: 'apple-woods', floor: 12 } },
        { movement: 'M2 Chains', beats: [...M2, 'act4.okidogi'], clears: ['apple-woods', 'rock-path'], parked: { dungeonId: 'side-path', floor: 9 } },
        { movement: "M3 The Ogre's Masks", beats: M3, clears: ['apple-woods', ...PATHS], parked: { dungeonId: 'uproar-forest', floor: 17 } },
        { movement: 'M4 The Last Night', beats: M4, clears: ['apple-woods', ...PATHS, 'uproar-forest'], parked: null },
        { movement: 'M5 The Silent Chasm', beats: M5, clears: ['apple-woods', ...PATHS, 'uproar-forest'], parked: { dungeonId: 'silent-chasm', floor: 30 } },
        { movement: 'M6 Credits and the return', beats: M6, clears: ['apple-woods', ...PATHS, 'uproar-forest', 'silent-chasm'], parked: null },
    ];

    function snapshotOf(save: MovementSave) {
        return {
            ...emptyGateSnapshot(),
            beats: new Set(save.beats),
            clearedCounts: Object.fromEntries(save.clears.map(id => [id, 1])),
            witnessed: new Set<string>(),
        };
    }

    /** The Act 4 Keeper beat due at `dungeonId` for this save, as the director hands it to the run. */
    function keeperDue(save: MovementSave, dungeonId: string): string | null {
        const due = playableBeats(ACT4_CAMPAIGN, snapshotOf(save));
        return due.find(beat => beat.home.kind === 'boss' && beat.home.dungeonId === dungeonId)?.id ?? null;
    }

    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    afterEach(() => TestBed.resetTestingModule());

    it.each(SAVES)('$movement: keeps every door the old road opened', save => {
        const seed = oldRoad(save.beats, save.clears);
        const open = evaluateUnlocks(snapshotOf(save), { dungeons: seed }).dungeons;
        for (const id of seed) expect(open.has(id), id).toBe(true);
    });

    it.each(SAVES)("$movement: a story run of every Keeper due is that Keeper's descent, never the full depth", async save => {
        for (const descent of STORY_DESCENTS) {
            const beat = keeperDue(save, descent.dungeonId);
            if (!beat) continue;
            const def = getDungeonById(descent.dungeonId)!;
            run.startRun(def, 1);
            await run.applyStoryDescent(beat);
            expect(run.descent()?.beat, descent.dungeonId).toBe(descent.beat);
            expect(run.totalFloors(), descent.dungeonId).toBe(descent.floors - 1);
            expect(run.totalFloors()).toBeLessThan(def.floors);
        }
    });

    it.each(SAVES.filter(save => save.parked))('$movement: a descent it parked resumes as the descent, on its floor', async save => {
        const { dungeonId, floor } = save.parked!;
        const def = getDungeonById(dungeonId)!;
        const beat = keeperDue(save, dungeonId);
        expect(beat, `${dungeonId}'s Keeper is due at ${save.movement}`).not.toBeNull();
        const hub = {
            run,
            session: { isActive: () => false },
            packForRun: vi.fn(async () => undefined),
            resumeWithParty: async () => false,
            sentHomeLeads: async () => false,
            settleFloorBoosts: vi.fn(async () => undefined),
            storyDirector: { bossBeatAt: async () => beat },
            signalCarriedRescues: vi.fn(),
            changeScene: vi.fn(),
        } as unknown as HubWorldScene;
        await HubWorldScene.prototype['launchFrozenRun'].call(hub, def, parked(def, floor, beat));
        expect(run.consumeResume()!.floor).toBe(floor);
        expect(run.descent()?.beat).toBe(beat);
        expect(run.totalFloors()).toBe(STORY_DESCENTS.find(d => d.dungeonId === dungeonId)!.floors - 1);
        // A legacy row from before the field (no record) inside the descent's depth resumes as the descent too.
        expect(parkedDescentBeat(parked(def, floor), beat)).toBe(beat);
    });

    it.each(SAVES)('$movement: what the act still asks for is only its descents', save => {
        const required = ACT4_MOVEMENTS.flatMap(m => m.requiredDungeons).filter(id => !save.clears.includes(id));
        for (const id of required) expect(STORY_DESCENTS.some(d => d.dungeonId === id), id).toBe(true);
    });
});

/**
 * The Chasm's B30F to B39F are dark unless the team holds the Stellar Lamp
 * (doc 71 §8), the `act4.terapagos` beat. A descent parked inside the band
 * resumes on its floor with its length unchanged either way; only the
 * darkness reads the Lamp.
 */
describe('a Chasm descent parked in its dark band (doc 71 §8)', () => {
    /** Resume a descent parked on `floor`; `atScene` is B35F's darkness when the scene change is asked for. */
    async function resumeChasm(lamp: boolean, floor: number) {
        TestBed.configureTestingModule({
            providers: [{ provide: PLAYED_BEATS, useValue: { hasBeat: async (beat: string) => lamp && beat === 'act4.terapagos' } }],
        });
        const run = TestBed.inject(DungeonRunService);
        let atScene: string | null = null;
        const hub = {
            run,
            session: { isActive: () => false },
            packForRun: vi.fn(async () => undefined),
            resumeWithParty: async () => false,
            sentHomeLeads: async () => false,
            settleFloorBoosts: vi.fn(async () => undefined),
            storyDirector: { bossBeatAt: async () => PECHARUNT },
            signalCarriedRescues: vi.fn(),
            changeScene: vi.fn(() => {
                atScene = darknessForFloor(run.dungeon(), floor);
            }),
        } as unknown as HubWorldScene;
        await HubWorldScene.prototype['launchFrozenRun'].call(hub, CHASM, parked(CHASM, floor, PECHARUNT));
        return { run, atScene };
    }

    afterEach(() => TestBed.resetTestingModule());

    it.each([false, true])('resumes on B35F as the 40-floor descent, Lamp or not (lamp: %s)', async lamp => {
        const { run } = await resumeChasm(lamp, 35);
        expect(run.consumeResume()!.floor).toBe(35);
        expect(run.descent()?.beat).toBe(PECHARUNT);
        expect(run.totalFloors()).toBe(39);
    });

    it('without the Lamp, the floor it resumes on is dark', async () => {
        const { run, atScene } = await resumeChasm(false, 35);
        expect(atScene).toBe('dark');
        expect(darknessForFloor(run.dungeon(), 35)).toBe('dark');
    });

    it('with the Lamp, it is lit before the scene is asked for', async () => {
        const { run, atScene } = await resumeChasm(true, 35);
        expect(atScene).toBe('none');
        expect(darknessForFloor(run.dungeon(), 35)).toBe('none');
    });
});
