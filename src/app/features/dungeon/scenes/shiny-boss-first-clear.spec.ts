import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { NEVER, of } from 'rxjs';

import { FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import type { PmdRunState } from '../../../core/services/database/database.service';
import { getDungeonById, type DungeonDef } from '../../../shared/config/dungeon-registry';
import { bossWasTaken, withBossTaken, type BossMet, type PmdBossesTakenRecord } from '../../../shared/lib/boss-taken/boss-taken';
import { ExpeditionResultsDialogComponent } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import { bossRecruitChance, bossRecruitRoll } from '../lib/progression';
import { DungeonRunService } from '../services/dungeon-run.service';
import { parkedRunResume } from '../services/parked-resume';
import type { BossFloor } from './boss-floor';
import { DungeonScene } from './dungeon.scene';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * A shiny boss also asks to join on the player's first clear of its dungeon
 * (owner, 2026-12-23; doc 03 §2): the next run rolls a new coat, so the
 * player could not go back for it. A plain boss still asks on a revisit only,
 * on the shared roll. In a boss that fights as a group only the shiny members
 * ask, each once, and a plain one never does.
 *
 * Every case runs the scene's real settlement (`returnToHub`) into the real
 * `BossFloor.maybeRecruitBoss`, over the real run service and the database's
 * run-state methods. The clear is recorded as the settlement records it, so a
 * resume here is a revisit, as it is in the game.
 */

const DEF = getDungeonById('mt-thunder')!;
const GROUP = getDungeonById('tiny-woods')!;

const seedWhere = (def: DungeonDef, asks: (roll: number) => boolean): number => {
    for (let seed = 1; ; seed++) if (asks(bossRecruitRoll(seed * 7919, def.id))) return seed * 7919;
};
/** A run seed whose shared roll asks at the plain chance, and one that refuses the best. */
const ASKING = seedWhere(DEF, roll => roll < bossRecruitChance());
const REFUSING = seedWhere(DEF, roll => roll >= bossRecruitChance({ rankBonus: 1, itemBonus: 1 }));

const SHINY_TITLE = 'story.dungeon.recruit.title-shiny';
const PLAIN_TITLE = 'story.dungeon.boss.recruit.title';
const ENTRANT = { peerId: 'peer', location: 'dungeon' };

interface ClearOptions {
    def?: DungeonDef;
    seed?: number;
    shiny?: boolean;
    /** Which members of a group are shiny; `shiny` is slot 0. */
    shinySlots?: readonly number[];
    /** One answer for every offer, or one an offer in turn. */
    accept?: boolean | readonly boolean[];
    passed?: boolean;
    full?: boolean;
    /** Room on the roster for this many more. */
    room?: number;
    owned?: boolean;
    party?: boolean;
    raid?: boolean;
    storyRun?: boolean;
    pit?: boolean;
    /** The "joined" box stays up: the reload comes while it does. */
    boxStaysUp?: boolean;
    /** Resume this parked row instead of starting a run. */
    from?: PmdRunState;
}

/** One save on one device, across clears and reloads. */
function device(cleared: readonly string[] = []) {
    const db = new FakeDatabaseService();
    const clearedIds = new Set(cleared);
    const roster: { species: string; shiny: boolean }[] = [];
    let bossesTaken: PmdBossesTakenRecord | undefined;
    const rowOf = async (id: string) => (await db.getRunState(id)) as PmdRunState | null;

    /** Beat the boss of a run and settle it. */
    async function clear(options: ClearOptions = {}) {
        const def = options.def ?? DEF;
        const run = TestBed.runInInjectionContext(() => new DungeonRunService());
        run.startRun(def, options.from?.runSeed ?? options.seed ?? REFUSING);
        if (options.from) run.setResume(parkedRunResume(options.from, options.from.floorNumber));
        const floor = run.totalFloors();
        await db.saveRunState({
            dungeonId: def.id, runSeed: run.runSeed(), floorNumber: floor, belly: 80, inventory: [], money: 0,
            status: 'active', rescueJobId: null, ...run.coatRecord(floor),
        });
        if (options.raid) vi.spyOn(run, 'isRaid').mockReturnValue(true);
        if (options.pit) vi.spyOn(run, 'isPit').mockReturnValue(true);
        if (options.storyRun) vi.spyOn(run, 'isStoryRun').mockReturnValue(true);

        /** What the settlement did, in order. */
        const steps: string[] = [];
        const offers: string[] = [];
        const log: string[] = [];
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            trans: { instant: (key: string) => key },
            registerList: { askLine: () => undefined },
            run, db, auth: { accountVersion: 0 },
            session: { selfId: 'us', isActive: () => options.party === true, peers: () => (options.party ? [ENTRANT] : []) },
            crashReports: { reportRejection: () => () => undefined },
            progress: { isCleared: (id: string) => clearedIds.has(id) },
            progression: { recordClear: async (d: DungeonDef) => { clearedIds.add(d.id); steps.push('clear'); } },
            townRecords: { recordFoodRestock: async () => undefined, recordDungeonClear: async () => undefined },
            storyDirector: { recordFullClear: async () => undefined },
            grants: { grant: async (g: { source: string }) => void steps.push(`grant:${g.source}`) },
            crafting: { load: async () => new Set<string>(), learn: async () => [] },
            saveService: {
                hasBossRecruit: async (species: string) => options.owned === true || roster.some(p => p.species === species),
                getProfile: async () => ({ rankPoints: 0 }),
                getLeader: async () => ({ heldItem: '' }),
                canAddToRoster: async () => options.full !== true && roster.length < (options.room ?? Infinity),
                getRosterEntry: async () => undefined,
                addToRoster: async (species: string, _level: number, o: { shiny?: boolean }) => {
                    roster.push({ species, shiny: o.shiny === true });
                    return {};
                },
                noteBossTaken: async (boss: BossMet, taken: boolean) => {
                    bossesTaken = withBossTaken(bossesTaken, boss, taken);
                },
                wasBossTaken: async (boss: BossMet) => bossWasTaken(bossesTaken, boss),
                claimStoryReward: async () => { steps.push('rp'); return { claimed: true, crossed: [] }; },
                getMissions: async () => [],
                settleRunBag: async () => ({ toBag: [], toStorage: [], owed: [], moneyLost: 0, rpLost: 0 }),
                unstickAll: async () => 0,
            },
            dialogService: {
                confirm: async (o: { title: string }) => {
                    steps.push('offer');
                    offers.push(o.title);
                    const { accept } = options;
                    return typeof accept === 'object' ? accept[offers.length - 1] : accept !== false;
                },
                open: (component: unknown) => {
                    const results = component === ExpeditionResultsDialogComponent;
                    if (results) steps.push('results');
                    return { closed: options.boxStaysUp && !results ? NEVER : of(undefined) };
                },
            },
            dungeonTurnStore: {
                endReason: () => 'clear', endCause: () => null, inventory: () => [], floorNumber: () => floor, belly: () => 100,
                shopTheftValue: () => 0, runMoney: () => 0, addMessage: (key: string) => void log.push(key),
            },
            syncService: { pushSnapshot: () => undefined },
            activeMissions: [], foundMissionItems: new Set(), missionClientSprites: new Map(),
            persistLeader: async () => undefined, collectPartySummary: () => [],
            cleanupTurnSystem: () => undefined, refundUnsentItems: () => undefined, changeScene: () => undefined,
        });
        const boss = (scene as unknown as { bossFloor: BossFloor }).bossFloor;
        boss.shinySlots = options.shinySlots ?? (options.shiny ? [0] : []);
        boss.bossPassedWithoutFight = options.passed === true;
        const raidReward = vi.spyOn(boss, 'maybeClaimRaidReward').mockResolvedValue(undefined);
        const settled = (scene as unknown as { returnToHub(): Promise<void> }).returnToHub();
        if (!options.boxStaysUp) await settled;
        return { offers, log, steps, raidReward, settled };
    }
    return { clear, roster, rowOf, clearedIds };
}

