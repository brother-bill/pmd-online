/**
 * The partner fight sim (#5608's measuring stick): one leader and one
 * partner under orders, against a few foes, on a small hand-drawn floor, and
 * what the partner AI did there, counted over many seeds.
 *
 * `sim:opening` plays open-room fights with every body on the AI, and
 * `sim:colosseum` runs `neutralSides`; neither models a scripted leader with
 * a partner following orders through rooms, corridors and traps, which is
 * what every partner-AI ticket changes. Like those two it is not
 * `TurnEngine` (bound to Phaser and an ngrx store). It is a small
 * synchronous loop over the SHIPPED parts, under `withGameplayRng(seed)`:
 * `EnemyAI` for the partner and the foes, `CombatResolver` (with the enemy
 * tuning layer: the board is NOT `neutralSides`), `StatusEngine`,
 * `PPTracker`, `EntityGrid`, `createEntityStats`, `getDefaultMoveset` and
 * `TrapEffectHandler`. The context is a real `TurnEngineContext`: the
 * leader is `getEntitiesById('player')`, the partner's order comes from
 * `getAllyTactic`, PP and switched-off moves from `canEntityUseMove` /
 * `isMoveSwitchedOff`, the leader's last step from `leaderVacatedTile`, his
 * route from `leaderRoute` (kept by the engine's own `extendLeaderRoute`),
 * and traps from `hasTrapAt` / `hasRevealedTrapAt`.
 *
 * What it models on top, and how:
 *
 * - A board is ASCII (`parseBoard`): `#` wall, `.` floor, `@` the leader,
 *   `P` the partner, `Q` a second partner (a team of three), `1`-`9` the
 *   foes in order, `^` a revealed trap, `v` a
 *   hidden one (both of the scenario's `trapType`), `>` the leader's goal
 *   for `walk-away`. Rooms and corridors are told apart the way the AI
 *   does (`BALANCE.roomNeighborThreshold` walkable neighbors), and each
 *   connected run of room tiles is one room index.
 * - The leader is a script (`LeaderPolicy`): `fight` attacks an adjacent
 *   foe with its best damaging move (power, STAB, type, accuracy) and
 *   otherwise walks the shortest path toward the nearest foe; `walk-away`
 *   walks a route fixed at the start (the shortest path to `>`), waiting
 *   when the next tile is taken, and swings at an adjacent foe once there;
 *   `stand` never moves and swings only at an adjacent foe. The leader's
 *   paths go around revealed traps unless it floats over them.
 * - A round is the leader, then the partner, then the foes, one action
 *   each (no speed), then the status ticks. A trap springs on whatever team
 *   body steps onto it (a ground trap not on a floater) and stays armed, as
 *   on a real floor; a hidden one is revealed by its first spring. Foes walk
 *   over traps (the summoning ones aside, a real foe springs them too, but
 *   no scenario puts a trap in a foe's way). Only the trap's damage, status
 *   and stat stages are applied (`trapType` should be one whose effect is
 *   those: Chestnut, Poison, Spin, Slumber, Mud, Slow).
 * - It ends when the leader faints (`leader-fainted`), at the scenario's
 *   cap (`cap`), and otherwise by policy: `fight` and `stand` when every foe
 *   is down (`cleared`), `walk-away` when the leader stands on its goal with
 *   the partner within 2 tiles (or fainted) and no foe next to either
 *   (`escaped`), whether or not the foes are down. A fainted partner is
 *   out; the leader carries on.
 * - No XP, levels, items, belly, hunger or weather.
 *
 * A team of three (`team-of-three.ts`) is the same loop with a second
 * partner on `Q`. The partners act front to back (`alliesFrontToBack`), and
 * a leader with no way round his own team trades places with the partner in
 * the way, which spends that partner's turn, as on a real floor. The metrics
 * here stay the FIRST partner's; whoever measures more watches the actions
 * (`PartnerSimOptions.watch`).
 */
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../app/shared/config/balance.config';
import { trapDef, TrapType } from '../../app/shared/config/trap-table';
import { CombatResolver } from '../../app/features/dungeon/lib/turn-system/combat-resolver';
import type { CombatResult } from '../../app/features/dungeon/lib/turn-system/combat-result';
import { EnemyAI } from '../../app/features/dungeon/lib/turn-system/enemy-ai';
import { alliesFrontToBack } from '../../app/features/dungeon/lib/turn-system/ally-order';
import { EntityGrid } from '../../app/features/dungeon/lib/turn-system/entity-grid';
import { createEntityStats, getDefaultMoveset } from '../../app/features/dungeon/lib/turn-system/entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from '../../app/features/dungeon/lib/turn-system/entity-types';
import type { AllyTactic } from '../../app/features/dungeon/lib/turn-system/ally-tactics';
import { MOVE_HEALS } from '../../app/features/dungeon/lib/turn-system/move-support';
import { movementCornersClear } from '../../app/features/dungeon/lib/turn-system/movement-corners';
import { PPTracker } from '../../app/features/dungeon/lib/turn-system/pp-tracker';
import { StatusEngine } from '../../app/features/dungeon/lib/turn-system/status-engine';
import { isAirborne } from '../../app/features/dungeon/lib/turn-system/terrain-traversal';
import { extendLeaderRoute } from '../../app/features/dungeon/lib/turn-system/leader-route';
import { TrapEffectHandler } from '../../app/features/dungeon/lib/turn-system/trap-effect-handler';
import type { DungeonTurnStore } from '../../app/features/dungeon/lib/turn-system/dungeon-turn.store';
import { chebyshev, deltaToDir, DIRECTION_OFFSETS, PMD_DIRECTIONS } from '../../app/shared/lib/grid/grid-util';
import { getPMDMove, pmdGenerations } from '../../app/shared/lib/pokemon-data';
import { calcPMDTypeEffectiveness } from '../../app/shared/lib/pokemon-data/pmd-type-effectiveness';
import { withGameplayRng } from '../../app/shared/lib/util/rng';
import type { Direction8, GridPosition } from '../../app/shared/types/grid';
import type { StatusType } from '../../app/shared/types/status';

const GEN = pmdGenerations.get(9);
const ROOM_NONE = 0xff;

// ─── Scenarios ───

export type LeaderPolicy = 'fight' | 'walk-away' | 'stand';

/** One body of a scenario. */
export interface SimBodySpec {
    species: string;
    level: number;
    /** The kit, in slot order; absent is `getDefaultMoveset(species, level)`. */
    moves?: readonly string[];
    /** HP at the start as a share of max (default 1). */
    hpShare?: number;
    /** Its moves cost no PP, so two kits differ only in what they are compared on. */
    freePp?: boolean;
}

export interface PartnerScenario {
    id: string;
    /** One line for the report. */
    title: string;
    /** ASCII rows, see the file header for the glyphs. */
    board: readonly string[];
    leader: SimBodySpec;
    partner: SimBodySpec & {
        /** Moves the player switched off for the partner's AI. */
        switchedOff?: readonly string[];
    };
    /** The third team member, matched to the board's `Q`. */
    partner2?: SimBodySpec;
    /** The foes, matched to the board's `1`, `2`, … in order. */
    foes: readonly SimBodySpec[];
    policy: LeaderPolicy;
    /** What `^` and `v` are (default Chestnut). */
    trapType?: TrapType;
    /** Rounds before it is called (default 60). */
    turnCap?: number;
    /**
     * Each seed puts the foes on its own room tiles, at least this far from
     * everyone on the team, instead of on the board's digits. The draw has
     * its own stream, so one seed starts every kit on the same board.
     */
    scatterFoes?: number;
    /** The foes choose as wild Pokémon do on a real floor (`eosMoveDraw`), not with the tuned picker. */
    wildDraw?: boolean;
    /** The floor's DL, which caps the power of the foes' moves (default 1). */
    dungeonLevel?: number;
}

