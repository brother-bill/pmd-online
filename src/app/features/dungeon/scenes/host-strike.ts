import type { HostStrikeOutcome } from '../../multiplayer/lib/floor-host';
import type { HostStrikeDrop } from '../../multiplayer/lib/host-strike-drop';
import { sid } from '../../multiplayer/lib/mp-debug';
import type {
    CombatSheet,
    FloorIntent,
    GridPos,
    ResolvedStrike,
    StrikeRefusal,
} from '../../multiplayer/lib/protocol';
import { REGULAR_ATTACK_MOVE } from '../lib/turn-system/combat-resolver';
import { who } from '../lib/turn-system/log-ref';
import { isPayDay, payDayPile } from '../lib/turn-system/pay-day';
import type {
    DungeonEntity,
    EntityStats,
    EntityStatus,
    TurnEngineContext,
} from '../lib/turn-system/entity-types';
import { foeHurtByWatcher, resolvePartyStrike } from '../lib/turn-system/party-strike-resolver';
import {
    applyCombatSheet,
    type RemotePeerEntity,
} from '../lib/turn-system/remote-peer-entity';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data';
import { POKE_MONEY_ITEM_ID } from '../../../shared/config/item-registry';
import { logLine, type LogLine } from '../../../shared/lib/log-line/log-line';

export type StrikeIntent = Extract<FloorIntent, { kind: 'strike' }>;

/** What the floor host's scene lends a teammate's strike (doc 55 §4.3). */
export interface HostedStrikeWorld {
    /** The host's engine: every strike on this floor resolves in it. */
    engine: TurnEngineContext;
    /** This floor's seed — the root of every per-action sub-stream. */
    floorSeed: number;
    /** Our own peer id, so a hit on our leader names us. */
    localPeerId: string;
    /** The run's one first-clear cap (doc 55 §4.7); undefined when uncapped. */
    runCap: number | undefined;
    /** The attacker's host-ordered tile (`FloorSyncService.peerSharedPos`). */
    sharedPos(peerId: string): GridPos | null;
    /**
     * The attacker's mirror, standing on `at`. Built from the sheet when
     * presence has not built one yet, and off the board when another body
     * holds that tile; undefined for a species this build does not know.
     */
    mirrorAt(peerId: string, at: GridPos, sheet: CombatSheet): RemotePeerEntity | undefined;
    /**
     * The sheet the attacker may fold. On an arena that is the sheet sealed
     * to its seat's declaration (doc 62 §10.6 lane 6, `sealCombatSheet`),
     * and null for a seat the start froze no fighter for, which refuses the
     * strike. Absent, or off an arena: the sheet as sent.
     */
    sealSheet?(peerId: string, sheet: CombatSheet): CombatSheet | null;
    /**
     * Every OTHER player-side body on this screen — our leader, the other
     * teammates' mirrors. Each is its owner's (doc 10 §2 owner authority), so
     * the resolution may not write them; a hit on one reaches its owner on
     * the event instead.
     */
    bystanders(peerId: string): DungeonEntity[];
    /** One line on the mp event log. */
    note(message: string): void;
    /**
     * What a teammate's Pay Day KO needs from the host's floor (#7339's
     * party half). Absent, nothing drops (a spar, a spec about the rest).
     */
    payDay?: HostedPayDay;
    /** What a teammate's strike does to the items wild Pokémon hold. Absent, nothing moves. */
    heldItems?: HostedHeldItems;
}

/** The host's floor, lent to the items a teammate's strike takes, knocks loose or lets fall. */
export interface HostedHeldItems {
    /** What the strike itself moved (`TurnEngine.takeHostedItems`). */
    moved(): { drops: HostStrikeDrop[]; fed: string[] };
    /** What a wild it felled was still holding (`TurnEngine.dropCarriedForPeer`). */
    fallen(enemyId: string): (HostStrikeDrop & { line: LogLine }) | null;
}

/**
 * The host's floor, lent to a teammate's Pay Day KO. The host's own KOs
 * drop through `TurnEngine.dropPayDayMoney` and never come here.
 */
export interface HostedPayDay {
    /** An enemy still on the board at any HP (`TurnEngine.findEnemyBody`). */
    body(enemyId: string): DungeonEntity | undefined;
    /** One of the floor's ordinary Poké piles (`DungeonStateManager.rollMoneyPile`). */
    rollPile(): number;
    /**
     * Lay the pile on our own board, on `at` or the nearest free tile
     * (`TurnEngine.layHostedItem`, which does not report it as a drop): the
     * tile it landed on, or null when none was free.
     */
    lay(itemKey: string, at: GridPos, count: number): GridPos | null;
}

