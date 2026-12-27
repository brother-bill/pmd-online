import { Scenes } from '../../enums/scenes';
import { BOSS_ARENAS } from './boss-arenas.config';
import { CAMPS, RETIRED_CAMPS } from '../terrain-registry';
import type { BaseTerrainId } from '../terrain-registry';
import { ZONE_REGISTRY } from '../zones/zone-registry';
import { friendAreaOfMap, mapsOfKind } from './map-kinds';
import { mapStageAnchorNames, type MapStageMapKey } from './map-stage-anchors';

/**
 * Every non-dungeon map the game can show, for the developer map browser
 * (Dev tools → Maps → Map browser, owner 2026-10-22: "teleport/preview
 * all the different kinds of maps we have … base camps, cutscene maps, boss
 * maps, quest maps").
 *
 * A row says what the map is, how a player reaches it in play, and how a
 * PREVIEW reaches it (`target`). A row with no target is listed anyway, with
 * the reason it cannot be previewed safely, so the browser is also the
 * inventory. Pure data: the scene work is `MapPreviewService`'s.
 *
 * Base camps and Friend Areas are the two kinds `map-kinds.ts` names, and
 * their groups list exactly its rows (owner playtest 2026-11-21: "i thought
 * we only did 7 maps for base camps … and the rest belong to friend areas").
 * A base camp is previewed ON the plot, house and all, because a player lives
 * there; a Friend Area in the zone scene, with no house, because a player
 * never does. Every other group is a slice of the `other` kind.
 */

export const MAP_PREVIEW_GROUPS = ['town', 'camps', 'friend', 'interiors', 'cutscene', 'boss', 'quest', 'other'] as const;
export type MapPreviewGroup = (typeof MAP_PREVIEW_GROUPS)[number];

/** Each group's label, as an en.json key (`devTools.mapBrowser.group.*`). */
export const MAP_PREVIEW_GROUP_LABEL_KEYS: Readonly<Record<MapPreviewGroup, string>> = {
    town: 'devTools.mapBrowser.group.town',
    camps: 'devTools.mapBrowser.group.camps',
    friend: 'devTools.mapBrowser.group.friend',
    interiors: 'devTools.mapBrowser.group.interiors',
    cutscene: 'devTools.mapBrowser.group.cutscene',
    boss: 'devTools.mapBrowser.group.boss',
    quest: 'devTools.mapBrowser.group.quest',
    other: 'devTools.mapBrowser.group.other',
};

/** The scenes a preview may stand in through their own entry (`transitionTo`). */
export type MapPreviewSceneKey =
    | Scenes.HubWorld
    | Scenes.DistrictNorth
    | Scenes.DistrictSouth
    | Scenes.Club
    | Scenes.Restaurant
    | Scenes.Plot
    | Scenes.HomeRoom
    | Scenes.BeachIntro
    | Scenes.Zone
    | Scenes.MapPreview;

export type MapPreviewTarget =
    /** A town scene, entered the way its door enters it. */
    | { kind: 'scene'; scene: MapPreviewSceneKey; data?: Readonly<Record<string, unknown>> }
    /** The plot on this base camp, for the preview only: house, yard and all. */
    | { kind: 'base-camp'; terrain: BaseTerrainId }
    /** A Friend Area's walkable map (`ZoneScene`): no house, no yard. */
    | { kind: 'friend-area'; slug: string }
    /** A painting with no walkable map: free camera, nothing else (`BackdropPreviewScene`). */
    | { kind: 'backdrop'; image: string };

export interface MapPreviewEntry {
    /** Stable, unique, kebab-case: `<group>:<thing>`. */
    readonly id: string;
    readonly name: string;
    readonly group: MapPreviewGroup;
    /** How a player reaches it in play (the inventory's column). */
    readonly reached: string;
    /** How a preview reaches it, or null when it cannot be previewed safely. */
    readonly target: MapPreviewTarget | null;
    /** Why there is no target, or what the preview leaves out. */
    readonly note?: string;
}

/** The Friend Areas with a walkable map, by slug, in Rescue Team order (`map-kinds.ts`). */
export const FRIEND_AREA_MAP_SLUGS: readonly string[] = mapsOfKind('friend-area').map(file => friendAreaOfMap(file)!);

