import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import { TALK_TO_KEY, interactableKey } from '../district/district-interactables';
import type {
    DistrictInteractable,
    InteractableEmote,
    TalkLinePick,
} from '../district/district-interactables';
import { HUB_DESCRIPTOR } from './square-stations';

/**
 * Pokémon Square's townsfolk and points of interest (ticket #1887), as data.
 *
 * The owner's report was that the square, the map every session starts on,
 * reads as a dozen counters on an empty lawn: walk anywhere that is not a
 * station and `[E]` has nothing to say. These are the things in between —
 * eight neighbours who stand beside the roads and talk, and seven landmarks
 * the painting already draws (the crossroads stone, the walled grove, the
 * mailbox, the river…) that now answer when you walk up to them. Every one
 * of them is unique to this map: no species here is a keeper, a sitter, the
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
     * row carries only the lines and how they are picked.
     */
    response: { kind: 'talk'; lines: readonly string[]; pick?: TalkLinePick } | InteractableEmote;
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

export const SQUARE_TOWNSFOLK: readonly SquareTownsfolk[] = [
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
            lines: [
                'story.square.townsfolk.lotad.1',
                'story.square.townsfolk.lotad.2',
                'story.square.townsfolk.lotad.3',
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
            lines: [
                'story.square.townsfolk.sentret.1',
                'story.square.townsfolk.sentret.2',
                'story.square.townsfolk.sentret.3',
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
            lines: [
                'story.square.townsfolk.starly.1',
                'story.square.townsfolk.starly.2',
                'story.square.townsfolk.starly.3',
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
            pick: 'daily',
            lines: [
                'story.square.townsfolk.pachirisu.1',
                'story.square.townsfolk.pachirisu.2',
                'story.square.townsfolk.pachirisu.3',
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
            pick: 'daily',
            lines: [
                'story.square.townsfolk.buizel.1',
                'story.square.townsfolk.buizel.2',
                'story.square.townsfolk.buizel.3',
            ],
        },
    },
    // On the doorstep of the south-east leaf house, beside the clay pot, with
    // Xatu's red dome in view.
    {
        id: 'smeargle',
        species: 'Smeargle',
        dexNo: 235,
        x: 752,
        y: 474,
        facing: 'left',
        response: {
            kind: 'talk',
            lines: [
                'story.square.townsfolk.smeargle.1',
                'story.square.townsfolk.smeargle.2',
                'story.square.townsfolk.smeargle.3',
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
        x: 402,
        y: 548,
        facing: 'up',
        response: {
            kind: 'talk',
            lines: [
                'story.square.townsfolk.shroomish.1',
                'story.square.townsfolk.shroomish.2',
                'story.square.townsfolk.shroomish.3',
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
    // The green-capped post west of the bank's leaf house.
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

/** The sprite id a townsfolk loads: the dex number, four digits. */
export function townsfolkSpriteId(row: SquareTownsfolk): string {
    return String(row.dexNo).padStart(4, '0');
}

/** A townsfolk as the interactable the scene registers once their sprite is up. */
export function townsfolkInteractable(row: SquareTownsfolk): DistrictInteractable {
    const response = row.response;
    return {
        key: interactableKey('npc', HUB_DESCRIPTOR.key, row.id),
        x: row.x,
        y: row.y,
        label: { key: TALK_TO_KEY, speciesParams: { name: row.species } },
        response:
            response.kind === 'talk'
                ? { ...response, speaker: { species: row.species, dexNo: row.dexNo } }
                : response,
    };
}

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
