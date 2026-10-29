import { getPMDSpecies } from '../../../../lib/pokemon-data';
import type { ArmySquadSource } from '../../../../lib/colosseum/colosseum-army';
import type { ColosseumFighterSpec } from '../../../../lib/colosseum/colosseum-types';

/**
 * Where a card came from: a squad's own source (`ArmySquadSource`: drafted,
 * recruited from the offers, or a defeated foe), or a fighter of the next
 * opponent, which the player sees but never picks.
 */
export type ArmyPickerSource = ArmySquadSource | 'opponent';

/** One card: one species as it would fight, and the squad it stands for. */
export interface ArmyPickerCard {
    /** Unique within the view: the track key, and what a pick is remembered by. */
    id: string;
    /** Species, level, the four moves, and the coat (shiny, mega). */
    fighter: ColosseumFighterSpec;
    /** Bodies in the squad; 1 when omitted. */
    count?: number;
    source: ArmyPickerSource;
}

/** Which screen the picker is: the run's first draft, or a recruit after a bout. */
export type ArmyPickerMode = 'draft' | 'recruit';

/** What the picker shows. The HUD builds it from the run; the picker only draws it. */
export interface ArmyPickerView {
    mode: ArmyPickerMode;
    /** The cards a pick is made from (the draft's six, a recruit's offers and defeated foes). */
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
 * then the level and the squad size, each a fixed width in ch so the numbers
 * line up card under card and grow with the font, never with their digits.
 * Six ch holds "Lv 100", four holds "×30".
 */
export const ARMY_PICKER_CARD_COLUMNS = '64px minmax(0, 1fr) 6ch 4ch';

/** The columns grid's template: `count` fixed columns, no auto-fill, no fr. */
export function armyPickerGrid(count: number): string {
    return `repeat(${Math.max(1, count)}, ${ARMY_PICKER_COLUMN_PX}px)`;
}

/** The dex name the card's art and types come from: a mega's own forme ("Charizard-Mega-X"). */
export function cardDexName(fighter: ColosseumFighterSpec): string {
    return fighter.mega ? `${fighter.species}-${fighter.mega}` : fighter.species;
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
    draft: 'story.colosseum.picker.source.draft',
    recruit: 'story.colosseum.picker.source.recruit',
    defeated: 'story.colosseum.picker.source.defeated',
    opponent: 'story.colosseum.picker.source.opponent',
};

/** The offers column's heading for each screen. */
export const ARMY_PICKER_OFFERS_KEYS: Readonly<Record<ArmyPickerMode, string>> = {
    draft: 'story.colosseum.picker.offers.draft',
    recruit: 'story.colosseum.picker.offers.recruit',
};
