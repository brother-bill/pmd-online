import { vi } from 'vitest';

// The resolver's EventBus wraps a Phaser emitter; the shared stub, never an inline one.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { vfxHitsFromResults } from './combat-vfx';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { explosionFizzles } from './explosion-blast';
import { TurnEngine } from './turn-engine';
import { blastWalls } from './wall-dig';
import { DungeonStateManager } from '../dungeon-state';
import { pushLog } from '../../../../../testing/log-text';
import { AppEvents, EventBus } from '../../../../shared/events';
import { EOS_EXPLOSION_FOE_DAMAGE, getPMDMove } from '../../../../shared/lib/pokemon-data';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Explosion and Self-Destruct as Explorers of Sky has them (owner
 * 2026-12-10, from a playtest the day before: an Explosion "aimed" at its
 * target from a hallway, and a Minior that tried Explosion three turns in a
 * row and paid nothing). `self-ko-moves.spec.ts` pins the damage; this file
 * pins the rest of the rule:
 *
 * - the blast is a square centered on the USER (Self-Destruct 3×3,
 *   Explosion 5×5) that catches both sides, and it is drawn once there;
 * - the user always explodes and pays its share, with nobody in range too;
 * - Damp anywhere on the floor, or rain, stops it whole, and the AI never
 *   picks an explosion that would be stopped, nor one that reaches nobody;
 * - the blast destroys the ground items in its square (not a shop's stock or
 *   a mission's item) and breaks its breakable walls, through the floor's
 *   shared paths.
 *
 * Every draw is pinned at 0.5 in the resolver: an explosion rolls no
 * accuracy, and nothing here is critical.
 */

const MAX_HP = 300;

function body(
    id: string,
    species: string,
    at: GridPosition,
    flags: Partial<DungeonEntity> = {},
): DungeonEntity {
    const stats = createEntityStats(species, 30);
    // No ability unless a test gives one: Damp or Sturdy would move what this reads.
    stats.ability = undefined;
    stats.maxHp = MAX_HP;
    stats.hp = MAX_HP;
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { ...at },
        direction: 'right',
        stats,
        statuses: [],
        moves: [],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...flags,
    };
}

interface Board {
    readonly context: TurnEngineContext;
    readonly messages: string[];
    readonly walls: GridPosition[];
    readonly itemBlasts: { center: GridPosition; radius: number }[];
}

/** Open ground with every tile around a breakable wall, optionally in `weather`. */
function board(entities: DungeonEntity[], opts: { weather?: string; itemsDestroyed?: number } = {}): Board {
    const messages: string[] = [];
    const walls: GridPosition[] = [];
    const itemBlasts: { center: GridPosition; radius: number }[] = [];
    const team = entities.filter(e => e.isPlayer || e.isAlly);
    const context: TurnEngineContext = {
        getEntityAt: pos =>
            entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getEntitiesById: id => entities.find(e => e.id === id),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: () => true,
        getTeamLeader: () => team.find(e => e.isPlayer),
        getAllAllies: () => team.filter(e => !e.isPlayer),
        getAllEnemies: () => entities.filter(e => !e.isPlayer && !e.isAlly),
        getWeather: () => (opts.weather ?? 'clear') as ReturnType<NonNullable<TurnEngineContext['getWeather']>>,
        breakWallAt: at => {
            // Every tile with no body on it stands for a breakable wall.
            if (entities.some(e => e.position.x === at.x && e.position.y === at.y)) return false;
            walls.push({ ...at });
            return true;
        },
        destroyFloorItemsAround: (center, radius) => {
            itemBlasts.push({ center: { ...center }, radius });
            return opts.itemsDestroyed ?? 0;
        },
    };
    return { context, messages, walls, itemBlasts };
}

function use(user: DungeonEntity, moveName: string, { context }: Board) {
    setGameplayRng(() => 0.5);
    return CombatResolver.resolve(user, { type: 'attack', moveName, direction: user.direction }, context);
}

const lost = (entity: DungeonEntity): number => MAX_HP - entity.stats.hp;
const chebyshevFrom = (a: GridPosition) => (b: GridPosition) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

afterEach(() => resetGameplayRng());

