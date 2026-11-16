import { Scenes } from '../../../shared/enums/scenes';
import type { BlueprintDef, CellKind } from '../../../shared/config/restaurant/blueprints';
import { getBlueprint } from '../../../shared/config/restaurant/blueprints';
import { blueprintKinds, isChefWay } from '../../../shared/lib/kitchen/kitchen-grid';
import { BALANCE } from '../../../shared/config/balance.config';
import { RESTAURANT_LOBBY_BGM } from '../../../shared/config/music-registry';
import { atlasSwatch, getSwatchDef, swatchRef } from '../../../shared/config/swatch-registry';
import { getDungeonById } from '../../../features/dungeon/config/dungeon-registry';
import { WALKER_BODY_DY } from '../../../shared/class/walker-body';
import { HUB_NPC_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import type { Direction8 } from '../../../features/dungeon/lib/dungeon-player/pmd-animation-driver';
import type { DistrictDescriptor } from '../../../features/town/scenes/district/district-descriptor';
import type { ColliderSpec, MapPoint, MapRect, TiledMapJson } from '../../../features/town/scenes/district/district-map';
import type { DistrictStationDef } from '../../../features/town/scenes/district/district-stations';
import type { RoomPiece, RoomShape } from './room/room-art';
import { CAFE_CHEF_TABLE } from '../../../shared/config/restaurant/cafe-furniture';

/**
 * Spinda's Café as a map (doc 45 §4.1/§4.2) — a blueprint turned into the
 * Tiled JSON and `DistrictDescriptor` a `DistrictScene` already knows how to
 * stand in.
 *
 * `room-map.ts`'s idea, applied to a kitchen layout instead of a saved home
 * room: the map is GENERATED at runtime from data, inserted into the tilemap
 * cache, and from then on the district plumbing does everything it does
 * outdoors — colliders, fixed-zoom camera, crisp world text, the
 * nearest-within-radius `[E]` prompt, the exit zone with walk-into intent,
 * presence and ghosts. Nothing here is Phaser: a spec reads the output.
 *
 * ## Two coordinate systems, one grid
 *
 * The machine (R1) measures in 1/16-pixel units with a cell of
 * `BALANCE.restaurant.cellUnits`; the room is drawn at 16 px a cell with its
 * origin at (0,0), so a machine position is world px × 16 and nothing else.
 * `unitsToWorld` is that conversion, and the only one.
 *
 * ## What is solid, and when
 *
 * Both read ONE grid, `blueprintKinds` (potted plants included), which is
 * also the grid the room is drawn from (`room/room-art.ts`).
 *
 * The LOBBY walker is the ordinary 16 px district walker, and it walks the
 * dining room: chef floor, the customers' aisle, the doorway, and the seats
 * (a stool is not a wall when nobody is eating; `lobbyWalksOn`). Walls,
 * stations, tables and plants are solid, and so is the chef's table, which
 * is a lobby prop.
 *
 * During a SERVICE the walker's body is switched off and the machine owns
 * every chef, colliding them against its own grid (`isChefWay`: chef floor,
 * the aisle and the doorway — the lobby's set bar the seats). The two never
 * disagree about a cell they both use, because the lobby's walkable set is a
 * superset of the machine's.
 */

/** World px per blueprint cell — the home interior's `CELL_PX`. */
export const ROOM_CELL_PX = 16;

/** Machine units per world px (a cell is `cellUnits`, drawn at `ROOM_CELL_PX`). */
export const UNITS_PER_PX = BALANCE.restaurant.cellUnits / ROOM_CELL_PX;

/** The dungeon whose townsfolk a room's customers are when nobody has picked one (doc 45 R2: Tiny Woods). */
export const DEFAULT_PALETTE_DUNGEON = 'tiny-woods';

/**
 * Rows drawn ABOVE the grid: the back wall is two cells tall, and the grid's
 * row 0 is only its lower half (`room/room-art.ts`). Art only — nothing walks
 * there — but the camera frames it.
 */
export const WALL_ROWS_ABOVE = 1;

/**
 * What the DOM HUD keeps of the 1920×1080 canvas, in canvas px (the
 * approved HUD mockup, `docs/design/cafe-art/hud-mockup.png`): the clock bar
 * across the top, the chef chips along the bottom, and the ticket rail down
 * the left (kept on both sides, so the room stays centred). A layout
 * decision, not a tuning number: it is what makes §4.4's "×4 on 1920×1080"
 * come out of the arithmetic for every launch layout.
 *
 * The room's two purely decorative rows — the plaster above the grid and
 * the front wall — may sit under the bars; every row anything stands on, and
 * the back wall the top counters' prompts are drawn into, may not.
 */
export const HUD_BANDS = { top: 150, bottom: 72, side: 192 } as const;
const CANVAS_W = 1920;
const CANVAS_H = 1080;

/**
 * How far the door's exit trigger reaches past its own cell — into the room
 * and along the wall either side, in world px.
 *
 * The doorway is ONE cell and the walker's feet are exactly one cell wide, so
 * a trigger that was the doorway alone could only be reached pixel-aligned:
 * a walker a pixel off the aisle's line scrapes the wall beside the door and
 * never overlaps it (the R2 probe walked into exactly that). With this much
 * reach, pressing into the wall anywhere across the door's width leaves —
 * and the arrival spawn stands two cells in, so it never starts inside it.
 */
const DOOR_REACH_PX = 6;

/**
 * Can the lobby walker stand on a cell of this kind? Exactly where a chef on
 * shift may (`isChefWay`: chef floor, the aisle, the doorway) plus the
 * seats, since a stool is not a wall when nobody is eating. Derived from the
 * machine's rule rather than listed again, so the two can never drift: every
 * counter, station, table, wall and potted plant is solid to both.
 */
export function lobbyWalksOn(kind: CellKind | undefined): boolean {
    return isChefWay(kind) || kind === 'seat';
}

/**
 * Where the lobby's two walk-up stations stand, per layout, in cells.
 *
 * Not in the blueprint JSON: they are presentation (the chef's table is the
 * lobby, Spinda is the keeper), and R1's layouts are what the MACHINE needs.
 * Each is on dining-room floor, off the customers' aisle, and ≥ one walk-up
 * radius from the spawn so arriving never opens a prompt —
 * `restaurant-map.spec.ts` holds all of that for every layout.
 *
 * `chefTable` is the LEFT of the table's two cells. `records` (R15, §16.5)
 * is the floor cell in front of the records board, which hangs on the wall
 * cell beside it (`recordsBoardWall`).
 */
export const LOBBY_ANCHORS: Readonly<
    Record<
        string,
        { chefTable: [number, number]; spinda: [number, number]; records: [number, number]; zosmaCounter: [number, number] }
    >
> = {
    open: { chefTable: [6, 10], spinda: [17, 10], records: [1, 10], zosmaCounter: [22, 10] },
    diner: { chefTable: [17, 10], spinda: [17, 6], records: [1, 10], zosmaCounter: [6, 10] },
    split: { chefTable: [17, 10], spinda: [17, 6], records: [1, 10], zosmaCounter: [6, 10] },
    terrace: { chefTable: [5, 10], spinda: [16, 10], records: [20, 8], zosmaCounter: [11, 5] },
};

/**
 * The Zosma café's counter (#4189, doc 75 §6.2): a walk-up that exists only
 * while the relay has sent this client a café (`ZosmaCafeService.cafe`), so
 * it is not one of `restaurantStations` (always mounted) and has no anchor
 * on the generated map. The scene offers it as an extra prompt target at
 * `RestaurantLayout.zosmaCounter`.
 */
export const ZOSMA_COUNTER_KEY = 'zosma-cafe';
export const ZOSMA_COUNTER_LABEL_KEY = 'story.zosma.cafe.counter';

/** The lobby's walk-up stations, by key. */
export type RestaurantStationKey = 'chef-table' | 'spinda' | 'records';

/**
 * The cleared dungeon a run is "from" (doc 45 §4.2). It used to paint the
 * room's walls and floor in that dungeon's tiles; since the owner-approved
 * café art (2026-11-06) the room is Spinda's own wood café whatever was
 * picked, and the dungeon decides who walks in — the customers are its
 * townsfolk (`DUNGEON_SPAWN_TABLES`).
 */
export interface RestaurantPalette {
    dungeonId: string;
}

export function paletteFor(dungeonId: string): RestaurantPalette {
    return { dungeonId };
}

/**
 * The palette as a run's checkpoint records it (`CheckpointMeta.palette`):
 * the tileset and variant of the dungeon's wall swatch — the SAME row the
 * Wares counter sells (`swatch_<section>_<tileset>`), floor if it has no
 * wall — so a saved run finds its dungeon again on Continue
 * (`restaurant-lobby.ts`). Empty strings for a dungeon with neither.
 */
export function paletteSwatch(dungeonId: string): { tileset: string; variant: string } {
    const tileset = getDungeonById(dungeonId)?.tileset;
    const ref = (section: 'wall' | 'floor') => {
        const def = tileset ? getSwatchDef(`swatch_${section}_${tileset.toLowerCase()}`) : undefined;
        return def ? swatchRef(def) : undefined;
    };
    const swatch = atlasSwatch(ref('wall') ?? ref('floor'));
    return { tileset: swatch?.tileset ?? '', variant: swatch?.variant ?? '' };
}

export interface RestaurantLayout {
    blueprint: BlueprintDef;
    w: number;
    h: number;
    kinds: readonly CellKind[];
    /** Door cell (grid index) and the wall it is set in. */
    door: number;
    doorSide: 'up' | 'down' | 'left' | 'right';
    /** Where an arrival stands (sprite position), and which way they face. */
    spawn: MapPoint;
    spawnFacing: Direction8;
    /** Walk-up station points (sprite-space anchors, world px). */
    anchors: Record<RestaurantStationKey, MapPoint>;
    /** The Zosma café's counter (`ZOSMA_COUNTER_KEY`): a floor cell's centre, offered only while a café exists. */
    zosmaCounter: MapPoint;
    /** The chef's table's footprint — solid in the lobby. */
    chefTable: MapRect;
    /** Every collider the lobby walker meets. */
    colliders: ColliderSpec[];
    /** The exit trigger: the doorway cell plus `DOOR_REACH_PX` (walked INTO, never stood in). */
    exit: MapRect;
    zoom: number;
}

export function cellCentre(w: number, c: number): MapPoint {
    return {
        x: (c % w) * ROOM_CELL_PX + ROOM_CELL_PX / 2,
        y: Math.floor(c / w) * ROOM_CELL_PX + ROOM_CELL_PX / 2,
    };
}

/**
 * The SPRITE position whose 16 px feet box fills cell `c` exactly — the
 * walker's box hangs from `sprite.y` (`walker-body.ts`), so the sprite sits
 * half a box above the cell's centre.
 */
export function standOnCell(w: number, c: number): MapPoint {
    const centre = cellCentre(w, c);
    return { x: centre.x, y: centre.y - WALKER_BODY_DY };
}

/** A machine body centre (units) → the sprite position that stands there. */
export function unitsToWorld(x: number, y: number): MapPoint {
    return { x: x / UNITS_PER_PX, y: y / UNITS_PER_PX - WALKER_BODY_DY };
}

/**
 * The largest integer zoom that frames the whole room between the HUD's
 * bands (§4.4): every column clear of the ticket rail, and every row but the
 * two decorative ones clear of the bars (`HUD_BANDS`).
 */
export function roomZoom(w: number, h: number): number {
    for (let zoom = 8; zoom > 1; zoom--) {
        const cell = ROOM_CELL_PX * zoom;
        const wide = w * cell <= CANVAS_W - 2 * HUD_BANDS.side;
        const tall = (h + WALL_ROWS_ABOVE) * cell <= CANVAS_H - HUD_BANDS.top - HUD_BANDS.bottom + (WALL_ROWS_ABOVE + 1) * cell;
        if (wide && tall) return zoom;
    }
    return 1;
}

/**
 * The lobby's chef's table as the café art draws it: a ledger on a runner
 * across its two cells, feet on their bottom edge — the same rect the lobby
 * walker collides with (`RestaurantLayout.chefTable`). Put away for a
 * service, when the machine owns the room.
 */
export function chefTablePiece(layout: RestaurantLayout): RoomPiece {
    const t = layout.chefTable;
    const feetY = t.y + t.h;
    return {
        frame: CAFE_CHEF_TABLE.frame,
        x: t.x + t.w / 2,
        y: feetY,
        originX: 0.5,
        originY: 1,
        band: 'prop',
        feetY,
        cell: Math.floor(t.y / ROOM_CELL_PX) * layout.w + Math.floor(t.x / ROOM_CELL_PX),
        w: CAFE_CHEF_TABLE.w,
        h: CAFE_CHEF_TABLE.h,
    };
}

/** The room as `room/room-art.ts` draws it. */
export function roomShape(layout: RestaurantLayout): RoomShape {
    return {
        id: layout.blueprint.id,
        w: layout.w,
        h: layout.h,
        kinds: layout.kinds,
        door: layout.door,
        doorSide: layout.doorSide,
    };
}

const SIDE_DELTA = {
    up: [0, -1],
    down: [0, 1],
    left: [-1, 0],
    right: [1, 0],
} as const;

const INWARD_FACING: Record<RestaurantLayout['doorSide'], Direction8> = {
    up: 'down',
    down: 'up',
    left: 'right',
    right: 'left',
};

/** Compile a blueprint's room. Throws on an unknown id or a layout with no door. */
export function restaurantLayout(blueprintId: string): RestaurantLayout {
    const blueprint = getBlueprint(blueprintId);
    if (!blueprint) throw new Error(`unknown blueprint ${blueprintId}`);
    const w = blueprint.rows[0].length;
    const h = blueprint.rows.length;
    const kinds = blueprintKinds(blueprint);
    const door = kinds.indexOf('door');
    if (door < 0) throw new Error(`blueprint ${blueprintId} has no door`);
    const dx = door % w;
    const dy = Math.floor(door / w);
    const doorSide: RestaurantLayout['doorSide'] =
        dx === w - 1 ? 'right' : dx === 0 ? 'left' : dy === 0 ? 'up' : 'down';
    const [ox, oy] = SIDE_DELTA[doorSide];
    // Two cells in from the door, down the aisle: clear of the door's
    // trigger (`DOOR_REACH_PX`), so arriving never stands in the way out.
    const inside = (dy - 2 * oy) * w + (dx - 2 * ox);

    const lobby = LOBBY_ANCHORS[blueprintId];
    if (!lobby) throw new Error(`blueprint ${blueprintId} has no lobby anchors`);
    const at = ([x, y]: readonly [number, number]) => y * w + x;
    const tableLeft = at(lobby.chefTable);
    const tableCentre = cellCentre(w, tableLeft);
    const chefTable: MapRect = {
        x: tableCentre.x - ROOM_CELL_PX / 2,
        y: tableCentre.y - ROOM_CELL_PX / 2,
        w: ROOM_CELL_PX * 2,
        h: ROOM_CELL_PX,
    };

    const colliders: ColliderSpec[] = [];
    kinds.forEach((kind, c) => {
        if (lobbyWalksOn(kind)) return;
        colliders.push({
            kind: 'rect',
            x: (c % w) * ROOM_CELL_PX,
            y: Math.floor(c / w) * ROOM_CELL_PX,
            w: ROOM_CELL_PX,
            h: ROOM_CELL_PX,
        });
    });
    colliders.push({ kind: 'rect', ...chefTable });

    // The trigger is the doorway cell, reaching `DOOR_REACH_PX` into the room
    // and along the wall: walking INTO it (the district's intent rule) is
    // what leaves, standing beside it never does.
    const doorCell = cellCentre(w, door);
    const reach = DOOR_REACH_PX;
    const half = ROOM_CELL_PX / 2;
    const exit: MapRect =
        ox !== 0
            ? {
                  x: doorCell.x - half - (ox > 0 ? reach : 0),
                  y: doorCell.y - half - reach,
                  w: ROOM_CELL_PX + reach,
                  h: ROOM_CELL_PX + reach * 2,
              }
            : {
                  x: doorCell.x - half - reach,
                  y: doorCell.y - half - (oy > 0 ? reach : 0),
                  w: ROOM_CELL_PX + reach * 2,
                  h: ROOM_CELL_PX + reach,
              };

    return {
        blueprint,
        w,
        h,
        kinds,
        door,
        doorSide,
        spawn: standOnCell(w, inside),
        spawnFacing: INWARD_FACING[doorSide],
        anchors: {
            // The table's anchor is the seam between its two cells, where a
            // player walking up from the room sees its middle.
            'chef-table': { x: chefTable.x + ROOM_CELL_PX, y: tableCentre.y },
            spinda: cellCentre(w, at(lobby.spinda)),
            records: cellCentre(w, at(lobby.records)),
        },
        zosmaCounter: cellCentre(w, at(lobby.zosmaCounter)),
        chefTable,
        colliders,
        exit,
        zoom: roomZoom(w, h),
    };
}

/**
 * The layout as Tiled JSON, in the shape `readDistrictMap` reads: an
 * `obstacles` object layer, a `Stations` layer with the spawn and the two
 * walk-up points, and an `Exits` layer with the door.
 */
export function restaurantMap(layout: RestaurantLayout): TiledMapJson {
    const point = (name: string, p: MapPoint) => ({ name, x: p.x, y: p.y, point: true });
    return {
        width: layout.w,
        height: layout.h,
        tilewidth: ROOM_CELL_PX,
        tileheight: ROOM_CELL_PX,
        layers: [
            {
                name: 'obstacles',
                type: 'objectgroup',
                objects: layout.colliders.map(collider =>
                    collider.kind === 'rect'
                        ? { x: collider.x, y: collider.y, width: collider.w, height: collider.h }
                        : {
                              x: collider.cx - collider.r,
                              y: collider.cy - collider.r,
                              width: collider.r * 2,
                              height: collider.r * 2,
                              ellipse: true,
                          },
                ),
            },
            {
                name: 'Stations',
                type: 'objectgroup',
                objects: [
                    point('spawn', layout.spawn),
                    point('chef-table', layout.anchors['chef-table']),
                    point('spinda', layout.anchors.spinda),
                    point('records', layout.anchors.records),
                ],
            },
            {
                name: 'Exits',
                type: 'objectgroup',
                objects: [
                    {
                        name: 'door',
                        x: layout.exit.x,
                        y: layout.exit.y,
                        width: layout.exit.w,
                        height: layout.exit.h,
                    },
                ],
            },
        ],
    };
}

/**
 * The room's descriptor. `cacheKey` is per LAYOUT, because the scene draws a
 * different map when the lobby picks a different blueprint and Phaser's cache
 * is keyed, not versioned (the plot's reason for the field).
 */
export function restaurantDescriptor(layout: RestaurantLayout): DistrictDescriptor {
    return {
        key: Scenes.Restaurant,
        cacheKey: `${Scenes.Restaurant}-${layout.blueprint.id}`,
        // Generated and inserted into the tilemap cache before the district
        // resolves its assets — see `RestaurantScene.resolveDescriptor`.
        mapJson: '',
        zoom: layout.zoom,
        bgm: RESTAURANT_LOBBY_BGM,
        presence: 'restaurant',
        spawnDefault: layout.spawn,
        spawnFacings: { [Scenes.DistrictNorth]: layout.spawnFacing },
        spawns: { [Scenes.DistrictNorth]: 'spawn' },
        exits: {
            door: {
                to: Scenes.DistrictNorth,
                spawnOnArrival: Scenes.Restaurant,
                intent: layout.doorSide,
            },
        },
    };
}

/**
 * The lobby's walk-up stations. Spinda is `swappable` for the Bellossom
 * reason — she stands on open floor, and a walk-up must never walk through
 * her — and the chef's table is a table with no keeper. Her row is where she
 * STARTS: between shifts she walks a round and her walk-up goes with her
 * (`ambience/spinda-rounds.ts`).
 */
export function restaurantStations(layout: RestaurantLayout): DistrictStationDef<RestaurantStationKey>[] {
    return [
        {
            key: 'chef-table',
            anchor: 'chef-table',
            ...layout.anchors['chef-table'],
            labelKey: 'story.restaurant.room.chefTable',
        },
        {
            key: 'spinda',
            anchor: 'spinda',
            ...layout.anchors.spinda,
            labelKey: 'story.restaurant.room.spinda',
            npcId: '0327',
            npcName: 'Spinda',
            swappable: true,
            // She walks her rounds between shifts (`ambience/spinda-rounds.ts`).
            keeperAnimations: HUB_NPC_ANIMATIONS,
        },
        {
            key: 'records',
            anchor: 'records',
            ...layout.anchors.records,
            labelKey: 'story.restaurant.records.station',
        },
    ];
}

/**
 * The wall cell the records board hangs on: the first wall beside its
 * anchor, looking up, left, right, then down — or the anchor itself on a
 * layout that put it in open floor.
 */
export function recordsBoardWall(layout: RestaurantLayout): number {
    const [x, y] = LOBBY_ANCHORS[layout.blueprint.id]?.records ?? [0, 0];
    for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= layout.w || ny >= layout.h) continue;
        // An outer wall, never a `partition`: planning may move those, and a
        // board hung on one would be left hanging in the air.
        if (layout.kinds[ny * layout.w + nx] === 'wall') return ny * layout.w + nx;
    }
    return y * layout.w + x;
}

