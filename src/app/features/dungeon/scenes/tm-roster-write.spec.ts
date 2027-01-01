import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TranslationService } from '@singularity/ngx-utils';

import { DungeonScene } from './dungeon.scene';
import { ItemUseHandler } from '../lib/turn-system/item-use-handler';
import { StatusEngine } from '../lib/turn-system/status-engine';
import { PPTracker } from '../lib/turn-system/pp-tracker';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import { normalizeMoveLinks } from '../lib/progression/move-links';
import type { DungeonEntity, TurnEngineContext } from '../lib/turn-system/entity-types';
import type { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DatabaseService, type PmdRosterEntry } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { getItemDef, tmItemId } from '../../../shared/config/item-registry';
import { getPMDMove } from '../../../shared/lib/pokemon-data';

/**
 * A TM taught in a dungeon is kept (player report 2026-12-04: "my Calm mind
 * TM that i used didnt save").
 *
 * The disc is spent the moment the move is learned, so the move is the
 * roster's at that moment too, the way the relearner writes one: the moves,
 * the links normalized against them, and the live PP. Before, it waited for
 * a checkpoint (`persistLeader`). A reload mid-floor resumed the floor-start
 * quicksave without the move, and a partner's move reached the roster only
 * if the partner was still on the board at the run's end, because the floor
 * advance's checkpoint read the allies after the board was torn down.
 *
 * Driven through the real bag (`ItemUseHandler`), the scene's own methods
 * on a bare object (as `pit-move-links.spec.ts` does), and the real
 * `SaveService` over an in-memory save, which a "reload" opens again.
 */

const MOVE = 'Calm Mind';
const TM = tmItemId(MOVE);

const persistTaughtMove = DungeonScene.prototype['persistTaughtMove'];
const persistPitTaughtMove = DungeonScene.prototype['persistPitTaughtMove'];
const stageRosterTeach = DungeonScene.prototype['stageRosterTeach'];
const persistLeader = DungeonScene.prototype['persistLeader'];
const rosterIdFor = DungeonScene.prototype['rosterIdFor'];

type Row = Record<string, unknown>;

const rosterRow = (id: string, species: string, dexNo: number, level: number, partySlot: number,
    moves: string[], moveLinks: boolean[] = []): Row => ({
    id, species, dexNo, level, xp: 0, moves, moveLinks, partySlot,
    heldItem: null, isBossRecruit: false, recruitedAt: '2026-12-04T00:00:00.000Z',
});

function entity(id: string, species: string, level: number, moves: string[], isPlayer: boolean): DungeonEntity {
    return {
        id,
        speciesName: species,
        pokemonId: '0063',
        position: { x: 5, y: isPlayer ? 5 : 6 },
        direction: 'down',
        stats: createEntityStats(species, level),
        moves: [...moves],
        isPlayer,
        isAlly: !isPlayer,
        isBoss: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as DungeonEntity;
}

function configure(fake: ReturnType<typeof fakeDatabaseService>): SaveService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    return TestBed.inject(SaveService);
}

/**
 * A run of Abra (leading) and Ralts, a TM in the bag, on floor 1. In the
 * Pit (`pitMoves`) the bodies are copies with movesets of their own.
 */