/**
 * FLOOR HOST: one teammate's `strike`, resolved on our engine (doc 55 §4.3).
 *
 * Fold the strike's sheet (sealed first on an arena, `sealSheet`) onto the
 * attacker's mirror, clamped to the run's cap (a clamp is logged: one level
 * reaches the calc, whatever the client believed), stand it on its ordered
 * tile, and run `resolvePartyStrike` on its own sub-stream. Enemy copies
 * take the outcome for real — they are the host's. A teammate's body, ours
 * included, does not: it is put back as it was, and its owner applies the
 * hit from `strikeResolved`.
 *
 * Refused as `'sheet'`: a species this build does not know, an arena seat
 * with no frozen fighter, or an attacker the floor has on no tile to
 * strike from.
 */
export function resolveHostedStrike(
    world: HostedStrikeWorld,
    peerId: string,
    seq: number,
    intent: StrikeIntent,
): HostStrikeOutcome | StrikeRefusal {
    const sheet = world.sealSheet ? world.sealSheet(peerId, intent.sheet) : intent.sheet;
    if (!sheet) return 'sheet';
    if (sheet.species !== undefined && !getPMDSpecies(sheet.species)) return 'sheet';
    const at = world.sharedPos(peerId);
    if (!at) return 'sheet';
    const mirror = world.mirrorAt(peerId, at, sheet);
    if (!mirror) return 'sheet';

    const fold = applyCombatSheet(mirror, sheet, world.runCap);
    // A raise on the owner's game this turn (doc 83 §3.11): the stages came
    // with the sheet, and the record of when goes on the host's engine.
    if (sheet.statsRose) world.engine.noteStatsRose?.(mirror);
    if (fold.clamped) {
        world.note(
            `strike #${seq} from ${sid(peerId)}: Lv ${fold.sentLevel} resolved at the cap, Lv ${fold.level}`,
        );
    }
    const restore = holdBodies(world.bystanders(peerId).filter(body => body !== mirror));
    // Which of its moves hurt a foe, for the attacker to earn its own rank
    // points from (doc 87 §6). Nobody's points are earned here.
    const foeHurtBy = foeHurtByWatcher();
    const felledBy = felledByWatcher();
    let resolution: ReturnType<typeof resolvePartyStrike>;
    try {
        resolution = resolvePartyStrike(
            world.engine,
            mirror,
            intent,
            { floorSeed: world.floorSeed, seq },
            {
                localPeerId: world.localPeerId,
                onSwing: (moveName, strike) => {
                    foeHurtBy.watch(moveName, strike);
                    felledBy.watch(moveName, strike);
                },
            },
        );
    } finally {
        restore();
    }
    for (const owed of resolution.extraPp) {
        // Not on the wire yet: the attacker's own PP tracker spends it (ticket 7).
        world.note(`strike #${seq} from ${sid(peerId)}: owes ${owed.amount} more PP of ${owed.moveName}`);
    }
    const drops = world.payDay
        ? payDayDrops(world.payDay, resolution.defeats, felledBy.moves, resolution.log)
        : [];
    const held = world.heldItems?.moved();
    drops.push(...(held?.drops ?? []));
    for (const enemyId of world.heldItems ? new Set(resolution.defeats) : []) {
        const fell = world.heldItems?.fallen(enemyId);
        if (!fell) continue;
        const { line, ...drop } = fell;
        drops.push(drop);
        resolution.log.push(line);
    }
    return {
        moveName: intent.moveName ?? REGULAR_ATTACK_MOVE,
        // Struggle goes as the regular attack, but is a move for EXP.
        regular: intent.moveName === undefined && intent.struggle !== true,
        direction: resolution.direction,
        at: { ...at },
        spd: intent.spd,
        strikes: resolution.strikes,
        self: resolution.self,
        log: resolution.log,
        defeats: resolution.defeats,
        ...(resolution.uncredited ? { uncredited: resolution.uncredited } : {}),
        hitDelayMs: intent.hitDelayMs,
        animMs: intent.animMs,
        ...(resolution.swapWith !== undefined ? { swapWith: resolution.swapWith } : {}),
        ...(foeHurtBy.moves.length > 0 ? { foeHurtBy: [...foeHurtBy.moves] } : {}),
        ...(drops.length > 0 ? { drops } : {}),
        ...(held?.fed.length ? { fed: held.fed } : {}),
    };
}

/**
 * The move whose own swing knocked out each enemy, by enemy id (the first
 * swing that did, undefined for the regular attack). A linked chain's swing
 * names its own link, so a chain that only HEADS with Pay Day pays for the
 * KOs Pay Day landed and no others, which is `TurnEngine`'s killing-move
 * rule for the host's own KOs.
 */
