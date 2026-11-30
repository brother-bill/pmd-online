import * as THREE from 'three';
import { boxAtlas, boxAtlasWidth, boxSilhouette, type BoxSilhouette } from '../../../../shared/lib/home-draw/box-views';
import { turnOnPlan } from '../../../../shared/lib/three/grid-world';
import type { RgbaImage } from '../../../../shared/lib/wardrobe/wardrobe-art';
import { home3dBoxFaces, HOME_3D_WORLD_PER_PX, type Home3dBox } from './home-3d-layout';

/**
 * Where each face's texels sit in a box's one atlas (one material, one draw
 * call): the source picture, then the back (`boxBack`, as wide as the
 * picture), then one column for the left side and one for the right
 * (`boxSide`). Before the picture is in, `home3dBoxUncut` stands in for it.
 */
export interface Home3dBoxFrame {
    /** The source picture's size. */
    readonly width: number;
    readonly height: number;
    /** The source columns the sides stand on: the left side's left edge, the right side's right edge. */
    readonly left: number;
    readonly right: number;
}

/** A box's front strip, in source rows. */
function sourceCut(box: Home3dBox, sourceHeight: number): { top: number; bottom: number } {
    const artHeight = box.h / HOME_3D_WORLD_PER_PX;
    return { top: box.cut.top * sourceHeight / artHeight, bottom: box.cut.bottom * sourceHeight / artHeight };
}

/** The loaded picture's silhouette over the box's front strip (`boxSilhouette`). */
export function home3dBoxSilhouette(box: Home3dBox, image: RgbaImage): BoxSilhouette {
    const cut = sourceCut(box, image.height);
    return boxSilhouette(image, cut.top, cut.bottom);
}

/** The frame a box draws on before its picture is in: the art's own size, sides on the canvas edges. */
export function home3dBoxUncut(box: Home3dBox): Home3dBoxFrame {
    const width = Math.max(1, Math.round(box.w / HOME_3D_WORLD_PER_PX));
    return { width, height: Math.max(1, Math.round(box.h / HOME_3D_WORLD_PER_PX)), left: 0, right: width };
}

/** Picture, back and both sides in one atlas (`boxAtlas`, laid out as `Home3dBoxFrame` says). */
export function home3dBoxAtlas(box: Home3dBox, image: RgbaImage): RgbaImage {
    const cut = sourceCut(box, image.height);
    return boxAtlas(image, cut.top, cut.bottom);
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

/**
 * Five quads: the top and the front from `home3dBoxFaces`, the two sides
 * moved in to the art's own edges (`frame.left` / `frame.right`), and the
 * back, all turned by the box's heading.
 */
export function home3dFiveFaceBoxGeometry(
    box: Home3dBox,
    frame: Home3dBoxFrame,
    validatedTopSourceInset = 0,
): THREE.BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const sourceHeight = frame.height;
    const atlasWidth = boxAtlasWidth(frame.width);
    const pictureU = frame.width / atlasWidth;
    const cutTop = sourceCut(box, sourceHeight).top;
    const adjustTop = Number.isSafeInteger(validatedTopSourceInset) &&
        validatedTopSourceInset > 0 && validatedTopSourceInset < cutTop &&
        Number.isFinite(sourceHeight) && sourceHeight > 0;
    const faces = home3dBoxFaces(box).map(face => {
        const side = face.face === 'left' || face.face === 'right';
        // A side moves in from the canvas's edge to the art's own and samples its own atlas column.
        const shift = turnOnPlan(side ? box.w * (face.face === 'left' ? frame.left : frame.right - frame.width) / frame.width : 0, 0, box.heading);
        const sideU = (frame.width * 2 + (face.face === 'left' ? 0.5 : 1.5)) / atlasWidth;
        return {
            corners: face.corners.map(corner => ({ x: corner.x + shift.x, y: corner.y, z: corner.z + shift.z })),
            // Only the rear top edge changes; atlas pixels and every other UV stay put.
            uv: face.uv.map((uv, index) => ({
                u: side ? sideU : uv.u * pictureU,
                v: adjustTop && face.face === 'top' && index >= 2
                    ? 1 - validatedTopSourceInset / sourceHeight : uv.v,
            })),
            shade: face.shade,
        };
    });
    const corners = [[1, 0], [-1, 0], [-1, box.height], [1, box.height]].map(([x, y]) => {
        const turned = turnOnPlan(x * box.w / 2, -box.depth / 2, box.heading);
        return { x: turned.x, y, z: turned.z };
    });
    const backHeight = Math.max(1, Math.round((box.cut.bottom - box.cut.top) * sourceHeight / (box.h / HOME_3D_WORLD_PER_PX)));
    const bottom = 1 - backHeight / sourceHeight;
    faces.push({
        corners,
        uv: [{ u: pictureU, v: bottom }, { u: 2 * pictureU, v: bottom }, { u: 2 * pictureU, v: 1 }, { u: pictureU, v: 1 }],
        shade: 1,
    });
    for (const face of faces) {
        const first = positions.length / 3;
        face.corners.forEach((corner, i) => {
            positions.push(corner.x, corner.y, corner.z);
            uvs.push(face.uv[i].u, face.uv[i].v);
            colors.push(face.shade, face.shade, face.shade);
        });
        indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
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
    // A CPU canvas: reading back a GPU one waits for the frames queued ahead of it.
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('2D canvas is unavailable');
    context.imageSmoothingEnabled = false;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, width, height);
    return { width, height, data: new Uint8Array(pixels.data) };
}
