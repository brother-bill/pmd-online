import * as THREE from 'three';

import { BALANCE } from '../../../../shared/config/balance.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { patchProgram } from '../../../../shared/lib/three/card-lighting';
import { gridToWorld } from '../../../../shared/lib/three/grid-world';
import { home3dDoorway, type Home3dShell } from './home-3d-layout';
import { gradeMaterial, stageGradeDefines, stageGradeUniforms } from '../../../../shared/lib/three/stage-grade';

/**
 * The room's cutaway dressing (owner 2026-11-04, the "indoor base building
 * small layout" reference): a cosy diorama, not a box with its lid off.
 *
 *  - A floor SLAB under the planks, its edge showing along the open front
 *    and the open right, so the room reads as a piece set on a table.
 *  - A chunky wooden BEAM along the top of the two standing walls, the back
 *    and the left, meeting in a corner post, a bead moulding under its room
 *    edge; a low lip along the open sides.
 *  - A BASEBOARD along the foot of both standing walls, capped by a lighter
 *    moulding. Beam, bead, baseboard, lip and window frame are shaded as
 *    trim (`trimShade`): a face turned up catches the light, one turned
 *    down sits in shadow, so each reads as a moulded piece, not a slab.
 *  - A WINDOW in the left wall, its glass lit by the hour, and a shaft of
 *    sunlight from it across the floor, with the warm patch it lands on;
 *    at night the same shaft is moonlight, cool and faint. The same light
 *    falls on the wood (`window.frameLight`): the frame's reveal and sill,
 *    a share of its room face, and the lip's room side and top.
 *  - The DOORWAY (owner 2026-11-20), on the door cell (`home3dDoorway`):
 *    the lip breaks there between two jamb stubs, a threshold in the gap,
 *    a step down outside with a doormat on it, a lantern on the right jamb
 *    that glows by night, and a soft spill of light in over the door cell.
 *    Nothing of it stands inside the floor: the walker and the furniture
 *    keep every cell they had.
 *  - The BACK ROOM's door (owner playtest 2026-11-21), when the room has
 *    one (`backRoomDoor`): a closed panelled door in the back wall, framed
 *    in the beam's wood like the doorway's jambs, with a sill in front.
 *
 * The corner shade where the floor meets the walls is the surfaces' own
 * occlusion now (`home-3d-surfaces.ts`), no longer a strip laid over them.
 *
 * Three.js objects only, no renderer and no loop, so a spec builds it in
 * jsdom. None of it is a collider or a cell: the 2D room is the room, and
 * every piece of this stands on the walls or under the floor's edge.
 */
export interface Home3dDiorama {
    readonly group: THREE.Group;
    /**
     * What the post chain's AO pass must not see (`stage-post.ts`): the
     * window's glass, flush on the wall, and the window's shadow caster,
     * which the eye never sees.
     */
    readonly hiddenFromAo: readonly THREE.Object3D[];
    /**
     * The light laid over the room, tuned drawn straight: the shaft, its
     * patch and the door's spill, each blended additively over the finished
     * picture. Under the post chain they are drawn after its output
     * (`StagePostOptions.afterOutput`), so they read as they always have.
     */
    readonly afterOutput: readonly THREE.Object3D[];
    /**
     * How much daylight falls through the window now, 0 (night) to 1 (noon),
     * and how far the sun has set (`sunset`, 0 to 1: `home3dWindowHour`); the
     * glass follows it, the shaft and its patch turn from sunlight through
     * the sunset to moonlight, as the room's key does, and the door's
     * lantern lights and its spill warms as night comes.
     */
    setDaylight(day: number, sunset?: number): void;
    /** The key light casts a shadow map now (or not): under one the left wall casts, its window cut out (`home-3d-window-caster`). */
    setShadowMapped(mapped: boolean): void;
    /** Frees the dressing's own textures. Its geometry and materials go with the room's `disposeObject`. */
    dispose(): void;
}

