import { requiresMet } from '../../../../shared/config/town/hub-chatter';
import type { ChatterConditions, ChatterRequires } from '../../../../shared/config/town/hub-chatter';
import type { HubCastId } from '../../../../shared/config/town/hub-chatter';
import type { Direction8 } from '../../../../shared/types/grid';
import { spriteVariantKey } from '../../../../shared/lib/sprites/sprite-variant';
import type { SpriteVariant } from '../../../../shared/lib/sprites/sprite-variant';
import { TALK_TO_KEY, interactableKey } from '../../../../core/scenes/district-kit/district-interactables';
import type {
    DistrictInteractable,
    InteractableEmote,
    InteractableChoice,
    TalkLinePick,
} from '../../../../core/scenes/district-kit/district-interactables';
import { HUB_DESCRIPTOR } from './square-stations';

/**
 * Pokémon Square's townsfolk and points of interest (ticket #1887), as data.
 *
 * The owner's report was that the square, the map every session starts on,
 * reads as a dozen counters on an empty lawn: walk anywhere that is not a
 * station and `[E]` has nothing to say. These are the things in between —
 * eight neighbours who stand beside the roads and talk, and seven landmarks
 * the painting already draws (the crossroads stone, the walled grove, the
 * mailbox, the river…) that now answer when you walk up to them. Apart from
 * the explicitly story-gated cultivator group, each neighbour is unique to
 * this map: no species here is a keeper, a sitter, the
 * daily visitor roster's, or one of the Guild Grounds' or the Landing's
 * townsfolk, and no line is shared between two of them.
 *
 * They are `district-interactables.ts` rows and nothing else: a townsfolk is
 * a `talk` (or, for Jigglypuff, an `emote`), a landmark is a `talk` with no
 * speaker. No new service, no new dialog, no frame on any party channel.
 *
 * Free of Phaser and of Angular like `square-stations.ts`, so
 * `square-pois.spec.ts` measures every row against the shipped obstacle
 * layer the way `hub-station-reach.spec.ts` measures the counters:
 *
 * - **Reach.** Each one is OFFERED by the walk-up prompt somewhere a player
 *   can walk to from the spawn (`promptSpot`), not merely within 56px of it.
 * - **The counters come first.** No row takes a station's best spot, and
 *   every station keeps most of the ground it was offered from before these
 *   existed. Measured when they were placed: the least are Ampharos and the
 *   daily visitor, who keep 80% with the crossroads stone between them; the
 *   Kecleon brothers, the gate and the party post lose nothing at all.
 * - **Off the road.** The square's walkable ground is the road cross and the
 *   pockets in front of the counters, and a townsfolk has no collider, so
 *   each one stands on the verge beside it (hedge, flowers, a fence, the
 *   river) where the leader cannot walk through them.
 *
 * Coordinates were read off the 944×704 painting (`feature/hub-world/5327.png`)
 * with the reach flood laid over it; the comment on each row says what is
 * painted there.
 *
 * **What a townsfolk says can follow the story** (owner brief 2026-10-13). A
 * talk is an ordered list of line sets, each with an optional `requires` in
 * the ambient chatter's own shape (`ChatterRequires`, judged by its one
 * matcher, `requiresMet`), and the first set that holds is the one they speak
 * — so the ungated set goes LAST, as the fallback. A set may also change how
 * they look (`TownsfolkSprite`: another species, a shiny or a manifest coat).
 * The set is chosen when they are stood up and re-chosen whenever a dialog
 * or a story scene ends (`HubWorldScene.refreshTownsfolkLines`), but a new
 * set that would change their LOOK waits for the next visit: the lines and
 * the body they come out of change together, never one without the other.
 * A row with no set that holds is not stood up at all, which is the hook for
 * a neighbour who only arrives later in the story.
 */

