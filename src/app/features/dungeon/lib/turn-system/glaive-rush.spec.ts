import { vi } from 'vitest';

// Same reason as ability-behaviour.spec.ts: EventBus wraps a Phaser emitter
// and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import {
    StatusEngine,
    STATUS_META,
    STATUS_ACTIONS,
    curableByWonderTile,
    hasAfflictingStatus,
    isWideOpen,
    wideOpenScalarFor,
} from './status-engine';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { pushLogKeys } from '../../../../../testing/log-text';
import { getMoveMechanics } from '../../../../shared/lib/pokemon-data';

/**
 * Glaive Rush (doc 83 §3.11, #7114): a landed hit leaves its user Wide Open
 * until the user's next turn. Every strike on a Wide Open body hits (no
 * accuracy draw) and deals `BALANCE.wideOpenDamageScalar` times the damage.
 * The state ends as the holder's own next turn starts (`canAct`), and two
 * turns of the floor's clock bound it.
 */

/** The seeded stream pinned: moves hit, no crit at the base rate. */
const PINNED_RANDOM = 0.5;

type Side = 'player' | 'foe';

function body(id: string, speciesName: string, x: number, side: Side): DungeonEntity {
    const stats = createEntityStats(speciesName, 30);
    // Room for any hit here to leave it standing.
    stats.maxHp = 900;
    stats.hp = 900;
    return {
        id,
        pokemonId: '0000',
        speciesName,
        position: { x, y: 5 },
        direction: side === 'foe' ? 'left' : 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        isPlayer: side === 'player',
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function makeContext(entities: DungeonEntity[], statusEngine = new StatusEngine(() => PINNED_RANDOM)) {
    const keys: string[] = [];
    const addMessage = pushLogKeys(keys) as TurnEngineContext['addMessage'];
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getWeather: () => null,
        addMessage,
        removeEntity: () => undefined,
        getAllAllies: () => [],
        getAllEnemies: () => entities.filter(e => !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        getFloorBodies: () => entities.filter(e => e.stats.hp > 0),
        applyStatusToEntity: (target, status, source, data) => statusEngine.apply(target, status, addMessage, source, data),
        cureStatusOnEntity: (target, status) => statusEngine.cure(target, status, addMessage),
    };
    return { context, keys };
}

const cast = (moveName: string, direction: EntityAction['direction'] = 'right'): EntityAction => ({
    type: 'attack',
    moveName,
    direction,
});

/** `attacker` strikes the body next to it with `moveName`, counting the stream's draws. */
function strike(attacker: DungeonEntity, target: DungeonEntity, moveName: string, value = PINNED_RANDOM) {
    let draws = 0;
    setGameplayRng(() => {
        draws++;
        return value;
    });
    const { context, keys } = makeContext([attacker, target]);
    const direction = target.position.x > attacker.position.x ? 'right' : 'left';
    const [result] = CombatResolver.resolve(attacker, cast(moveName, direction), context);
    return { result, keys, draws };
}

function wideOpen(entity: DungeonEntity): DungeonEntity {
    entity.statuses = [...(entity.statuses ?? []), { type: 'wideOpen', turnsLeft: BALANCE.wideOpenTurns }];
    return entity;
}

/** The most evasive body the board can hold: an ordinary roll of 0.99 misses it. */
function evasive(entity: DungeonEntity): DungeonEntity {
    entity.stats.statStages = { ...entity.stats.statStages, evasion: 20 };
    return entity;
}

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('Glaive Rush: the move', () => {
    it('lays Wide Open on its user, read off the dex, and nothing else does', () => {
        const mechanics = getMoveMechanics('Glaive Rush');
        expect(mechanics.selfStatus).toBe('wideOpen');
        expect(mechanics.sources.selfStatus).toBe('dex');
        expect(mechanics.categories).toContain('status-chance');
        // The dex's other self volatiles are not states here: a recharge is
        // `recharge`'s, Roost's is doc 98's, and Outrage's lock and Uproar are none.
        expect(getMoveMechanics('Roost').selfStatus).toBe('roosting');
        for (const name of ['Hyper Beam', 'Outrage', 'Uproar', 'Rage', 'Tackle']) {
            expect(getMoveMechanics(name).selfStatus, name).toBeNull();
        }
    });

    it('leaves its user Wide Open when it lands', () => {
        const user = body('player', 'Garchomp', 1, 'player');
        const foe = body('enemy-0', 'Rattata', 2, 'foe');
        const { result, keys } = strike(user, foe, 'Glaive Rush');
        expect(result?.hit).toBe(true);
        expect(isWideOpen(user)).toBe(true);
        expect(user.statuses?.find(s => s.type === 'wideOpen')?.turnsLeft).toBe(BALANCE.wideOpenTurns);
        expect(keys).toContain('dungeon.log.status.wideOpen.applied');
        expect(isWideOpen(foe)).toBe(false);
    });

    it('leaves it guarded when it misses', () => {
        const user = body('player', 'Garchomp', 1, 'player');
        const foe = evasive(body('enemy-0', 'Rattata', 2, 'foe'));
        const { result } = strike(user, foe, 'Glaive Rush', 0.99);
        expect(result?.hit).toBe(false);
        expect(isWideOpen(user)).toBe(false);
    });
});

describe('a strike on a Wide Open body', () => {
    it('always hits, and draws no accuracy roll for it', () => {
        const attacker = body('enemy-0', 'Rattata', 2, 'foe');
        const guarded = strike(attacker, evasive(body('player', 'Garchomp', 1, 'player')), 'Tackle', 0.99);
        expect(guarded.result?.hit).toBe(false);

        const open = strike(body('enemy-0', 'Rattata', 2, 'foe'), wideOpen(evasive(body('player', 'Garchomp', 1, 'player'))), 'Tackle', 0.99);
        expect(open.result?.hit).toBe(true);

        // The same landed strike, guarded and Wide Open: one draw fewer, the
        // accuracy roll, and nothing else moves.
        const landed = strike(body('enemy-0', 'Rattata', 2, 'foe'), body('player', 'Garchomp', 1, 'player'), 'Tackle');
        const sure = strike(body('enemy-0', 'Rattata', 2, 'foe'), wideOpen(body('player', 'Garchomp', 1, 'player')), 'Tackle');
        expect(landed.result?.hit && sure.result?.hit).toBe(true);
        expect(sure.draws).toBe(landed.draws - 1);
    });

    it('takes double damage', () => {
        const plain = strike(body('enemy-0', 'Rattata', 2, 'foe'), body('player', 'Garchomp', 1, 'player'), 'Tackle');
        const open = strike(body('enemy-0', 'Rattata', 2, 'foe'), wideOpen(body('player', 'Garchomp', 1, 'player')), 'Tackle');
        expect(plain.result?.damage).toBeGreaterThan(0);
        expect(open.result?.damage).toBe(plain.result!.damage * BALANCE.wideOpenDamageScalar);
    });

    it('takes a fixed number as it is', () => {
        const plain = strike(body('enemy-0', 'Rattata', 2, 'foe'), body('player', 'Garchomp', 1, 'player'), 'Dragon Rage');
        const open = strike(body('enemy-0', 'Rattata', 2, 'foe'), wideOpen(body('player', 'Garchomp', 1, 'player')), 'Dragon Rage');
        expect(open.result?.damage).toBe(plain.result?.damage);
    });

    it("leaves the holder's own strikes as they were: the draw and the damage", () => {
        const plain = strike(body('player', 'Garchomp', 1, 'player'), body('enemy-0', 'Rattata', 2, 'foe'), 'Tackle');
        const open = strike(wideOpen(body('player', 'Garchomp', 1, 'player')), body('enemy-0', 'Rattata', 2, 'foe'), 'Tackle');
        expect(open.draws).toBe(plain.draws);
        expect(open.result?.damage).toBe(plain.result?.damage);
        expect(wideOpenScalarFor(body('x', 'Rattata', 1, 'foe'))).toBe(1);
    });
});

describe('Wide Open ends as decided (doc 83 §3.11)', () => {
    it('is an affliction that takes no action, timed, so a Wonder Tile cures it', () => {
        expect(STATUS_META.wideOpen).toMatchObject({ major: false, endsAtOwnTurn: true, bossFullDuration: true });
        expect(STATUS_META.wideOpen.beneficial).toBeFalsy();
        expect(STATUS_ACTIONS.wideOpen).toEqual({ move: true, attack: true, useItem: true, throwItem: true });
        expect(curableByWonderTile('wideOpen')).toBe(true);
        expect(hasAfflictingStatus(wideOpen(body('player', 'Garchomp', 1, 'player')))).toBe(true);
    });

    it("ends as the holder's next turn starts, with its line, and the turn is still taken", () => {
        const engine = new StatusEngine(() => PINNED_RANDOM);
        const holder = wideOpen(body('player', 'Garchomp', 1, 'player'));
        const keys: string[] = [];
        expect(engine.canAct(holder, pushLogKeys(keys))).toBe(true);
        expect(isWideOpen(holder)).toBe(false);
        expect(keys).toEqual(['dungeon.log.status.wideOpen.expired']);
    });

    it('ends at that turn even when another state takes the turn', () => {
        const engine = new StatusEngine(() => PINNED_RANDOM);
        const holder = wideOpen(body('player', 'Garchomp', 1, 'player'));
        holder.statuses!.push({ type: 'sleep', turnsLeft: 3 });
        expect(engine.canAct(holder)).toBe(false);
        expect(isWideOpen(holder)).toBe(false);
    });

    it("survives the clock's tick at the end of the round that laid it, and two ticks end it", () => {
        const engine = new StatusEngine(() => PINNED_RANDOM);
        const holder = body('enemy-0', 'Garchomp', 1, 'foe');
        expect(engine.apply(holder, 'wideOpen')).toBe(true);
        engine.tick(holder);
        expect(isWideOpen(holder)).toBe(true);
        engine.tick(holder);
        expect(isWideOpen(holder)).toBe(false);
    });

    it('holds its whole bound on a boss', () => {
        const engine = new StatusEngine(() => PINNED_RANDOM);
        const boss = body('enemy-0', 'Garchomp', 1, 'foe');
        boss.isBoss = true;
        expect(engine.apply(boss, 'wideOpen')).toBe(true);
        expect(boss.statuses?.find(s => s.type === 'wideOpen')?.turnsLeft).toBe(BALANCE.wideOpenTurns);
    });
});