/** A room's window and the light through it, world units: the shaft, the patch and the room's key all read it. */
export interface Home3dWindowLight {
    /** The opening's middle on the left wall's face. */
    readonly centre: THREE.Vector3;
    /** The opening's corners on the face: top back, top front, bottom front, bottom back. */
    readonly opening: readonly THREE.Vector3[];
    /** Toward the light from the room, unit length: the key's direction (`HOME_3D.lighting.indoor.keyFrom`). */
    readonly toward: THREE.Vector3;
    /** Where each corner's ray lands on the floor, in `opening`'s order. */
    readonly landing: readonly THREE.Vector3[];
    /** The patch those land in, on the floor: its middle and its size across x and z. */
    readonly patch: { readonly x: number; readonly z: number; readonly w: number; readonly d: number };
}

/**
 * The window in a room's left wall and the light through it
 * (`HOME_3D.diorama.window`): the opening on the wall's face, the way the
 * light comes (`shaft`, reversed: toward the light), and the patch each of
 * the opening's corners lands on along it. One answer for the shaft and the
 * patch (`buildHome3dDiorama`) and the room's key (`home3dKeyShadowFrame`),
 * so the key's shadows run the shaft's way and a piece in the patch is lit
 * from where the patch is.
 */
export function home3dWindowLight(shell: Home3dShell): Home3dWindowLight {
    const win = HOME_3D.diorama.window;
    const { floor, wallZ } = shell;
    const wallX = floor.x - floor.w / 2;
    const front = floor.z + floor.d / 2;
    const z = wallZ + (front - wallZ) * win.along;
    const y = win.sill + win.h / 2;
    const x = wallX + 0.01;
    const opening = [
        new THREE.Vector3(x, y + win.h / 2, z - win.w / 2),
        new THREE.Vector3(x, y + win.h / 2, z + win.w / 2),
        new THREE.Vector3(x, y - win.h / 2, z + win.w / 2),
        new THREE.Vector3(x, y - win.h / 2, z - win.w / 2),
    ];
    const toward = new THREE.Vector3(-win.shaft.x, win.shaft.y, -win.shaft.z).normalize();
    // Each corner along the light's way (minus `toward`) down to just over the floor.
    const landing = opening.map(point => point.clone().addScaledVector(toward, -(point.y - 0.004) / toward.y));
    const xs = landing.map(point => point.x);
    const zs = landing.map(point => point.z);
    const patch = {
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        z: (Math.min(...zs) + Math.max(...zs)) / 2,
        w: Math.max(...xs) - Math.min(...xs),
        d: Math.max(...zs) - Math.min(...zs),
    };
    return { centre: new THREE.Vector3(x, y, z), opening, toward, landing, patch };
}

/** The soft patch's coverage at (`u`, `v`), each -1..1 across the patch: 1 at its middle, 0 at and past the rim. */
export function home3dSoftPatchFalloff(u: number, v: number): number {
    return Math.pow(1 - Math.min(1, Math.hypot(u, v)), 1.6);
}

/**
 * A soft round patch: white in the middle, clear at the rim. The sun patch
 * under the window, and the lamps' glow decal (`Home3dLamps`, the camp's
 * too), each its own, both as an `alphaMap`.
 *
 * The falloff is baked into the COLOR channels, not only alpha: three.js
 * reads an alpha map's green channel (`alphamap_fragment`), as
 * `contactShadowTexture` already does. Written into alpha alone, green was
 * 255 everywhere and every patch drew as a hard square (operator screenshots
 * 2026-11-19: the Forest campfire's glow on the software preset, a
 * straight-edged gold quad over the yard).
 */
export function home3dSoftPatchTexture(): THREE.DataTexture {
    const size = 32;
    const data = new Uint8Array(size * size * 4);
    // The rim on the edge texels' centers, so every edge texel is clear and
    // the sampler's clamp to the edge draws nothing past the patch.
    const across = (texel: number) => ((texel + 0.5) / size * 2 - 1) * (size / (size - 1));
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const value = Math.round(255 * home3dSoftPatchFalloff(across(x), across(y)));
            const i = (y * size + x) * 4;
            data[i] = data[i + 1] = data[i + 2] = value;
            data[i + 3] = value;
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
        uniforms: { colour: { value: new THREE.Color(colour) }, strength: { value: 1 }, ...stageGradeUniforms() },
        // The time of day's grade, as an additive glow off the curve takes it (`stage-grade.ts`).
        defines: stageGradeDefines({ noCurve: true, additive: true }),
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
                #include <tonemapping_fragment>
            }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
    });
}

