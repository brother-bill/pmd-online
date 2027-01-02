import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { carryBagIntoRun } from './carry-bag';
import { DungeonRunService } from '../services/dungeon-run.service';
import { DungeonTurnStore, type DungeonEndCause, type DungeonEndReason } from '../lib/turn-system/dungeon-turn.store';
import { collapseSettlement, handIsLost } from '../../../core/services/save/collapse-hands';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService, type PmdPitPartyMember, type PmdRosterEntry } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../shared/config/pit-config';
import { RAID_ID } from '../../../shared/config/raid-config';
import { AppEvents } from '../../../shared/events';
import type { ExpeditionResultsData } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import { useCollapseHeldItems } from '../../../../testing/collapse-held-items-switch';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

useRecruitReceipts(false);

/**
 * Which endings take held items (owner, 2027-01-02): the ones whose bag is
 * cut, except a story run. Driven over the scene's real `RETURN_TO_HUB`, the
 * real save service, run store and run service, as `raid-kick-settlement` is.
 */
const SEED = 4242;
/** The run's own salt, pinned so a test can pick who loses. */
const SALT = 9;
const WHERE = DUNGEON_REGISTRY[0];
const KEYS = { dungeon: WHERE.id, pit: PIT_ID, raid: RAID_ID };
type Place = keyof typeof KEYS;

/** An id whose hand this place's collapse takes, or keeps. */
function hand(place: Place, lost: boolean, tag: string): string {
    for (let n = 0; ; n++) if (handIsLost(collapseSettlement(KEYS[place], SEED, 1, SALT), `${tag}${n}`) === lost) return `${tag}${n}`;
}
const entry = (id: string, partySlot: number, heldItem: string | null, over: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id, species: 'Eevee', dexNo: 133, partySlot, heldItem, level: 20, xp: 0, moves: ['Tackle'], isBossRecruit: false, recruitedAt: '', ...over,
});

