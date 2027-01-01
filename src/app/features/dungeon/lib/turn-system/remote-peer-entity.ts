import type { Direction8 } from '../../../../shared/types/grid';
import type { DungeonEntity, EntityAction, EntityStats, EntityStatus } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { createEntityStats, reformStats } from './entity-stats-factory';
import { applyIqStatTrades } from './iq-skills';
import { boundTeammateStats, boundedBonuses, type TeammateBody } from './boost-ceiling';
import { carriedForme } from './leader-switch';
import {
    battleFormeSpecies,
    clampMoveRank,
    isBattleFormeOf,
    megaFormeByDisplayName,
    megaFormeByName,
    moveRankKey,
} from '../../../../shared/lib/pokemon-data';
import { DEFAULT_PMD_STAT_STAGES } from '../../../../shared/lib/pokemon-data/pmd-types';
import type { CombatSheet } from '../../../multiplayer/lib/protocol';
import { resetTravelSpeed } from './travel-speed';
import { parsePresenceStatuses } from '../../../multiplayer/lib/party-status';
import { EXCLUSIVE_GRANT_STATS, type ExclusiveGrant } from '../exclusive/exclusive-bag-hook';
import { sameExclusiveItems } from '../exclusive/exclusive-grant';
import { endTypeShiftWithoutItem, shiftBodyType } from '../exclusive/exclusive-type-shift';
import { pokemonType } from '../../../../shared/config/type-labels.config';

/**
 * Sprite-less grid marker mirroring a remote teammate (doc 10 §2): it makes
 * peers *exist* in the local simulation — enemy AI can see, chase, and swing
 * at them, and local pathing treats their tile as occupied — while the
 * translucent ghost sprite stays the only visual. Real damage and faints
 * resolve on the owning client (the engine skips remote peers everywhere it
 * would grant XP, take a turn, or remove on hp<=0); local hits against the
 * mirror are cosmetic and presence re-clamps its HP every tick.
 */
export class RemotePeerEntity implements DungeonEntity {
    readonly isRemotePeer = true;
    readonly isPlayer = false;
    readonly pokemonId = '0000';
    /** Sparring team ids (doc 25 §4); both absent = co-op. See isAlly. */
    private sparTeam?: string;
    private localTeam?: string;

    /**
     * Which side of the local simulation this mirror stands on.
     *
     * Co-op keeps the old constant: no `teams` in the shared state means no
     * team labels reach here, so this reads `true` exactly as the literal
     * `readonly isAlly = true` did — nothing downstream (targeting, blast
     * counts, the friendly-fire confirm, XP, faction queries) changes by so
     * much as a branch. In a spar it becomes the real question: an opponent
     * is not an ally, so `isEnemy()` reports them hostile and every faction
     * rule in the engine points the right way without a second code path.
     *
     * Deriving it beats storing it because presence rewrites this mirror on
     * every tick — a stored flag would have to be re-set from the seat map
     * at each of those writes, and the one that got missed would be a
     * mirror that quietly went friendly mid-match.
     */
    get isAlly(): boolean {
        if (this.sparTeam === undefined || this.localTeam === undefined) return true;
        return this.sparTeam === this.localTeam;
    }

