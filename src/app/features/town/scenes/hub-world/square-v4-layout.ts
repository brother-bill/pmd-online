import { HUB_DESCRIPTOR, SQUARE_GUILD_CROSSROADS, regionArrival } from './square-stations';
import type { SquareRoad, SquareStationKey } from './square-stations';
import type { SquarePoi } from './square-pois';
import type { HubAmbientProp } from '../../../../core/scenes/hub-props/hub-ambient-props';
import { anchoredPresence } from './square-presence';
import type { PresenceAnchor, SquarePresenceMap } from './square-presence';
import type { SquareV4Contract } from './square-v4-contract';
import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import type { MapPoint, MapRect, TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { WALKER_BODY_DY } from '../../../../shared/class/walker-body';
import { Scenes } from '../../../../shared/enums/scenes';
import { GUILD_STAIRS_ARRIVAL_FACING, GUILD_STAIRS_STATION, SQUARE_GUILD_STAIRS_ARRIVAL } from './square-guild-stairs';
import { SWAP_SHOP_STATION } from './square-swap-shop';

/**
 * Pokémon Square v4 (owner 2026-10-22): the square built from its art
 * contract (`square-v4-contract.ts`) rather than from tables in the app.
 * v4 no longer ships as a square of its own: these tables are the
 * foundation square v5 (every player's square since 2026-10-23,
 * `square-v5-layout.ts`) is built on.
 *
 * Everything that is WHERE comes from the contract: stations, exits, the
 * gate's touch strip, colliders, lamps, ambient animations, the sleeper.
 * Everything that is WHAT stays the shipped square's: station keepers and
 * casts, road destinations, beats and lines, POI and townsfolk lines. The
 * contract is fetched at entry, so the functions here take it as an
 * argument; Phaser-free, so a spec builds a whole v4 square from a fixture.
 */

/** Loader prefix: v4's anims (v5 reads them through this) never stand in for 5327.png's. */
export const SQUARE_V4_CACHE_KEY = `${HUB_DESCRIPTOR.key}-v4`;
/** v4's map JSON is built from the contract and put in the tilemap cache under this. */
export const SQUARE_V4_MAP_KEY = 'square-v4:contract-map';

const centre = (rect: MapRect): MapPoint => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });

/** Is this contract's guild still out on the crossroads (`SQUARE_GUILD_CROSSROADS`)? */
export function v4GuildOnCrossroads(contract: Pick<SquareV4Contract, 'stations'>): boolean {
    const guild = contract.stations['guild'];
    return guild.x === SQUARE_GUILD_CROSSROADS.x && guild.y === SQUARE_GUILD_CROSSROADS.y;
}

/**
 * The shipped stations, each stood where the contract says. Nobody on a
 * contract square is walked into (`swappable`): every keeper there is
 * served across a counter or a desk, Ampharos behind his own at
 * the house drawn for him (owner 2026-11-22, `stations.guild` (760,479)).
 * The exceptions: a contract that still stands the guild on the crossroads
 * (the live one, until its re-export is uploaded), which keeps him walked
 * into there, as before; and Croagunk (`SWAP_SHOP_STATION`), who has no
 * counter on any square and stands on open grass, so is walked into on
 * every one.
 */
export function v4Stations(
    contract: SquareV4Contract,
    shipped: readonly DistrictStationDef<SquareStationKey>[],
): DistrictStationDef<SquareStationKey>[] {
    const crossroadsGuild = v4GuildOnCrossroads(contract);
    return shipped.map(station => {
        const { swappable: _shipped, ...rest } = station;
        // A station the contract names no point for (the guild's stairs,
        // placed from code on v5 by `v5Stations`) stands at the shipped point.
        const point = contract.stations[station.key] ?? { x: station.x, y: station.y };
        const swappable = (station.key === 'guild' && crossroadsGuild) || station.key === SWAP_SHOP_STATION;
        return {
            ...rest,
            x: point.x,
            y: point.y,
            ...(swappable ? { swappable: true } : {}),
        };
    });
}

/**
 * Where coming back down a road lands: `inset` px inside the mouth, along the
 * road's own direction (a mouth on the west edge lands east of it, …).
 */
export function v4ReturnSpawn(rect: MapRect, size: { width: number; height: number }, inset = 24): MapPoint {
    const c = centre(rect);
    if (rect.x <= 0) return { x: rect.x + rect.w + inset, y: c.y };
    if (rect.x + rect.w >= size.width) return { x: rect.x - inset, y: c.y };
    if (rect.y <= 0) return { x: c.x, y: rect.y + rect.h + inset };
    return { x: c.x, y: rect.y - inset };
}

/**
 * The shipped roads on v4's mouths. No signposts: the contract names no
 * sign faces, and a sign's text floating over grass would be worse than none.
 */
export function v4Roads(contract: SquareV4Contract, shipped: readonly SquareRoad[]): SquareRoad[] {
    return shipped.map(road => {
        const rect = contract.exits[road.name as 'plot' | 'north' | 'south'];
        if (!rect) throw new Error(`square v4: no exit for road ${road.name}`);
        const { signpost: _sign, ...rest } = road;
        return { ...rest, exit: { ...road.exit, rect }, returnSpawn: v4ReturnSpawn(rect, contract.size) };
    });
}

