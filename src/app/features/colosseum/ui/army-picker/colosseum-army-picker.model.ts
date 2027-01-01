import type { TypeName } from '@pkmn/data';
import { calcPMDTypeEffectiveness, getPMDMove, getPMDSpecies, isNearNeutral, moveDamageRule, pmdGenerations, userMoveDetails } from '../../../../shared/lib/pokemon-data';
import { portraitOf, type PortraitSubject } from '../../../../shared/lib/portraits/species-portrait';
import { validNickname } from '../../../../shared/lib/team/pokemon-nickname';
import type { ArmyMemberSource, OwnCopy } from '../../lib/colosseum-army';
import { pitMoveDamages } from '../../lib/colosseum-pit-moves';
import type { ColosseumFighterSpec } from '../../lib/colosseum-types';

/**
 * Where a card came from: a member's own source (`ArmyMemberSource`: the
 * starter, a recruit from the offers, a defeated foe, or one of the
 * player's own), or a fighter of the next opponent, which the player sees
 * but never picks.
 */
export type ArmyPickerSource = ArmyMemberSource | 'opponent';

/** One card: one species as it would fight, and how many of it stand there. */
export interface ArmyPickerCard {
    /** Unique within the view: the track key, and what a pick is remembered by. */
    id: string;
    /** Species, level, the four moves, and the coat (shiny, mega). */
    fighter: ColosseumFighterSpec;
    /** Copies of it on that side (an opponent may field two of a kind); 1 when omitted, and only shown above 1. */
    count?: number;
    source: ArmyPickerSource;
    /** The copy behind one of the player's own (`source: 'own'`): its nickname, and what its face is read from. */
    own?: OwnCopy;
}

/**
 * Bring your own (doc 64 §15.4), while the pick has a seat for one: the
 * button under the offers, and the card of the one brought.
 */
export interface ArmyPickerOwn {
    /** How many of the player's Pokémon can come at this pick; null until the roster is read. */
    count: number | null;
    /**
     * The one chosen from the roster: one more card after the offers. A new
     * object is a new choice and arrives picked, so keep the same one while
     * the choice stands.
     */
    card: ArmyPickerCard | null;
}

/** Which screen the picker is: the starter before bout 1, or the recruit after a bout. */
export type ArmyPickerMode = 'starter' | 'recruit';

/** What the picker shows. The HUD builds it from the run; the picker only draws it. */
export interface ArmyPickerView {
    mode: ArmyPickerMode;
    /** The cards a pick is made from (the starters; a recruit's offers, and after a win the defeated foes). */
    offers: readonly ArmyPickerCard[];
    /** The next bout's opponent, shown beside the offers (doc 64 §1.2 R2); omit when not revealed. */
    opponent?: readonly ArmyPickerCard[];
}

/**
 * The offers stand three to a row (owner 2026-12-22, doc 64 polish, finding 8):
 * the three starters, or the three recruit offers, are one row, always in
 * view together, and a win's beaten species follow in rows under them. Equal
 * shares of the room there is, so three fit at every width.
 */
export const ARMY_PICKER_OFFERS_PER_ROW = 3;
export const ARMY_PICKER_OFFERS_GRID = `repeat(${ARMY_PICKER_OFFERS_PER_ROW}, minmax(0, 1fr))`;

/**
 * A card's own columns: the portrait, the species (the one flexible track),
 * then the level and the copies, each a fixed width in ch so the numbers
 * line up card under card and grow with the font, never with their digits.
 * Six ch holds "Lv 100", four holds "×6".
 */
export const ARMY_PICKER_CARD_COLUMNS = '64px minmax(0, 1fr) 6ch 4ch';

/** An offer's own columns: a pick is always one Pokémon, so the copies' width goes to its name. */
export const ARMY_PICKER_OFFER_COLUMNS = '64px minmax(0, 1fr) 6ch';

/** One group of cards: your army, the cards a pick is made from, or the next opponent. */
export type ArmyPickerColumn = 'army' | 'offers' | 'opponent';

/**
 * The groups in reading order, side by side or in a portrait phone's one
 * column: what the player came to do is first, then who it is for, then what
 * they have. No opponent, no group.
 */
export function armyPickerColumns(opponent: boolean): readonly ArmyPickerColumn[] {
    return opponent ? ['offers', 'opponent', 'army'] : ['offers', 'army'];
}

/** The dex name the card's art and types come from: a mega's own forme ("Charizard-Mega-X"). */
export function cardDexName(fighter: ColosseumFighterSpec): string {
    return fighter.mega ? `${fighter.species}-${fighter.mega}` : fighter.species;
}

