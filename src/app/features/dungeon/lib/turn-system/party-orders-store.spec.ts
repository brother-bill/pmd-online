import { TestBed } from '@angular/core/testing';
import { DungeonTurnStore } from './dungeon-turn.store';
import { DEFAULT_ALLY_TACTIC } from './ally-tactics';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntitySnapshot } from './entity-types';

/**
 * The store half of doc 30 §1.5: orders are per-ally and run-scoped, and
 * `canSwitchLeader` is the foe-adjacency half of the EoS switch rule — the
 * one fact both the ground menu's grey-out and the scene's refusal read, so
 * they cannot disagree about what the player is allowed to do.
 */

function snapshot(
    id: string,
    pos: { x: number; y: number },
    flags: { isPlayer?: boolean; isAlly?: boolean; hp?: number } = {},
): DungeonEntitySnapshot {
    const stats = createEntityStats('Rattata', 5);
    stats.hp = flags.hp ?? stats.maxHp;
    return {
        id,
        speciesName: id,
        pokemonId: '0019',
        position: pos,
        direction: 'down',
        stats,
        moves: ['Tackle'],
        isPlayer: flags.isPlayer ?? false,
        isAlly: flags.isAlly ?? false,
    };
}

function makeStore() {
    return TestBed.configureTestingModule({}).inject(DungeonTurnStore);
}

describe('ally orders are per-ally and survive the run', () => {
    it('an ally with no order given reads as the default', () => {
        const store = makeStore();
        expect(store.allyTacticFor('roster-partner')).toBe(DEFAULT_ALLY_TACTIC);
    });

    it('ordering one ally leaves the others alone', () => {
        const store = makeStore();
        store.setAllyTactic('roster-partner', 'wait-there');
        expect(store.allyTacticFor('roster-partner')).toBe('wait-there');
        expect(store.allyTacticFor('roster-third')).toBe(DEFAULT_ALLY_TACTIC);
    });

    it('a new floor keeps the orders; a new expedition clears them', () => {
        const store = makeStore();
        store.startDungeon();
        store.setAllyTactic('roster-partner', 'go-after-foes');

        store.resetForNewFloor();
        expect(store.allyTacticFor('roster-partner')).toBe('go-after-foes');

        store.startDungeon();
        expect(store.allyTacticFor('roster-partner')).toBe(DEFAULT_ALLY_TACTIC);
    });
});

describe('canSwitchLeader — the foe-adjacency half of the EoS rule', () => {
    it('is true on a quiet floor with a living leader', () => {
        const store = makeStore();
        store.startDungeon();
        store.syncEntities([
            snapshot('player', { x: 5, y: 5 }, { isPlayer: true }),
            snapshot('roster-partner', { x: 6, y: 5 }, { isAlly: true }),
            snapshot('enemy-1', { x: 9, y: 5 }),
        ]);
        expect(store.canSwitchLeader()).toBe(true);
    });

    it('goes false the moment a foe steps beside the leader — diagonals too', () => {
        const store = makeStore();
        store.startDungeon();
        store.syncEntities([
            snapshot('player', { x: 5, y: 5 }, { isPlayer: true }),
            snapshot('enemy-1', { x: 6, y: 6 }),
        ]);
        expect(store.canSwitchLeader()).toBe(false);
    });

    it('ignores an adjacent ALLY — only hostiles block the handover', () => {
        const store = makeStore();
        store.startDungeon();
        store.syncEntities([
            snapshot('player', { x: 5, y: 5 }, { isPlayer: true }),
            snapshot('roster-partner', { x: 5, y: 6 }, { isAlly: true }),
        ]);
        expect(store.canSwitchLeader()).toBe(true);
    });

    it('ignores a DOWNED adjacent foe — a corpse is not a threat', () => {
        const store = makeStore();
        store.startDungeon();
        store.syncEntities([
            snapshot('player', { x: 5, y: 5 }, { isPlayer: true }),
            snapshot('enemy-1', { x: 5, y: 6 }, { hp: 0 }),
        ]);
        expect(store.canSwitchLeader()).toBe(true);
    });

    it('is false while the scene holds the lock (cutscene / pit / dojo / MP)', () => {
        const store = makeStore();
        store.startDungeon();
        store.syncEntities([snapshot('player', { x: 5, y: 5 }, { isPlayer: true })]);
        store.setLeaderSwitchLocked(true);
        expect(store.canSwitchLeader()).toBe(false);
        store.setLeaderSwitchLocked(false);
        expect(store.canSwitchLeader()).toBe(true);
    });

    it('is false with no live run at all', () => {
        const store = makeStore();
        store.endDungeon();
        expect(store.canSwitchLeader()).toBe(false);
    });
});