/** One neighbour standing in the square. */
export interface SquareTownsfolk {
    /** The interactable id: `npc:HubWorldScene:<id>`. */
    id: string;
    /** Species name — the prompt and the portrait name them through `speciesName`. */
    species: string;
    /** National dex number: the sprite and the portrait. */
    dexNo: number;
    x: number;
    y: number;
    /** Which way they stand, and what a talk turns them back to. */
    facing: Direction8;
    /**
     * What `[E]` does. A talk speaks with this townsfolk's own face, so the
     * row carries only its line sets.
     */
    response: TownsfolkTalk | InteractableEmote;
    /**
     * The walk-up prompt's i18n key, for a townsfolk whose `[E]` does more
     * than talk (`{{name}}` is their species). Omit for "Talk to <species>".
     */
    prompt?: string;
    /**
     * Their ambient-chatter cast id (`HUB_CAST`): the square stages that
     * cast member's idle lines over this townsfolk's head, as it stages a
     * keeper's over theirs (`HubWorldScene.squareChatterHost`).
     */
    cast?: HubCastId;
}

/** A townsfolk's talk: line sets in priority order, the first that holds plays. */
export interface TownsfolkTalk {
    kind: 'talk';
    sets: readonly TownsfolkLineSet[];
}

/** One set of things a townsfolk says, and when they say it. */
export interface TownsfolkLineSet {
    choice?: InteractableChoice;
    /**
     * When this set is the one — beats / notBeats, a recorded choice, rank,
     * weekday, the party — exactly as an ambient chatter line declares it.
     * Omit for the fallback, which goes last.
     */
    requires?: ChatterRequires;
    /** `story.square.townsfolk.<id>.<n>` keys, in order. One plays per talk. */
    lines: readonly string[];
    /** How the line is picked (`TalkLinePick`; `cycle` by default). */
    pick?: TalkLinePick;
    /** How they look while this set is theirs; omit for the row's own sprite. */
    sprite?: TownsfolkSprite;
}

/**
 * A line set's look, over the row's own: any field left out is the row's.
 * Mega is a battle state and never shown in town (`MegaRule`), so a coat
 * here is a shiny or a fixed manifest variant only.
 */
export interface TownsfolkSprite {
    species?: string;
    dexNo?: number;
    variant?: Pick<SpriteVariant, 'shiny' | 'variantId'>;
}

/** Who actually stands there: species, dex number and coat, resolved. */
export interface TownsfolkLook {
    species: string;
    dexNo: number;
    variant: SpriteVariant;
}

/** One landmark the painting draws, that answers when walked up to. */
export interface SquarePoi {
    /** The interactable id: `poi:HubWorldScene:<id>`. */
    id: string;
    x: number;
    y: number;
    /** The walk-up prompt: the landmark's name. */
    nameKey: string;
    /** What the narration says, one line per look, in order. */
    lines: readonly string[];
}

/** Original cultivation sayings; the completed-act set turns outward to teaching. */
const CULTIVATOR_SAYINGS = [
    'story.square.townsfolk.cultivator.1',
    'story.square.townsfolk.cultivator.2',
    'story.square.townsfolk.cultivator.3',
    'story.square.townsfolk.cultivator.4',
    'story.square.townsfolk.cultivator.5',
    'story.square.townsfolk.cultivator.6',
    'story.square.townsfolk.cultivator.7',
    'story.square.townsfolk.cultivator.8',
    'story.square.townsfolk.cultivator.9',
    'story.square.townsfolk.cultivator.10',
    'story.square.townsfolk.cultivator.11',
    'story.square.townsfolk.cultivator.12',
] as const;
const CULTIVATOR_TEACHING = [
    'story.square.townsfolk.cultivator.13',
    'story.square.townsfolk.cultivator.14',
    'story.square.townsfolk.cultivator.15',
    'story.square.townsfolk.cultivator.16',
    'story.square.townsfolk.cultivator.17',
    'story.square.townsfolk.cultivator.18',
    'story.square.townsfolk.cultivator.19',
    'story.square.townsfolk.cultivator.20',
    'story.square.townsfolk.cultivator.21',
    'story.square.townsfolk.cultivator.22',
    'story.square.townsfolk.cultivator.23',
    'story.square.townsfolk.cultivator.24',
] as const;

