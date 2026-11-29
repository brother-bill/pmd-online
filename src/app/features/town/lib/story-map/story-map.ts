/**
 * The map in a cutscene (owner playtest 2026-11-29: "There is also constant
 * talk about this map. it would be nice if we showed the map to the player on
 * screen sometimes"). A scene whose lines talk about the map brings the world
 * map up over itself, framed as a parchment, and the dialogue goes on over
 * it: `StoryMapStage.show(view)` as a line comes up (a `cueLines` cue), and
 * `hide()` a line or two later. `StoryMapOverlayComponent` draws it.
 *
 * A view is the world map (doc 41: the painting, the nodes, the roads) and
 * up to five kinds of mark on it, each optional:
 * - **highlight**: regions ringed in gold, named under their emblem;
 * - **pins**: `here` (a flag: where the team is), `goal` (where it is
 *   going) and `unknown` (a question mark: the blank corner);
 * - **gray**: patches of the quiet over regions, which can `spread` (grow
 *   in as the map comes up) or `recede` (pull back as it does);
 * - **route**: a dotted line drawn from the first place to the last, through
 *   each between, in Alakazam's hand;
 * - **closeUp**: a regional close-up in the parchment's corner, the
 *   region's own painting (`REGION_PAINTINGS`: the six region maps). A
 *   region without a map has no close-up, and asking for one is a spec
 *   failure (`story-map.spec.ts`), not a blank frame.
 *
 * Every mark is also said in words (`storyMapSummary`), announced politely
 * as the map comes up: the art is never the only place a fact lives.
 *
 * Pure and Phaser-free: the views are data, the scenes cue them, and the
 * story browser's Script tab names them as stage directions.
 */
import type { REGION_ICON_REGION_IDS } from '../../../../shared/components/region-icon/region-icon.types';
import { getRegion } from '../../../../shared/config/regions/regions.config';
import {
    WORLD_MAP,
    getWorldMapNode,
    worldMapRoadCurve,
} from '../../../../shared/config/town/world-map.config';
import { REGION_PAINTINGS } from '../../scenes/region/region-paintings';

/** A place on the map: a region, or the town the road starts from. */
export type StoryMapPlace = (typeof REGION_ICON_REGION_IDS)[number] | 'square';

/** What a pin says. Each is its own SHAPE, not only its own color (1.4.1). */
export type StoryMapPinKind = 'here' | 'goal' | 'unknown';

export interface StoryMapPin {
    readonly at: StoryMapPlace;
    readonly kind: StoryMapPinKind;
}

/** Whose map the parchment is: its title plate. */
export type StoryMapTitle = 'alakazam' | 'gate' | 'guild';

export interface StoryMapView {
    /** A stable id: what the overlay keys its entry on, and what specs name. */
    readonly id: string;
    readonly title: StoryMapTitle;
    readonly highlight?: readonly StoryMapPlace[];
    readonly pins?: readonly StoryMapPin[];
    /** Where the quiet is. */
    readonly gray?: readonly StoryMapPlace[];
    /** The gray grows in as the map comes up: the quiet spreading. */
    readonly graySpreads?: boolean;
    /** Gray that pulls back as the map comes up (a coastline redrawn). */
    readonly grayRecedes?: readonly StoryMapPlace[];
    /** A road drawn from the first place to the last, through each between. */
    readonly route?: readonly StoryMapPlace[];
    /** A regional close-up: that region's own painting, in the corner. */
    readonly closeUp?: StoryMapPlace;
}

/**
 * What a cutscene's context offers its scene: show a view (replacing any up)
 * and take it down. Both return at once: the overlay fades on its own, and
 * a cue never holds the box. The district's story host takes the map down
 * when the scene ends however it ends, so a scene that is left early never
 * leaves a map up.
 */
export interface StoryMapStage {
    show(view: StoryMapView): void;
    hide(): void;
}

// ─── Resolution: a view as stage coordinates (the 1920x1080 map stage) ───

export interface StoryMapPoint {
    readonly id: StoryMapPlace;
    readonly x: number;
    readonly y: number;
}

