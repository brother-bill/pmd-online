import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { EnemyAI } from './enemy-ai';
import {
    StatusEngine,
    disabledMove,
    getStatuses,
    hasAfflictingStatus,
    hasStatus,
    isRooted,
    mapDexStatus,
    tormentBlocksMove,
} from './status-engine';
import type { StatusTickEnv } from './status-engine';
import type { DamageSource } from './defeat-report';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { pushLog } from '../../../../../testing/log-text';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from './entity-types';

/**
 * G4c — the four states the DEX could already describe (design doc 30 §1.1):
 * Ingrain, Perish Song, Torment and Disable.
 *
 * Three of them had a `volatileStatus` in the move data all along and no PMD
 * state for `mapDexStatus` to name, which is the only reason `move-support.ts`
 * had to hide their moves. Perish Song is the odd one out and has no volatile
 * at all, so it is branched by name like Curse and Substitute.
 *
 * Same discipline as `utility-statuses.spec.ts`: every number is pinned to a
 * BALANCE knob rather than a literal, and every roll is pinned, so the
 * assertions are about the RULE and never about the draw.
 */

/** Pinned roll: every `chance(p)` below resolves as 0.5 < p. */
const PINNED_RANDOM = 0.5;

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
    level = 20,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, level),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

/** A context with a REAL StatusEngine behind `applyStatusToEntity`. */
function makeContext(entities: DungeonEntity[]) {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => PINNED_RANDOM);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getEntitiesById: id => entities.find(e => e.id === id),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
        // The `floor` range Perish Song needs — everyone still standing.
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
    };
    const env: StatusTickEnv = {
        getEntitiesById: id => entities.find(e => e.id === id),
    };
    return { context, env, messages, statusEngine, entities };
}

function cast(user: DungeonEntity, moveName: string, context: TurnEngineContext) {
    return CombatResolver.resolve(user, { type: 'attack', moveName }, context);
}

/** Run `count` world ticks and total the HP the ticking entity lost. */
function tickTimes(
    statusEngine: StatusEngine,
    entity: DungeonEntity,
    count: number,
    env?: StatusTickEnv,
    messages?: string[],
): number {
    let total = 0;
    for (let i = 0; i < count; i++) {
        const { damage } = statusEngine.tick(entity, messages && pushLog(messages), env);
        entity.stats.hp -= damage;
        total += damage;
    }
    return total;
}

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('the dex volatiles the whitelist now names', () => {
    it('maps the three that had one, and still refuses an unbuilt one', () => {
        expect(mapDexStatus('ingrain')).toBe('ingrain');
        expect(mapDexStatus('torment')).toBe('torment');
        expect(mapDexStatus('disable')).toBe('disable');
        // Imprison's volatile is every bit as readable and nothing acts on
        // it — the switch is a whitelist precisely so this stays null.
        expect(mapDexStatus('imprison')).toBeNull();
        // Perish Song's dex entry carries no volatile at all, which is why
        // it is whitelisted by NAME in move-support.ts.
        expect(mapDexStatus('perishsong')).toBeNull();
    });
});