function setup(opts: { pit?: boolean; dojo?: boolean; pitMoves?: Record<string, string[]> } = {}) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        roster: [
            rosterRow('abra-1', 'Abra', 63, 20, 0, ['Teleport', 'Confusion']),
            // A full set with a chain on its first gap: the forget page swaps
            // Growl IN PLACE, and the chain the player built stays on its gap.
            rosterRow('ralts-1', 'Ralts', 280, 15, 1,
                ['Growl', 'Confusion', 'Double Team', 'Teleport'], [true, false, false]),
        ],
        bag: [],
        storage: [],
        townRecords: [{ id: 'main' }],
    });
    const save = configure(fake);
    const row = (id: string) =>
        fake.collections.pmdRoster.rows.find(r => r['id'] === id) as unknown as PmdRosterEntry;

    const leader = entity('player', 'Abra', 20, opts.pitMoves?.['abra-1'] ?? row('abra-1').moves, true);
    const partner = entity('ralts-1', 'Ralts', 15, opts.pitMoves?.['ralts-1'] ?? row('ralts-1').moves, false);

    const inventory = [{ itemKey: TM, count: 1 }];
    const store = {
        inventory: () => inventory,
        removeFromInventory: (key: string) => {
            const item = inventory.find(i => i.itemKey === key);
            if (item) item.count -= 1;
        },
        restoreBelly: () => undefined,
        terrainData: () => null,
    } as unknown as DungeonTurnStore;

    // The real tracker, with some PP spent: the roster gets what is LEFT.
    let ppTracker = new PPTracker();
    for (const body of [leader, partner]) {
        ppTracker.initEntity(body.id, [...body.moves]);
        ppTracker.deductPP(body.id, body.moves[1]);
    }
    let playerLinks: boolean[] = [];
    // Every party member holds its own links (the engine's
    // `getMoveLinks(id)`): the leader's from `linkLeader`, a partner's
    // seeded from its roster row, as the scene seeds it on floor entry.
    const partnerLinks = new Map<string, boolean[]>([['ralts-1', row('ralts-1').moveLinks ?? []]]);
    const movesFor = (id: string) => (id === partner.id ? partner.moves : leader.moves);
    const linksFor = (id: string = leader.id) =>
        normalizeMoveLinks(movesFor(id), id === leader.id ? playerLinks : partnerLinks.get(id));

    const order: string[] = [];
    const write = save.updateRosterEntry.bind(save);
    vi.spyOn(save, 'updateRosterEntry').mockImplementation(async (...args) => {
        await write(...args);
        order.push('roster');
    });
    const quicksaveRun = vi.fn(async () => void order.push('quicksave'));
    const log: { key: string; params: unknown }[] = [];
    // The roster member's own keep-4 prompt (a Pit copy's TM): what it was
    // asked over, and the answer it gives
    let homeAnswer: string | null = null;
    const homePrompts: { move: string; moves: string[]; home: boolean }[] = [];
    const scene = {
        run: {
            isPit: () => opts.pit === true,
            isDojo: () => opts.dojo === true,
            isActive: () => true,
            isTutorial: () => false,
        },
        leaderEntry: row('abra-1'),
        playerAdapter: leader as DungeonEntity | undefined,
        turnEngine: {
            getPpSnapshot: (id: string) => ppTracker.snapshotPp(id),
            getMoveLinks: linksFor,
        } as unknown,
        entityGrid: { getAllAllies: () => [partner] } as unknown,
        allyRoster: new Map<string, PmdRosterEntry>([['ralts-1', row('ralts-1')]]),
        saveService: save,
        quicksaveRun,
        rosterIdFor,
        persistPitTaughtMove,
        stagedRosterTeach: new Map(),
        dungeonTurnStore: { addMessage: (key: string, params: unknown) => void log.push({ key, params }) },
        promptMoveReplace: (_body: DungeonEntity, move: string, moves: readonly string[], home = false) => {
            homePrompts.push({ move, moves: [...moves], home });
            return Promise.resolve(homeAnswer);
        },
    };
    const asScene = scene as unknown as DungeonScene;

    const pending: Promise<void>[] = [];
    let forgetAnswer: string | null = null;
    const countAtTeach: number[] = [];
    const context = {
        getEntityAt: () => undefined,
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: () => undefined,
        removeEntity: () => undefined,
        getAllEnemies: () => [],
        getAllAllies: () => [partner],
        warpEntity: () => false,
        promptMoveReplace: () => Promise.resolve(forgetAnswer),
        // The scene's hook (`TurnEngine.onMoveTaught`), awaited here
        moveTaught: (body: DungeonEntity) => {
            countAtTeach.push(inventory[0].count);
            pending.push(persistTaughtMove.call(asScene, body));
        },
        // …and `TurnEngine.onStageRosterTeach`, before the disc is spent
        stageRosterTeach: (body: DungeonEntity, move: string) => stageRosterTeach.call(asScene, body, move),
    } as unknown as TurnEngineContext;
    const handler = new ItemUseHandler(store, ppTracker, new StatusEngine(() => 0.9));

    return {
        fake, row, scene, asScene, leader, partner, quicksaveRun, order, countAtTeach, log, homePrompts, inventory,
        answerHome(answer: string | null) {
            homeAnswer = answer;
        },
        tracker: () => ppTracker,
        /** Use the TM from the bag on `targetId` (none = the leader), and let the write land. */
        async teach(targetId?: string, forget: string | null = null) {
            forgetAnswer = forget;
            const used = await handler.useItem(TM, leader, context, targetId);
            await Promise.all(pending.splice(0));
            return used;
        },
        linkLeader(links: boolean[]) {
            playerLinks = links;
        },
        /**
         * The stairs, as `advanceFloor` takes them: the checkpoint unawaited,
         * then the board torn down on the very next line, then the next floor
         * built from the carry (a fresh tracker with the carried PP).
         */
        async nextFloor(survivors: DungeonEntity[] = [partner]) {
            const carried = new Map(
                [leader, ...survivors].map(body => [body.id, ppTracker.snapshotPp(body.id) ?? []]),
            );
            const checkpoint = persistLeader.call(asScene);
            scene.entityGrid = undefined;
            scene.turnEngine = undefined;
            await checkpoint;
            ppTracker = new PPTracker();
            for (const body of [leader, ...survivors]) {
                ppTracker.initEntity(body.id, [...body.moves]);
                ppTracker.applyPpSnapshot(body.id, carried.get(body.id)!);
            }
            scene.entityGrid = { getAllAllies: () => survivors };
            scene.turnEngine = {
                getPpSnapshot: (id: string) => ppTracker.snapshotPp(id),
                getMoveLinks: linksFor,
            };
        },
        /** The run's end: the last checkpoint, awaited before the board goes. */
        async runEnd() {
            await persistLeader.call(asScene);
        },
        /** A reload: a fresh SaveService over what the save holds now. */
        async reload() {
            return (await configure(fake).getRoster()).reduce<Record<string, PmdRosterEntry>>(
                (byId, entry) => ({ ...byId, [entry.id]: entry }), {});
        },
    };
}

