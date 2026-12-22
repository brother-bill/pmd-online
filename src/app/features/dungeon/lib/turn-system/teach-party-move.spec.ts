import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { moveRankPpBonus } from './body-move-ranks';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { PlayerEntityAdapter } from './player-entity-adapter';
import type { PPTracker } from './pp-tracker';
import { RemotePeerEntity } from './remote-peer-entity';
import { TurnEngine } from './turn-engine';

/**
 * `TurnEngine.teachPartyMove` (doc 97 §3): the engine's half of a move
 * bought during a run. The purchase around it is `pit-tutor.spec.ts`.
 */

const FULL = ['Scratch', 'Growl', 'Ember', 'Smokescreen'];

function allyBody(id: string, moves: string[], extra: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id, speciesName: 'Bulbasaur', pokemonId: '0001',
        position: { x: 3, y: 3 }, direction: 'down',
        stats: createEntityStats('Bulbasaur', 20),
        moves, isPlayer: false, isAlly: true, statuses: [],
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: async () => undefined,
        destroy: vi.fn(),
        ...extra,
    } as unknown as DungeonEntity;
}

function harness(leaderMoves: string[], others: DungeonEntity[] = []) {
    const player = {
        currentGridPosition: { x: 1, y: 1 }, direction: 'down', defaultMoveName: leaderMoves[0], sprite: undefined,
    };
    const leader = new PlayerEntityAdapter(player as never, 'Charmander', '0004', 20);
    leader.moves = [...leaderMoves];
    const store = { currentWeather: () => null, addMessage: vi.fn(), syncEntities: vi.fn(), inventory: () => [], belly: () => 100 };
    const grid = new EntityGrid();
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => ({ type: 1 }) } as never, leader, {} as never);
    const { ppTracker } = engine as unknown as { ppTracker: PPTracker };
    ppTracker.initEntity(leader.id, leader.moves);
    for (const body of others) {
        grid.add(body);
        ppTracker.initEntity(body.id, body.moves);
    }
    const pp = (id: string) => ppTracker.getMoveSlotsForEntity(id)!;
    return { engine, leader, player, store, ppTracker, pp };
}

describe('teachPartyMove: a full moveset', () => {
    it('overwrites the forgotten slot in place, at full PP, with every link kept', () => {
        const h = harness(FULL);
        h.engine.setMoveLinks('player', [true, false, true]);
        h.ppTracker.deductPP('player', 'Scratch');
        h.ppTracker.deductPP('player', 'Ember');
        const before = h.pp('player');

        expect(h.engine.teachPartyMove(h.leader, 'Slash', 'Growl')).toBe(true);

        expect(h.leader.moves).toEqual(['Scratch', 'Slash', 'Ember', 'Smokescreen']);
        const slash = getPMDMove('Slash');
        expect(h.pp('player')).toEqual([
            before[0], { name: 'Slash', currentPp: slash.pp, maxPp: slash.maxPp }, before[2], before[3],
        ]);
        expect(h.engine.getMoveLinks()).toEqual([true, false, true]);
        expect(h.store.addMessage).toHaveBeenCalledExactlyOnceWith(
            'dungeon.log.move.replaced', expect.objectContaining({ forgot: 'Growl', move: 'Slash' }));
        expect(h.store.syncEntities).toHaveBeenCalledTimes(1);
    });

    it('moves the quick-attack binding off a forgotten first slot', () => {
        const h = harness(FULL);
        h.engine.teachPartyMove(h.leader, 'Slash', 'Scratch');
        expect(h.player.defaultMoveName).toBe('Slash');
    });

    it.each([null, 'Tackle'])('refuses with %s to forget, and changes nothing', forget => {
        const h = harness(FULL);
        const before = h.pp('player');
        expect(h.engine.teachPartyMove(h.leader, 'Slash', forget)).toBe(false);
        expect(h.leader.moves).toEqual(FULL);
        expect(h.pp('player')).toEqual(before);
        expect(h.store.addMessage).not.toHaveBeenCalled();
        expect(h.store.syncEntities).not.toHaveBeenCalled();
    });
});