describe('Ingrain', () => {
    function rooted(hp?: number) {
        const user = makeEntity({
            id: 'player',
            speciesName: 'Roselia',
            position: { x: 1, y: 1 },
            isPlayer: true,
            moves: ['Ingrain'],
        });
        if (hp !== undefined) user.stats.hp = hp;
        return { user, ...makeContext([user]) };
    }

    it('the move roots its USER — never anybody else', () => {
        const { user, context } = rooted();
        cast(user, 'Ingrain', context);
        expect(hasStatus(user, 'ingrain')).toBe(true);
        expect(isRooted(user)).toBe(true);
    });

    it('draws ingrainHeal back every ingrainEveryTurns ticks', () => {
        const { user, statusEngine, env } = rooted();
        user.stats.hp = user.stats.maxHp - 10;
        statusEngine.apply(user, 'ingrain');
        const before = user.stats.hp;

        // One short of the cadence: nothing has come back yet.
        tickTimes(statusEngine, user, BALANCE.ingrainEveryTurns - 1, env);
        expect(user.stats.hp).toBe(before);

        tickTimes(statusEngine, user, 1, env);
        expect(user.stats.hp).toBe(before + BALANCE.ingrainHeal);
    });

    it('never overheals past max, and the tick reports no damage either way', () => {
        const { user, statusEngine, env } = rooted();
        statusEngine.apply(user, 'ingrain');
        expect(user.stats.hp).toBe(user.stats.maxHp);
        // The regen is an HP write, not a negative `damage` — every caller
        // guards on `damage > 0` and would drop one.
        expect(tickTimes(statusEngine, user, BALANCE.ingrainEveryTurns * 2, env)).toBe(0);
        expect(user.stats.hp).toBe(user.stats.maxHp);
    });

    it('expires after ingrainTurns', () => {
        const { user, statusEngine, env } = rooted();
        statusEngine.apply(user, 'ingrain');
        expect(getStatuses(user)[0].turnsLeft).toBe(BALANCE.ingrainTurns);
        tickTimes(statusEngine, user, BALANCE.ingrainTurns, env);
        expect(hasStatus(user, 'ingrain')).toBe(false);
        expect(isRooted(user)).toBe(false);
    });

    it('is a boon, not an affliction — the AI must not read it as a debuff', () => {
        const { user, statusEngine } = rooted();
        statusEngine.apply(user, 'ingrain');
        expect(hasAfflictingStatus(user)).toBe(false);
    });
});

describe('Perish Song', () => {
    function singer() {
        const user = makeEntity({
            id: 'player',
            speciesName: 'Lapras',
            position: { x: 1, y: 1 },
            isPlayer: true,
            moves: ['Perish Song'],
        });
        const ally = makeEntity({
            id: 'ally-1',
            speciesName: 'Pikachu',
            position: { x: 2, y: 1 },
            isAlly: true,
        });
        // Far enough away that no RANGE would ever reach it: the song is a
        // floor effect, and that is exactly what this proves.
        const far = makeEntity({ id: 'enemy-1', speciesName: 'Machop', position: { x: 40, y: 40 } });
        const near = makeEntity({ id: 'enemy-2', speciesName: 'Rattata', position: { x: 3, y: 1 } });
        return { user, ally, far, near, ...makeContext([user, ally, far, near]) };
    }

    it('reaches every hostile on the floor, however far away', () => {
        const { user, far, near, context } = singer();
        cast(user, 'Perish Song', context);
        expect(hasStatus(far, 'perishSong')).toBe(true);
        expect(hasStatus(near, 'perishSong')).toBe(true);
    });

    it('spares the singer and its own side', () => {
        const { user, ally, context } = singer();
        cast(user, 'Perish Song', context);
        expect(hasStatus(user, 'perishSong')).toBe(false);
        expect(hasStatus(ally, 'perishSong')).toBe(false);
    });

    it('reaches the whole TEAM when a wild Pokémon sings it', () => {
        const { user, ally, near, context } = singer();
        cast(near, 'Perish Song', context);
        expect(hasStatus(user, 'perishSong')).toBe(true);
        expect(hasStatus(ally, 'perishSong')).toBe(true);
        expect(hasStatus(near, 'perishSong')).toBe(false);
    });

    it('counts down out loud and then faints the hearer outright', () => {
        const { near, statusEngine, env, messages } = singer();
        statusEngine.apply(near, 'perishSong');
        near.stats.hp = near.stats.maxHp;

        // Every turn but the last is a countdown line and no damage at all.
        expect(tickTimes(statusEngine, near, BALANCE.perishSongTurns - 1, env, messages)).toBe(0);
        expect(messages).toContain(
            `Rattata's Perish Song count fell to ${BALANCE.perishSongTurns - 1}!`,
        );

        // The last one is lethal whatever the HP bar says.
        const hpBefore = near.stats.hp;
        const dealt = tickTimes(statusEngine, near, 1, env, messages);
        expect(dealt).toBeGreaterThanOrEqual(hpBefore);
        expect(near.stats.hp).toBeLessThanOrEqual(0);
        expect(messages).toContain("Rattata's Perish Song count fell to 0!");
        expect(hasStatus(near, 'perishSong')).toBe(false);
    });

    it('credits the faint to the song in the defeat report', () => {
        const { near, statusEngine } = singer();
        const fatal: DamageSource[] = [];
        const env: StatusTickEnv = {
            getEntitiesById: () => undefined,
            recordFatalDamage: (_t, hit) => void fatal.push(hit),
        };
        statusEngine.apply(near, 'perishSong');
        tickTimes(statusEngine, near, BALANCE.perishSongTurns, env);
        expect(fatal.map(f => f.source)).toContainEqual({ key: 'dungeon.status.name.perishSong' });
    });

    it('fails out loud with nothing hostile left to hear it', () => {
        const user = makeEntity({
            id: 'player',
            speciesName: 'Lapras',
            isPlayer: true,
            moves: ['Perish Song'],
        });
        const { context, messages } = makeContext([user]);
        cast(user, 'Perish Song', context);
        expect(messages).toContain('...but it failed!');
    });

    it('ends with the floor, like every other status', () => {
        const { near, statusEngine } = singer();
        statusEngine.apply(near, 'perishSong');
        statusEngine.clearAll(near);
        expect(hasStatus(near, 'perishSong')).toBe(false);
    });
});