    /**
     * Point the mirror at its seat. Passing `undefined` for either side
     * (co-op, a spectator, a peer with no seat) returns it to ally.
     */
    setSparringTeams(peerTeam: string | undefined, localTeam: string | undefined): void {
        this.sparTeam = peerTeam;
        this.localTeam = localTeam;
    }
    readonly id: string;
    direction: Direction8 = 'down';
    stats: EntityStats;
    moves: string[] = [];
    /** Owner-reported statuses (presence `st`) — host combat reads these. */
    statuses: EntityStatus[] = [];
    /**
     * Owner-reported mega forme (undefined = base): presence `mega`, the
     * combat sheet, or the `megaEvolve` cue (`megaEvolveMirror`). A change
     * re-forms the body (`setMirrorMega`): presence restates the four battle
     * stats and HP, and the types, abilities and speed follow the forme.
     */
    megaForme?: string;
    /**
     * The forme a move put the owner's body in (Relic Song's
     * 'Meloetta-Pirouette', `DungeonEntity.formeSpecies`), absent for the
     * base forme. Its owner's to change: presence `fm` and the combat sheet
     * re-state it (`mirrorForme`), and the floor host re-forms the mirror
     * only while it resolves the owner's own strike (`reformMirror`). The
     * mirror's types follow it.
     */
    formeSpecies?: string;
    /** Owner mid-step right now (presence `mv`) — solid, not swappable. */
    midStep = false;
    /**
     * The owner's held item (target-side hooks read it): presence `hi` keeps
     * it from the first tick, and each `CombatSheet` re-states it.
     */
    heldItem?: string | null;
    /** The owner's move-link flags (doc 30 §1.6), from its `CombatSheet`. */
    moveLinks: boolean[] = [];
    /** The owner's PP after paying for the strike, by move (`CombatSheet.pp`). */
    movePp: Record<string, { current: number; max: number }> = {};
    /**
     * The owner's own move ranks as its last strike carried them
     * (`CombatSheet.moveRanks`, doc 87 §6), by `moveRankKey`: what the floor
     * host resolves its power and accuracy at. Absent is every move at rank 1.
     */
    moveRanks?: Readonly<Record<string, number>>;
    /**
     * The owner's team Belly as its last strike carried it (`CombatSheet.belly`):
     * what Belly Drum reads on the floor host. The owner keeps the real one.
     */
    belly?: number;

    constructor(
        readonly peerId: string,
        /** Rewritten only by `applyCombatSheet`, from the owner's own body. */
        public speciesName: string,
        level: number,
        public position: GridPosition,
    ) {
        this.id = `peer-${peerId}`;
        this.stats = createEntityStats(speciesName, Math.max(1, level));
    }

    async waitForAction(): Promise<EntityAction> {
        return { type: 'wait' };
    }

    async executeAction(): Promise<void> {
        /* the ghost sprite renders the peer; the mirror never animates */
    }

    /** Trump Card's read (`TurnEngineContext.movePpFraction`). */
    movePpFraction(moveName: string): number | undefined {
        const pp = this.movePp[moveName];
        return pp && pp.max > 0 ? pp.current / pp.max : undefined;
    }

    destroy(): void {
        /* no sprite resources */
    }
}

/** The owner-authoritative slice of presence a mirror is rebuilt from. */
export interface PeerMirrorPresence {
    hp: number;
    maxHp: number;
    level?: number;
    /** Live combat stats — see the note on applyPeerPresenceToMirror. */
    atk?: number;
    def?: number;
    spa?: number;
    spd?: number;
    /** Mega forme suffix ('' = base). */
    mega?: string;
    /** A move's forme species ('' = base; `PeerPresence.fm`). */
    fm?: string;
    /** Illusion's guise, a species ('' = none; `PeerPresence.il`). */
    il?: string;
    /** An ability swap's ability for the floor ('' = its own; `PeerPresence.ab`). */
    ab?: string;
    /** The type a bag item turned it into ('' = its own; `PeerPresence.ty`). */
    ty?: string;
    /** The held item's id ('' = none; `PeerPresence.hi`). */
    hi?: string;
    /** Comma-joined StatusType names ('' = none). */
    st?: string;
    /** Non-neutral stat stages, 'key:value' comma-joined ('' = none). */
    stg?: string;
    /** 1 while the owner is mid-step (the ghost walk flag, reused here). */
    mv?: number;
}

/**
 * A teammate's presence `st` as engine statuses.
 *
 * `turnsLeft: -1` is deliberate and is the two-clocks rule (doc 10 §2.1) in
 * one number: the OWNER ticks their own conditions and re-broadcasts the
 * survivors, so a remote copy must never count down — it would expire a burn
 * on our screen that the owner is still carrying. -1 means "as long as they
 * say so", and the next presence tick is the only thing that removes it.
 *
 * Exported because two readers need the same answer and they must not drift:
 * the grid mirror the host swings enemies at, and the status badges the party
 * SEES over a teammate's ghost. The tokens themselves are read by
 * `parsePresenceStatuses`, the party status screen's reader, so a token this
 * build has no status for (a newer peer's, or junk) is dropped here exactly
 * as it is there, instead of reaching combat as a `StatusType` it is not.
 */