describe('the blast is a square centered on its user', () => {
    it('Self-Destruct catches the 3×3 around its user, both sides, and nothing two tiles out', () => {
        // A wild Voltorb blows up beside its own kind and the player's team.
        const user = body('user', 'Voltorb', { x: 5, y: 5 });
        const kin = body('kin', 'Rattata', { x: 4, y: 4 });
        const leader = body('leader', 'Pikachu', { x: 6, y: 6 }, { isPlayer: true });
        const partner = body('partner', 'Machop', { x: 5, y: 4 }, { isAlly: true });
        const twoOut = body('two-out', 'Pidgey', { x: 7, y: 5 });
        const b = board([user, kin, leader, partner, twoOut]);

        use(user, 'Self-Destruct', b);

        expect(lost(kin)).toBe(EOS_EXPLOSION_FOE_DAMAGE[1]);
        expect(leader.stats.hp).toBe(MAX_HP / 2);
        expect(partner.stats.hp).toBe(MAX_HP / 2);
        expect(twoOut.stats.hp).toBe(MAX_HP);
        expect(lost(user)).toBe(EOS_EXPLOSION_FOE_DAMAGE[1]);
    });

    it('Explosion catches the 5×5 around its user, corners included, and nothing three tiles out', () => {
        const user = body('user', 'Geodude', { x: 5, y: 5 }, { isPlayer: true });
        const corner = body('corner', 'Rattata', { x: 3, y: 7 });
        const edge = body('edge', 'Pidgey', { x: 7, y: 4 });
        const threeOut = body('three-out', 'Zubat', { x: 2, y: 5 });
        const b = board([user, corner, edge, threeOut]);

        use(user, 'Explosion', b);

        expect(lost(corner)).toBe(EOS_EXPLOSION_FOE_DAMAGE[2]);
        expect(lost(edge)).toBe(EOS_EXPLOSION_FOE_DAMAGE[2]);
        expect(threeOut.stats.hp).toBe(MAX_HP);
    });

    it('its targets are found around the user, whichever way the user faces', () => {
        for (const direction of ['left', 'up', 'down-right'] as const) {
            const user = body('user', 'Geodude', { x: 5, y: 5 }, { isPlayer: true, direction });
            const behind = body('behind', 'Rattata', { x: 6, y: 5 });
            use(user, 'Self-Destruct', board([user, behind]));
            expect(lost(behind)).toBe(EOS_EXPLOSION_FOE_DAMAGE[1]);
        }
    });

    it('is drawn once on its user, never aimed at the bodies it catches', () => {
        expect(getPMDMove('Explosion').vfxAnchor).toBe('user');
        expect(getPMDMove('Self-Destruct').vfxAnchor).toBe('user');
        expect(getPMDMove('Misty Explosion').vfxAnchor).toBe('user');

        const user = body('user', 'Geodude', { x: 5, y: 5 }, { isPlayer: true });
        const foe = body('foe', 'Rattata', { x: 7, y: 6 });
        const hits = vfxHitsFromResults(use(user, 'Explosion', board([user, foe])));
        expect(hits.length).toBeGreaterThan(0);
        expect(hits.every(hit => hit.anchor === 'user')).toBe(true);
        expect(hits[0]!.attacker).toEqual({ x: 5, y: 5 });
    });
});

describe('the user always explodes', () => {
    it('with nobody in range it still pays, and the blast is still drawn on it', () => {
        const user = body('user', 'Geodude', { x: 5, y: 5 }, { isPlayer: true });
        const b = board([user]);

        const results = use(user, 'Explosion', b);

        expect(user.stats.hp).toBe(MAX_HP / 2);
        expect(b.messages.join(' ')).toMatch(/exploded/);
        const hits = vfxHitsFromResults(results);
        expect(hits).toHaveLength(1);
        expect(hits[0]).toMatchObject({ anchor: 'user', attacker: { x: 5, y: 5 } });
        expect(hits[0]!.target).toBeUndefined();
    });

    it('a wild user with nobody in range is blown away when its HP is under the flat bite', () => {
        const user = body('user', 'Minior', { x: 5, y: 5 });
        user.stats.hp = 30;
        use(user, 'Self-Destruct', board([user]));
        expect(user.stats.hp).toBe(0);
    });
});

