import * as THREE from 'three';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import type { Home3dShell } from './home-3d-layout';

/**
 * The room's cutaway dressing (owner 2026-11-04, the "indoor base building
 * small layout" reference): a cosy diorama, not a box with its lid off.
 *
 *  - A floor SLAB under the planks, its edge showing along the open front
 *    and the open right, so the room reads as a piece set on a table.
 *  - A chunky wooden BEAM along the top of the two standing walls, the back
 *    and the left, meeting in a corner post; a low lip along the open sides.
 *  - A WINDOW in the left wall, its glass lit by the hour, and a shaft of
 *    sunlight from it across the floor, with the warm patch it lands on;
 *    at night the same shaft is moonlight, cool and faint.
 *  - Soft CORNER SHADE where the floor meets the walls and down the inside
 *    corner: the ambient-occlusion feel, painted, at no per-frame cost.
 *
 * Three.js objects only, no renderer and no loop, so a spec builds it in
 * jsdom. None of it is a collider or a cell: the 2D room is the room, and
 * every piece of this stands on the walls or under the floor's edge.
 */
export interface Home3dDiorama {
    readonly group: THREE.Group;
    /** How much daylight falls through the window now, 0 (night) to 1 (noon); the glass follows it, and the shaft turns from sunlight to moonlight. */
    setDaylight(day: number): void;
    /** Frees the dressing's own textures. Its geometry and materials go with the room's `disposeObject`. */
    dispose(): void;
}

/** One gradient strip's texture: opaque black at v=0 fading to clear at v=1. Built once per room. */
function shadeTexture(): THREE.DataTexture {
    const height = 32;
    const data = new Uint8Array(height * 4);
    for (let y = 0; y < height; y++) {
        const t = y / (height - 1);
        data[y * 4 + 3] = Math.round(255 * Math.pow(1 - t, 2.2));
    }
    const texture = new THREE.DataTexture(data, 1, height, THREE.RGBAFormat);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

/**
 * A soft round patch: white in the middle, clear at the rim. The sun patch
 * under the window, and the lamps' glow decal (`Home3dLamps`), each its own.
 */
export function home3dSoftPatchTexture(): THREE.DataTexture {
    const size = 32;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const dx = (x + 0.5) / size * 2 - 1;
            const dy = (y + 0.5) / size * 2 - 1;
            const r = Math.min(1, Math.hypot(dx, dy));
            const a = Math.pow(1 - r, 1.6);
            const i = (y * size + x) * 4;
            data[i] = data[i + 1] = data[i + 2] = 255;
            data[i + 3] = Math.round(255 * a);
        }
    }
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

/**
 * The light shaft: a frustum from the window's opening to the patch on the
 * floor, its four sides one geometry, bright at the window and gone at the
 * floor (a per-vertex alpha), drawn additively and never into depth.
 */
function shaftGeometry(window: readonly THREE.Vector3[], floor: readonly THREE.Vector3[]): THREE.BufferGeometry {
    const positions: number[] = [];
    const alphas: number[] = [];
    const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
        // a,b at the window (alpha 1), c,d on the floor (alpha 0).
        for (const [p, alpha] of [[a, 1], [b, 1], [c, 0], [a, 1], [c, 0], [d, 0]] as const) {
            positions.push(p.x, p.y, p.z);
            alphas.push(alpha);
        }
    };
    for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        quad(window[i], window[j], floor[j], floor[i]);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('alpha', new THREE.Float32BufferAttribute(alphas, 1));
    return geometry;
}

