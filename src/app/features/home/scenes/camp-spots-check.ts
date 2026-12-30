import { BALANCE } from '../../../shared/config/balance.config';
import { campPickupsFor } from '../../../shared/config/camp/camp-pickups.config';
import { campYardLimit } from '../../../shared/config/home/yard-plots.config';
import { isCampId, type TerrainDef } from '../../../shared/config/terrain-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { arrivalPoint, districtExitRects } from '../../../core/scenes/district-kit/district-descriptor';
import type { ColliderSpec, DistrictMapData, MapPoint, MapRect } from '../../../core/scenes/district-kit/district-map';
import { campDressingItems } from '../config/camp-dressing.config';
import { waresStallCollider, waresStallFor } from '../config/wares-stall';
import type { CampSpots, CellsAway } from '../lib/camp-spots';
import { hitsColliders, yardOrigin } from './base-ground';
import { campWalls } from './camp-walls';
import { doorstep, fitHouseModel, houseColliderBoxes, PropFlood, scaleHouseModel, yardPieceBox, type PlotHouse } from './plot-prop-colliders';

/**
 * Whether the house and Sudowoodo's shop may stand where a player wants
 * them on a camp. Nothing here may lock a player in or out: from the road's
 * arrival the door, the step in front of it, the shop's counter, the sign,
 * the pond, every pickup and the road home must all stay as open as they
 * are with both where the camp puts them. The yard editor asks it before it
 * lets one be put down, and the camp asks it again before it stands them
 * (`stand`), so a home saved on other ground, or by another version of the
 * game, falls back to the camp's own places. It reads the map alone, never
 * the yard's furniture, so a visitor's camp gives the same answer.
 */

/** Why something may not stand there: off the camp's level ground, on something the camp has there, too near another place to walk up to, or in the way. */
export type SpotTrouble = 'outside' | 'blocked' | 'near' | 'way';

export interface StandingSpots {
    readonly door: MapPoint;
    readonly shop: MapPoint | null;
    /** The two as cells from where the camp puts them. */
    readonly house: CellsAway;
    readonly stall: CellsAway;
}

export interface CampSpotsInput {
    readonly terrain: Pick<TerrainDef, 'id' | 'descriptor' | 'water'>;
    readonly map: Pick<DistrictMapData, 'widthPx' | 'heightPx' | 'stations' | 'anchors' | 'exits'>;
    /** The map's `house` point. */
    readonly home: MapPoint;
    /** The walls a walker meets there, with neither the house nor the shop among them. */
    readonly walls: readonly ColliderSpec[];
    /** The structure on the door at the size it stands at, or null while none is drawn. */
    readonly house: PlotHouse | null;
}

const HERE: CellsAway = { x: 0, y: 0 };
/** From the keeper's feet to a point whose spot below is the ground a buyer stands on, px. */
const COUNTER_DY = 10;
/** The first of `PropFlood.routes`: the arrival, the door's own point, the door's prompt and the step in front of it. */
const ALWAYS = 4;
/** Px. */
const SAMPLE = 8;
/** So many answers are kept: there are thousands of places between the cells, and one being moved is asked about again and again where it is. */
const MOST_KNOWN = 500;

const moved = (from: MapPoint, by: CellsAway): MapPoint => ({ x: from.x + by.x * CELL_PX, y: from.y + by.y * CELL_PX });
const overlap = (a: MapRect, b: MapRect): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const within = (a: MapRect, b: MapRect): boolean => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
const nearestIn = (box: MapRect, { x, y }: MapPoint): MapPoint => ({ x: Math.min(Math.max(x, box.x), box.x + box.w), y: Math.min(Math.max(y, box.y), box.y + box.h) });
const isMoved = ({ x, y }: CellsAway): boolean => x !== 0 || y !== 0;