/** How one piece of the batch is finished: shaded as trim, and how much of the window's light each face takes. */
interface BatchFinish {
    /** Shade its faces as trim (`HOME_3D.diorama.trimShade`): up lighter, down darker. */
    readonly trim?: boolean;
    /** The share of the window's light a face takes, from its normal and position (world). */
    readonly windowLight?: (normal: THREE.Vector3, position: THREE.Vector3) => number;
    /** Keep its own colour, out of the style's tone (`home3dDressingColour`): a door's leaf, its knob, the mat. */
    readonly own?: boolean;
}

/**
 * The trim's shade for a face with this normal: `top` turned up, `under`
 * turned down, 1 for a side, so a beam or a baseboard reads as a moulded
 * piece of wood under the room's light, whatever that light is.
 */
export function home3dTrimShade(normalY: number): number {
    const { top, under } = HOME_3D.diorama.trimShade;
    if (normalY > 0.5) return top;
    if (normalY < -0.5) return under;
    return 1;
}

/**
 * A dressing colour in the room's own material: the wood's lightness kept,
 * its hue and saturation moved as far as the style's trim stands from the
 * house's (`BALANCE.homeInterior.styles`, the trim the 2D room's strips and
 * the 3D walls' tops already wear). The house is the wood the dressing was
 * tuned on, so it is unchanged; the tree hut's beams lean to its own bark;
 * the stone dome's go gray, stone round stone rather than warm wood
 * (#4819's room fidelity pass).
 */
export function home3dDressingColour(colour: number, trim: number): number {
    const wood = BALANCE.homeInterior.styles.house.trim;
    if (trim === wood) return colour;
    const from = new THREE.Color(wood).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
    const to = new THREE.Color(trim).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
    const out = new THREE.Color(colour);
    const { h, s, l } = out.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
    return out.setHSL((h + to.h - from.h + 1) % 1, Math.min(1, s * (to.s / from.s)), l, THREE.SRGBColorSpace).getHex();
}

/**
 * Several pieces as ONE geometry, each a box (or a plane) placed by its own
 * matrix and painted its own colour per vertex: the dressing's wood is one
 * draw call, however many beams, mouldings and frame bars it has. Each
 * vertex also carries its share of the window's light (`windowLight`).
 */
class Batch {
    private readonly positions: number[] = [];
    private readonly normals: number[] = [];
    private readonly colours: number[] = [];
    private readonly uvs: number[] = [];
    private readonly windowLights: number[] = [];
    private readonly colour = new THREE.Color();
    private readonly normal = new THREE.Vector3();
    private readonly position = new THREE.Vector3();

    /** `trim`: the style's, which every piece's colour is toned to (`home3dDressingColour`) unless it keeps its `own`. */
    constructor(private readonly trim: number) {}

    add(geometry: THREE.BufferGeometry, at: THREE.Matrix4, colour: number, finish: BatchFinish = {}): void {
        const toned = finish.own ? colour : home3dDressingColour(colour, this.trim);
        const flat = geometry.index ? geometry.toNonIndexed() : geometry;
        flat.applyMatrix4(at);
        const position = flat.getAttribute('position');
        const normal = flat.getAttribute('normal');
        const uv = flat.getAttribute('uv');
        for (let i = 0; i < position.count; i++) {
            this.position.fromBufferAttribute(position, i);
            this.normal.fromBufferAttribute(normal, i);
            const shade = finish.trim ? home3dTrimShade(this.normal.y) : 1;
            this.colour.set(toned).multiplyScalar(shade);
            this.positions.push(this.position.x, this.position.y, this.position.z);
            this.normals.push(this.normal.x, this.normal.y, this.normal.z);
            this.colours.push(this.colour.r, this.colour.g, this.colour.b);
            this.uvs.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
            this.windowLights.push(finish.windowLight ? Math.min(1, Math.max(0, finish.windowLight(this.normal, this.position))) : 0);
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
        geometry.setAttribute('windowLight', new THREE.Float32BufferAttribute(this.windowLights, 1));
        return geometry;
    }
}

const WINDOW_LIGHT_KEY = 'pmd-window-light';

/**
 * The wood's Lambert program with the window's light added: each vertex's
 * share (`windowLight`) of one colour (`pmdWindowLight`, the sun's or the
 * moon's, set by `setDaylight`) as emitted light, after three's own lights
 * and before its tone mapping, so the room's ambient, key and lamps still
 * light the wood as they light everything else. One program, no draw.
 */
function windowLitWood(colour: THREE.Color): THREE.MeshLambertMaterial {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const uniform = { value: colour };
    patchProgram(material, WINDOW_LIGHT_KEY, shader => {
        shader.uniforms['pmdWindowLight'] = uniform;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float windowLight;\nvarying float vWindowLight;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvWindowLight = windowLight;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform vec3 pmdWindowLight;\nvarying float vWindowLight;')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += pmdWindowLight * vWindowLight;');
    });
    material.userData['windowLight'] = uniform;
    return material;
}