beforeEach(() => void TestBed.configureTestingModule({}));

describe('the first clear of a dungeon', () => {
    it('a shiny boss asks, whatever the roll, and joins shiny', async () => {
        const d = device();
        const { offers } = await d.clear({ shiny: true, seed: REFUSING });
        expect(offers).toEqual([SHINY_TITLE]);
        expect(d.roster).toEqual([{ species: DEF.boss.species, shiny: true }]);
    });

    it('a plain boss does not ask, even on a roll that would on a revisit', async () => {
        const d = device();
        const { offers, log } = await d.clear({ seed: ASKING });
        expect(offers).toEqual([]);
        expect(log).toEqual([]);
        expect(d.roster).toEqual([]);
    });

    it('the clear and the first-clear rewards are given before the offer, and the results follow it', async () => {
        const { steps } = await device().clear({ shiny: true });
        const offer = steps.indexOf('offer');
        expect(offer).toBeGreaterThan(-1);
        for (const step of ['clear', 'grant:boss', 'rp', 'grant:clear']) {
            expect(steps.indexOf(step), step).toBeGreaterThan(-1);
            expect(steps.indexOf(step), step).toBeLessThan(offer);
        }
        expect(steps.at(-1)).toBe('results');
    });

    it('declined, it adds nothing and the clear still stands', async () => {
        const d = device();
        const { offers, log, steps } = await d.clear({ shiny: true, accept: false });
        expect(offers).toHaveLength(1);
        expect(d.roster).toEqual([]);
        expect(log).toEqual(['dungeon.log.recruit.boss-declined']);
        expect(d.clearedIds.has(DEF.id)).toBe(true);
        expect(steps).toContain('grant:clear');
        expect(steps.at(-1)).toBe('results');
    });

    it('a full roster refuses it', async () => {
        const d = device();
        const { offers, log } = await d.clear({ shiny: true, full: true });
        expect(offers).toEqual([]);
        expect(log).toEqual(['story.register.cap.boss']);
        expect(d.roster).toEqual([]);
    });
});