export function peerPresenceStatuses(st: string | undefined): EntityStatus[] {
    return parsePresenceStatuses(st).map(type => ({ type, turnsLeft: -1 }));
}

/**
 * A teammate's presence `stg` as a `{ stat: stage }` map, 0–20 clamped and
 * dropping anything the sender named that this build has no stat for.
 *
 * Kept separate from the mirror write below so the badge row can read the
 * same numbers without an entity to fold them onto — a downed teammate, or
 * one waiting on the stairs, has no grid mirror at all but still has a ghost
 * with a row over its head.
 */
export function peerPresenceStatStages(stg: string | undefined): Record<string, number> {
    const stages: Record<string, number> = {};
    for (const entry of (stg ?? '').split(',').filter(Boolean)) {
        const [key, value] = entry.split(':');
        const stage = Number(value);
        if (key && Number.isFinite(stage)) stages[key] = Math.max(0, Math.min(20, stage));
    }
    return stages;
}

/**
 * Fold a teammate's presence onto their grid mirror (doc 10 §2.1 bucket 2).
 *
 * This is what the HOST's enemy AI swings at, so the mirror has to be the
 * teammate as they really are. It used to be a plain `createEntityStats
 * (species, joinLevel)` clone that only ever had its HP refreshed — meaning
 * every enemy hit on a teammate was computed as though their vitamins, held
 * band, IQ boosts, mega forme, and every level they'd gained since arriving
 * on the floor did not exist.
 *
 * Absent fields (an older peer build) leave the level-derived estimate alone,
 * so a mixed-version party degrades to the old behaviour instead of zeroing
 * someone's defence.
 *
 * The numbers are held to the limit on permanent boosts (`boost-ceiling.ts`),
 * so what an older game still counts past it does not count here.
 */
export function applyPeerPresenceToMirror(
    mirror: RemotePeerEntity,
    peer: PeerMirrorPresence,
): void {
    mirror.stats.hp = peer.hp;
    mirror.stats.maxHp = Math.max(1, peer.maxHp);
    if (peer.level !== undefined) mirror.stats.level = peer.level;
    if (peer.atk !== undefined && peer.atk > 0) mirror.stats.atk = peer.atk;
    if (peer.def !== undefined && peer.def > 0) mirror.stats.def = peer.def;
    if (peer.spa !== undefined && peer.spa > 0) mirror.stats.spAtk = peer.spa;
    if (peer.spd !== undefined && peer.spd > 0) mirror.stats.spDef = peer.spd;
    // The Mega forme. A change re-forms what presence does not carry (the
    // types, ability and speed), or the host's enemies kept hitting a Mega
    // Charizard X as Fire/Flying until its owner's next strike sent a sheet.
    // A late joiner's first sample, a floor's fresh mirror and a Mega that
    // ended all come through here.
    setMirrorMega(mirror, peer.mega ? peer.mega : undefined, peer);
    // A move's forme (Relic Song), or a held item's (doc 109): the four stats
    // above are already the forme's, and the types and abilities follow it.
    // Without the abilities the host's foes hit an Ogerpon that had just put
    // the Wellspring Mask on with no Water Absorb, until its owner's next
    // strike sent a sheet. Absent (an older peer) keeps the mirror's, as every
    // field here does.
    if (peer.fm !== undefined) {
        const forme = mirrorForme(mirror, peer.fm);
        if (forme !== mirror.formeSpecies) {
            const from = mirrorStatsSpecies(mirror);
            mirror.formeSpecies = forme;
            // Presence sends no speed: Complete Zygarde is slower than its own form.
            mirror.stats.speed = reformStats(mirror.stats, from, mirrorStatsSpecies(mirror)).speed;
            const rebuilt = createEntityStats(mirrorStatsSpecies(mirror), mirror.stats.level);
            mirror.stats.types = rebuilt.types;
            delete mirror.stats.typeShift;
            mirror.stats.traversal = rebuilt.traversal;
            mirror.stats.ability = rebuilt.ability;
            if (rebuilt.secondAbility !== undefined) mirror.stats.secondAbility = rebuilt.secondAbility;
            else delete mirror.stats.secondAbility;
        }
    }
    // Illusion (#6486, part 19): the guise the owner says its leader wears,
    // which names the mirror in this game's log (`who`). Nothing in the fight
    // reads it. Absent (an older peer) keeps the mirror's.
    if (peer.il !== undefined) mirror.stats.illusion = peer.il ? { species: peer.il, name: peer.il } : undefined;
    // An ability swap (#6486, part 17): the one ability the owner's body
    // holds for the floor, '' for its own. Absent (an older peer) keeps the
    // mirror's, as every field here does.
    if (peer.ab !== undefined) {
        if (peer.ab) mirror.stats.abilityOverride = peer.ab;
        else delete mirror.stats.abilityOverride;
    }
    // A type a bag item gave it (doc 88 §8 EX-6g), '' for its own, after the
    // forme's types above. Absent (an older peer) keeps the mirror's.
    if (peer.ty !== undefined) shiftBodyType(mirror.stats, pokemonType(peer.ty));
    // The held item (doc 06 §3.12): '' is nothing held. The enemy AI reads
    // it before the owner's first strike sends a combat sheet (Gaggle
    // Specs). Absent (an older peer) keeps the mirror's, as every field here
    // does.
    if (peer.hi !== undefined) mirror.heldItem = peer.hi || null;
    boundTeammateStats(teammateBody(mirror));
    // Mid-step makes the mirror solid for the leader's step (see the flag on
    // DungeonEntity). Absent (an older peer build) reads as standing, which
    // is the old swap-always behaviour, not a teammate nobody can pass.
    mirror.midStep = peer.mv === 1;

    // Statuses/stages: the host's combat resolution reads these, so a
    // Screech'd teammate really does take more damage on every screen
    mirror.statuses = peerPresenceStatuses(peer.st);
    const stages = mirror.stats.statStages as unknown as Record<string, number>;
    for (const [key, stage] of Object.entries(peerPresenceStatStages(peer.stg))) {
        if (key in stages) stages[key] = stage;
    }
}
/** The four battle stats presence may carry, by their presence keys. */
const PRESENCE_BATTLE_STATS = [
    ['atk', 'atk'],
    ['def', 'def'],
    ['spAtk', 'spa'],
    ['spDef', 'spd'],
] as const;

