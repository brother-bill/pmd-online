import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import type { AnimatedPropHandle } from '../../../shared/lib/dungeon/sheets/animated-prop';
import { AMBIENT_DEPTH } from '../hub-world/hub-ambient-props';
import {
    CELL_PX,
    propDepth,
    type RoomOrigin,
} from '../../../shared/lib/home/furniture-draw';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home/placement';
import { drawPlacedItem, type ShadowArt } from './placed-props';

/**
 * The yard, drawn on the outdoor map (design doc 31 §2.3, ticket D2).
 *
 * Doc 31 §1's last rendering gap: "the yard's placed furniture is not drawn
 * on the outdoor map; only interiors render `placed[]`". Everything needed to
 * close it already existed — the editor has always let you decorate the yard,
 * the yard has always been saved, and it has always ridden the snapshot to
 * visitors (`boundHomeSnapshot` even drops it first). It was simply never
 * drawn, so a player could spend an evening arranging a yard and then walk
 * out of the house into an empty one.
 *
 * WHAT IS DIFFERENT FROM THE INTERIOR. The yard has no room to build: no
 * void, no wall row, no floor skin, no doorway — the plot's own tilemap is
 * the ground, and the fence around it was drawn by `createProps` before any
 * of this existed. So this is the interior set with everything except the
 * pieces removed, which is exactly `drawPlacedItem` called in a loop.
 *
 * DEPTH is the hub's ambient-prop band (doc 31 §2.3: "with the hub's ambient
 * prop depth rules"), refined per row so a yard sorts front-to-back with
 * itself and with whoever is walking through it (`yardWalkerDepth`).
 */

export interface YardSetOptions {
    scene: Phaser.Scene;
    room: RoomLayout;
    /** Yard origin in world pixels (top-left of cell 0,0) on the plot map. */
    originX: number;
    originY: number;
    /** Show the PLACEHOLDER labels (?debug only, fleet acceptance rule). */
    debug: boolean;
    text: (
        x: number,
        y: number,
        text: string,
        sizeWorldPx: number,
        overrides?: Phaser.Types.GameObjects.Text.TextStyle,
    ) => Phaser.GameObjects.Text;
    nameOf: (def: FurnitureDef) => string;
    propKey: (def: FurnitureDef) => string;
    animatedProp?: (def: FurnitureDef) => AnimatedPropHandle | null;
    reducedMotion?: boolean;
    shadow?: ShadowArt | null;
    /**
     * The garden's day key and the glint art (doc 31 §2.1, D4) — read at
     * every draw through a callback rather than captured once, because the
     * day pointer moves under a yard that is already on screen (the roll runs
     * when the scene comes up, and again when the player sleeps) and a
     * captured value would leave yesterday's glints lit.
     */
    gardenDay?: () => string | undefined;
    glintArt?: () => { texture: string; frame: string } | null;
}

export interface YardSet {
    /** Re-render after an editor commit, or after the visited home changes. */
    refresh(room: RoomLayout): void;
    /** How many pieces are on screen — the scene y-sorts only when >0. */
    count(): number;
    destroy(): void;
}

/** Label depth on the plot: above the props, under the interact prompt. */
const YARD_LABEL_DEPTH = AMBIENT_DEPTH + 10;

/**
 * Depth for a walker whose feet are at `worldY`, on the props' own scale.
 *
 * A prop that stands on row R has its feet on the BOTTOM of that row, one
 * cell further down than the row's top edge — so a walker's feet convert to
 * the same scale with `y/CELL - 1`, and the two are then directly comparable.
 * Continuous rather than snapped to a row: the plot's walker moves in pixels,
 * and a row-snapped depth would pop the leader in front of a hedge a whole
 * cell before their feet reached it.
 *
 * `WALKER_TIE_BREAK` settles the exact crossover in the walker's favour —
 * feet level with a prop's feet reads as standing in front of it — and is
 * deliberately much smaller than half a row, so it decides ties and never an
 * ordering.
 */
export function yardWalkerDepth(originY: number, worldY: number): number {
    return propDepth(AMBIENT_DEPTH, (worldY - originY) / CELL_PX - 1) + WALKER_TIE_BREAK;
}

const WALKER_TIE_BREAK = 0.002;

export function buildYardSet(options: YardSetOptions): YardSet {
    const { scene } = options;
    let objects: Phaser.GameObjects.GameObject[] = [];
    let room = options.room;

    const origin: RoomOrigin = { x: options.originX, y: options.originY };

    const clear = () => {
        for (const object of objects) object.destroy();
        objects = [];
    };

    const depthFor = (_def: FurnitureDef, _item: PlacedItem, bottomRow: number): number =>
        propDepth(AMBIENT_DEPTH, bottomRow);

    const draw = () => {
        for (const item of room.placed) {
            objects.push(
                ...drawPlacedItem(item, {
                    scene,
                    origin,
                    depthFor,
                    animatedProp: options.animatedProp,
                    reducedMotion: options.reducedMotion,
                    shadow: options.shadow,
                    debug: options.debug,
                    text: options.text,
                    nameOf: options.nameOf,
                    propKey: options.propKey,
                    labelDepth: YARD_LABEL_DEPTH,
                    gardenDay: options.gardenDay?.(),
                    glintArt: options.glintArt?.(),
                }),
            );
        }
    };

    draw();

    return {
        refresh(next: RoomLayout) {
            room = next;
            clear();
            draw();
        },
        count(): number {
            return room.placed.length;
        },
        destroy: clear,
    };
}