export interface ParsedBoard {
    width: number;
    height: number;
    walkable: (pos: GridPosition) => boolean;
    leader: GridPosition;
    partner: GridPosition;
    partner2: GridPosition | null;
    foes: GridPosition[];
    traps: { pos: GridPosition; revealed: boolean }[];
    goal: GridPosition | null;
    roomIndex: (pos: GridPosition) => number;
}

const key = (p: GridPosition) => `${p.x},${p.y}`;

/**
 * Read an ASCII board (glyphs in the file header). Throws on a board missing `@` or `P`.
 *
 * `walkable` and `roomIndex` are read on every step of every body's search
 * (the AI's `isWalkable` and `getRoomIndex` land here), so both are flat
 * arrays over the board's cells rather than string-keyed lookups. Off the
 * board, or at a position that is not a whole tile, `walkable` is false and
 * `roomIndex` is `ROOM_NONE`.
 */
export function parseBoard(rows: readonly string[]): ParsedBoard {
    const height = rows.length;
    const width = Math.max(...rows.map(r => r.length));
    const cell = (pos: GridPosition): number =>
        Number.isInteger(pos.x) && Number.isInteger(pos.y) && pos.x >= 0 && pos.x < width && pos.y >= 0 && pos.y < height
            ? pos.y * width + pos.x
            : -1;
    const open = new Uint8Array(width * height);
    let leader: GridPosition | null = null;
    let partner: GridPosition | null = null;
    let partner2: GridPosition | null = null;
    let goal: GridPosition | null = null;
    const foes: GridPosition[] = [];
    const traps: ParsedBoard['traps'] = [];
    rows.forEach((row, y) => {
        [...row].forEach((ch, x) => {
            if (ch === '#' || ch === ' ') return;
            const pos = { x, y };
            open[y * width + x] = 1;
            if (ch === '@') leader = pos;
            else if (ch === 'P') partner = pos;
            else if (ch === 'Q') partner2 = pos;
            else if (ch === '>') goal = pos;
            else if (ch === '^' || ch === 'v') traps.push({ pos, revealed: ch === '^' });
            else if (/[1-9]/.test(ch)) foes[Number(ch) - 1] = pos;
            else if (ch !== '.') throw new Error(`Unknown board glyph '${ch}' at ${x},${y}`);
        });
    });
    if (!leader || !partner) throw new Error('A board needs an @ and a P');
    const walkable = (pos: GridPosition) => {
        const i = cell(pos);
        return i >= 0 && open[i] === 1;
    };
    // Room tiles as the AI reads them (`EnemyAI.isInRoom`), one index per connected run.
    const isRoomTile = (pos: GridPosition) =>
        walkable(pos) &&
        PMD_DIRECTIONS.filter(d => walkable({ x: pos.x + DIRECTION_OFFSETS[d].x, y: pos.y + DIRECTION_OFFSETS[d].y })).length >=
            BALANCE.roomNeighborThreshold;
    // -1 is "no room yet"; a room tile ends up with its run's index.
    const rooms = new Int32Array(width * height).fill(-1);
    const hasRoom = (pos: GridPosition) => {
        const i = cell(pos);
        return i >= 0 && rooms[i]! >= 0;
    };
    let next = 0;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const start = { x, y };
            if (!isRoomTile(start) || hasRoom(start)) continue;
            const id = next++;
            const queue = [start];
            rooms[cell(start)] = id;
            while (queue.length) {
                const at = queue.shift()!;
                for (const d of PMD_DIRECTIONS) {
                    const n = { x: at.x + DIRECTION_OFFSETS[d].x, y: at.y + DIRECTION_OFFSETS[d].y };
                    if (!hasRoom(n) && isRoomTile(n)) {
                        rooms[cell(n)] = id;
                        queue.push(n);
                    }
                }
            }
        }
    }
    return {
        width,
        height,
        walkable,
        leader,
        partner,
        partner2,
        foes: foes.filter(Boolean),
        traps,
        goal,
        roomIndex: pos => {
            const i = cell(pos);
            return i >= 0 && rooms[i]! >= 0 ? rooms[i]! : ROOM_NONE;
        },
    };
}

/**
 * Today's scenarios. Each pins a board, a team, foes and a leader policy;
 * the comment says what the partner is being asked.
 */