afterEach(() => TestBed.resetTestingModule());

describe('a TM taught in a dungeon is kept on the roster', () => {
    it('the TM under test teaches Calm Mind, and Abra and Ralts can learn it', () => {
        expect(getItemDef(TM)?.effect).toEqual({ kind: 'teach-move', move: MOVE });
    });

    it('on the LEADER: written at once, then kept through the next floor, the run end and a reload', async () => {
        const h = setup();
        h.linkLeader([true]);

        expect(await h.teach()).toBe(true);
        // Spent, then written, then the run parked over the spent bag
        expect(h.countAtTeach).toEqual([0]);
        expect(h.order).toEqual(['roster', 'quicksave']);
        const written = h.row('abra-1');
        expect(written.moves).toEqual(['Teleport', 'Confusion', MOVE]);
        // The chain the player made stays; the appended slot arrives unlinked
        expect(written.moveLinks).toEqual([true, false]);
        // What is left of each slot, the new one full
        expect(written.pp).toEqual([getPMDMove('Teleport').pp, getPMDMove('Confusion').pp - 1, getPMDMove(MOVE).pp]);
        expect(h.quicksaveRun).toHaveBeenCalledTimes(1);

        await h.nextFloor();
        expect(h.row('abra-1').moves).toEqual(['Teleport', 'Confusion', MOVE]);

        await h.runEnd();
        expect(h.row('abra-1').moves).toEqual(['Teleport', 'Confusion', MOVE]);

        const after = await h.reload();
        expect(after['abra-1'].moves).toEqual(['Teleport', 'Confusion', MOVE]);
        expect(after['abra-1'].moveLinks).toEqual([true, false]);
        // The partner was not touched by the leader's disc
        expect(after['ralts-1'].moves).toEqual(['Growl', 'Confusion', 'Double Team', 'Teleport']);
    });

    it('on a PARTNER: swapped in place with its links, kept after it faints, and after a reload', async () => {
        const h = setup();

        expect(await h.teach('ralts-1', 'Growl')).toBe(true);
        const written = h.row('ralts-1');
        expect(written.moves).toEqual([MOVE, 'Confusion', 'Double Team', 'Teleport']);
        // Exactly the relearner's rule: replaced in place, links on their gaps
        expect(written.moveLinks).toEqual(normalizeMoveLinks(written.moves, [true, false, false]));
        expect(written.moveLinks).toEqual([true, false, false]);
        expect(written.pp).toEqual([
            getPMDMove(MOVE).pp, getPMDMove('Confusion').pp - 1, getPMDMove('Double Team').pp, getPMDMove('Teleport').pp,
        ]);
        // The leader's row is not the one written
        expect(h.row('abra-1').moves).toEqual(['Teleport', 'Confusion']);

        // A level on this floor; the stairs' checkpoint writes it, even with
        // the board torn down on the next line (it used to be dropped there)
        h.partner.stats.level = 16;
        await h.nextFloor();
        expect(h.row('ralts-1').level).toBe(16);
        expect(h.row('ralts-1').moves).toEqual([MOVE, 'Confusion', 'Double Team', 'Teleport']);

        // It faints and sits out: the run's end no longer sees it
        await h.nextFloor([]);
        await h.runEnd();
        const after = await h.reload();
        expect(after['ralts-1'].moves).toEqual([MOVE, 'Confusion', 'Double Team', 'Teleport']);
        expect(after['ralts-1'].moveLinks).toEqual([true, false, false]);
    });

    it('on a partner who took the lead (leader switch): written to ITS row', async () => {
        const h = setup();
        // `promoteInRoster`: the input now drives Ralts, whose body is 'player'
        const ralts = entity('player', 'Ralts', 15, ['Growl', 'Confusion'], true);
        h.tracker().initEntity('player', [...ralts.moves]);
        h.scene.leaderEntry = h.row('ralts-1');
        h.scene.playerAdapter = ralts;
        h.scene.entityGrid = { getAllAllies: () => [] };

        await persistTaughtMove.call(h.asScene, Object.assign(ralts, { moves: ['Growl', 'Confusion', MOVE] }));
        expect(h.row('ralts-1').moves).toEqual(['Growl', 'Confusion', MOVE]);
        expect(h.row('abra-1').moves).toEqual(['Teleport', 'Confusion']);
    });

    it('a disc that taught nothing writes nothing', async () => {
        const h = setup();
        // Backed out of the forget page: the set and the disc are kept
        expect(await h.teach('ralts-1', null)).toBe(false);
        expect(h.countAtTeach).toEqual([]);
        expect(h.quicksaveRun).not.toHaveBeenCalled();
        expect(h.row('ralts-1').moves).toEqual(['Growl', 'Confusion', 'Double Team', 'Teleport']);
    });

    it('a body that is no roster member of ours (an escort, a peer) writes nothing', async () => {
        const h = setup();
        const escort = entity('escort-m1', 'Abra', 10, ['Teleport', MOVE], false);
        await persistTaughtMove.call(h.asScene, escort);
        expect(h.quicksaveRun).not.toHaveBeenCalled();
        expect(h.row('abra-1').moves).toEqual(['Teleport', 'Confusion']);
    });

    it('in a dojo bout the body is a copy, and the roster is left alone', async () => {
        const h = setup({ dojo: true });
        expect(await h.teach()).toBe(true);
        expect(h.leader.moves).toContain(MOVE);
        expect(h.quicksaveRun).not.toHaveBeenCalled();
        expect(h.row('abra-1').moves).toEqual(['Teleport', 'Confusion']);
    });
});