function shaftMaterial(colour: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: { colour: { value: new THREE.Color(colour) }, strength: { value: 1 } },
        vertexShader: `
            attribute float alpha;
            varying float vAlpha;
            void main() {
                vAlpha = alpha;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }`,
        fragmentShader: `
            uniform vec3 colour;
            uniform float strength;
            varying float vAlpha;
            void main() {
                gl_FragColor = vec4(colour * strength * vAlpha * vAlpha, 1.0);
            }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
    });
}

/**
 * Several pieces as ONE geometry, each a box (or a plane) placed by its own
 * matrix and painted its own colour per vertex: the dressing's wood is one
 * draw call, however many beams and frame bars it has.
 */
class Batch {
    private readonly positions: number[] = [];
    private readonly normals: number[] = [];
    private readonly colours: number[] = [];
    private readonly uvs: number[] = [];
    private readonly colour = new THREE.Color();
    private readonly normalMatrix = new THREE.Matrix3();

    add(geometry: THREE.BufferGeometry, at: THREE.Matrix4, colour: number): void {
        const flat = geometry.index ? geometry.toNonIndexed() : geometry;
        flat.applyMatrix4(at);
        this.normalMatrix.getNormalMatrix(at);
        const position = flat.getAttribute('position');
        const normal = flat.getAttribute('normal');
        const uv = flat.getAttribute('uv');
        this.colour.set(colour);
        for (let i = 0; i < position.count; i++) {
            this.positions.push(position.getX(i), position.getY(i), position.getZ(i));
            this.normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
            this.colours.push(this.colour.r, this.colour.g, this.colour.b);
            this.uvs.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
        }
        if (flat !== geometry) flat.dispose();
        geometry.dispose();
    }

    build(): THREE.BufferGeometry {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
        return geometry;
    }
}

/** A matrix placing a piece at (x, y, z), turned by the Euler angles given. */
function place(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
    return new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        new THREE.Vector3(1, 1, 1),
    );
}

/**
 * Build the dressing for a room's shell. `wallX` is the left wall's inner
 * face, `wallTop` the standing walls' height; both are the room's, drawn by
 * `Home3dRoom.buildWalls`. Five draw calls: the wood, the shade, the glass,
 * the shaft and its patch on the floor.
 */
export function buildHome3dDiorama(shell: Home3dShell, wallX: number, wallTop: number): Home3dDiorama {
    const config = HOME_3D.diorama;
    const group = new THREE.Group();
    group.name = 'home-3d-diorama';
    // Geometries and materials go with the room's `disposeObject`; these are the dressing's own textures.
    const textures: THREE.Texture[] = [];
    const { floor, wallZ } = shell;
    const left = floor.x - floor.w / 2;
    const right = floor.x + floor.w / 2;
    const front = floor.z + floor.d / 2;
    const back = wallZ;
    const thick = HOME_3D.wallThickness;
    const wood = new Batch();

    // The slab: under the floor and the walls, its edge the room's base.
    const slabW = floor.w + thick + config.lipThickness;
    const slabD = (front - back) + thick + config.lipThickness;
    wood.add(new THREE.BoxGeometry(slabW, config.slabDepth, slabD),
        place(left - thick + slabW / 2, -config.slabDepth / 2 - 0.001, back - thick + slabD / 2), config.slabColour);

    // The beam along the two standing walls; their open ends finish in a
    // short drop, as the reference's do.
    const beamH = config.beamHeight;
    const beamD = config.beamDepth;
    const backBeamW = floor.w + thick + beamD / 2;
    wood.add(new THREE.BoxGeometry(backBeamW, beamH, beamD),
        place(left - thick + backBeamW / 2, wallTop + beamH / 2, back - thick / 2), config.beamColour);
    const sideDepth = front - back + thick + beamD / 2;
    wood.add(new THREE.BoxGeometry(beamD, beamH, sideDepth),
        place(wallX - thick / 2, wallTop + beamH / 2, back - thick + sideDepth / 2), config.beamColour);
    for (const [x, z] of [[right + beamD / 4, back - thick / 2], [wallX - thick / 2, front + beamD / 4]] as const) {
        wood.add(new THREE.BoxGeometry(beamD, beamH * 1.6, beamD), place(x, wallTop + beamH * 0.2, z), config.beamColour);
    }

    // The lip along the open front: the cut wall. The open right keeps the
    // room's low side wall, which is already its lip.
    const lipW = floor.w + thick + HOME_3D.sideWallThickness;
    wood.add(new THREE.BoxGeometry(lipW, config.lipHeight, config.lipThickness),
        place(left - thick + lipW / 2, config.lipHeight / 2, front + config.lipThickness / 2), config.lipColour);

    // The window, in the left wall: a frame and its cross, round lit glass.
    const win = config.window;
    const winZ = back + (front - back) * win.along;
    const winY = win.sill + win.h / 2;
    const bar = win.frame;
    const frameDepth = 0.05;
    const bars: [number, number, number, number][] = [
        // [width along z, height, centre z offset, centre y offset]
        [win.w + bar * 2, bar, 0, win.h / 2 + bar / 2],
        [win.w + bar * 2, bar * 1.6, 0, -win.h / 2 - bar * 0.8],
        [bar, win.h, -win.w / 2 - bar / 2, 0],
        [bar, win.h, win.w / 2 + bar / 2, 0],
        [bar * 0.6, win.h, 0, 0],
        [win.w, bar * 0.6, 0, 0],
    ];
    for (const [w, h, dz, dy] of bars) {
        wood.add(new THREE.BoxGeometry(frameDepth, h, w), place(wallX + frameDepth / 2, winY + dy, winZ + dz), config.beamColour);
    }
    const woodMesh = new THREE.Mesh(wood.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    woodMesh.name = 'home-3d-diorama-wood';
    group.add(woodMesh);

    const glassMaterial = new THREE.MeshBasicMaterial({ color: win.dayGlass });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(win.w, win.h), glassMaterial);
    glass.name = 'home-3d-window-glass';
    glass.rotation.y = Math.PI / 2;
    glass.position.set(wallX + 0.004, winY, winZ);
    group.add(glass);

    // Corner shade: strips on the floor along both walls, and up both walls
    // from the floor, dark at the corner (v=0) and clear away from it.
    const shadeMap = shadeTexture();
    textures.push(shadeMap);
    const strips = new Batch();
    const reach = config.shadeReach;
    const depth = front - back;
    strips.add(new THREE.PlaneGeometry(floor.w, reach), place(floor.x, 0.003, back + reach / 2, -Math.PI / 2, 0, Math.PI), 0);
    strips.add(new THREE.PlaneGeometry(depth, reach), place(wallX + reach / 2, 0.003, (back + front) / 2, -Math.PI / 2, 0, -Math.PI / 2), 0);
    strips.add(new THREE.PlaneGeometry(floor.w, reach * 0.8), place(floor.x, reach * 0.4, back + 0.003), 0);
    strips.add(new THREE.PlaneGeometry(depth, reach * 0.8), place(wallX + 0.003, reach * 0.4, (back + front) / 2, 0, Math.PI / 2), 0);
    const shadeMesh = new THREE.Mesh(strips.build(), new THREE.MeshBasicMaterial({
        color: 0x000000, transparent: true, opacity: config.shadeAlpha, alphaMap: shadeMap, depthWrite: false,
    }));
    shadeMesh.name = 'home-3d-shade';
    shadeMesh.renderOrder = 1;
    group.add(shadeMesh);

    // The shaft: from the opening, down and across to the floor patch.
    const toward = new THREE.Vector3(win.shaft.x, -win.shaft.y, win.shaft.z).normalize();
    const opening = [
        new THREE.Vector3(wallX + 0.01, winY + win.h / 2, winZ - win.w / 2),
        new THREE.Vector3(wallX + 0.01, winY + win.h / 2, winZ + win.w / 2),
        new THREE.Vector3(wallX + 0.01, winY - win.h / 2, winZ + win.w / 2),
        new THREE.Vector3(wallX + 0.01, winY - win.h / 2, winZ - win.w / 2),
    ];
    const landing = opening.map(point => {
        const t = (point.y - 0.004) / -toward.y;
        return point.clone().addScaledVector(toward, t);
    });
    const shaftMat = shaftMaterial(win.shaftColour);
    const shaft = new THREE.Mesh(shaftGeometry(opening, landing), shaftMat);
    shaft.name = 'home-3d-shaft';
    shaft.renderOrder = 2;
    group.add(shaft);
    const centre = landing.reduce((sum, point) => sum.add(point), new THREE.Vector3()).multiplyScalar(1 / landing.length);
    const xs = landing.map(point => point.x);
    const zs = landing.map(point => point.z);
    const patchMap = home3dSoftPatchTexture();
    textures.push(patchMap);
    const patchMaterial = new THREE.MeshBasicMaterial({
        color: win.shaftColour, transparent: true, opacity: win.patchAlpha, alphaMap: patchMap,
        depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), patchMaterial);
    patch.name = 'home-3d-sun-patch';
    patch.rotation.x = -Math.PI / 2;
    patch.scale.set((Math.max(...xs) - Math.min(...xs)) * 1.25, (Math.max(...zs) - Math.min(...zs)) * 1.25, 1);
    patch.position.set(centre.x, 0.005, centre.z);
    patch.renderOrder = 2;
    group.add(patch);

    const dayGlass = new THREE.Color(win.dayGlass);
    const nightGlass = new THREE.Color(win.nightGlass);
    const sun = new THREE.Color(win.shaftColour);
    const moon = new THREE.Color(win.moonColour);
    const shaftColour = shaftMat.uniforms['colour'].value as THREE.Color;
    // Day to night the shaft never goes out: it turns from the sun's warm
    // light to the moon's cool one, fainter (owner ticket, home room 3D light).
    const setDaylight = (day: number) => {
        const k = Math.min(1, Math.max(0, Number.isFinite(day) ? day : 1));
        glassMaterial.color.copy(nightGlass).lerp(dayGlass, k);
        shaftColour.copy(moon).lerp(sun, k);
        shaftMat.uniforms['strength'].value = win.moonStrength + (win.shaftStrength - win.moonStrength) * k;
        patchMaterial.color.copy(shaftColour);
        patchMaterial.opacity = win.moonPatchAlpha + (win.patchAlpha - win.moonPatchAlpha) * k;
    };
    setDaylight(1);

    return {
        group,
        setDaylight,
        dispose: () => {
            for (const texture of textures) texture.dispose();
            textures.length = 0;
        },
    };
}
