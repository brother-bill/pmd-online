import { RangeResolver } from './range-resolver';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { traversalOf } from './terrain-traversal';

/**
 * Targeting rules from the mainline PMD range system (doc 07): corner
 * cutting, party self-inclusion, and the 2-tile hallway pocket for
 * room-wide moves.
 */

function makeEntity(
    id: string,
    x: number,
    y: number,
    side: 'player' | 'ally' | 'enemy',
): DungeonEntity {
    return {
        id,
        pokemonId: '0000',
        speciesName: id,
        position: { x, y },
        direction: 'right',
        stats: { hp: 10 } as DungeonEntity['stats'],
        moves: [],
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function makeContext(
    entities: DungeonEntity[],
    opts: {
        walls?: { x: number; y: number }[];
        roomIndex?: (pos: { x: number; y: number }) => number;
        /** The board's bodies, for the `floor` range. */
        combatants?: boolean;
        /** Answer `isWalkableFor` from each body's types (a Ghost's walls). */
        traversal?: boolean;
    } = {},
): TurnEngineContext {
    const wallKeys = new Set((opts.walls ?? []).map(w => `${w.x},${w.y}`));
    return {
        getEntityAt: pos =>
            entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: pos => !wallKeys.has(`${pos.x},${pos.y}`),
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        addMessage: () => undefined,
        removeEntity: () => undefined,
        ...(opts.roomIndex ? { getRoomIndex: opts.roomIndex } : {}),
        ...(opts.combatants ? { getAllCombatants: () => entities.filter(e => e.stats.hp > 0) } : {}),
        ...(opts.traversal
            ? {
                  isWalkableFor: (entity: DungeonEntity, pos: { x: number; y: number }) =>
                      !wallKeys.has(`${pos.x},${pos.y}`) || traversalOf(entity.stats).walls,
              }
            : {}),
    } as TurnEngineContext;
}

describe('RangeResolver targeting', () => {
    it("'party' moves include the user; 'allies-only' moves do not", () => {
        const user = makeEntity('user', 5, 5, 'player');
        const ally = makeEntity('ally', 6, 5, 'ally');
        const enemy = makeEntity('enemy', 7, 5, 'enemy');
        const context = makeContext([user, ally, enemy], { roomIndex: () => 1 });

        // Agility: room / party (canon "all team members in the room")
        const party = RangeResolver.findTargetsInRange(user, 'Agility', context);
        expect(party.map(t => t.id)).toContain('user');
        expect(party.map(t => t.id)).toContain('ally');
        expect(party.map(t => t.id)).not.toContain('enemy');

        // Helping Hand: room / allies-only (canon "only the allies in the room")
        const alliesOnly = RangeResolver.findTargetsInRange(user, 'Helping Hand', context);
        expect(alliesOnly.map(t => t.id)).toEqual(['ally']);
    });

    it('area ranges hit EVERYONE standing in them; line ranges stop at the first body', () => {
        const user = makeEntity('user', 5, 5, 'player');
        const near = makeEntity('near', 6, 5, 'enemy');
        const far = makeEntity('far', 7, 5, 'enemy');
        const context = makeContext([user, near, far], { roomIndex: () => 1 });

        // Surf: room / all — the identity of the move is that it washes over
        // the whole room. (It used to stop at whichever mon the flood-fill
        // reached first, making room-wide moves single-target.)
        const room = RangeResolver.findTargetsInRange(user, 'Surf', context);
        expect(room.map(t => t.id).sort()).toEqual(['far', 'near']);

        // Tackle: front-1 — a line, connects with the first body only
        user.direction = 'right';
        const line = RangeResolver.findTargetsInRange(user, 'Tackle', context);
        expect(line.map(t => t.id)).toEqual(['near']);
    });

    it('room moves used in a hallway reach only 2 tiles', () => {
        const HALLWAY = 0xff;
        const user = makeEntity('user', 5, 5, 'player');
        const near = makeEntity('near', 7, 5, 'enemy'); // 2 tiles — in the pocket
        const far = makeEntity('far', 9, 5, 'enemy'); // 4 tiles — out of reach
        const context = makeContext([user, near, far], { roomIndex: () => HALLWAY });

        // Growl: room / enemy
        const targets = RangeResolver.findTargetsInRange(user, 'Growl', context);
        expect(targets.map(t => t.id)).toEqual(['near']);
    });

    it('corner cutting gates diagonal front attacks', () => {
        const user = makeEntity('user', 5, 5, 'player');
        user.direction = 'down-right';
        const enemy = makeEntity('enemy', 6, 6, 'enemy');
        // Both orthogonal corners blocked — a wall corner between them
        const walls = [
            { x: 6, y: 5 },
            { x: 5, y: 6 },
        ];

        // Tackle does not cut corners → blocked
        const blocked = RangeResolver.findTargetsInRange(
            user,
            'Tackle',
            makeContext([user, enemy], { walls }),
        );
        expect(blocked).toEqual([]);

        // Ember cuts corners (canon) → connects
        const cuts = RangeResolver.findTargetsInRange(
            user,
            'Ember',
            makeContext([user, enemy], { walls }),
        );
        expect(cuts.map(t => t.id)).toEqual(['enemy']);
    });

    it('line projectiles stop at the first target; piercing continues', () => {
        const user = makeEntity('user', 5, 5, 'player');
        const first = makeEntity('first', 7, 5, 'enemy');
        const second = makeEntity('second', 8, 5, 'enemy');
        const context = makeContext([user, first, second]);

        const line = RangeResolver.findTargetsInRange(user, 'Flamethrower', context);
        expect(line.map(t => t.id)).toEqual(['first']);

        const piercing = RangeResolver.findTargetsInRange(user, 'Bonemerang', context);
        expect(piercing.map(t => t.id)).toEqual(['first', 'second']);
    });
});

describe('wall-embedded targets (Ghost phasing)', () => {
    it('a grounded attacker cannot target a ghost inside a wall', () => {
        const attacker = makeEntity('attacker', 1, 1, 'ally');
        attacker.stats = { hp: 10, types: ['Electric'] } as DungeonEntity['stats'];
        const ghost = makeEntity('ghost', 2, 1, 'enemy');
        ghost.stats = { hp: 10, types: ['Ghost'] } as DungeonEntity['stats'];
        const context = makeContext([attacker, ghost], { walls: [{ x: 2, y: 1 }] });
        expect(RangeResolver.findTargetsInRange(attacker, 'Tackle', context)).toEqual([]);
    });

    // EoS's CanAttackInDirection refuses a tile impassable for the
    // ATTACKER's mobility, so a Ghost reaches into the wall it could walk
    // into (owner report 2026-12-04). Read through the context's own
    // per-entity walkability, which is where the traversal lives.
    it('a ghost attacker reaches a ghost inside a wall it could walk into', () => {
        const attacker = makeEntity('attacker', 1, 1, 'ally');
        attacker.stats = { hp: 10, types: ['Ghost'] } as DungeonEntity['stats'];
        const ghost = makeEntity('ghost', 2, 1, 'enemy');
        ghost.stats = { hp: 10, types: ['Ghost'] } as DungeonEntity['stats'];
        const context = makeContext([attacker, ghost], { walls: [{ x: 2, y: 1 }], traversal: true });
        expect(RangeResolver.findTargetsInRange(attacker, 'Tackle', context).map(t => t.id)).toEqual(['ghost']);
    });

    it('without a per-entity read the wall stays out of reach for everyone', () => {
        const attacker = makeEntity('attacker', 1, 1, 'ally');
        attacker.stats = { hp: 10, types: ['Ghost'] } as DungeonEntity['stats'];
        const ghost = makeEntity('ghost', 2, 1, 'enemy');
        ghost.stats = { hp: 10, types: ['Ghost'] } as DungeonEntity['stats'];
        const context = makeContext([attacker, ghost], { walls: [{ x: 2, y: 1 }] });
        expect(RangeResolver.findTargetsInRange(attacker, 'Tackle', context)).toEqual([]);
    });

    it('a ghost standing on open floor is targeted normally', () => {
        const attacker = makeEntity('attacker', 1, 1, 'ally');
        attacker.stats = { hp: 10, types: ['Electric'] } as DungeonEntity['stats'];
        const ghost = makeEntity('ghost', 2, 1, 'enemy');
        ghost.stats = { hp: 10, types: ['Ghost'] } as DungeonEntity['stats'];
        const context = makeContext([attacker, ghost]);
        expect(
            RangeResolver.findTargetsInRange(attacker, 'Tackle', context).map(t => t.id),
        ).toEqual(['ghost']);
    });

    // The tiles a room move floods and the bodies a floor move reads off the
    // board both reach PAST walls, so both have to drop the body inside one.
    // A room in the middle of a wall block: a Ghost at (5,3) sits in the
    // wall above it, its room index the same as the floor's (a wall tile
    // is never in a room, but the guard must not lean on that).
    const ROOM_WALLS = [{ x: 5, y: 3 }];

    it('a room move leaves out a ghost inside a wall', () => {
        const user = makeEntity('user', 5, 5, 'player');
        const open = makeEntity('open', 6, 5, 'enemy');
        const phased = makeEntity('phased', 5, 3, 'enemy');
        const context = makeContext([user, open, phased], { walls: ROOM_WALLS, roomIndex: () => 1 });
        // Growl: room / enemy (canon "all enemies in the room").
        expect(RangeResolver.findTargetsInRange(user, 'Growl', context).map(t => t.id)).toEqual(['open']);
    });

    it('a floor-team move leaves out a teammate inside a wall', () => {
        const user = makeEntity('user', 5, 5, 'enemy');
        const open = makeEntity('open', 30, 30, 'enemy');
        const phased = makeEntity('phased', 5, 3, 'enemy');
        const foe = makeEntity('foe', 6, 5, 'player');
        const context = makeContext([user, open, phased, foe], { walls: ROOM_WALLS, combatants: true });
        // Moonlight: floor / party (canon "team members on the floor"), so
        // the user is first and the far teammate on open floor is in.
        expect(RangeResolver.findTargetsInRange(user, 'Moonlight', context).map(t => t.id)).toEqual([
            'user',
            'open',
        ]);
    });

    it('a floor-enemy move reads the foes off the board, leaving out one inside a wall', () => {
        const user = makeEntity('user', 5, 5, 'player');
        const ally = makeEntity('ally', 6, 5, 'ally');
        const far = makeEntity('far', 40, 40, 'enemy');
        const near = makeEntity('near', 7, 5, 'enemy');
        const phased = makeEntity('phased', 5, 3, 'enemy');
        const context = makeContext([user, ally, far, near, phased], { walls: ROOM_WALLS, combatants: true });
        // Perish Song: floor / enemy. Nearest first, like every area answer.
        expect(RangeResolver.findTargetsInRange(user, 'Perish Song', context).map(t => t.id)).toEqual([
            'near',
            'far',
        ]);
    });
});