export interface StoryMapGrayPatch extends StoryMapPoint {
    readonly r: number;
    /** `spread`: grows in; `recede`: pulls back; `still`: is simply there. */
    readonly motion: 'spread' | 'recede' | 'still';
}

export interface StoryMapCloseUp {
    readonly place: StoryMapPlace;
    /** CDN key of the region map's painting. */
    readonly painting: string;
}

export interface ResolvedStoryMap {
    readonly highlights: readonly StoryMapPoint[];
    readonly pins: readonly (StoryMapPoint & { readonly kind: StoryMapPinKind })[];
    readonly gray: readonly StoryMapGrayPatch[];
    /** The route as one SVG path along the map's road curves; null without one. */
    readonly route: string | null;
    readonly closeUp: StoryMapCloseUp | null;
}

/** A gray patch's radius on the stage: a region's land blob, as the gate's placeholder draws it. */
export const STORY_MAP_GRAY_RADIUS = 150;

/** Where a place sits on the stage, or null for an id the map does not have. */
export function storyMapPoint(place: StoryMapPlace): StoryMapPoint | null {
    if (place === 'square') return { id: place, ...WORLD_MAP.squareAnchor };
    const node = getWorldMapNode(place);
    return node ? { id: place, x: node.x, y: node.y } : null;
}

/** The region map's painting for a place, or null when the region has no map. */
export function storyMapPainting(place: StoryMapPlace): string | null {
    if (place === 'square') return null;
    const scene = getRegion(place)?.mapSceneKey;
    if (!scene || !Object.hasOwn(REGION_PAINTINGS, scene)) return null;
    return REGION_PAINTINGS[scene as keyof typeof REGION_PAINTINGS];
}

/**
 * The route as one path: the gate map's road curve for each leg, joined, so
 * the line Alakazam draws follows the roads the gate draws.
 */
export function storyMapRoutePath(places: readonly StoryMapPlace[]): string | null {
    const points = places.map(storyMapPoint).filter((point): point is StoryMapPoint => point !== null);
    if (points.length < 2) return null;
    const legs = points.slice(1).map((to, i) => worldMapRoadCurve(points[i], to));
    // Each leg starts with its own "M x y"; after the first, the pen is already there.
    return [legs[0], ...legs.slice(1).map(leg => leg.replace(/^M \S+ \S+ /, ''))].join(' ');
}

function points(places: readonly StoryMapPlace[] | undefined): StoryMapPoint[] {
    return (places ?? []).map(storyMapPoint).filter((point): point is StoryMapPoint => point !== null);
}

/** A view as stage coordinates. Unknown places are left out, never drawn at 0,0. */
export function resolveStoryMap(view: StoryMapView): ResolvedStoryMap {
    const receding = new Set(view.grayRecedes ?? []);
    const gray: StoryMapGrayPatch[] = [
        ...points(view.gray).map(point => ({
            ...point,
            r: STORY_MAP_GRAY_RADIUS,
            motion: view.graySpreads ? ('spread' as const) : ('still' as const),
        })),
        ...points([...receding].filter(place => !(view.gray ?? []).includes(place))).map(point => ({
            ...point,
            r: STORY_MAP_GRAY_RADIUS,
            motion: 'recede' as const,
        })),
    ];
    const painting = view.closeUp ? storyMapPainting(view.closeUp) : null;
    return {
        highlights: points(view.highlight),
        pins: (view.pins ?? []).flatMap(pin => {
            const point = storyMapPoint(pin.at);
            return point ? [{ ...point, kind: pin.kind }] : [];
        }),
        gray,
        route: view.route ? storyMapRoutePath(view.route) : null,
        closeUp: view.closeUp && painting ? { place: view.closeUp, painting } : null,
    };
}

// ─── Words (WCAG 1.1.1: every mark is also said) ───

/** The i18n key of a place's name. */
export function storyMapPlaceKey(place: StoryMapPlace): string {
    if (place === 'square') return 'world_map.story_map.square';
    const region = getRegion(place);
    return region ? `${region.keyBase}.name` : place;
}