/**
 * Put the mirror in Mega forme `mega` (a suffix, undefined for the base),
 * re-forming its body the way the owner's own did (`reformStats`, as
 * `megaEvolveLeader` and `revertMegaBody` do): types, abilities, traversal
 * and speed always, and each battle stat `carried` does not state (presence
 * states all four, a sealed seat's presence none). HP and max HP are always
 * the sender's. No change, no work: a sheet's ability is never overwritten
 * by a presence tick that only restates the Mega.
 */
function setMirrorMega(
    mirror: RemotePeerEntity,
    mega: string | undefined,
    carried: Partial<Record<'atk' | 'def' | 'spa' | 'spd', number>> = {},
): boolean {
    if (mega === mirror.megaForme) return false;
    const from = mirrorStatsSpecies(mirror);
    mirror.megaForme = mega;
    const to = mirrorStatsSpecies(mirror);
    if (to === from) return true;
    const stats = mirror.stats;
    const reformed = reformStats(stats, from, to);
    for (const [key, field] of PRESENCE_BATTLE_STATS) {
        const sent = carried[field];
        if (sent === undefined || sent <= 0) stats[key] = reformed[key];
    }
    stats.speed = reformed.speed;
    stats.types = reformed.types;
    delete stats.typeShift;
    stats.ability = reformed.ability;
    if (reformed.secondAbility !== undefined) stats.secondAbility = reformed.secondAbility;
    else delete stats.secondAbility;
    stats.traversal = reformed.traversal;
    return true;
}

/**
 * A teammate's `megaEvolve` cue reached us (`DungeonScene.renderPeerCue`):
 * its mirror takes the Mega forme at once, HP and max HP included, IN
 * PLACE (the resolver may be watching this `stats` object). The cue is
 * ordered before the wait that spends the owner's turn, so the floor host's
 * enemies already hit the Mega in that round's enemy phase, not the base
 * body presence still described. The next presence sample restates the
 * owner's own numbers and finds the forme already set (`setMirrorMega`).
 * False when the cue names no Mega of the mirror's species, or it is one.
 */
