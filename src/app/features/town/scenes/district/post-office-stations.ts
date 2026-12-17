import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { Scenes } from '../../../../shared/enums/scenes';
import { NORTH_BGM } from '../../../../shared/config/music-registry';
import { POST_OFFICE_PLACE_KEY } from '../../../multiplayer/lib/location-label';
import type { PostTab } from '../../ui/dialog/trade-post-dialog/trade-post-store';
import type { Direction8 } from '../../../../shared/types/grid';

/**
 * The Pelipper Post Office (doc 87 §2), as data.
 *
 * The owner, 2026-12-09: "the north Pelipper building becomes the Post
 * Office interior with two Pelippers; the landing Pelipper moves inside."
 * The room is G-1's `public/maps/postoffice.json`, drawn 1:1 on the owner's
 * Rescue Team painting (`feature/district/pelipper-post-office.png`, 368×296),
 * its colliders off a floor mask, and three points on its "Stations" layer:
 * the `spawn` inside the door, and the two birds behind the counter at its
 * two windows, each facing the other across it.
 *
 * The Trade Post is one dialog, shared out by which bird you speak to
 * (doc 87 §2.1, Behavior (decided)): the postmaster opens it on the Market
 * (his side: Market, Stall, Imports), the sorter on the Vault (his: Vault,
 * Parcels). The strip still shows all five.
 *
 * Phaser- and Angular-free for the reason `guild-grounds-stations.ts` is:
 * the reach spec walks these rows over the frozen collider fixture
 * (`pnpm run emit:map-obstacles postoffice`).
 */

export type PostOfficeStationKey = 'postmaster' | 'sorter';

/** The presence `zoneId` the post office sends (see its `scene-registry.ts` row). */
export const POST_OFFICE_ZONE_ID = 'post-office';

/** The owner's Rescue Team post office, cropped to the room (G-1). */
export const POST_OFFICE_IMAGE = 'feature/district/pelipper-post-office.png';

/** Pelipper's dex number, for both birds' portraits and sprites. */
export const PELIPPER_DEX_NO = 279;

/**
 * Each bird's speaker name in a story box. Both are Pelipper, so a line has
 * to say which one is talking in words, not by a portrait that is the same
 * face twice (`{{name}}` is the species, through `speciesName`).
 */
export const POST_OFFICE_SPEAKER_KEYS: Readonly<Record<PostOfficeStationKey, string>> = {
    postmaster: 'story.district.postOffice.postmaster.name',
    sorter: 'story.district.postOffice.sorter.name',
};

/** The counter each bird opens the Trade Post on (doc 87 §2.1). */
export const POST_OFFICE_OPENING_TAB: Readonly<Record<PostOfficeStationKey, PostTab>> = {
    postmaster: 'market',
    sorter: 'vault',
};

export const POST_OFFICE_STATIONS: readonly DistrictStationDef<PostOfficeStationKey>[] = [
    // The postmaster, the Landing's Pelipper, moved in with his lines and
    // his introduction: the left window, behind the counter. Spoken to
    // across it from the floor in front, so not swappable.
    {
        key: 'postmaster',
        anchor: 'postmaster',
        x: 176,
        y: 160,
        labelKey: 'story.district.postOffice.station.postmaster',
        npcId: '0279',
        npcName: 'Pelipper',
        feature: 'post',
        cast: 'post',
    },
    // The sorter, his coworker (doc 87 §2.3): the right window.
    {
        key: 'sorter',
        anchor: 'sorter',
        x: 232,
        y: 160,
        labelKey: 'story.district.postOffice.station.sorter',
        npcId: '0279',
        npcName: 'Pelipper',
        feature: 'post',
    },
];

/** Which way each bird idles when the map's point does not say: at the other, across the counter. */
export const POST_OFFICE_FACINGS: Readonly<Record<PostOfficeStationKey, Direction8>> = {
    postmaster: 'down-right',
    sorter: 'down-left',
};

