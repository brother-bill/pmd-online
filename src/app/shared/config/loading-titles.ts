import { Scenes } from '../enums/scenes';
import { isPresentable, ZONE_REGISTRY } from './zone-registry';
import type { LoadingTitle } from '../../core/services/scene/scene-loading.service';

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
};

/**
 * Scenes that make their own entrance and are never put under the curtain:
 * the title screen fades up out of the intro film's white wash, or out of
 * black from the preloader (doc 40 §3), and a black card between the film's
 * last frame and that fade is exactly the cut it exists to avoid.
 */
export const OWN_ENTRANCE: ReadonlySet<string> = new Set([Scenes.Title]);

/** The title card for a handoff to `target` with `data`, or null for a plain curtain. */
export function loadingTitleFor(target: string, data?: object): LoadingTitle | null {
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
