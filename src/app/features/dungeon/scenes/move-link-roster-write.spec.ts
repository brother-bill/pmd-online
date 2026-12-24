import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { DatabaseService, type PmdRosterEntry } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../core/services/save/save.service';
import { LINK_BOX_ITEM_ID } from '../../../shared/config/item-registry';
import { AppEvents } from '../../../shared/events/event-types';

/**
 * A link or a new order made in the ground menu is the roster's at once
 * (player report 2026-12-24: the old leader's links were gone after it
 * fainted). It waited for the next checkpoint (`persistLeader`), which reads
 * the bodies on the board: a member that fainted first had left it, so its
 * links, its order and the Link Box spent on them were gone.
 *
 * Through the scene's real menu handlers, a real `TurnEngine` and the real
 * `SaveService` over an in-memory save. Turtwig led and handed over to Axew,
 * so it stands on the board as a partner.
 */

const MOVES = {
    axew: ['Scratch', 'Leer', 'Dragon Rage'],
    turtwig: ['Tackle', 'Absorb', 'Leer'],
};

const row = (id: string, species: string, dexNo: number, partySlot: number, moves: string[]) => ({
    id, species, dexNo, level: 20, xp: 0, moves: [...moves], partySlot,
    heldItem: null, isBossRecruit: false, recruitedAt: '2026-12-24T00:00:00.000Z',
});

function body(id: string, species: string, moves: string[], isPlayer: boolean): DungeonEntity {
    return {
        id, speciesName: species, pokemonId: '0387',
        position: isPlayer ? { x: 1, y: 1 } : { x: 3, y: 3 },
        direction: 'down', stats: createEntityStats(species, 20), moves: [...moves],
        isPlayer, isAlly: !isPlayer, statuses: [],
        setConfusionRedirect: vi.fn(), lockInput: vi.fn(), destroy: vi.fn(),
    } as unknown as DungeonEntity;
}

type Mode = 'expedition' | 'pit' | 'dojo' | 'seeded' | 'tutorial';

function setup(mode: Mode = 'expedition') {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        roster: [row('axew', 'Axew', 610, 0, MOVES.axew), row('turtwig', 'Turtwig', 387, 1, MOVES.turtwig)],
        bag: [], storage: [], townRecords: [{ id: 'main' }],
    });
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    const saveService = TestBed.inject(SaveService);
    let boxes = 1;
    const store = {
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => (boxes > 0 ? [{ itemKey: LINK_BOX_ITEM_ID, count: boxes }] : []),
        removeFromInventory: (_key: string, count = 1) => {
            const taken = Math.min(boxes, count);
            boxes -= taken;
            return taken;
        },
        addMessage: vi.fn(), syncEntities: vi.fn(), turnNumber: () => 1,
    };
    const grid = new EntityGrid();
    const leader = body('player', 'Axew', MOVES.axew, true);
    const partner = body('turtwig', 'Turtwig', MOVES.turtwig, false);
    grid.add(leader);
    grid.add(partner);
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => ({ type: 1 }) } as never, leader as never, {} as never);
    const handlers = new Map<string, (data: unknown) => void>();
    /** The links on the roster each time the run is saved. */
    const quicksaves: (boolean[] | undefined)[] = [];
    const rosterRow = (id: string) => fake.collections.pmdRoster.rows.find(r => r['id'] === id) as unknown as PmdRosterEntry;
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run: {
            isPit: () => mode === 'pit', isDojo: () => mode === 'dojo', isSeeded: () => mode === 'seeded',
            isTutorial: () => mode === 'tutorial', isActive: () => true,
        },
        onBus: (event: string, handler: (data: unknown) => void) => handlers.set(event, handler),
        input: {},
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        leaderEntry: rosterRow('axew'),
        playerAdapter: leader,
        player: { defaultMoveName: 'Scratch' },
        turnEngine: engine,
        entityGrid: grid,
        allyRoster: new Map([['turtwig', rosterRow('turtwig')]]),
        saveService,
        stagedRosterTeach: new Map(),
        dungeonTurnStore: store,
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        quicksaveRun: vi.fn(async () => void quicksaves.push(rosterRow('turtwig').moveLinks)),
    }) as unknown as DungeonScene;
    DungeonScene.prototype['setupEventHandlers'].call(scene);
    return {
        engine, grid, partner, rosterRow, quicksaves, scene,
        emit: (event: string, data: unknown) => handlers.get(event)!(data),
        settled: () => new Promise(resolve => setTimeout(resolve, 0)),
        runEnd: () => DungeonScene.prototype['persistLeader'].call(scene),
    };
}