/** Which boss each arena dungeon ends on (`BOSS_ENCOUNTERS`), for the row's name. */
const ARENA_BOSSES: Readonly<Record<string, string>> = {
    'mt-thunder': 'Zapdos',
    'mt-blaze': 'Moltres',
    'mt-faraway': 'Ho-Oh',
    'northern-range': 'Latios',
    'northern-range-peak': 'Zeraora',
    'stormy-sea': 'Kyogre',
    'magma-cavern': 'Groudon',
    'magma-cavern-pit': 'Heatran',
    'sky-tower': 'Rayquaza',
    'mt-steel': 'Meltan',
    'mt-steel-depths': 'Cobalion',
};

function title(id: string): string {
    return id.split('-').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
}

function zoneName(slug: string): string {
    return ZONE_REGISTRY.find(row => row.slug === slug)?.name ?? title(slug);
}

const TOWN: readonly MapPreviewEntry[] = [
    { id: 'town:square', name: 'Treasure Town square', group: 'town', reached: 'Play / any road home',
        target: { kind: 'scene', scene: Scenes.HubWorld },
        note: 'Draws square v5, or a local v5 export given with ?square-v5-base= under the dev flag.' },
    { id: 'town:guild-grounds', name: 'Guild Grounds (north road)', group: 'town', reached: 'Square → north road',
        target: { kind: 'scene', scene: Scenes.DistrictNorth } },
    { id: 'town:landing', name: 'The Landing (south road)', group: 'town', reached: 'Square → south road',
        target: { kind: 'scene', scene: Scenes.DistrictSouth } },
    { id: 'town:stadium', name: 'Stadium club floor (Dream Bar)', group: 'town', reached: 'Guild Grounds → Stadium door',
        target: { kind: 'scene', scene: Scenes.Club, data: { from: Scenes.DistrictNorth } } },
    { id: 'town:cafe', name: "Spinda's Café", group: 'town', reached: 'Guild Grounds → café door',
        target: { kind: 'scene', scene: Scenes.Restaurant, data: { from: Scenes.DistrictNorth } },
        note: 'The dining room only; a shift starts from its own counter, as in play.' },
    { id: 'town:lakeside', name: 'Whiscash Pond (3D lakeside)', group: 'town', reached: 'Landing → pond station',
        target: null, note: 'A full-view 3D overlay over the Landing, not a scene: preview the Landing and use the pond.' },
];

/** The base camps, in picker order: the only maps a house stands on. */
const CAMP_ROWS: readonly MapPreviewEntry[] = mapsOfKind('base-camp').map(file => {
    const camp = CAMPS.find(row => row.id === file)!;
    return {
        id: `camps:${camp.id}`,
        name: `${title(camp.id)} base camp`,
        group: 'camps' as const,
        reached: 'Square → west road, after picking this ground',
        target: { kind: 'base-camp' as const, terrain: camp.id },
    };
});

const INTERIORS: readonly MapPreviewEntry[] = [
    { id: 'interiors:home-room', name: 'Your house (main room)', group: 'interiors', reached: 'Plot → house door',
        target: { kind: 'scene', scene: Scenes.HomeRoom },
        note: "Your own room as saved; a save at home tier 0 shows the tent's room." },
    { id: 'interiors:home-3d', name: 'House in 3D', group: 'interiors', reached: 'Home editor → 3D toggle',
        target: null, note: 'A three.js overlay over the house (BALANCE.home3dEnabled), not a scene of its own.' },
    { id: 'interiors:hut', name: 'Hut (maps/hut.json)', group: 'interiors', reached: 'Nothing loads it',
        target: null, note: 'An imported map with no scene or code path.' },
    { id: 'interiors:post-office', name: 'Pelipper Post Office (maps/postoffice.json)', group: 'interiors',
        reached: 'Guild Grounds → the Pelipper door (PostOfficeScene, doc 87 §2)',
        target: null, note: 'Drawn 1:1 on the owner\'s Rescue Team painting (doc 87 §2.4), the two Pelipper behind the counter. Walked in through its door; the browser does not stand in it, as it does not in the guild hall.' },
];

