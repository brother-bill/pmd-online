import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { Scenes } from '../../../../shared/enums/scenes';
import { STORY_BGM } from '../../../../shared/config/music-registry';
import { GUILD_HALL_PLACE_KEY } from '../../../multiplayer/lib/location-label';
import type { Direction8 } from '../../../../shared/types/grid';

/**
 * The Lampkeepers' Guild's hall (R83), as data.
 *
 * The owner, on the A1-4 induction: "Is that area visitable in the hub world?
 * it would be nice if the guild in the guild grounds north of the hub would
 * take you to that area in that cutscene (the billboard in that map can be
 * used for the guild dialog that currently opens when touching the guild
 * entrance in the north side)."
 *
 * So the room the induction is played in is a map now. Its painting is the
 * induction's own (`GUILD_INTERIOR_ZONE`, Explorers' "Guild middle level",
 * already on the CDN), drawn 1:1 like every town painting, and
 * `public/maps/guild-hall.json` adds what a walkable map needs: colliders
 * from a hand-drawn floor mask (`author:zone-collision`), the walls, the
 * back wall's hedges, the ladder's alcove, the sign and the stone seat
 * ruled out, and four points on its "Stations" layer.
 *
 * The floor is Sentret's (doc 87 §3.2): the induction's clerk keeps the
 * hall and runs Sentry Duty, while Ampharos keeps his desk in the square
 * and comes into the hall only in scenes (the induction's entrance).
 *
 * It is NOT a zone visit: the painting is reused, the zone registry row is
 * not entered, and `ZoneAccessService` stays uncalled as the owner wants.
 *
 * Phaser- and Angular-free for the reason `guild-grounds-stations.ts` is:
 * the reach spec walks these rows over the frozen collider fixture
 * (`pnpm run emit:map-obstacles guild-hall`).
 */

export type GuildHallStationKey = 'noticeboard' | 'guildRoll' | 'clerk';

/** The presence `zoneId` the hall sends (see its `scene-registry.ts` row). */
export const GUILD_HALL_ZONE_ID = 'guild-hall';


/** The painting: the induction's (`GUILD_INTERIOR_ZONE`'s registry row, held equal by its spec). */
export const GUILD_HALL_IMAGE = 'feature/zone/eos/g01p03a-png-878/frame0.png';

export const GUILD_HALL_STATIONS: readonly DistrictStationDef<GuildHallStationKey>[] = [
    // The left notice board on the back wall, the one the induction's clerk
    // works and the partner runs off to ("The board! Jobs! US!"). The owner's
    // "billboard": walking up to it opens the Team Log, which is what the
    // tree-hut door opened before it became a door. The point is on the
    // board's foot, inside the wall, so it is read from the floor in front.
    {
        key: 'noticeboard',
        anchor: 'noticeboard',
        x: 251,
        y: 178,
        labelKey: 'story.district.guildHall.station.noticeboard',
    },
    // The right-hand board, the left one's twin across the ladder: the
    // Guild Roll (doc 87 §6; owner, 2026-12-09: there is no separate guild
    // hall, this hall is where every player guild is registered). Walking up
    // opens the roll (`GuildRollDialogComponent`). Mirrored from the left
    // board about the room's middle, on its foot inside the wall, so it is
    // read from the floor gap in front of it.
    {
        key: 'guildRoll',
        anchor: 'guildRoll',
        x: 445,
        y: 178,
        labelKey: 'story.district.guildHall.station.guildRoll',
    },
    // Sentret, the induction's clerk (`GUILD_INTERIOR_MARKS.clerk`), on the
    // floor in front of the left board it works, facing the room. Walking up
    // offers Sentry Duty (doc 87 §5). Open floor, so walking into Sentret
    // trades places.
    {
        key: 'clerk',
        anchor: 'clerk',
        x: 272,
        y: 240,
        labelKey: 'story.district.guildHall.station.clerk',
        npcId: '0161',
        npcName: 'Sentret',
        swappable: true,
    },
];

/**
 * The player's Guild's corner (doc 102 §4 idea 1), world px. The banner hangs
 * on the post left of the Guild Roll's board: `corner` is the top left of its
 * art (`GUILD_BANNER_SIZE`), its nail in the middle of the post, and `foot` its
 * walk-up point at the wall's foot.
 * Under it are the four spots a guildmate's Pokémon stands on: open floor,
 * clear of both boards' and Sentret's walk-ups, each reached from the spawn
 * (`district-station-reach.spec.ts`). Nothing there is solid.
 */
export const GUILD_CORNER_BANNER = { corner: { x: 380, y: 104 }, foot: { x: 396, y: 196 }, labelLiftPx: 96 } as const;

/**
 * Idea 2's two pictures there, by the top middle of each: the week's lamps on
 * the beam over the Guild Roll's board, above its papers, and the pennants on
 * their cords right under the banner. Both are scenery on the wall.
 */
