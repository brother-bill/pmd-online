/**
 * The structure standing on the base (design doc 33 §3, W5a).
 *
 * "House is a structure sprite placed on the terrain at an authored `house`
 * Stations point: the stone dome, the tree-hut, or the plain house, unlocked
 * by tier. Tier 0 keeps the tent on the same point."
 *
 * All four are `objects/` sheets on the CDN: the stone dome and the tree hut
 * landed on 2026-11-18 (`House_Dome.None`, `House_Tree.None`, PixelLab,
 * styled after `House_Normal`). The rule for a sheet is still the one doc 30
 * §3 sets for every optional sheet: **ask the live manifest, never guess**.
 * `sheetLoader.exists('objects', sheet)` is false for a key the CDN does not
 * carry, nothing is requested and no 404 is logged.
 *
 * `art` is a display size, not the sheet's frame size — the same distinction
 * `furniture-draw.ts` makes and for the same reason: a frame size is a fact
 * about a PNG, and how big a house reads on a 24px camp is a decision.
 *
 * `footprint` is the other half of that distinction, and it matters more
 * here than anywhere in the furniture catalogue: a house is TALL, and most
 * of its art is roof. The art may overhang upward (that is what makes a tall
 * thing read as tall) and the footprint is what actually stands on the
 * ground — so the yard loses the cells the walls occupy and keeps the ones
 * the eaves hang over, which is how a real house sits in a real garden.
 */
import type { HomeStyleId } from './home-style.config';
import { STARTER_HOME_THEMES, starterHomeTheme } from './starter-home.config';
import type { StarterHomeTheme } from './starter-home.config';

/** A tier-0 tent themed on the hero's starter line (`starter-home.config.ts`). */
export type StarterTentId = `tent_${StarterHomeTheme}`;

/**
 * The hero codes of the themed tier-1 houses (ticket #2474), exactly the
 * first child's table (`docs/art/themed-house-2020/compatibility.json` →
 * `identifier_proposal.hero_codes`). A code is never reused for a new
 * meaning: an id a peer published yesterday still has to name the same
 * design tomorrow.
 */
export const HERO_HOUSE_CODES = {
    bulbasaur: '01',
    charmander: '02',
    squirtle: '03',
    pikachu: '04',
    chikorita: '05',
    cyndaquil: '06',
    totodile: '07',
    treecko: '08',
    torchic: '09',
    mudkip: '10',
    turtwig: '11',
    chimchar: '12',
    piplup: '13',
    shinx: '14',
    riolu: '15',
    phanpy: '16',
} as const satisfies Record<StarterHomeTheme, string>;

/**
 * A tier-1 house in the hero's starter design: `h1s` and the hero code, so
 * `h1s02` is the Charmander line's. Never stored on `pmdHome.house` (the
 * pick stays `house`); it is what the snapshot carries for a host whose
 * house is standing, so a visitor draws the host's design, not their own.
 */
export type HeroHouseId = `h1s${(typeof HERO_HOUSE_CODES)[StarterHomeTheme]}`;

/**
 * Which structure is on the plot. Stored on `pmdHome.house`, and carried by
 * the home snapshot as the structure actually standing (so a starter tent's
 * or a hero house's id rides the wire, and an older build clamps it to the
 * plain house, which `houseForTier` turns back into a tent at tier 0).
 */
export type HouseId = 'tent' | 'house' | 'dome' | 'hut' | StarterTentId | HeroHouseId;

export interface HouseDef {
    id: HouseId;
    /** `objects/manifest.json` key — never a URL, never a guess. */
    sheet: string;
    /** Display size in world px, drawn feet-anchored on the door point. */
    art: { w: number; h: number };
    /**
     * Where the drawn doorway's centre is, in display px from the art's left
     * edge: the column that stands on the door point. Absent, the middle
     * (`art.w / 2`), which is where every structure but the dome and the hut
     * draws its door. Read off the PNG, never guessed (`houseDoorX`,
     * `house-doorway.spec.ts`).
     */
    doorX?: number;
    /**
     * What stands on the ground, in yard CELLS, centred on the door. Its
     * bottom row is the doorway — the ground you walk in from — so only the
     * rows above it are refused to the yard.
     */
    footprint: { w: number; h: number };
    /** Lowest home tier that may stand this up (doc 22 §1.1's ladder). */
    minTier: number;
    /**
     * The interior skin a room in this structure draws when it has no
     * swatch of its own (`home-style.config.ts`, ticket #1583). Read off the
     * structure ON SCREEN, so a visitor sees the host's canvas or planks.
     */
    style: HomeStyleId;
    nameKey: string;
    /**
     * True when the art is not on the CDN yet and the row is therefore a
     * PROMISE rather than a choice. No row carries it since the dome and the
     * hut landed (2026-11-18); the geometry specs skip a row that does.
     */
    awaitingArt?: boolean;
    /**
     * An authored sheet pair (`house-visual.ts`), absent for every structure
     * that is one held frame. Rendering metadata only: it never rides a save
     * or the wire, which carry the `id`.
     */
    visual?: HouseVisualDef;
}