/**
 * In the Pit the body is a level-5 copy that nothing writes back, so a TM
 * spent on it taught the run and nothing else (player report 2026-12-05:
 * "TM Rock Slide vanished from Mudkip"). The roster member it stands in for
 * learns the move too, asked before the disc is spent.
 */
describe('a TM taught to a Pit copy is kept by the roster member', () => {
    const pitMoves = { 'abra-1': ['Teleport'], 'ralts-1': ['Growl', 'Confusion'] };

    it('with a free slot: the copy and the roster both learn it, and it outlasts the run', async () => {
        const h = setup({ pit: true, pitMoves });

        expect(await h.teach()).toBe(true);
        expect(h.homePrompts).toEqual([]);
        // The copy learned it for the run…
        expect(h.leader.moves).toEqual(['Teleport', MOVE]);
        // …and the roster member it copies learned it for good, after the
        // disc was spent, and the run was parked over the spent bag
        expect(h.countAtTeach).toEqual([0]);
        expect(h.order).toEqual(['roster', 'quicksave']);
        expect(h.row('abra-1').moves).toEqual(['Teleport', 'Confusion', MOVE]);
        expect(h.log.map(line => line.key)).toEqual(['dungeon.log.item.tm-kept-home']);

        // The Pit's own checkpoints never write the copy over it
        await h.nextFloor();
        await h.runEnd();
        const after = await h.reload();
        expect(after['abra-1'].moves).toEqual(['Teleport', 'Confusion', MOVE]);
        expect(after['abra-1'].level).toBe(20);
    });

    it("with a full set: asks which of the member's OWN moves to forget, and swaps it in place", async () => {
        const h = setup({ pit: true, pitMoves });
        h.answerHome('Growl');

        expect(await h.teach('ralts-1')).toBe(true);
        expect(h.homePrompts).toEqual([
            { move: MOVE, moves: ['Growl', 'Confusion', 'Double Team', 'Teleport'], home: true },
        ]);
        expect(h.partner.moves).toEqual(['Growl', 'Confusion', MOVE]);
        const written = h.row('ralts-1');
        expect(written.moves).toEqual([MOVE, 'Confusion', 'Double Team', 'Teleport']);
        // The town's rule: replaced in place, the chain stays on its gap
        expect(written.moveLinks).toEqual([true, false, false]);
        expect((await h.reload())['ralts-1'].moves).toEqual([MOVE, 'Confusion', 'Double Team', 'Teleport']);
    });

    it('keeping the full set keeps the disc too: nothing is taught or spent', async () => {
        const h = setup({ pit: true, pitMoves });
        h.answerHome(null);

        expect(await h.teach('ralts-1')).toBe(false);
        expect(h.inventory[0].count).toBe(1);
        expect(h.countAtTeach).toEqual([]);
        expect(h.partner.moves).toEqual(['Growl', 'Confusion']);
        expect(h.row('ralts-1').moves).toEqual(['Growl', 'Confusion', 'Double Team', 'Teleport']);
        expect(h.quicksaveRun).not.toHaveBeenCalled();
    });

    it('a member that already knows the move is not asked, and the copy still learns it', async () => {
        const h = setup({ pit: true, pitMoves });
        // Ralts was taught it outside the Pit, on a full set
        const known = ['Growl', MOVE, 'Double Team', 'Teleport'];
        h.row('ralts-1').moves = [...known];

        expect(await h.teach('ralts-1')).toBe(true);
        expect(h.partner.moves).toEqual(['Growl', 'Confusion', MOVE]);
        expect(h.homePrompts).toEqual([]);
        expect(h.row('ralts-1').moves).toEqual(known);
        expect(h.log).toEqual([]);
        // The copy's new set is parked with the spent bag all the same
        expect(h.quicksaveRun).toHaveBeenCalledTimes(1);
    });
});

it('the keep-4 prompt is told whose moves they are, form and all (doc 109 §11)', async () => {
    const open = vi.fn((_dialog: unknown, _config: { data: unknown }) => ({ closed: of(null) }));
    const scene = { dialogService: { open }, run: { isPit: () => false } } as unknown as DungeonScene;
    const body = { ...entity('p', 'Ogerpon', 30, ['Growl'], true), formeSpecies: 'Ogerpon-Wellspring' };
    await DungeonScene.prototype['promptMoveReplace'].call(scene, body, 'Ivy Cudgel', body.moves);
    expect(open.mock.calls[0][1].data).toMatchObject({ user: { species: 'Ogerpon', formeSpecies: 'Ogerpon-Wellspring' } });
});
