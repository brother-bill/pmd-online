import type { WorldRoomKey } from '@singularity/pmd-contracts';
import { Scenes } from '../../../shared/enums/scenes';
import type { TownFeatureId } from '../../../shared/config/town/town-features';

/**
 * Fast travel between the town's places (wiki comments, owner reply
 * 2026-12-09: "fast travel and qol building stuff will be looked at"; the
 * long walk to Spinda's Café, #6030).
 *
 * The town menu's Travel page lists these rows. Picking one takes the player
 * there the way a road would: the same fade, the same handoff, and the
 * arrival a road or a door ALREADY lands on (`from`), so no new spawn point
 * exists and every one of them is a point `station-reach` and the map
 * audits already stand the walker on. A stop on the map the player is
 * standing on is a fade in place to that arrival.
 *
 * A stop is open on the terms its road or door is open, never on terms of
 * its own: the camp on its road's beat (`SQUARE_ROADS`' `square.plot`), the
 * café on its door's town feature (`FeatureGateService.isRemembered`), and
 * the rest whenever their road is walkable, which is always. A stop never
 * opens a place a player could not walk to.
 */
export type TownTravelId = 'square' | 'camp' | 'grounds' | 'guild' | 'cafe' | 'landing';

export interface TownTravelStop {
    readonly id: TownTravelId;
    /** The scene the stop is on. */
    readonly scene: Scenes;
    /**
     * The arrival on that scene (`DistrictMapData`'s `from`): the road or
     * door a player walking there would come in by.
     */
    readonly from: string;
    /** The scenes that count as "here" for this stop (its row says You are here). */
    readonly here: readonly Scenes[];
    /** The story beat the stop's road opens on (absent: always open). */
    readonly beat?: string;
    /** The town feature the stop's door opens on (absent: always open). */
    readonly feature?: TownFeatureId;
    /**
     * The Zosma room a player at this stop stands in (doc 50 §15, #6462):
     * its row shows that room's population while the player is in Zosma.
     * Absent for a stop that is in no room (the Guild Hall is a `zone`
     * presence, the camp a plot).
     */
    readonly room?: WorldRoomKey;
}

/**
 * The stops, in the order the Travel page lists them: the square first,
 * then the maps off it clockwise from the west road, each room's door after
 * its map. Whiscash Pond and the Trade Post are on the Landing, the Kecleon
 * Shop in the square; their rows say so (`story.hub_menu.travel_stop.*`).
 */
export const TOWN_TRAVEL_STOPS: readonly TownTravelStop[] = [
    // The square's middle, as the main menu's Play arrives (`'plaza'`): by
    // the Kecleon Shop, a few steps from every station.
    { id: 'square', scene: Scenes.HubWorld, from: 'plaza', here: [Scenes.HubWorld], room: 'hub' },
    // Along the west road, as the square's road lands (`'hub'`); open on
    // the road's own beat. The house is the camp's, so it is "here" too.
    {
        id: 'camp',
        scene: Scenes.Plot,
        from: 'hub',
        here: [Scenes.Plot, Scenes.HomeRoom],
        beat: 'square.plot',
    },
    // Up the north road, in at the Guild Grounds' south opening.
    { id: 'grounds', scene: Scenes.DistrictNorth, from: 'hub', here: [Scenes.DistrictNorth], room: 'north' },
    // At the top of the guild's stairs in the square, east of Ampharos's
    // shop (the hall's way back up, doc 87 §3.2).
    { id: 'guild', scene: Scenes.HubWorld, from: Scenes.GuildHall, here: [Scenes.GuildHall] },
    // Out of the café's door, on the picnic lawn (the café's way back), on
    // the door's own gate.
    {
        id: 'cafe',
        scene: Scenes.DistrictNorth,
        from: Scenes.Restaurant,
        here: [Scenes.Restaurant],
        feature: 'restaurant',
        room: 'restaurant',
    },
    // Down the south road, at the top of the beach path: the pond, the
    // Trade Post and the spring are one screen.
    { id: 'landing', scene: Scenes.DistrictSouth, from: 'hub', here: [Scenes.DistrictSouth], room: 'south' },
];

/** The stop with this id, or undefined for an id that is not one. */
export function townTravelStop(id: string): TownTravelStop | undefined {
    return TOWN_TRAVEL_STOPS.find(stop => stop.id === id);
}

/** Is `sceneKey` this stop's place (its row says You are here)? */
export function isTravelStopHere(stop: TownTravelStop, sceneKey: string | undefined): boolean {
    return sceneKey !== undefined && (stop.here as readonly string[]).includes(sceneKey);
}

/** The i18n key of a stop's name. */
export function travelStopNameKey(id: TownTravelId): string {
    return `story.hub_menu.travel_stop.${id}.name`;
}

/** The i18n key of the line saying what is at a stop. */
export function travelStopDetailKey(id: TownTravelId): string {
    return `story.hub_menu.travel_stop.${id}.detail`;
}