describe('Torment', () => {
    function tormentedPair() {
        const user = makeEntity({
            id: 'enemy-1',
            speciesName: 'Chimchar',
            position: { x: 1, y: 1 },
            moves: ['Torment'],
        });
        const victim = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            position: { x: 2, y: 1 },
            isPlayer: true,
            moves: ['Tackle', 'Karate Chop'],
        });
        return { user, victim, ...makeContext([user, victim]) };
    }

    it('the move lands the state', () => {
        const { user, victim, context } = tormentedPair();
        cast(user, 'Torment', context);
        expect(hasStatus(victim, 'torment')).toBe(true);
    });

    it('refuses the last move used, and only that one', () => {
        const { victim, statusEngine } = tormentedPair();
        statusEngine.apply(victim, 'torment');
        victim.stats.lastMoveUsed = 'Karate Chop';
        expect(tormentBlocksMove(victim, 'Karate Chop')).toBe(true);
        expect(tormentBlocksMove(victim, 'Tackle')).toBe(false);
    });

    it('follows the last move rather than freezing on one', () => {
        // EoS words it as "the last move it used", read live — which is the
        // mainline's "never twice in a row" from the other side. Cast
        // something else and the tormented move frees up behind you.
        const { victim, statusEngine } = tormentedPair();
        statusEngine.apply(victim, 'torment');
        victim.stats.lastMoveUsed = 'Karate Chop';
        victim.stats.lastMoveUsed = 'Tackle';
        expect(tormentBlocksMove(victim, 'Karate Chop')).toBe(false);
        expect(tormentBlocksMove(victim, 'Tackle')).toBe(true);
    });

    it('refuses nothing from a target that has not cast anything', () => {
        const { victim, statusEngine } = tormentedPair();
        statusEngine.apply(victim, 'torment');
        expect(victim.stats.lastMoveUsed).toBeUndefined();
        expect(tormentBlocksMove(victim, 'Tackle')).toBe(false);
    });

    it('an un-tormented Pokémon is refused nothing', () => {
        const { victim } = tormentedPair();
        victim.stats.lastMoveUsed = 'Tackle';
        expect(tormentBlocksMove(victim, 'Tackle')).toBe(false);
    });

    it('lasts the floor — EoS gives it no clock of its own', () => {
        const { victim, statusEngine, env } = tormentedPair();
        statusEngine.apply(victim, 'torment');
        expect(getStatuses(victim)[0].turnsLeft).toBe(-1);
        tickTimes(statusEngine, victim, 40, env);
        expect(hasStatus(victim, 'torment')).toBe(true);
        statusEngine.clearAll(victim);
        expect(hasStatus(victim, 'torment')).toBe(false);
    });
});

