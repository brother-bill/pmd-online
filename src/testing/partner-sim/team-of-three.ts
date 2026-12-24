/**
 * A team of three on the partner fight sim (`partner-fight-sim.ts`): how a
 * physical partner does beside a special one, and what stops each of them.
 *
 * The report is `docs/audit/partner-physical-special.md`; `pnpm
 * sim:team-of-three` prints its tables. Everybody on the team is a level 20
 * Mew (every base stat 100), so two partners differ in their one move and in
 * nothing else. The three moves are Psychic, 80 power, 100 accuracy, with no
 * side effect on these boards and no PP spent here, which splits what a
 * player calls "physical" and "special" into its two halves:
 *
 * - `physical` Psyblade: Attack, the tile in front;
 * - `special-front` Expanding Force: Sp. Atk, the tile in front;
 * - `special-line` Hyperspace Hole: Sp. Atk, a line of ten tiles.
 *
 * `physical` against `special-front` is the category alone, and
 * `special-front` against `special-line` the reach alone.
 *
 * The rules in `RULES` are tried out HERE, on top of the shipped AI. The
 * game has none of them but `shipped` and `go-after-foes` (an order the
 * player can give).
 */
import { BALANCE } from '../../app/shared/config/balance.config';
import { allyDamageOptions } from '../../app/features/dungeon/lib/turn-system/ally-move-scoring';
import { DungeonPathfinder } from '../../app/features/dungeon/lib/turn-system/dungeon-pathfinder';
import { areHostile } from '../../app/features/dungeon/lib/turn-system/entity-queries';
import type { AllyTactic } from '../../app/features/dungeon/lib/turn-system/ally-tactics';
import type { DungeonEntity, TurnEngineContext } from '../../app/features/dungeon/lib/turn-system/entity-types';
import { getDefaultMoveset } from '../../app/features/dungeon/lib/turn-system/entity-stats-factory';
import { movementCornersClear } from '../../app/features/dungeon/lib/turn-system/movement-corners';
import { ALL_OFFSETS, chebyshev } from '../../app/shared/lib/grid/grid-util';
import { ITEM_REGISTRY } from '../../app/shared/config/item-registry';
import { getPMDMove, MOVE_RANGE_TILES, pmdGenerations } from '../../app/shared/lib/pokemon-data';
import type { GridPosition } from '../../app/shared/types/grid';
import {
    runPartnerScenario,
    type FightView,
    type FightWatcher,
    type PartnerScenario,
    type SimAction,
    type SimBodySpec,
} from './partner-fight-sim';

// ─── Who fights ───

export type Kit = 'physical' | 'special-front' | 'special-line';

export const KIT_MOVES: Readonly<Record<Kit, string>> = {
    physical: 'Psyblade',
    'special-front': 'Expanding Force',
    'special-line': 'Hyperspace Hole',
};

const mew = (move: string): SimBodySpec => ({ species: 'Mew', level: 20, moves: [move], freePp: true });
const LEADER = mew(KIT_MOVES.physical);

/**
 * Def = Sp. Def (60), so neither category has the softer target, and neither
 * move has a side effect. Six levels up, so a foe takes three or four hits.
 */
const melee: SimBodySpec = { species: 'Spinda', level: 26, moves: ['Vise Grip'], freePp: true };
const sniper: SimBodySpec = { species: 'Spinda', level: 26, moves: ['Shock Wave'], freePp: true };

/** The two partners, front one first. The mixed team is played both ways round. */
export const TEAMS: readonly (readonly [Kit, Kit])[] = [
    ['physical', 'physical'],
    ['special-front', 'special-front'],
    ['special-line', 'special-line'],
    ['physical', 'special-line'],
    ['special-line', 'physical'],
];

// ─── Where ───

type Place = Omit<PartnerScenario, 'leader' | 'partner' | 'partner2'>;