export function megaEvolveMirror(mirror: RemotePeerEntity, displayName: string): boolean {
    const forme = megaFormeByDisplayName(mirror.speciesName, displayName);
    if (!forme || mirror.megaForme === forme.forme) return false;
    const stats = mirror.stats;
    const reformed = reformStats(stats, mirrorStatsSpecies(mirror), forme.megaSpecies);
    stats.maxHp = reformed.maxHp;
    stats.hp = reformed.hp;
    setMirrorMega(mirror, forme.forme);
    // Mega Zygarde left its Complete Forme for it, as the owner's own body did.
    mirror.formeSpecies = undefined;
    return true;
}

/**
 * What the party's bag gives a teammate's mirror (EX-1e, doc 88 §3 Co-op),
 * worked out by the turn engine's one hook from the owner's side
 * (`TurnEngine.syncExclusiveGrants`), kept as the mirror's
 * `stats.exclusiveGrant` RECORD only. The numbers are the owner's to apply
 * to its own body, and presence (`atk`/`def`/`spa`/`spd`, `maxHp`) and the
 * combat sheet carry them here already, so moving them again would count
 * the grant twice. What reads the record is a hit the floor host resolves:
 * the capped sheet's rebuild (`applyCombatSheet`), which builds the body
 * from its species and so has to add the bag's max HP back, and each
 * non-stat kind as it is wired. Returns whether the record changed.
 */
export function recordMirrorExclusiveGrant(mirror: RemotePeerEntity, grant: ExclusiveGrant): boolean {
    const kept: NonNullable<EntityStats['exclusiveGrant']> = {};
    for (const stat of EXCLUSIVE_GRANT_STATS) {
        if (grant[stat]) kept[stat] = grant[stat];
    }
    // The defensive kinds (EX-1c) and the weather kinds (EX-1d) go with the
    // numbers: `mechanicsOf` reads them off this record when the floor host
    // resolves a hit on the mirror, or the mirror's own second strike.
    const had = mirror.stats.exclusiveGrant;
    const mechanics = grant.mechanics ?? [];
    const sameMechanics = sameExclusiveItems(had?.mechanics ?? [], mechanics);
    if (mechanics.length > 0) kept.mechanics = sameMechanics ? had?.mechanics : mechanics;
    const next = Object.keys(kept).length > 0 ? kept : undefined;
    if (sameMechanics && EXCLUSIVE_GRANT_STATS.every(stat => (had?.[stat] ?? 0) === (next?.[stat] ?? 0))) return false;
    mirror.stats.exclusiveGrant = next;
    endTypeShiftWithoutItem(mirror.stats);
    return true;
}

/**
 * The forme a peer says its body is in (presence `fm`, `CombatSheet.
 * formeSpecies`), as the mirror keeps it: one of the mirror's own species'
 * formes the battle-formes table names, in the table's spelling, or
 * undefined for the base forme and for anything else.
 */
function mirrorForme(mirror: RemotePeerEntity, claimed: string | undefined): string | undefined {
    return carriedForme({ species: mirror.speciesName }, { formeSpecies: battleFormeSpecies(claimed) });
}

/** The mirror as the limit on permanent boosts reads it. */
function teammateBody(mirror: RemotePeerEntity): TeammateBody {
    return {
        species: mirror.speciesName,
        standsAs: mirrorStatsSpecies(mirror),
        heldItem: mirror.heldItem ?? null,
        stats: mirror.stats,
    };
}

/** The species the mirror's numbers and types are built from: its Mega's, its move forme's, or its own. */
function mirrorStatsSpecies(mirror: RemotePeerEntity): string {
    const mega = mirror.megaForme ? megaFormeByName(mirror.speciesName, mirror.megaForme) : undefined;
    return mega?.megaSpecies ?? mirror.formeSpecies ?? mirror.speciesName;
}

/**
 * The floor host resolving the owner's own strike switched the mirror's
 * forme (Relic Song, `resolvePartyStrike`), or its owner's `formeChange` cue
 * says it changed (a mask put on, `DungeonScene.renderPeerCue`), which comes
 * before the enemy phase of that round and before presence: the same body in `formeSpecies`
 * (`reformStats`, the engine's `changeForme` rule), changed IN PLACE, because
 * the resolver watches this very `stats` object's HP. HP keeps its share,
 * which for two formes of the same base HP (all a strike can switch today)
 * is the same number. False when it is not one
 * of the mirror's species' formes, or the mirror is already in it. Draws
 * nothing and logs nothing: the owner re-forms its own body from the
 * strike's `self.forme` and tells the party itself.
 */