/** What the player calls one of their own, when it is not its species. */
export function cardNickname(card: ArmyPickerCard): string | null {
    const nickname = validNickname(card.own?.nickname);
    return nickname === card.fighter.species ? null : nickname;
}

/** A fighter's own face: its dex species and its coat, and for the player's own the form, colors and spots it was copied with. */
export function cardPortrait({ fighter, own }: ArmyPickerCard): PortraitSubject {
    return portraitOf({ ...own, species: cardDexName(fighter), shiny: fighter.shiny });
}

/** The card's types as the dex names them, a mega's forme's own. */
export function cardTypes(fighter: ColosseumFighterSpec): readonly TypeName[] {
    return getPMDSpecies(cardDexName(fighter))?.types ?? getPMDSpecies(fighter.species)?.types ?? [];
}

/** The most foes either line of a card's fit names. */
export const ARMY_PICKER_FIT_FOES = 2;

/** The next opponent's species a choice suits or fears, by name, at most `ARMY_PICKER_FIT_FOES` each. */
export interface ArmyPickerFit {
    /** It knows an attack that is super effective on these. */
    strong: readonly string[];
    /** These know an attack that is super effective on it. */
    weak: readonly string[];
}

/**
 * How super effective `attacker`'s best attack is on `defender`, or 0 when
 * none is. Types and moves alone: abilities, levels and the kit are not read.
 * An attack whose damage reads no type is not one: a fixed number (Night
 * Shade), a one-hit KO, a counter. Nor is Flying Press, which hits with two
 * types, where the chart has one.
 */
function superEffect(attacker: ColosseumFighterSpec, defender: ColosseumFighterSpec): number {
    const types = cardTypes(defender);
    let best = 0;
    for (const name of attacker.moves) {
        if (!pitMoveDamages(name)) continue;
        const move = userMoveDetails(name, attacker);
        const id = getPMDMove(name).id;
        const rule = moveDamageRule(id);
        if (rule === 'fixed' || rule === 'ohko' || rule === 'resolver' || id === 'flyingpress') continue;
        const factor = calcPMDTypeEffectiveness(move.type, types, pmdGenerations.get(9));
        if (factor > 1 && !isNearNeutral(factor)) best = Math.max(best, factor);
    }
    return best;
}

/**
 * How a choice suits the next fight (doc 64 polish, finding 11), for the card
 * to say in words, never as a number. Where more foes qualify than are named,
 * the most super effective come first, then the opponent's own order. A foe can
 * be in both lists: each side has an attack the other fears.
 */
export function cardFit(card: ArmyPickerCard, opponent: readonly ArmyPickerCard[]): ArmyPickerFit {
    const named = (effect: (foe: ColosseumFighterSpec) => number): readonly string[] =>
        opponent
            .map(({ fighter }) => ({ species: fighter.species, effect: effect(fighter) }))
            .filter(foe => foe.effect > 0)
            .sort((a, b) => b.effect - a.effect)
            .slice(0, ARMY_PICKER_FIT_FOES)
            .map(foe => foe.species);
    return {
        strong: named(foe => superEffect(card.fighter, foe)),
        weak: named(foe => superEffect(foe, card.fighter)),
    };
}

/** How many cards must be picked: the input, floored, never more than there are offers. */
export function pickLimit(picks: number, offers: number): number {
    if (!Number.isFinite(picks)) return 0;
    return Math.max(0, Math.min(Math.floor(picks), offers));
}

/**
 * The picks after activating card `id`. A picked card is unpicked. With one
 * pick allowed, a new card replaces the old one (a radio set); with more, a
 * new card is added only while there is room, so the picks never pass `limit`.
 */
export function togglePick(picked: readonly string[], id: string, limit: number): readonly string[] {
    if (picked.includes(id)) return picked.filter(p => p !== id);
    if (limit <= 0) return picked;
    if (limit === 1) return [id];
    return picked.length < limit ? [...picked, id] : picked;
}

/** The i18n key of a card's source tag. Literal keys, so the key checks see each one. */
export const ARMY_PICKER_SOURCE_KEYS: Readonly<Record<ArmyPickerSource, string>> = {
    starter: 'story.colosseum.picker.source.starter',
    recruit: 'story.colosseum.picker.source.recruit',
    defeated: 'story.colosseum.picker.source.defeated',
    own: 'story.colosseum.picker.source.own',
    opponent: 'story.colosseum.picker.source.opponent',
};

/** The offers column's heading for each screen. */
export const ARMY_PICKER_OFFERS_KEYS: Readonly<Record<ArmyPickerMode, string>> = {
    starter: 'story.colosseum.picker.offers.starter',
    recruit: 'story.colosseum.picker.offers.recruit',
};