const CORRIDOR = [
    '######################',
    '#....#################',
    '#....#################',
    '#...QP@......1..2....#',
    '#....#################',
    '#....#################',
    '######################',
];
const ROOM = [
    '################',
    '#..............#',
    '#.........1....#',
    '#..Q...........#',
    '#...@......2...#',
    '#..P...........#',
    '#.........3....#',
    '#..............#',
    '################',
];
const shared = { wildDraw: true, dungeonLevel: 20, turnCap: 60 } as const;

export const PLACES: readonly Place[] = [
    {
        ...shared,
        id: 'corridor, melee foes',
        title: 'the team in file in a corridor, two melee foes ahead; the leader fights',
        board: CORRIDOR,
        foes: [melee, melee],
        policy: 'fight',
    },
    {
        ...shared,
        id: 'corridor, snipers',
        title: 'the same corridor, two foes with a line move ahead',
        board: CORRIDOR,
        foes: [sniper, sniper],
        policy: 'fight',
    },
    {
        ...shared,
        id: 'corridor mouth',
        title: 'the team comes out of a corridor into a room with two snipers and a melee foe, placed by seed',
        board: [
            '#################',
            '######..........#',
            '######....1.....#',
            '#..QP@....2.....#',
            '######....3.....#',
            '######..........#',
            '#################',
        ],
        foes: [sniper, sniper, melee],
        scatterFoes: 4,
        policy: 'fight',
    },
    {
        ...shared,
        id: 'room, melee foes',
        title: 'an open room, three melee foes placed by seed',
        board: ROOM,
        foes: [melee, melee, melee],
        scatterFoes: 4,
        policy: 'fight',
    },
    {
        ...shared,
        id: 'room, snipers',
        title: 'the same room, two snipers and a melee foe placed by seed',
        board: ROOM,
        foes: [sniper, sniper, melee],
        scatterFoes: 4,
        policy: 'fight',
    },
    {
        ...shared,
        id: 'room, leader waits',
        title: 'the same room and foes; the leader holds his tile and swings only at what comes to him',
        board: ROOM,
        foes: [sniper, sniper, melee],
        scatterFoes: 4,
        policy: 'stand',
    },
    {
        ...shared,
        id: 'room, leader walks on',
        title: 'the same room and foes; the leader walks across it to the far side',
        board: ROOM.map((row, y) => (y === 4 ? '#...@......2..>#' : row)),
        foes: [sniper, sniper, melee],
        scatterFoes: 4,
        policy: 'walk-away',
    },
];

// ─── What is tried ───

/**
 * - `shipped`: the game today, under its default order ("Let's go together").
 * - `go-after-foes`: the game today, both partners under that order.
 * - `gap-prober`: a partner's line move passes teammates, as Gap Prober makes
 *   it do in Explorers of Sky. Played through Slip Scarf's shipped effect,
 *   which is the same rule (`allyPassThrough`).
 * - `shoot-back`: a partner whose move reaches, from the tile it stands on, a
 *   foe that has hit the team from range uses it, whoever that foe stands
 *   beside. It takes no step for it.
 * - `shoot-standing`: the same at any foe in reach, on a round the leader did
 *   not step.
 * - `close-in`: with nothing to fight beside it or the leader, a partner that
 *   sees a foe that has hit the team from range acts as under "Go after
 *   foes" while it is inside the leash, so it walks up to it too.
 * - `trade-places`: a partner with nothing to hit because a teammate is in
 *   the way trades tiles with its fellow partner, when both then have
 *   something to hit.
 * - `gap-prober + standing`, `gap-prober + trade`: two of them together.
 * - `line-4`: every line move, the foes' too, reaches 4 tiles, not 10.
 */
export const RULES = [
    'shipped', 'go-after-foes', 'gap-prober', 'shoot-back', 'shoot-standing', 'close-in',
    'trade-places', 'gap-prober + standing', 'gap-prober + trade', 'line-4',
] as const;
export type Rule = (typeof RULES)[number];

// ─── What is counted ───