describe('Damp and rain stop the whole blast', () => {
    it('in rain nobody is hurt, the user included, and the floor is untouched', () => {
        const user = body('user', 'Minior', { x: 5, y: 5 });
        const leader = body('leader', 'Pikachu', { x: 6, y: 5 }, { isPlayer: true });
        const b = board([user, leader], { weather: 'rain' });

        const [result] = use(user, 'Explosion', b);

        expect(result!.hit).toBe(false);
        expect(user.stats.hp).toBe(MAX_HP);
        expect(leader.stats.hp).toBe(MAX_HP);
        expect(b.walls).toEqual([]);
        expect(b.itemBlasts).toEqual([]);
        expect(b.messages.join(' ')).toMatch(/rain/);
    });

    it('a Damp Pokémon anywhere on the floor stops it the same way', () => {
        const user = body('user', 'Minior', { x: 5, y: 5 });
        const leader = body('leader', 'Pikachu', { x: 6, y: 5 }, { isPlayer: true });
        const psyduck = body('psyduck', 'Psyduck', { x: 30, y: 30 });
        psyduck.stats.ability = 'Damp';
        const b = board([user, leader, psyduck]);

        use(user, 'Self-Destruct', b);

        expect(user.stats.hp).toBe(MAX_HP);
        expect(leader.stats.hp).toBe(MAX_HP);
        expect(b.walls).toEqual([]);
        expect(b.messages.join(' ')).toMatch(/Damp/);
    });

    it('`explosionFizzles` says so for an explosion only', () => {
        const user = body('user', 'Minior', { x: 5, y: 5 });
        const rainy = board([user], { weather: 'rain' }).context;
        expect(explosionFizzles(user, 'Explosion', rainy)).toBe(true);
        expect(explosionFizzles(user, 'Self-Destruct', rainy)).toBe(true);
        expect(explosionFizzles(user, 'Tackle', rainy)).toBe(false);
        expect(explosionFizzles(user, 'Explosion', board([user]).context)).toBe(false);
    });
});

describe('the blast breaks walls and destroys ground items in its square', () => {
    it('Explosion breaks the walls within two tiles of its user, and asks the floor for its items there', () => {
        const user = body('user', 'Geodude', { x: 5, y: 5 }, { isPlayer: true });
        const b = board([user], { itemsDestroyed: 2 });

        use(user, 'Explosion', b);

        // 24 tiles in the 5×5 bar the user's own, every one a wall here.
        expect(b.walls).toHaveLength(24);
        expect(b.walls.every(at => chebyshevFrom(user.position)(at) <= 2)).toBe(true);
        expect(b.itemBlasts).toEqual([{ center: { x: 5, y: 5 }, radius: 2 }]);
        expect(b.messages.join(' ')).toMatch(/destroyed the items/);
    });

    it('Self-Destruct breaks only the eight walls beside its user, and says nothing of items when none went', () => {
        const user = body('user', 'Voltorb', { x: 5, y: 5 }, { isPlayer: true });
        const foe = body('foe', 'Rattata', { x: 6, y: 5 });
        const b = board([user, foe]);

        use(user, 'Self-Destruct', b);

        // The foe's tile is not rock.
        expect(b.walls).toHaveLength(7);
        expect(b.walls.every(at => chebyshevFrom(user.position)(at) === 1)).toBe(true);
        expect(b.itemBlasts).toEqual([{ center: { x: 5, y: 5 }, radius: 1 }]);
        expect(b.messages.join(' ')).not.toMatch(/destroyed the items/);
    });

    it('`blastWalls` breaks nearest ring first, and only what the floor agrees is breakable', () => {
        const user = body('user', 'Geodude', { x: 5, y: 5 });
        const asked: GridPosition[] = [];
        const context = {
            breakWallAt: (at: GridPosition) => {
                asked.push(at);
                return at.y === 3; // one row of breakable rock, two tiles up
            },
        } as unknown as TurnEngineContext;

        const broken = blastWalls(user, 2, context);

        expect(asked).toHaveLength(24);
        expect(asked.slice(0, 8).every(at => chebyshevFrom(user.position)(at) === 1)).toBe(true);
        expect(broken).toEqual([3, 4, 5, 6, 7].map(x => ({ x, y: 3 })));
    });

    it('the floor destroys its items in the square, but not a shop’s stock or a mission’s item', () => {
        const state = new DungeonStateManager();
        state.setItemAt(5, 6, 'apple');
        state.setItemAt(7, 7, 'oran-berry', 2);
        state.setItemAt(8, 5, 'gravelerock'); // three tiles out
        state.setItemAt(4, 4, 'max-elixir', 1, 'mission-1');
        state.setShopItemAt(3, 5, 'reviver-seed', 1, 300);
        const engine = new TurnEngine({} as never, new EntityGrid(), {} as never, {} as never, state);
        const consumed: unknown[] = [];
        const listener = (data: unknown) => consumed.push(data);
        EventBus.on(AppEvents.FLOOR_ITEMS_CONSUMED, listener);

        const destroyed = engine.destroyFloorItemsAround({ x: 5, y: 5 }, 2);

        EventBus.off(AppEvents.FLOOR_ITEMS_CONSUMED, listener);
        expect(destroyed).toBe(2);
        expect(state.getItemLocations().map(item => item.itemKey).sort()).toEqual([
            'gravelerock',
            'max-elixir',
            'reviver-seed',
        ]);
        expect(consumed).toEqual([
            {
                tiles: [
                    { x: 5, y: 6, itemKey: 'apple', count: 1 },
                    { x: 7, y: 7, itemKey: 'oran-berry', count: 2 },
                ],
                cause: 'blast',
            },
        ]);
    });
});