describe('Disable', () => {
    function disablingPair() {
        const user = makeEntity({
            id: 'enemy-1',
            speciesName: 'Venonat',
            position: { x: 1, y: 1 },
            moves: ['Disable'],
        });
        const victim = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            position: { x: 2, y: 1 },
            isPlayer: true,
            moves: ['Tackle', 'Karate Chop'],
        });
        return { user, victim, ...makeContext([user, victim]) };
    }

    it('seals the move the target last cast, and names it in the log', () => {
        const { user, victim, context, messages } = disablingPair();
        victim.stats.lastMoveUsed = 'Karate Chop';
        cast(user, 'Disable', context);
        expect(hasStatus(victim, 'disable')).toBe(true);
        expect(disabledMove(victim)).toBe('Karate Chop');
        expect(messages).toContain("Machop's Karate Chop was disabled!");
    });

    it('holds its move even as the target casts others — unlike Torment', () => {
        const { user, victim, context } = disablingPair();
        victim.stats.lastMoveUsed = 'Karate Chop';
        cast(user, 'Disable', context);
        victim.stats.lastMoveUsed = 'Tackle';
        expect(disabledMove(victim)).toBe('Karate Chop');
    });

    it('fails against a target that has not cast anything yet', () => {
        const { user, victim, context, messages } = disablingPair();
        expect(victim.stats.lastMoveUsed).toBeUndefined();
        cast(user, 'Disable', context);
        expect(hasStatus(victim, 'disable')).toBe(false);
        expect(messages.join(' ')).toMatch(/is unaffected!/);
    });

    it('is refused outright with no move named — a nameless lock seals nothing', () => {
        const { victim, statusEngine } = disablingPair();
        expect(statusEngine.apply(victim, 'disable')).toBe(false);
    });

    it('expires after disableTurns', () => {
        const { victim, statusEngine, env } = disablingPair();
        statusEngine.apply(victim, 'disable', undefined, undefined, { moveName: 'Tackle' });
        expect(getStatuses(victim)[0].turnsLeft).toBe(BALANCE.disableTurns);
        tickTimes(statusEngine, victim, BALANCE.disableTurns, env);
        expect(hasStatus(victim, 'disable')).toBe(false);
        expect(disabledMove(victim)).toBeNull();
    });
});

/**
 * The rules that only exist once a real TurnEngine is holding the pieces:
 * the two move locks folded into `canEntityUseMove`, and the root gating
 * `canMoveTo` and `warpEntity`. Same minimal harness as
 * `utility-statuses.spec.ts` — a store stub and a grid, no scene.
 */
describe('the engine-level locks and the root', () => {
    function makeEngine(playerMoves: string[]) {
        const messages: string[] = [];
        const store = {
            inventory: () => [],
            addMessage: pushLog(messages),
            setEndReason: vi.fn(),
            endDungeon: vi.fn(),
            syncEntities: vi.fn(),
            turnNumber: () => 1,
        };
        const grid = new EntityGrid();
        const playerAdapter = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            isPlayer: true,
            moves: playerMoves,
        });
        grid.add(playerAdapter);
        // A one-tile-type floor and an empty tile-state map: enough for
        // `canMoveTo` to answer "yes" about an open neighbour, which is the
        // baseline the root has to flip.
        const engine = new TurnEngine(
            store as never,
            grid,
            { getTileAt: () => ({ type: 2 }) } as never,
            playerAdapter as never,
            { getTileStateAt: () => null } as never,
        );
        const internals = engine as never as {
            ppTracker: { initEntity(id: string, moves: string[]): void };
        };
        internals.ppTracker.initEntity(playerAdapter.id, playerMoves);
        return { engine, playerAdapter, messages };
    }

    it('Torment refuses the last move through canEntityUseMove, and only it', () => {
        const { engine, playerAdapter } = makeEngine(['Tackle', 'Karate Chop']);
        playerAdapter.stats.lastMoveUsed = 'Karate Chop';
        expect(engine.canEntityUseMove('player', 'Karate Chop')).toBe(true);

        playerAdapter.statuses = [{ type: 'torment', turnsLeft: -1 } as EntityStatus];
        expect(engine.canEntityUseMove('player', 'Karate Chop')).toBe(false);
        expect(engine.canEntityUseMove('player', 'Tackle')).toBe(true);
    });

    it('Disable refuses its own named move through the same gate', () => {
        const { engine, playerAdapter } = makeEngine(['Tackle', 'Karate Chop']);
        playerAdapter.statuses = [
            { type: 'disable', turnsLeft: 3, data: { moveName: 'Tackle' } } as EntityStatus,
        ];
        expect(engine.canEntityUseMove('player', 'Tackle')).toBe(false);
        expect(engine.canEntityUseMove('player', 'Karate Chop')).toBe(true);
    });

    it('Ingrain roots the holder — no tile is reachable, and no warp moves it', () => {
        const { engine, playerAdapter, messages } = makeEngine(['Tackle']);
        expect(engine.canMoveTo(playerAdapter, { x: 2, y: 1 })).toBe(true);

        playerAdapter.statuses = [{ type: 'ingrain', turnsLeft: 5 } as EntityStatus];
        expect(engine.canMoveTo(playerAdapter, { x: 2, y: 1 })).toBe(false);
        // Every displacement in the game (Warp Trap, Gust Trap, Warp Orb,
        // Warp Seed, warp-foes) comes through this one call.
        expect(engine.warpEntity(playerAdapter)).toBe(false);
        expect(messages).toContain("Machop's roots held it in place!");
    });
});