export const STORY_MAP_TITLE_KEYS: Readonly<Record<StoryMapTitle, string>> = {
    alakazam: 'world_map.story_map.title.alakazam',
    gate: 'world_map.story_map.title.gate',
    guild: 'world_map.story_map.title.guild',
};

/** One sentence of the summary: a key and its params (the places already named). */
export interface StoryMapSentence {
    readonly key: string;
    readonly params?: Readonly<Record<string, string>>;
}

/**
 * The view in words, sentence by sentence, in reading order: whose map,
 * where the team is, what is marked, the road, the gray, the close-up.
 * `words.name` turns a place into its name and `words.title` the title into
 * its plate's text (the live pack); `words.list` joins names ("A, B and C").
 */
export function storyMapSummary(
    view: StoryMapView,
    words: {
        name(place: StoryMapPlace): string;
        title(title: StoryMapTitle): string;
        list(names: readonly string[]): string;
    },
): StoryMapSentence[] {
    const name = (place: StoryMapPlace) => words.name(place);
    const names = (places: readonly StoryMapPlace[]) => words.list(places.map(name));
    const out: StoryMapSentence[] = [{ key: 'world_map.story_map.summary.title', params: { title: words.title(view.title) } }];
    const pinned = (kind: StoryMapPinKind) => (view.pins ?? []).filter(pin => pin.kind === kind).map(pin => pin.at);
    const here = pinned('here');
    if (here.length) out.push({ key: 'world_map.story_map.summary.here', params: { places: names(here) } });
    const marked = [...(view.highlight ?? []), ...pinned('goal')].filter((place, i, all) => all.indexOf(place) === i);
    if (marked.length) out.push({ key: 'world_map.story_map.summary.marked', params: { places: names(marked) } });
    if (view.route && view.route.length >= 2) {
        out.push({
            key: 'world_map.story_map.summary.route',
            params: { from: name(view.route[0]), to: name(view.route[view.route.length - 1]) },
        });
    }
    const unknown = pinned('unknown');
    if (unknown.length) out.push({ key: 'world_map.story_map.summary.unknown', params: { places: names(unknown) } });
    if (view.gray?.length) {
        out.push({
            key: view.graySpreads ? 'world_map.story_map.summary.gray_spreads' : 'world_map.story_map.summary.gray',
            params: { places: names(view.gray) },
        });
    }
    if (view.grayRecedes?.length) out.push({ key: 'world_map.story_map.summary.recedes', params: { places: names(view.grayRecedes) } });
    if (view.closeUp && storyMapPainting(view.closeUp)) out.push({ key: 'world_map.story_map.summary.close_up', params: { place: name(view.closeUp) } });
    return out;
}

// ─── Cues: the step, as a scene writes it ───

/** What a line does to the map as it shows: bring a view up, or take the map down. */
export type StoryMapCue = StoryMapView | 'hide';

/**
 * A scene's map step, by line KEY: `{ [key]: view | 'hide' }` for one of its
 * line tables, as `cueLines`' index-keyed cues (`{ [index]: cue }`). Keyed
 * by the line, not its place in the table, so a line added before one never
 * moves the map (doc 68's line tables grow: #5072 R33 split speeches into
 * one box per haiku). A key the table does not hold is a spec failure
 * (`storyMapCueKeysMissing`), never a silent skip. No `map`, no cues.
 */
export function storyMapCues(
    map: StoryMapStage | undefined,
    table: readonly { readonly key: string }[],
    byKey: Readonly<Record<string, StoryMapCue>>,
): Record<number, () => void> {
    const cues: Record<number, () => void> = {};
    if (!map) return cues;
    for (const [i, line] of table.entries()) {
        if (!Object.hasOwn(byKey, line.key)) continue;
        const cue = byKey[line.key];
        cues[i] = cue === 'hide' ? () => map.hide() : () => map.show(cue);
    }
    return cues;
}

/** The keys a scene's map step names that its table does not hold (a spec asserts none). */
export function storyMapCueKeysMissing(
    table: readonly { readonly key: string }[],
    byKey: Readonly<Record<string, StoryMapCue>>,
): string[] {
    return Object.keys(byKey).filter(key => !table.some(line => line.key === key));
}
