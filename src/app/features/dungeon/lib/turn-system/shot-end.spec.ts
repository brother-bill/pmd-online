import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { AppEvents, EventBus, type EventMap } from '../../../../shared/events';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { getPMDMove, type PMDMoveRange } from '../../../../shared/lib/pokemon-data';
import { PMD_MOVE_DATA } from '../../../../shared/lib/pokemon-data/pmd-move-data.generated';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';
import { CombatResolver } from './combat-resolver';
import type { CombatResult } from './combat-result';
import { emitMoveVfx, strikeEndOf, vfxHitsFromResults } from './combat-vfx';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { predictStrikeVfx } from './predicted-strike';
import { RangeResolver } from './range-resolver';
import { traversalOf } from './terrain-traversal';

/**
 * A move that reaches nobody is drawn to where the range rule ended it, and
 * no further (owner 2026-12-30): a shot stopped by a wall, by a partner or by
 * a wall with a foe inside it used to fly three tiles whatever stood there
 * (a beam four), so it looked as if it had gone through. Every drawing here
 * is made from what the strike resolved.
 */

type Side = 'player' | 'ally' | 'enemy';

function body(id: string, x: number, y: number, side: Side, species = 'Charmander'): DungeonEntity {
    return {
        id, speciesName: species, pokemonId: '0004',
        position: { x, y }, direction: 'right',
        stats: { ...createEntityStats(species, 10), hp: 500, maxHp: 500 },
        moves: ['Flamethrower'],
        isPlayer: side === 'player', isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function board(bodies: DungeonEntity[], walls: GridPosition[] = []): TurnEngineContext {
    const wall = (pos: GridPosition) => walls.some(w => w.x === pos.x && w.y === pos.y);
    return {
        getEntityAt: (pos: GridPosition) => bodies.find(b => b.position.x === pos.x && b.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: (pos: GridPosition) => !wall(pos),
        isWalkableFor: (entity: DungeonEntity, pos: GridPosition) => !wall(pos) || traversalOf(entity.stats).walls,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: () => undefined,
        removeEntity: () => undefined,
        getAllCombatants: () => bodies,
        getFloorBodies: () => bodies,
        getEntitiesById: (id: string) => bodies.find(b => b.id === id),
    } as unknown as TurnEngineContext;
}

const column = (x: number): GridPosition[] => Array.from({ length: 11 }, (_, y) => ({ x, y }));

function cast(user: DungeonEntity, moveName: string, context: TurnEngineContext): CombatResult[] {
    return CombatResolver.resolve(user, { type: 'attack', moveName, direction: user.direction }, context);
}

function drawn(results: CombatResult[], dir: Direction8) {
    const particles: EventMap[typeof AppEvents.PLAY_PARTICLE][] = [];
    const beams: EventMap[typeof AppEvents.PLAY_BEAM][] = [];
    const onParticle = (e: EventMap[typeof AppEvents.PLAY_PARTICLE]) => void particles.push(e);
    const onBeam = (e: EventMap[typeof AppEvents.PLAY_BEAM]) => void beams.push(e);
    EventBus.on(AppEvents.PLAY_PARTICLE, onParticle);
    EventBus.on(AppEvents.PLAY_BEAM, onBeam);
    // Over the wire's JSON, as a teammate's screen gets it.
    emitMoveVfx(JSON.parse(JSON.stringify(vfxHitsFromResults(results))), dir);
    EventBus.off(AppEvents.PLAY_PARTICLE, onParticle);
    EventBus.off(AppEvents.PLAY_BEAM, onBeam);
    return { particles, beams };
}

const flownTo = (x: number, y: number) => ({
    mode: 'to', targetWorldX: tileToWorld(x), targetWorldY: tileToWorld(y),
});

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe('a shot with nobody to hit is drawn to what stopped it', () => {
    it('a wall: up to its face, not three tiles through it', () => {
        const user = body('user', 2, 5, 'player');
        const results = cast(user, 'Flamethrower', board([user], column(4)));
        expect(results[0].shotEnd).toEqual({ x: 3, y: 5, wall: true });
        expect(drawn(results, 'right').particles).toEqual([expect.objectContaining(flownTo(3.5, 5))]);
    });

    it('a wall right in front: half a tile, so the cast is still seen', () => {
        const user = body('user', 3, 5, 'player');
        const results = cast(user, 'Flamethrower', board([user], column(4)));
        expect(drawn(results, 'right').particles).toEqual([expect.objectContaining(flownTo(3.5, 5))]);
    });

    it('a foe inside a wall: the wall in front of it, never the foe', () => {
        const user = body('user', 2, 5, 'player');
        const ghost = body('ghost', 5, 5, 'enemy', 'Gastly');
        const results = cast(user, 'Flamethrower', board([user, ghost], column(5)));
        expect(ghost.stats.hp).toBe(500);
        expect(drawn(results, 'right').particles).toEqual([expect.objectContaining(flownTo(4.5, 5))]);
    });

    it('a partner in the way: the partner, not the foe behind it', () => {
        const user = body('user', 2, 5, 'player');
        const partner = body('partner', 3, 5, 'ally');
        const foe = body('foe', 4, 5, 'enemy');
        const results = cast(user, 'Flamethrower', board([user, partner, foe]));
        expect(foe.stats.hp).toBe(500);
        expect(results[0].shotEnd).toEqual({ x: 3, y: 5 });
        expect(drawn(results, 'right').particles).toEqual([expect.objectContaining(flownTo(3, 5))]);
    });

    it('nothing at all: the last tile of its range', () => {
        const user = body('user', 2, 5, 'player');
        expect(drawn(cast(user, 'Flamethrower', board([user])), 'right').particles).toEqual([
            expect.objectContaining(flownTo(12, 5)),
        ]);
        expect(drawn(cast(user, 'Ember', board([user])), 'right').particles).toEqual([
            expect.objectContaining(flownTo(3, 5)),
        ]);
    });

    it('a multi-hit shot too: its one strike at nobody ends at the wall', () => {
        const user = body('user', 2, 5, 'player');
        const results = cast(user, 'Bullet Seed', board([user], column(4)));
        expect(results).toHaveLength(1);
        expect(drawn(results, 'right').particles).toEqual([expect.objectContaining(flownTo(3.5, 5))]);
    });

    it('a beam ends there as well, and a bolt from above falls there', () => {
        const user = body('user', 2, 5, 'player');
        expect(drawn(cast(user, 'Hyper Beam', board([user], column(4))), 'right').beams).toEqual([
            expect.objectContaining({ from: { x: 2, y: 5 }, to: { x: 3.5, y: 5 } }),
        ]);
        const [bolt] = drawn(cast(user, 'Thunder', board([user], column(3))), 'right').beams;
        expect(bolt).toMatchObject({ column: true, to: { x: 2.5, y: 5 } });
    });

    it('a swing the corner rule stopped is not drawn on the foe past the corner', () => {
        const user = body('user', 2, 5, 'player');
        user.direction = 'down-right';
        const foe = body('foe', 3, 6, 'enemy');
        const results = cast(user, 'Tackle', board([user, foe], [{ x: 3, y: 5 }]));
        expect(foe.stats.hp).toBe(500);
        expect(drawn(results, 'down-right').particles).toEqual([
            expect.objectContaining({ mode: 'once', worldX: tileToWorld(2.5), worldY: tileToWorld(5.5) }),
        ]);
    });

    it('a shot that failed before it was aimed stays on its user', () => {
        const user = body('user', 2, 5, 'player');
        expect(drawn(cast(user, 'Spit Up', board([user], column(4))), 'right').particles).toEqual([
            expect.objectContaining({ mode: 'once', worldX: tileToWorld(2), worldY: tileToWorld(5) }),
        ]);
    });
});

describe('a shot at somebody is drawn to that body, hit or miss', () => {
    for (const [name, roll] of [['hit', 0], ['miss', 0.999]] as const) {
        it(name, () => {
            setGameplayRng(() => roll);
            const user = body('user', 2, 5, 'player');
            const foe = body('foe', 5, 5, 'enemy');
            // Hydro Pump: a shot that can miss.
            const results = cast(user, 'Hydro Pump', board([user, foe], column(6)));
            expect(results[0].hit).toBe(name === 'hit');
            expect(results[0].shotEnd).toBeUndefined();
            expect(drawn(results, 'right').particles).toEqual([expect.objectContaining(flownTo(5, 5))]);
        });
    }
});

describe('what really passes a wall or a body still does', () => {
    const end = (user: DungeonEntity, move: string, context: TurnEngineContext) =>
        RangeResolver.findStrikeReach(user, move, context);

    it('a piercing line passes a partner and ends at the wall', () => {
        const user = body('user', 2, 5, 'player');
        const partner = body('partner', 3, 5, 'ally');
        expect(end(user, 'Bonemerang', board([user, partner], column(6)))).toEqual({
            targets: [], end: { x: 5, y: 5, wall: true },
        });
    });

    it('Gap Prober carries a line past a partner', () => {
        const user = body('user', 2, 5, 'player');
        const partner = body('partner', 3, 5, 'ally');
        const context = board([user, partner], column(6));
        expect(end(user, 'Flamethrower', context).end).toEqual({ x: 3, y: 5 });
        user.stats.iqSkills = ['Gap Prober'];
        expect(end(user, 'Flamethrower', context).end).toEqual({ x: 5, y: 5, wall: true });
    });

    it('a 2-tile dash passes a partner', () => {
        const user = body('user', 2, 5, 'player');
        const partner = body('partner', 3, 5, 'ally');
        expect(end(user, 'Quick Attack', board([user, partner])).end).toEqual({ x: 4, y: 5 });
        expect(end(user, 'Quick Attack', board([user, partner], column(4))).end).toEqual({ x: 3, y: 5, wall: true });
    });

    it('a body out of view (mid-Dig) does not stop a shot', () => {
        const user = body('user', 2, 5, 'player');
        const digger = body('digger', 3, 5, 'enemy');
        digger.stats.charging = { moveName: 'Dig', direction: 'left' };
        expect(end(user, 'Flamethrower', board([user, digger], column(6))).end).toEqual({ x: 5, y: 5, wall: true });
    });

    it('a Ghost firing from the rock enters the next wall tile and ends in it', () => {
        const ghost = body('ghost', 4, 5, 'enemy', 'Gastly');
        const rock = [...column(4), ...column(5), ...column(6)];
        expect(end(ghost, 'Psywave', board([ghost], rock)).end).toEqual({ x: 5, y: 5 });
    });

    it('a room, floor or two-deep area move has no end, and no aimed range is left without one', () => {
        const none = new Set<PMDMoveRange>(['room', 'floor', 'self', 'around-2', 'front-area']);
        const user = body('user', 2, 5, 'player');
        const context = board([user], column(4));
        for (const id of Object.keys(PMD_MOVE_DATA)) {
            const move = getPMDMove(id);
            const reach = end(user, move.name, context);
            if (reach.targets.length > 0) continue;
            expect(reach.end === undefined, `${move.name} (${move.range})`).toBe(none.has(move.range));
        }
    });
});

describe('every screen draws the same end', () => {
    it('a non-host attacker predicts the end its strike resolves to', () => {
        const user = body('user', 2, 5, 'player');
        for (const [context, moveName] of [
            [board([user], column(4)), 'Flamethrower'],
            [board([user, body('partner', 4, 5, 'ally')]), 'Flamethrower'],
            [board([user]), 'Bullet Seed'],
        ] as const) {
            const predicted = predictStrikeVfx(user, { moveName }, context);
            expect(predicted[0].end).toBeDefined();
            expect(predicted).toEqual(vfxHitsFromResults(cast(user, moveName, context)));
        }
    });

    it('an enemy strike names its end: its one target, or where it stopped', () => {
        const foe = body('foe', 2, 5, 'enemy');
        const player = body('player', 4, 5, 'player');
        expect(strikeEndOf(cast(foe, 'Flamethrower', board([foe, player])))).toEqual({ x: 4, y: 5 });
        expect(strikeEndOf(cast(foe, 'Flamethrower', board([foe], column(4))))).toEqual({ x: 3, y: 5, wall: true });
        expect(strikeEndOf([])).toBeUndefined();
    });
});