describe('enemy AI scores the four', () => {
    /** A hostile `distance` tiles from a foe, with the given kits. */
    function board(distance: number, enemyMoves: string[], foeMoves: string[]) {
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Gastly',
            position: { x: 1, y: 1 },
            moves: enemyMoves,
        });
        const player = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            position: { x: 1 + distance, y: 1 },
            isPlayer: true,
            moves: foeMoves,
        });
        return { enemy, player, ...makeContext([enemy, player]) };
    }

    it('Torment only scores against a foe that has cast something', () => {
        setGameplayRng(() => 0.99);
        const fresh = board(1, ['Tackle', 'Torment'], ['Karate Chop']);
        expect(EnemyAI.decide(fresh.enemy, fresh.context).moveName).toBe('Tackle');

        const seen = board(1, ['Tackle', 'Torment'], ['Karate Chop']);
        seen.player.stats.lastMoveUsed = 'Karate Chop';
        expect(EnemyAI.decide(seen.enemy, seen.context)).toMatchObject({ moveName: 'Torment' });
    });

    it('Disable only scores against a foe that has cast something', () => {
        setGameplayRng(() => 0.99);
        const fresh = board(1, ['Tackle', 'Disable'], ['Karate Chop']);
        expect(EnemyAI.decide(fresh.enemy, fresh.context).moveName).toBe('Tackle');

        const seen = board(1, ['Tackle', 'Disable'], ['Karate Chop']);
        seen.player.stats.lastMoveUsed = 'Karate Chop';
        expect(EnemyAI.decide(seen.enemy, seen.context)).toMatchObject({ moveName: 'Disable' });
    });

    it('reaches for Perish Song, and never sings it twice at the same foe', () => {
        setGameplayRng(() => 0.99);
        const fresh = board(1, ['Tackle', 'Perish Song'], ['Karate Chop']);
        expect(EnemyAI.decide(fresh.enemy, fresh.context)).toMatchObject({
            moveName: 'Perish Song',
        });

        const already = board(1, ['Tackle', 'Perish Song'], ['Karate Chop']);
        already.statusEngine.apply(already.player, 'perishSong');
        setGameplayRng(() => 0.99);
        expect(EnemyAI.decide(already.enemy, already.context).moveName).toBe('Tackle');
    });

    it('never roots itself with a foe adjacent, however hurt it is', () => {
        setGameplayRng(() => 0.99);
        const cornered = board(1, ['Tackle', 'Ingrain'], ['Karate Chop']);
        cornered.enemy.stats.hp = 1;
        expect(EnemyAI.decide(cornered.enemy, cornered.context).moveName).not.toBe('Ingrain');
    });

    it('roots to heal only when hurt and out of reach', () => {
        setGameplayRng(() => 0.99);
        const healthy = board(5, ['Tackle', 'Ingrain'], ['Karate Chop']);
        expect(EnemyAI.decide(healthy.enemy, healthy.context).moveName).not.toBe('Ingrain');

        const hurt = board(5, ['Tackle', 'Ingrain'], ['Karate Chop']);
        hurt.enemy.stats.hp = 1;
        setGameplayRng(() => 0.01);
        expect(EnemyAI.decide(hurt.enemy, hurt.context)).toMatchObject({ moveName: 'Ingrain' });
    });
});
