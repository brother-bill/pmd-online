import { Scenes } from '../enums/scenes';
import { isPresentable, ZONE_REGISTRY } from './zones/zone-registry';
import type { LoadingTitle } from '../../core/services/scene/scene-loading.service';
import { REGION_ICON_IDS, type RegionIconId } from '../components/region-icon/region-icon.types';
import { DUNGEON_REGISTRY } from './dungeon-registry';
import { PIT_NAME } from './pit-config';
import { REGIONS, placementFor, type RegionDef } from './regions/regions.config';
import { EVENSONG_PLACE_ID, storyPlaceNameKey } from './regions/story-places';

/**
 * What the loading curtain's title card names, per scene (doc 66 §2).
 *
 * A place you walk into is named the way the party sidebar names it, in
 * full; a screen that is not a place (the menu, the quiz, the beach's cold
 * open, which has its own opening) gets a plain curtain, and so does the
 * dungeon, whose card is the dungeon and floor and is titled by the scene
 * itself once the run says which (`DungeonScene.beginFloorEntry`).
 *
 * `scene-loading-paths.spec.ts` fails on a scene key with no row here, so a
 * new scene has to decide.
 */
export const LOADING_PLACE_KEYS: Readonly<Record<Scenes, string | null>> = {
    [Scenes.Boot]: null,
    [Scenes.Preloader]: null,
    [Scenes.Intro]: null,
    [Scenes.Title]: null,
    [Scenes.MainMenu]: null,
    [Scenes.PersonalityQuiz]: null,
    [Scenes.BeachIntro]: null,
    [Scenes.MapPreview]: null,
    [Scenes.Dungeon]: null,
    [Scenes.HubWorld]: 'story.loading.place.hub',
    [Scenes.Plot]: 'story.loading.place.plot',
    [Scenes.HomeRoom]: 'story.loading.place.home',
    [Scenes.Zone]: 'story.loading.place.zone',
    [Scenes.DistrictNorth]: 'story.loading.place.north',
    [Scenes.DistrictSouth]: 'story.loading.place.south',
    [Scenes.Club]: 'story.loading.place.club',
    [Scenes.Restaurant]: 'story.loading.place.restaurant',
    [Scenes.Colosseum]: 'story.loading.place.colosseum',
    [Scenes.GuildHall]: 'story.loading.place.guildHall',
    [Scenes.PostOffice]: 'story.loading.place.postOffice',
    // Region maps are titled by their region (`loadingTitleFor`, R4); this
    // row is only the fallback for a key no region names.
    [Scenes.RegionSaltlight]: 'story.loading.place.zone',
    [Scenes.RegionSkyreach]: 'story.loading.place.zone',
    [Scenes.RegionHalfturn]: 'story.loading.place.zone',
    [Scenes.RegionObservatory]: 'story.loading.place.zone',
    [Scenes.RegionHarrowfield]: 'story.loading.place.zone',
    [Scenes.RegionLastlight]: 'story.loading.place.zone',
    // A story set is reached only by a story's hand-off, under its fade. The
    // hideout is titled by its own place; the summit is a plain curtain.
    [Scenes.SetHideout]: 'story.loading.place.hideout',
    [Scenes.SetTemporalSummit]: null,
    // Evensong is no region, so no region names it: its own name does.
    [Scenes.RegionEvensong]: storyPlaceNameKey(EVENSONG_PLACE_ID) ?? 'story.loading.place.zone',
};

/**
 * Scenes that make their own entrance and are never put under the curtain:
 * the title screen fades up out of the intro film's white wash, or out of
 * black from the preloader (doc 40 §3), and a black card between the film's
 * last frame and that fade is exactly the cut it exists to avoid.
 */
export const OWN_ENTRANCE: ReadonlySet<string> = new Set([Scenes.Title]);

function regionIcon(id: string | undefined): RegionIconId | undefined {
    return id && (REGION_ICON_IDS as readonly string[]).includes(id) ? (id as RegionIconId) : undefined;
}

/**
 * The region icon for a dungeon floor's card (doc 69 R4): the Pit's own icon
 * (by the name it titles the card with), else its region's, by `dungeonId`
 * when the caller has one (the name is translated) and by English name if not.
 */
export function dungeonCardRegion(dungeonName: string, dungeonId?: string): RegionIconId | undefined {
    if (dungeonName === PIT_NAME) return 'pit';
    const def = DUNGEON_REGISTRY.find(entry =>
        dungeonId !== undefined ? entry.id === dungeonId : entry.displayName === dungeonName);
    return def ? regionIcon(placementFor(def.id)?.regionId) : undefined;
}

/** The title card for a handoff to `target` with `data`, or null for a plain curtain. */
export function loadingTitleFor(target: string, data?: object, regions: readonly RegionDef[] = REGIONS): LoadingTitle | null {
    // A region's own map (doc 69 R2) is named by the region, under its icon.
    const region = regions.find(entry => entry.mapSceneKey === target);
    if (region) return { place: { key: `${region.keyBase}.name` }, regionId: regionIcon(region.id) };
    if (target === Scenes.Zone) {
        // A friend area is named by its own row ("Dark Hill entrance"). A row
        // with no translated name carries a source id ("D31P41A"), which is
        // no title, so it gets the generic one.
        const slug = (data as { slug?: unknown } | undefined)?.slug;
        const row = ZONE_REGISTRY.find(entry => entry.slug === slug);
        if (row && isPresentable(row)) return { place: { key: row.nameKey } };
    }
    const key = LOADING_PLACE_KEYS[target as Scenes];
    return key ? { place: { key } } : null;
}
