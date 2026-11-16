import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import { DungeonScene } from '../../../../core/scenes/dungeon/dungeon.scene';
import { DungeonTurnStore } from '../../../../shared/lib/dungeon/turn-system/dungeon-turn.store';
import { parkedDescentBeat } from './parked-descent';
import { startPartyRun, type PartyRunStartDeps } from './party-run-start';
import { DungeonRunService } from '../../../../core/services/dungeon-run/dungeon-run.service';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { getDungeonById, type DungeonDef } from '../../../../shared/config/dungeon-registry';
import type { RunStartPayload } from '../../../../shared/lib/multiplayer/protocol';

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
            storyDirector: { bossBeatAt: async () => dueBeat },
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
        run.applyStoryDescent(beat);
        const saveRunState = vi.fn(async (_state: Omit<PmdRunState, 'id' | 'updatedAt'>) => {});
        const scene = {
            run,
            dungeonTurnStore: store,
            db: { saveRunState },
            dungeonState: { getLootedTiles: () => [] },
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