export const SQUARE_TOWNSFOLK: readonly SquareTownsfolk[] = [
    // Along the hedge row on the west road's south verge, down the bank from
    // the bridge: Psyduck by the river. The students arrive on later visits
    // through the same saved-beat matcher as every other townsfolk.
    //
    // They stood in the south-west corner's fence-side verge until the
    // owner's 2026-10-21 report ("the psyducks are too close to the
    // kangaskhan storage so often times i talk to them by mistake"): the only
    // ground that reached them there was the strip in front of Kangaskhan's
    // counter, so four of them took most of it. Here they are offered from
    // the west road, 120px and more from every counter, and the storage
    // keeps every spot it is offered (`square-pois.spec.ts`).
    { id: 'cultivator', species: 'Psyduck', dexNo: 54, x: 284, y: 350, facing: 'up',
        response: { kind: 'talk', sets: [
            { requires: { beats: ['act1.complete'] }, lines: CULTIVATOR_TEACHING, pick: 'cycle' },
            { requires: { beats: ['act1.guild-induction'] }, lines: CULTIVATOR_SAYINGS, pick: 'cycle' },
            { lines: CULTIVATOR_SAYINGS, pick: 'cycle' },
        ] } },
    { id: 'cultivator-student-a', species: 'Psyduck', dexNo: 54, x: 260, y: 350, facing: 'right',
        response: { kind: 'talk', sets: [
            { requires: { beats: ['act1.complete'] }, lines: [
                'story.square.townsfolk.cultivator-student-a.3', 'story.square.townsfolk.cultivator-student-a.4'] },
            { requires: { beats: ['act1.guild-induction'] }, lines: [
                'story.square.townsfolk.cultivator-student-a.1', 'story.square.townsfolk.cultivator-student-a.2'] },
        ] } },
    { id: 'cultivator-student-b', species: 'Psyduck', dexNo: 54, x: 312, y: 350, facing: 'left',
        response: { kind: 'talk', sets: [
            { requires: { beats: ['act1.complete'] }, lines: [
                'story.square.townsfolk.cultivator-student-b.3', 'story.square.townsfolk.cultivator-student-b.4'] },
            { requires: { beats: ['act1.guild-induction'] }, lines: [
                'story.square.townsfolk.cultivator-student-b.1', 'story.square.townsfolk.cultivator-student-b.2'] },
        ] } },
    // CDN 0054 manifest names 0000/0001 Shiny, with actual Idle/Walk atlases.
    // Its Cutscene variant 0001 also claims is_shiny: never select by that flag.
    { id: 'cultivator-student-shiny', species: 'Psyduck', dexNo: 54, x: 236, y: 356, facing: 'right',
        response: { kind: 'talk', sets: [
            { requires: { beats: ['act1.complete'] }, sprite: { variant: { shiny: true, variantId: '0000/0001' } },
                lines: ['story.square.townsfolk.cultivator-student-shiny.1', 'story.square.townsfolk.cultivator-student-shiny.2'] },
        ] } },

    // A new neighbour, never the beach Partner: Anthony is the whole grudge.
    {
        id: 'anthony-hater', species: 'Snubbull', dexNo: 209,
        x: 620, y: 352, facing: 'left',
        response: { kind: 'talk', sets: [{
            lines: ['story.square.townsfolk.anthony-hater.1',
                'story.square.townsfolk.anthony-hater.2', 'story.square.townsfolk.anthony-hater.3'],
            choice: { id: 'square-anthony-name', prompt: 'story.square.townsfolk.anthony-hater.1',
                options: [
                    { key: 'no', label: 'story.square.townsfolk.anthony-hater.1-opt.no', reply: 'story.square.townsfolk.anthony-hater.reply.no' },
                    { key: 'yes', label: 'story.square.townsfolk.anthony-hater.1-opt.yes', reply: 'story.square.townsfolk.anthony-hater.reply.yes' },
                ],
                legacy: { id: 'awakening-anthony', is: 'yes', line: 'story.square.townsfolk.anthony-hater.legacy' },
            },
        }] },
    },
    // Floating on the river just north of the bridge, the reach the west
    // road crosses. Offered from the bridge's north half; the river POI
    // below takes the south half.
    {
        id: 'lotad',
        species: 'Lotad',
        dexNo: 270,
        x: 150,
        y: 262,
        facing: 'down',
        response: {
            kind: 'talk',
            sets: [
                {
                    lines: [
                        'story.square.townsfolk.lotad.1',
                        'story.square.townsfolk.lotad.2',
                        'story.square.townsfolk.lotad.3',
                    ],
                },
            ],
        },
    },
    // Up on the stump post at the bridge's east end, watching the west road
    // the way a Sentret does. 113px from the shop, so the brothers' frontage
    // is untouched (`kecleon-brothers` splits it to the pixel).
    {
        id: 'sentret',
        species: 'Sentret',
        dexNo: 161,
        x: 178,
        y: 286,
        facing: 'left',
        response: {
            kind: 'talk',
            sets: [
                {
                    lines: [
                        'story.square.townsfolk.sentret.1',
                        'story.square.townsfolk.sentret.2',
                        'story.square.townsfolk.sentret.3',
                    ],
                },
            ],
        },
    },
    // Perched on the fence west of the north road, under the walled grove.
    {
        id: 'starly',
        species: 'Starly',
        dexNo: 396,
        x: 420,
        y: 126,
        facing: 'right',
        response: {
            kind: 'talk',
            sets: [
                {
                    lines: [
                        'story.square.townsfolk.starly.1',
                        'story.square.townsfolk.starly.2',
                        'story.square.townsfolk.starly.3',
                    ],
                },
            ],
        },
    },
    // In the flowers on the north road's east verge. Gossip, so a new piece
    // of it each day rather than the next one each time.
    {
        id: 'pachirisu',
        species: 'Pachirisu',
        dexNo: 417,
        x: 554,
        y: 160,
        facing: 'left',
        response: {
            kind: 'talk',
            sets: [
                // Back home after the mochi (doc 70 §8.1), and proud of the
                // word, until the act ends on the map.
                {
                    requires: { beats: ['act3.pachirisu-bound'], notBeats: ['act3.map'] },
                    lines: ['story.square.townsfolk.pachirisu.4', 'story.square.townsfolk.pachirisu.5'],
                },
                {
                    pick: 'daily',
                    lines: [
                        'story.square.townsfolk.pachirisu.1',
                        'story.square.townsfolk.pachirisu.2',
                        'story.square.townsfolk.pachirisu.3',
                    ],
                },
            ],
        },
    },
    // On the hedge corner south of the east road, between the bank and the
    // Register — 107px from each, so neither counter gives up its frontage.
    {
        id: 'buizel',
        species: 'Buizel',
        dexNo: 418,
        x: 713,
        y: 348,
        facing: 'up',
        response: {
            kind: 'talk',
            sets: [
                {
                    pick: 'daily',
                    lines: [
                        'story.square.townsfolk.buizel.1',
                        'story.square.townsfolk.buizel.2',
                        'story.square.townsfolk.buizel.3',
                    ],
                },
            ],
        },
    },
    // Smeargle the painter keeps the square's look studio (owner playtest
    // 2026-11-21: "smeargle in the town square, is infront of his
    // booth/shop, although maybe he doesn't belong there, he just stands
    // there and says random things"). On v5, the square every player stands
    // in, he stands BEHIND the empty counter in front of the south-east
    // round house, facing the plaza (`SQUARE_V5_TOWNSFOLK_SPOTS`), and `[E]`
    // across it is one greeting and then the player's own card, open in
    // Edit look (`HubWorldScene.interactWith`, `SQUARE_STUDIO_KEY`). What he
    // used to say when spoken to is his idle chatter now (`studio` in
    // `HUB_CAST`).
    //
    // This point is the shipped square's (5327.png), the fallback painting,
    // which draws no counter here: the doorstep of the south-east leaf
    // house, beside the clay pot, as before.
    {
        id: 'smeargle',
        species: 'Smeargle',
        dexNo: 235,
        x: 752,
        y: 474,
        facing: 'left',
        prompt: 'story.square.studio.prompt',
        cast: 'studio',
        response: {
            kind: 'talk',
            sets: [
                {
                    lines: [
                        'story.square.townsfolk.smeargle.1',
                        'story.square.townsfolk.smeargle.2',
                        'story.square.townsfolk.smeargle.3',
                    ],
                },
            ],
        },
    },
    // Under the lone tree in the south plaza, singing. The one townsfolk who
    // does not talk: `[E]` gets a note over its head, which is the joke.
    {
        id: 'jigglypuff',
        species: 'Jigglypuff',
        dexNo: 39,
        x: 452,
        y: 470,
        facing: 'down',
        response: { kind: 'emote', emoteId: 'emoji.note' },
    },
    // In the damp under the hedge at the foot of the path down past
    // Kangaskhan's storage.
    {
        id: 'shroomish',
        species: 'Shroomish',
        dexNo: 285,
        x: 424,
        y: 548,
        facing: 'up',
        response: {
            kind: 'talk',
            sets: [
                {
                    lines: [
                        'story.square.townsfolk.shroomish.1',
                        'story.square.townsfolk.shroomish.2',
                        'story.square.townsfolk.shroomish.3',
                    ],
                },
            ],
        },
    },
];