const CUTSCENES: readonly MapPreviewEntry[] = [
    { id: 'cutscene:beach', name: 'Beach at dusk (cold open, the plea)', group: 'cutscene', reached: 'First Play after the quiz',
        target: { kind: 'scene', scene: Scenes.BeachIntro, data: { preview: true } },
        note: 'The stage only: no cast, no script, nothing recorded.' },
    { id: 'cutscene:square', name: 'Square story stage (induction, bell, charter, plot grant, Team Alakazam)', group: 'cutscene',
        reached: 'Square entry when the beat is owed',
        target: { kind: 'scene', scene: Scenes.HubWorld }, note: 'The square without its beat.' },
    { id: 'cutscene:guild-grounds', name: 'Guild Grounds story stage (Play Yard opening)', group: 'cutscene',
        reached: 'Guild Grounds arrival when owed',
        target: { kind: 'scene', scene: Scenes.DistrictNorth }, note: 'The district without its beat.' },
    { id: 'cutscene:landing', name: 'Landing story stage (pond unlock)', group: 'cutscene', reached: 'Landing arrival when owed',
        target: { kind: 'scene', scene: Scenes.DistrictSouth }, note: 'The district without its beat.' },
    { id: 'cutscene:plot', name: 'Camp story stage (rescue thanks, welcome home)', group: 'cutscene', reached: 'Plot arrival when owed',
        target: { kind: 'scene', scene: Scenes.Plot }, note: 'Your own camp without its beat.' },
    { id: 'cutscene:boss-scenes', name: 'Boss intro / outro scenes (Lugia finale, Mewtwo, Articuno, Mew, Moltres …)', group: 'cutscene',
        reached: 'A boss floor, as the fight starts and ends',
        target: null, note: 'Played by the dungeon on a live boss floor; the arenas themselves are under Boss arenas.' },
];

/** One row per arena painting, naming every dungeon that fights on it. */
function arenaRows(): MapPreviewEntry[] {
    const bySlug = new Map<string, string[]>();
    for (const [dungeon, slug] of Object.entries(BOSS_ARENAS)) {
        if (!slug) continue;
        bySlug.set(slug, [...(bySlug.get(slug) ?? []), dungeon]);
    }
    const used = [...bySlug.entries()].map(([slug, dungeons]) => {
        const row = ZONE_REGISTRY.find(zone => zone.slug === slug);
        const bosses = dungeons.map(d => ARENA_BOSSES[d] ?? title(d)).join(', ');
        return {
            id: `boss:${slug}`,
            name: `${zoneName(slug)} arena (${bosses})`,
            group: 'boss' as const,
            reached: `Last floor of ${dungeons.map(title).join(' / ')}`,
            target: row ? { kind: 'backdrop' as const, image: row.image } : null,
            note: 'The backdrop with a free camera: no boss, no fight.',
        };
    });
    const unused = ZONE_REGISTRY.filter(zone => zone.kind === 'boss-arena' && !bySlug.has(zone.slug)).map(zone => ({
        id: `boss:${zone.slug}`,
        name: `${zone.name ?? title(zone.slug)} arena (no dungeon yet)`,
        group: 'boss' as const,
        reached: 'No dungeon row uses it',
        target: { kind: 'backdrop' as const, image: zone.image },
        note: 'Imported arena painting with no dungeon.',
    }));
    return [...used, ...unused];
}

const TILESET_ARENAS: readonly MapPreviewEntry[] = [
    ['frosty-forest', 'Articuno'],
    ['western-cave', 'Mewtwo'],
    ['buried-relic', 'Mew'],
    ['surrounded-sea', 'Lugia'],
].map(([dungeon, boss]) => ({
    id: `boss:${dungeon}`,
    name: `${title(dungeon)} arena (${boss})`,
    group: 'boss' as const,
    reached: `Last floor of ${title(dungeon)}`,
    target: null,
    note: 'A tileset room with no painting: it exists only as a generated boss floor, which starts the fight.',
}));

const DOJO: MapPreviewEntry = {
    id: 'boss:marowak-dojo', name: 'Marowak Dojo arena (spar)', group: 'boss', reached: 'Dojo → spar with a party',
    target: null, note: 'Generated per bout from the party (buildDojoArena) on a dungeon floor; there is no stage without a bout.',
};