export function reformMirror(mirror: RemotePeerEntity, formeSpecies: string): boolean {
    if (!isBattleFormeOf(mirror.speciesName, formeSpecies)) return false;
    const target = mirrorForme(mirror, formeSpecies);
    if (target === mirror.formeSpecies) return false;
    const stats = mirror.stats;
    const reformed = reformStats(stats, mirror.formeSpecies ?? mirror.speciesName, target ?? mirror.speciesName);
    stats.maxHp = reformed.maxHp;
    stats.hp = reformed.hp;
    stats.atk = reformed.atk;
    stats.def = reformed.def;
    stats.spAtk = reformed.spAtk;
    stats.spDef = reformed.spDef;
    stats.speed = reformed.speed;
    stats.types = reformed.types;
    delete stats.typeShift;
    stats.ability = reformed.ability;
    stats.secondAbility = reformed.secondAbility;
    stats.traversal = reformed.traversal;
    mirror.formeSpecies = target;
    return true;
}

/**
 * A sheet's `moveRanks` as the mirror's `moveRanks` record (doc 87 §6): each
 * slot's rank under its move's key, held to 1..5, and only the moves above
 * rank 1. Whole, like `formeSpecies`: no list (an older peer, or nothing
 * ranked) is every move at rank 1, so a mirror never keeps the ranks of a
 * strike before. Undefined when nothing ranks.
 */
function sheetMoveRanks(
    moves: readonly string[],
    ranks: readonly number[] | undefined,
): Record<string, number> | undefined {
    if (!ranks) return undefined;
    const record: Record<string, number> = {};
    moves.forEach((move, slot) => {
        const rank = clampMoveRank(ranks[slot]);
        if (rank > 1) record[moveRankKey(move)] = rank;
    });
    return Object.keys(record).length > 0 ? record : undefined;
}

/** What `applyCombatSheet` resolved the body's level to, and why. */
export interface CombatSheetFold {
    /** The level the host resolves at. */
    level: number;
    /** The level the sheet claimed (the mirror's own when it sent none). */
    sentLevel: number;
    /** The tightest cap in force: the body's own `levelCap`, the run's. */
    cap?: number;
    /** The sheet claimed more than the cap, and the cap won. Log it (doc 55 §4.7). */
    clamped: boolean;
}

/**
 * Fold a teammate's `CombatSheet` onto their grid mirror before the floor
 * host resolves their strike (doc 55 §4.3). The sheet is the attacker's body
 * as `combat-resolver.ts` and `pmd-damage.ts` read it, so after this the
 * host resolves with that body and not with presence's partial copy:
 *
 * - `level` and the four battle stats are what the damage calc rolls the
 *   attacker with (`attackerStats`, owner 2026-12-07), so the cap applies
 *   to them, and `speciesName` its types and abilities;
 * - `types` are rebuilt from the species, its mega forme or the forme a
 *   move put it in (`formeSpecies`, Relic Song's Pirouette), since Curse
 *   and the type-keyed IQ checks read them and no sheet carries them; a
 *   capped body's numbers are rebuilt in that forme too;
 * - the ability an ability swap left it holding (`abilityOverride`), whole
 *   like the forme: absent is its own abilities;
 * - the type a bag item turned it into (`typeShift`), whole the same way:
 *   absent is its own types;
 * - ability, held item, IQ skills, statuses, stages, combat bonuses, gender,
 *   travel speed, HP, the moveset and its links, the charge in progress,
 *   the Counter memory, IQ, Stockpile's stocks and the moves' PP (slot
 *   order, as `moves`) are taken as sent;
 * - the moves' ranks (doc 87 §6, slot order, as `moves`) become the
 *   mirror's `moveRanks`, which the strike's power and accuracy read.
 *
 * A field the sheet leaves out keeps whatever the mirror holds (the
 * contract's rule), except `statStages`, which is a whole map when present:
 * a stage it does not name is neutral, `formeSpecies`, whose absence is
 * the base forme, and `moveRanks`, whose absence is every move at rank 1.
 *
 * `runCap` is the run's one first-clear cap (doc 55 §4.7). A sheet level
 * above it, or above the body's own `levelCap`, resolves AT the cap, and the
 * six stats and max HP are then rebuilt at that level (keeping the HP
 * fraction) rather than trusted, because they were the uncapped body's: the
 * species at the cap, plus the body's flat bonuses and its stat trade, and
 * the bag's max HP from the mirror's record (`recordMirrorExclusiveGrant`).
 *
 * Capped or not, the body ends inside the limit on permanent boosts
 * (`boost-ceiling.ts`), whatever numbers and flat bonuses the sheet claims.
 */