/** Walkable for the lobby walker — the complement of what `restaurantLayout` makes solid. */
export function lobbyWalkable(layout: RestaurantLayout, c: number): boolean {
    if (c < 0 || c >= layout.kinds.length) return false;
    if (!lobbyWalksOn(layout.kinds[c])) return false;
    const { x, y } = cellCentre(layout.w, c);
    const t = layout.chefTable;
    return !(x > t.x && x < t.x + t.w && y > t.y && y < t.y + t.h);
}

/**
 * The lobby cell nearest `c` (breadth-first, 4-neighbour, fixed order), for
 * putting the walker back where a chef ended a service. A chef always ends
 * on a cell the lobby walks — EXCEPT under the chef's table, which is put
 * away for the service and back for the lobby, so a chef who finished beside
 * it must not come back inside it; and never the doorway, which a chef may
 * cross on shift but where the walker would be standing in the exit.
 */
export function nearestLobbyCell(layout: RestaurantLayout, c: number): number {
    const lands = (cell: number) => cell !== layout.door && lobbyWalkable(layout, cell);
    if (lands(c)) return c;
    const { w, kinds } = layout;
    const seen = new Set([c]);
    const queue = [c];
    for (let head = 0; head < queue.length; head++) {
        const at = queue[head];
        for (const next of [at - w, at + 1, at + w, at - 1]) {
            if (next < 0 || next >= kinds.length || seen.has(next)) continue;
            if (Math.abs((next % w) - (at % w)) > 1) continue;
            if (lands(next)) return next;
            seen.add(next);
            queue.push(next);
        }
    }
    return layout.door;
}
