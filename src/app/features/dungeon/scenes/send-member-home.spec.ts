import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';

import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { provideGameClock } from '../../../core/services/clock/game-clock';
import { DatabaseService, type PmdRosterEntry, type PmdRunState } from '../../../core/services/database/database.service';
import { RegistryService } from '../../../core/services/registry/registry.service';
import { SaveService } from '../../../core/services/save/save.service';
import { FakeCollection, FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import { SyncService } from '../../../core/services/sync/sync.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { campOwnedFlag, habitatOf } from '../../../shared/lib/camp-housing/camp-housing';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createRosterStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { carriedItemCounts } from '../lib/floor-gains';
import { DungeonRunService } from '../services/dungeon-run.service';
import { parkedRunResume } from '../services/parked-resume';
import { DungeonScene } from './dungeon.scene';

/**
 * Party → Send home (owner, 2026-12-29): a member leaves the floor and the
 * team for storage, for the rest of the run. The scene's seams over the real
 * run, store, grid and save, and the engine's own removal; the parked row
 * goes through the fake collections, as after a reload.
 */

const DEF = getDungeonById('tiny-woods')!;
type Any = Record<string, (...args: unknown[]) => unknown>;
const call = (scene: object, name: string, ...args: unknown[]) => (DungeonScene.prototype as unknown as Any)[name].call(scene, ...args);

let db: FakeDatabaseService;
let save: SaveService;

const entryOf = async (id: string) => (await save.getRoster()).find(entry => entry.id === id)!;
const row = async () => (await db.getRunState(DEF.id)) as PmdRunState;
const newRun = () => TestBed.runInInjectionContext(() => new DungeonRunService());

function bodyOf(entry: PmdRosterEntry, x: number, leader = false): DungeonEntity {
    return {
        id: leader ? 'player' : entry.id, speciesName: entry.species, pokemonId: '0025', position: { x, y: 3 }, direction: 'down',
        isAlly: true, isPlayer: leader, isRosterMember: !leader, stats: createRosterStats(entry), moves: [...entry.moves], statuses: [],
        heldItem: entry.heldItem, heldItemSticky: entry.heldItemSticky === true, destroy: vi.fn(),
    } as unknown as DungeonEntity;
}

/** The whole team of three on a floor, the home bag's Oran Berries in the run's bag. */
async function floor({ kind = 'expedition', peers = [] as string[] } = {}) {
    const run = newRun();
    if (kind === 'pit') run.startPitRun(7);
    else run.startRun(DEF, 7);
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.resumeRunState(2, 80, [{ itemKey: 'oran_berry', count: 3 }]);
    store.setPhase('player');
    const [leader, ...team] = await save.getParty();
    const grid = new EntityGrid();
    const player = bodyOf(leader, 1, true);
    const bodies = team.map((entry, i) => bodyOf(entry, i + 2));
    const guest = { ...bodyOf(team[0], 6), id: 'guest-tangela', isRosterMember: undefined } as DungeonEntity;
    const client = { ...bodyOf(team[0], 7), id: 'escort-m1', isRosterMember: undefined } as DungeonEntity;
    for (const body of [player, ...bodies, guest, client]) grid.add(body);
    // The engine's removal, over this grid; what it does for others on the floor is `send-home.spec.ts`'s
    const engine = Object.assign(Object.create(TurnEngine.prototype) as object, {
        entityGrid: grid, playerAdapter: player, enemies: [], store: { syncEntities: vi.fn() }, regularOnlyMarks: new Map(),
        ppTracker: { removeEntity: vi.fn() }, snapshotEntities: () => [], syncExclusiveGrants: vi.fn(),
        announceNeutralizingGas: vi.fn(), checkAnnihilationVictory: vi.fn(),
        playerPromptOpen: () => open.prompt, getPpSnapshot: () => [4], getMoveLinks: () => [], getTurnsOnFloor: () => 9,
    });
    const open = { prompt: true };
    const log: { key: string; params?: Record<string, unknown> }[] = [];
    vi.spyOn(store, 'addMessage').mockImplementation((key: unknown, params?: unknown) => void log.push({ key: key as string, params: params as Record<string, unknown> }));
    /** Every call a floor link would hear. */
    const sent: string[] = [];
    const floorSync = new Proxy({}, { get: (_target, name) => () => void sent.push(String(name)) });
    const letGo = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run, db, dungeonTurnStore: store, saveService: save, entityGrid: grid, playerAdapter: player, turnEngine: engine, leaderEntry: leader,
        allyRoster: new Map(team.map(entry => [entry.id, entry])), allyCarry: new Map(), cutsceneActive: false, bossIntroActive: false,
        session: { isActive: () => peers.length > 0, peers: () => peers.map(peerId => ({ peerId })), selfId: 'me' }, floorSync,
        dialogService: { holdModal: () => letGo }, crashReports: { reportRejection: () => () => undefined },
        dungeonState: { getLootedTiles: () => ['1,1'], getTrapUses: () => ({}) }, auth: { accountVersion: 1 },
    });
    store.markFloorArrival(carriedItemCounts(store.inventory(), [player, ...bodies].map(body => ({ rosterId: body.id, heldItem: body.heldItem }))));
    return {
        run, store, grid, engine, scene, log, sent, open, letGo,
        body: (id: string) => grid.getAllAllies().find(ally => ally.id === id),
        send: (id: string) => call(scene, 'sendMemberHome', id) as Promise<string | null>,
        park: () => call(scene, 'quicksaveRun') as Promise<boolean>,
    };
}

