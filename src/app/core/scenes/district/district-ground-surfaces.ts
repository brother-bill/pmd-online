import { GROUND_TIMBER, subtractGroundRect } from '../../../shared/lib/home/yard-ground';
import type { GroundSurface } from '../../../shared/lib/home/yard-ground';
export { GROUND_TIMBER, groundSurfaceTiles, groundSupportTiles, subtractGroundRect } from '../../../shared/lib/home/yard-ground';
export type { GroundSurface, GroundSurfaceTile } from '../../../shared/lib/home/yard-ground';
import type { ColliderSpec, MapRect, TiledMapJson } from './district-map';
import { propsOf } from './district-map';

/** Invalid authoring fails closed as one layer; no rounding, clipping or guessed styles. */
export function readGroundSurfaces(json: TiledMapJson): readonly GroundSurface[] {
    const layers = json.layers.filter(layer => layer.name === 'Ground Surfaces');
    if (!layers.length) return Object.freeze([]);
    const width = json.width * json.tilewidth;
    const height = json.height * json.tileheight;
    if (layers.length !== 1 || layers[0].type !== 'objectgroup' ||
        !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 ||
        layers[0].visible === false || (layers[0].opacity ?? 1) !== 1 ||
        (layers[0].offsetx ?? 0) !== 0 || (layers[0].offsety ?? 0) !== 0 ||
        (layers[0].x ?? 0) !== 0 || (layers[0].y ?? 0) !== 0 ||
        !Array.isArray(layers[0].objects)) return Object.freeze([]);
    const result: GroundSurface[] = [];
    for (const object of layers[0].objects ?? []) {
        if (!object || typeof object !== 'object') return Object.freeze([]);
        const { x, y, width: w, height: h } = object;
        const props = propsOf(object);
        if (![x, y, w, h].every(Number.isSafeInteger) || x === undefined || y === undefined || w === undefined || h === undefined ||
            x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > width || y + h > height ||
            object.ellipse || object.point || object.polygon || object.polyline || object.text || object.template || object.gid !== undefined ||
            (object.rotation ?? 0) !== 0 || object.visible === false ||
            props['style'] !== 'wood-deck' || props['sheet'] !== GROUND_TIMBER.sheet) return Object.freeze([]);
        result.push(Object.freeze({ x, y, w, h, style: 'wood-deck', sheet: GROUND_TIMBER.sheet }));
    }
    return Object.freeze(result);
}

/** Only pass supports actually drawn. Circles remain scenery; raw input is never changed. */
export function supportedGroundColliders(raw: readonly ColliderSpec[], rendered: readonly GroundSurface[]): ColliderSpec[] {
    if (!rendered.length) return raw.map(collider => ({ ...collider }));
    return raw.flatMap<ColliderSpec>(collider => {
        if (collider.kind === 'circle') return [{ ...collider }];
        let parts: MapRect[] = [{ x: collider.x, y: collider.y, w: collider.w, h: collider.h }];
        for (const surface of rendered) parts = parts.flatMap(rect => subtractGroundRect(rect, surface));
        return parts.map(rect => ({ kind: 'rect' as const, ...rect }));
    });
}
