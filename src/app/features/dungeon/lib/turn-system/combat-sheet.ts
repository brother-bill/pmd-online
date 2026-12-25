import { IQ_SKILLS, isStoringMove } from '../../../../shared/lib/pokemon-data';
import type { CombatSheet } from '../../../multiplayer/lib/protocol';
import type { DungeonEntity } from './entity-types';
import { bodyMoveRank } from './body-move-ranks';
import { active } from './iq-skills';

/** What the body itself does not carry, which a `strike` still owes the host. */
export interface CombatSheetExtras {
    /** The leader's link flags (`TurnEngine.getMoveLinks`), slot by slot. */
    moveLinks?: readonly boolean[];
    /**
     * The two-turn move this strike releases. The engine's `chargedRelease`
     * clears `stats.charging` before the action reaches the wire, so the
     * caller names the release here rather than the sheet reading nothing.
     */
    charging?: string;
    /** The moves' PP after this strike paid (`PPTracker`), slot by slot. */
    movePp?: readonly { currentPp: number; maxPp: number }[];
    /** The team's Belly (the store's, not the body's): Belly Drum reads it. */
    belly?: number;
    /**
     * One of the body's stats rose this turn, on its owner's game
     * (`TurnEngine.statsRoseThisTurn`): a foe's Alluring Voice or Burning
     * Jealousy on the host reads it (doc 83 §3.11).
     */
    statsRose?: boolean;
}

/**
 * The attacker's body as the floor host's resolver reads it (doc 55 §4.2):
 * the `sheet` a non-host's `strike` carries, which `applyCombatSheet` folds
 * onto its mirror on the host. Everything the damage calc, the accuracy roll,
 * the secondaries and the linked chain read is here, and only that.
 *
 * Fields the parse would refuse are left out rather than sent: an empty mega
 * forme, no held item, a stat of zero. A left-out field keeps whatever the
 * host's mirror holds, which is the contract's rule.
 */
export function combatSheetOf(entity: DungeonEntity, extras: CombatSheetExtras = {}): CombatSheet {
    const stats = entity.stats;
    const sheet: CombatSheet = {
        species: entity.speciesName,
        level: stats.level,
        hp: Math.max(0, Math.round(stats.hp)),
        maxHp: Math.max(1, Math.round(stats.maxHp)),
        iqSkills: IQ_SKILLS.filter(skill => active(entity, skill.name)).map(skill => skill.name),
        statuses: (entity.statuses ?? []).map(status => status.type),
        statStages: { ...(stats.statStages as unknown as Record<string, number>) },
        travelSpeed: stats.travelSpeed ?? 1,
        moves: [...entity.moves],
        moveLinks: [...(extras.moveLinks ?? [])],
    };
    for (const key of ['atk', 'def', 'spAtk', 'spDef', 'speed'] as const) {
        const value = Math.round(stats[key]);
        if (value > 0) sheet[key] = value;
    }
    if (entity.megaForme) sheet.megaForme = entity.megaForme;
    // A move's forme (Relic Song's Pirouette): the stats above are already
    // its numbers, and the host types the mirror by it. None = the base.
    if (entity.formeSpecies) sheet.formeSpecies = entity.formeSpecies;
    if (stats.levelCap !== undefined) sheet.levelCap = stats.levelCap;
    if (stats.ability) sheet.ability = stats.ability;
    if (stats.ability && stats.secondAbility) sheet.secondAbility = stats.secondAbility;
    // An ability swap's ability for the floor (#6486, part 17); none = its own.
    if (stats.abilityOverride) sheet.abilityOverride = stats.abilityOverride;
    // The type AI Brooch gave it (doc 88 §8 EX-6g); none = its own types.
    if (stats.typeShift) sheet.typeShift = stats.typeShift.to;
    if (entity.heldItem) sheet.heldItem = entity.heldItem;
    if (stats.combatBonuses) sheet.combatBonuses = { ...stats.combatBonuses };
    if (stats.gender) sheet.gender = stats.gender;
    const charging = extras.charging ?? stats.charging?.moveName;
    if (charging) sheet.charging = charging;
    if (stats.lastDamageTaken) {
        // Bide's store goes to the host with the release that spends it, and
        // with nothing else (see `CombatSheet.lastDamageTaken`).
        const { bide, ...memory } = stats.lastDamageTaken;
        sheet.lastDamageTaken = isStoringMove(charging) && bide ? { ...memory, bide } : memory;
    }
    if (stats.iq !== undefined) sheet.iq = stats.iq;
    if (stats.stockpile) sheet.stockpile = stats.stockpile;
    if (stats.lastMoveFailed) sheet.lastMoveFailed = true;
    if (stats.hitsTaken) sheet.hitsTaken = stats.hitsTaken;
    // Only the moves it still knows: those are all Last Resort asks about.
    const movesUsed = entity.moves.filter(move => stats.movesUsed?.includes(move));
    if (movesUsed.length > 0) sheet.movesUsed = movesUsed;
    if (extras.statsRose) sheet.statsRose = true;
    if (extras.belly !== undefined) sheet.belly = Math.max(0, Math.round(extras.belly));
    if (extras.movePp) sheet.pp = extras.movePp.map(slot => ({ current: slot.currentPp, max: slot.maxPp }));
    // The body's own move ranks, slot for slot (doc 87 §6), and only when one
    // stands above rank 1: a sheet without them is every move at rank 1.
    const moveRanks = entity.moves.map(move => bodyMoveRank(entity, move));
    if (moveRanks.some(rank => rank > 1)) sheet.moveRanks = moveRanks;
    return sheet;
}