async function member(id: string, partySlot: number, over: object = {}): Promise<void> {
    await db.store['pmdRoster'].insert({
        id, species: 'Pikachu', dexNo: 25, level: 8, xp: 3, moves: ['Thunder Shock'], heldItem: null, partySlot,
        isBossRecruit: false, recruitedAt: '2026-12-01T00:00:00.000Z', ...over,
    });
}

beforeEach(async () => {
    db = new FakeDatabaseService();
    db.extras['pmdTownRecords'] = new FakeCollection('id');
    TestBed.configureTestingModule({ providers: [
        provideGameClock(),
        { provide: DatabaseService, useValue: db },
        { provide: PmdAuthService, useValue: { user: () => null, accountId: () => null, accountVersion: 0, isSignedIn: () => false, sessionStarted$: NEVER } },
        { provide: SyncService, useValue: { pushSnapshot: async () => true } },
        { provide: RegistryService, useValue: {} },
    ] });
    save = TestBed.inject(SaveService);
    await member('hero', 0);
    await member('spark', 1, { nickname: 'Sparky', heldItem: 'zinc_band' });
    await member('bolt', 2);
    await save.updateProfile({ heroRosterId: 'hero', storyFlags: { [campOwnedFlag(habitatOf('Pikachu'))]: true } });
});
afterEach(() => vi.restoreAllMocks());

describe('sending a member home', () => {
    it('takes it off the floor and the team, into storage with what it has now', async () => {
        const h = await floor();
        const body = h.body('spark')!;
        Object.assign(body.stats, { level: 11, xp: 40 });
        body.moves = ['Thunder Shock', 'Growl'];
        expect(await h.send('spark')).toBeNull();

        expect(h.body('spark')).toBeUndefined();
        expect(body.destroy).toHaveBeenCalled();
        expect(h.grid.getAt({ x: 2, y: 3 })).toBeUndefined();
        expect(await entryOf('spark')).toMatchObject({
            partySlot: -1, level: 11, xp: 40, moves: ['Thunder Shock', 'Growl'], pp: [4], heldItem: 'zinc_band', nickname: 'Sparky',
        });
        expect((await save.getParty()).map(entry => entry.id)).toEqual(['hero', 'bolt']);
        expect(h.log.at(-1)).toMatchObject({ key: 'dungeon.log.recruit.stored', params: { name: { name: 'Sparky' } } });
        expect(h.letGo).toHaveBeenCalledOnce();
    });

    it('leaves the place open for the next recruit', async () => {
        const h = await floor();
        await h.send('spark');
        expect((await save.addToRoster('Pikachu', 4, { origin: 'wild' })).partySlot).toBe(1);
    });

    it('changes nothing when the save cannot take it, and says so', async () => {
        const h = await floor();
        const before = await save.getRoster();
        vi.spyOn(save, 'updateRosterEntry').mockRejectedValue(new Error('the disk is full'));
        expect(await h.send('spark')).toBe('not-stored');
        expect(await save.getRoster()).toEqual(before);
        expect(h.body('spark')?.stats.hp).toBeGreaterThan(0);
        expect(h.run.sentHome()).toEqual([]);
        expect(await row()).toBeNull();
        expect(h.letGo).toHaveBeenCalledOnce();
    });

    it.each([
        ['the leader', 'player', () => undefined],
        ['a story guest', 'guest-tangela', () => undefined],
        ['a client', 'escort-m1', () => undefined],
        ['one that is not here', 'nobody', () => undefined],
        ['a member that fainted', 'spark', (h: Awaited<ReturnType<typeof floor>>) => { h.body('spark')!.stats.hp = 0; }],
        ['anybody between two turns', 'spark', (h: Awaited<ReturnType<typeof floor>>) => { h.open.prompt = false; }],
        ['anybody during a cutscene', 'spark', (h: Awaited<ReturnType<typeof floor>>) => { Object.assign(h.scene, { cutsceneActive: true }); }],
    ])('refuses %s', async (_who, id, arrange) => {
        const h = await floor();
        arrange(h);
        expect(await h.send(id)).toBe('not-your-turn');
        expect((await save.getParty()).map(entry => entry.id)).toEqual(['hero', 'spark', 'bolt']);
    });

    it('refuses the Pit, whose team are copies', async () => {
        const h = await floor({ kind: 'pit' });
        expect(await h.send('spark')).toBe('not-your-turn');
        expect((await entryOf('spark')).partySlot).toBe(1);
    });

    it('one asked for twice goes once', async () => {
        const h = await floor();
        expect(await Promise.all([h.send('spark'), h.send('bolt')])).toEqual([null, 'not-your-turn']);
        expect((await save.getParty()).map(entry => entry.id)).toEqual(['hero', 'bolt']);
    });

    it('nothing goes out over the party link: no other game has a body of ours', async () => {
        const h = await floor({ peers: ['them'] });
        expect(await h.send('spark')).toBeNull();
        expect(h.sent).toEqual([]);
    });
});