/**
 * One partner turn with a foe in sight:
 * - `attacked`;
 * - `blocked`: a foe stands beside it or the leader (what "Let's go
 *   together" may fight) and only teammates are in the way: its move would
 *   reach if they were not standing there, or they hold every tile it could
 *   step to and strike from, or there is no way round them to one;
 * - `held`: its move reaches a foe from where it stands, and the order says
 *   to leave that foe alone;
 * - `walked` / `stood`: a foe it may fight is there, nothing it has reaches
 *   it and there is a way to it: it took a step, or it did not;
 * - `away`: every foe in sight is neither in reach nor one it may fight.
 */
export type TurnKind = 'attacked' | 'blocked' | 'held' | 'walked' | 'stood' | 'away';
export const TURN_KINDS: readonly TurnKind[] = ['attacked', 'blocked', 'held', 'walked', 'stood', 'away'];
const noTurns = (): Record<TurnKind, number> => ({ attacked: 0, blocked: 0, held: 0, walked: 0, stood: 0, away: 0 });

export interface PartnerTally {
    kit: Kit;
    dealt: number;
    /** Share of everything the team dealt, 0 to 1. */
    share: number;
    turns: Record<TurnKind, number>;
    /** Damage from a foe more than a tile away, as a share of its max HP: before its own first hit, and in all. */
    rangedBeforeHit: number;
    ranged: number;
    /** The round of its first hit, or null when it never landed one. */
    firstHit: number | null;
    fainted: boolean;
}

export interface TeamTally {
    outcome: string;
    rounds: number;
    /** HP the whole team lost, in bodies (3 is everybody). */
    lost: number;
    /** The part of it that came from more than a tile away, before the team's first hit and in all. */
    rangedBeforeHit: number;
    ranged: number;
    faints: number;
    /** Turns the partners spent trading places. */
    trades: number;
    partners: PartnerTally[];
}

const SIGHT = BALANCE.roomSight;

/** The bag item whose shipped effect is the rule `gap-prober` tries. */
const PASSES_TEAM = Object.keys(ITEM_REGISTRY).find(id => ITEM_REGISTRY[id]?.exclusive?.effect.kind === 'allyPassThrough');

class TeamWatcher implements FightWatcher {
    readonly tallies = new Map<string, PartnerTally>();
    lost = 0;
    ranged = 0;
    rangedBeforeHit = 0;
    /** Turns spent trading places. */
    trades = 0;
    private dealtByTeam = 0;
    private view!: FightView;
    private lifted!: TurnEngineContext;
    /** Foes that have hit the team from more than a tile away. */
    private readonly snipers = new Set<string>();
    private readonly passes: boolean;

    constructor(
        private readonly kits: readonly [Kit, Kit],
        private readonly rule: Rule,
    ) {
        this.passes = rule.startsWith('gap-prober');
    }

    start(view: FightView): void {
        this.view = view;
        this.lifted = { ...view.context, getEntityAt: pos => this.unlessTeam(view.context.getEntityAt(pos)) };
        view.partners.forEach((p, slot) => {
            this.tallies.set(p.id, {
                kit: this.kits[slot]!,
                dealt: 0,
                share: 0,
                turns: noTurns(),
                rangedBeforeHit: 0,
                ranged: 0,
                firstHit: null,
                fainted: false,
            });
            if (this.passes) p.stats.exclusiveGrant = { ...p.stats.exclusiveGrant, mechanics: [PASSES_TEAM!] };
        });
        if (this.passes && !PASSES_TEAM) throw new Error('no item steps a line past teammates any more');
    }

    private unlessTeam(body: DungeonEntity | undefined): DungeonEntity | undefined {
        return body && (body.isAlly || body.isPlayer) ? undefined : body;
    }

    private readonly wall = (pos: GridPosition) => !this.view.board.walkable(pos);

    private beside(a: GridPosition, b: GridPosition): boolean {
        return chebyshev(a, b) === 1 && movementCornersClear(a, b, this.wall);
    }

    private foes(): DungeonEntity[] {
        return this.view.context.getAllEnemies?.() ?? [];
    }

    private inSight(entity: DungeonEntity): DungeonEntity[] {
        return this.foes().filter(
            f =>
                chebyshev(entity.position, f.position) <= SIGHT &&
                DungeonPathfinder.hasLineOfSight(entity.position, f.position, this.view.board.walkable),
        );
    }