describe('the AI explodes only when the blast reaches someone and can go off', () => {
    /** A wild Pokémon's open room, the draw pinned to its one move. */
    function room(entities: DungeonEntity[], weather = 'clear'): TurnEngineContext {
        const grid = new EntityGrid();
        for (const e of entities) grid.add(e);
        return {
            isWalkable: () => true,
            isWalkableFor: () => true,
            getEntityAt: (pos: GridPosition) => grid.getAt(pos),
            getEntitiesById: (id: string) => entities.find(e => e.id === id),
            getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
            getDungeonLevel: () => 100,
            canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
                const occupant = grid.getAt(pos);
                return !occupant || occupant.id === entity.id;
            },
            canEntityUseMove: () => true,
            getRoomIndex: () => 0,
            getWeather: () => weather,
        } as unknown as TurnEngineContext;
    }

    function decide(wild: DungeonEntity, context: TurnEngineContext): EntityAction {
        // 0: the weighted draw lands on the first move, Explosion.
        setGameplayRng(() => 0);
        return EnemyAI.decide(wild, context);
    }

    it('a wild Pokémon explodes at a target two tiles off, inside its 5×5', () => {
        const wild = body('enemy-0', 'Minior', { x: 5, y: 5 }, { moves: ['Explosion'] });
        const leader = body('player', 'Pikachu', { x: 7, y: 6 }, { isPlayer: true });
        expect(decide(wild, room([wild, leader])).moveName).toBe('Explosion');
    });

    it('…and not at one three tiles off: it closes in instead', () => {
        const wild = body('enemy-0', 'Minior', { x: 5, y: 5 }, { moves: ['Explosion'] });
        const leader = body('player', 'Pikachu', { x: 8, y: 5 }, { isPlayer: true });
        const action = decide(wild, room([wild, leader]));
        expect(action.moveName).toBeUndefined();
        expect(action.type).toBe('move');
    });

    it('Self-Destruct waits for a target beside it', () => {
        const wild = body('enemy-0', 'Minior', { x: 5, y: 5 }, { moves: ['Self-Destruct'] });
        const near = body('player', 'Pikachu', { x: 6, y: 6 }, { isPlayer: true });
        expect(decide(wild, room([wild, near])).moveName).toBe('Self-Destruct');

        const far = body('player', 'Pikachu', { x: 7, y: 5 }, { isPlayer: true });
        expect(decide(wild, room([wild, far])).moveName).toBeUndefined();
    });

    it('in rain it swings its regular attack instead, turn after turn', () => {
        const wild = body('enemy-0', 'Minior', { x: 5, y: 5 }, { moves: ['Explosion'] });
        const leader = body('player', 'Pikachu', { x: 6, y: 5 }, { isPlayer: true });
        const context = room([wild, leader], 'rain');
        for (let turn = 0; turn < 3; turn++) {
            expect(decide(wild, context)).toEqual({ type: 'attack', direction: 'right', moveName: undefined });
        }
    });

    it('with a Damp Pokémon anywhere on the floor it does not explode either', () => {
        const wild = body('enemy-0', 'Minior', { x: 5, y: 5 }, { moves: ['Explosion'] });
        const leader = body('player', 'Pikachu', { x: 6, y: 5 }, { isPlayer: true });
        const psyduck = body('enemy-1', 'Psyduck', { x: 30, y: 30 });
        psyduck.stats.ability = 'Damp';
        expect(decide(wild, room([wild, leader, psyduck])).moveName).toBeUndefined();
    });

    it('a boss beside its target never picks an explosion in rain', () => {
        const boss = body('boss', 'Articuno', { x: 5, y: 5 }, { moves: ['Explosion', 'Tackle'], isBoss: true });
        const leader = body('player', 'Pikachu', { x: 6, y: 5 }, { isPlayer: true });
        const context = room([boss, leader], 'rain');
        const seen = new Set<string | undefined>();
        for (let i = 0; i < 40; i++) {
            setGameplayRng(() => (i + 0.5) / 40);
            seen.add(EnemyAI.decide(boss, context).moveName);
        }
        expect(seen.has('Explosion')).toBe(false);
    });
});