export class CampSpotsCheck {
    private readonly stall: MapPoint | null;
    /** The camp's level ground: nothing of either may stand past it. */
    private readonly level: MapRect;
    /** The camp's own fire: it goes out of the house's way (`plotPropColliders`), not out of the shop's. */
    private readonly fires: readonly MapRect[];
    /** What is walked up to besides the two: they keep clear of all of it. */
    private readonly others: readonly MapPoint[];
    /** The road home, whose own prompt would name the way out at a door beside it. */
    private readonly road: MapRect | undefined;
    private flood: { readonly at: PropFlood; readonly before: readonly boolean[] } | null = null;
    private deep: number | undefined;
    private readonly known = new Map<string, SpotTrouble | null>();

    constructor(private readonly input: CampSpotsInput) {
        const { terrain, map, home } = input;
        this.stall = waresStallFor(terrain.id) ?? null;
        const size = isCampId(terrain.id) ? campYardLimit(terrain.id) : { w: 1, h: 1 };
        const origin = yardOrigin(home, 0, size);
        this.level = { ...origin, w: size.w * CELL_PX, h: size.h * CELL_PX };
        this.fires = campDressingItems(terrain.id, size).flatMap(item => yardPieceBox(item, origin) ?? []);
        this.road = districtExitRects(terrain.descriptor, map).get('hub');
        this.others = [
            ...map.stations.filter(({ name }) => name === 'sign' || (name === 'pond' && terrain.water)).map(({ x, y }) => ({ x, y })),
            ...campPickupsFor(terrain.id).map(({ x, y }) => ({ x, y })),
        ];
    }

    /** What is wrong with the two there; null when they may stand. */
    trouble(house: CellsAway, stall: CellsAway): SpotTrouble | null {
        const key = `${house.x},${house.y},${stall.x},${stall.y}`;
        const known = this.known.get(key);
        if (known !== undefined) return known;
        const answer = this.look(house, stall);
        if (this.known.size >= MOST_KNOWN) this.known.clear();
        this.known.set(key, answer);
        return answer;
    }

    /** Where the two stand for a player who wants them there: both, or the one that may, or neither moved. */
    stand(spots: CampSpots | null | undefined): StandingSpots {
        const house = spots?.house ?? HERE;
        const stall = this.stall && spots?.camp === this.input.terrain.id ? spots.shop ?? HERE : HERE;
        const [h, s] = ([[house, stall], [house, HERE], [HERE, stall]] as const).find(([a, b]) => !this.trouble(a, b)) ?? [HERE, HERE];
        return { door: moved(this.input.home, h), shop: this.stall && moved(this.stall, s), house: h, stall: s };
    }

    private look(house: CellsAway, stall: CellsAway): SpotTrouble | null {
        // Where the camp puts them is always good, whatever else is said below.
        if (!isMoved(house) && !isMoved(stall)) return null;
        const { home, walls } = this.input;
        const door = moved(home, house);
        const shop = this.stall && moved(this.stall, stall);
        const houseBoxes = this.input.house ? houseColliderBoxes(door, this.input.house) : [];
        const shopBoxes: MapRect[] = shop ? [waresStallCollider(shop)] : [];
        const step = doorstep(door);
        const put = [...(isMoved(house) ? [...houseBoxes, step] : []), ...(isMoved(stall) ? shopBoxes : [])];
        if (!put.every(box => within(box, this.level))) return 'outside';
        if ((isMoved(house) && hitsColliders(step, walls)) || (isMoved(stall) && shopBoxes.some(box => hitsColliders(box, walls) || this.fires.some(fire => overlap(fire, box))))) return 'blocked';
        if (shopBoxes.some(box => [...houseBoxes, step].some(other => overlap(box, other)))) return 'blocked';
        // The dearest of these, so the last.
        if (isMoved(house) && houseBoxes.reduce((all, box) => all + this.buried(box), 0) > this.buriedAtHome()) return 'blocked';
        const apart = (a: MapPoint, b: MapPoint): boolean => Math.hypot(a.x - b.x, a.y - b.y) >= BALANCE.walkUpPromptRadiusPx;
        if (shop && !apart(door, shop)) return 'near';
        const news = [...(isMoved(house) ? [door] : []), ...(isMoved(stall) && shop ? [shop] : [])];
        if (news.some(point => !this.others.every(other => apart(point, other)) || (this.road && !apart(point, nearestIn(this.road, point))))) return 'near';
        const { at, before } = this.flood ??= this.start();
        const now = at.routes([...houseBoxes, ...shopBoxes], { door, stations: this.stations(shop) });
        // Arrival, door and doorstep always; of the rest, whatever was open before.
        return now.every((open, index) => open || (index >= ALWAYS && !before[index])) ? null : 'way';
    }

