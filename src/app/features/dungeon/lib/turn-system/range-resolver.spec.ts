import { RangeResolver } from './range-resolver';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { traversalOf } from './terrain-traversal';
import { specRooms } from '../../../../../testing/spec-rooms';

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
        /**
         * The engine's split: `getAllCombatants` leaves out a remote-peer
         * mirror, `getFloorBodies` keeps it (turn-engine.ts).
         */
        floorBodies?: boolean;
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
        ...(opts.roomIndex ? { getRoomIndex: specRooms(opts.roomIndex) } : {}),
        ...(opts.combatants ? { getAllCombatants: () => entities.filter(e => e.stats.hp > 0) } : {}),
        ...(opts.floorBodies
            ? {
                  getAllCombatants: () => entities.filter(e => e.stats.hp > 0 && !e.isRemotePeer),
                  getFloorBodies: () => entities.filter(e => e.stats.hp > 0),
              }
            : {}),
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

    describe("a wild Pokémon's area move and the other wild Pokémon (EoS target nibble)", () => {
        // Explorers of Sky: TARGET_ENEMIES keeps the bodies the user treats
        // as enemies, so a wild user skips its own kind; TARGET_ALL_EXCEPT_USER
        // and an explosion keep everyone but (for the target list) the user.
        function wildRoom() {
            const user = makeEntity('wild', 5, 5, 'enemy');
            const otherWild = makeEntity('other-wild', 6, 5, 'enemy');
            const leader = makeEntity('leader', 4, 5, 'player');
            const partner = makeEntity('partner', 5, 6, 'ally');
            const context = makeContext([user, otherWild, leader, partner], { roomIndex: () => 1 });
            return { user, context };
        }
        const hit = (moveName: string) => {
            const { user, context } = wildRoom();
            return RangeResolver.findTargetsInRange(user, moveName, context).map(t => t.id).sort();
        };

        it('Discharge and Blizzard ("Enemies in the room") skip the other wild Pokémon', () => {
            expect(hit('Discharge')).toEqual(['leader', 'partner']);
            expect(hit('Blizzard')).toEqual(['leader', 'partner']);
        });

        it('Earthquake and Magnitude ("Enemies and allies in the room") hit the other wild Pokémon too', () => {
            expect(hit('Earthquake')).toEqual(['leader', 'other-wild', 'partner']);
            expect(hit('Magnitude')).toEqual(['leader', 'other-wild', 'partner']);
        });

        it('Explosion and Self-Destruct catch the other wild Pokémon in their square', () => {
            expect(hit('Explosion')).toEqual(['leader', 'other-wild', 'partner']);
            expect(hit('Self-Destruct')).toEqual(['leader', 'other-wild', 'partner']);
        });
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

    describe('room moves at a corridor mouth (EoS: within 2 tiles from a hallway, the room\'s bounds from a room)', () => {
        // Columns 0..5 are a corridor (row 5), the room starts at column 6.
        const HALLWAY = 0xff;
        const roomIndex = (pos: { x: number; y: number }) => (pos.x >= 6 ? 1 : HALLWAY);

        it('from the corridor, reaches a body standing just inside the room', () => {
            const user = makeEntity('user', 5, 5, 'player');
            const mouth = makeEntity('mouth', 6, 5, 'enemy'); // 1 tile, a room tile
            const inside = makeEntity('inside', 7, 6, 'enemy'); // 2 tiles, a room tile
            const deep = makeEntity('deep', 8, 5, 'enemy'); // 3 tiles: out of the pocket
            const context = makeContext([user, mouth, inside, deep], { roomIndex });

            // Growl: room / enemy
            const targets = RangeResolver.findTargetsInRange(user, 'Growl', context);
            expect(targets.map(t => t.id).sort()).toEqual(['inside', 'mouth']);
        });

        it('from the corridor, never reaches a body 2 tiles away through the rock (doc 83 §5.2)', () => {
            // A second corridor on row 3, row 4 solid rock between them.
            const walls = [...Array(12).keys()].map(x => ({ x, y: 4 }));
            const user = makeEntity('user', 3, 5, 'player');
            const beyond = makeEntity('beyond', 3, 3, 'enemy');
            const context = makeContext([user, beyond], { roomIndex: () => HALLWAY, walls });

            expect(RangeResolver.findTargetsInRange(user, 'Growl', context)).toEqual([]);
        });

        it("from the room's edge, reaches the foe in the corridor's mouth right in front, no further", () => {
            // The player report (2026-12-09): a foe one step into the
            // corridor was immune to a room move used beside it. EoS grows
            // the room by one tile on every side, so it is hit; one more
            // step down the corridor is out.
            const user = makeEntity('user', 6, 5, 'player');
            user.direction = 'left';
            const mouth = makeEntity('mouth', 5, 5, 'enemy');
            const down = makeEntity('down-the-corridor', 4, 5, 'enemy');
            const room = makeEntity('room', 8, 5, 'enemy');
            const context = makeContext([user, mouth, down, room], { roomIndex });

            const targets = RangeResolver.findTargetsInRange(user, 'Growl', context);
            expect(targets.map(t => t.id)).toEqual(['mouth', 'room']);
        });

        it("from deep in the room, still reaches a foe in a corridor's mouth on the room's far side", () => {
            // A 5x5 room (6..10, 3..7) in rock, a corridor leaving its west
            // wall at row 5 and one leaving its north-east corner diagonally.
            const room = (pos: { x: number; y: number }) =>
                pos.x >= 6 && pos.x <= 10 && pos.y >= 3 && pos.y <= 7;
            const corridor = [
                { x: 5, y: 5 },
                { x: 4, y: 5 },
                { x: 11, y: 2 },
                { x: 12, y: 1 },
            ];
            const open = (pos: { x: number; y: number }) =>
                room(pos) || corridor.some(c => c.x === pos.x && c.y === pos.y);
            const walls: { x: number; y: number }[] = [];
            for (let y = 0; y <= 10; y++) {
                for (let x = 2; x <= 14; x++) if (!open({ x, y })) walls.push({ x, y });
            }
            const user = makeEntity('user', 10, 7, 'player');
            const west = makeEntity('west-mouth', 5, 5, 'enemy');
            const westDeep = makeEntity('west-deep', 4, 5, 'enemy');
            const corner = makeEntity('corner-mouth', 11, 2, 'enemy');
            const cornerDeep = makeEntity('corner-deep', 12, 1, 'enemy');
            const context = makeContext([user, west, westDeep, corner, cornerDeep], {
                walls,
                roomIndex: pos => (room(pos) ? 1 : HALLWAY),
            });

            const targets = RangeResolver.findTargetsInRange(user, 'Growl', context);
            expect(targets.map(t => t.id).sort()).toEqual(['corner-mouth', 'west-mouth']);
        });

        it('from the corridor, reaches the foe right in front at the room\'s edge, even with the room on a diagonal', () => {
            const user = makeEntity('user', 5, 5, 'player');
            const front = makeEntity('front', 6, 5, 'enemy');
            const diagonal = makeEntity('diagonal', 6, 4, 'enemy');
            const context = makeContext([user, front, diagonal], { roomIndex });

            const targets = RangeResolver.findTargetsInRange(user, 'Growl', context);
            expect(targets.map(t => t.id).sort()).toEqual(['diagonal', 'front']);
        });

        it("from the room, a ghost in the rock beside the corridor's mouth stays out (two tiles past the room)", () => {
            // Corridor along row 5 into a room at x >= 6; rock above and
            // below the corridor. (5,4) touches room tiles, so it is in the
            // room's ring; (4,4) touches only the mouth (5,5), so it is out.
            const rock = [3, 4, 6, 7].flatMap(y => [0, 1, 2, 3, 4, 5].map(x => ({ x, y })));
            const user = makeEntity('user', 7, 5, 'player');
            const ring = makeEntity('ring', 5, 4, 'enemy');
            const past = makeEntity('past', 4, 4, 'enemy');
            const context = makeContext([user, ring, past], { walls: rock, roomIndex });

            const targets = RangeResolver.findTargetsInRange(user, 'Growl', context);
            expect(targets.map(t => t.id)).toEqual(['ring']);
        });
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

    describe('room moves in a room larger than 100 tiles (owner 2026-12-24)', () => {
        // A 30x18 room, 540 tiles, with a corridor leaving its east wall on
        // row 17. Everything else is rock.
        const HALLWAY = 0xff;
        const W = 30;
        const H = 18;
        const inRoom = (pos: { x: number; y: number }) => pos.x >= 0 && pos.x < W && pos.y >= 0 && pos.y < H;
        const inCorridor = (pos: { x: number; y: number }) => pos.y === H - 1 && pos.x >= W && pos.x < W + 6;
        const open = (pos: { x: number; y: number }) => inRoom(pos) || inCorridor(pos);
        const roomIndex = (pos: { x: number; y: number }) => (inRoom(pos) ? 1 : HALLWAY);
        const board = (entities: DungeonEntity[]): TurnEngineContext => ({
            ...makeContext(entities, { roomIndex }),
            isWalkable: open,
        });

        it('takes every tile of the room and its corridor mouth, from a corner', () => {
            const tiles = RangeResolver.getTargetTiles({ x: 0, y: 0 }, 'right', 'room', open, false, roomIndex);
            const keys = new Set(tiles.map(t => `${t.x},${t.y}`));
            expect(keys.size).toBe(tiles.length);
            expect(tiles.filter(inRoom)).toHaveLength(W * H - 1); // all but the user's own
            expect(tiles.filter(inCorridor)).toEqual([{ x: W, y: H - 1 }]);
        });

        it.each(['Boomburst', 'Petal Blizzard', 'Growl'])('%s hits the foe in the far corner, and the one in the mouth', name => {
            const user = makeEntity('user', 0, 0, 'player');
            const near = makeEntity('near', 1, 1, 'enemy');
            const middle = makeEntity('middle', 15, 9, 'enemy');
            const corner = makeEntity('corner', W - 1, 0, 'enemy');
            const mouth = makeEntity('mouth', W, H - 1, 'enemy');
            const down = makeEntity('down-the-corridor', W + 1, H - 1, 'enemy');
            const context = board([user, near, middle, corner, mouth, down]);
            const hit = RangeResolver.findTargetsInRange(user, name, context).map(t => t.id);
            expect([...hit].sort()).toEqual(['corner', 'middle', 'mouth', 'near']);
            // An area hits nearest first, across the whole room.
            expect(hit.slice(0, 2)).toEqual(['near', 'middle']);
        });

        it('the AI counts the far foe as reached too', () => {
            const wild = makeEntity('wild', W - 1, H - 1, 'enemy');
            const leader = makeEntity('leader', 0, 0, 'player');
            const context = board([wild, leader]);
            expect(RangeResolver.findAiTargetsInRange(wild, 'Growl', context).map(t => t.id)).toEqual(['leader']);
        });

        it('reaches a Ghost in the rock at the far wall', () => {
            const user = makeEntity('user', 0, 0, 'player');
            const ghost = makeEntity('ghost', W, 3, 'enemy');
            expect(RangeResolver.findTargetsInRange(user, 'Growl', board([user, ghost])).map(t => t.id)).toEqual(['ghost']);
        });

        it('from the corridor, still reaches 2 tiles only', () => {
            const user = makeEntity('user', W + 1, H - 1, 'player');
            const mouth = makeEntity('just-inside', W - 1, H - 1, 'enemy');
            const deep = makeEntity('deep', W - 2, H - 1, 'enemy');
            const targets = RangeResolver.findTargetsInRange(user, 'Growl', board([user, mouth, deep]));
            expect(targets.map(t => t.id)).toEqual(['just-inside']);
        });

        it('with no room index, the flood is still held to 100 tiles', () => {
            const tiles = RangeResolver.getTargetTiles({ x: 0, y: 0 }, 'right', 'room', () => true);
            expect(tiles).toHaveLength(100);
        });
    });

    describe('a line stops at the first BODY, not the first valid target (Explorers of Sky)', () => {
        // Vine Whip is a plain 2-tile move (front-2), Thunderclap a 2-tile
        // dash, Flamethrower a 10-tile line.
        const LINES = ['Vine Whip', 'Thunderclap', 'Flamethrower'];

        it('Flamethrower: a partner in front shields the foe behind, and the move hits nothing', () => {
            const user = makeEntity('user', 5, 5, 'player');
            const partner = makeEntity('partner', 6, 5, 'ally');
            const foe = makeEntity('foe', 7, 5, 'enemy');
            const context = makeContext([user, partner, foe]);
            expect(RangeResolver.findTargetsInRange(user, 'Flamethrower', context)).toEqual([]);
            // The AI reads the same reach, so it never aims through its own side.
            expect(RangeResolver.findAiTargetsInRange(user, 'Flamethrower', context)).toEqual([]);
        });

        it.each(LINES)('%s: a foe in front takes the hit, and the body behind it is never reached', name => {
            const user = makeEntity('user', 5, 5, 'player');
            const foe = makeEntity('foe', 6, 5, 'enemy');
            const partner = makeEntity('partner', 7, 5, 'ally');
            const context = makeContext([user, foe, partner]);
            expect(RangeResolver.findTargetsInRange(user, name, context).map(t => t.id)).toEqual(['foe']);
        });

        it('a wild Pokémon in front of another shields it from the player\'s team the same way', () => {
            const wild = makeEntity('wild', 5, 5, 'enemy');
            const friend = makeEntity('friend', 6, 5, 'enemy');
            const leader = makeEntity('leader', 7, 5, 'player');
            const context = makeContext([wild, friend, leader]);
            expect(RangeResolver.findTargetsInRange(wild, 'Flamethrower', context)).toEqual([]);
            expect(RangeResolver.findAiTargetsInRange(wild, 'Flamethrower', context)).toEqual([]);
        });

        it('a confused swing hits the partner in front, the one body it reaches', () => {
            const user = makeEntity('user', 5, 5, 'player');
            const partner = makeEntity('partner', 6, 5, 'ally');
            const foe = makeEntity('foe', 7, 5, 'enemy');
            const context = makeContext([user, partner, foe]);
            expect(RangeResolver.findTargetsInRange(user, 'Vine Whip', context, true).map(t => t.id)).toEqual([
                'partner',
            ]);
        });

        describe('Gap Prober: a line passes teammates (owner 2026-12-24)', () => {
            const ids = (found: DungeonEntity[]) => found.map(t => t.id);
            const shot = (move: string, over: Partial<DungeonEntity['stats']>, kind: 'player' | 'ally' = 'player') => {
                const user = makeEntity('user', 5, 5, kind);
                user.stats = { ...user.stats, ...over };
                const mate = makeEntity('mate', 6, 5, kind === 'player' ? 'ally' : 'player');
                const context = makeContext([user, mate, makeEntity('second', 7, 5, 'ally'), makeEntity('foe', 8, 5, 'enemy'), makeEntity('behind', 9, 5, 'enemy')]);
                return {
                    strike: ids(RangeResolver.findTargetsInRange(user, move, context)),
                    confused: ids(RangeResolver.findTargetsInRange(user, move, context, true)),
                    ai: ids(RangeResolver.findAiTargetsInRange(user, move, context)),
                };
            };

            it.each(['player', 'ally'] as const)('the %s\'s Flamethrower hits the first foe behind them, confused or not', kind => {
                expect(shot('Flamethrower', { iq: 170, iqGroup: 'B' }, kind)).toEqual({ strike: ['foe'], confused: ['foe'], ai: ['foe'] });
            });

            it('needs the skill: too little IQ, the wrong group or the skill switched off stops at the first teammate', () => {
                for (const stats of [{ iq: 169, iqGroup: 'B' }, { iq: 999, iqGroup: 'A' }, { iq: 999, iqGroup: 'B', iqSkillsOff: ['Gap Prober'] }]) {
                    expect(shot('Flamethrower', stats)).toEqual({ strike: [], confused: ['mate'], ai: [] });
                }
            });

            it('reads a teammate player\'s mirror by the skills on its combat sheet', () => {
                expect(shot('Flamethrower', { iqSkills: ['Gap Prober'] }).strike).toEqual(['foe']);
            });

            it('is for lines only: a move for the tile in front and an area are as they were', () => {
                expect(shot('Tackle', { iq: 999, iqGroup: 'B' }).strike).toEqual([]);
                expect(shot('Earthquake', { iq: 999, iqGroup: 'B' }).strike).toEqual(shot('Earthquake', {}).strike);
            });
        });

        describe('a 2-tile move passes its user\'s own side (owner 2026-12-24)', () => {
            const DASHES = ['Quick Attack', 'Vine Whip', 'Thunderclap'];
            const ids = (found: DungeonEntity[]) => found.map(t => t.id);

            it.each(DASHES)('%s: the leader hits the foe behind the partner, and the partner takes nothing', name => {
                const user = makeEntity('user', 5, 5, 'player');
                const context = makeContext([user, makeEntity('partner', 6, 5, 'ally'), makeEntity('foe', 7, 5, 'enemy')]);
                expect(ids(RangeResolver.findTargetsInRange(user, name, context))).toEqual(['foe']);
            });

            it.each(DASHES)('%s: a partner aims and hits through the leader', name => {
                const partner = makeEntity('partner', 5, 5, 'ally');
                const context = makeContext([partner, makeEntity('leader', 6, 5, 'player'), makeEntity('foe', 7, 5, 'enemy')]);
                expect(ids(RangeResolver.findAiTargetsInRange(partner, name, context))).toEqual(['foe']);
                expect(ids(RangeResolver.findTargetsInRange(partner, name, context))).toEqual(['foe']);
            });

            it.each(DASHES)('%s: a wild Pokémon aims and hits through another wild Pokémon', name => {
                const wild = makeEntity('wild', 5, 5, 'enemy');
                const context = makeContext([wild, makeEntity('friend', 6, 5, 'enemy'), makeEntity('leader', 7, 5, 'player')]);
                expect(ids(RangeResolver.findAiTargetsInRange(wild, name, context))).toEqual(['leader']);
                expect(ids(RangeResolver.findTargetsInRange(wild, name, context))).toEqual(['leader']);
            });

            it('reaches no farther than two tiles, and no foe at all behind two teammates', () => {
                const user = makeEntity('user', 5, 5, 'player');
                const context = makeContext([
                    user,
                    makeEntity('partner', 6, 5, 'ally'),
                    makeEntity('second', 7, 5, 'ally'),
                    makeEntity('foe', 8, 5, 'enemy'),
                ]);
                expect(RangeResolver.findTargetsInRange(user, 'Quick Attack', context)).toEqual([]);
            });

            it('still hits one foe, the nearer one', () => {
                const user = makeEntity('user', 5, 5, 'player');
                const context = makeContext([user, makeEntity('near', 6, 5, 'enemy'), makeEntity('far', 7, 5, 'enemy')]);
                expect(ids(RangeResolver.findTargetsInRange(user, 'Quick Attack', context))).toEqual(['near']);
            });

            it('a calm shopkeeper is on no one\'s side, so he stops a wild Pokémon\'s', () => {
                const wild = makeEntity('wild', 5, 5, 'enemy');
                const keeper = { ...makeEntity('keeper', 6, 5, 'enemy'), isPassive: true };
                const context = makeContext([wild, keeper, makeEntity('leader', 7, 5, 'player')]);
                expect(RangeResolver.findTargetsInRange(wild, 'Quick Attack', context)).toEqual([]);
            });
        });

        it('a piercing line still passes the partner and hits every foe behind', () => {
            const user = makeEntity('user', 5, 5, 'player');
            const partner = makeEntity('partner', 6, 5, 'ally');
            const foe = makeEntity('foe', 7, 5, 'enemy');
            const context = makeContext([user, partner, foe]);
            expect(RangeResolver.findTargetsInRange(user, 'Bonemerang', context).map(t => t.id)).toEqual(['foe']);
        });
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

    // An AREA takes in a body inside a wall where a swing and a line do not
    // (dec7 pass, owner-approved 2026-12-06): Explorers of Sky's
    // `BuildMoveTargetList` checks the attack direction only for the front
    // range, and picks an area's bodies with no terrain test. A Ghost at
    // (5,3) sits in a wall tile touching the room, so a room move and a
    // floor move both reach it.
    const ROOM_WALLS = [{ x: 5, y: 3 }];

    it('a room move takes in a ghost inside a wall touching the room', () => {
        const user = makeEntity('user', 5, 5, 'player');
        const open = makeEntity('open', 6, 5, 'enemy');
        const phased = makeEntity('phased', 5, 3, 'enemy');
        const context = makeContext([user, open, phased], { walls: ROOM_WALLS, roomIndex: () => 1 });
        // Growl: room / enemy (canon "all enemies in the room").
        expect(RangeResolver.findTargetsInRange(user, 'Growl', context).map(t => t.id)).toEqual(['open', 'phased']);
    });

    it('a room move does not reach a ghost in the rock two tiles past the room', () => {
        const user = makeEntity('user', 5, 5, 'player');
        const deep = makeEntity('deep', 5, 2, 'enemy');
        // Two rows of rock above the room (y >= 4), another room beyond.
        const rock = [2, 3].flatMap(y => Array.from({ length: 21 }, (_, x) => ({ x, y })));
        const context = makeContext([user, deep], {
            walls: rock,
            roomIndex: pos => (pos.y >= 4 ? 1 : 2),
        });
        expect(RangeResolver.findTargetsInRange(user, 'Growl', context)).toEqual([]);
    });

    it("from a corridor, a room move takes in a ghost in the corridor's face, not one deeper in the rock", () => {
        // A corridor along row 5, rock in rows 3-4 and 6-7. The pocket is
        // the corridor's 2 tiles each way (#2433); a wall tile touching it
        // is in reach, one behind that is not, although both are 2 tiles off.
        const rock = [3, 4, 6, 7].flatMap(y => Array.from({ length: 21 }, (_, x) => ({ x, y })));
        const user = makeEntity('user', 5, 5, 'player');
        const face = makeEntity('face', 6, 4, 'enemy');
        const deep = makeEntity('deep', 5, 3, 'enemy');
        const context = makeContext([user, face, deep], {
            walls: rock,
            roomIndex: pos => (pos.y === 5 ? 0xff : 1),
        });
        expect(RangeResolver.findTargetsInRange(user, 'Growl', context).map(t => t.id)).toEqual(['face']);
    });

    it('a floor-team move takes in a teammate inside a wall', () => {
        const user = makeEntity('user', 5, 5, 'enemy');
        const open = makeEntity('open', 30, 30, 'enemy');
        const phased = makeEntity('phased', 5, 3, 'enemy');
        const foe = makeEntity('foe', 6, 5, 'player');
        const context = makeContext([user, open, phased, foe], { walls: ROOM_WALLS, combatants: true });
        // Moonlight: floor / party (canon "team members on the floor"), so
        // the user is first, then nearest first.
        expect(RangeResolver.findTargetsInRange(user, 'Moonlight', context).map(t => t.id)).toEqual([
            'user',
            'phased',
            'open',
        ]);
    });

    it('a floor-team move reaches the other players in co-op, and a floor-enemy move still never reaches one', () => {
        // Morning Sun skipped every other player (Discord 2026-12-18): the
        // floor read was `getAllCombatants`, which leaves the mirrors out.
        const user = makeEntity('user', 5, 5, 'player');
        const partner = makeEntity('partner', 6, 5, 'ally');
        const peer = { ...makeEntity('peer-b', 20, 20, 'ally'), isRemotePeer: true };
        const foe = makeEntity('foe', 7, 5, 'enemy');
        const context = makeContext([user, partner, peer, foe], { floorBodies: true });
        for (const move of ['Morning Sun', 'Moonlight', 'Milk Drink']) {
            expect(RangeResolver.findTargetsInRange(user, move, context).map(t => t.id)).toEqual([
                'user',
                'partner',
                'peer-b',
            ]);
        }
        // A foe casting Perish Song (floor / enemy) keeps the old read.
        expect(RangeResolver.findTargetsInRange(foe, 'Perish Song', context).map(t => t.id)).toEqual([
            'partner',
            'user',
        ]);
    });

    it('a floor-enemy move reads the foes off the board, one inside a wall included', () => {
        const user = makeEntity('user', 5, 5, 'player');
        const ally = makeEntity('ally', 6, 5, 'ally');
        const far = makeEntity('far', 40, 40, 'enemy');
        const near = makeEntity('near', 7, 5, 'enemy');
        const phased = makeEntity('phased', 5, 3, 'enemy');
        const context = makeContext([user, ally, far, near, phased], { walls: ROOM_WALLS, combatants: true });
        // Perish Song: floor / enemy. Nearest first, like every area answer.
        expect(RangeResolver.findTargetsInRange(user, 'Perish Song', context).map(t => t.id)).toEqual([
            'near',
            'phased',
            'far',
        ]);
    });
});

/**
 * The rows the range rules ticket changed (doc 83 §4.2, §4.3 and the EoS
 * check of every range deviation), each resolved on a board: what the move
 * reaches now, what it no longer reaches, and that nothing it reaches is
 * through a wall or inside one.
 */
describe('changed range rows, on the board', () => {
    // Hyper Voice since 2026-12-30, Snore and Eruption since 2026-12-31 (owner).
    it.each(['Hyper Voice', 'Snore', 'Eruption'])('%s hits every foe next to the user, one tile out and no further', moveName => {
        const user = makeEntity('user', 5, 5, 'player');
        const beside = [
            makeEntity('ahead', 6, 5, 'enemy'),
            makeEntity('behind', 4, 5, 'enemy'),
            makeEntity('corner', 4, 4, 'enemy'),
        ];
        const partner = makeEntity('partner', 5, 6, 'ally');
        const twoAway = makeEntity('twoAway', 7, 5, 'enemy');
        const context = makeContext([user, ...beside, partner, twoAway], { roomIndex: () => 0 });

        const hit = RangeResolver.findTargetsInRange(user, moveName, context).map(e => e.id);

        expect(hit.sort()).toEqual(['ahead', 'behind', 'corner']);
        // The AI counts the same bodies when it aims, and nobody on its own side.
        expect(RangeResolver.findAiTargetsInRange(user, moveName, context).map(e => e.id).sort()).toEqual(hit);
    });

    it('Topsy-Turvy and Mimic reach a teammate in front, Forest’s Curse only a foe (Super, owner 2026-12-31)', () => {
        const reach = (moveName: string, side: 'ally' | 'enemy') => {
            const user = makeEntity('user', 5, 5, 'player');
            const front = makeEntity('front', 6, 5, side);
            return RangeResolver.findTargetsInRange(user, moveName, makeContext([user, front])).map(e => e.id);
        };
        for (const moveName of ['Topsy-Turvy', 'Mimic']) {
            expect(reach(moveName, 'ally'), moveName).toEqual(['front']);
            expect(reach(moveName, 'enemy'), moveName).toEqual(['front']);
        }
        expect(reach("Forest's Curse", 'ally')).toEqual([]);
        expect(reach("Forest's Curse", 'enemy')).toEqual(['front']);
    });

    it('Rock Slide hits the foe in front, not every foe in the room (Explorers: Front, no corners)', () => {
        const user = makeEntity('user', 5, 5, 'player');
        const front = makeEntity('front', 6, 5, 'enemy');
        const elsewhere = makeEntity('elsewhere', 5, 8, 'enemy');
        const context = makeContext([user, front, elsewhere], { roomIndex: () => 1 });
        expect(RangeResolver.findTargetsInRange(user, 'Rock Slide', context).map(t => t.id)).toEqual(['front']);
        // No corner cutting: a diagonal past a wall corner is out.
        user.direction = 'down-right';
        const diagonal = makeEntity('diagonal', 6, 6, 'enemy');
        const cornered = makeContext([user, diagonal], { walls: [{ x: 6, y: 5 }] });
        expect(RangeResolver.findTargetsInRange(user, 'Rock Slide', cornered)).toEqual([]);
    });

    it.each(['Thunder Wave', 'Toxic', 'Confuse Ray', 'Will-O-Wisp'])(
        '%s reaches the foe in front and no longer one three tiles down the line',
        name => {
            const user = makeEntity('user', 1, 1, 'player');
            const far = makeEntity('far', 4, 1, 'enemy');
            expect(RangeResolver.findTargetsInRange(user, name, makeContext([user, far]))).toEqual([]);
            const near = makeEntity('near', 2, 1, 'enemy');
            expect(
                RangeResolver.findTargetsInRange(user, name, makeContext([user, near])).map(t => t.id),
            ).toEqual(['near']);
        },
    );

    it.each(['Leer', 'Tail Whip', 'Poison Gas', 'Cotton Spore', 'Captivate'])(
        '%s is aimed at the foe in front, not the room',
        name => {
            const user = makeEntity('user', 5, 5, 'player');
            const front = makeEntity('front', 6, 5, 'enemy');
            const beside = makeEntity('beside', 5, 6, 'enemy');
            const context = makeContext([user, front, beside], { roomIndex: () => 1 });
            expect(RangeResolver.findTargetsInRange(user, name, context).map(t => t.id)).toEqual(['front']);
        },
    );

    it('Thunderclap dashes two tiles (§4.2) and stops at a wall, as a ten-tile line no longer does', () => {
        const user = makeEntity('user', 1, 1, 'player');
        const two = makeEntity('two', 3, 1, 'enemy');
        expect(RangeResolver.findTargetsInRange(user, 'Thunderclap', makeContext([user, two])).map(t => t.id)).toEqual([
            'two',
        ]);
        const three = makeEntity('three', 4, 1, 'enemy');
        expect(RangeResolver.findTargetsInRange(user, 'Thunderclap', makeContext([user, three]))).toEqual([]);
        const walled = makeContext([user, two], { walls: [{ x: 2, y: 1 }] });
        expect(RangeResolver.findTargetsInRange(user, 'Thunderclap', walled)).toEqual([]);
    });

    it('a dash leaves out a ghost inside a wall unless the user could stand there', () => {
        const user = makeEntity('user', 1, 1, 'player');
        user.stats = { hp: 10, types: ['Electric'] } as DungeonEntity['stats'];
        const ghost = makeEntity('ghost', 2, 1, 'enemy');
        ghost.stats = { hp: 10, types: ['Ghost'] } as DungeonEntity['stats'];
        const context = makeContext([user, ghost], { walls: [{ x: 2, y: 1 }], traversal: true });
        expect(RangeResolver.findTargetsInRange(user, 'Thunderclap', context)).toEqual([]);
        user.stats = { hp: 10, types: ['Ghost'] } as DungeonEntity['stats'];
        expect(RangeResolver.findTargetsInRange(user, 'Thunderclap', context).map(t => t.id)).toEqual(['ghost']);
    });

    it("Teatime reaches everyone in the room (§4.3) and the room's walls, never the floor", () => {
        const user = makeEntity('user', 5, 5, 'player');
        const ally = makeEntity('ally', 6, 5, 'ally');
        const foe = makeEntity('foe', 5, 7, 'enemy');
        const otherRoom = makeEntity('other-room', 20, 5, 'enemy');
        const phased = makeEntity('phased', 5, 3, 'enemy');
        const context = makeContext([user, ally, foe, otherRoom, phased], {
            walls: [{ x: 5, y: 3 }],
            roomIndex: pos => (pos.x < 15 ? 1 : 2),
            combatants: true,
        });
        expect(RangeResolver.findTargetsInRange(user, 'Teatime', context).map(t => t.id)).toEqual([
            'ally',
            'foe',
            'phased',
        ]);
    });

    it("Sticky Web's hazard and Aurora Veil's screen stay in the user's room", () => {
        const user = makeEntity('user', 5, 5, 'player');
        const ally = makeEntity('ally', 6, 5, 'ally');
        const farAlly = makeEntity('far-ally', 20, 5, 'ally');
        const foe = makeEntity('foe', 5, 7, 'enemy');
        const context = makeContext([user, ally, farAlly, foe], {
            roomIndex: pos => (pos.x < 15 ? 1 : 2),
            combatants: true,
        });
        expect(RangeResolver.findTargetsInRange(user, 'Aurora Veil', context).map(t => t.id)).toEqual(['user', 'ally']);
        expect(RangeResolver.findTargetsInRange(user, 'Sticky Web', context).map(t => t.id)).toEqual(['foe']);
    });
});
