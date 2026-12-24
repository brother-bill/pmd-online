import * as THREE from 'three';

/** What of the packs' files gives light, indoors (`PackRoomSet`) and in the yard (`CampYard`). */

/** A lamp; or a neon sign or a string of lights, whose light is spread along it. */
export type LightKind = 'lamp' | 'sign' | 'string';

/** A white bulb is warm. */
const WARM = new THREE.Color(0xffc083);

/** The files name every shining surface so. */
export function givesLight(material: THREE.Material): boolean {
    return /emission/i.test(material.name);
}

export function lightKind(name: string): LightKind {
    if (/fairy|string|lights|farland|decorate/i.test(name)) return 'string';
    return /neon|sign|letter|note|star|cloud|console|mirror|flower/i.test(name) ? 'sign' : 'lamp';
}

/** Reads the color a bulb is painted, off its emissive picture: a neon sign lights the wall its own color, a white bulb warm. */
export function emissionReader(): (material: THREE.MeshStandardMaterial, geometry: THREE.BufferGeometry) => THREE.Color {
    const SIDE = 256;
    const pictures = new Map<THREE.Texture, Uint8ClampedArray | null>();
    return (material, geometry) => {
        const map = material.emissiveMap;
        if (!map) return WARM.clone();
        let pixels = pictures.get(map);
        if (pixels === undefined) {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = SIDE;
            const context = canvas.getContext('2d', { willReadFrequently: true });
            context?.drawImage(map.image as CanvasImageSource, 0, 0, SIDE, SIDE);
            pixels = context?.getImageData(0, 0, SIDE, SIDE).data ?? null;
            pictures.set(map, pixels);
        }
        if (!pixels) return WARM.clone();
        const uv = geometry.getAttribute('uv');
        const sum = new THREE.Color(0, 0, 0);
        const one = new THREE.Color();
        const wrap = (value: number): number => Math.min(SIDE - 1, Math.floor((value - Math.floor(value)) * SIDE));
        for (let i = 0; i < uv.count; i++) {
            const p = (wrap(map.flipY ? 1 - uv.getY(i) : uv.getY(i)) * SIDE + wrap(uv.getX(i))) * 4;
            sum.add(one.setRGB(pixels[p] / 255, pixels[p + 1] / 255, pixels[p + 2] / 255, THREE.SRGBColorSpace));
        }
        const most = Math.max(sum.r, sum.g, sum.b);
        if (most <= 0) return WARM.clone();
        sum.multiplyScalar(1 / most);
        // The paler it is painted, the more it is just a warm bulb.
        return sum.lerp(WARM, Math.min(sum.r, sum.g, sum.b));
    };
}