describe('nothing is lost or doubled', () => {
    /** Every copy of an item there is: the hands on the roster and the parked bag. */
    const copies = async (itemKey: string) =>
        (await save.getRoster()).filter(entry => entry.heldItem === itemKey).length +
        ((await row())?.inventory ?? []).filter(stack => stack.itemKey === itemKey).reduce((sum, stack) => sum + stack.count, 0);

    it('a reload right after: an item handed over on this floor is in its hand, and out of the bag', async () => {
        const h = await floor();
        await h.park();
        // The bag's berry goes into its hand, as Give does: the parked row still has three
        h.store.removeFromInventory('oran_berry');
        const bolt = h.body('bolt')!;
        bolt.heldItem = 'oran_berry';
        await save.updateRosterEntry('bolt', { heldItem: 'oran_berry' });
        await h.send('bolt');

        expect((await row()).inventory).toEqual([{ itemKey: 'oran_berry', count: 2, sticky: false }]);
        expect((await row()).party?.map(vitals => vitals.rosterId)).toEqual(['hero', 'spark']);
        await save.settleParkedHands();
        expect((await entryOf('bolt')).heldItem).toBe('oran_berry');
        expect(await copies('oran_berry')).toBe(3);
        expect(await copies('zinc_band')).toBe(1);
    });

    it('a page that closes before the row is written over resumes the older bag, with the older hand', async () => {
        const h = await floor();
        await h.park();
        h.store.removeFromInventory('oran_berry');
        h.body('bolt')!.heldItem = 'oran_berry';
        Object.assign(h.scene, { quicksaveRun: async () => { throw new Error('the page closed'); } });
        await h.send('bolt');

        await save.settleParkedHands();
        expect(await entryOf('bolt')).toMatchObject({ partySlot: -1, heldItem: null });
        expect(await copies('oran_berry')).toBe(3);
    });

    it('another of the item it took home, found on the same floor, is still a find', async () => {
        const h = await floor();
        await h.send('spark');
        h.store.addToInventory('zinc_band', 1);
        await h.park();
        expect((await row()).inventory.some(stack => stack.itemKey === 'zinc_band')).toBe(false);
    });

    it('what is written at the stairs and at the end of the run does not touch it', async () => {
        const h = await floor();
        await h.send('spark');
        const home = await entryOf('spark');
        h.body('bolt')!.stats.level = 20;
        await (call(h.scene, 'persistLeader') as Promise<void>);
        expect(await entryOf('spark')).toEqual(home);
        expect((await entryOf('bolt')).level).toBe(20);
    });
});

describe('it does not come back on this run', () => {
    const walksIn = async (run: DungeonRunService, freshEntry: boolean) => {
        const log: string[] = [];
        const party = (await save.getParty()).filter(entry => entry.partySlot > 0);
        const kept = call({ run, dungeonTurnStore: { addMessage: (key: string) => log.push(key) } }, 'withoutSentHome', party, freshEntry) as PmdRosterEntry[];
        return { ids: kept.map(entry => entry.id), log };
    };

    it('put back on the team in town, it stays there when the run is resumed, and the log says so', async () => {
        const h = await floor();
        await h.send('spark');
        expect((await row()).sentHome).toEqual(['spark']);
        await save.moveToParty('spark');

        const back = newRun();
        back.startRun(DEF, 7);
        back.setResume(parkedRunResume(await row(), 2));
        expect(await walksIn(back, true)).toEqual({ ids: ['bolt'], log: ['dungeon.log.party.stays-home'] });
        expect((await walksIn(back, false)).log).toEqual([]);

        // …and the next run is another run
        const next = newRun();
        next.startRun(DEF, 8);
        expect((await walksIn(next, true)).ids).toEqual(['spark', 'bolt']);
    });

    it('an SOS keeps it out too', async () => {
        const h = await floor();
        await h.send('spark');
        const parked = (DungeonScene as unknown as { parkedRow(scene: object, def: typeof DEF): Partial<PmdRunState> }).parkedRow(h.scene, DEF);
        expect(parked.sentHome).toEqual(['spark']);
    });
});