    /** The foes "Let's go together" lets this partner fight. */
    private mayFight(entity: DungeonEntity, foe: DungeonEntity): boolean {
        return this.beside(entity.position, foe.position) || this.beside(this.view.leader.position, foe.position);
    }

    private canHit(entity: DungeonEntity, context: TurnEngineContext, engages?: (foe: DungeonEntity) => boolean): boolean {
        return allyDamageOptions(entity, context, () => false, engages).length > 0;
    }

    /** Is a teammate all that keeps this partner from striking a foe it may fight? */
    private blocked(entity: DungeonEntity): boolean {
        const engages = (foe: DungeonEntity) => this.mayFight(entity, foe);
        if (this.canHit(entity, this.lifted, engages)) return true;
        const { context, board } = this.view;
        let taken = false;
        for (const off of ALL_OFFSETS) {
            const pos = { x: entity.position.x + off.x, y: entity.position.y + off.y };
            if (!board.walkable(pos) || !movementCornersClear(entity.position, pos, this.wall)) continue;
            if (!this.foes().some(f => engages(f) && this.beside(pos, f.position))) continue;
            const body = context.getEntityAt(pos);
            if (!body) return false;
            if (body.isAlly || body.isPlayer) taken = true;
        }
        return taken || (!this.wayTo(entity, engages, false) && this.wayTo(entity, engages, true));
    }

    /** Is there a walk to a tile it could strike such a foe from, around everybody or (`throughTeam`) around the foes alone? */
    private wayTo(entity: DungeonEntity, engages: (foe: DungeonEntity) => boolean, throughTeam: boolean): boolean {
        const { context, board } = this.view;
        const targets = this.foes().filter(engages);
        const seen = new Set([`${entity.position.x},${entity.position.y}`]);
        const queue = [entity.position];
        for (let at = queue.shift(); at; at = queue.shift()) {
            const here = at;
            if (targets.some(f => this.beside(here, f.position))) return true;
            for (const off of ALL_OFFSETS) {
                const pos = { x: here.x + off.x, y: here.y + off.y };
                const key = `${pos.x},${pos.y}`;
                if (seen.has(key) || !board.walkable(pos) || !movementCornersClear(here, pos, this.wall)) continue;
                const body = context.getEntityAt(pos);
                if (body && !(throughTeam && (body.isAlly || body.isPlayer))) continue;
                seen.add(key);
                queue.push(pos);
            }
        }
        return false;
    }

    private classify(entity: DungeonEntity, action: SimAction): TurnKind {
        if (action.type === 'attack') return 'attacked';
        const near = this.foes().some(f => this.mayFight(entity, f));
        const engages = (foe: DungeonEntity) => this.mayFight(entity, foe);
        if (near && !this.canHit(entity, this.view.context, engages) && this.blocked(entity)) return 'blocked';
        if (this.canHit(entity, this.view.context)) return 'held';
        if (!near) return 'away';
        return action.type === 'move' ? 'walked' : 'stood';
    }

    order(entity: DungeonEntity): AllyTactic | undefined {
        const { leader, context } = this.view;
        const shotBy = (foe: DungeonEntity) => this.snipers.has(foe.id);
        switch (this.rule) {
            case 'go-after-foes':
                return 'go-after-foes';
            // "Wait there" is the order that fires at whatever its moves reach and never steps.
            case 'shoot-back':
                return this.free(entity) && this.canHit(entity, context, shotBy) ? 'wait-there' : undefined;
            case 'shoot-standing':
            case 'gap-prober + standing':
                return this.free(entity) && !context.leaderVacatedTile?.() && this.canHit(entity, context) ? 'wait-there' : undefined;
            case 'close-in':
                return this.free(entity) &&
                    chebyshev(entity.position, leader.position) < BALANCE.allyLeashTiles &&
                    this.inSight(entity).some(shotBy)
                    ? 'go-after-foes'
                    : undefined;
            default:
                return undefined;
        }
    }