export function applyCombatSheet(
    mirror: RemotePeerEntity,
    sheet: CombatSheet,
    runCap?: number,
): CombatSheetFold {
    const stats = mirror.stats;
    if (sheet.species) mirror.speciesName = sheet.species;
    if (sheet.megaForme !== undefined) mirror.megaForme = sheet.megaForme || undefined;
    // A move's forme, whole: a sheet without one is a body in its base
    // forme (`CombatSheet.formeSpecies`), never "keep the mirror's".
    mirror.formeSpecies = mirrorForme(mirror, sheet.formeSpecies);

    const sentLevel = sheet.level ?? stats.level;
    const caps = [sheet.levelCap, runCap].filter((cap): cap is number => cap !== undefined);
    const cap = caps.length > 0 ? Math.min(...caps) : undefined;
    const clamped = cap !== undefined && sentLevel > cap;
    const level = Math.max(1, clamped ? cap : sentLevel);
    stats.level = level;
    if (sheet.levelCap !== undefined || clamped) stats.levelCap = cap;

    // The body the species and forme (a Mega's, or a move's) say, at the
    // level it resolves at: the source of the types always, and of the
    // numbers when capped.
    const rebuilt = createEntityStats(mirrorStatsSpecies(mirror), level);
    stats.types = rebuilt.types;
    delete stats.typeShift;
    shiftBodyType(stats, pokemonType(sheet.typeShift));
    stats.traversal = rebuilt.traversal;

    const sentBonuses = sheet.combatBonuses && boundedBonuses(
        { ...teammateBody(mirror), heldItem: sheet.heldItem ?? mirror.heldItem ?? null },
        sheet.combatBonuses,
    );

    if (clamped) {
        const maxHp = sheet.maxHp ?? stats.maxHp;
        const fraction = maxHp > 0 ? (sheet.hp ?? stats.hp) / maxHp : 1;
        // The damage calc reads these four (owner 2026-12-07), so the body
        // at the cap keeps what it drank and holds (`combatBonuses`) and
        // its Aggressor / Defender trade, as the owner's own capped build
        // has them (to a point of rounding: that build trades before its
        // held item, the record does not say which bonus was which).
        const bonuses = sentBonuses ?? stats.combatBonuses ?? {};
        for (const key of ['atk', 'def', 'spAtk', 'spDef'] as const) {
            rebuilt[key] = Math.max(1, rebuilt[key] + (bonuses[key] ?? 0));
        }
        rebuilt.iqSkills = sheet.iqSkills ?? stats.iqSkills;
        if (rebuilt.iqSkills) applyIqStatTrades(rebuilt);
        // The bag's max HP (EX-1e): the four stats above already hold its
        // share through `combatBonuses`, max HP has no such record, so it
        // comes from the mirror's own (`recordMirrorExclusiveGrant`).
        rebuilt.maxHp += stats.exclusiveGrant?.maxHp ?? 0;
        stats.maxHp = rebuilt.maxHp;
        stats.hp = Math.round(rebuilt.maxHp * Math.max(0, Math.min(1, fraction)));
        stats.atk = rebuilt.atk;
        stats.def = rebuilt.def;
        stats.spAtk = rebuilt.spAtk;
        stats.spDef = rebuilt.spDef;
        stats.speed = rebuilt.speed;
    } else {
        if (sheet.maxHp !== undefined) stats.maxHp = Math.max(1, sheet.maxHp);
        if (sheet.hp !== undefined) stats.hp = Math.min(sheet.hp, stats.maxHp);
        if (sheet.atk !== undefined && sheet.atk > 0) stats.atk = sheet.atk;
        if (sheet.def !== undefined && sheet.def > 0) stats.def = sheet.def;
        if (sheet.spAtk !== undefined && sheet.spAtk > 0) stats.spAtk = sheet.spAtk;
        if (sheet.spDef !== undefined && sheet.spDef > 0) stats.spDef = sheet.spDef;
        if (sheet.speed !== undefined && sheet.speed > 0) stats.speed = sheet.speed;
    }

    if (sheet.ability !== undefined) {
        // The sheet names the body's abilities whole: no second one is none.
        stats.ability = sheet.ability;
        if (sheet.secondAbility !== undefined) stats.secondAbility = sheet.secondAbility;
        else delete stats.secondAbility;
    }
    // An ability swap's ability (#6486, part 17), whole like the forme: a
    // sheet without one is a body holding its own abilities.
    if (sheet.abilityOverride) stats.abilityOverride = sheet.abilityOverride;
    else delete stats.abilityOverride;
    if (sheet.heldItem !== undefined) mirror.heldItem = sheet.heldItem;
    if (sheet.iqSkills !== undefined) stats.iqSkills = [...sheet.iqSkills];
    // Same two-clocks rule as presence: the owner ticks its own conditions.
    if (sheet.statuses !== undefined) mirror.statuses = peerPresenceStatuses(sheet.statuses.join(','));
    if (sheet.statStages !== undefined) {
        const stages: Record<string, number> = { ...DEFAULT_PMD_STAT_STAGES };
        for (const [key, stage] of Object.entries(sheet.statStages)) {
            if (key in stages) stages[key] = Math.max(0, Math.min(20, stage));
        }
        stats.statStages = stages as unknown as typeof stats.statStages;
    }
    if (sentBonuses !== undefined) stats.combatBonuses = sentBonuses;
    boundTeammateStats(teammateBody(mirror));
    if (sheet.gender !== undefined) stats.gender = sheet.gender;
    if (sheet.belly !== undefined) mirror.belly = sheet.belly;
    // The owner runs the speed counters (`travel-speed.ts`) and the sheet
    // carries the level they add up to. A counter this mirror laid when the
    // host resolved a String Shot on it is the owner's to run, not ours.
    if (sheet.travelSpeed !== undefined) resetTravelSpeed(stats, sheet.travelSpeed);
    if (sheet.moves !== undefined) mirror.moves = [...sheet.moves];
    if (sheet.moveLinks !== undefined) mirror.moveLinks = [...sheet.moveLinks];
    if (sheet.charging !== undefined) {
        stats.charging = { moveName: sheet.charging, direction: mirror.direction };
    }
    if (sheet.lastDamageTaken !== undefined) stats.lastDamageTaken = { ...sheet.lastDamageTaken };
    if (sheet.iq !== undefined) stats.iq = sheet.iq;
    if (sheet.stockpile !== undefined) stats.stockpile = sheet.stockpile;
    // The owner's record of its last move, whole: the sheet carries the flag
    // only when it is set, so a sheet without it is a last move that worked.
    if (sheet.lastMoveFailed) stats.lastMoveFailed = true;
    else if (stats.lastMoveFailed !== undefined) stats.lastMoveFailed = undefined;
    // The owner's count of the hits it took this floor, whole, the same way:
    // a sheet without it is a body no hit has landed on.
    if (sheet.hitsTaken) stats.hitsTaken = sheet.hitsTaken;
    else if (stats.hitsTaken !== undefined) stats.hitsTaken = undefined;
    // The moves it has cast on this floor, whole, the same way.
    if (sheet.movesUsed) stats.movesUsed = [...sheet.movesUsed];
    else if (stats.movesUsed !== undefined) stats.movesUsed = undefined;
    if (sheet.pp !== undefined) {
        mirror.movePp = {};
        sheet.pp.forEach((pp, slot) => {
            const move = mirror.moves[slot];
            if (move) mirror.movePp[move] = { ...pp };
        });
    }
    mirror.moveRanks = sheetMoveRanks(mirror.moves, sheet.moveRanks);

    return { level, sentLevel, cap, clamped };
}