/** How far the window's cross bars stand out of the left wall's face; the frame round them stands `window.reveal` out. */
const FRAME_DEPTH = 0.05;

/** A piece that keeps its own colour (`BatchFinish.own`). */
const OWN: BatchFinish = { own: true };

/** A matrix placing a piece at (x, y, z), turned by the Euler angles given. */
function place(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
    return new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        new THREE.Vector3(1, 1, 1),
    );
}

/**
 * The back room's door on the back wall (`HOME_3D.diorama.backDoor`), into
 * the wood batch: no draw call of its own. The leaf stands proud of the
 * baseboard, so the trim run passes behind it.
 */
function addBackDoor(wood: Batch, shell: Home3dShell, cellX: number, back: number, trim: BatchFinish): void {
    const config = HOME_3D.diorama;
    const door = config.backDoor;
    const { x } = gridToWorld(shell.grid, cellX + 0.5, 0);
    const frameH = door.h + door.lintel;
    for (const side of [-1, 1]) {
        wood.add(new THREE.BoxGeometry(door.jamb, frameH, door.depth),
            place(x + side * (door.w / 2 + door.jamb / 2), frameH / 2, back + door.depth / 2), config.beamColour, trim);
    }
    wood.add(new THREE.BoxGeometry(door.w + door.jamb * 2, door.lintel, door.depth),
        place(x, door.h + door.lintel / 2, back + door.depth / 2), config.beamColour, trim);
    wood.add(new THREE.BoxGeometry(door.w, door.h, door.leafDepth), place(x, door.h / 2, back + door.leafDepth / 2), door.leafColour, OWN);
    const inset = door.panelInset;
    const panelW = door.w - inset * 2;
    const panelH = (door.h - inset * 3) / 2;
    const panelZ = back + door.leafDepth + 0.004;
    for (const y of [inset + panelH / 2, inset * 2 + panelH * 1.5]) {
        wood.add(new THREE.BoxGeometry(panelW, panelH, 0.008), place(x, y, panelZ), door.panelColour, OWN);
    }
    const knob = door.knob;
    wood.add(new THREE.BoxGeometry(knob.size, knob.size, knob.size),
        place(x + door.w / 2 - inset - knob.size / 2, door.h * 0.48, back + door.leafDepth + knob.size / 2), knob.colour, OWN);
    wood.add(new THREE.BoxGeometry(door.w + door.jamb * 2, door.sill.h, door.sill.d),
        place(x, door.sill.h / 2, back + door.sill.d / 2), door.sill.colour, trim);
}

/**
 * The left wall as the key's shadow sees it: the wall up to the beam's top,
 * the window's opening cut out of it, and the window's cross bars in the
 * opening, one geometry. It only casts. It writes no colour and no depth,
 * inside the wall's own box, so the room's camera sees the room's wall and
 * nothing of it; and it shows only while the key casts a shadow map
 * (`setShadowMapped`), so a preset without one draws nothing more. (A layer
 * of its own would not do: three r185's shadow pass tests a caster's layers
 * against the VIEW's camera, not the shadow camera.) So the key reaches the
 * floor by the left wall through the window alone, as the patch, and the
 * cross bars' shadows fall across it.
 */