    /** Has this partner no foe that "Let's go together" has it fight already? */
    private free(entity: DungeonEntity): boolean {
        return !this.canHit(entity, this.view.context, foe => this.mayFight(entity, foe)) &&
            (this.rule !== 'close-in' || !this.foes().some(f => this.mayFight(entity, f)));
    }

    decided(entity: DungeonEntity, action: SimAction): SimAction {
        const played = this.rule === 'trade-places' || this.rule === 'gap-prober + trade' ? this.tradeInstead(entity, action) : action;
        if (this.inSight(entity).length > 0) this.tallies.get(entity.id)!.turns[this.classify(entity, played)]++;
        return played;
    }

    private tradeInstead(entity: DungeonEntity, action: SimAction): SimAction {
        if (action.type === 'attack' || this.classify(entity, action) !== 'blocked') return action;
        const mate = this.view.partners.find(p => p !== entity && p.stats.hp > 0);
        if (!mate || !this.beside(entity.position, mate.position)) return action;
        // Would each of them have something to hit from the other's tile?
        const [mine, his] = [entity.position, mate.position];
        const at = (body: DungeonEntity, pos: GridPosition) => {
            const was = body.position;
            body.position = pos;
            try {
                return this.canHit(body, swapped, foe => this.mayFight(body, foe));
            } finally {
                body.position = was;
            }
        };
        const context = this.view.context;
        const swapped: TurnEngineContext = {
            ...context,
            getEntityAt: pos => {
                const body = context.getEntityAt(pos);
                return body === entity ? mate : body === mate ? entity : body;
            },
        };
        if (!at(entity, his) || !at(mate, mine)) return action;
        this.trades++;
        return { type: 'trade', withId: mate.id };
    }

    struck(attacker: DungeonEntity, from: GridPosition, before: ReadonlyMap<string, number>): void {
        const { leader, partners, turn } = this.view;
        for (const foe of this.everyFoe(before)) {
            const took = (before.get(foe.id) ?? 0) - Math.max(0, foe.stats.hp);
            if (took <= 0 || !areHostile(attacker, foe)) continue;
            this.dealtByTeam += took;
            const mine = this.tallies.get(attacker.id);
            if (!mine) continue;
            mine.dealt += took;
            mine.firstHit ??= turn();
        }
        for (const body of [leader, ...partners]) {
            const took = (before.get(body.id) ?? 0) - Math.max(0, body.stats.hp);
            if (took <= 0 || !areHostile(attacker, body)) continue;
            const share = took / body.stats.maxHp;
            this.lost += share;
            if (chebyshev(from, body.position) <= 1) continue;
            this.snipers.add(attacker.id);
            this.ranged += share;
            if (this.dealtByTeam === 0) this.rangedBeforeHit += share;
            const his = this.tallies.get(body.id);
            if (!his) continue;
            his.ranged += share;
            if (his.firstHit === null) his.rangedBeforeHit += share;
        }
    }

    /** The foes standing before the strike, the one it just felled among them. */
    private everyFoe(before: ReadonlyMap<string, number>): DungeonEntity[] {
        return [...before.keys()]
            .map(id => this.view.context.getEntitiesById?.(id))
            .filter((e): e is DungeonEntity => !!e && !e.isAlly && !e.isPlayer);
    }

    finish(): PartnerTally[] {
        for (const p of this.view.partners) {
            const t = this.tallies.get(p.id)!;
            t.share = this.dealtByTeam > 0 ? t.dealt / this.dealtByTeam : 0;
            t.fainted = p.stats.hp <= 0;
        }
        return [...this.tallies.values()];
    }

    leaderDown(): boolean {
        return this.view.leader.stats.hp <= 0;
    }
}

