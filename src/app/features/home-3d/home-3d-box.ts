import * as THREE from 'three';
import { boxBack } from '../../shared/lib/home/box-views';
import type { RgbaImage } from '../../shared/lib/wardrobe/wardrobe-art';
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

/** Five quads, including a back rotated with the other four faces. */
export function home3dFiveFaceBoxGeometry(box: Home3dBox, sourceHeight: number): THREE.BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const colours: number[] = [];
    const indices: number[] = [];
    const faces = home3dBoxFaces(box).map(face => ({
        corners: face.corners,
        uv: face.uv.map(uv => ({ u: uv.u / 2, v: uv.v })),
        shade: face.shade,
    }));
    const corners = [
        { x: box.w / 2, y: 0, z: -box.depth / 2 },
        { x: -box.w / 2, y: 0, z: -box.depth / 2 },
        { x: -box.w / 2, y: box.height, z: -box.depth / 2 },
        { x: box.w / 2, y: box.height, z: -box.depth / 2 },
    ].map(corner => {
        let { x, z } = corner;
        for (let i = 0; i < box.rot; i++) [x, z] = [-z, x];
        return { x: x + 0, y: corner.y, z: z + 0 };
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

/** The renderer can use this for the opaque piece or its transparent ghost. */
export function home3dFiveFaceBoxMesh(box: Home3dBox, image: RgbaImage, opacity = 1): THREE.Mesh {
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
    const material = new THREE.MeshBasicMaterial({ map: texture, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5, opacity, transparent: opacity < 1, depthWrite: opacity === 1 });
    const mesh = new THREE.Mesh(home3dFiveFaceBoxGeometry(box, image.height), material);
    mesh.position.set(box.x, box.y, box.z);
    mesh.name = `home-3d-box:${box.instanceId}`;
    mesh.userData['furnitureId'] = box.furnitureId;
    return mesh;
}
