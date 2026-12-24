import { vi, describe, expect, it } from 'vitest';
// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { EnemyAI } from './enemy-ai';
import { hitsAllySide } from './move-support';
import { createEntityStats, createKecleonStats } from './entity-stats-factory';
import { setGameplayRng, resetGameplayRng } from '../../../../shared/lib/util/rng';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { RemotePeerEntity } from './remote-peer-entity';
import { areHostile, isEnemy } from './entity-queries';
import { enemyDamageScalarFor } from '../../../../shared/config/balance.config';
import { pushLog } from '../../../../../testing/log-text';
import { KEEPER_AWAY, KEEPER_IN_ROOM, REGULAR_SWING, shopkeeperBoard } from '../../../../../testing/shopkeeper-board';
import { specRooms } from '../../../../../testing/spec-rooms';

describe('hitsAllySide (move data)', () => {
    it('flags the room-wide `all` family and nothing else', () => {
        // Canon PMD: Surf/Boomburst wash over everyone in the room
        expect(hitsAllySide('Surf')).toBe(true);
        expect(hitsAllySide('Boomburst')).toBe(true);
        // Aimed enemy-target moves filter their own side out
        expect(hitsAllySide('Tackle')).toBe(false);
        expect(hitsAllySide('Ember')).toBe(false);
        // Support moves are MEANT for allies — not friendly fire
        expect(hitsAllySide('Growl')).toBe(false);
        expect(hitsAllySide('not-a-move')).toBe(false);
    });
});

function partner(over: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id: 'ally-1',
        speciesName: 'Squirtle',
        pokemonId: '0007',
        position: { x: 1, y: 1 },
        direction: 'right',
        isPlayer: false,
        isAlly: true,
        moves: ['Surf', 'Tackle'],
        stats: createEntityStats('Squirtle', 20),
        ...over,
    } as unknown as DungeonEntity;
}

const foe = {
    id: 'enemy-1',
    speciesName: 'Rattata',
    pokemonId: '0019',
    position: { x: 2, y: 1 },
    direction: 'left',
    isPlayer: false,
    isAlly: false,
    moves: ['Tackle'],
    stats: createEntityStats('Rattata', 10),
} as unknown as DungeonEntity;

const leader = {
    id: 'player',
    speciesName: 'Charmander',
    pokemonId: '0004',
    position: { x: 0, y: 1 },
    direction: 'right',
    isPlayer: true,
    isAlly: false,
    moves: ['Tackle'],
    stats: createEntityStats('Charmander', 20),
} as unknown as DungeonEntity;

/** Open floor; `present` decides who is standing on the board. */
function aiContext(present: DungeonEntity[]): TurnEngineContext {
    return {
        isWalkable: () => true,
        isWalkableFor: () => true,
        canMoveTo: () => true,
        getEntityAt: (pos: { x: number; y: number }) =>
            present.find(e => e.position.x === pos.x && e.position.y === pos.y),
        getEntitiesById: (id: string) => present.find(e => e.id === id),
        getRoomIndex: specRooms(1),
        addMessage: () => undefined,
        getDungeonLevel: () => 30,
        hasTrapAt: () => false,
        isLavaAt: () => false,
    } as unknown as TurnEngineContext;
}

describe('AI never volunteers friendly fire (partner Surf)', () => {
    it('an ally next to its leader picks the aimed move, not the room-wide one', () => {
        setGameplayRng(() => 0.5);
        const ally = partner();
        // Leader at (0,1), ally at (1,1), foe at (2,1): Surf would wash over
        // the leader, so it must not even be a candidate.
        const action = EnemyAI.decide(ally, aiContext([leader, ally, foe]));
        resetGameplayRng();

        expect(action.type).toBe('attack');
        expect(action.moveName).not.toBe('Surf');
        // The aimed swing: Tackle, or the regular attack it ties with (a
        // partner's tie goes to the one that spends no PP, ally-move-scoring).
        expect([undefined, 'Tackle']).toContain(action.moveName);
        expect(action.direction).toBe('right');
    });

    it('with no teammate in the blast the same ally is free to use it', () => {
        const ally = partner();
        const results = new Set<string>();
        // Weighted pick — sample the stream so the Surf branch shows up.
        for (const roll of [0.05, 0.35, 0.65, 0.95]) {
            setGameplayRng(() => roll);
            const action = EnemyAI.decide(ally, aiContext([ally, foe]));
            if (action.moveName) results.add(action.moveName);
            resetGameplayRng();
        }
        expect(results.has('Surf')).toBe(true);
    });
});

