import type { HouseDef, HouseId } from '../../../shared/config/home/house-registry';
import type { ResolvedHouseVisual } from '../lib/house-visual';
import { houseModelId } from '../../../shared/config/model-registry';
import { packsOn } from '../../../shared/config/pack-switch';
import { packHouseFor } from '../config/pack-houses.config';
import { houseModelSetbackWorld } from '../lib/house-model-footprint';

/*
 * The yard's structure as a 3D view stands it: the room's yard pane
 * (`Home3dYardFacts.house`) and the camp (`PlotFacts.house`) read the same
 * shape. Its own file so the camp's types (`plot-scene-source.ts`) need not
 * import `Home3dOverlayService`'s module, which sits above them.
 */

export interface Home3dYardHouse {
    /** Which structure this is (`HouseDef.id`): the camp's 3D view keys its model slot on it. */
    readonly structure: HouseId;
    /**
     * The structure the plot stands for this owner, when 2D draws another
     * (`drawableHouse`: a hero house drawn as the plain house, a starter's
     * tent as the plain tent). The camp asks its model first: 3D keeps the
     * starter lines' own models (`camp3dHouseModelIds`).
     */
    readonly intended?: HouseId;
    /** The packs' house of this home's level (`packHouseFor`), asked for first; absent for the tent and the tiny house. */
    readonly packModel?: string;
    readonly sheet: string;
    readonly w: number;
    readonly h: number;
    readonly door: { readonly x: number; readonly y: number };
    /**
     * The picture's column over the door, px from its left edge
     * (`houseDoorX`). Absent, the middle: every structure but the dome and
     * the hut draws its doorway there.
     */
    readonly doorX?: number;
    readonly visual?: ResolvedHouseVisual;
    /**
     * The size the structure's 3D model stands at, where the camp fits it
     * so no route is cut (`fitHouseModel`, owner 2026-11-21): the walker
     * collides with exactly that ground. Absent, full size.
     */
    readonly modelScale?: number;
    /**
     * How far behind the door line each model slot the view may stand
     * (`camp3dHouseModelIds`) sets its origin, world units at full size
     * (`houseModelSetbackWorld`): its front on the door line. Measured in the
     * main chunk, so the 3D chunks never carry the table. Absent for a slot
     * with no measured row: it stands on the door as it came.
     */
    readonly modelSetbacks?: Readonly<Record<string, number>>;
}

/**
 * The yard's structure for the 3D view: sheet, display size, door, and the
 * resolved authored sheets — copied, with no clock and no pose in them.
 * `intended` is the structure before 2D's stand-in (`drawableHouse`),
 * carried only when it differs from `house`; `modelScale` only when it is
 * not 1. `level` is the home's, for the packs' house.
 */
export function home3dYardHouse(
    house: HouseDef, door: { readonly x: number; readonly y: number }, visual: ResolvedHouseVisual | null, intended?: HouseDef,
    modelScale = 1, level = 0,
): Home3dYardHouse {
    const packModel = packsOn() ? packHouseFor(level) : undefined;
    const slots = [intended && intended.id !== house.id ? intended.id : undefined, house.id]
        .filter((id): id is HouseId => id !== undefined).map(houseModelId).concat(packModel ?? []);
    const modelSetbacks = Object.fromEntries(slots.flatMap(id => {
        const setback = houseModelSetbackWorld(id);
        return setback > 0 ? [[id, setback]] : [];
    }));
    return {
        structure: house.id,
        ...(modelScale !== 1 ? { modelScale } : {}),
        ...(Object.keys(modelSetbacks).length ? { modelSetbacks } : {}),
        ...(intended && intended.id !== house.id ? { intended: intended.id } : {}),
        ...(packModel ? { packModel } : {}),
        sheet: house.sheet,
        w: house.art.w,
        h: house.art.h,
        door: { x: door.x, y: door.y },
        ...(house.doorX !== undefined ? { doorX: house.doorX } : {}),
        ...(visual && visual.day === house.sheet ? { visual: {
            day: visual.day,
            night: visual.night,
            doorRows: [...visual.doorRows],
            flickerColumns: visual.flickerColumns,
            frame: { w: visual.frame.w, h: visual.frame.h },
        } } : {}),
    };
}
