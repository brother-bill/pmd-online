/**
 * What every map in `public/maps` IS: a base camp, a friend area, or
 * something else (owner playtest 2026-11-21: "i thought we only did 7 maps
 * for base camps (places where the player can live), and the rest belong to
 * friend areas"). The one table that says so; the audit behind it is
 * `records/audit/2026-11-21-base-camps-vs-friend-areas.md`.
 *
 * - **base-camp** — ground a player LIVES on: the base's terrain, its
 *   house, yard and 3D camp view (doc 33 §3, doc 22's 2026-11-05 note, doc
 *   67). Exactly the `CAMPS` of `terrain-registry.ts`, in picker
 *   order. The plot scene draws these and nothing else, so these are the
 *   only maps a house stands on.
 * - **friend-area** — where a recruit lives (doc 65): one of the 57 Rescue
 *   Team friend areas a player buys at Sudowoodo's Wares and walks into from
 *   the plot's road sign (`ZoneScene` in camp mode). No house, no yard, no
 *   base. Exactly the priced `FRIEND_AREA_SLUGS`, as `zone-<slug>`, in the
 *   zone registry's (Rescue Team's) order. Fifty-one of these files still
 *   carry the `house`, `sign` and yard points they were authored with when
 *   a base could stand on them (2026-10-15 to 2026-11-05); no scene reads
 *   them as a house any more.
 * - **interior** — a room behind a town door, painted 1:1 and walked as a
 *   district: the guild hall down the stairs in the square (doc 87 §3), and
 *   the Pelipper Post Office behind the Guild Grounds' Pelipper door (doc 87
 *   §2.4 and §1.4, the owner's Rescue Team painting, `PostOfficeScene`).
 * - **other** — every other map: the town (square and both roads), the
 *   region maps (doc 68), the story sets (`set-*`, doc 70 §14.1: Team
 *   Rascal's hideout, which `HideoutSetScene` walks, and the Temporal Tower
 *   summit, which `TemporalSummitScene` walks; both staged in
 *   `docs/reference/story-sets/`), and the imports nothing plays (the hut,
 *   the PMDO `peak` camp, which has no collision layer, and the three
 *   retired camps).
 *
 * `map-kinds.spec.ts` holds this table to the files on disk, to `CAMPS` and
 * to the priced friend areas, so a new map cannot land without a kind.
 */
export type MapKind = 'base-camp' | 'friend-area' | 'interior' | 'other';

export const MAP_KINDS = {
    // Base camps: the grounds a base stands on, in picker order.
    forest: 'base-camp', cliff: 'base-camp', cavestop: 'base-camp', spring: 'base-camp',
    // The camps retired on 2026-12-25 (`RETIRED_CAMPS`): nothing plays them.
    snow: 'other', canyon: 'other', garden: 'other',
    // Friend areas: where recruits live (doc 65), never a base.
    'zone-beau-plains': 'friend-area', 'zone-sky-blue-plains': 'friend-area', 'zone-sacred-field': 'friend-area',
    'zone-safari': 'friend-area', 'zone-wild-plains': 'friend-area', 'zone-ravaged-field': 'friend-area',
    'zone-magnetic-quarry': 'friend-area', 'zone-thunder-meadow': 'friend-area', 'zone-turtleshell-pond': 'friend-area',
    'zone-tadpole-pond': 'friend-area', 'zone-healing-forest': 'friend-area', 'zone-mushroom-forest': 'friend-area',
    'zone-transform-forest': 'friend-area', 'zone-secretive-forest': 'friend-area', 'zone-jungle': 'friend-area',
    'zone-mist-rise-forest': 'friend-area', 'zone-flyaway-forest': 'friend-area', 'zone-overgrown-forest': 'friend-area',
    'zone-energetic-forest': 'friend-area', 'zone-scorched-plains': 'friend-area', 'zone-crater': 'friend-area',
    'zone-volcanic-pit': 'friend-area', 'zone-ancient-ruins': 'friend-area', 'zone-aged-chamber-an': 'friend-area',
    'zone-aged-chamber-o': 'friend-area', 'zone-furnace-desert': 'friend-area', 'zone-waterfall-lake': 'friend-area',
    'zone-mystic-lake': 'friend-area', 'zone-rub-a-dub-river': 'friend-area', 'zone-mt-deepgreen': 'friend-area',
    'zone-mt-cleft': 'friend-area', 'zone-mt-moonview': 'friend-area', 'zone-mt-discipline': 'friend-area',
    'zone-darkness-ridge': 'friend-area', 'zone-rainbow-peak': 'friend-area', 'zone-peanut-swamp': 'friend-area',
    'zone-poison-swamp': 'friend-area', 'zone-echo-cave': 'friend-area', 'zone-dragon-cave': 'friend-area',
    'zone-boulder-cave': 'friend-area', 'zone-cryptic-cave': 'friend-area', 'zone-decrepit-lab': 'friend-area',
    'zone-power-plant': 'friend-area', 'zone-shallow-beach': 'friend-area', 'zone-ice-floe-beach': 'friend-area',
    'zone-frigid-cavern': 'friend-area', 'zone-legendary-island': 'friend-area', 'zone-southern-island': 'friend-area',
    'zone-final-island': 'friend-area', 'zone-enclosed-island': 'friend-area', 'zone-treasure-sea': 'friend-area',
    'zone-deep-sea-floor': 'friend-area', 'zone-seafloor-cave': 'friend-area', 'zone-bountiful-sea': 'friend-area',
    'zone-serene-sea': 'friend-area', 'zone-deep-sea-current': 'friend-area', 'zone-stratos-lookout': 'friend-area',
    // Interiors: rooms behind a town door.
    'guild-hall': 'interior', postoffice: 'interior',
    // Other: the town, the region maps, the story sets, and imports nothing plays.
    square: 'other', north: 'other', south: 'other',
    'region-saltlight': 'other', 'region-skyreach': 'other', 'region-halfturn': 'other',
    'region-harrowfield': 'other', 'region-lastlight': 'other', 'region-observatory': 'other', 'region-evensong': 'other',
    'set-hideout': 'other', 'set-temporal-summit': 'other',
    hut: 'other', peak: 'other',
} as const satisfies Readonly<Record<string, MapKind>>;

/** A map file in `public/maps`, without `.json`. */
export type MapFile = keyof typeof MAP_KINDS;

/** The kind of `public/maps/<file>.json`, or undefined for a name that is not a map. */
export function mapKind(file: string): MapKind | undefined {
    return Object.prototype.hasOwnProperty.call(MAP_KINDS, file) ? MAP_KINDS[file as MapFile] : undefined;
}

/** Every map of one kind, in table order. */
export function mapsOfKind(kind: MapKind): MapFile[] {
    return (Object.keys(MAP_KINDS) as MapFile[]).filter(file => MAP_KINDS[file] === kind);
}

/** The friend area a `zone-<slug>` map file walks, or null for any other file. */
export function friendAreaOfMap(file: string): string | null {
    return mapKind(file) === 'friend-area' ? file.slice('zone-'.length) : null;
}