/** The door rows of an authored house sheet, top to bottom. */
export type HouseDoorPose = 'closed' | 'ajar' | 'open';

/**
 * What an authored house sheet pair is, written down so the runtime can hold
 * the live manifest and the loaded atlases to it before trusting either.
 *
 * `day` is the row's `sheet`; `night` is its painted-night twin on the same
 * grid. Rows are door poses (`doorRows`, the manifest's `row_directions`),
 * columns are night-flicker phases — byte-identical by day, so cycling them
 * by day costs nothing to look at and keeps the night draw's frame in step.
 *
 * `legacy` is the complete structure to draw while the replacement is not on
 * the CDN (or does not match this geometry). The plain V2 house's is the old
 * painting, which has no `visual`; a hero house's is the plain V2 house, so
 * `drawableHouse` walks the chain to the first sheet the CDN carries.
 */
export interface HouseVisualDef {
    readonly day: string;
    readonly night: string;
    /** Native sheet and cell size in px, as accepted. */
    readonly geometry: {
        readonly width: number;
        readonly height: number;
        readonly frameWidth: number;
        readonly frameHeight: number;
    };
    readonly doorRows: readonly HouseDoorPose[];
    readonly flickerColumns: number;
    readonly legacy: HouseDef;
}

const TENT: HouseDef = {
    id: 'tent',
    sheet: 'Tent.Flip',
    // The dump's 80² frame, drawn at its own size: a tent is small, and
    // this is the one structure a tier-0 campsite is allowed.
    art: { w: 80, h: 80 },
    // Canvas over three cells with a porch cell in front of it.
    footprint: { w: 3, h: 2 },
    minTier: 0,
    style: 'tent',
    nameKey: 'story.home.house.tent.name',
};

/**
 * One starter's tent (ticket #1583, part 4): the plain tent's size, ground
 * and interior with its own canvas. The sheets landed on 2026-10-06 at 120²
 * source px, drawn at the plain tent's 80² so the yard does not move.
 * `drawableHouse` still draws the plain tent for a sheet the live manifest
 * does not list, so a CDN that loses one degrades instead of going blank.
 */
function starterTent(theme: StarterHomeTheme): HouseDef {
    const species = `${theme[0].toUpperCase()}${theme.slice(1)}`;
    return {
        ...TENT,
        id: `tent_${theme}`,
        sheet: `Tent_${species}.None`,
        art: { ...TENT.art },
        footprint: { ...TENT.footprint },
        nameKey: `story.home.house.tent_${theme}.name`,
    };
}

const STARTER_TENTS: readonly HouseDef[] = STARTER_HOME_THEMES.map(starterTent);
const STARTER_TENT_IDS: ReadonlySet<HouseId> = new Set(STARTER_TENTS.map(house => house.id));

/**
 * The plain house as it stood before the redraw: one held 112² frame. Kept
 * whole so a CDN without the accepted V2 sheets draws exactly this.
 */
const LEGACY_HOUSE: HouseDef = {
    id: 'house',
    sheet: 'House_Normal.None',
    art: { w: 112, h: 112 },
    // 112² of art, of which the lower 48px is wall and the rest is roof.
    footprint: { w: 5, h: 3 },
    minTier: 1,
    style: 'house',
    nameKey: 'story.home.house.house.name',
};

/**
 * The owner-accepted redraw (2026-10-15, `docs/art/house-redraw-2015/
 * accepted/`): the same display box, footprint and door anchor, on a 448×336
 * sheet of 112² cells — rows closed / ajar / open, four night-flicker columns.
 */
const HOUSE: HouseDef = {
    ...LEGACY_HOUSE,
    sheet: 'House_Normal_V2.None',
    art: { ...LEGACY_HOUSE.art },
    footprint: { ...LEGACY_HOUSE.footprint },
    visual: {
        day: 'House_Normal_V2.None',
        night: 'House_Normal_V2.Night',
        geometry: { width: 448, height: 336, frameWidth: 112, frameHeight: 112 },
        doorRows: ['closed', 'ajar', 'open'],
        flickerColumns: 4,
        legacy: LEGACY_HOUSE,
    },
};

