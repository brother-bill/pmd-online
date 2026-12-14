/**
 * The story's key items (doc 71 §15 items 6, 15 and 20): the three masks,
 * the Stellar Lamp, Enamorus's ribbon and the two bells.
 *
 * **Beats, not items** (doc 71 §21 item 6). Nothing here is stored: an item
 * is held from the beat that hands it over, and passed on at the beat that
 * ends it, so `heldKeyItems` reads only the beats a save has played. There
 * is no bag row, no save field and no migration.
 *
 * **Not a gate key** (Behavior, decided). `GateSnapshot.keys`
 * (`shared/lib/progression-gate/gate.ts`) stays empty: a key item that
 * comes and goes (the masks go back to Ogerpon) would open a door in the
 * progression web and shut it again, which doc 21 forbids. A reader that
 * needs one asks `heldKeyItems` (the Team Log's Key items page; later the
 * Chasm's lamp-lit floors, #6493).
 *
 * Shared, not the story feature's, because town (the Team Log's page, the
 * festival) and the dungeon (the Chasm's floors) both read it. The beat ids
 * are written out here because `shared/` may not import a feature; the spec
 * holds each one to `act4.campaign.ts` / `act4-epilogue.campaign.ts`.
 *
 * Names and lines are Act 4 story text: English only (doc 71 §22), with
 * `{{player}}` and `{{partner}}` filled by the reader.
 */
import { PARTY_POST_RETURN_BEAT } from '../lib/party-post-keeper/party-post-keeper';

/** Who carries the item while it is held. */
export type StoryKeyItemHolder = 'hero' | 'partner';

export type StoryKeyItemId =
    | 'cornerstone-mask'
    | 'wellspring-mask'
    | 'hearthflame-mask'
    | 'stellar-lamp'
    | 'enamorus-ribbon'
    | 'partner-bell'
    | 'chime-bell';

export interface StoryKeyItemDef {
    readonly id: StoryKeyItemId;
    /** The item's name, `story.act4.key-items.<id>.name`. */
    readonly nameKey: string;
    /** What it is, `story.act4.key-items.<id>.desc`. */
    readonly descKey: string;
    readonly holder: StoryKeyItemHolder;
    /** The beat that hands it over: held from the moment it has played. */
    readonly grantedBy: string;
    /**
     * The beat that ends it, and the line said after ("Returned to
     * Ogerpon."). Absent: kept for good.
     */
    readonly endedBy?: { readonly beat: string; readonly lineKey: string };
}

/** Act 4's beats these rows read (`ACT4_BEATS`, `ACT4_EPILOGUE_BEATS`). */
const BEAT = {
    okidogi: 'act4.okidogi',
    munkidori: 'act4.munkidori',
    fezandipiti: 'act4.fezandipiti',
    ogerpon: 'act4.ogerpon',
    terapagos: 'act4.terapagos',
    enamorus: 'act4.enamorus',
    festival: 'act4.festival',
    farewell: 'act4.farewell',
    post: PARTY_POST_RETURN_BEAT,
} as const;

/** Every mask goes back at A4-3a: the hero holds out the first, the Partner the other two. */
const RETURNED_TO_OGERPON = { beat: BEAT.ogerpon, lineKey: 'story.act4.key-items.returned-to-ogerpon' } as const;

/** In the order the story hands them over. */
export const STORY_KEY_ITEMS: readonly StoryKeyItemDef[] = [
    // A4-2b to A4-2d: each Loyal Three drops its stolen mask when its chain
    // snaps (doc 71 §5), in any order; A4-3a gives all three back.
    {
        id: 'cornerstone-mask',
        nameKey: 'story.act4.key-items.cornerstone-mask.name',
        descKey: 'story.act4.key-items.cornerstone-mask.desc',
        holder: 'hero',
        grantedBy: BEAT.okidogi,
        endedBy: RETURNED_TO_OGERPON,
    },
    {
        id: 'wellspring-mask',
        nameKey: 'story.act4.key-items.wellspring-mask.name',
        descKey: 'story.act4.key-items.wellspring-mask.desc',
        holder: 'hero',
        grantedBy: BEAT.munkidori,
        endedBy: RETURNED_TO_OGERPON,
    },
    {
        id: 'hearthflame-mask',
        nameKey: 'story.act4.key-items.hearthflame-mask.name',
        descKey: 'story.act4.key-items.hearthflame-mask.desc',
        holder: 'hero',
        grantedBy: BEAT.fezandipiti,
        endedBy: RETURNED_TO_OGERPON,
    },
    // A4-1d (optional): Enamorus gives the team a ribbon, untied, and the
    // Partner ties it to their lantern at the festival (A4-4a).
    {
        id: 'enamorus-ribbon',
        nameKey: 'story.act4.key-items.enamorus-ribbon.name',
        descKey: 'story.act4.key-items.enamorus-ribbon.desc',
        holder: 'partner',
        grantedBy: BEAT.enamorus,
        endedBy: { beat: BEAT.festival, lineKey: 'story.act4.key-items.enamorus-ribbon.after' },
    },
    // A4-3b (optional): Terapagos's gift, for the Chasm's dark floors (A4-5a).
    {
        id: 'stellar-lamp',
        nameKey: 'story.act4.key-items.stellar-lamp.name',
        descKey: 'story.act4.key-items.stellar-lamp.desc',
        holder: 'hero',
        grantedBy: BEAT.terapagos,
    },
    // A4-5d: "You said hold it for you. I held it. Now you hold it for me."
    {
        id: 'partner-bell',
        nameKey: 'story.act4.key-items.partner-bell.name',
        descKey: 'story.act4.key-items.partner-bell.desc',
        holder: 'hero',
        grantedBy: BEAT.farewell,
    },
    // A4-7b: Chime gives the Partner a bell of its own, which rings.
    {
        id: 'chime-bell',
        nameKey: 'story.act4.key-items.chime-bell.name',
        descKey: 'story.act4.key-items.chime-bell.desc',
        holder: 'partner',
        grantedBy: BEAT.post,
    },
];

/** One key item as a save stands: carried, or passed on with its line. */
export interface HeldKeyItem {
    readonly def: StoryKeyItemDef;
    readonly state: 'held' | 'passed-on';
}

/**
 * Every key item a save has been given, in the table's order, each held or
 * passed on. Pure: `played` is the save's played beats (the gate
 * snapshot's `beats`), and an item never handed over is not listed, so the
 * page spoils nothing.
 *
 * Read off the SET of beats, not their order. The one row whose ending can
 * come first is the ribbon (Tiny Meadow stays open after the festival): a
 * ribbon won after the festival is listed as tied to the lantern too,
 * because a save keeps no order between beats (Behavior, decided: storing
 * one would be the save change this table exists to avoid).
 */
export function heldKeyItems(played: ReadonlySet<string>): HeldKeyItem[] {
    return STORY_KEY_ITEMS.filter(def => played.has(def.grantedBy)).map(def => ({
        def,
        state: def.endedBy && played.has(def.endedBy.beat) ? 'passed-on' : 'held',
    }));
}