describe('which endings take held items', () => {
    let save: SaveService;
    let run: DungeonRunService;
    let store: InstanceType<typeof DungeonTurnStore>;
    let team: PmdRosterEntry[];

    /** The leader and a fainted partner lose theirs, the partner standing keeps its own, and the last one never came. */
    async function enter(place: Place): Promise<void> {
        team = [entry(hand(place, true, 'lead'), 0, 'griseous_core', { species: 'Giratina', dexNo: 487 }), entry(hand(place, false, 'ally'), 1, 'zinc_band'),
            entry(hand(place, true, 'down'), 2, 'iron_thorn'), entry(hand(place, true, 'home'), -1, 'power_band')];
        const db = fakeDatabaseService({
            bag: [{ itemId: 'oran_berry', qty: 4 }, { itemId: 'red_orb', qty: 1 }], roster: team.map(member => ({ ...member })) });
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db.service }] });
        save = TestBed.inject(SaveService);
        run = TestBed.inject(DungeonRunService);
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(16);
        if (place === 'raid') expect(run.startRaidRun({ weekKey: '2026-W49', raid: { boss: 'Kyogre', dexNo: 382, sourceDungeonId: WHERE.id }, source: 'server' }, SEED)).toBe(true);
        else if (place === 'pit') run.startPitRun(SEED);
        else run.startRun(WHERE, SEED);
        vi.spyOn(run, 'coatSalt').mockReturnValue(SALT);
        await carryBagIntoRun(save, store, run.isActive());
    }

    async function end(reason: DungeonEndReason, extra: Record<string, unknown> = {}, cause: DungeonEndCause | null = null) {
        if (cause) store.setEndReason(reason, null, cause);
        else store.setEndReason(reason);
        const open = vi.fn(() => ({ closed: of(undefined) }));
        const handlers = new Map<string, () => Promise<void>>();
        const settled = vi.spyOn(save, 'settleRunBag');
        const [leaderEntry, ally] = team;
        const scene = {
            run, dungeonTurnStore: store, saveService: save, input: {},
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            onBus: (event: string, handler: () => Promise<void>) => handlers.set(event, handler),
            persistLeader: async () => {},
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            leaderEntry, allyRoster: new Map([[ally.id, ally]]), faintedBefore: new Set([team[2].id]),
            collectPartySummary: () => [leaderEntry, ally].map(({ id, heldItem }) => ({ rosterId: id, heldItem })),
            activeMissions: [], missionClientSprites: new Map(),
            db: TestBed.inject(DatabaseService),
            syncService: { pushSnapshot: async () => {} },
            cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(),
            dialogService: { open }, changeScene: vi.fn(),
            maybePostRescue: async () => false, pitPartyToSave: () => ({}),
            applyCollapsePenalty: DungeonScene.prototype['applyCollapsePenalty'],
            ...extra,
        } as unknown as DungeonScene;
        DungeonScene.prototype['setupEventHandlers'].call(scene);
        await handlers.get(AppEvents.RETURN_TO_HUB)!();
        const call = open.mock.calls[0] as unknown as [unknown, { data: ExpeditionResultsData }] | undefined;
        return { results: call?.[1].data, settled };
    }

    const hands = async () => {
        const roster = new Map((await save.getRoster()).map(member => [member.id, member.heldItem]));
        return team.map(({ id }) => roster.get(id));
    };
    const stored = async () => (await save.getStorage()).map(({ itemId }) => itemId).sort();
    const WHOLE = ['griseous_core', 'zinc_band', 'iron_thorn', 'power_band'];
    /** The run as `over` says it is, for a kind of run that leaves by a door of its own. */
    const as = (over: Partial<Record<keyof DungeonRunService, unknown>>) => Object.assign(Object.create(run) as DungeonRunService, over);

    describe('switched on', () => {
        useCollapseHeldItems(true);

        it.each(['dungeon', 'pit', 'raid'] as const)('a team that falls in the %s: each hand by its own draw, named on the results', async place => {
            await enter(place);
            const { results } = await end('defeat');
            expect(await hands()).toEqual([null, 'zinc_band', null, 'power_band']);
            expect(results).toMatchObject({ outcome: 'collapse', heldLost: [{ itemId: 'griseous_core', name: 'Giratina' }, { itemId: 'iron_thorn', name: 'Eevee' }] });
            // The team's own card no longer shows what it lost, and the count stays the bag's: 2 Oran Berries and the orb
            expect(results?.party?.map(({ heldItem }) => heldItem)).toEqual([null, 'zinc_band']);
            expect(results?.lootLostQty).toBe(3);
            expect(await stored()).toEqual(['oran_berry']);
            expect((await save.getRoster()).length).toBe(4);
        });

        it.each([
            ['a walk-out', 'dungeon', 'escape', null],
            ['a raid the wind ended', 'raid', 'defeat', 'wind'],
        ] as const)('%s takes nothing', async (_way, place, reason, cause) => {
            await enter(place);
            const { results, settled } = await end(reason, {}, cause);
            expect(results?.heldLost).toBeUndefined();
            expect(settled.mock.lastCall?.[2]).not.toHaveProperty('fell');
            expect(await hands()).toEqual(WHOLE);
            expect((await save.getBag()).map(({ itemId }) => itemId).sort()).toEqual(['oran_berry', 'red_orb']);
        });

        it('an SOS takes nothing while it waits', async () => {
            await enter('dungeon');
            const { results, settled } = await end('defeat', { maybePostRescue: async () => true });
            expect(results?.outcome).toBe('sos');
            expect(settled).not.toHaveBeenCalled();
            expect(await hands()).toEqual(WHOLE);
        });

        it('a story run cuts the bag as it always has, and spares its hands and its form items', async () => {
            await enter('dungeon');
            const { results } = await end('defeat', { run: as({ isStoryRun: () => true }) });
            expect(results).toMatchObject({ outcome: 'collapse', lootLostQty: 2 });
            expect(results?.heldLost).toBeUndefined();
            expect(await hands()).toEqual(WHOLE);
            expect(await stored()).toEqual(['oran_berry', 'red_orb']);
        });

        it.each([
            ['a dojo bout', { dojoBout: () => ({}) }, 'finishDojoBout'],
            ['a friendly spar', { sparring: () => true }, 'leaveSparArena'],
            ['a Daily or Weekly run', { isSeeded: () => true }, 'finishSeededRun'],
        ] as const)('%s leaves by its own door and settles nothing', async (_kind, over, door) => {
            await enter('dungeon');
            const leave = vi.fn(async () => {});
            const { results, settled } = await end('defeat', { run: as(over), [door]: leave });
            expect(leave).toHaveBeenCalledOnce();
            expect(results).toBeUndefined();
            expect(settled).not.toHaveBeenCalled();
            expect(await hands()).toEqual(WHOLE);
        });

        it('in a party the leader went alone: the partners in town keep theirs', async () => {
            await enter('dungeon');
            await end('defeat', { allyRoster: new Map(), faintedBefore: new Set() });
            expect(await hands()).toEqual([null, ...WHOLE.slice(1)]);
        });

        it('a member sent home on the way is not of the team that fell', async () => {
            await enter('dungeon');
            run.noteSentHome(team[2].id);
            await end('defeat');
            expect(await hands()).toEqual([null, ...WHOLE.slice(1)]);
        });

        it('a Pit copy whose Pokémon had left the team: what it held is gone, or in storage, never both', async () => {
            await enter('pit');
            const copy = (rosterId: string, heldItem: string): PmdPitPartyMember =>
                ({ rosterId, species: 'Pichu', dexNo: 172, level: 5, xp: 0, moves: [], heldItem, handOwn: true });
            const { results } = await end('defeat', {
                pitPartyToSave: () => ({ pitParty: [copy(hand('pit', true, 'gone'), 'power_band'), copy(hand('pit', false, 'stays'), 'special_band')] }) });
            expect(results?.heldLost).toContainEqual({ itemId: 'power_band', name: 'Pichu' });
            expect(await stored()).toEqual(['oran_berry', 'special_band']);
            expect(results?.lootBanked.map(({ itemId }) => itemId)).toEqual(['oran_berry', 'special_band']);
        });

        it('a Pit copy with a hand of its own never reaches the hand of a Pokémon that goes by its id', async () => {
            await enter('pit');
            const { rosterId, ...own } = { rosterId: team[0].id, species: 'Giratina', dexNo: 487, level: 5, xp: 0, moves: [], heldItem: null, handOwn: true };
            await end('defeat', { pitResumeParty: [{ rosterId, ...own }] });
            expect((await hands())[0]).toBe('griseous_core');
        });

        it('the parked run names the partners that fainted, on the leader\'s row', async () => {
            await enter('dungeon');
            const body = (id: string) => ({ id, stats: { hp: 5, maxHp: 9 }, moves: [], statuses: [] });
            const scene = {
                run, leaderEntry: team[0], playerAdapter: body('player'), allyRoster: new Map([[team[1].id, team[1]]]),
                entityGrid: { getAllAllies: () => [body(team[1].id)] }, faintedBefore: new Set([team[2].id]), pendingVitalsRestore: null,
            } as unknown as DungeonScene;
            const party = DungeonScene.prototype['snapshotPartyVitals'].call(scene);
            expect(party.map(({ rosterId, fallen }) => [rosterId, fallen])).toEqual([[team[0].id, [team[2].id]], [team[1].id, undefined]]);
        });
    });

    describe('switched off, as shipped', () => {
        useCollapseHeldItems(false);

        it.each(['dungeon', 'pit', 'raid'] as const)('a team that falls in the %s keeps what it holds, and a form item in the bag', async place => {
            await enter(place);
            const { results, settled } = await end('defeat');
            expect(await hands()).toEqual(WHOLE);
            expect(results?.heldLost).toBeUndefined();
            expect(results?.lootLostQty).toBe(2);
            expect(settled.mock.lastCall?.[2]).not.toHaveProperty('fell');
            expect(await stored()).toEqual(['oran_berry', 'red_orb']);
        });
    });

    beforeEach(() => vi.restoreAllMocks());
});
