import { Scenes } from '../../enums/scenes';
import { BOSS_ARENAS } from './boss-arenas.config';
import { CAMPS, HOME_ZONES } from '../terrain-registry';
import type { TerrainId } from '../terrain-registry';
import { ZONE_REGISTRY } from '../zones/zone-registry';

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
 */

export const MAP_PREVIEW_GROUPS = ['town', 'camps', 'friend', 'interiors', 'cutscene', 'boss', 'quest', 'other'] as const;
export type MapPreviewGroup = (typeof MAP_PREVIEW_GROUPS)[number];

export const MAP_PREVIEW_GROUP_LABELS: Readonly<Record<MapPreviewGroup, string>> = {
    town: 'Town',
    camps: 'Base camps',
    friend: 'Friend Areas',
    interiors: 'Interiors',
    cutscene: 'Cutscene',
    boss: 'Boss arenas',
    quest: 'Quest',
    other: 'Other',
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
    /** The plot, standing on this ground for the preview only. */
    | { kind: 'camp'; terrain: TerrainId }
    /** A registry zone with a walkable map (`ZoneScene`). */
    | { kind: 'zone'; slug: string }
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

/**
 * Zones with a walkable `maps/zone-<slug>.json` that are not offered homes.
 * The home zones are camps here (they are previewed ON the plot, where a
 * player meets them); `map-preview-registry.spec.ts` checks this list
 * against `public/maps` so a new zone map cannot go unlisted. Every one is a
 * Friend Area (doc 65): bought at Sudowoodo's Wares, walked into from the
 * plot's sign.
 */
export const WALKABLE_NON_HOME_ZONES: readonly string[] = [
    'waterfall-lake', 'tadpole-pond', 'volcanic-pit', 'mystic-lake', 'rainbow-peak', 'stratos-lookout',
];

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

const CAMP_ROWS: readonly MapPreviewEntry[] = [
    ...CAMPS.map(camp => ({
        id: `camps:${camp.id}`,
        name: `${title(camp.id)} camp`,
        group: 'camps' as const,
        reached: 'Square → west road, after picking this ground',
        target: { kind: 'camp' as const, terrain: camp.id },
    })),
    ...HOME_ZONES.map(zone => ({
        id: `camps:${zone.id}`,
        name: `${zoneName(zone.id)} (native home)`,
        group: 'camps' as const,
        reached: 'Square → west road, after picking this ground',
        target: { kind: 'camp' as const, terrain: zone.id },
    })),
    { id: 'camps:peak', name: 'Peak camp', group: 'camps', reached: 'Not offered',
        target: null, note: 'maps/peak.json has no collision layer, so it is not a camp a walker can stand on.' },
];

const INTERIORS: readonly MapPreviewEntry[] = [
    { id: 'interiors:home-room', name: 'Your house (main room)', group: 'interiors', reached: 'Plot → house door',
        target: { kind: 'scene', scene: Scenes.HomeRoom },
        note: "Your own room as saved; a save at home tier 0 shows the tent's room." },
    { id: 'interiors:home-3d', name: 'House in 3D', group: 'interiors', reached: 'Home editor → 3D toggle',
        target: null, note: 'A three.js overlay over the house (BALANCE.home3dEnabled), not a scene of its own.' },
    { id: 'interiors:hut', name: 'Hut (maps/hut.json)', group: 'interiors', reached: 'Nothing loads it',
        target: null, note: 'An imported map with no scene or code path.' },
    { id: 'interiors:post-office', name: 'Post office (maps/postoffice.json)', group: 'interiors', reached: 'Nothing loads it',
        target: null, note: 'An imported map with no scene or code path.' },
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
 * The walkable Friend Areas, a group of their own (owner playtest
 * 2026-11-21 named them beside base camps as a kind to step through).
 */
const FRIEND_AREAS: readonly MapPreviewEntry[] = WALKABLE_NON_HOME_ZONES.map(slug => ({
    id: `friend:${slug}`,
    name: zoneName(slug),
    group: 'friend' as const,
    reached: 'Friend Area: the plot sign, once bought',
    target: { kind: 'zone' as const, slug },
}));

const OTHER: readonly MapPreviewEntry[] = [
    ...ZONE_REGISTRY.filter(zone =>
        zone.kind !== 'boss-arena' &&
        !HOME_ZONES.some(home => home.id === zone.slug) &&
        !WALKABLE_NON_HOME_ZONES.includes(zone.slug),
    ).map(zone => ({
        id: `other:${zone.slug}`,
        name: `${zone.name ?? title(zone.slug)}${zone.kind === 'friend-area' ? ' (friend area)' : ''}`,
        group: 'other' as const,
        reached: 'Not reachable in play (painting only)',
        target: { kind: 'backdrop' as const, image: zone.image },
        note: zone.group ? `Zone painting · ${zone.group}` : 'Zone painting',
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

export function mapPreviewEntry(id: string): MapPreviewEntry | undefined {
    return MAP_PREVIEW_ENTRIES.find(entry => entry.id === id);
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
    terrain: TerrainId | null;
}

export function mapPreviewRoute(target: MapPreviewTarget): MapPreviewRoute {
    switch (target.kind) {
        case 'scene':
            return { scene: target.scene, data: target.data ?? {}, terrain: null };
        case 'camp':
            return { scene: Scenes.Plot, data: {}, terrain: target.terrain };
        case 'zone':
            return { scene: Scenes.Zone, data: { slug: target.slug }, terrain: null };
        case 'backdrop':
            return { scene: Scenes.MapPreview, data: { image: target.image }, terrain: null };
    }
}
