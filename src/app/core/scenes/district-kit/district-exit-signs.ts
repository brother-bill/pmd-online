import { BALANCE } from '../../../shared/config/balance.config';
import { LOADING_PLACE_KEYS } from '../../../shared/config/loading-titles';
import type { Scenes } from '../../../shared/enums/scenes';
import type { DistrictExit } from './district-descriptor';
import type { MapPoint, MapRect } from './district-map';

/**
 * Every way out of an outdoor map, as something a player can SEE (owner
 * playtest 2026-11-13: "I can't tell how to return to the pokemon square on
 * the right side since the hitbox is hard to tell since its invisible").
 *
 * An exit was a rect on the map's "Exits" layer (or a descriptor fallback)
 * and an overlap zone, and nothing else: a camp's road home is an 8×16 strip
 * against its tree wall, drawn nowhere. This module turns the SAME data the
 * overlap fires on into what the scene draws and says about it, so the two
 * can never disagree:
 *
 *  - `trigger`: the rect the overlap fires on, unchanged. The marker outlines
 *    exactly this (the ticket's "the trigger's size matches what is drawn").
 *  - `path`: the road patch leading INTO the trigger, on the walkable side,
 *    `BALANCE.exitMarker.pathLengthPx` long and never narrower than a walker.
 *  - `dir`: the way you walk to leave — the exit's `intent`, or, for an exit
 *    that takes any direction (a friend area's), the map edge it is nearest.
 *  - `placeKey`: the destination's name, the loading curtain's own row
 *    (`LOADING_PLACE_KEYS`), so the prompt names the place the curtain will.
 *
 * One table for every map: `DistrictScene` builds it from its exit rects, the
 * 2D marker (`district-exit-markers.ts`) and the walk-up prompt read it, and
 * the plot hands it to the camp's 3D view (`PlotFacts.exits`). A new map gets
 * all of it by having exits. Phaser-free, so specs read it directly.
 */

export type ExitDirection = 'left' | 'right' | 'up' | 'down';

export interface ExitSign {
    /** The exit's name, as on the map's "Exits" layer and the descriptor. */
    readonly name: string;
    /** The scene it hands off to. */
    readonly to: string;
    readonly dir: ExitDirection;
    readonly trigger: Readonly<MapRect>;
    readonly path: Readonly<MapRect>;
    /** i18n key of the destination's name (`story.loading.place.*`). */
    readonly placeKey: string;
    /**
     * How near its trigger the walk-up prompt offers it, when nearer than
     * the map's radius (`nearestWithin`'s `reachPx`). Absent: the map's.
     */
    readonly reachPx?: number;
}

/** The walk-up key an exit's prompt is filed under; never a station's or an interactable's. */
const EXIT_KEY_PREFIX = 'exit:';

export function exitPromptKey(name: string): string {
    return `${EXIT_KEY_PREFIX}${name}`;
}

export function isExitPromptKey(key: string | null | undefined): key is string {
    return !!key && key.startsWith(EXIT_KEY_PREFIX);
}

/** The exit name behind a prompt key, or null for any other key. */
export function exitNameOfPromptKey(key: string | null | undefined): string | null {
    return isExitPromptKey(key) ? key.slice(EXIT_KEY_PREFIX.length) : null;
}

/** The arrow a prompt points with. A glyph, not words: the sentence around it is translated. */
export const EXIT_ARROWS: Readonly<Record<ExitDirection, string>> = {
    left: '←',
    right: '→',
    up: '↑',
    down: '↓',
};

/** The compass word a screen reader hears for a direction (`story.district.exit.direction.*`). */
export function exitDirectionKey(dir: ExitDirection): string {
    return `story.district.exit.direction.${dir}`;
}

/** The fallback name when a destination has no curtain row (never today: `LOADING_PLACE_KEYS` is total). */
const UNKNOWN_PLACE_KEY = 'story.loading.place.hub';

export function exitPlaceKey(to: string): string {
    return LOADING_PLACE_KEYS[to as Scenes] ?? UNKNOWN_PLACE_KEY;
}

/**
 * Which way a walker leaves through `rect`: the exit's own intent, else the
 * map edge the rect is nearest (a friend area's exits take any direction,
 * and every one of them is laid against an edge).
 */
export function exitDirection(
    exit: Pick<DistrictExit, 'intent'>,
    rect: MapRect,
    map: { width: number; height: number },
): ExitDirection {
    if (exit.intent) return exit.intent;
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    const edges: [ExitDirection, number][] = [
        ['right', map.width - cx],
        ['left', cx],
        ['down', map.height - cy],
        ['up', cy],
    ];
    return edges.reduce((best, edge) => (edge[1] < best[1] ? edge : best))[0];
}

