import type {
    InteractableEmote,
    InteractableService,
    TalkLinePick,
} from '../../../core/scenes/district-kit/district-interactables';

/**
 * What the painted districts' own townsfolk say (ticket #1887).
 *
 * The owner's report: "most pokemon are not even interactive in the hub
 * world." The Guild Grounds' 29 NPC placements and the Landing's 9 are PMDO
 * entities carried across by `rsground-to-tiled.py` (`district-props.ts`),
 * and until this file every one of them was set dressing that `[E]` walked
 * straight past. Each row here is what one of them does when walked up to —
 * a `district-interactables.ts` response and nothing else:
 *
 * - `talk`: one to three `story.townsfolk.*` lines, full literal keys so
 *   `i18n-keys.spec.ts` and `validate:story-keys` both see them. The line
 *   takes no params, so no line names a species, an item or a move: those
 *   are registry names, and a sentence cannot localise one it has baked in.
 * - `emote`: a row of the emote catalogue, for the ones who do not talk.
 * - `service`: a counter that ALREADY exists on the same map — only where
 *   PMDO's own role name for the placement (`Shop_Owner` → `shop`) is the
 *   anchor that counter stands on. Never a new service. Today no drawn
 *   placement qualifies: the two that do (`Shop_Owner`, `Tutor_Owner`)
 *   stand on their counter's marker, so `ambientNpcPlacements` drops them
 *   for the keeper the station draws there itself.
 *
 * Rows are keyed by map and the placement's object NAME in the map JSON
 * (`north:Swap_Owner`), so a re-cut map that keeps PMDO's names keeps every
 * line. A placement with no row of its own falls back to its species
 * (`TOWNSFOLK_BY_SPECIES`): PMDO's rattata-and-zigzagoon game of tag stands
 * on both maps, and it is the same two playing it.
 *
 * `null` is a decision, not a gap: a townsfolk drawn somewhere the walk-up
 * prompt can never name them — every spot within reach of them is nearer a
 * neighbour or a counter — stays scenery, and `why` says which.
 * `townsfolk-reach.spec.ts` proves each one against the shipped obstacle
 * layer, so a re-cut map that frees one turns red rather than staying mute.
 *
 * Voice: doc 20 §3–§4. Everybody wants something small and specific, and
 * dislikes somebody — named by what they do, never by species, because a
 * line cannot take a registry param. Opinions before omens.
 *
 * Free of Phaser and of Angular: the interactable it becomes is built by
 * `ambientNpcInteractable` (`district-props.ts`), at the body's own point.
 */

/** The painted districts, by their map file (`public/maps/<map>.json`). */
export const TOWNSFOLK_MAPS = ['north', 'south'] as const;
export type TownsfolkMap = (typeof TOWNSFOLK_MAPS)[number];

/** A talk: the lines and how one is picked. The speaker is the body itself. */
export interface TownsfolkTalk {
    kind: 'talk';
    lines: readonly string[];
    pick?: TalkLinePick;
    /** Portrait emotion; the dialog falls back to Normal without it. */
    emotion?: string;
}

export type TownsfolkResponse = TownsfolkTalk | InteractableEmote | InteractableService;

/** A townsfolk who stays scenery, and the reason it has to. */
export interface TownsfolkScenery {
    response: null;
    why: string;
}

export type TownsfolkRow = { response: TownsfolkResponse } | TownsfolkScenery;

const talk = (lines: readonly string[], pick?: TalkLinePick): { response: TownsfolkTalk } => ({
    response: { kind: 'talk', lines, ...(pick ? { pick } : {}) },
});

const emote = (emoteId: string): { response: InteractableEmote } => ({
    response: { kind: 'emote', emoteId },
});

/**
 * One row per placement, by `<map>:<object name>`. The comment on each is
 * the species and PMDO's role for it.
 */