export const SQUARE_POIS: readonly SquarePoi[] = [
    // The stone circle in the middle of the crossroads. The visitor stands
    // on its north rim and Ampharos on its south-west one; this is its
    // centre, so it is what the prompt names when you stand ON it.
    {
        id: 'crossroads',
        x: 512,
        y: 309,
        nameKey: 'story.square.poi.crossroads.name',
        lines: ['story.square.poi.crossroads.1', 'story.square.poi.crossroads.2'],
    },
    // The walled grove's east wall, west of the north road.
    {
        id: 'grove',
        x: 458,
        y: 70,
        nameKey: 'story.square.poi.grove.name',
        lines: ['story.square.poi.grove.1', 'story.square.poi.grove.2'],
    },
    // The still water ringing the north-east grove, beside the north
    // signpost.
    {
        id: 'moat',
        x: 566,
        y: 60,
        nameKey: 'story.square.poi.moat.name',
        lines: ['story.square.poi.moat.1', 'story.square.poi.moat.2'],
    },
    // The green-capped post west of the bank's leaf house. For a signed-in
    // player it is also the door to the Gifts list (`SQUARE_MAILBOX_KEY`);
    // these lines are what everyone else hears.
    {
        id: 'mailbox',
        x: 603,
        y: 224,
        nameKey: 'story.square.poi.mailbox.name',
        lines: ['story.square.poi.mailbox.1', 'story.square.poi.mailbox.2'],
    },
    // The pointed rock on the grass north-east of Kangaskhan's storage.
    {
        id: 'stone',
        x: 377,
        y: 384,
        nameKey: 'story.square.poi.stone.name',
        lines: ['story.square.poi.stone.1', 'story.square.poi.stone.2'],
    },
    // The stump at the forest's edge, east of the south road.
    {
        id: 'stump',
        x: 552,
        y: 627,
        nameKey: 'story.square.poi.stump.name',
        lines: ['story.square.poi.stump.1', 'story.square.poi.stump.2'],
    },
    // The river under the bridge's south rail — Lotad has the north side.
    {
        id: 'river',
        x: 149,
        y: 345,
        nameKey: 'story.square.poi.river.name',
        lines: ['story.square.poi.river.1', 'story.square.poi.river.2'],
    },
];