export const PARTNER_SCENARIOS: readonly PartnerScenario[] = [
    {
        // The leader turns and leaves with a foe a tile or two behind the
        // partner: does the partner come along or stay and brawl?
        id: 'walk-away',
        title: 'walk-away: leader leaves down a corridor, foes 1-2 tiles behind the partner',
        board: [
            '###################',
            '#.......##########',
            '#.21.P@.........>#',
            '#.......##########',
            '###################',
        ],
        leader: { species: 'Charmander', level: 8 },
        partner: { species: 'Bulbasaur', level: 8 },
        foes: [{ species: 'Rattata', level: 6 }, { species: 'Pidgey', level: 6 }],
        policy: 'walk-away',
        turnCap: 50,
    },
    {
        // A Normal-only kit against a Ghost: every Normal move is halved
        // (×0.5, Explorers of Sky, #5647). The id predates that.
        id: 'immune-target',
        title: 'halved target: Normal-only partner kit vs Gastly',
        board: [
            '##########',
            '#........#',
            '#.@......#',
            '#.P....1.#',
            '#........#',
            '##########',
        ],
        leader: { species: 'Pikachu', level: 8 },
        partner: { species: 'Eevee', level: 8, moves: ['Tackle', 'Quick Attack', 'Tail Whip'] },
        foes: [{ species: 'Gastly', level: 8 }],
        policy: 'fight',
    },
    {
        // A super-effective, a not-very-effective and a neutral move, worst first.
        id: 'mixed-types',
        title: 'mixed-type foes: Scratch / Ember / Metal Claw vs Geodude and Oddish',
        board: [
            '##########',
            '#........#',
            '#.@....1.#',
            '#.P....2.#',
            '#........#',
            '##########',
        ],
        leader: { species: 'Squirtle', level: 8 },
        partner: { species: 'Charmander', level: 8, moves: ['Scratch', 'Ember', 'Metal Claw'] },
        foes: [{ species: 'Geodude', level: 7 }, { species: 'Oddish', level: 7 }],
        policy: 'fight',
    },
    {
        // One foe is nearly down: does the partner finish it or start on the fresh one?
        id: 'low-hp-finisher',
        title: 'low-HP finisher: one foe at 15% HP beside a fresh one',
        board: [
            '##########',
            '#........#',
            '#.@...1..#',
            '#.P...2..#',
            '#........#',
            '##########',
        ],
        leader: { species: 'Cyndaquil', level: 8 },
        partner: { species: 'Totodile', level: 8 },
        foes: [{ species: 'Zigzagoon', level: 8, hpShare: 0.15 }, { species: 'Zigzagoon', level: 8 }],
        policy: 'fight',
    },
    {
        // The team comes out of a corridor into a room where three foes
        // wait spread out: the leader steps out to fight, and the ranged
        // partner behind it has to find a line from the mouth or wait.
        id: 'corridor-crowd',
        title: 'crowd at a corridor mouth: leader steps out to fight, ranged partner behind',
        board: [
            '################',
            '#######........#',
            '#..P@.......1..#',
            '#######...2....#',
            '#######......3.#',
            '################',
        ],
        leader: { species: 'Machop', level: 9, moves: ['Karate Chop', 'Leer'] },
        partner: { species: 'Squirtle', level: 9, moves: ['Water Gun', 'Tackle'] },
        foes: [{ species: 'Sandshrew', level: 7 }, { species: 'Diglett', level: 7 }, { species: 'Geodude', level: 7 }],
        policy: 'fight',
    },
    {
        // The partner stands in a corridor mouth, the leader behind it, and
        // three foes wait in the room two tiles off. The one step in is a
        // tile two of them stand beside (#5608: `BALANCE.allyCrowdFoes`);
        // its Ember reaches one tile, so the mouth is where it fights them
        // one at a time. Run it under `go-after-foes` to see the step.
        id: 'crowd-pocket',
        title: 'crowd pocket: Ember partner in a corridor mouth, three foes in the room beyond',
        board: [
            '##########',
            '####.....#',
            '####.1...#',
            '##@P..3..#',
            '####.2...#',
            '####.....#',
            '##########',
        ],
        leader: { species: 'Machop', level: 9, moves: ['Karate Chop', 'Leer'] },
        partner: { species: 'Charmander', level: 9, moves: ['Ember', 'Scratch'] },
        foes: [{ species: 'Rattata', level: 7 }, { species: 'Sentret', level: 7 }, { species: 'Zigzagoon', level: 7 }],
        policy: 'stand',
    },
    {
        // The engine lets Thunder Wave paralyze a Ground type, but a partner
        // declines it there (enemy-ai `statusMoveTypeShielded`, #5608); on
        // the Rattata it lands once.
        id: 'status-kit',
        title: 'status kit: Thunder Wave vs a Ground foe and a Normal foe',
        board: [
            '##########',
            '#........#',
            '#.@....1.#',
            '#.P....2.#',
            '#........#',
            '##########',
        ],
        leader: { species: 'Chikorita', level: 8 },
        partner: { species: 'Pikachu', level: 8, moves: ['Thunder Wave', 'Thunder Shock', 'Quick Attack'] },
        foes: [{ species: 'Sandshrew', level: 8 }, { species: 'Rattata', level: 8 }],
        policy: 'fight',
    },
    {
        // Swords Dance stacks to +6 and then every further cast is wasted.
        id: 'buff-kit',
        title: 'buff kit: Swords Dance partner vs two foes',
        board: [
            '##########',
            '#........#',
            '#.@....1.#',
            '#.P....2.#',
            '#........#',
            '##########',
        ],
        leader: { species: 'Mudkip', level: 10 },
        partner: { species: 'Scyther', level: 10, moves: ['Swords Dance', 'Quick Attack', 'Fury Cutter'] },
        // Spearow without the Pursuit it knows at this level. Pursuit is a
        // Counter (2026-12-25), and a leader who hits into one every turn
        // decides the fight, which is about the partner's Swords Dance.
        foes: [{ species: 'Machop', level: 10 }, { species: 'Spearow', level: 10, moves: ['Peck', 'Growl', 'Leer'] }],
        policy: 'fight',
    },
    {
        // One foe walks up to a team that holds its ground: the turns before
        // it arrives are the ones a self stat boost is for (#5608), and it
        // must never be cast with the foe already beside the partner.
        id: 'self-buff',
        title: 'self buff: Swords Dance partner, one Machop walking up to a leader who stands',
        board: [
            '############',
            '#..........#',
            '#.@P.....1.#',
            '#..........#',
            '############',
        ],
        leader: { species: 'Mudkip', level: 10 },
        partner: { species: 'Scyther', level: 10, moves: ['Swords Dance', 'Quick Attack', 'Fury Cutter'] },
        foes: [{ species: 'Machop', level: 12 }],
        policy: 'stand',
    },
    {
        // The partner starts hurt and carries a heal.
        id: 'low-hp-heal',
        title: 'low-HP partner with a heal move (Synthesis) at 30% HP',
        board: [
            '##########',
            '#........#',
            '#.@....1.#',
            '#.P....2.#',
            '#........#',
            '##########',
        ],
        leader: { species: 'Torchic', level: 8 },
        partner: { species: 'Bulbasaur', level: 8, moves: ['Tackle', 'Vine Whip', 'Synthesis'], hpShare: 0.3 },
        foes: [{ species: 'Rattata', level: 8 }, { species: 'Zigzagoon', level: 8 }],
        policy: 'fight',
    },
    {
        // A floating leader walks off down a corridor over two revealed
        // ground traps, a weak foe behind: the first trap has a one-tile way
        // round, the second does not.
        id: 'trap-corridor',
        title: 'revealed-trap corridor: floating leader walks over two Mud Traps (one with a way round), a weak foe behind',
        board: [
            '###################',
            '#.....####...######',
            '#1...P@....^...^..>#',
            '#.....##############',
            '###################',
        ],
        leader: { species: 'Pidgey', level: 8 },
        partner: { species: 'Geodude', level: 8 },
        foes: [{ species: 'Caterpie', level: 4 }],
        policy: 'walk-away',
        trapType: TrapType.Mud,
        turnCap: 60,
    },
    {
        // The partner starts four tiles behind in a room and follows the
        // leader down a corridor that turns back on itself. A dead-end spur
        // off the first leg points at the last one: a step that only closes
        // the distance walks into it (the leash, Discord pass dec7).
        id: 'corridor-spur',
        title: 'corridor spur: partner 4 tiles behind, a dead end on the way points at the leader',
        board: [
            '#################',
            '#.....###########',
            '#.P...@.........#',
            '#.....#######.#.#',
            '#.....#######.#.#',
            '#.....#########.#',
            '#######>........#',
            '#################',
        ],
        leader: { species: 'Charmander', level: 8 },
        partner: { species: 'Bulbasaur', level: 8 },
        foes: [],
        policy: 'walk-away',
        turnCap: 60,
    },
    {
        // A foe stands beside the partner at a corridor mouth as the leader
        // walks off down the corridor: under "Let's go together" the foe is
        // in the partner's engagement set. Does it stay and brawl while the
        // leader walks out of sight (the leash, Discord pass dec7)?
        id: 'brawl-behind',
        title: 'brawl behind: a foe beside the partner at a corridor mouth, leader walks off',
        board: [
            '####################',
            '#.....##############',
            '#.1P@..........#####',
            '#.....########.#####',
            '#############..>####',
            '####################',
        ],
        leader: { species: 'Charmander', level: 8 },
        partner: { species: 'Bulbasaur', level: 8 },
        foes: [{ species: 'Geodude', level: 9 }],
        policy: 'walk-away',
        turnCap: 60,
    },
];

// ─── Metrics ───

/**
 * A partner turn: a cast by what the move is (`moveKind`), `regular` for
 * the typeless regular attack or Struggle with every move out of PP, `move`
 * a step, `wait` a turn spent
 * standing (or a step or cast refused), `none` a turn a status took.
 */
export type PartnerActionKind = 'damage' | 'status' | 'buff' | 'heal' | 'other-move' | 'regular' | 'move' | 'wait' | 'none';
export type DudReason = 'immune' | 'missed' | 'refused-status' | 'already-up' | 'no-target' | 'no-effect';
export type SimOutcome = 'cleared' | 'escaped' | 'leader-fainted' | 'cap';

export interface PartnerSimMetrics {
    scenario: string;
    seed: number;
    tactic: AllyTactic;
    outcome: SimOutcome;
    /** Rounds played (the cap when it was called). */
    turns: number;
    partnerDamageDealt: number;
    partnerDamageTaken: number;
    leaderDamageTaken: number;
    partnerFainted: boolean;
    leaderFainted: boolean;
    /** The partner's actions, by kind. */
    actions: Record<PartnerActionKind, number>;
    /** Partner casts that did nothing, by why. */
    duds: Record<DudReason, number>;
    /** PP the partner spent. */
    ppSpent: number;
    /** Partner-to-leader Chebyshev distance after each round both stood. */
    maxDistance: number;
    meanDistance: number;
    /** Rounds the partner ended more than 2 tiles from the leader. */
    turnsFar: number;
    /** Traps the partner set off. */
    trapsSprung: number;
    /** Partner self-buff casts made with a living foe on a neighboring tile. */
    buffsBesideFoe: number;
}