describe('teachPartyMove: a free slot', () => {
    it('appends the move unlinked, even over stale flags from a longer moveset', () => {
        const ally = allyBody('roster-bulba', ['Tackle', 'Growl', 'Vine Whip']);
        const h = harness(FULL, [ally]);
        h.engine.setMoveLinks(ally.id, [false, true, true]);
        h.ppTracker.deductPP(ally.id, 'Tackle');
        const before = h.pp(ally.id);

        expect(h.engine.teachPartyMove(ally, 'Growth', null)).toBe(true);

        expect(ally.moves).toEqual(['Tackle', 'Growl', 'Vine Whip', 'Growth']);
        expect(h.engine.getMoveLinks(ally.id)).toEqual([false, true, false]);
        const growth = getPMDMove('Growth');
        expect(h.pp(ally.id)).toEqual([...before, { name: 'Growth', currentPp: growth.pp, maxPp: growth.maxPp }]);
        expect(h.store.addMessage).toHaveBeenCalledExactlyOnceWith(
            'dungeon.log.move.learned', expect.objectContaining({ move: 'Growth' }));
        // The leader's binding is another Pokémon's.
        expect(h.player.defaultMoveName).toBe('Scratch');
    });

    it('takes the free slot even when a move to forget is named', () => {
        const h = harness(['Scratch', 'Growl']);
        expect(h.engine.teachPartyMove(h.leader, 'Ember', 'Growl')).toBe(true);
        expect(h.leader.moves).toEqual(['Scratch', 'Growl', 'Ember']);
    });
});

it.each([
    ['a free slot', ['Scratch'], null],
    ['a full moveset', ['Scratch', 'Growl', 'Slash', 'Smokescreen'], 'Growl'],
])('starts full with the PP of the team\'s rank in the move, into %s', (_name, moves, forget) => {
    const h = harness(moves);
    h.leader.moveRanks = { ember: 5 };
    const bonus = moveRankPpBonus(h.leader, 'Ember');
    expect(bonus).toBeGreaterThan(0);
    expect(h.engine.teachPartyMove(h.leader, 'Ember', forget)).toBe(true);
    const ember = getPMDMove('Ember');
    expect(h.pp('player').find(slot => slot.name === 'Ember')).toEqual(
        { name: 'Ember', currentPp: ember.pp + bonus, maxPp: ember.maxPp + bonus });
});

describe('teachPartyMove: who it will not teach', () => {
    it('refuses a teammate\'s mirror', () => {
        const mirror = new RemotePeerEntity('bbb-peer', 'Bulbasaur', 20, { x: 2, y: 1 });
        mirror.moves = ['Tackle'];
        const h = harness(FULL, [mirror]);
        expect(h.engine.teachPartyMove(mirror, 'Growth', null)).toBe(false);
        expect(mirror.moves).toEqual(['Tackle']);
        expect(h.store.addMessage).not.toHaveBeenCalled();
    });

    it('refuses an escort, a foe, and a body that is not the live one', () => {
        const escort = allyBody('escort-1', ['Tackle']);
        const foe = allyBody('enemy-1', ['Tackle'], { isAlly: false });
        const ally = allyBody('roster-bulba', ['Tackle']);
        const h = harness(FULL, [escort, foe, ally]);
        const snapshot = { ...ally, moves: [...ally.moves] };
        for (const body of [escort, foe, snapshot]) {
            expect(h.engine.teachPartyMove(body, 'Growth', null), body.id).toBe(false);
            expect(body.moves).toEqual(['Tackle']);
        }
    });

    it('refuses a move the member knows', () => {
        const h = harness(['Scratch', 'Ember']);
        expect(h.engine.teachPartyMove(h.leader, 'Ember', null)).toBe(false);
        expect(h.leader.moves).toEqual(['Scratch', 'Ember']);
    });
});