function clipToMap(rect: MapRect, map: { width: number; height: number }): MapRect {
    const x0 = Math.max(0, rect.x);
    const y0 = Math.max(0, rect.y);
    const x1 = Math.min(map.width, rect.x + rect.w);
    const y1 = Math.min(map.height, rect.y + rect.h);
    return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/**
 * The road patch leading into `trigger` from the map side: it starts at the
 * trigger's inner edge and runs `lengthPx` back the way a walker comes from,
 * as wide as the trigger across (at least `minWidthPx`, centred on it), held
 * inside the map.
 */
export function exitPathRect(
    trigger: MapRect,
    dir: ExitDirection,
    map: { width: number; height: number },
    lengthPx: number = BALANCE.exitMarker.pathLengthPx,
    minWidthPx: number = BALANCE.exitMarker.minPathWidthPx,
): MapRect {
    const horizontal = dir === 'left' || dir === 'right';
    const span = Math.max(horizontal ? trigger.h : trigger.w, minWidthPx);
    const centre = horizontal ? trigger.y + trigger.h / 2 : trigger.x + trigger.w / 2;
    const across = { from: centre - span / 2, size: span };
    let rect: MapRect;
    switch (dir) {
        case 'right':
            rect = { x: trigger.x - lengthPx, y: across.from, w: lengthPx, h: across.size };
            break;
        case 'left':
            rect = { x: trigger.x + trigger.w, y: across.from, w: lengthPx, h: across.size };
            break;
        case 'down':
            rect = { x: across.from, y: trigger.y - lengthPx, w: across.size, h: lengthPx };
            break;
        case 'up':
            rect = { x: across.from, y: trigger.y + trigger.h, w: across.size, h: lengthPx };
            break;
    }
    return clipToMap(rect, map);
}

/**
 * Every exit in play on a map, as a sign. `rects` is the mounted map's exit
 * rects (`MountedDistrictMap.exits`, plus whatever a subclass adds); an
 * exit with no descriptor row fires nothing and is not drawn. Two names on
 * one rect bound for one place (a friend area's `hub` and `square`) are one
 * sign: they are one road.
 */
export function exitSigns(
    exits: Readonly<Record<string, DistrictExit>>,
    rects: ReadonlyMap<string, MapRect>,
    map: { width: number; height: number },
): ExitSign[] {
    const signs: ExitSign[] = [];
    for (const [name, rect] of rects) {
        const exit = exits[name];
        if (!exit) continue;
        const duplicate = signs.some(sign => sign.to === exit.to &&
            sign.trigger.x === rect.x && sign.trigger.y === rect.y &&
            sign.trigger.w === rect.w && sign.trigger.h === rect.h);
        if (duplicate) continue;
        const dir = exitDirection(exit, rect, map);
        signs.push({
            name,
            to: exit.to,
            dir,
            trigger: { ...rect },
            path: exitPathRect(rect, dir, map),
            placeKey: exitPlaceKey(exit.to),
        });
    }
    return signs;
}

/**
 * Where an exit's prompt is measured from: the point of its trigger nearest
 * the walker, so a long trigger (the Cliff's 216 px road home) offers itself
 * along its whole length rather than only at its middle.
 */
export function exitPromptPoint(sign: Pick<ExitSign, 'trigger'>, x: number, y: number): MapPoint {
    const { trigger } = sign;
    return {
        x: Math.min(Math.max(x, trigger.x), trigger.x + trigger.w),
        y: Math.min(Math.max(y, trigger.y), trigger.y + trigger.h),
    };
}

/**
 * The chevrons drawn along a sign's path: their tips, walking order (the
 * last one is at the trigger), one every `spacingPx`, down the patch's
 * middle. At least one, so the shortest patch still points.
 */
export function exitChevronTips(
    sign: Pick<ExitSign, 'path' | 'dir'>,
    spacingPx: number = BALANCE.exitMarker.chevronSpacingPx,
): MapPoint[] {
    const { path, dir } = sign;
    const horizontal = dir === 'left' || dir === 'right';
    const length = horizontal ? path.w : path.h;
    const count = Math.max(1, Math.floor(length / spacingPx));
    const step = length / count;
    const tips: MapPoint[] = [];
    for (let i = 1; i <= count; i++) {
        // The i-th tip sits i steps along the walk, the last on the trigger's inner edge.
        const along = i * step;
        switch (dir) {
            case 'right':
                tips.push({ x: path.x + along, y: path.y + path.h / 2 });
                break;
            case 'left':
                tips.push({ x: path.x + path.w - along, y: path.y + path.h / 2 });
                break;
            case 'down':
                tips.push({ x: path.x + path.w / 2, y: path.y + along });
                break;
            case 'up':
                tips.push({ x: path.x + path.w / 2, y: path.y + path.h - along });
                break;
        }
    }
    return tips;
}

/**
 * Where the columns of chevrons sit across a sign's road, as offsets from
 * the road's middle line: one column every `laneSpacingPx`, spread evenly
 * and centered, so a wide road mouth (the Guild Grounds' 96 px road south)
 * is marked across its width. A road narrower than two lanes keeps the one
 * column down its middle.
 */
export function exitChevronLanes(
    sign: Pick<ExitSign, 'path' | 'dir'>,
    laneSpacingPx: number = BALANCE.exitMarker.chevronLaneSpacingPx,
): number[] {
    const { path, dir } = sign;
    const across = dir === 'left' || dir === 'right' ? path.h : path.w;
    const count = Math.max(1, Math.floor(across / laneSpacingPx));
    const step = across / count;
    return Array.from({ length: count }, (_, i) => (i + 0.5) * step - across / 2);
}

/**
 * Every chevron tip on a sign's road, row by row in walking order (the last
 * row is at the trigger): `exitChevronTips` down the middle, repeated in
 * each of `exitChevronLanes`' columns.
 */
export function exitChevronRows(
    sign: Pick<ExitSign, 'path' | 'dir'>,
    spacingPx: number = BALANCE.exitMarker.chevronSpacingPx,
    laneSpacingPx: number = BALANCE.exitMarker.chevronLaneSpacingPx,
): MapPoint[][] {
    const horizontal = sign.dir === 'left' || sign.dir === 'right';
    const lanes = exitChevronLanes(sign, laneSpacingPx);
    return exitChevronTips(sign, spacingPx).map(tip =>
        lanes.map(offset => (horizontal ? { x: tip.x, y: tip.y + offset } : { x: tip.x + offset, y: tip.y })));
}