/** One line in a walk-up: which bird says it. */
export interface PostOfficeLine {
    readonly by: PostOfficeStationKey;
    readonly key: string;
}

/**
 * What each bird says on a walk-up before the Post opens, the next turn each
 * time he is spoken to in a visit (`cycleLineIndex`): one line, or a
 * two-line exchange with the other bird (doc 87 §2.3). Two coworkers who do
 * not want to be there, need the pay and like each other: dry about the
 * job, never about each other, never at the player. The postmaster cites
 * postal regulation 7-C; the sorter counts down to the end of the shift.
 */
export const POST_OFFICE_TURNS: Readonly<Record<PostOfficeStationKey, readonly (readonly PostOfficeLine[])[]>> = {
    postmaster: [
        [{ by: 'postmaster', key: 'story.square.post.return.1' }],
        [{ by: 'postmaster', key: 'story.district.postOffice.postmaster.greeting.1' }],
        [
            { by: 'postmaster', key: 'story.district.postOffice.postmaster.greeting.2' },
            { by: 'sorter', key: 'story.district.postOffice.sorter.reply.2' },
        ],
        [
            { by: 'postmaster', key: 'story.district.postOffice.postmaster.greeting.3' },
            { by: 'sorter', key: 'story.district.postOffice.sorter.reply.3' },
        ],
    ],
    sorter: [
        [{ by: 'sorter', key: 'story.district.postOffice.sorter.greeting.1' }],
        [{ by: 'sorter', key: 'story.district.postOffice.sorter.greeting.2' }],
        [
            { by: 'sorter', key: 'story.district.postOffice.sorter.greeting.3' },
            { by: 'postmaster', key: 'story.district.postOffice.postmaster.reply.3' },
        ],
        [{ by: 'sorter', key: 'story.district.postOffice.sorter.greeting.4' }],
    ],
};

/**
 * What both birds say while the `post` gate is shut (the Charter and Gold
 * rank, or Buried Relic cleared): the feature's own `.closed` line. The door
 * is always open; the counter is not.
 */
export const POST_OFFICE_CLOSED_LINE = 'story.square.post.closed';

/**
 * The room. An interior takes no `lighting` (no outdoor controller or
 * cycle). Town zoom 3, like the hall. The music is the Guild Grounds' track
 * (doc 87 §2.4, Behavior (decided): the catalog has no post office theme),
 * so walking in through the Grounds' door changes nothing.
 */
export const POST_OFFICE_DESCRIPTOR: DistrictDescriptor = {
    key: Scenes.PostOffice,
    mapJson: 'maps/postoffice.json',
    image: POST_OFFICE_IMAGE,
    zoom: 3,
    // The room is 368×296 at zoom 3, short of every view, and its walls
    // mirrored into the margin read as the painting tiling (owner
    // 2026-12-17, #6940): a plain black margin round the centered room.
    letterboxMargin: 'black',
    bgm: NORTH_BGM,
    presence: 'zone',
    // What a party card names the place by (`location-label.ts`'s town
    // rooms), since the presence is a `zone`.
    placeKey: POST_OFFICE_PLACE_KEY,
    stationsOnMap: true,
    // The `spawn` point: inside the door, a step above the way out, looking
    // up at the counter.
    spawnDefault: { x: 192, y: 256 },
    spawns: { [Scenes.DistrictNorth]: 'spawn' },
    spawnFacings: { [Scenes.DistrictNorth]: 'up' },
    exits: {
        /**
         * Out of the door and back onto the Guild Grounds, walking down off
         * the front of the room (the map's `grounds` rect). The Grounds stand
         * the player outside the Pelipper door (`NORTH_DESCRIPTOR`'s
         * `post-office-door`).
         */
        grounds: {
            to: Scenes.DistrictNorth,
            spawnOnArrival: Scenes.PostOffice,
            intent: 'down',
            rect: { x: 168, y: 280, w: 48, h: 16 },
        },
    },
};
