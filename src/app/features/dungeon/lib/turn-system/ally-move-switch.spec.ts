import { vi } from 'vitest';

// A real TurnEngine, whose EventBus wraps a Phaser emitter the real bundle
// can't boot under jsdom: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { EnemyAI } from './enemy-ai';
import { TurnEngine } from './turn-engine';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { takesMoveSwitches } from './ally-move-switch';
import { seedGameplayRng } from '../../../../shared/lib/util/rng';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import type { PPTracker } from './pp-tracker';

/**
 * Switched-off partner moves (owner 2026-12-03, `ally-move-switch.ts`): the
 * player turns a partner's move off in the ground menu, and that partner's
 * AI never picks it; with every move off it makes the plain regular attack
 * (no move name, no PP), never Struggle and never "Tackle the move". The
 * leader, even the same Pokemon after a leader switch, is never bound.
 *
 * Everything runs over the REAL store and a REAL engine as the AI's context,
 * because the chain is the thing: the store the menu writes, the engine's
 * one move gate reading it, and the AI asking that gate.
 *
 * One open 5x5 room; the leader at (0,2), the partner at (2,2), a foe beside
 * the partner at (3,2).
 */

const PARTNER = 'roster-partner';

function body(
    id: string,
    at: GridPosition,
    opts: { species: string; moves: string[]; isPlayer?: boolean; isAlly?: boolean },
): DungeonEntity {
    return {
        id,
        speciesName: opts.species,
        pokemonId: '0004',
        position: { ...at },
        direction: 'right',
        stats: createEntityStats(opts.species, 20),
        moves: [...opts.moves],
        isPlayer: opts.isPlayer ?? false,
        isAlly: opts.isAlly ?? false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as DungeonEntity;
}

function world(opts: { allyMoves: string[]; leaderId?: string; leaderMoves?: string[] }) {
    TestBed.resetTestingModule();
    const store = TestBed.configureTestingModule({}).inject(DungeonTurnStore);
    store.startDungeon();
    const leader = body(opts.leaderId ?? 'player', { x: 0, y: 2 }, {
        species: 'Squirtle',
        moves: opts.leaderMoves ?? ['Tackle'],
        isPlayer: true,
    });
    const ally = body(PARTNER, { x: 2, y: 2 }, {
        species: 'Charmander',
        moves: opts.allyMoves,
        isAlly: true,
    });
    const foe = body('enemy-1', { x: 3, y: 2 }, { species: 'Rattata', moves: ['Tackle'] });
    const engine = buildEngine(store, leader, [ally, foe]);
    return { store, engine, leader, ally, foe };
}

function buildEngine(
    store: InstanceType<typeof DungeonTurnStore>,
    leader: DungeonEntity,
    others: DungeonEntity[],
) {
    const grid = new EntityGrid();
    grid.add(leader);
    for (const e of others) grid.add(e);
    const engine = new TurnEngine(
        store,
        grid,
        { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never,
        leader as never,
        { getTileStateAt: () => undefined } as never,
    );
    vi.spyOn(engine, 'isWalkable').mockImplementation(p => p.x >= 0 && p.x < 5 && p.y >= 0 && p.y < 5);
    for (const e of others) {
        if (!e.isAlly) (engine as never as { enemies: DungeonEntity[] }).enemies.push(e);
    }
    return engine;
}

function pp(engine: TurnEngine): PPTracker {
    return (engine as never as { ppTracker: PPTracker }).ppTracker;
}

/** The partner's melee choice, `turns` times, with the engine as its context. */
function choices(engine: TurnEngine, ally: DungeonEntity, turns: number): EntityAction[] {
    const out: EntityAction[] = [];
    for (let i = 0; i < turns; i++) out.push(EnemyAI.decide(ally, engine));
    return out;
}

beforeEach(() => seedGameplayRng(20261203));

describe('switched-off partner moves — the AI', () => {
    it('never chooses a switched-off move (and does choose it while on)', () => {
        const w = world({ allyMoves: ['Ember', 'Scratch'] });

        // The control: with both on, Ember is in the partner's repertoire.
        const before = choices(w.engine, w.ally, 60);
        expect(before.every(a => a.type === 'attack')).toBe(true);
        expect(before.some(a => a.moveName === 'Ember')).toBe(true);

        w.store.setAllyMoveOff(PARTNER, 'Ember', true);
        expect(w.engine.canEntityUseMove(PARTNER, 'Ember')).toBe(false);
        expect(w.engine.canEntityUseMove(PARTNER, 'Scratch')).toBe(true);
        // Scratch, or the regular attack it ties with (a partner's tie goes
        // to the swing that spends no PP, ally-move-scoring): never Ember.
        const after = choices(w.engine, w.ally, 60);
        expect(after.every(a => a.type === 'attack' && (a.moveName === 'Scratch' || a.moveName === undefined))).toBe(true);

        // Back on, and it is chosen again.
        w.store.setAllyMoveOff(PARTNER, 'Ember', false);
        expect(choices(w.engine, w.ally, 60).some(a => a.moveName === 'Ember')).toBe(true);
    });

    it('with every move off it makes the regular attack: no move name, not Tackle, not Struggle', () => {
        // Tackle among them on purpose: the AI's "nothing left" fallback is
        // the Tackle NAME, which must not sneak a switched-off Tackle through.
        const w = world({ allyMoves: ['Ember', 'Tackle'] });
        w.store.setAllyMoveOff(PARTNER, 'Ember', true);
        w.store.setAllyMoveOff(PARTNER, 'Tackle', true);
        for (const action of choices(w.engine, w.ally, 20)) {
            expect(action.type).toBe('attack');
            expect(action.moveName).toBeUndefined();
            expect(action.direction).toBe('right');
        }
    });

    it('all off, the swing lands through the engine and spends no PP', async () => {
        const w = world({ allyMoves: ['Ember', 'Scratch'] });
        pp(w.engine).initEntity(PARTNER, w.ally.moves);
        const ppBefore = pp(w.engine).getMoveSlotsForEntity(PARTNER);
        w.store.setAllyMoveOff(PARTNER, 'Ember', true);
        w.store.setAllyMoveOff(PARTNER, 'Scratch', true);

        const executed: EntityAction[] = [];
        w.ally.waitForAction = () => Promise.resolve(EnemyAI.decide(w.ally, w.engine));
        w.ally.executeAction = action => {
            executed.push(action);
            return Promise.resolve();
        };
        (w.engine as never as { running: boolean }).running = true;
        const foeHp = w.foe.stats.hp;
        await (w.engine as never as { processEntity(e: DungeonEntity): Promise<void> }).processEntity(
            w.ally,
        );

        expect(executed).toHaveLength(1);
        expect(executed[0].type).toBe('attack');
        expect(executed[0].moveName).toBeUndefined();
        expect(pp(w.engine).getMoveSlotsForEntity(PARTNER)).toEqual(ppBefore);
        // Struggle would have hurt the partner; the regular attack does not.
        expect(w.ally.stats.hp).toBe(w.ally.stats.maxHp);
        // It is a real attack: it was resolved against the foe (a hit, or a
        // logged miss), not skipped.
        const swung =
            w.foe.stats.hp < foeHp || w.store.messages().some(m => m.key.includes('miss'));
        expect(swung).toBe(true);
    });

    it('an enemy is never steered, whatever the store holds under its id', () => {
        const w = world({ allyMoves: ['Ember'] });
        w.store.setAllyMoveOff('enemy-1', 'Tackle', true);
        expect(w.engine.isMoveSwitchedOff('enemy-1', 'Tackle')).toBe(false);
        expect(w.engine.canEntityUseMove('enemy-1', 'Tackle')).toBe(true);
    });
});

describe('switched-off partner moves — the Pokemon the player controls', () => {
    it('does not bind the leader, even under the roster id its switch was stored against', () => {
        // After a leader switch the promoted partner is the player's body.
        // Whatever id it is driven under, its own casts stay free.
        const w = world({ allyMoves: ['Ember'], leaderId: PARTNER, leaderMoves: ['Water Gun', 'Tackle'] });
        w.store.setAllyMoveOff(PARTNER, 'Water Gun', true);
        expect(w.engine.isMoveSwitchedOff(PARTNER, 'Water Gun')).toBe(false);
        expect(w.engine.canEntityUseMove(PARTNER, 'Water Gun')).toBe(true);
        expect(takesMoveSwitches(w.leader)).toBe(false);
    });

    it('the switch comes back into force once that Pokemon is an AI ally again', () => {
        const w = world({ allyMoves: ['Ember', 'Scratch'] });
        w.store.setAllyMoveOff(PARTNER, 'Ember', true);
        // Same store, the partner back on the AI side of a rebuilt engine.
        const engine = buildEngine(w.store, w.leader, [w.ally, w.foe]);
        expect(engine.canEntityUseMove(PARTNER, 'Ember')).toBe(false);
    });
});

describe('switched-off partner moves — the store', () => {
    it('survives a floor rebuild; a new run starts the store empty for the save to seed', () => {
        const w = world({ allyMoves: ['Ember', 'Scratch'] });
        w.store.setAllyMoveOff(PARTNER, 'Ember', true);

        w.store.resetForNewFloor();
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual(['Ember']);
        // The next floor's engine is a new object over the same store.
        const nextFloor = buildEngine(w.store, w.leader, [w.ally, w.foe]);
        expect(nextFloor.canEntityUseMove(PARTNER, 'Ember')).toBe(false);
        expect(choices(nextFloor, w.ally, 30).every(a => a.type === 'attack' && a.moveName !== 'Ember')).toBe(true);

        // Between runs the switches live in the SAVE, not here: the store
        // starts the run empty and `AllyOrdersSaveService` seeds it
        // (`ally-orders-save.service.spec.ts`), so a run with no save behind
        // it (a dojo copy, a spec) never inherits the last one's switches.
        const runs = w.store.runStarts();
        w.store.startDungeon();
        expect(w.store.runStarts()).toBe(runs + 1);
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual([]);
        expect(nextFloor.canEntityUseMove(PARTNER, 'Ember')).toBe(true);
        w.store.seedAllyMovesOff({ [PARTNER]: ['Ember'] });
        expect(nextFloor.canEntityUseMove(PARTNER, 'Ember')).toBe(false);
    });

    it('a seed never overrides a switch the player already made this run', () => {
        const w = world({ allyMoves: ['Ember', 'Scratch'] });
        w.store.setAllyMoveOff(PARTNER, 'Scratch', true);
        w.store.seedAllyMovesOff({ [PARTNER]: ['Ember'], 'roster-third': ['Growl'] });
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual(['Scratch']);
        expect(w.store.allyMovesOffFor('roster-third')).toEqual(['Growl']);
    });

    it('is per ally, and switching a move off twice keeps one entry', () => {
        const w = world({ allyMoves: ['Ember'] });
        w.store.setAllyMoveOff(PARTNER, 'Ember', true);
        w.store.setAllyMoveOff(PARTNER, 'Ember', true);
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual(['Ember']);
        expect(w.store.isAllyMoveOff('roster-third', 'Ember')).toBe(false);
    });
});

describe('takesMoveSwitches — who the switches are for', () => {
    const base = { id: PARTNER, isAlly: true, isPlayer: false };
    it('a party ally, and nobody else', () => {
        expect(takesMoveSwitches(base)).toBe(true);
        expect(takesMoveSwitches({ ...base, isPlayer: true })).toBe(false);
        expect(takesMoveSwitches({ ...base, isAlly: false })).toBe(false);
        expect(takesMoveSwitches({ ...base, isRemotePeer: true })).toBe(false);
        expect(takesMoveSwitches({ ...base, isDecoy: true })).toBe(false);
        expect(takesMoveSwitches({ ...base, id: 'escort-1' })).toBe(false);
    });
});
