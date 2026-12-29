import { getItemDef } from '../../../../shared/config/item-registry';
import { countedBoost } from '../../../../shared/lib/permanent-boosts/boost-limits';
import { heldBonuses } from './held-item-gate';
import { speciesHoldsIllusion } from './illusion';
import {
    battleFormeSpecies,
    entryFormeSpecies,
    heldFormeSpecies,
    isAbilityFormeOf,
    isBattleFormeOf,
    megaEligibility,
    megaFormeByName,
} from '../../../../shared/lib/pokemon-data';
import type { SealDeclaration } from '../../../multiplayer/lib/dojo-seal';
import type { CombatSheet } from '../../../multiplayer/lib/protocol';
import type { EntityStats } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { addCombatBonus, createRosterStats } from './entity-stats-factory';
import { RemotePeerEntity, type PeerMirrorPresence } from './remote-peer-entity';

/**
 * The frozen arena (doc 62 §10.6 lane 6): a seated peer's fighter, built
 * from the declaration its seal verified, and every later word about that
 * fighter (presence, a combat sheet) folded no higher than it.
 *
 * The declaration is the Pokémon the start froze (`DojoSessionService.
 * frozenFighters`), so on a sparring floor:
 *
 * - species is the declared species, whatever presence or a sheet names;
 * - the forme is base, or the one mega the declared held stone (or, for
 *   Rayquaza, a declared move) reaches, or the forme a declared move
 *   switches the declared species into (Meloetta's Pirouette, by Relic
 *   Song), or the one the declared item gives (Origin Dialga's, doc 109),
 *   never one it does not;
 * - level is `min(attested level, cap)`, the cap being the ruleset's level
 *   sync (and any run cap) the scene passes in;
 * - moves are a subset of the declared four, in the order sent;
 * - each flat bonus is at most the declared vitamins plus the declared held
 *   item's, and each raw stat and max HP at most the declared body's.
 *
 * Lower is always allowed: a sheet below the declaration is the fighter
 * having a bad turn, not a lie. HP, statuses and stages stay the owner's
 * (doc 10 §2.1), and damage stays attacker-computed. A sealed fighter says
 * which Pokémon may be fought and how strong it may be, not what happened
 * in the fight.
 *
 * Pure: no Angular, no scene. Co-op and solo floors never come here.
 */

type FlatBonusKey = 'atk' | 'def' | 'spAtk' | 'spDef';
const FLAT_BONUS_KEYS: readonly FlatBonusKey[] = ['atk', 'def', 'spAtk', 'spDef'];
const RAW_STAT_KEYS = ['atk', 'def', 'spAtk', 'spDef', 'speed'] as const;

/** The level the declared Pokémon fights at: its attested level, at most `cap`. */
export function sealedLevel(decl: SealDeclaration, cap?: number): number {
    return Math.max(1, cap === undefined ? decl.mirror.level : Math.min(decl.mirror.level, cap));
}

/**
 * The forme a sealed fighter may wear: `claimed` if the declaration can
 * reach it, otherwise base (`''`). A Mega's suffix ('Mega-Y') is reached
 * through `megaEligibility` over the declared species, held item and moves;
 * a move's forme species ('Meloetta-Pirouette') when the declared species
 * has it and the declared moves hold the move that switches it
 * (`entryFormeSpecies`: Relic Song), returned in the table's spelling. An
 * ability's forme ('Wishiwashi-School', #6486 part 18) when the declared
 * species is the one it belongs to: every body of it holds the ability.
 */
export function sealedForme(decl: SealDeclaration, claimed: string | undefined): string {
    if (!claimed) return '';
    const reachable = megaEligibility(decl.species, decl.mirror.heldItem, decl.mirror.moves);
    if (reachable?.forme === claimed) return claimed;
    // What the declared item gives by itself (Origin Dialga, doc 109).
    const heldForme = heldFormeSpecies(decl.species, decl.mirror.heldItem);
    if (heldForme && battleFormeSpecies(claimed) === heldForme) return heldForme;
    if (isAbilityFormeOf(decl.species, claimed)) return battleFormeSpecies(claimed) ?? '';
    const moveForme = entryFormeSpecies({ species: decl.species, moves: decl.mirror.moves, forme: claimed });
    return moveForme !== decl.species ? moveForme : '';
}