/**
 * The line set a townsfolk speaks from now: the first whose `requires`
 * holds, in order. With no conditions (the save could not be read) only an
 * ungated set can hold. Null when none does, and then they are not there.
 */
export function townsfolkLineSet(
    row: SquareTownsfolk,
    conditions: ChatterConditions | null,
): TownsfolkLineSet | null {
    if (row.response.kind !== 'talk') return null;
    return (
        row.response.sets.find(
            set => !set.requires || (conditions !== null && requiresMet(set.requires, conditions)),
        ) ?? null
    );
}

/**
 * Is this townsfolk in the square right now? An emote one always is; a talk
 * one when a line set holds.
 */
export function townsfolkPresent(
    row: SquareTownsfolk,
    conditions: ChatterConditions | null,
): boolean {
    return row.response.kind !== 'talk' || townsfolkLineSet(row, conditions) !== null;
}

/** Who stands there under `set`: the row's own species and coat, overridden by the set's. */
export function townsfolkLook(row: SquareTownsfolk, set?: TownsfolkLineSet | null): TownsfolkLook {
    const sprite = set?.sprite;
    return {
        species: sprite?.species ?? row.species,
        dexNo: sprite?.dexNo ?? row.dexNo,
        variant: { ...sprite?.variant },
    };
}