/** One fight: a place, two partners, a seed, a rule. */
export async function runTeamOfThree(
    place: Place,
    kits: readonly [Kit, Kit],
    seed: number,
    rule: Rule = 'shipped',
    trace?: (line: string) => void,
): Promise<TeamTally> {
    const watch = new TeamWatcher(kits, rule);
    const tiles = MOVE_RANGE_TILES as { 'front-10': number };
    const shipped = tiles['front-10'];
    if (rule === 'line-4') tiles['front-10'] = 4;
    try {
        const m = await runPartnerScenario(scenarioFor(place, kits), { seed, watch, trace });
        const partners = watch.finish();
        return {
            outcome: m.outcome,
            rounds: m.turns,
            lost: watch.lost,
            rangedBeforeHit: watch.rangedBeforeHit,
            ranged: watch.ranged,
            trades: watch.trades,
            faints: partners.filter(p => p.fainted).length + (watch.leaderDown() ? 1 : 0),
            partners,
        };
    } finally {
        tiles['front-10'] = shipped;
    }
}

/** One scenario object per place and team: the sim keeps its setup by object. */
const SCENARIOS = new Map<string, PartnerScenario>();

function scenarioFor(place: Place, kits: readonly [Kit, Kit]): PartnerScenario {
    const key = `${place.id}|${kits.join('|')}`;
    let scenario = SCENARIOS.get(key);
    if (!scenario) {
        scenario = { ...place, leader: LEADER, partner: mew(KIT_MOVES[kits[0]]), partner2: mew(KIT_MOVES[kits[1]]) };
        SCENARIOS.set(key, scenario);
    }
    return scenario;
}

// ─── Who has a line to fire ───

export interface LineCarriers {
    level: number;
    /** Species whose better attack this is, and how many of them know a line move by then. */
    physical: { of: number; carry: number };
    special: { of: number; carry: number };
}

/** Of every species at `level` with its default moves, who carries a damaging line move. */
export async function lineCarriers(level: number): Promise<LineCarriers> {
    const out: LineCarriers = { level, physical: { of: 0, carry: 0 }, special: { of: 0, carry: 0 } };
    for (const species of pmdGenerations.get(9).species) {
        if (species.forme || species.baseStats.atk === species.baseStats.spa) continue;
        const side = out[species.baseStats.atk > species.baseStats.spa ? 'physical' : 'special'];
        side.of++;
        const moves = await getDefaultMoveset(species.name, level);
        if (moves.some(isDamagingLine)) side.carry++;
    }
    return out;
}

function isDamagingLine(name: string): boolean {
    const move = getPMDMove(name);
    return move.category !== 'Status' && (move.range === 'front-10' || move.range === 'front-10-piercing');
}

// ─── Summaries ───

export interface KitSummary {
    kit: Kit;
    /** Partner-fights. */
    n: number;
    share: number;
    /** Share of its turns with a foe in sight, by kind. */
    turns: Record<TurnKind, number>;
    /** Turns with a foe in sight, a fight. */
    foeTurns: number;
    /** Percent of max HP. */
    rangedBeforeHit: number;
    ranged: number;
    /** Mean round of the first hit, over the fights that had one. */
    firstHit: number;
    /** Share of fights without one. */
    neverHit: number;
    faintRate: number;
}

export function summarizeKit(kit: Kit, all: readonly PartnerTally[]): KitSummary {
    const rows = all.filter(t => t.kit === kit);
    const n = Math.max(1, rows.length);
    const mean = (f: (t: PartnerTally) => number) => rows.reduce((s, t) => s + f(t), 0) / n;
    const total = rows.reduce((s, t) => s + TURN_KINDS.reduce((a, k) => a + t.turns[k], 0), 0);
    const hits = rows.filter(t => t.firstHit !== null);
    return {
        kit,
        n: rows.length,
        share: mean(t => t.share),
        turns: Object.fromEntries(
            TURN_KINDS.map(k => [k, rows.reduce((s, t) => s + t.turns[k], 0) / Math.max(1, total)]),
        ) as Record<TurnKind, number>,
        foeTurns: total / n,
        rangedBeforeHit: mean(t => t.rangedBeforeHit),
        ranged: mean(t => t.ranged),
        firstHit: hits.reduce((s, t) => s + t.firstHit!, 0) / Math.max(1, hits.length),
        neverHit: 1 - hits.length / n,
        faintRate: mean(t => (t.fainted ? 1 : 0)),
    };
}