export const TOWNSFOLK_ROWS: Readonly<Record<string, TownsfolkRow>> = {
    // ─── the Guild Grounds (north.json) ───

    // Sableye, PMDO's swap shop — a counter this game does not have. Smeargle's
    // Look Studio took his stall on 2026-11-22 (`studio` in
    // `guild-grounds-stations.ts`), so he stands on the road beside the row
    // now (`north.json`, (536,576), facing it), still saying he used to run it.
    'north:Swap_Owner': talk([
        'story.townsfolk.north.Swap_Owner.1',
        'story.townsfolk.north.Swap_Owner.2',
        'story.townsfolk.north.Swap_Owner.3',
    ]),
    // Voltorb, PMDO's appraiser.
    'north:Appraisal_Owner': talk([
        'story.townsfolk.north.Appraisal_Owner.1',
        'story.townsfolk.north.Appraisal_Owner.2',
    ]),
    // Nosepass, PMDO's locator, and Kricketune's neighbor (his line 3).
    'north:Locator_Owner': talk([
        'story.townsfolk.north.Locator_Owner.1',
        'story.townsfolk.north.Locator_Owner.2',
        'story.townsfolk.north.Locator_Owner.3',
    ]),
    // Kricketune, PMDO's music shop: a counter he never sold from. Croagunk's
    // Swap Shop took it on 2026-12-21 (`swapshop` in
    // `guild-grounds-stations.ts`), so he stands on the verge east of
    // the stall now (`north.json`, (304,176)), Nosepass still beside him.
    'north:Music_Owner': talk([
        'story.townsfolk.north.Music_Owner.1',
        'story.townsfolk.north.Music_Owner.2',
        'story.townsfolk.north.Music_Owner.3',
    ]),
    // Shuckle, PMDO's juice bar — served across its own counter.
    'north:Juice_Owner': talk([
        'story.townsfolk.north.Juice_Owner.1',
        'story.townsfolk.north.Juice_Owner.2',
        'story.townsfolk.north.Juice_Owner.3',
    ]),
    // Donphan, the elder, up in the north-west corner.
    'north:NPC_Elder': talk([
        'story.townsfolk.north.NPC_Elder.1',
        'story.townsfolk.north.NPC_Elder.2',
        'story.townsfolk.north.NPC_Elder.3',
    ]),
    // Clefairy, by the stadium lawn.
    'north:NPC_Food': talk([
        'story.townsfolk.north.NPC_Food.1',
        'story.townsfolk.north.NPC_Food.2',
        'story.townsfolk.north.NPC_Food.3',
    ]),
    // Nidoqueen and Nidoking, on the south road, mid-argument.
    'north:NPC_Queen': talk([
        'story.townsfolk.north.NPC_Queen.1',
        'story.townsfolk.north.NPC_Queen.2',
    ]),
    'north:NPC_King': talk([
        'story.townsfolk.north.NPC_King.1',
        'story.townsfolk.north.NPC_King.2',
    ]),
    // Purugly, who does not believe in any of it.
    'north:NPC_Nonbeliever': talk([
        'story.townsfolk.north.NPC_Nonbeliever.1',
        'story.townsfolk.north.NPC_Nonbeliever.2',
        'story.townsfolk.north.NPC_Nonbeliever.3',
    ]),
    // Aipom, treasure hunter on the east lawn.
    'north:NPC_Treasure': talk(
        [
            'story.townsfolk.north.NPC_Treasure.1',
            'story.townsfolk.north.NPC_Treasure.2',
            'story.townsfolk.north.NPC_Treasure.3',
        ],
        'daily',
    ),
    // Mightyena, broke.
    'north:NPC_Broke': talk([
        'story.townsfolk.north.NPC_Broke.1',
        'story.townsfolk.north.NPC_Broke.2',
    ]),
    // Marill, who has been about to sign up with the guild for a month.
    'north:NPC_Hesitant': talk([
        'story.townsfolk.north.NPC_Hesitant.1',
        'story.townsfolk.north.NPC_Hesitant.2',
        'story.townsfolk.north.NPC_Hesitant.3',
    ]),
    // Mothim, new in town and settling in.
    'north:NPC_Settling': talk([
        'story.townsfolk.north.NPC_Settling.1',
        'story.townsfolk.north.NPC_Settling.2',
    ]),
    // Arcanine, beside the dojo — PMDO's "interactive" one, at last.
    'north:NPC_Interactive': talk([
        'story.townsfolk.north.NPC_Interactive.1',
        'story.townsfolk.north.NPC_Interactive.2',
        'story.townsfolk.north.NPC_Interactive.3',
    ]),
    // Prinplup, explores solo.
    'north:NPC_Solo': talk([
        'story.townsfolk.north.NPC_Solo.1',
        'story.townsfolk.north.NPC_Solo.2',
    ]),
    // Ponyta and Machop, the juice bar's deliverers, behind its counter.
    // Reachable only from the east, where the storehouse's Swalot stands
    // nearer than either from every spot a player can reach.
    'north:NPC_Deliver': {
        response: null,
        why: 'behind the juice bar: the storehouse keeper is nearer from every reachable spot',
    },
    'north:NPC_Carry': {
        response: null,
        why: 'behind the juice bar: the storehouse keeper is nearer from every reachable spot',
    },
    // Swalot, keeps the juice bar's storehouse.
    'north:NPC_Storehouse': talk([
        'story.townsfolk.north.NPC_Storehouse.1',
        'story.townsfolk.north.NPC_Storehouse.2',
        'story.townsfolk.north.NPC_Storehouse.3',
    ]),
    // The picnic family on the south-east lawn, six of them.
    'north:Family_Sister': talk([
        'story.townsfolk.north.Family_Sister.1',
        'story.townsfolk.north.Family_Sister.2',
    ]),
    'north:Family_Mother': talk([
        'story.townsfolk.north.Family_Mother.1',
        'story.townsfolk.north.Family_Mother.2',
    ]),
    'north:Family_Father': talk([
        'story.townsfolk.north.Family_Father.1',
        'story.townsfolk.north.Family_Father.2',
    ]),
    'north:Family_Brother': talk([
        'story.townsfolk.north.Family_Brother.1',
        'story.townsfolk.north.Family_Brother.2',
    ]),
    // The family "pet" is a Haxorus, and it is delighted to see you.
    'north:Family_Pet': emote('emoji.heart'),
    'north:Family_Grandma': talk([
        'story.townsfolk.north.Family_Grandma.1',
        'story.townsfolk.north.Family_Grandma.2',
        'story.townsfolk.north.Family_Grandma.3',
    ]),

    // ─── the Landing (south.json) ───

    // Noctowl, asleep on the log pile by the west road. A night owl.
    'south:Noctowl': emote('emoji.zzz'),
    // Lapras, the ferry, on the water off the pier's left arm. Every spot
    // a player can stand within reach of her is nearer Whiscash's pond.
    'south:Lapras': {
        response: null,
        why: "out on the water: the pond is nearer from every reachable spot, and the pond's ground is the pier's",
    },
    // Luxio, at the road down from the square.
    'south:NPC_Entrance': talk([
        'story.townsfolk.south.NPC_Entrance.1',
        'story.townsfolk.south.NPC_Entrance.2',
        'story.townsfolk.south.NPC_Entrance.3',
    ]),
    // Meowth, unlucky, on the sand east of the pier.
    'south:NPC_Unlucky': talk(
        [
            'story.townsfolk.south.NPC_Unlucky.1',
            'story.townsfolk.south.NPC_Unlucky.2',
            'story.townsfolk.south.NPC_Unlucky.3',
        ],
        'daily',
    ),
    // Wingull, on the shore west of the pier.
    'south:NPC_Coast': talk([
        'story.townsfolk.south.NPC_Coast.1',
        'story.townsfolk.south.NPC_Coast.2',
    ]),
    // Steelix and Scizor, the two who will not stop comparing.
    'south:NPC_Steel_1': talk([
        'story.townsfolk.south.NPC_Steel_1.1',
        'story.townsfolk.south.NPC_Steel_1.2',
    ]),
    'south:NPC_Steel_2': talk([
        'story.townsfolk.south.NPC_Steel_2.1',
        'story.townsfolk.south.NPC_Steel_2.2',
    ]),
};