describe('a revisit is as it was', () => {
    it.each([
        ['a plain boss asks on a roll that asks', false, ASKING, [PLAIN_TITLE]],
        ['a plain boss stays silent on a roll that refuses', false, REFUSING, []],
        ['a shiny boss asks on a roll that refuses', true, REFUSING, [SHINY_TITLE]],
    ] as const)('%s', async (_what, shiny, seed, offered) => {
        const d = device([DEF.id]);
        expect((await d.clear({ shiny, seed })).offers).toEqual(offered);
        expect(d.roster).toHaveLength(offered.length);
    });
});

describe('who never asks, shiny or not', () => {
    it.each([
        ['a boss passed without a fight on a first clear', [], { passed: true }],
        ['a boss passed without a fight on a revisit', [DEF.id], { passed: true }],
        ['a story run', [], { storyRun: true }],
        ['a Pit run', [], { pit: true }],
    ] as const)('%s', async (_what, cleared, options) => {
        const d = device(cleared);
        expect((await d.clear({ ...options, shiny: true })).offers).toEqual([]);
        expect(d.roster).toEqual([]);
    });

    it('a raid pays its own reward and no boss offer', async () => {
        const d = device();
        const { offers, raidReward } = await d.clear({ raid: true, shiny: true });
        expect(raidReward).toHaveBeenCalledOnce();
        expect(offers).toEqual([]);
    });
});