/** Engine harness (mirrors turn-engine-regen.spec) for the private paths. */
function makeEngine() {
    const messages: string[] = [];
    const store = {
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        allyTactic: () => 'normal',
        addMessage: pushLog(messages),
        syncEntities: vi.fn(),
    };
    const grid = new EntityGrid();
    const playerAdapter = {
        id: 'player',
        speciesName: 'Charmander',
        pokemonId: '0004',
        position: { x: 1, y: 1 },
        direction: 'right' as const,
        stats: createEntityStats('Charmander', 20),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    // The regular attack is no longer a bespoke engine method — it is a
    // no-moveName action through the ordinary resolver (typeless Tackle),
    // which is exactly what the player path now runs. Range resolution needs
    // a walkable floor, which the stub renderer above cannot provide, so the
    // resolver gets the same minimal context regular-attack.spec.ts uses.
    const resolverCtx = {
        getEntityAt: (pos: { x: number; y: number }) => grid.getAt(pos),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: pushLog(messages),
    } as unknown as TurnEngineContext;
    const basicAttack = async (action: { direction: string; confused?: boolean }) => {
        CombatResolver.resolve(
            playerAdapter as never,
            { type: 'attack', ...action } as never,
            resolverCtx,
        );
    };
    return { engine, grid, playerAdapter, messages, basicAttack };
}

describe('the regular attack obeys the side rule', () => {
    it('does nothing to a teammate standing in front of you', async () => {
        const { grid, messages, basicAttack } = makeEngine();
        const ally = partner({ position: { x: 2, y: 1 } });
        grid.add(ally);
        const before = ally.stats.hp;

        await basicAttack({ direction: 'right' });

        expect(ally.stats.hp).toBe(before);
        expect(messages.some(m => /nothing happened/i.test(m))).toBe(true);
    });

    it('but a CONFUSED swing does connect with them', async () => {
        const { grid, basicAttack } = makeEngine();
        const ally = partner({ position: { x: 2, y: 1 } });
        grid.add(ally);
        const before = ally.stats.hp;

        await basicAttack({ direction: 'right', confused: true });

        expect(ally.stats.hp).toBeLessThan(before);
    });

    it('still hits the opposing side normally', async () => {
        const { grid, basicAttack } = makeEngine();
        const enemy = { ...foe, position: { x: 2, y: 1 } } as DungeonEntity;
        enemy.stats = createEntityStats('Rattata', 10);
        grid.add(enemy);
        const before = enemy.stats.hp;

        await basicAttack({ direction: 'right' });

        expect(enemy.stats.hp).toBeLessThan(before);
    });
});

/**
 * The warning's DATA (was `e2e/tests/friendly-fire.spec.ts`, first half):
 * the move slots the engine hands the HUD carry `hitsAllies` for a room-wide
 * move and `alliesInBlast` for who is standing in it right now. The ground
 * menu and the move wheel only READ these — the tag and the confirm are
 * `dungeon-ground-menu-friendly-fire.spec.ts`.
 */
describe('the leader’s move slots say who a room-wide move would catch', () => {
    /** A 7×5 room (roomIndex 1) walled off by nothing-at-all around it. */
    const ROOM = {
        getTileAt: (x: number, y: number) =>
            x >= 0 && x < 7 && y >= 0 && y < 5 ? { type: 2, roomIndex: 1 } : null,
    };

    function surfer() {
        const store = {
            belly: () => 100,
            currentWeather: () => null,
            inventory: () => [],
            allyTactic: () => 'normal',
            addMessage: () => undefined,
            syncEntities: vi.fn(),
        };
        const grid = new EntityGrid();
        // Squirtle leader, Surf in slot 1 — the e2e's party
        const leaderAdapter = {
            id: 'player',
            speciesName: 'Squirtle',
            pokemonId: '0007',
            position: { x: 3, y: 2 },
            direction: 'right' as const,
            stats: createEntityStats('Squirtle', 20),
            moves: ['Surf', 'Tackle'],
            isPlayer: true,
            isAlly: false,
            statuses: [],
        };
        const engine = new TurnEngine(
            store as never,
            grid,
            ROOM as never,
            leaderAdapter as never,
            {} as never,
        );
        const internals = engine as never as {
            ppTracker: { initEntity(id: string, moves: string[]): void };
            snapshotEntities(): {
                isPlayer: boolean;
                moveSlots?: { name: string; hitsAllies?: boolean; alliesInBlast?: number }[];
            }[];
        };
        // `runTurns` is what inits the leader's PP on a real floor.
        internals.ppTracker.initEntity(leaderAdapter.id, leaderAdapter.moves);
        const slot = (name: string) =>
            internals
                .snapshotEntities()
                .find(entity => entity.isPlayer)!
                .moveSlots!.find(s => s.name === name);
        return { grid, slot };
    }

    it('tags Surf and counts the partner standing beside the leader', () => {
        const { grid, slot } = surfer();
        // The partner spawns beside the leader, so it starts in the blast
        grid.add(partner({ id: 'ally-1', speciesName: 'Charmander', position: { x: 2, y: 2 } }));

        expect(slot('Surf')).toMatchObject({ hitsAllies: true, alliesInBlast: 1 });
        // An aimed move is not a friendly-fire risk and carries no tag
        expect(slot('Tackle')?.hitsAllies).toBeUndefined();
    });

    it('still tags Surf with nobody in range, but arms nothing', () => {
        const { slot } = surfer();
        expect(slot('Surf')).toMatchObject({ hitsAllies: true, alliesInBlast: 0 });
    });

    it('does not count a foe, or a fainted partner, as a teammate in the blast', () => {
        const { grid, slot } = surfer();
        grid.add({ ...foe, position: { x: 4, y: 2 } } as DungeonEntity);
        const fallen = partner({ position: { x: 2, y: 2 } });
        fallen.stats.hp = 0;
        grid.add(fallen);

        expect(slot('Surf')?.alliesInBlast).toBe(0);
    });
});

/**
 * Sparring (doc 25 §4): an opposing seat's mirror reports `isAlly: false`,
 * which makes `isEnemy()` true for it. That is exactly what points the
 * engine's faction rules at them — and exactly the trap for the enemy
 * DIFFICULTY layer, which keys off the same flag.
 *
 * `applyEnemyDamageTuning` is a knob for the AI's outgoing damage (doc 01).
 * Running player-vs-player damage through it would silently rescale every
 * spar by the enemy damage scalar, and nobody would see it in a number — the
 * two spars would just quietly hit for different amounts than the same two
 * Pokémon do anywhere else in the game.
 */
describe('sparring damage never takes the enemy tuning layer (doc 25 §5)', () => {
    /** Same species, level and stats — the ONLY difference is what it is. */
    function combatantStats() {
        return createEntityStats('Rattata', 20);
    }

    function hitThePlayer(attacker: DungeonEntity) {
        const { grid, playerAdapter } = makeEngine();
        const target = playerAdapter as unknown as DungeonEntity;
        target.position = { x: 2, y: 1 };
        target.stats.hp = target.stats.maxHp;
        grid.add(target);
        attacker.position = { x: 1, y: 1 };
        attacker.direction = 'right';
        grid.add(attacker);
        const ctx = {
            getEntityAt: (pos: { x: number; y: number }) => grid.getAt(pos),
            canMoveTo: () => true,
            isWalkable: () => true,
            getTurnNumber: () => 1,
            getPhase: () => 'enemy',
            addMessage: () => {},
        } as unknown as TurnEngineContext;
        setGameplayRng(() => 0.5);
        const results = CombatResolver.resolve(
            attacker as never,
            { type: 'attack', direction: 'right', moveName: 'Tackle' } as never,
            ctx,
        );
        resetGameplayRng();
        return results.reduce((total, r) => total + (r.damage ?? 0), 0);
    }

    it('an opposing peer hits differently from an identical enemy — it is not scaled', () => {
        const opponent = new RemotePeerEntity('bbb-peer', 'Rattata', 20, { x: 1, y: 1 });
        opponent.setSparringTeams('b', 'a');
        opponent.moves = ['Tackle'];
        opponent.stats = combatantStats();
        expect(opponent.isAlly).toBe(false); // …so isEnemy() says "enemy"

        const realEnemy = {
            id: 'enemy-tuned',
            speciesName: 'Rattata',
            pokemonId: '0019',
            position: { x: 1, y: 1 },
            direction: 'right',
            isPlayer: false,
            isAlly: false,
            moves: ['Tackle'],
            stats: combatantStats(),
            statuses: [],
        } as unknown as DungeonEntity;

        const peerDamage = hitThePlayer(opponent as unknown as DungeonEntity);
        const enemyDamage = hitThePlayer(realEnemy);

        expect(peerDamage).toBeGreaterThan(0);
        // The enemy's swing took its level's enemy scalar (×1.2 at Lv 20,
        // `enemyDamageScalarByLevel`); the sparring partner's identical swing
        // did not — so the untuned number is the tuned one back-divided by
        // the scalar, give or take the tuning layer's round()
        const scalar = enemyDamageScalarFor(realEnemy.stats.level);
        expect(scalar).not.toBe(1);
        expect(enemyDamage).not.toBe(peerDamage);
        expect(Math.abs(peerDamage - enemyDamage / scalar)).toBeLessThanOrEqual(1);
    });

    it('a CO-OP teammate mirror is unchanged — still an ally, still untuned', () => {
        const teammate = new RemotePeerEntity('bbb-peer', 'Rattata', 20, { x: 1, y: 1 });
        expect(teammate.isAlly).toBe(true);
        expect(isEnemy(teammate)).toBe(false);
    });
});


describe('calm Kecleon is neutral to AI, not immune to players', () => {
    function keeper(position = { x: 2, y: 1 }): DungeonEntity {
        return partner({
            id: 'kecleon-shopkeeper', speciesName: 'Kecleon', pokemonId: '0352',
            isAlly: false, isPassive: true, position, stats: createKecleonStats(),
        });
    }

    afterEach(() => resetGameplayRng());

    it('partners leave an adjacent calm keeper alone, then fight it once provoked', () => {
        setGameplayRng(() => 0.5);
        const ally = partner({ moves: ['Tackle'] });
        const shopkeeper = keeper();
        const context = aiContext([leader, ally, shopkeeper]);
        expect(areHostile(ally, shopkeeper)).toBe(false);
        expect(areHostile(shopkeeper, ally)).toBe(false);
        expect(EnemyAI.decide(ally, context).type).not.toBe('attack');

        shopkeeper.isPassive = false; // Both theft and player damage remove this flag.
        expect(areHostile(ally, shopkeeper)).toBe(true);
        expect(areHostile(shopkeeper, ally)).toBe(true);
        expect(EnemyAI.decide(ally, context)).toMatchObject({ type: 'attack', direction: 'right' });
    });

    it.each(['Surf', 'Discharge'])('partners do not splash a calm keeper with %s', moveName => {
        setGameplayRng(() => 0.5);
        const ally = partner({ moves: [moveName, 'Tackle'] });
        const shopkeeper = keeper({ x: 1, y: 2 });
        const context = aiContext([ally, foe, shopkeeper]);
        // The aimed swing (Tackle, or the regular attack it ties with).
        const calm = EnemyAI.decide(ally, context);
        expect(calm.type).toBe('attack');
        expect([undefined, 'Tackle']).toContain(calm.moveName);
        shopkeeper.isPassive = false;
        expect(EnemyAI.decide(ally, context)).toMatchObject({ type: 'attack', moveName });
    });

    it('wild enemies also avoid splashing a calm keeper', () => {
        setGameplayRng(() => 0.5);
        const enemy = partner({ isAlly: false });
        const player = { ...leader, position: { x: 2, y: 1 } };
        expect(EnemyAI.decide(enemy, aiContext([enemy, player, keeper({ x: 1, y: 2 })])))
            .toMatchObject({ type: 'attack', moveName: 'Tackle' });
    });

    it('a player can still damage a calm keeper with the regular attack', async () => {
        setGameplayRng(() => 0.5);
        const { grid, basicAttack } = makeEngine();
        const shopkeeper = keeper();
        grid.add(shopkeeper);
        const before = shopkeeper.stats.hp;
        await basicAttack({ direction: 'right' });
        expect(shopkeeper.stats.hp).toBeLessThan(before);
    });
});

describe('a calm keeper who moves into range before a queued attack lands', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    const BLIZZARD = { type: 'attack', moveName: 'Blizzard', direction: 'right' } as const;

    it('the ally swings its regular attack at the foe in front instead', async () => {
        const board = shopkeeperBoard({ moves: ['Blizzard'], keeperAt: KEEPER_AWAY });
        const pp = board.ppLeft('Blizzard');
        await board.turn(BLIZZARD, () => board.moveTo(board.keeper, KEEPER_IN_ROOM));
        expect(board.swings).toEqual([REGULAR_SWING]);
        expect(board.foe.stats.hp).toBeLessThan(900);
        expect(board.keeperHurt()).toBe(false);
        expect(board.ppLeft('Blizzard')).toBe(pp);
    });

    it('it waits when the foe is out of its swing', async () => {
        const board = shopkeeperBoard({ moves: ['Blizzard'], keeperAt: KEEPER_AWAY, foeAt: { x: 8, y: 8 } });
        await board.turn(BLIZZARD, () => board.moveTo(board.keeper, KEEPER_IN_ROOM));
        expect(board.swings).toEqual([]);
        expect(board.keeperHurt()).toBe(false);
    });

    it('it casts the move when he stays away', async () => {
        const board = shopkeeperBoard({ moves: ['Blizzard'], keeperAt: KEEPER_AWAY });
        await board.turn(BLIZZARD);
        expect(board.swings).toEqual(['Blizzard']);
        expect(board.foe.stats.hp).toBeLessThan(900);
    });
});
