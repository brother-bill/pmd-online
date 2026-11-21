import type { PlayerProfileStats } from '@singularity/pmd-contracts';
import { ACCESSORIES, canWearAccessory, selectAccessories, wardrobeKey } from '../../../../shared/config/accessories.config';
import { ACCESSORY_SLOTS, type AccessorySlot } from '../../../../shared/lib/sprites/accessory-pose';
import { accessoryPreview, type AccessoryPreview } from '../../../../shared/lib/wardrobe/accessory-preview';
import type { WorldPeerProfileResult } from '../../../multiplayer/services/player-profile.service';
import type { PlayerCardTarget } from '../../services/player-card/player-card-target';

/**
 * What the player card (parent #4541) says, from what it was handed: the
 * presence snapshot the map took (`PlayerCardTarget`) and, for a world peer,
 * the card api-time answered (`PlayerProfileService.load`). Angular-free, so
 * a spec reads the rules straight off it.
 */

/** One line of the card's records: a label key and the value already in the player's language. */
export interface PlayerCardStatRow {
    /** A `story.player-card.stat.*` key. */
    readonly key: PlayerCardStatKey;
    readonly value: string;
}

export type PlayerCardStatKey =
    | 'story.player-card.stat.dungeons-cleared'
    | 'story.player-card.stat.registered'
    | 'story.player-card.stat.joined';

/**
 * The records the server has, in a fixed order, a null one left out: the
 * card shows only what api-time could say, never a 0 or a dash for a number
 * it does not have. The leader's level is not here; the card's heading
 * carries it (`playerCardLevel`).
 */
export function playerCardStatRows(stats: PlayerProfileStats | null, lang: string): PlayerCardStatRow[] {
    if (!stats) return [];
    const rows: PlayerCardStatRow[] = [];
    if (stats.dungeonsCleared !== null) {
        rows.push({ key: 'story.player-card.stat.dungeons-cleared', value: formatCount(stats.dungeonsCleared, lang) });
    }
    if (stats.registered !== null) {
        rows.push({ key: 'story.player-card.stat.registered', value: formatCount(stats.registered, lang) });
    }
    const joined = stats.joinedAt === null ? null : formatJoined(stats.joinedAt, lang);
    if (joined !== null) rows.push({ key: 'story.player-card.stat.joined', value: joined });
    return rows;
}

/** Their leader's level: what their presence said, else what the server has, else none. */
export function playerCardLevel(target: PlayerCardTarget, stats: PlayerProfileStats | null): number | null {
    return target.presence.level ?? stats?.leaderLevel ?? null;
}

/**
 * Their rescue team's name as a second line, from the server's card, only
 * when it says something the heading does not: a stranger's heading is their
 * pseudonym, and a party-mate's is already their team name.
 */
export function playerCardTeamLine(target: PlayerCardTarget, teamName: string | null): string | null {
    const team = teamName?.trim() ?? '';
    return team !== '' && team !== target.presence.name.trim() ? team : null;
}

/** The profile, when it is a card (a guest, a pure-P2P peer, an outage: none). */
export function loadedCard(result: WorldPeerProfileResult | null) {
    return result?.ok ? result : null;
}

function formatCount(value: number, lang: string): string {
    try {
        return value.toLocaleString(lang);
    } catch {
        return String(value);
    }
}

/** "November 2026": month and year, the most a card needs to say about an account's age. */
function formatJoined(iso: string, lang: string): string | null {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    try {
        return new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long' }).format(date);
    } catch {
        return new Intl.DateTimeFormat('en', { year: 'numeric', month: 'long' }).format(date);
    }
}

// ─── Edit look (the player's own card) ───

/** One choice in a slot of Edit look: a piece the player may wear, or the slot's "none". */
export interface LookOption {
    /** The piece's id; '' is the slot's "none". */
    readonly id: string;
    /** Its name's key (`wardrobeKey`): `story.wardrobe.<id>`, or `story.wardrobe.none_<slot>`. */
    readonly key: string;
    /** The piece's own pixels for a swatch (`accessoryPreview`); null for "none". */
    readonly preview: AccessoryPreview | null;
}

/** One slot of Edit look, as a radio group: its choices and which one is worn. */
export interface LookSlot {
    readonly slot: AccessorySlot;
    /** The slot's name key: `story.wardrobe.hat` / `.face` / `.neck`. */
    readonly key: string;
    /** "None" first, then every piece the player owns for this slot, in catalogue order. */
    readonly options: readonly LookOption[];
    /** The id worn in this slot now, or '' for none. */
    readonly worn: string;
}

/**
 * Edit look's slots: for each slot, "none" and every piece the player may
 * wear there (a free piece, or an earned one in `owned`, the rule
 * `AppearanceService.set` saves by). A piece the player does not own is not
 * listed at all, not even locked: the card is a dressing-up mirror, and the
 * Wardrobe dialog at Chansey's desk is where locked pieces say how they are
 * earned.
 */
export function ownLookSlots(owned: ReadonlySet<string>, worn: readonly string[]): LookSlot[] {
    const wearing = selectAccessories(worn);
    return ACCESSORY_SLOTS.map(slot => ({
        slot,
        key: wardrobeKey(slot),
        options: [
            { id: '', key: wardrobeKey(`none_${slot}`), preview: null },
            ...ACCESSORIES.filter(def => def.slot === slot && canWearAccessory(def, owned)).map(def => ({
                id: def.id,
                key: wardrobeKey(def.id),
                preview: accessoryPreview(def),
            })),
        ],
        worn: wearing.find(def => def.slot === slot)?.id ?? '',
    }));
}

/** `worn` with `slot` holding `id` instead ('' takes the slot's piece off), one piece a slot, catalogue order. */
export function wearInSlot(worn: readonly string[], slot: AccessorySlot, id: string): string[] {
    const others = selectAccessories(worn).filter(def => def.slot !== slot).map(def => def.id);
    return selectAccessories(id ? [...others, id] : others).map(def => def.id);
}
