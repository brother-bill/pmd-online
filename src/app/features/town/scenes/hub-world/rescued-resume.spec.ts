import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';

/**
 * The board's Continue on an answered SOS arms a RESCUED resume, which the
 * dungeon scene turns into a rested team (`applyResumedVitals`,
 * `TurnEngine.fillBellyOnFloorEntry`). A plain parked run arms none.
 */
const TINY_WOODS = getDungeonById('tiny-woods')!;

function sosState(): PmdRunState {
    return {
        id: TINY_WOODS.id,
        dungeonId: TINY_WOODS.id,
        runSeed: 4242,
        floorNumber: 2,
        belly: 0,
        inventory: [],
        party: [{ rosterId: 'leader', hp: 0, maxHp: 30, pp: [0] }],
        status: 'awaiting-rescue',
        rescueJobId: 1,
        updatedAt: '2026-12-03T00:00:00.000Z',
    };
}

describe('resuming a run another team rescued', () => {
    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    afterEach(() => TestBed.resetTestingModule());

    async function launch(rescued?: boolean) {
        const settleFloorBoosts = vi.fn(async () => undefined);
        const hub = {
            run,
            session: { isActive: () => false },
            packForRun: vi.fn(async () => undefined),
            settleFloorBoosts,
            signalCarriedRescues: vi.fn(),
            storyDirector: { bossBeatAt: async () => null },
            resumeWithParty: async () => false,
            sentHomeLeads: async () => false,
            changeScene: vi.fn(),
        } as unknown as HubWorldScene;
        await (rescued === undefined
            ? HubWorldScene.prototype['launchFrozenRun'].call(hub, TINY_WOODS, sosState())
            : HubWorldScene.prototype['launchFrozenRun'].call(hub, TINY_WOODS, sosState(), rescued));
        // Solo, the floor boosts are read off the parked bag (doc 88 §8, EX-6d).
        expect(settleFloorBoosts).toHaveBeenCalledExactlyOnceWith({ parked: sosState() });
        return run.consumeResume()!;
    }

    it('a rescued run resumes marked rescued, with the snapshot it fell with', async () => {
        const resume = await launch(true);
        expect(resume.rescued).toBe(true);
        expect(resume.floor).toBe(2);
        expect(resume.party).toEqual([{ rosterId: 'leader', hp: 0, maxHp: 30, pp: [0] }]);
    });

    it('a plain parked run is not marked', async () => {
        expect((await launch()).rescued).toBeUndefined();
        expect((await launch(false)).rescued).toBeUndefined();
    });
});

describe('one sent home on the run stays home until it ends (owner, 2026-12-29)', () => {
    const leads = async (leader: string, sentHome?: string[]) => {
        const said: string[] = [];
        const hub = {
            save: { getLeader: async () => ({ id: leader, species: 'Pikachu', nickname: 'Sparky' }) },
            storyText: (key: string, params: Record<string, string>) => `${key}:${params['name']}`,
            sayStory: async (lines: string[]) => void said.push(...lines),
        } as unknown as HubWorldScene;
        return { refused: await HubWorldScene.prototype['sentHomeLeads'].call(hub, { ...sosState(), sentHome }), said };
    };

    it('leading it, the run is not resumed, and the player is told why', async () => {
        expect(await leads('r1', ['r1'])).toEqual({ refused: true, said: ['story.hub.parked.sent-home:Sparky'] });
        expect(await leads('r2', ['r1'])).toEqual({ refused: false, said: [] });
        expect(await leads('r1')).toEqual({ refused: false, said: [] });
    });
});