const emptyActions = (): Record<PartnerActionKind, number> => ({
    damage: 0, status: 0, buff: 0, heal: 0, 'other-move': 0, regular: 0, move: 0, wait: 0, none: 0,
});
const emptyDuds = (): Record<DudReason, number> => ({
    immune: 0, missed: 0, 'refused-status': 0, 'already-up': 0, 'no-target': 0, 'no-effect': 0,
});

/** What kind of turn a partner's move is, from its data. */
export function moveKind(moveName: string | undefined): PartnerActionKind {
    if (!moveName) return 'regular';
    let move;
    try {
        move = getPMDMove(moveName);
    } catch {
        return 'other-move';
    }
    if (move.category !== 'Status' && move.basePower > 0) return 'damage';
    const dex = GEN.moves.get(moveName);
    if (MOVE_HEALS[moveName] || dex?.heal) return 'heal';
    if (move.target === 'self' || move.target === 'party') return 'buff';
    // Aimed at a foe AND carrying something to land on it: a status, a
    // volatile state or a stage change. A floor move (Mud Sport, a weather)
    // is 'other-move', whose effect no result shows.
    const lands = !!(dex?.status || dex?.volatileStatus || dex?.boosts);
    if ((move.target === 'enemy' || move.target === 'all') && lands) return 'status';
    return 'other-move';
}

/** Did a cast do anything, and if not, why not. */
export function dudReason(kind: PartnerActionKind, results: readonly CombatResult[], logKeys: readonly string[]): DudReason | null {
    const did = results.some(r =>
        r.damage > 0 ||
        (r.healed ?? 0) > 0 ||
        (r.statusApplied?.length ?? 0) > 0 ||
        (r.cured?.length ?? 0) > 0 ||
        Object.values(r.boostDeltas ?? {}).some(v => v !== 0),
    );
    if (did) return null;
    const keys = [...logKeys, ...results.flatMap(r => r.messages.map(m => m.key))];
    if (results.some(r => r.typeEffectiveness === 0) || keys.includes('dungeon.log.combat.no-effect')) {
        return kind === 'status' ? 'refused-status' : 'immune';
    }
    if (results.some(r => !r.hit && r.targetId) || keys.some(k => k.startsWith('dungeon.log.combat.missed'))) return 'missed';
    if (keys.includes('dungeon.log.stat.capped') || kind === 'buff') return 'already-up';
    if (kind === 'status') return 'refused-status';
    // A floor or utility move's effect is on no result: never judged wasted.
    if (kind === 'other-move') return null;
    if (results.length === 0 || keys.includes('dungeon.log.combat.attacked-nothing')) return 'no-target';
    return 'no-effect';
}

// ─── The sim ───

export interface PartnerSimOptions {
    seed: number;
    /** The partner's standing order (default the shipped default). */
    tactic?: AllyTactic;
    /** Every action, for a probe. */
    trace?: (line: string) => void;
    /** Someone else measuring the fight (`team-of-three.ts`). */
    watch?: FightWatcher;
}

/** The bodies and the board of a running fight, as a watcher sees them. */
export interface FightView {
    leader: DungeonEntity;
    /** The partners, `P` first. */
    partners: readonly DungeonEntity[];
    board: ParsedBoard;
    context: TurnEngineContext;
    turn: () => number;
}

export interface FightWatcher {
    start?: (view: FightView) => void;
    /** The order a partner follows this turn, when not the run's own (a rule being tried out). */
    order?: (entity: DungeonEntity) => AllyTactic | undefined;
    /**
     * A partner's decision, before it is played. What it returns is played
     * in its place: a rule being tried out, never one the game has.
     */
    decided?: (entity: DungeonEntity, action: SimAction) => SimAction;
    /** What one attack did: the HP every body on the floor had before it, by id. */
    struck?: (attacker: DungeonEntity, from: GridPosition, before: ReadonlyMap<string, number>) => void;
}

/** An `EntityAction`, or a partner trading places with a teammate (no such order exists in the game). */
export type SimAction = EntityAction | { type: 'trade'; withId: string };

interface Body {
    entity: DungeonEntity;
    side: 'team' | 'wild';
}

/** The eight steps, straight ones first, so a shortest path prefers them. */
const DIRS = [...PMD_DIRECTIONS]
    .sort((a, b) => Number(a.includes('-')) - Number(b.includes('-')))
    .map(d => [d, DIRECTION_OFFSETS[d]] as const);