/** The crossroads: the north/south mouths' x, the west road/gate's y. */
export function v4Crossroads(contract: SquareV4Contract): MapPoint {
    const { north, south, plot, gate } = contract.exits;
    return {
        x: Math.round((centre(north).x + centre(south).x) / 2),
        y: Math.round((centre(plot).y + centre(gate).y) / 2),
    };
}

/** Where a fresh entry lands: the contract's `spawn`, else the crossroads. */
export function v4Spawn(contract: SquareV4Contract): MapPoint {
    return contract.spawn ?? v4Crossroads(contract);
}

/**
 * Where Jirachi sleeps on the crossroads stone between the Week's scenes
 * (doc 68 §2.6), and where each Week scene stages it.
 *
 * The contract names no `crossroads`, so v4 and v5 drop that POI
 * (`v4Pois`), and the scene used to fall back to the daily visitor's own
 * spot: Jirachi slept inside whoever was visiting (owner 2026-11-06, on top
 * of Lapras). The stone is the medallion where the roads cross
 * (`v4Crossroads`), and three of its spots were taken: a fresh entry lands
 * on its centre (`v4Spawn`), the visitor stands on its north rim, and
 * Ampharos stood on its south-west one (until 2026-11-22, when he went to
 * his own house; the live contract keeps him there until its re-export is
 * uploaded). So Jirachi curls up on its east rim,
 * `V4_JIRACHI_STONE_DX` px from the centre. `square-actors.spec.ts` keeps
 * the spot clear of every body on the live contract.
 */
export const V4_JIRACHI_STONE_DX = 32;
export function v4JirachiStone(contract: SquareV4Contract): MapPoint {
    const crossroads = v4Crossroads(contract);
    return { x: crossroads.x + V4_JIRACHI_STONE_DX, y: crossroads.y };
}

/** POIs the contract places; the rest are not on v4. */
export function v4Pois(contract: SquareV4Contract, shipped: readonly SquarePoi[]): SquarePoi[] {
    return shipped.flatMap(poi => {
        const point = contract.stations[poi.id];
        return point ? [{ ...poi, ...point }] : [];
    });
}

/**
 * The gate's touch strip on v4: the contract's `exits.gate`, starting no
 * further west than the gate itself (`stations.gate`, the line of its
 * posts). Owner 2026-10-22: the gate opened too early, a step before the
 * posts; it should open as you pass between them. The r4 export's strip
 * starts 12 px short of its posts (x 908 against 920), so this is the rule
 * that keeps it right whatever a later export draws. Never narrower than
 * `V4_GATE_MIN_W`, so a strip drawn entirely west of the posts still opens.
 */
export const V4_GATE_MIN_W = 8;
export function v4GateTrigger(contract: SquareV4Contract): MapRect {
    const strip = contract.exits.gate;
    const right = strip.x + strip.w;
    const x = Math.min(Math.max(strip.x, Math.round(contract.stations['gate'].x)), right - V4_GATE_MIN_W);
    return { x, y: strip.y, w: right - x, h: strip.h };
}

/** The updraft that marks the gate, on v4's gate strip. */
export function v4AmbientProps(contract: SquareV4Contract): HubAmbientProp[] {
    const gate = centre(contract.exits.gate);
    return [{ sheet: 'Updraft.None', x: Math.round(gate.x - 16), y: Math.round(gate.y), over: 'ground', alpha: 0.75, marks: 'gate' }];
}

/**
 * The map JSON a district reads, built from the contract: v4 ships no Tiled
 * file. One image layer (the base) and the colliders as the `obstacles`
 * object layer, so `readDistrictMap` and the physics read v4 exactly as they
 * read a converted map.
 */
export function v4TiledMap(contract: SquareV4Contract, baseUrl: string): TiledMapJson {
    const tile = 16;
    return {
        width: Math.ceil(contract.size.width / tile),
        height: Math.ceil(contract.size.height / tile),
        tilewidth: tile,
        tileheight: tile,
        layers: [
            { name: 'Below Player', type: 'imagelayer', image: baseUrl, x: 0, y: 0, visible: true, opacity: 1 },
            {
                name: 'obstacles',
                type: 'objectgroup',
                visible: true,
                objects: contract.colliders.map((r, index) => ({
                    id: index + 1, x: r.x, y: r.y, width: r.w, height: r.h, visible: true,
                })),
            },
        ],
        properties: [{ name: 'source', type: 'string', value: 'square-v4 contract' }],
    } as TiledMapJson;
}