/**
 * One starter's tier-1 house (ticket #2474): the owner-accepted design
 * (2026-11-10, `docs/art/themed-house-2474/`) on the plain V2 house's grid,
 * with its display box, footprint, door anchor, tier and interior. Its
 * `legacy` is the plain V2 house, which has a legacy of its own, so a CDN
 * missing the design draws the plain house as that CDN would draw it.
 */
function heroHouse(theme: StarterHomeTheme): HouseDef {
    const species = `${theme[0].toUpperCase()}${theme.slice(1)}`;
    const day = `House_Hero_${species}_V1.None`;
    const { visual: plain, ...rest } = HOUSE;
    return {
        ...rest,
        id: `h1s${HERO_HOUSE_CODES[theme]}`,
        sheet: day,
        art: { ...HOUSE.art },
        footprint: { ...HOUSE.footprint },
        nameKey: `story.home.house.hero_${theme}.name`,
        visual: {
            ...plain!,
            day,
            night: `House_Hero_${species}_V1.Night`,
            geometry: { ...plain!.geometry },
            doorRows: [...plain!.doorRows],
            legacy: HOUSE,
        },
    };
}

const HERO_HOUSES: readonly HouseDef[] = STARTER_HOME_THEMES.map(heroHouse);
const HERO_HOUSE_BY_THEME = new Map(STARTER_HOME_THEMES.map((theme, index) => [theme, HERO_HOUSES[index]]));
const HERO_HOUSE_IDS: ReadonlySet<HouseId> = new Set(HERO_HOUSES.map(house => house.id));

export const HOUSES: readonly HouseDef[] = [
    TENT,
    HOUSE,
    // ─── the stone dome and the tree hut (2026-11-18, doc 33 §4) ───
    // One held 112² frame each, like the legacy painting, and like it no
    // night twin: no `visual`, lit by the generated grade. Both draw their
    // doorway right of the middle, so `doorX` puts that doorway, not the
    // middle of the art, on the door point (`house-doorway.spec.ts` reads it
    // off the PNG). The ground they stand on is the plain house's 5×3,
    // centred on the door as every footprint is: px 27-107 of the dome and
    // 29-109 of the hut. Their walls run px 10-101 and 17-95, so like the
    // plain house's eaves the far left of each base overhangs ground the yard
    // keeps (17 and 12 px, against its 7).
    {
        id: 'dome',
        sheet: 'House_Dome.None',
        art: { w: 112, h: 112 },
        // The open doorway is px 58-76.
        doorX: 67,
        footprint: { w: 5, h: 3 },
        minTier: 2,
        style: 'dome',
        nameKey: 'story.home.house.dome.name',
    },
    {
        id: 'hut',
        sheet: 'House_Tree.None',
        art: { w: 112, h: 112 },
        // The planked door is px 61-77, between its outlines at 60 and 78.
        doorX: 69,
        // A tree hut is almost all canopy; the trunk is what you walk around.
        footprint: { w: 5, h: 3 },
        minTier: 3,
        style: 'hut',
        nameKey: 'story.home.house.hut.name',
    },
    // ─── the sixteen starter tents (tier 0 only, never picked) ───
    ...STARTER_TENTS,
    // ─── the sixteen hero houses (tier 1+, never picked: `homeStructureFor`) ───
    ...HERO_HOUSES,
] as const;

export const DEFAULT_HOUSE: HouseId = 'house';

/** The art column that stands on the door point: `doorX`, or the middle. */
export function houseDoorX(house: Pick<HouseDef, 'art' | 'doorX'>): number {
    return house.doorX ?? house.art.w / 2;
}

export function getHouse(id: string | undefined): HouseDef | undefined {
    return HOUSES.find(house => house.id === id);
}

/**
 * Anything at all → a structure this build can draw. Unknown ids become the
 * plain house, which is the same rule `sanitizeBaseTerrain` follows: the value
 * picks a row out of this table and is never used to build a path.
 */
export function sanitizeHouseId(value: unknown): HouseId {
    return typeof value === 'string' && getHouse(value) ? (value as HouseId) : DEFAULT_HOUSE;
}

/** The plain tent or one of the starter tents — what tier 0 may stand up. */
export function isTentFamily(id: string | undefined): boolean {
    return id === 'tent' || STARTER_TENT_IDS.has(id as HouseId);
}

/**
 * The starter tent for a hero of this species, or undefined for a species
 * on no starter line (which stands the plain tent).
 */
export function starterTentFor(species: string | undefined): StarterTentId | undefined {
    const theme = starterHomeTheme(species);
    return theme ? `tent_${theme}` : undefined;
}