const QUEST: readonly MapPreviewEntry[] = [
    { id: 'quest:tutorial-floor', name: 'Tiny Woods tutorial floor + memory room', group: 'quest', reached: 'The plea → "Let\'s go"',
        target: null, note: 'A dungeon run (startTutorialRun); entering it starts the run and its save state.' },
    { id: 'quest:graypatch', name: 'Graypatch room (Act 1, Mt. Thunder 3F)', group: 'quest', reached: 'Mt. Thunder floor 3 on the story quest',
        target: null, note: 'One room of a generated floor, picked at floor build.' },
    { id: 'quest:story-quests', name: 'Story quests / mission boards', group: 'quest', reached: 'Guild board',
        target: null, note: 'No quest has a map of its own: each points at a dungeon floor.' },
];

/**
 * Every Friend Area (doc 65), a group of its own: where a recruit lives, not
 * the player. Previewed in the zone scene, the way a visit from the plot's
 * sign shows it, so no house is ever stood on one.
 */
const FRIEND_AREAS: readonly MapPreviewEntry[] = FRIEND_AREA_MAP_SLUGS.map(slug => ({
    id: `friend:${slug}`,
    name: zoneName(slug),
    group: 'friend' as const,
    reached: 'Plot sign → Friend Areas, once bought',
    target: { kind: 'friend-area' as const, slug },
}));

/** A friend-area painting with no map of its own (an alternate painting of a listed one). */
function friendAreaPaintingNote(zone: { placeId?: string; slug: string }): string {
    const of = ZONE_REGISTRY.find(row => row.slug !== zone.slug && row.placeId === zone.placeId && FRIEND_AREA_MAP_SLUGS.includes(row.slug));
    return of ? `Alternate painting of the ${zoneName(of.slug)} Friend Area; no map of its own` : 'Friend-area painting with no map';
}

const OTHER: readonly MapPreviewEntry[] = [
    { id: 'other:peak', name: 'Peak (maps/peak.json)', group: 'other', reached: 'Not offered',
        target: null, note: 'A PMDO camp import with no collision layer: not a base camp, since a walker cannot stand on it.' },
    ...ZONE_REGISTRY.filter(zone => zone.kind !== 'boss-arena' && !FRIEND_AREA_MAP_SLUGS.includes(zone.slug)).map(zone => ({
        id: `other:${zone.slug}`,
        name: zone.name ?? title(zone.slug),
        group: 'other' as const,
        reached: 'Not reachable in play (painting only)',
        target: { kind: 'backdrop' as const, image: zone.image },
        note: zone.kind === 'friend-area' ? friendAreaPaintingNote(zone) : zone.group ? `Zone painting · ${zone.group}` : 'Zone painting',
    })),
];

/** Every row, in group order. */
export const MAP_PREVIEW_ENTRIES: readonly MapPreviewEntry[] = [
    ...TOWN,
    ...CAMP_ROWS,
    ...FRIEND_AREAS,
    ...INTERIORS,
    ...CUTSCENES,
    ...arenaRows(),
    ...TILESET_ARENAS,
    DOJO,
    ...QUEST,
    ...OTHER,
];

/**
 * The camps removed on 2026-12-25, by the row id a player's story may still
 * name (`camps:snow`), and the row it plays on now.
 */
const RETIRED_CAMP_ENTRIES: ReadonlyMap<string, string> = new Map(
    Object.entries(RETIRED_CAMPS).map(([camp, now]) => [`camps:${camp}`, `camps:${now}`]),
);

/** The removed camps' map stage ids a story written before still names, which stay valid. */
export const RETIRED_MAP_STAGE_IDS: readonly string[] = [...RETIRED_CAMP_ENTRIES.keys()];

export function mapPreviewEntry(id: string): MapPreviewEntry | undefined {
    const row = RETIRED_CAMP_ENTRIES.get(id) ?? id;
    return MAP_PREVIEW_ENTRIES.find(entry => entry.id === row);
}

/** Group first, then a case-blind substring of the name, id or how it is reached. */
export function filterMapPreviewEntries(
    entries: readonly MapPreviewEntry[],
    group: MapPreviewGroup | 'all',
    text: string,
): MapPreviewEntry[] {
    const needle = text.trim().toLowerCase();
    return entries.filter(entry => (group === 'all' || entry.group === group) &&
        (!needle || entry.name.toLowerCase().includes(needle) || entry.id.includes(needle)
            || entry.reached.toLowerCase().includes(needle)));
}