function windowCaster(shell: Home3dShell, wallX: number, height: number): THREE.Mesh {
    const win = HOME_3D.diorama.window;
    const thick = HOME_3D.wallThickness;
    const { floor, wallZ } = shell;
    const front = floor.z + floor.d / 2;
    const { centre } = home3dWindowLight(shell);
    const near = centre.z - win.w / 2;
    const far = centre.z + win.w / 2;
    const sill = win.sill;
    const top = win.sill + win.h;
    // Inside the wall's own box, clear of its room face, so it never shades that face.
    const x = wallX - thick / 2 - 0.01;
    const depth = thick - 0.02;
    const geometries: THREE.BufferGeometry[] = [];
    const block = (z0: number, z1: number, y0: number, y1: number, at = x, d = depth) => {
        if (!(z1 > z0 && y1 > y0)) return;
        const box = new THREE.BoxGeometry(d, y1 - y0, z1 - z0);
        box.translate(at, (y0 + y1) / 2, (z0 + z1) / 2);
        geometries.push(box);
    };
    const back = wallZ - thick;
    block(back, near, 0, height);
    block(far, front, 0, height);
    block(near, far, 0, sill);
    block(near, far, top, height);
    // The cross bars, where the frame draws them (`buildHome3dDiorama`), on the wall's room face.
    const bar = win.frame * 0.6;
    const frameX = wallX + FRAME_DEPTH / 2;
    block(centre.z - bar / 2, centre.z + bar / 2, sill, top, frameX, FRAME_DEPTH);
    block(near, far, centre.y - bar / 2, centre.y + bar / 2, frameX, FRAME_DEPTH);
    const geometry = mergeBoxes(geometries);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    mesh.name = 'home-3d-window-caster';
    mesh.visible = false;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    return mesh;
}