/** Every starter tent's `objects/` key — the placeholder ledger's rows. */
export function starterTentSheets(): string[] {
    return STARTER_TENTS.map(house => house.sheet);
}

/** One of the sixteen hero houses (`h1s01`–`h1s16`). */
export function isHeroHouse(id: string | undefined): id is HeroHouseId {
    return HERO_HOUSE_IDS.has(id as HouseId);
}

/** The hero house of a starter line. */
export function heroHouseFor(theme: StarterHomeTheme): HouseDef {
    return HERO_HOUSE_BY_THEME.get(theme)!;
}

/** Every hero house's day `objects/` key — the placeholder ledger's rows. */
export function heroHouseSheets(): string[] {
    return HERO_HOUSES.map(house => house.sheet);
}

/**
 * MY structure: the one resolver for the plot at home
 * (`HomeTerrainService.structureFor`) and the snapshot a visitor receives
 * (`HomeService.buildMine`), so the two can never disagree.
 *
 * `heroTheme` is the ORIGINAL hero's line (`starterHomeTheme`), never the
 * leader's and never the ground's: the partner picked the ground, and the
 * saved ground stays whatever it is. At tier 0 it is the hero's tent. From
 * the deed on, whenever the structure standing is the house, it is the
 * hero's house; the dome and the hut stay as picked. No theme (a hero on no
 * starter line, an unreadable cast) is the plain house. The stored pick is
 * only read, never rewritten: `pmdHome.house` stays `house`.
 */
export function homeStructureFor(house: HouseId, tier: number, heroTheme?: StarterHomeTheme): HouseDef {
    // A hero house in the pick (a later build's save) is the house: the
    // design is the hero's to pick, not the save's.
    const pick = isHeroHouse(house) ? DEFAULT_HOUSE : house;
    const standing = houseForTier(pick, tier, heroTheme ? `tent_${heroTheme}` : undefined);
    if (standing.id !== DEFAULT_HOUSE || !heroTheme) return standing;
    return heroHouseFor(heroTheme);
}

/**
 * What actually stands on the plot at this tier.
 *
 * Tier 0 is a tent whatever the save says — the campsite is a campsite. It is
 * the plain tent unless a tent-family id is PASSED (`tent`, the hero's
 * starter tent, at home) or STORED (`house`, a host's snapshot naming the
 * tent they stand in). Above tier 0 a tent of either kind is the plain house,
 * and a structure the player has not reached the tier for degrades to it too
 * rather than refusing to draw. Every direction is a clamp, not a refusal: a
 * save that arrives from a later build naming `hut` at tier 1 is a save we
 * can still draw a house for. A hero house (a host's snapshot) stands as
 * itself from tier 1 and is the plain tent at tier 0. Which hero house is
 * MINE is `homeStructureFor`'s question, not this one's.
 */
export function houseForTier(house: HouseId, tier: number, tent?: HouseId): HouseDef {
    if (tier <= 0) {
        const themed = [tent, house].find(id => isTentFamily(id));
        return getHouse(themed) ?? TENT;
    }
    const def = getHouse(house) ?? getHouse(DEFAULT_HOUSE)!;
    if (isTentFamily(def.id) || def.minTier > tier) return getHouse(DEFAULT_HOUSE)!;
    return def;
}

/**
 * The structure to DRAW, given what the live `objects/` manifest carries.
 *
 * A starter tent whose sheet has not landed is the plain tent: the same size
 * and the same ground, so nothing about the yard moves when the art arrives.
 * A replacement sheet that has not landed is its `legacy` definition, asked
 * the same question in turn: a hero house falls to the plain V2 house, and
 * that to the legacy painting, which has no `visual` and ends the chain — so
 * a CDN with none of them draws what a CDN without the legacy sheet always
 * drew. Every step keeps the 112² box and the 5×3 footprint. The dome and
 * the hut are one held frame with no `visual`, as the legacy painting is, so
 * they end the chain the same way: a CDN without the sheet draws no
 * structure at all, and the door still opens.
 *
 * `exists` is the caller's whole test for a usable sheet: the plot passes
 * the manifest AND the accepted geometry (`houseSheetUsable`), so a sheet
 * the manifest does not list is never requested.
 */
export function drawableHouse(house: HouseDef, exists: (sheet: string) => boolean): HouseDef {
    if (house.visual) return exists(house.sheet) ? house : drawableHouse(house.visual.legacy, exists);
    if (house.id === 'tent' || !isTentFamily(house.id) || exists(house.sheet)) return house;
    return TENT;
}