export const GUILD_CORNER_LAMPS = { x: 446, y: 132 } as const;
export const GUILD_CORNER_PENNANTS = { x: 396, y: 155 } as const;

/**
 * Idea 8's book, open on the rug before the stone seat: the top middle of its
 * art (`GUILD_BOOK_SIZE`), and the walk-up point on it. The rug is off the
 * walkable floor, so it is read from beside it and nobody walks over it.
 */
export const GUILD_CORNER_BOOK = { x: 516, y: 258, foot: { x: 516, y: 268 }, labelLiftPx: 24 } as const;

export const GUILD_CORNER_SPOTS: readonly { x: number; y: number; facing: Direction8 }[] = [
    { x: 404, y: 238, facing: 'down' },
    { x: 452, y: 246, facing: 'down' },
    { x: 418, y: 276, facing: 'down-right' },
    { x: 488, y: 268, facing: 'down-left' },
];

/**
 * A4-7a's marks in the hall (doc 71 §10, `guild-hall-names-cutscene.ts`),
 * world px, which are the painting's own: Ampharos with his list at the foot
 * of the ladder (the induction's Guildmaster mark, the hall's head of the
 * room), the guild's Sentret on its own clerk mark by the left board, and
 * below them on the cobbles Team Rascal either side of the pair, everyone
 * looking up at Ampharos. Nib floats between the guild and the gang, so that
 * "Everyone: Nib." turns the whole room to one point. Every body but Nib
 * (a floater, `air`) stands on floor-colored pixels, clear of the others and
 * above the story box (`guild-hall-names.spec.ts`).
 */
export const GUILD_HALL_NAMES_MARKS = {
    ampharos: { at: { x: 344, y: 228 }, facing: 'down' },
    sentret: { at: { x: 272, y: 240 }, facing: 'down-right' },
    nib: { at: { x: 308, y: 250 }, facing: 'down' },
    sableye: { at: { x: 300, y: 280 }, facing: 'up' },
    hero: { at: { x: 332, y: 276 }, facing: 'up' },
    partner: { at: { x: 360, y: 276 }, facing: 'up' },
    zangoose: { at: { x: 388, y: 280 }, facing: 'up-left' },
} as const satisfies Record<string, { at: { x: number; y: number }; facing: Direction8 }>;

/**
 * Sentret's greetings, the next one each time it is spoken to in a visit,
 * before Sentry Duty is offered: the induction's clerk (forms, and the pen
 * that always comes back), pointing out the two boards on the back wall.
 */
export const SENTRET_GREETINGS: readonly string[] = [
    'story.district.guildHall.clerk.greeting.1',
    'story.district.guildHall.clerk.greeting.2',
    'story.district.guildHall.clerk.greeting.3',
];

/**
 * The hall. Interiors take no `lighting` (no outdoor controller or cycle).
 * Town zoom 3, which shows the whole room on a 1080p view and follows the
 * walker on a smaller one. The music is the guild's theme, the induction's
 * and the Guild Grounds' own, so walking in does not change the track.
 */
export const GUILD_HALL_DESCRIPTOR: DistrictDescriptor = {
    key: Scenes.GuildHall,
    mapJson: 'maps/guild-hall.json',
    image: GUILD_HALL_IMAGE,
    zoom: 3,
    bgm: STORY_BGM.guild,
    presence: 'zone',
    // What a party card names the place by (`location-label.ts`'s town
    // rooms), since the presence is a `zone`.
    placeKey: GUILD_HALL_PLACE_KEY,
    stationsOnMap: true,
    // The `spawn` point: on the cobbles at the front of the hall, a step
    // above the way out, looking in at the room. It is the foot of the
    // stairs up to the square (doc 87 §3.2, Behavior (decided): the spawn
    // stays, and the front of the room is where the stairs come down), so
    // coming down them from the square lands here. (The Guild Grounds' door
    // led here too until G-5 made it the post office's, doc 87 §2.)
    spawnDefault: { x: 352, y: 300 },
    spawns: { [Scenes.HubWorld]: 'spawn' },
    spawnFacings: { [Scenes.HubWorld]: 'up' },
    exits: {
        /**
         * Up the stairs to the square, walking down off the front of the
         * hall (the map's `grounds` rect, across the foot of the cobbles,
         * its name kept from when this way out led to the Guild Grounds).
         * Doc 87 §3.2: the hall's way out goes up the stairs whichever way
         * the player came in, and the square stands them at the stairs'
         * top (`HUB_DESCRIPTOR.spawns[GuildHall]`, each square's own point).
         */
        grounds: {
            to: Scenes.HubWorld,
            spawnOnArrival: Scenes.GuildHall,
            intent: 'down',
            rect: { x: 320, y: 320, w: 64, h: 16 },
        },
    },
};
