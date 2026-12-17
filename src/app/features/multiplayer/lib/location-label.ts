/**
 * Where a party member is, in words (doc 69 §8.1, ticket R1).
 *
 * ONE function, so the party status dialog, the HUD's party cards and the
 * gate's setting-out strip never disagree about where somebody is. It reads
 * the coarse `location` every build sends, and the two party-only fields a
 * newer build adds: `dungeonId` ("Mt. Faraway B6F" instead of "B6F") and
 * `placeKey` (a region map's region, a story place such as Evensong, or a
 * town room such as the guild hall). Anything it
 * cannot resolve falls back to what an older build would have said.
 */
import { dungeonNameById } from '../../../shared/config/dungeon-registry';
import { PIT_ID, pitName } from '../../../shared/config/pit-config';
import { RAID_ID } from '../../../shared/config/raid-config';
import { getRegion, placementFor } from '../../../shared/config/regions/regions.config';
import { REGION_ICON_IDS, type RegionIconId } from '../../../shared/components/region-icon/region-icon.types';
import { locationKeyFor, type PresenceLocation } from '../../../shared/config/scene-registry';
import { storyPlaceNameKey } from '../../../shared/config/regions/story-places';

/**
 * The town's rooms whose presence is a `zone` (R83's guild hall: a presence
 * tag of its own is a contracts change), named on a party card by their
 * `placeKey` the way a region map is. Without a row the card would say
 * "Friend Area".
 */
export const GUILD_HALL_PLACE_KEY = 'guild-hall';
/** The Pelipper Post Office's (doc 87 §2.4), the hall's shape. */
export const POST_OFFICE_PLACE_KEY = 'post-office';
export const TOWN_PLACE_LABEL_KEYS: Readonly<Record<string, string>> = {
    [GUILD_HALL_PLACE_KEY]: 'story.party.location.guildHall',
    [POST_OFFICE_PLACE_KEY]: 'story.party.location.postOffice',
};

/** The presence fields the label reads: a structural slice of `PeerPresence`. */
export interface LocationLabelInput {
    readonly location?: PresenceLocation;
    readonly floor: number;
    readonly dungeonId?: string;
    readonly placeKey?: string;
}

export type LocationTranslate = (key: string, params?: Record<string, string | number>) => string;

/** The dungeon's name for a location line, or null when the id is unknown. */
export function dungeonNameFor(dungeonId: string | undefined, t: LocationTranslate): string | null {
    if (!dungeonId) return null;
    if (dungeonId === PIT_ID) return pitName(t);
    if (dungeonId === RAID_ID) return t('story.party.location.raid');
    return dungeonNameById(t, dungeonId);
}

/**
 * "Tiny Woods B3F", "B3F" (an older build, or an id this build does not
 * know), "Square", a region's name, … Missing `location` is an older
 * payload and reads as a dungeon floor, the same rule ghosts follow.
 */
export function locationLabelFor(presence: LocationLabelInput, t: LocationTranslate): string {
    const inDungeon = presence.location === undefined || presence.location === 'dungeon';
    if (inDungeon) {
        const floor = Math.max(0, Math.round(presence.floor));
        const dungeon = dungeonNameFor(presence.dungeonId, t);
        return dungeon
            ? t('story.party.location.dungeonFloor', { dungeon, floor })
            : t('story.party.location.floor', { floor });
    }
    const region = presence.placeKey ? getRegion(presence.placeKey) : undefined;
    if (region) return t(`${region.keyBase}.name`);
    // A story place walked like a region map (Evensong), which no region names.
    const storyPlace = storyPlaceNameKey(presence.placeKey);
    if (storyPlace) return t(storyPlace);
    const townPlace = presence.placeKey && Object.hasOwn(TOWN_PLACE_LABEL_KEYS, presence.placeKey)
        ? TOWN_PLACE_LABEL_KEYS[presence.placeKey]
        : undefined;
    if (townPlace) return t(townPlace);
    const key = locationKeyFor(presence.location);
    return key ? t(key) : t('story.party.location.floor', { floor: presence.floor });
}

function asIcon(id: string | undefined): RegionIconId | null {
    return id && (REGION_ICON_IDS as readonly string[]).includes(id) ? (id as RegionIconId) : null;
}

/**
 * The region icon beside a location line (doc 69 §8.2, ticket R4): the
 * dungeon's region (the Pit's and the raid's own icons), a region map's
 * region, or null in town, where the words say enough. Decorative: the
 * label beside it always names the place.
 */
export function locationRegionIcon(presence: LocationLabelInput): RegionIconId | null {
    const inDungeon = presence.location === undefined || presence.location === 'dungeon';
    if (inDungeon) {
        if (presence.dungeonId === PIT_ID) return 'pit';
        if (presence.dungeonId === RAID_ID) return 'raid';
        return asIcon(presence.dungeonId ? placementFor(presence.dungeonId)?.regionId : undefined);
    }
    return asIcon(presence.placeKey ? getRegion(presence.placeKey)?.id : undefined);
}