export function v4Descriptor(
    contract: SquareV4Contract,
    roads: readonly SquareRoad[],
    url: (path: string) => string,
): DistrictDescriptor {
    return {
        ...HUB_DESCRIPTOR,
        cacheKey: SQUARE_V4_CACHE_KEY,
        mapJson: SQUARE_V4_MAP_KEY,
        image: url(contract.layers.base),
        ...(contract.layers.above ? { imageAbove: url(contract.layers.above) } : { imageAbove: undefined }),
        // The town's evening on the painting (its dusk bake and the actors'
        // grade); the lamps add their own light over it.
        lighting: {},
        spawnDefault: v4Spawn(contract),
        spawnFallbacks: {
            ...Object.fromEntries(roads.map(road => [road.name, road.returnSpawn])),
            // Home from a region map: just west of the gate (`regionArrival`).
            ...(contract.stations['gate'] ? { region: regionArrival(contract.stations['gate']) } : {}),
            // Up the guild's stairs from the hall: at the stairs' own point
            // on this square (v5's stair head, `v5Stations`), doc 87 §3.2.
            [Scenes.GuildHall]: contract.stations[GUILD_STAIRS_STATION] ?? SQUARE_GUILD_STAIRS_ARRIVAL,
        },
        // …facing out into the square, away from the hole.
        ...(contract.stations[GUILD_STAIRS_STATION]
            ? { spawnFacings: { ...HUB_DESCRIPTOR.spawnFacings, [Scenes.GuildHall]: GUILD_STAIRS_ARRIVAL_FACING } }
            : {}),
        exits: Object.fromEntries(roads.map(road => [road.name, road.exit])),
    };
}

/**
 * The presence field's anchors (`square-presence.ts`): every station, each
 * road's mouth and landing, and the corners — on v4's points.
 */
export function v4PresenceAnchors(
    contract: SquareV4Contract,
    shipped: {
        stations: readonly DistrictStationDef<SquareStationKey>[];
        visitor: MapPoint;
        roads: readonly SquareRoad[];
        wireSize: { width: number; height: number };
    },
): PresenceAnchor[] {
    const anchors: PresenceAnchor[] = [];
    const crossroadsGuild = v4GuildOnCrossroads(contract);
    for (const station of shipped.stations) {
        // Croagunk stands on opposite sides of the plaza on the two squares,
        // so pairing his points would drag the ground between them
        // (`square-swap-shop.ts`); the anchors round him place him.
        if (station.key === SWAP_SHOP_STATION) continue;
        // The guild's wire point is the shipped square's desk, the south-east
        // doorstep, which is where v5 stands him too. A contract that still
        // puts him on the crossroads pairs with the crossroads on the wire
        // instead, so the anchor never drags one corner onto the other.
        const wire = station.key === 'guild' && crossroadsGuild ? SQUARE_GUILD_CROSSROADS : station;
        // The guild's stairs pair the fallback's point with v5's stair head
        // (`v5Stations`); a contract with no point for one pairs it with itself.
        anchors.push({ name: station.key, wire: { x: wire.x, y: wire.y }, here: contract.stations[station.key] ?? { x: wire.x, y: wire.y } });
    }
    anchors.push({ name: 'visitor', wire: shipped.visitor, here: contract.stations['visitor'] });
    for (const road of shipped.roads) {
        const rect = contract.exits[road.name as 'plot' | 'north' | 'south'];
        if (!rect) continue;
        anchors.push({ name: `${road.name}-mouth`, wire: centre(road.exit.rect), here: centre(rect) });
        anchors.push({ name: `${road.name}-landing`, wire: road.returnSpawn, here: v4ReturnSpawn(rect, contract.size) });
    }
    const { width: ww, height: wh } = shipped.wireSize;
    const { width: hw, height: hh } = contract.size;
    anchors.push(
        { name: 'nw', wire: { x: 0, y: 0 }, here: { x: 0, y: 0 } },
        { name: 'ne', wire: { x: ww, y: 0 }, here: { x: hw, y: 0 } },
        { name: 'sw', wire: { x: 0, y: wh }, here: { x: 0, y: hh } },
        { name: 'se', wire: { x: ww, y: wh }, here: { x: hw, y: hh } },
    );
    return anchors;
}

export function v4Presence(
    contract: SquareV4Contract,
    anchors: readonly PresenceAnchor[],
    wireSize: { width: number; height: number },
): SquarePresenceMap {
    return anchoredPresence(anchors, { wire: wireSize, here: contract.size });
}

/**
 * Where a story stages "the gate" (`HubWorldScene.storyWaypoint('gate')`):
 * the walker's feet box centered in the strip Set Out opens on
 * (`v4GateTrigger`), so a cast walked to the gate ends where the player's
 * own step would open it, and one spawned there comes out of it.
 *
 * Owner R8, point 163 (A4-4b, and A2-0b / A3-0b the same): the cast walked
 * to the top right of the plaza instead. This was a point of its own, 48 px
 * west and 120 px north of the gate's posts (the act-1 flash's spot), which
 * on v5 is the open paving north of the gate's buildings, not the east road.
 * Every scene's offset off it (`dy` 24 for an entrance, the flankers' 40)
 * lands on the road now; `hub-cutscene-ground.spec.ts` walks them all over
 * the live ground. A sprite's position is its feet box's top edge
 * (`walker-body.ts`), hence the `WALKER_BODY_DY` up.
 */
export function v4StageGate(contract: SquareV4Contract): MapPoint {
    const strip = v4GateTrigger(contract);
    return { x: Math.round(strip.x + strip.w / 2), y: Math.round(strip.y + strip.h / 2 - WALKER_BODY_DY) };
}