/** Do two looks draw the same sprite? What decides whether a set may change mid-visit. */
export function sameTownsfolkLook(a: TownsfolkLook, b: TownsfolkLook): boolean {
    return (
        a.species === b.species &&
        a.dexNo === b.dexNo &&
        spriteVariantKey(a.variant) === spriteVariantKey(b.variant)
    );
}

/** The sprite id a look loads: the dex number, four digits. */
export function townsfolkSpriteId(look: Pick<TownsfolkLook, 'dexNo'>): string {
    return String(look.dexNo).padStart(4, '0');
}

/**
 * A townsfolk as the interactable the scene registers once their sprite is
 * up, speaking `set` (`townsfolkLineSet`'s pick; by default the one that
 * holds with nothing known, i.e. the fallback) with the face of the look it
 * carries. An emote townsfolk ignores `set`.
 */
export function townsfolkInteractable(
    row: SquareTownsfolk,
    set: TownsfolkLineSet | null = townsfolkLineSet(row, null),
): DistrictInteractable {
    const look = townsfolkLook(row, set);
    const key = interactableKey('npc', HUB_DESCRIPTOR.key, row.id);
    const label = { key: row.prompt ?? TALK_TO_KEY, speciesParams: { name: look.species } };
    if (row.response.kind !== 'talk') {
        return { key, x: row.x, y: row.y, label, response: row.response };
    }
    return {
        key,
        x: row.x,
        y: row.y,
        label,
        response: {
            kind: 'talk',
            lines: set?.lines ?? [],
            ...(set?.pick ? { pick: set.pick } : {}),
            ...(set?.choice ? { choice: set.choice } : {}),
            // The set's coat speaks too: the blue Psyduck's face is the blue one.
            speaker: {
                species: look.species,
                dexNo: look.dexNo,
                ...(look.variant.shiny || look.variant.variantId
                    ? { variant: {
                        ...(look.variant.shiny ? { shiny: true } : {}),
                        ...(look.variant.variantId ? { variantId: look.variant.variantId } : {}),
                    } }
                    : {}),
            },
        },
    };
}

/**
 * Smeargle's look studio (owner playtest 2026-11-21): his interactable key.
 * `[E]` here plays his greeting like any talk and then opens the player's
 * own card in Edit look (`HubWorldScene.interactWith`), the way the mailbox
 * opens the Gifts list. The studio is Edit look itself: no shop, no prices,
 * nothing new to own, only what the player already wears or may wear.
 */
export const SQUARE_STUDIO_KEY = interactableKey('npc', HUB_DESCRIPTOR.key, 'smeargle');

/**
 * The mailbox's interactable key. Player gifts (#2662) wait in it: for a
 * signed-in player `[E]` here opens the Gifts list instead of the landmark's
 * line (`HubWorldScene.interactWith`), so the row stays a plain talk and a
 * player with no account hears what it always said.
 */
export const SQUARE_MAILBOX_KEY = interactableKey('poi', HUB_DESCRIPTOR.key, 'mailbox');

/** A landmark as an interactable: narration, no face, no body to turn. */
export function poiInteractable(row: SquarePoi): DistrictInteractable {
    return {
        key: interactableKey('poi', HUB_DESCRIPTOR.key, row.id),
        x: row.x,
        y: row.y,
        label: { key: row.nameKey },
        response: { kind: 'talk', lines: row.lines, faceSpeaker: false },
    };
}