/** Boxes as one non-indexed geometry of their positions alone: all a shadow pass reads. */
function mergeBoxes(boxes: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
    const positions: number[] = [];
    for (const box of boxes) {
        const flat = box.toNonIndexed();
        positions.push(...(flat.getAttribute('position').array as Float32Array));
        flat.dispose();
        box.dispose();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return geometry;
}

/**
 * Build the dressing for a room's shell. `wallX` is the left wall's inner
 * face, `wallTop` the standing walls' height; both are the room's, drawn by
 * `Home3dRoom.buildWalls`. Six draw calls: the wood (the doorway's too),
 * the glass, the shaft and its patch on the floor, the lantern's glass and
 * the door's spill.
 */
export function buildHome3dDiorama(
    shell: Home3dShell,
    wallX: number,
    wallTop: number,
    /** The back wall cell the back room's door stands on, or absent for none. */
    backDoor?: { readonly x: number } | null,
    /** The style's trim (`homeStyleTrim`), which the dressing is toned to; absent, the house's wood. */
    styleTrim: number = BALANCE.homeInterior.styles.house.trim,
): Home3dDiorama {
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
    const wood = new Batch(styleTrim);

    // The slab: under the floor and the walls, its edge the room's base.
    const slabW = floor.w + thick + config.lipThickness;
    const slabD = (front - back) + thick + config.lipThickness;
    wood.add(new THREE.BoxGeometry(slabW, config.slabDepth, slabD),
        place(left - thick + slabW / 2, -config.slabDepth / 2 - 0.001, back - thick + slabD / 2), config.slabColour);
    const trim = { trim: true };

    // The beam along the two standing walls; their open ends finish in a
    // short drop, as the reference's do.
    const beamH = config.beamHeight;
    const beamD = config.beamDepth;
    const backBeamW = floor.w + thick + beamD / 2;
    wood.add(new THREE.BoxGeometry(backBeamW, beamH, beamD),
        place(left - thick + backBeamW / 2, wallTop + beamH / 2, back - thick / 2), config.beamColour, trim);
    const sideDepth = front - back + thick + beamD / 2;
    wood.add(new THREE.BoxGeometry(beamD, beamH, sideDepth),
        place(wallX - thick / 2, wallTop + beamH / 2, back - thick + sideDepth / 2), config.beamColour, trim);
    for (const [x, z] of [[right + beamD / 4, back - thick / 2], [wallX - thick / 2, front + beamD / 4]] as const) {
        wood.add(new THREE.BoxGeometry(beamD, beamH * 1.6, beamD), place(x, wallTop + beamH * 0.2, z), config.beamColour, trim);
    }

    // The trim on the two standing walls' faces: a bead moulding under the
    // beam's room edge, and a baseboard, capped, along the floor. The back
    // wall's runs end to end; the left wall's start where the back's stop,
    // so no two faces lie in one plane.
    const { bead, baseboard } = config;
    const cap = baseboard.cap;
    const along = front - back;
    const trimRun = (h: number, depth: number, y: number, colour: number) => {
        wood.add(new THREE.BoxGeometry(floor.w, h, depth), place(floor.x, y, back + depth / 2), colour, trim);
        wood.add(new THREE.BoxGeometry(depth, h, along - depth), place(wallX + depth / 2, y, back + depth + (along - depth) / 2), colour, trim);
    };
    trimRun(bead.height, bead.depth, wallTop - bead.height / 2, bead.colour);
    trimRun(baseboard.height, baseboard.depth, baseboard.height / 2, baseboard.colour);
    trimRun(cap.height, baseboard.depth + cap.overhang, baseboard.height + cap.height / 2, cap.colour);

    // The lip along the open front: the cut wall, broken on the door cell
    // between two jambs (`door`). The open right keeps the room's low side
    // wall, which is already its lip. Its room side and its top catch a
    // share of the window's light, as the threshold's do.
    const frameLight = config.window.frameLight;
    const lipFinish: BatchFinish = {
        trim: true,
        windowLight: normal => (normal.z < -0.5 || normal.y > 0.5 ? frameLight.lip : 0),
    };
    const door = config.door;
    const { jamb } = door;
    const lipZ = front + config.lipThickness / 2;
    const doorway = home3dDoorway(shell);
    const runs = [[left - thick, doorway.left - jamb.w], [doorway.right + jamb.w, right + HOME_3D.sideWallThickness]];
    for (const [from, to] of runs) {
        if (to > from) wood.add(new THREE.BoxGeometry(to - from, config.lipHeight, config.lipThickness),
            place((from + to) / 2, config.lipHeight / 2, lipZ), config.lipColour, lipFinish);
    }
    for (const x of [doorway.left - jamb.w / 2, doorway.right + jamb.w / 2]) {
        wood.add(new THREE.BoxGeometry(jamb.w, jamb.h, config.lipThickness), place(x, jamb.h / 2, lipZ), config.beamColour, trim);
    }
    const cell = doorway.right - doorway.left;
    wood.add(new THREE.BoxGeometry(cell, door.threshold.h, config.lipThickness),
        place(doorway.x, door.threshold.h / 2, lipZ), door.threshold.colour, lipFinish);
    // The step down, off the slab's front, as deep as the slab; the mat on it.
    const { step, mat } = door;
    const stepZ = doorway.stepFront - step.depth / 2;
    const stepH = config.slabDepth - step.drop;
    wood.add(new THREE.BoxGeometry(cell + jamb.w * 2, stepH, step.depth),
        place(doorway.x, -step.drop - stepH / 2, stepZ), step.colour, trim);
    wood.add(new THREE.BoxGeometry(mat.w, mat.h, mat.d), place(doorway.x, -step.drop + mat.h / 2, stepZ), mat.borderColour, OWN);
    wood.add(new THREE.BoxGeometry(mat.w - mat.border * 2, mat.h, mat.d - mat.border * 2),
        place(doorway.x, -step.drop + mat.h / 2 + 0.002, stepZ), mat.colour, OWN);
    // The lantern on the right jamb: a plate and a roof in the wood, glass between.
    const { lantern } = door;
    const lanternX = doorway.right + jamb.w / 2;
    const plate = 0.014;
    wood.add(new THREE.BoxGeometry(lantern.size + 0.02, plate, lantern.size + 0.02), place(lanternX, jamb.h + plate / 2, lipZ), config.beamColour, trim);
    wood.add(new THREE.BoxGeometry(lantern.size + 0.03, plate * 1.5, lantern.size + 0.03),
        place(lanternX, jamb.h + plate * 1.75 + lantern.h, lipZ), config.beamColour, trim);

    // The window, in the left wall: a frame and its cross, round lit glass.
    const win = config.window;
    const winZ = back + (front - back) * win.along;
    const winY = win.sill + win.h / 2;
    const bar = win.frame;
    const frameDepth = FRAME_DEPTH;
    const bars: [number, number, number, number, boolean][] = [
        // [width along z, height, centre z offset, centre y offset, a cross bar (inside the opening)]
        [win.w + bar * 2, bar, 0, win.h / 2 + bar / 2, false],
        [win.w + bar * 2, bar * 1.6, 0, -win.h / 2 - bar * 0.8, false],
        [bar, win.h, -win.w / 2 - bar / 2, 0, false],
        [bar, win.h, win.w / 2 + bar / 2, 0, false],
        [bar * 0.6, win.h, 0, 0, true],
        [win.w, bar * 0.6, 0, 0, true],
    ];
    // The window's light on its frame: all of it on a face turned to the
    // opening (the reveal and the sill's top, and every side of the cross
    // bars, which stand in it), a share on the room face, none on the back
    // against the wall.
    const openingCentre = new THREE.Vector3(wallX, winY, winZ);
    const toOpening = new THREE.Vector3();
    const frameShare = (cross: boolean) => (normal: THREE.Vector3, position: THREE.Vector3) => {
        if (normal.x > 0.5) return frameLight.face;
        if (normal.x < -0.5) return 0;
        if (cross) return 1;
        return toOpening.subVectors(openingCentre, position).dot(normal) > 0 ? 1 : 0;
    };
    for (const [w, h, dz, dy, cross] of bars) {
        // The frame stands the reveal's depth out of the face, so the window reads as cut through a wall that thick; the cross
        // bars stay by the glass.
        const depth = cross ? frameDepth : win.reveal;
        wood.add(new THREE.BoxGeometry(depth, h, w), place(wallX + depth / 2, winY + dy, winZ + dz), config.beamColour, {
            trim: true,
            windowLight: frameShare(cross),
        });
    }
    if (backDoor) addBackDoor(wood, shell, backDoor.x, back, trim);
    const windowLight = new THREE.Color();
    const woodMesh = new THREE.Mesh(wood.build(), windowLitWood(windowLight));
    woodMesh.name = 'home-3d-diorama-wood';
    group.add(woodMesh);

    const glassMaterial = new THREE.MeshBasicMaterial({ color: win.dayGlass });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(win.w, win.h), glassMaterial);
    glass.name = 'home-3d-window-glass';
    glass.rotation.y = Math.PI / 2;
    glass.position.set(wallX + 0.004, winY, winZ);
    group.add(glass);

    // The shaft: from the opening, down and across to the floor patch, the
    // way the room's key comes (`home3dWindowLight`).
    const light = home3dWindowLight(shell);
    const shaftMat = shaftMaterial(win.shaftColour);
    const shaft = new THREE.Mesh(shaftGeometry(light.opening, light.landing), shaftMat);
    shaft.name = 'home-3d-shaft';
    shaft.renderOrder = 2;
    group.add(shaft);
    // The key's shadow, through the window alone (shadow-mapped presets only).
    const caster = windowCaster(shell, wallX, wallTop + config.beamHeight);
    group.add(caster);
    const patchMap = home3dSoftPatchTexture();
    textures.push(patchMap);
    // Additive: the grade's tint and saturation, never its lift offset once more over the floor (`stage-grade.ts`).
    const patchMaterial = gradeMaterial(new THREE.MeshBasicMaterial({
        color: win.shaftColour, transparent: true, opacity: win.patchAlpha, alphaMap: patchMap,
        depthWrite: false, blending: THREE.AdditiveBlending,
    }), { additive: true });
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), patchMaterial);
    patch.name = 'home-3d-sun-patch';
    patch.rotation.x = -Math.PI / 2;
    patch.scale.set(light.patch.w * 1.25, light.patch.d * 1.25, 1);
    patch.position.set(light.patch.x, 0.005, light.patch.z);
    patch.renderOrder = 2;
    group.add(patch);

    // The doorway's light: the lantern's glass, and the spill fanning in
    // over the door cell — the soft patch's back half, its middle on the
    // opening, so it is brightest there and gone a cell and a half in.
    const lanternMaterial = new THREE.MeshLambertMaterial({ color: lantern.glass });
    const glow = new THREE.Mesh(new THREE.BoxGeometry(lantern.size, lantern.h, lantern.size), lanternMaterial);
    glow.name = 'home-3d-door-lantern';
    glow.position.set(lanternX, jamb.h + plate + lantern.h / 2, lipZ);
    group.add(glow);
    const { spill } = door;
    const spillMaterial = gradeMaterial(new THREE.MeshBasicMaterial({
        transparent: true, alphaMap: patchMap, depthWrite: false, blending: THREE.AdditiveBlending,
    }), { additive: true });
    const spillGeometry = new THREE.PlaneGeometry(cell * spill.w, cell * spill.d);
    const spillUv = spillGeometry.getAttribute('uv');
    for (let i = 0; i < spillUv.count; i++) spillUv.setY(i, 0.5 + spillUv.getY(i) / 2);
    const spillMesh = new THREE.Mesh(spillGeometry, spillMaterial);
    spillMesh.name = 'home-3d-door-spill';
    spillMesh.rotation.x = -Math.PI / 2;
    spillMesh.position.set(doorway.x, 0.005, front - (cell * spill.d) / 2);
    spillMesh.renderOrder = 2;
    group.add(spillMesh);
    const spillDay = new THREE.Color(spill.dayColour);
    const spillNight = new THREE.Color(spill.nightColour);
    const lanternGlow = new THREE.Color(lantern.glow);

    const dayGlass = new THREE.Color(win.dayGlass);
    const nightGlass = new THREE.Color(win.nightGlass);
    const sun = new THREE.Color(win.shaftColour);
    const moon = new THREE.Color(win.moonColour);
    const hour = HOME_3D.lighting.hour;
    const sunset = new THREE.Color(hour.dusk);
    const sky = new THREE.Color();
    const shaftColour = shaftMat.uniforms['colour'].value as THREE.Color;
    // Day to night the shaft never goes out: it turns from the sun's warm
    // light to the moon's cool one, fainter (owner ticket, home room 3D light),
    // and through the sunset's on the way, as the key does (`home3dWindowHour`).
    const setDaylight = (day: number, set = 0) => {
        const k = Math.min(1, Math.max(0, Number.isFinite(day) ? day : 1));
        const dusk = Math.min(1, Math.max(0, Number.isFinite(set) ? set : 0)) * k;
        const sinking = 1 - (1 - hour.duskShare) * dusk;
        glassMaterial.color.copy(nightGlass).lerp(dayGlass, k);
        shaftColour.copy(moon).lerp(sky.copy(sun).lerp(sunset, hour.duskColourMix * dusk), k);
        shaftMat.uniforms['strength'].value = (win.moonStrength + (win.shaftStrength - win.moonStrength) * k) * sinking;
        windowLight.copy(shaftColour).multiplyScalar((frameLight.moonStrength + (frameLight.strength - frameLight.moonStrength) * k) * sinking);
        patchMaterial.color.copy(shaftColour);
        patchMaterial.opacity = (win.moonPatchAlpha + (win.patchAlpha - win.moonPatchAlpha) * k) * sinking;
        spillMaterial.color.copy(spillNight).lerp(spillDay, k);
        spillMaterial.opacity = spill.nightAlpha + (spill.dayAlpha - spill.nightAlpha) * k;
        lanternMaterial.emissive.copy(lanternGlow).multiplyScalar(1 - k);
    };
    setDaylight(1);

    return {
        group,
        hiddenFromAo: [glass, caster],
        afterOutput: [shaft, patch, spillMesh],
        setDaylight,
        setShadowMapped: mapped => {
            caster.visible = mapped;
        },
        dispose: () => {
            for (const texture of textures) texture.dispose();
            textures.length = 0;
        },
    };
}
