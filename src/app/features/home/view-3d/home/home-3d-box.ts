import * as THREE from 'three';
import { boxBack } from '../../../../shared/lib/home-draw/box-views';
import { turnOnPlan } from '../../../../shared/lib/three/grid-world';
import type { RgbaImage } from '../../../../shared/lib/wardrobe/wardrobe-art';
import { home3dBoxFaces, HOME_3D_WORLD_PER_PX, type Home3dBox } from './home-3d-layout';

/** Original art and opaque back share one atlas, material and draw call. */
export function home3dBoxAtlas(box: Home3dBox, image: RgbaImage): RgbaImage {
    const artHeight = box.h / HOME_3D_WORLD_PER_PX;
    const back = boxBack(image, box.cut.top * image.height / artHeight, box.cut.bottom * image.height / artHeight);
    const width = image.width * 2;
    const data = new Uint8Array(width * image.height * 4);
    for (let y = 0; y < image.height; y++) {
        data.set(image.data.subarray(y * image.width * 4, (y + 1) * image.width * 4), y * width * 4);
    }
    for (let y = 0; y < back.height; y++) {
        data.set(back.data.subarray(y * back.width * 4, (y + 1) * back.width * 4), (y * width + image.width) * 4);
    }
    return { width, height: image.height, data };
}

/**
 * Validate an explicitly requested top-only source prefix against loaded RGBA.
 * Missing/zero/invalid metadata always retains the complete legacy drawing.
 */
export function home3dBoxSourceInset(box: Home3dBox, image: RgbaImage): number {
    const inset = box.boxTopSourceInset;
    if (inset === undefined || inset === 0) return 0;
    if (!Number.isSafeInteger(inset) || inset < 0 ||
        !Number.isFinite(box.h) || box.h <= 0 ||
        !Number.isSafeInteger(image.width) || image.width <= 0 ||
        !Number.isSafeInteger(image.height) || image.height <= 0 ||
        image.data.length !== image.width * image.height * 4) return 0;
    const sourceCut = box.cut.top * image.height / (box.h / HOME_3D_WORLD_PER_PX);
    if (!Number.isFinite(sourceCut) || sourceCut > image.height || inset >= sourceCut) return 0;
    // A single alpha=1 texel is still authored content, even below alphaTest.
    for (let index = 3; index < inset * image.width * 4; index += 4) {
        if (image.data[index] !== 0) return 0;
    }
    return inset;
}

/** Five quads, including a back rotated with the other four faces. */
export function home3dFiveFaceBoxGeometry(
    box: Home3dBox,
    sourceHeight: number,
    validatedTopSourceInset = 0,
): THREE.BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const colours: number[] = [];
    const indices: number[] = [];
    const sourceCut = box.cut.top * sourceHeight / (box.h / HOME_3D_WORLD_PER_PX);
    const adjustTop = Number.isSafeInteger(validatedTopSourceInset) &&
        validatedTopSourceInset > 0 && validatedTopSourceInset < sourceCut &&
        Number.isFinite(sourceHeight) && sourceHeight > 0;
    const faces = home3dBoxFaces(box).map(face => ({
        corners: face.corners,
        // Only the rear top edge changes; atlas pixels and every other UV stay put.
        uv: face.uv.map((uv, index) => ({
            u: uv.u / 2,
            v: adjustTop && face.face === 'top' && index >= 2
                ? 1 - validatedTopSourceInset / sourceHeight : uv.v,
        })),
        shade: face.shade,
    }));
    const corners = [
        { x: box.w / 2, y: 0, z: -box.depth / 2 },
        { x: -box.w / 2, y: 0, z: -box.depth / 2 },
        { x: -box.w / 2, y: box.height, z: -box.depth / 2 },
        { x: box.w / 2, y: box.height, z: -box.depth / 2 },
    ].map(corner => {
        const turned = turnOnPlan(corner.x, corner.z, box.heading);
        return { x: turned.x, y: corner.y, z: turned.z };
    });
    const backHeight = Math.max(1, Math.round((box.cut.bottom - box.cut.top) * sourceHeight / (box.h / HOME_3D_WORLD_PER_PX)));
    const bottom = 1 - backHeight / sourceHeight;
    faces.push({ corners, uv: [{ u: 0.5, v: bottom }, { u: 1, v: bottom }, { u: 1, v: 1 }, { u: 0.5, v: 1 }], shade: 1 });
    for (const face of faces) {
        const first = positions.length / 3;
        face.corners.forEach((corner, i) => {
            positions.push(corner.x, corner.y, corner.z);
            uvs.push(face.uv[i].u, face.uv[i].v);
            colours.push(face.shade, face.shade, face.shade);
        });
        indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    geometry.setIndex(indices);
    return geometry;
}

/** One atlas texture, owned by the mesh rather than the shared asset cache. */
export function home3dBoxTexture(box: Home3dBox, image: RgbaImage): THREE.DataTexture {
    const atlas = home3dBoxAtlas(box, image);
    // DataTexture rows start at v=0; the source PNG starts at the top (v=1).
    const pixels = new Uint8Array(atlas.data.length);
    const stride = atlas.width * 4;
    for (let y = 0; y < atlas.height; y++) {
        pixels.set(atlas.data.subarray(y * stride, (y + 1) * stride), (atlas.height - 1 - y) * stride);
    }
    const texture = new THREE.DataTexture(pixels, atlas.width, atlas.height, THREE.RGBAFormat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return texture;
}

/** Read the loaded source in PNG row order before composing the atlas. */
export function home3dBoxPixels(texture: THREE.Texture): RgbaImage {
    if (texture instanceof THREE.DataTexture) {
        const image = texture.image as { width: number; height: number; data: Uint8Array };
        const data = new Uint8Array(image.data.length);
        const stride = image.width * 4;
        for (let y = 0; y < image.height; y++) {
            const sourceY = texture.flipY ? y : image.height - 1 - y;
            data.set(image.data.subarray(sourceY * stride, (sourceY + 1) * stride), y * stride);
        }
        return { width: image.width, height: image.height, data };
    }
    const image = texture.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap;
    const width = 'naturalWidth' in image ? image.naturalWidth : image.width;
    const height = 'naturalHeight' in image ? image.naturalHeight : image.height;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas is unavailable');
    context.imageSmoothingEnabled = false;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, width, height);
    return { width, height, data: new Uint8Array(pixels.data) };
}