/** The rows of `group` a preview can stand in (a target), in list order: what the banner steps through. */
export function previewableInGroup(group: MapPreviewGroup): MapPreviewEntry[] {
    return MAP_PREVIEW_ENTRIES.filter(entry => entry.group === group && entry.target !== null);
}

/** The groups with at least one previewable row, in list order: the banner's category switcher. */
export const MAP_PREVIEW_STEP_GROUPS: readonly MapPreviewGroup[] = MAP_PREVIEW_GROUPS.filter(
    group => previewableInGroup(group).length > 0,
);

/** Where `id` stands among its group's previewable rows (0-based), or null for an unknown or unpreviewable id. */
export function mapPreviewPosition(id: string): { group: MapPreviewGroup; index: number; count: number } | null {
    const entry = mapPreviewEntry(id);
    if (!entry) return null;
    const rows = previewableInGroup(entry.group);
    const index = rows.findIndex(row => row.id === id);
    return index < 0 ? null : { group: entry.group, index, count: rows.length };
}

/**
 * The previewable row `delta` steps from `id` within its group, wrapping at
 * both ends (the last camp's Next is the first camp). Null when `id` is not
 * a previewable row or its group holds only that one.
 */
export function mapPreviewStep(id: string, delta: number): MapPreviewEntry | null {
    const at = mapPreviewPosition(id);
    if (!at || at.count < 2) return null;
    const rows = previewableInGroup(at.group);
    return rows[(((at.index + delta) % at.count) + at.count) % at.count];
}

/** Where a target sends the preview: the scene, its entry data and the camp's ground. */
export interface MapPreviewRoute {
    scene: MapPreviewSceneKey;
    data: Readonly<Record<string, unknown>>;
    terrain: BaseTerrainId | null;
}

export function mapPreviewRoute(target: MapPreviewTarget): MapPreviewRoute {
    switch (target.kind) {
        case 'scene':
            return { scene: target.scene, data: target.data ?? {}, terrain: null };
        case 'base-camp':
            return { scene: Scenes.Plot, data: {}, terrain: target.terrain };
        case 'friend-area':
            return { scene: Scenes.Zone, data: { slug: target.slug }, terrain: null };
        case 'backdrop':
            return { scene: Scenes.MapPreview, data: { image: target.image }, terrain: null };
    }
}

/**
 * A map a player's story can stand a scene on (doc 90 §1.4, PS-6): which
 * map it is, and the anchors it publishes (`map-stage-anchors.ts`).
 */
export interface MapStageSpec {
    readonly map: MapStageMapKey;
    readonly anchors: readonly string[];
}

/** The map each town scene a row enters stands up; a scene not here is no map stage. */
const SCENE_MAP_STAGES: Partial<Readonly<Record<MapPreviewSceneKey, MapStageMapKey>>> = {
    [Scenes.HubWorld]: 'square',
    [Scenes.DistrictNorth]: 'north',
    [Scenes.DistrictSouth]: 'south',
};

/**
 * The map stage `entry` stands up, or null when it is none. A map stage is
 * an outdoor map whose ground is the same for every reader and whose
 * anchors this build publishes: the square, the Guild Grounds, the Landing
 * (each also under its story-stage row), the base camps and the
 * friend areas. Not the café (an interior run from its own counter), the
 * house or "your camp" (each reader's own), the beach (its own scene, no
 * ground of the town's), and no painting: a painting is a `{ backdrop }`.
 */
export function mapStageOf(entry: MapPreviewEntry): MapStageSpec | null {
    const target = entry.target;
    let map: MapStageMapKey | null = null;
    if (target?.kind === 'scene' && !target.data) map = SCENE_MAP_STAGES[target.scene] ?? null;
    else if (target?.kind === 'base-camp') map = target.terrain;
    else if (target?.kind === 'friend-area') map = `zone-${target.slug}`;
    const anchors = map ? mapStageAnchorNames(map) : [];
    return map && anchors.length > 0 ? { map, anchors } : null;
}

/** Every row that is a map stage, in list order. */
export const MAP_STAGE_ENTRIES: readonly MapPreviewEntry[] = MAP_PREVIEW_ENTRIES.filter(entry => mapStageOf(entry) !== null);