function makeEntity(id: string, spec: SimBodySpec, moves: string[], side: Body['side'], pos: GridPosition): DungeonEntity {
    const stats = createEntityStats(spec.species, spec.level);
    stats.hp = Math.max(1, Math.round(stats.maxHp * (spec.hpShare ?? 1)));
    return {
        id,
        speciesName: spec.species,
        pokemonId: '0000',
        position: { ...pos },
        direction: side === 'team' ? 'right' : 'left',
        stats,
        moves,
        isPlayer: id === 'player',
        isAlly: side === 'team' && id !== 'player',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/** The kit a spec fights with. */
async function kitFor(spec: SimBodySpec): Promise<readonly string[]> {
    return spec.moves ? [...spec.moves] : await getDefaultMoveset(spec.species, spec.level);
}

/**
 * What a scenario sets up the same way on every seed: its board and each
 * body's kit. A seed's run gets fresh bodies, PP, traps and grid, and a
 * copy of each kit, so nothing here is written to after it is built.
 */
interface ScenarioSetup {
    board: ParsedBoard;
    leaderKit: readonly string[];
    partnerKit: readonly string[];
    partner2Kit: readonly string[];
    foeKits: readonly (readonly string[])[];
}

/**
 * One setup per scenario OBJECT (a scenario is read, never written), so a
 * 200-seed sweep parses its board and loads its movesets once rather than
 * 200 times. Keyed on the object, not its id: a probe's own scenario under
 * a shipped id gets its own setup.
 */
const SETUPS = new WeakMap<PartnerScenario, Promise<ScenarioSetup>>();

function scenarioSetup(scenario: PartnerScenario): Promise<ScenarioSetup> {
    let setup = SETUPS.get(scenario);
    if (!setup) {
        setup = buildScenarioSetup(scenario);
        // A failed setup is not kept: the next call throws afresh.
        setup.catch(() => SETUPS.delete(scenario));
        SETUPS.set(scenario, setup);
    }
    return setup;
}

async function buildScenarioSetup(scenario: PartnerScenario): Promise<ScenarioSetup> {
    const board = parseBoard(scenario.board);
    const leaderKit = await kitFor(scenario.leader);
    const partnerKit = await kitFor(scenario.partner);
    const partner2Kit = scenario.partner2 ? await kitFor(scenario.partner2) : [];
    const foeKits: (readonly string[])[] = [];
    for (const spec of scenario.foes) foeKits.push(await kitFor(spec));
    return { board, leaderKit, partnerKit, partner2Kit, foeKits };
}

export class PartnerFightSim {
    private readonly board: ParsedBoard;
    private readonly stream: () => number;
    private readonly status: StatusEngine;
    private readonly pp = new PPTracker();
    private readonly traps: TrapEffectHandler;
    private readonly grid = new EntityGrid();
    private readonly bodies: Body[] = [];
    private readonly trapAt = new Map<string, { revealed: boolean }>();
    private readonly trapType: TrapType;
    private readonly switchedOff: ReadonlySet<string>;
    private readonly tactic: AllyTactic;
    private readonly context: TurnEngineContext;
    private leader!: DungeonEntity;
    private partner!: DungeonEntity;
    private partner2: DungeonEntity | null = null;
    /** Bodies whose moves cost no PP (`SimBodySpec.freePp`). */
    private readonly freePp = new Set<string>();
    /** Partners the leader traded places with this round: that was their turn. */
    private readonly traded = new Set<string>();
    private route: GridPosition[] = [];
    private turn = 0;
    private vacated: GridPosition | null = null;
    /** The tiles the leader walked off, as the engine keeps them (`leaderRoute`). */
    private readonly leaderTrail: GridPosition[] = [];
    /** Log keys raised during the action being resolved. */
    private logKeys: string[] = [];
    private readonly m: PartnerSimMetrics;
    private distanceSum = 0;
    private distanceRounds = 0;

    private constructor(
        private readonly scenario: PartnerScenario,
        private readonly options: PartnerSimOptions,
        private readonly setupShared: ScenarioSetup,
    ) {
        this.board = setupShared.board;
        this.stream = mulberry32(options.seed | 0);
        this.status = new StatusEngine(() => this.stream());
        // The trap effects used here (damage, status, stages) never read the store.
        this.traps = new TrapEffectHandler({} as DungeonTurnStore, this.status, this.pp);
        this.trapType = scenario.trapType ?? TrapType.Chestnut;
        this.switchedOff = new Set(scenario.partner.switchedOff ?? []);
        this.tactic = options.tactic ?? 'together';
        for (const t of this.board.traps) this.trapAt.set(key(t.pos), { revealed: t.revealed });
        this.context = this.buildContext();
        this.m = {
            scenario: scenario.id,
            seed: options.seed,
            tactic: this.tactic,
            outcome: 'cap',
            turns: 0,
            partnerDamageDealt: 0,
            partnerDamageTaken: 0,
            leaderDamageTaken: 0,
            partnerFainted: false,
            leaderFainted: false,
            actions: emptyActions(),
            duds: emptyDuds(),
            ppSpent: 0,
            maxDistance: 0,
            meanDistance: 0,
            turnsFar: 0,
            trapsSprung: 0,
            buffsBesideFoe: 0,
        };
    }

    /** Build the scenario's bodies (on its shared board and kits, `scenarioSetup`) and its fixed route. */
    static async create(scenario: PartnerScenario, options: PartnerSimOptions): Promise<PartnerFightSim> {
        const sim = new PartnerFightSim(scenario, options, await scenarioSetup(scenario));
        sim.setup();
        return sim;
    }

    private setup(): void {
        const b = this.board;
        const kits = this.setupShared;
        if (b.foes.length !== this.scenario.foes.length) {
            throw new Error(`${this.scenario.id}: the board has ${b.foes.length} foes, the scenario ${this.scenario.foes.length}`);
        }
        this.leader = this.add(makeEntity('player', this.scenario.leader, [...kits.leaderKit], 'team', b.leader), 'team');
        this.partner = this.add(makeEntity('ally-1', this.scenario.partner, [...kits.partnerKit], 'team', b.partner), 'team');
        if (this.scenario.partner2) {
            if (!b.partner2) throw new Error(`${this.scenario.id}: a second partner needs a Q on the board`);
            this.partner2 = this.add(makeEntity('ally-2', this.scenario.partner2, [...kits.partner2Kit], 'team', b.partner2), 'team');
        }
        const foesAt = this.foeStarts();
        for (const [i, spec] of this.scenario.foes.entries()) {
            this.add(makeEntity(`foe-${i + 1}`, spec, [...kits.foeKits[i]!], 'wild', foesAt[i]!), 'wild');
        }
        const { leader, partner, partner2, foes } = this.scenario;
        if (leader.freePp) this.freePp.add('player');
        if (partner.freePp) this.freePp.add('ally-1');
        if (partner2?.freePp) this.freePp.add('ally-2');
        foes.forEach((spec, i) => spec.freePp && this.freePp.add(`foe-${i + 1}`));
        this.options.watch?.start?.({
            leader: this.leader,
            partners: this.partner2 ? [this.partner, this.partner2] : [this.partner],
            board: b,
            context: this.context,
            turn: () => this.turn,
        });
        if (this.scenario.policy === 'walk-away') {
            if (!b.goal) throw new Error(`${this.scenario.id}: walk-away needs a > on the board`);
            this.route = this.path(this.leader, b.leader, p => p.x === b.goal!.x && p.y === b.goal!.y, false) ?? [];
        }
    }

    /** Where the foes start: the board's digits, or this seed's room tiles (`scatterFoes`). */
    private foeStarts(): GridPosition[] {
        const b = this.board;
        const gap = this.scenario.scatterFoes;
        if (gap === undefined) return b.foes;
        const team = this.living('team').map(e => e.position);
        const free: GridPosition[] = [];
        for (let y = 0; y < b.height; y++) {
            for (let x = 0; x < b.width; x++) {
                const pos = { x, y };
                if (b.roomIndex(pos) !== ROOM_NONE && team.every(t => chebyshev(t, pos) >= gap)) free.push(pos);
            }
        }
        if (free.length < b.foes.length) throw new Error(`${this.scenario.id}: no room for ${b.foes.length} foes ${gap} tiles off`);
        const draw = mulberry32((this.options.seed * 7919) | 0);
        return b.foes.map(() => free.splice(Math.floor(draw() * free.length), 1)[0]!);
    }

    private add(entity: DungeonEntity, side: Body['side']): DungeonEntity {
        this.bodies.push({ entity, side });
        this.grid.add(entity);
        this.pp.initEntity(entity.id, entity.moves);
        return entity;
    }

    /**
     * Play it out. `CombatResolver` writes a `console.debug` line for every
     * hit; a sweep is thousands of fights, and under vitest each line is
     * captured and shipped to the reporter, which nobody reads (`trace` is
     * the sim's own record of a run). They are muted for the fight, as the
     * Colosseum's specs and harness mute them, and the console is put back
     * before `run` returns: the loop is synchronous, so nothing else logs
     * in between.
     */
    run(): PartnerSimMetrics {
        const cap = this.scenario.turnCap ?? 60;
        const debug = console.debug;
        console.debug = () => undefined;
        try {
            while (this.turn < cap) {
                withGameplayRng(this.stream, () => this.playRound());
                const end = this.ended();
                if (end) {
                    this.m.outcome = end;
                    break;
                }
            }
        } finally {
            console.debug = debug;
        }
        this.m.turns = this.turn;
        this.m.meanDistance = this.distanceRounds ? this.distanceSum / this.distanceRounds : 0;
        return this.m;
    }

    private ended(): SimOutcome | null {
        if (this.leader.stats.hp <= 0) return 'leader-fainted';
        if (this.scenario.policy !== 'walk-away' && this.living('wild').length === 0) return 'cleared';
        const goal = this.board.goal;
        if (
            this.scenario.policy === 'walk-away' &&
            goal &&
            this.leader.position.x === goal.x &&
            this.leader.position.y === goal.y &&
            (this.partner.stats.hp <= 0 || chebyshev(this.partner.position, this.leader.position) <= 2) &&
            !this.living('wild').some(f => chebyshev(f.position, this.leader.position) <= 1 || chebyshev(f.position, this.partner.position) <= 1)
        ) {
            return 'escaped';
        }
        return null;
    }

    private living(side?: Body['side']): DungeonEntity[] {
        return this.bodies.filter(b => b.entity.stats.hp > 0 && (!side || b.side === side)).map(b => b.entity);
    }

    private livingAt(pos: GridPosition): DungeonEntity | undefined {
        const e = this.grid.getAt(pos);
        return e && e.stats.hp > 0 ? e : undefined;
    }

    private playRound(): void {
        this.turn++;
        this.vacated = null;
        this.traded.clear();
        this.playPhase([this.leader]);
        if (this.leader.stats.hp <= 0) return;
        // Sorted after the leader's step, as the engine's ally phase is.
        const partners = this.partner2 ? alliesFrontToBack([this.partner, this.partner2], this.leader.position) : [this.partner];
        this.playPhase([...partners, ...this.living('wild')]);
        if (this.leader.stats.hp <= 0) return;
        this.endRound();
    }

    private playPhase(order: readonly DungeonEntity[]): void {
        for (const entity of order) {
            if (entity.stats.hp <= 0 || !this.grid.isIndexed(entity) || this.traded.has(entity.id)) continue;
            // The team keeps walking with nothing left to fight (a walk-away); a foe stops with no one to fight.
            if (!entity.isPlayer && !entity.isAlly && this.living('team').length === 0) break;
            if (!this.status.canAct(entity)) {
                if (entity === this.partner) this.m.actions.none++;
                continue;
            }
            let action: SimAction = entity === this.leader
                ? this.leaderAction()
                : this.chargedRelease(entity) ?? EnemyAI.decide(entity, this.context, false);
            if (entity.isAlly && this.options.watch?.decided) action = this.options.watch.decided(entity, action);
            if (action.type === 'trade') this.trade(entity, action.withId);
            else this.act(entity, action);
            if (this.leader.stats.hp <= 0) return;
        }
    }

    /** Two teammates change places; the one traded with has had its turn. */
    private trade(entity: DungeonEntity, withId: string): void {
        const mate = this.bodies.find(b => b.entity.id === withId)?.entity;
        if (!mate || mate.stats.hp <= 0 || chebyshev(entity.position, mate.position) !== 1) return;
        this.options.trace?.(`t${this.turn} ${entity.id} trades places with ${mate.id}`);
        this.grid.swapEntities(entity, mate);
        this.traded.add(mate.id);
    }

    private endRound(): void {
        for (const body of this.bodies) {
            const e = body.entity;
            if (e.stats.hp <= 0) continue;
            const before = e.stats.hp;
            const { damage } = this.status.tick(e, k => this.log(k), {
                getEntitiesById: id => this.bodies.find(b => b.entity.id === id)?.entity,
                getRoomIndex: pos => this.board.roomIndex(pos),
            });
            if (damage > 0) e.stats.hp -= damage;
            this.countTaken(e, before);
        }
        this.sweep();
        if (this.leader.stats.hp > 0 && this.partner.stats.hp > 0) {
            const d = chebyshev(this.partner.position, this.leader.position);
            this.m.maxDistance = Math.max(this.m.maxDistance, d);
            this.distanceSum += d;
            this.distanceRounds++;
            if (d > 2) this.m.turnsFar++;
        }
    }

    private log(k: string | { key: string }): void {
        this.logKeys.push(typeof k === 'string' ? k : k.key);
    }

    private countTaken(e: DungeonEntity, before: number): void {
        const lost = Math.max(0, before - Math.max(0, e.stats.hp));
        if (e === this.partner) this.m.partnerDamageTaken += lost;
        else if (e === this.leader) this.m.leaderDamageTaken += lost;
    }

    // ─── The leader's script ───

    private leaderAction(): SimAction {
        const leader = this.leader;
        const charged = this.chargedRelease(leader);
        if (charged) return charged;
        const swing = this.leaderSwing();
        const policy = this.scenario.policy;
        if (policy === 'stand') return swing ?? { type: 'wait' };
        if (policy === 'walk-away') {
            const next = this.route[0];
            if (!next) return swing ?? { type: 'wait' };
            if (!this.canStep(leader, next)) return { type: 'wait' };
            this.route.shift();
            return this.stepTo(leader, next);
        }
        if (swing) return swing;
        const foes = this.living('wild');
        if (foes.length === 0) return { type: 'wait' };
        const nearFoe = (p: GridPosition) => foes.some(f => chebyshev(f.position, p) === 1 && movementCornersClear(p, f.position, q => !this.board.walkable(q)));
        const path = this.path(leader, leader.position, nearFoe, true);
        const next = path?.[0];
        if (next) return this.stepTo(leader, next);
        // Boxed in by his own team: he walks into the partner in the way.
        const through = this.partner2 ? this.path(leader, leader.position, nearFoe, true, true)?.[0] : undefined;
        const mate = through && this.livingAt(through);
        if (!mate) return { type: 'wait' };
        const from = { ...leader.position };
        this.vacated = from;
        extendLeaderRoute(this.leaderTrail, from);
        return { type: 'trade', withId: mate.id };
    }

    private stepTo(entity: DungeonEntity, to: GridPosition): EntityAction {
        return { type: 'move', direction: deltaToDir(to.x - entity.position.x, to.y - entity.position.y), targetPosition: { ...to } };
    }

    private canStep(entity: DungeonEntity, to: GridPosition): boolean {
        return this.board.walkable(to) && !this.livingAt(to) && movementCornersClear(entity.position, to, q => !this.board.walkable(q));
    }

    /**
     * The leader's shortest path (BFS, 8 ways, corners respected) from
     * `from` to the first tile `done` accepts, around revealed traps unless
     * it floats or there is no other way. `aroundBodies` treats living
     * bodies as walls, `throughTeam` all but his own partners. Null when
     * nothing is reachable.
     */
    private path(
        entity: DungeonEntity,
        from: GridPosition,
        done: (p: GridPosition) => boolean,
        aroundBodies: boolean,
        throughTeam = false,
    ): GridPosition[] | null {
        const floats = isAirborne(entity.stats.types, [entity.stats.ability]);
        const groundTrap = trapDef(this.trapType)?.ground === true;
        const avoidTraps = !(floats && groundTrap);
        const search = (avoid: boolean): GridPosition[] | null => {
            const prev = new Map<string, GridPosition | null>([[key(from), null]]);
            const queue = [from];
            while (queue.length) {
                const at = queue.shift()!;
                if (at !== from && done(at)) {
                    const out: GridPosition[] = [];
                    for (let p: GridPosition | null = at; p && key(p) !== key(from); p = prev.get(key(p)) ?? null) out.unshift(p);
                    return out;
                }
                for (const [, off] of DIRS) {
                    const n = { x: at.x + off.x, y: at.y + off.y };
                    if (prev.has(key(n)) || !this.board.walkable(n)) continue;
                    if (!movementCornersClear(at, n, q => !this.board.walkable(q))) continue;
                    const body = aroundBodies ? this.livingAt(n) : undefined;
                    if (body && body !== entity && !(throughTeam && body.isAlly)) continue;
                    if (avoid && this.trapAt.get(key(n))?.revealed) continue;
                    prev.set(key(n), at);
                    queue.push(n);
                }
            }
            return null;
        };
        if (done(from)) return [];
        return (avoidTraps ? search(true) : null) ?? search(false);
    }

    /** The leader's best swing at an adjacent foe, or null. */
    private leaderSwing(): EntityAction | null {
        const leader = this.leader;
        let best: { score: number; action: EntityAction } | null = null;
        for (const [dir, off] of DIRS) {
            const at = { x: leader.position.x + off.x, y: leader.position.y + off.y };
            const foe = this.livingAt(at);
            if (!foe || foe.isPlayer || foe.isAlly) continue;
            const cornersClear = movementCornersClear(leader.position, at, q => !this.board.walkable(q));
            for (const moveName of leader.moves) {
                if (!this.pp.canUseMove(leader.id, moveName)) continue;
                let move;
                try {
                    move = getPMDMove(moveName);
                } catch {
                    continue;
                }
                // A damaging move aimed at a foe (this engine gives Rage a self range).
                if (move.category === 'Status' || !(move.basePower > 0) || (move.target !== 'enemy' && move.target !== 'all')) continue;
                if (!cornersClear && !move.cutsCorners) continue;
                const stab = leader.stats.types.includes(move.type) ? 1.5 : 1;
                const eff = calcPMDTypeEffectiveness(move.type, foe.stats.types, GEN);
                const score = move.basePower * stab * eff * (move.accuracy > 0 ? move.accuracy / 100 : 1);
                if (!best || score > best.score) best = { score, action: { type: 'attack', moveName, direction: dir as Direction8 } };
            }
            // Nothing usable: the regular attack.
            if (cornersClear) best ??= { score: 0, action: { type: 'attack', direction: dir as Direction8 } };
        }
        return best?.action ?? null;
    }

    private chargedRelease(entity: DungeonEntity): EntityAction | null {
        const charging = entity.stats.charging;
        if (!charging) return null;
        entity.stats.charging = undefined;
        return { type: 'attack', moveName: charging.moveName, direction: charging.direction, chargedRelease: true };
    }

    // ─── Resolution ───

    private act(entity: DungeonEntity, action: EntityAction): void {
        const isPartner = entity === this.partner;
        const name = entity.speciesName;
        if (action.type === 'move' && action.targetPosition) {
            const from = { ...entity.position };
            const to = action.targetPosition;
            if (!this.canStep(entity, to) || !this.grid.moveEntity(entity, from, to)) {
                if (isPartner) this.m.actions.wait++;
                this.options.trace?.(`t${this.turn} ${name} blocked → ${key(to)}`);
                return;
            }
            if (action.direction) entity.direction = action.direction;
            if (entity === this.leader) {
                this.vacated = from;
                extendLeaderRoute(this.leaderTrail, from);
            }
            if (isPartner) this.m.actions.move++;
            this.options.trace?.(`t${this.turn} ${name} ${key(from)} → ${key(to)}`);
            if (entity.isPlayer || entity.isAlly) this.stepOnTrap(entity, to);
            return;
        }
        if (action.type !== 'attack') {
            if (isPartner) this.m.actions.wait++;
            return;
        }
        if (action.direction) entity.direction = action.direction;
        // No move named: for the team it is the typeless regular attack (no
        // PP, the engine's `performEntityAttack`); for a foe it is its first
        // slot, as the engine does for an enemy.
        const regular = !action.moveName && (entity.isPlayer || entity.isAlly);
        const moveName = regular ? undefined : (action.moveName ?? entity.moves[0] ?? 'Tackle');
        // Counted by the move that resolves; 'regular' is the regular attack or Struggle.
        const kind = isPartner ? moveKind(moveName) : 'none';
        if (kind === 'buff' && this.living('wild').some(f => chebyshev(f.position, entity.position) <= 1)) {
            this.m.buffsBesideFoe++;
        }
        const before = new Map(this.living().map(e => [e.id, e.stats.hp]));
        if (!action.chargedRelease && moveName) {
            if (!this.pp.hasAnyUsableMove(entity.id)) {
                this.struggle(entity, before);
                if (isPartner) this.m.actions.regular++;
                return;
            }
            if (!this.pp.canUseMove(entity.id, moveName)) {
                if (isPartner) this.m.actions.wait++;
                return;
            }
            if (!this.freePp.has(entity.id)) this.pp.deductPP(entity.id, moveName);
            if (isPartner) this.m.ppSpent++;
        }
        this.logKeys = [];
        const from = { ...entity.position };
        const results = CombatResolver.resolve(entity, { ...action, moveName }, this.context);
        const why = isPartner ? dudReason(kind, results, this.logKeys) : null;
        if (isPartner) {
            this.m.actions[kind]++;
            if (why) this.m.duds[why]++;
        }
        this.options.trace?.(`t${this.turn} ${name} ${moveName ?? 'regular attack'} ${action.direction ?? ''}${why ? ` (wasted: ${why})` : ''}: ` +
            this.bodies.filter(b => before.has(b.entity.id) && before.get(b.entity.id) !== b.entity.stats.hp)
                .map(b => `${b.entity.speciesName} ${before.get(b.entity.id)}→${b.entity.stats.hp}`).join(', '));
        this.options.watch?.struck?.(entity, from, before);
        this.settle(entity, before);
    }

    private struggle(entity: DungeonEntity, before: Map<string, number>): void {
        const off = DIRECTION_OFFSETS[entity.direction] ?? DIRECTION_OFFSETS.right;
        const target = this.livingAt({ x: entity.position.x + off.x, y: entity.position.y + off.y });
        if (target) target.stats.hp -= 1;
        this.settle(entity, before);
    }

    /** Count what an action did to every body, then take the fallen off. */
    private settle(actor: DungeonEntity, before: Map<string, number>): void {
        for (const b of this.bodies) {
            const was = before.get(b.entity.id);
            if (was === undefined) continue;
            this.countTaken(b.entity, was);
            if (actor === this.partner && b.side === 'wild') this.m.partnerDamageDealt += Math.max(0, was - Math.max(0, b.entity.stats.hp));
        }
        this.sweep();
    }

    private stepOnTrap(entity: DungeonEntity, pos: GridPosition): void {
        const trap = this.trapAt.get(key(pos));
        if (!trap) return;
        if (trapDef(this.trapType)?.ground === true && isAirborne(entity.stats.types, [entity.stats.ability])) return;
        trap.revealed = true;
        if (entity === this.partner) this.m.trapsSprung++;
        const before = entity.stats.hp;
        const result = this.traps.applyTrapEffect(this.trapType, entity, this.context);
        if (result.damage) entity.stats.hp -= result.damage;
        this.options.trace?.(`t${this.turn} ${entity.speciesName} sprang a ${this.trapType} trap`);
        this.countTaken(entity, before);
        this.sweep();
    }

    private sweep(): void {
        for (const b of this.bodies) {
            const e = b.entity;
            if (e.stats.hp > 0 || !this.grid.isIndexed(e)) continue;
            e.stats.hp = 0;
            this.grid.remove(e);
            this.pp.removeEntity(e.id);
            if (e === this.partner) this.m.partnerFainted = true;
            if (e === this.leader) this.m.leaderFainted = true;
        }
    }

    private buildContext(): TurnEngineContext {
        const byId = (id: string) => this.bodies.find(b => b.entity.id === id)?.entity;
        const walkable = (pos: GridPosition) => this.board.walkable(pos);
        return {
            // The foes are the control in a measurement of the PARTNER: the
            // tuned picker its before-and-after table was measured on, never
            // the wild draw (owner 2026-12-09), which would move both halves.
            // A scenario about the foes themselves asks for it (`wildDraw`).
            enemyMovePicker: this.scenario.wildDraw ? undefined : 'tuned',
            captureCombatEvent: () => undefined,
            getEntityAt: pos => this.livingAt(pos),
            canMoveTo: (_e, pos) => walkable(pos) && !this.livingAt(pos),
            isWalkable: walkable,
            hasTrapAt: pos => this.trapAt.has(key(pos)),
            hasRevealedTrapAt: pos => this.trapAt.get(key(pos))?.revealed === true,
            getTurnNumber: () => this.turn,
            getPhase: () => 'enemy',
            addMessage: k => this.log(k),
            removeEntity: () => undefined,
            canEntityUseMove: (id, move) =>
                this.pp.canUseMove(id, move) && !(id === this.partner.id && this.switchedOff.has(move)),
            isMoveSwitchedOff: (id, move) => id === this.partner.id && this.switchedOff.has(move),
            getAllyTactic: id => {
                const ally = byId(id);
                if (!ally?.isAlly) return undefined;
                return this.options.watch?.order?.(ally) ?? this.tactic;
            },
            leaderVacatedTile: () => this.vacated,
            leaderWalked: () => this.vacated !== null,
            leaderRoute: () => this.leaderTrail,
            getEntitiesById: id => byId(id),
            getRoomIndex: pos => this.board.roomIndex(pos),
            getDungeonLevel: () => this.scenario.dungeonLevel ?? 1,
            getWeather: () => null,
            getAllEnemies: () => this.living('wild'),
            getAllAllies: () => this.living('team').filter(e => !e.isPlayer),
            getAllCombatants: () => this.living(),
            getTeamLeader: () => this.leader,
            isXpDisabled: () => true,
            applyStatusToEntity: (target, status: StatusType, source, data) =>
                status === 'terrified' ? false : this.status.apply(target, status, k => this.log(k), source, data),
            notifyEntityDamaged: (target, moveType) => this.status.onDamaged(target, k => this.log(k), moveType),
            spendExtraPp: (entity, moveName, amount) => {
                for (let i = 0; i < amount; i++) if (!this.pp.deductPP(entity.id, moveName)) break;
            },
            movePpFraction: (entity, moveName) => {
                const slot = this.pp.getMoveSlotsForEntity(entity.id)?.find(s => s.name === moveName);
                return slot && slot.maxPp > 0 ? slot.currentPp / slot.maxPp : undefined;
            },
        };
    }
}

/** One scenario, one seed. */
export async function runPartnerScenario(scenario: PartnerScenario, options: PartnerSimOptions): Promise<PartnerSimMetrics> {
    return (await PartnerFightSim.create(scenario, options)).run();
}

// ─── Summaries ───

export interface PartnerSimSummary {
    scenario: string;
    tactic: AllyTactic;
    runs: number;
    outcomes: Record<SimOutcome, number>;
    /** Means per run. */
    turns: number;
    partnerDamageDealt: number;
    partnerDamageTaken: number;
    leaderDamageTaken: number;
    ppSpent: number;
    meanDistance: number;
    turnsFar: number;
    trapsSprung: number;
    /** Damage the partner dealt per partner turn, over every run. */
    damagePerPartnerTurn: number;
    /** Totals over every run. */
    buffsBesideFoe: number;
    /** Share of runs. */
    partnerFaintRate: number;
    leaderFaintRate: number;
    /** The worst run's max distance, and the mean of the per-run maxima. */
    maxDistance: number;
    meanMaxDistance: number;
    /** Totals over every run. */
    actions: Record<PartnerActionKind, number>;
    duds: Record<DudReason, number>;
}

export function summarize(runs: readonly PartnerSimMetrics[]): PartnerSimSummary {
    const n = Math.max(1, runs.length);
    const mean = (f: (m: PartnerSimMetrics) => number) => runs.reduce((s, m) => s + f(m), 0) / n;
    const outcomes: Record<SimOutcome, number> = { cleared: 0, escaped: 0, 'leader-fainted': 0, cap: 0 };
    const actions = emptyActions();
    const duds = emptyDuds();
    for (const m of runs) {
        outcomes[m.outcome]++;
        for (const k of Object.keys(actions) as PartnerActionKind[]) actions[k] += m.actions[k];
        for (const k of Object.keys(duds) as DudReason[]) duds[k] += m.duds[k];
    }
    return {
        scenario: runs[0]?.scenario ?? '',
        tactic: runs[0]?.tactic ?? 'together',
        runs: runs.length,
        outcomes,
        turns: mean(m => m.turns),
        partnerDamageDealt: mean(m => m.partnerDamageDealt),
        partnerDamageTaken: mean(m => m.partnerDamageTaken),
        leaderDamageTaken: mean(m => m.leaderDamageTaken),
        ppSpent: mean(m => m.ppSpent),
        meanDistance: mean(m => m.meanDistance),
        turnsFar: mean(m => m.turnsFar),
        trapsSprung: mean(m => m.trapsSprung),
        damagePerPartnerTurn: partnerTurns(runs) > 0
            ? runs.reduce((sum, m) => sum + m.partnerDamageDealt, 0) / partnerTurns(runs)
            : 0,
        buffsBesideFoe: runs.reduce((sum, m) => sum + m.buffsBesideFoe, 0),
        partnerFaintRate: mean(m => (m.partnerFainted ? 1 : 0)),
        leaderFaintRate: mean(m => (m.leaderFainted ? 1 : 0)),
        maxDistance: Math.max(0, ...runs.map(m => m.maxDistance)),
        meanMaxDistance: mean(m => m.maxDistance),
        actions,
        duds,
    };
}

/** Every partner turn over `runs`: each one counts exactly one action kind. */
function partnerTurns(runs: readonly PartnerSimMetrics[]): number {
    return runs.reduce((sum, m) => sum + Object.values(m.actions).reduce((a, b) => a + b, 0), 0);
}

/** One scenario over `seeds` seeds (1..seeds), summarized. */
export async function runPartnerSeeds(
    scenario: PartnerScenario,
    seeds: number,
    tactic?: AllyTactic,
): Promise<{ runs: PartnerSimMetrics[]; summary: PartnerSimSummary }> {
    const runs: PartnerSimMetrics[] = [];
    for (let seed = 1; seed <= seeds; seed++) runs.push(await runPartnerScenario(scenario, { seed, tactic }));
    return { runs, summary: summarize(runs) };
}

/** The report's table: one row per summary. */
export function formatPartnerTable(summaries: readonly PartnerSimSummary[]): string {
    const head = [
        'scenario', 'runs', 'cleared', 'escaped', 'leader down', 'cap', 'turns',
        'P dmg dealt', 'P dmg / P turn', 'P dmg taken', 'L dmg taken', 'P faint', 'L faint',
        'P actions (dmg/status/buff/heal/other/regular/move/wait/none)',
        'P duds (immune/missed/refused/already-up/no-target/no-effect)',
        'P buffs beside a foe (total)',
        'PP spent', 'max dist', 'mean max dist', 'mean dist', 'turns >2 away', 'traps sprung',
    ];
    const f1 = (x: number) => x.toFixed(1);
    const f2 = (x: number) => x.toFixed(2);
    const per = (x: number, n: number) => f1(x / Math.max(1, n));
    const lines = [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`];
    for (const s of summaries) {
        const a = s.actions;
        const d = s.duds;
        const row = [
            s.scenario, String(s.runs),
            String(s.outcomes.cleared), String(s.outcomes.escaped), String(s.outcomes['leader-fainted']), String(s.outcomes.cap),
            f1(s.turns), f1(s.partnerDamageDealt), f2(s.damagePerPartnerTurn), f1(s.partnerDamageTaken), f1(s.leaderDamageTaken),
            String(Math.round(s.partnerFaintRate * s.runs)), String(Math.round(s.leaderFaintRate * s.runs)),
            [a.damage, a.status, a.buff, a.heal, a['other-move'], a.regular, a.move, a.wait, a.none].map(x => per(x, s.runs)).join(' / '),
            [d.immune, d.missed, d['refused-status'], d['already-up'], d['no-target'], d['no-effect']].map(x => per(x, s.runs)).join(' / '),
            String(s.buffsBesideFoe),
            f1(s.ppSpent), String(s.maxDistance), f2(s.meanMaxDistance), f2(s.meanDistance), f1(s.turnsFar), f2(s.trapsSprung),
        ];
        lines.push(`| ${row.join(' | ')} |`);
    }
    return lines.join('\n');
}