/** `sealedForme` for a field that carries only a Mega's suffix (presence `mega`, `megaForme`). */
function sealedMega(decl: SealDeclaration, claimed: string | undefined): string {
    const forme = sealedForme(decl, claimed);
    return forme && megaFormeByName(decl.species, forme) ? forme : '';
}

/** `sealedForme` for a field that carries only a move's forme (presence `fm`, `formeSpecies`). */
function sealedMoveForme(decl: SealDeclaration, claimed: string | undefined): string {
    const forme = sealedForme(decl, claimed);
    return forme && isBattleFormeOf(decl.species, forme) ? forme : '';
}

/** Each flat bonus's ceiling: the declared vitamins that count (`countedBoost`) plus the declared held item's. */
export function sealedBonusCeiling(decl: SealDeclaration): Record<FlatBonusKey, number> {
    const held = getItemDef(decl.mirror.heldItem ?? '')?.held;
    const boosts = decl.mirror.statBoosts;
    return {
        atk: countedBoost(decl.species, 'atk', boosts.atk) + (held?.atk ?? 0),
        def: countedBoost(decl.species, 'def', boosts.def) + (held?.def ?? 0),
        spAtk: countedBoost(decl.species, 'spAtk', boosts.spAtk) + (held?.spAtk ?? 0),
        spDef: countedBoost(decl.species, 'spDef', boosts.spDef) + (held?.spDef ?? 0),
    };
}

/**
 * The declared body at its sealed level, in `forme` (a Mega's suffix or a
 * move's forme species, as `sealedForme` returns it): the roster build every
 * entrant gets (`createRosterStats`, vitamins included) plus the declared
 * held item's bonuses, which is how the scene builds its own leader. A
 * capped copy banks no XP (`entrantFromSyncRow`).
 */
export function sealedStats(decl: SealDeclaration, cap?: number, forme = ''): EntityStats {
    const level = sealedLevel(decl, cap);
    const mega = forme ? megaFormeByName(decl.species, forme) : undefined;
    const moveForme = forme && isBattleFormeOf(decl.species, forme) ? forme : undefined;
    const stats = createRosterStats(
        {
            species: decl.species,
            dexNo: decl.dexNo,
            level,
            xp: level < decl.mirror.level ? 0 : decl.mirror.xp,
            iq: decl.mirror.iq,
            statBoosts: decl.mirror.statBoosts,
        },
        mega?.megaSpecies ?? moveForme ?? decl.species,
    );
    const held = heldBonuses({ heldItem: decl.mirror.heldItem, stats });
    for (const key of FLAT_BONUS_KEYS) {
        const amount = held?.[key] ?? 0;
        stats[key] += amount;
        addCombatBonus(stats, key, amount);
    }
    return stats;
}

/**
 * A seated peer's fighter, from its declaration alone: the declared species
 * at its sealed level, the declared moves and held item, the declared body.
 * Presence and sheets fold onto it afterwards, through the two seals below.
 */
export function buildSealedFighter(
    peerId: string,
    decl: SealDeclaration,
    cap: number | undefined,
    at: GridPosition,
): RemotePeerEntity {
    const fighter = new RemotePeerEntity(peerId, decl.species, sealedLevel(decl, cap), { ...at });
    fighter.stats = sealedStats(decl, cap);
    fighter.moves = [...decl.mirror.moves];
    fighter.heldItem = decl.mirror.heldItem;
    return fighter;
}

/**
 * Presence, folded no higher than the declaration (`applyPeerPresenceToMirror`
 * takes the result). Level and max HP are clamped, the forme pinned, and the
 * raw stats dropped so the declared body's stand: presence is an unsigned
 * 100ms sample, and the seat's seal is the only word on what it fields.
 */
