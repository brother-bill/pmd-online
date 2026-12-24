import { getPMDSpecies } from '../../../../shared/lib/pokemon-data';
import { portraitOf, type PortraitSubject } from '../../../../shared/lib/portraits/species-portrait';
import { validNickname } from '../../../../shared/lib/team/pokemon-nickname';
import type { ArmyMemberSource, OwnCopy } from '../../lib/colosseum-army';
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
 * The column geometry, in design px (the picker is in the overlay's design
 * space, so lengths are raw 1920x1080 px and only font sizes scale). Every
 * column is the same fixed width and the grid never wraps: three columns
 * (army, offers, opponent) are 3 x 480 + 2 x 20 = 1480 px, against the side
 * column's 640.
 */
export const ARMY_PICKER_COLUMN_PX = 480;
export const ARMY_PICKER_GAP_PX = 20;

/**
 * A card's own columns: the portrait, the species (the one flexible track),
 * then the level and the copies, each a fixed width in ch so the numbers
 * line up card under card and grow with the font, never with their digits.
 * Six ch holds "Lv 100", four holds "×6".
 */
export const ARMY_PICKER_CARD_COLUMNS = '64px minmax(0, 1fr) 6ch 4ch';

/** The columns grid's template: `count` fixed columns, no auto-fill, no fr. */
export function armyPickerGrid(count: number): string {
    return `repeat(${Math.max(1, count)}, ${ARMY_PICKER_COLUMN_PX}px)`;
}

/** One group of cards: your army, the cards a pick is made from, or the next opponent. */
export type ArmyPickerColumn = 'army' | 'offers' | 'opponent';

/**
 * The groups in reading order. Side by side, the offers stand between the two
 * sides; in a portrait phone's one column (`sheet`) what the player came to do
 * is first, then who it is for, then what they have. No opponent, no group.
 */
export function armyPickerColumns(sheet: boolean, opponent: boolean): readonly ArmyPickerColumn[] {
    const order: readonly ArmyPickerColumn[] = sheet ? ['offers', 'opponent', 'army'] : ['army', 'offers', 'opponent'];
    return opponent ? order : order.filter(column => column !== 'opponent');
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
export function cardTypes(fighter: ColosseumFighterSpec): readonly string[] {
    return getPMDSpecies(cardDexName(fighter))?.types ?? getPMDSpecies(fighter.species)?.types ?? [];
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