describe('a boss that fights as a group', () => {
    const SHINY = { species: GROUP.boss.species, shiny: true };
    const ASKED = seedWhere(GROUP, roll => roll < bossRecruitChance());
    const VISITS = [['a first clear', []], ['a revisit', [GROUP.id]]] as const;

    describe.each(VISITS)('on %s', (_visit, cleared) => {
        it.each([['solo', false], ['in a party', true]] as const)('%s: only the shiny members ask, each once, and join shiny', async (_who, party) => {
            for (const shinySlots of [[], [0], [1], [0, 1]]) {
                const d = device(cleared);
                const { offers, log, steps } = await d.clear({ def: GROUP, party, shinySlots, seed: ASKED });
                expect(offers, String(shinySlots)).toEqual(shinySlots.map(() => SHINY_TITLE));
                expect(d.roster).toEqual(shinySlots.map(() => SHINY));
                expect(log).toEqual([]);
                expect(steps.at(-1)).toBe('results');
            }
        });
    });

    it('in a party, a member who already had one is not asked by either, and is told once; solo it is asked', async () => {
        const owned = { def: GROUP, shinySlots: [0, 1], owned: true };
        const party = await device().clear({ ...owned, party: true });
        expect(party.offers).toEqual([]);
        expect(party.log).toEqual(['dungeon.log.recruit.boss-owned-party']);
        expect((await device().clear(owned)).offers).toHaveLength(2);
    });

    it('a full roster refuses, once in the log, and one with room for one takes one', async () => {
        const full = await device().clear({ def: GROUP, shinySlots: [0, 1], full: true });
        expect(full.offers).toEqual([]);
        expect(full.log).toEqual(['story.register.cap.boss']);

        const d = device();
        const one = await d.clear({ def: GROUP, shinySlots: [0, 1], room: 1 });
        expect(one.offers).toHaveLength(1);
        expect(one.log).toEqual(['story.register.cap.boss']);
        expect(d.roster).toEqual([SHINY]);
    });

    it.each([
        ['the first', [false, true]],
        ['the second', [true, false]],
    ] as const)('%s declined: the other one still joins', async (_which, accept) => {
        const d = device();
        const { offers, log } = await d.clear({ def: GROUP, shinySlots: [0, 1], accept });
        expect(offers).toHaveLength(2);
        expect(log).toEqual(['dungeon.log.recruit.boss-declined']);
        expect(d.roster).toEqual([SHINY]);
    });

    it('a declined one may ask again on a resume, and the one that joined does not', async () => {
        const d = device();
        const group = { def: GROUP, shinySlots: [0, 1] };
        await d.clear({ ...group, accept: [false, true], boxStaysUp: true });
        await vi.waitFor(() => expect(d.roster).toHaveLength(1));
        const row = (await d.rowOf(GROUP.id))!;
        expect(row.bossTakenFloor).toBeUndefined();
        const again = await d.clear({ ...group, from: row });
        expect(again.offers).toEqual([SHINY_TITLE]);
        expect(d.roster).toEqual([SHINY, SHINY]);
    });

    it.each([['solo', false], ['in a party', true]] as const)('%s: a reload on the first one\'s "joined" box asks for the second alone, then for neither', async (_who, party) => {
        const d = device();
        const group = { def: GROUP, shinySlots: [0, 1], party };
        await d.clear({ ...group, boxStaysUp: true });
        await vi.waitFor(() => expect(d.roster).toHaveLength(1));
        const row = (await d.rowOf(GROUP.id))!;
        // One of two: the floor is not settled yet
        expect(row.bossTakenFloor).toBeUndefined();

        const again = await d.clear({ ...group, from: row, boxStaysUp: true });
        await vi.waitFor(() => expect(d.roster).toHaveLength(2));
        expect(again.offers).toEqual([SHINY_TITLE]);

        const settled = (await d.rowOf(GROUP.id))!;
        expect(settled.bossTakenFloor).toBe(settled.floorNumber);
        const third = await d.clear({ ...group, from: settled });
        expect(third.offers).toEqual([]);
        expect(d.roster).toHaveLength(2);
    });
});

describe('in a party, each member is judged on their own save', () => {
    it.each([
        ['their first clear, plain boss: not asked', [], false, []],
        ['their revisit, plain boss: asked on the roll', [DEF.id], false, [PLAIN_TITLE]],
        ['their first clear, shiny boss: asked', [], true, [SHINY_TITLE]],
        ['their revisit, shiny boss: asked', [DEF.id], true, [SHINY_TITLE]],
    ] as const)('%s', async (_what, cleared, shiny, offered) => {
        const { offers } = await device(cleared).clear({ party: true, shiny, seed: ASKING });
        expect(offers).toEqual(offered);
    });

    it('a member who already has that boss is not asked on a first clear either (#7036)', async () => {
        const d = device();
        const { offers, log } = await d.clear({ party: true, shiny: true, owned: true });
        expect(offers).toEqual([]);
        expect(log).toEqual(['dungeon.log.recruit.boss-owned-party']);
        expect(d.roster).toEqual([]);
        // Solo, owning one stops nothing
        expect((await device().clear({ shiny: true, owned: true })).offers).toEqual([SHINY_TITLE]);
    });
});

describe('a reload during the first clear (#7656)', () => {
    it('a shiny that joined is not offered again by the resume, which is a revisit by then', async () => {
        const d = device();
        const first = await d.clear({ shiny: true, boxStaysUp: true });
        await vi.waitFor(() => expect(d.roster).toHaveLength(1));
        expect(first.offers).toEqual([SHINY_TITLE]);
        expect(first.steps).not.toContain('results');
        expect(d.clearedIds.has(DEF.id)).toBe(true);

        const row = (await d.rowOf(DEF.id))!;
        expect(row.bossTakenFloor).toBe(row.floorNumber);
        const again = await d.clear({ shiny: true, from: row });
        expect(again.offers).toEqual([]);
        expect(again.steps.at(-1)).toBe('results');
        expect(d.roster).toHaveLength(1);
    });
});

it('a new run forgets the last guardian\'s coat', () => {
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run: { dungeon: () => null },
    });
    const boss = (scene as unknown as { bossFloor: BossFloor }).bossFloor;
    Object.assign(boss, { decideBossVisit: async () => 'first', decideBossRewardOwed: async () => false });
    boss.shinySlots = [0];
    boss.beginRun();
    expect(boss.guardianShiny).toBe(false);
});