/**
 * What a placement with no row of its own says, by species (lower case, the
 * way the map spells it). The tag pair stands on both maps — `NPC_Catch_1`
 * and `NPC_Catch_2` on each — and these are them.
 */
export const TOWNSFOLK_BY_SPECIES: Readonly<Record<string, { response: TownsfolkResponse }>> = {
    rattata: talk([
        'story.townsfolk.species.rattata.1',
        'story.townsfolk.species.rattata.2',
        'story.townsfolk.species.rattata.3',
    ]),
    zigzagoon: talk([
        'story.townsfolk.species.zigzagoon.1',
        'story.townsfolk.species.zigzagoon.2',
        'story.townsfolk.species.zigzagoon.3',
    ]),
};

/** The row key for a placement: `<map>:<object name>`. */
export function townsfolkRowKey(map: TownsfolkMap, name: string): string {
    return `${map}:${name}`;
}

/**
 * The row for one placement: its own, else its species', else none (a
 * placement this file has never heard of stays scenery).
 */
export function townsfolkFor(
    map: TownsfolkMap,
    placement: { name: string; species: string },
): TownsfolkRow | null {
    return (
        TOWNSFOLK_ROWS[townsfolkRowKey(map, placement.name)] ??
        TOWNSFOLK_BY_SPECIES[placement.species.toLowerCase()] ??
        null
    );
}

/** Every i18n key a row can show. */
export function townsfolkKeys(row: TownsfolkRow): string[] {
    return row.response?.kind === 'talk' ? [...row.response.lines] : [];
}