function felledByWatcher(): {
    watch: (moveName: string | undefined, strike: ResolvedStrike) => void;
    readonly moves: ReadonlyMap<string, string | undefined>;
} {
    const moves = new Map<string, string | undefined>();
    return {
        moves,
        watch: (moveName, strike) => {
            for (const hit of strike.hits) {
                if (!hit.fainted || !hit.targetEnemyId || moves.has(hit.targetEnemyId)) continue;
                moves.set(hit.targetEnemyId, moveName);
            }
        },
    };
}

/**
 * Pay Day in a party (#7339's party half): each wild a teammate's Pay Day
 * knocked out drops one of the floor's Poké piles where it fell, by the
 * rules of the host's own KO (`TurnEngine.dropPayDayMoney`): never a boss,
 * never the regular attack, one pile held to `itemStackCap`
 * (`payDayPile`). Each is laid on the host's board here and comes back as
 * a `drops` entry, which `FloorHost.resolvedStrike` orders as the host's own
 * `itemDropped` so every other screen, the killer's included, shows it.
 * Its line joins the strike's log, which every screen prints.
 */
function payDayDrops(
    floor: HostedPayDay,
    defeats: readonly string[],
    felledBy: ReadonlyMap<string, string | undefined>,
    log: LogLine[],
): HostStrikeDrop[] {
    const drops: HostStrikeDrop[] = [];
    const paid = new Set<string>();
    for (const enemyId of defeats) {
        if (paid.has(enemyId) || !isPayDay(felledBy.get(enemyId))) continue;
        paid.add(enemyId);
        const enemy = floor.body(enemyId);
        if (!enemy || enemy.isBoss || enemy.isPlayer || enemy.isAlly) continue;
        const count = payDayPile(() => floor.rollPile());
        const at = floor.lay(POKE_MONEY_ITEM_ID, { ...enemy.position }, count);
        if (!at) continue;
        drops.push({ at: { x: at.x, y: at.y }, itemKey: POKE_MONEY_ITEM_ID, count });
        log.push(logLine('dungeon.log.item.pay-day-dropped', { name: who(enemy), amount: count }));
    }
    return drops;
}

/** The parts of a body a strike can write, kept to be put back. */
interface HeldBody {
    stats: EntityStats;
    hp: number;
    xp: number | undefined;
    statStages: EntityStats['statStages'];
    travelSpeed: number;
    travelSpeedChanges: EntityStats['travelSpeedChanges'];
    travelSpeedBase: EntityStats['travelSpeedBase'];
    lastDamageTaken: EntityStats['lastDamageTaken'];
    hitsTaken: EntityStats['hitsTaken'];
    types: EntityStats['types'];
    typeShift: EntityStats['typeShift'];
    stockpile: EntityStats['stockpile'];
    grudge: EntityStats['grudge'];
    entity: DungeonEntity;
    statuses: EntityStatus[] | undefined;
}

/** Remember `bodies` as they are now; the returned call puts them back. */
function holdBodies(bodies: readonly DungeonEntity[]): () => void {
    const held: HeldBody[] = bodies.map(entity => ({
        entity,
        stats: entity.stats,
        hp: entity.stats.hp,
        xp: entity.stats.xp,
        statStages: { ...entity.stats.statStages },
        travelSpeed: entity.stats.travelSpeed,
        travelSpeedChanges: entity.stats.travelSpeedChanges?.map(change => ({ ...change })),
        travelSpeedBase: entity.stats.travelSpeedBase,
        lastDamageTaken: entity.stats.lastDamageTaken
            ? { ...entity.stats.lastDamageTaken }
            : undefined,
        hitsTaken: entity.stats.hitsTaken,
        types: entity.stats.types,
        typeShift: entity.stats.typeShift,
        stockpile: entity.stats.stockpile,
        grudge: entity.stats.grudge,
        statuses: entity.statuses?.map(status => ({ ...status })),
    }));
    return () => {
        for (const body of held) {
            body.stats.hp = body.hp;
            body.stats.xp = body.xp;
            body.stats.statStages = body.statStages;
            body.stats.travelSpeed = body.travelSpeed;
            body.stats.travelSpeedChanges = body.travelSpeedChanges;
            body.stats.travelSpeedBase = body.travelSpeedBase;
            body.stats.lastDamageTaken = body.lastDamageTaken;
            body.stats.hitsTaken = body.hitsTaken;
            body.stats.types = body.types;
            body.stats.typeShift = body.typeShift;
            body.stats.stockpile = body.stockpile;
            body.stats.grudge = body.grudge;
            body.entity.statuses = body.statuses;
        }
    };
}