    /** How much of a box is in the camp's walls. The big houses stand with their backs in the rock where the camp puts them, and may anywhere, no deeper. */
    private buried(box: MapRect): number {
        let count = 0;
        for (let x = box.x; x < box.x + box.w; x += SAMPLE) {
            for (let y = box.y; y < box.y + box.h; y += SAMPLE) if (hitsColliders({ x, y, w: SAMPLE, h: SAMPLE }, this.input.walls)) count++;
        }
        return count;
    }

    private buriedAtHome(): number {
        const { house, home } = this.input;
        return this.deep ??= (house ? houseColliderBoxes(home, house) : []).reduce((all, box) => all + this.buried(box), 0);
    }

    /** The routes with both where the camp puts them: what every other place is held to. */
    private start(): { readonly at: PropFlood; readonly before: readonly boolean[] } {
        const { terrain, map, home, walls, house } = this.input;
        const { widthPx, heightPx } = map;
        const at = new PropFlood({
            door: home, house, placed: [], origin: { x: 0, y: 0 },
            map: { colliders: walls, widthPx, heightPx },
            spawn: map.anchors.get('spawn') ?? arrivalPoint(terrain.descriptor, map as DistrictMapData).spawn,
            stations: this.stations(this.stall),
            exit: this.road,
        });
        const boxes = [...(house ? houseColliderBoxes(home, house) : []), ...(this.stall ? [waresStallCollider(this.stall)] : [])];
        return { at, before: at.routes(boxes) };
    }

    private stations(shop: MapPoint | null): MapPoint[] {
        return [...(shop ? [{ x: shop.x, y: shop.y + COUNTER_DY }] : []), ...this.others];
    }
}

/**
 * The size a house's 3D model stands at on a camp: the largest that keeps
 * every route open where the camp puts it (`fitHouseModel`). It keeps that
 * size wherever its owner moves it, so moving never makes a house smaller.
 */
export function houseScaleOn(terrain: Pick<TerrainDef, 'id' | 'descriptor' | 'water'>, map: DistrictMapData, home: MapPoint, house: PlotHouse): number {
    // The stall counts whether or not it stands (a visit shows none), so a house has one size on a camp.
    const stall = waresStallFor(terrain.id);
    return fitHouseModel({
        door: home,
        house,
        map: { colliders: stall ? [...map.colliders, waresStallCollider(stall)] : map.colliders, widthPx: map.widthPx, heightPx: map.heightPx },
        spawn: map.anchors.get('spawn') ?? arrivalPoint(terrain.descriptor, map).spawn,
        stations: [
            ...map.stations.filter(({ name }) => name === 'sign' || (name === 'pond' && terrain.water)).map(({ x, y }) => ({ x, y })),
            ...(stall ? [stall] : []),
        ],
        exit: districtExitRects(terrain.descriptor, map).get('hub'),
    });
}

/** The check for a camp and the house on it, `house` at its full size. */
export function campSpotsCheck(terrain: Pick<TerrainDef, 'id' | 'descriptor' | 'water'>, map: DistrictMapData, home: MapPoint, house: PlotHouse | null): CampSpotsCheck {
    return new CampSpotsCheck({
        terrain, map, home,
        walls: campWalls(terrain.id) ?? map.colliders,
        house: house && scaleHouseModel(house, houseScaleOn(terrain, map, home, house)),
    });
}