describe('links and move order made in a dungeon are kept on the roster', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('a member that faints on the floor it was linked on keeps its links', async () => {
        const h = setup();
        h.emit(AppEvents.LINK_MOVES, { first: 0, second: 2, memberId: 'turtwig' });
        expect(h.engine.getMoveLinks('turtwig')).toEqual([true, false]);

        h.partner.stats.hp = 0;
        h.engine.removeEntity(h.partner);
        await h.runEnd();
        await h.settled();

        expect(h.rosterRow('turtwig')).toMatchObject({ moves: ['Tackle', 'Leer', 'Absorb'], moveLinks: [true, false] });
    });

    it('saves the run after the roster, so a reload has the link and not the Link Box it cost', async () => {
        const h = setup();
        h.emit(AppEvents.TOGGLE_MOVE_LINK, { index: 1, memberId: 'turtwig' });
        await h.settled();
        expect(h.quicksaves).toEqual([[false, true]]);
    });

    it("writes the leader's links and order to the leader's row", async () => {
        const h = setup();
        h.emit(AppEvents.TOGGLE_MOVE_LINK, { index: 0 });
        h.emit(AppEvents.MOVE_MOVE_SLOT, { index: 2, step: -1 });
        await h.settled();
        expect(h.rosterRow('axew')).toMatchObject({ moves: ['Dragon Rage', 'Scratch', 'Leer'], moveLinks: [false, true] });
        expect(h.rosterRow('turtwig').moveLinks).toBeUndefined();
        // The quick attack follows slot 1.
        expect((h.scene as unknown as { player: { defaultMoveName: string } }).player.defaultMoveName).toBe('Dragon Rage');
    });

    it('writes nothing for an ask that changed nothing', async () => {
        const h = setup();
        h.emit(AppEvents.MOVE_MOVE_SLOT, { index: 0, step: -1, memberId: 'turtwig' });
        h.emit(AppEvents.TOGGLE_MOVE_LINK, { index: 9 });
        h.emit(AppEvents.LINK_MOVES, { first: 0, second: 1, memberId: 'nobody' });
        await h.settled();
        expect(h.quicksaves).toEqual([]);
        expect(h.rosterRow('turtwig').moveLinks).toBeUndefined();
    });

    it.each([['pit', 1], ['dojo', 0], ['seeded', 0]] as const)('in the %s, links made on a copy never reach the roster', async (mode, saves) => {
        const h = setup(mode);
        h.emit(AppEvents.TOGGLE_MOVE_LINK, { index: 0, memberId: 'turtwig' });
        await h.settled();
        expect(h.engine.getMoveLinks('turtwig')).toEqual([true, false]);
        expect(h.rosterRow('turtwig').moveLinks).toBeUndefined();
        // The Pit parks its copies, links and all.
        expect(h.quicksaves).toHaveLength(saves);
    });

    it('in the tutorial, keeps them on the roster and parks no run', async () => {
        const h = setup('tutorial');
        h.emit(AppEvents.TOGGLE_MOVE_LINK, { index: 0, memberId: 'turtwig' });
        await h.settled();
        expect(h.rosterRow('turtwig').moveLinks).toEqual([true, false]);
        expect(h.quicksaves).toEqual([]);
    });
});