export function sealPresence<P extends PeerMirrorPresence>(
    peer: P,
    decl: SealDeclaration,
    cap?: number,
): P {
    const mega = sealedMega(decl, peer.mega);
    const moveForme = sealedMoveForme(decl, peer.fm);
    const ceiling = sealedStats(decl, cap, mega || moveForme);
    const level = sealedLevel(decl, cap);
    const maxHp = Math.max(1, Math.min(peer.maxHp, ceiling.maxHp));
    const sealed: P = {
        ...peer,
        hp: Math.min(peer.hp, maxHp),
        maxHp,
        level: Math.min(peer.level ?? level, level),
        mega,
        ...(peer.fm !== undefined ? { fm: moveForme } : {}),
        // Illusion (#6486, part 19): a guise only a seat whose declared
        // species holds Illusion can wear, so every seat's screen draws and
        // names it the same; any other seat's claim reads as none.
        ...(peer.il !== undefined ? { il: speciesHoldsIllusion(decl.species) ? peer.il : '' } : {}),
        // A spar has no bag (doc 88 §3), so no item of it changed a type.
        ...(peer.ty !== undefined ? { ty: '' } : {}),
        // The held item: the declared one or none. A seat can lose what it
        // declared (Knock Off, a throw), never field one it did not.
        ...(peer.hi !== undefined ? { hi: peer.hi === decl.mirror.heldItem ? peer.hi : '' } : {}),
    };
    delete sealed.atk;
    delete sealed.def;
    delete sealed.spa;
    delete sealed.spd;
    return sealed;
}

/**
 * A combat sheet, folded no higher than the declaration — what every
 * sparring-floor `applyCombatSheet` is handed instead of the sheet sent.
 * Species is pinned (always present, so the fold cannot keep a lie the
 * mirror held), the forme pinned when the sheet names one, and level, moves
 * (with their links and PP, slot for slot), flat bonuses, raw stats and max
 * HP are each at most the declared value. Move ranks are dropped: every
 * seat fights at rank 1 (doc 87 §4).
 */
export function sealCombatSheet(sheet: CombatSheet, decl: SealDeclaration, cap?: number): CombatSheet {
    const level = sealedLevel(decl, cap);
    const mega = sealedMega(decl, sheet.megaForme);
    const moveForme = sealedMoveForme(decl, sheet.formeSpecies);
    const ceiling = sealedStats(decl, cap, mega || moveForme);
    const sealed: CombatSheet = {
        ...sheet,
        species: decl.species,
        level: Math.min(sheet.level ?? level, level),
    };
    if (sheet.megaForme !== undefined) sealed.megaForme = mega;
    // A forme the declaration cannot reach is none: the base forme.
    if (moveForme) sealed.formeSpecies = moveForme;
    else delete sealed.formeSpecies;
    // A spar has no bag, so no item of it changed a type (doc 88 §8 EX-6g).
    delete sealed.typeShift;
    for (const key of RAW_STAT_KEYS) {
        const sent = sheet[key];
        if (sent !== undefined) sealed[key] = Math.min(sent, ceiling[key]);
    }
    if (sheet.maxHp !== undefined) sealed.maxHp = Math.max(1, Math.min(sheet.maxHp, ceiling.maxHp));
    if (sheet.hp !== undefined && sealed.maxHp !== undefined) sealed.hp = Math.min(sheet.hp, sealed.maxHp);
    if (sheet.combatBonuses !== undefined) {
        const most = sealedBonusCeiling(decl);
        const bonuses: NonNullable<CombatSheet['combatBonuses']> = {};
        for (const key of FLAT_BONUS_KEYS) {
            const sent = sheet.combatBonuses[key];
            if (sent !== undefined) bonuses[key] = Math.min(sent, most[key]);
        }
        sealed.combatBonuses = bonuses;
    }
    if (sheet.moves !== undefined) {
        const declared = new Set(decl.mirror.moves);
        const kept: number[] = [];
        sheet.moves.forEach((move, slot) => {
            if (declared.delete(move)) kept.push(slot);
        });
        const { moves, moveLinks, pp } = sheet;
        sealed.moves = kept.map(slot => moves[slot]);
        if (moveLinks !== undefined) sealed.moveLinks = kept.map(slot => moveLinks[slot] ?? false);
        // PP rides slot for slot; a sheet whose PP does not cover its moves
        // carries none, and the fold keeps the mirror's.
        if (pp !== undefined) {
            if (kept.every(slot => slot < pp.length)) sealed.pp = kept.map(slot => ({ ...pp[slot] }));
            else delete sealed.pp;
        }
    }
    // A bout on the mat is fought at rank 1 (doc 87 §4): the seal attests the
    // Pokémon, not the save behind it, so no seat brings its move ranks.
    delete sealed.moveRanks;
    return sealed;
}
