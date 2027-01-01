import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDungeonById, type DungeonDef } from '../../../shared/config/dungeon-registry';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';
import type { ExpeditionResultsData } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import { ExpeditionResultsDialogComponent } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import { formeItemRoll } from '../lib/forme-item-drop';
import { bossRecruitChance, bossRecruitRoll } from '../lib/progression';
import { DungeonRunService } from '../services/dungeon-run.service';
import type { BossFloor } from './boss-floor';
import { DungeonScene } from './dungeon.scene';

useRecruitReceipts(false);

/**
 * Where a boss's forme item is settled (doc 109 §3): the scene's own
 * `returnToHub`, over a real run. The rule itself is `forme-item-drop.spec.ts`.
 */

const DEF = getDungeonById('magma-cavern')!;
/** A run whose roll drops the item, and whose boss does not ask to join. */
function hitFor({ id }: DungeonDef): number {
    for (let seed = 1; ; seed++) {
        if (formeItemRoll(seed, id) < BALANCE.formeItems.dropChance
            && bossRecruitRoll(seed, id) >= bossRecruitChance({ rankBonus: 1, itemBonus: 1 })) return seed;
    }
}
const HIT = hitFor(DEF);

const switches = BALANCE.formeItems as { dropsEnabled: boolean };
const shipped = switches.dropsEnabled;
beforeEach(() => {
    switches.dropsEnabled = true;
    TestBed.configureTestingModule({});
});
afterEach(() => void (switches.dropsEnabled = shipped));

async function win(options: { def?: DungeonDef; cleared?: boolean; mode?: 'isRaid' | 'isPit' | 'isStoryRun'; passed?: boolean; bag?: string[]; end?: string } = {}) {
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    const def = options.def ?? DEF;
    run.startRun(def, hitFor(def));
    if (options.mode) vi.spyOn(run, options.mode).mockReturnValue(true);
    const granted: { id: string; itemId: string }[] = [];
    let shown: ExpeditionResultsData | undefined;
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        trans: { instant: (key: string) => key },
        registerList: { askLine: () => undefined },
        run, db: new FakeDatabaseService(), auth: { accountVersion: 0 },
        session: { selfId: 'us', isActive: () => false, peers: () => [] },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        progress: { isCleared: () => options.cleared !== false },
        progression: { recordClear: async (_def: DungeonDef) => undefined },
        townRecords: { recordFoodRestock: async () => undefined, recordDungeonClear: async () => undefined },
        storyDirector: { recordFullClear: async () => undefined },
        grants: { grant: async (g: { id: string; itemId: string }) => void granted.push(g), owed: async () => [], outcomeOf: async () => null },
        crafting: { load: async () => new Set<string>(), learn: async () => [] },
        saveService: {
            getProfile: async () => ({ rankPoints: 0, storyFlags: {} }),
            mutateProfile: async (mutate: (p: object) => unknown) => void mutate({ storyFlags: {} }),
            getBag: async () => [], getStorage: async () => [], getRoster: async () => [],
            getLeader: async () => ({ heldItem: '' }),
            claimStoryReward: async () => ({ claimed: true, crossed: [] }),
            getMissions: async () => [],
            settleRunBag: async () => ({ toBag: [], toStorage: [], owed: [], moneyLost: 0, rpLost: 0 }),
            unstickAll: async () => 0,
            wasBossTaken: async () => false,
        },
        dialogService: {
            open: (component: unknown, config: { data: ExpeditionResultsData }) => {
                if (component === ExpeditionResultsDialogComponent) shown = config.data;
                return { closed: of(undefined) };
            },
        },
        dungeonTurnStore: {
            endReason: () => options.end ?? 'clear', endCause: () => null, floorNumber: () => run.totalFloors(), belly: () => 100,
            inventory: () => (options.bag ?? []).map(itemKey => ({ itemKey, count: 1 })),
            shopTheftValue: () => 0, runMoney: () => 0, addMessage: () => undefined,
        },
        syncService: { pushSnapshot: () => undefined },
        activeMissions: [], foundMissionItems: new Set(), missionClientSprites: new Map(),
        persistLeader: async () => undefined, collectPartySummary: () => [],
        cleanupTurnSystem: () => undefined, refundUnsentItems: () => undefined, changeScene: () => undefined,
    });
    const boss = (scene as unknown as { bossFloor: BossFloor }).bossFloor;
    boss.shinySlots = [];
    boss.bossPassedWithoutFight = options.passed === true;
    vi.spyOn(boss, 'maybeClaimRaidReward').mockResolvedValue(undefined);
    await (scene as unknown as { returnToHub(): Promise<void> }).returnToHub();
    return { granted, orbs: granted.filter(g => g.itemId === 'red_orb'), shown };
}

describe('a win over Groudon in Magma Cavern', () => {
    it('after the first clear, hands the Red Orb over and names it on the results', async () => {
        const { orbs, shown } = await win();
        expect(orbs).toEqual([{ id: `forme-item:magma-cavern:${HIT}`, itemId: 'red_orb', qty: 1, source: 'boss' }]);
        expect(shown?.formeItem).toEqual({ itemId: 'red_orb', species: 'Groudon' });
    });

    it.each([
        ['on the first clear', { cleared: false }],
        ['in a raid', { mode: 'isRaid' as const }],
        ['in the Pit', { mode: 'isPit' as const }],
        ['on a story run', { mode: 'isStoryRun' as const }],
        ['past a boss nobody fought', { passed: true }],
        ['with one in the bag already', { bag: ['red_orb'] }],
    ])('drops nothing %s', async (_when, options) => {
        const { orbs, shown } = await win(options);
        expect(orbs).toEqual([]);
        expect(shown?.formeItem).toBeUndefined();
    });

    it('a fusion tool comes the same way, from the boss its fusion names (doc 113 §3)', async () => {
        const fusions = BALANCE.fusions as { dropsEnabled: boolean };
        const fusionsShipped = fusions.dropsEnabled;
        const def = getDungeonById('solar-cave')!;
        try {
            fusions.dropsEnabled = true;
            const { granted, shown } = await win({ def });
            expect(granted).toContainEqual({ id: `forme-item:solar-cave:${hitFor(def)}`, itemId: 'n_solarizer', qty: 1, source: 'boss' });
            expect(shown?.formeItem).toEqual({ itemId: 'n_solarizer', species: 'Solgaleo' });
            fusions.dropsEnabled = false;
            expect((await win({ def })).shown?.formeItem).toBeUndefined();
        } finally {
            fusions.dropsEnabled = fusionsShipped;
        }
    });

    it('drops nothing while the switch is off', async () => {
        switches.dropsEnabled = false;
        expect((await win()).orbs).toEqual([]);
    });
});
