import * as THREE from 'three';

/** Faces this near in height are one surface, meters. */
const LAYER = 0.02;

/** The least of a floor's level surface that is walked on: more than a skirting or a step has. */
const SHARE = 0.25;

/**
 * The height a floor is walked on at: the highest surface that is a good part
 * of it. Under the boards of many of the packs' floors is a bed, and on some a
 * skirting or a step, up to 0.3 m: a room set down by a floor's highest point
 * sank its walls (owner 2026-12-22), and by its bed left the boards hovering.
 */
export function floorLevel(meshes: readonly THREE.Mesh[]): number | null {
    const layers = new Map<number, { area: number; sum: number }>();
    const [a, b, c, up] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const { geometry, matrixWorld } of meshes) {
        const position = geometry.getAttribute('position');
        const index = geometry.getIndex();
        const count = index?.count ?? position.count;
        // A mirrored piece's faces run the other way round.
        const hand = Math.sign(matrixWorld.determinant());
        const corner = (to: THREE.Vector3, i: number): THREE.Vector3 => to.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(matrixWorld);
        for (let i = 0; i + 2 < count; i += 3) {
            corner(a, i);
            corner(b, i + 1);
            corner(c, i + 2);
            const y = (a.y + b.y + c.y) / 3;
            up.copy(b).sub(a).cross(c.sub(a));
            const double = up.length();
            if (double < 1e-9 || (hand * up.y) / double < 0.95) continue;
            const key = Math.round(y / LAYER);
            const layer = layers.get(key) ?? { area: 0, sum: 0 };
            layer.area += double;
            layer.sum += double * y;
            layers.set(key, layer);
        }
    }
    const total = [...layers.values()].reduce((sum, { area }) => sum + area, 0);
    const walked = [...layers].filter(([, { area }]) => area >= total * SHARE).sort(([x], [y]) => y - x);
    // Boards of many heights have no one layer that is enough: then the biggest.
    const [, best] = walked[0] ?? [...layers].sort(([, x], [, y]) => y.area - x.area)[0] ?? [];
    return best ? best.sum / best.area : null;
}
