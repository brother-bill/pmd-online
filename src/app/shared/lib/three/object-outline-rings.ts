import * as THREE from 'three';

import { isOutlineMesh, OUTLINE_MESH, OUTLINE_NORMAL, type ObjectOutlineOptions } from './object-outline';

const HULL_VERTEX = /* glsl */ `
attribute vec3 outlineNormal;
uniform vec2 uResolution;
uniform float uWidth;
void main() {
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * outlineNormal);
    vec2 across = (projectionMatrix * vec4(n, 0.0)).xy * uResolution;
    float len = length(across);
    if (len > 1e-6) clip.xy += (across / len) * uWidth * 2.0 / uResolution * clip.w;
    gl_Position = clip;
}
`;

// (GLSL notes, kept out of the shipped string:)
// One px more than the ring, so its outer edge is never the quad's.
const RING_VERTEX = /* glsl */ `
uniform vec2 uResolution;
uniform float uWidth;
uniform vec3 uAxisU;
uniform vec3 uAxisV;
varying vec2 vUv;
void main() {
    vec4 eye = modelViewMatrix * vec4(position, 1.0);
    bool perspective = projectionMatrix[2][3] == -1.0;
    float worldPerPx = (perspective ? -eye.z : 1.0) * 2.0 / (uResolution.y * projectionMatrix[1][1]);
    float lenU = max(length((modelMatrix * vec4(uAxisU, 0.0)).xyz), 1e-6);
    float lenV = max(length((modelMatrix * vec4(uAxisV, 0.0)).xyz), 1e-6);
    vec2 grow = (uWidth + 1.0) * worldPerPx / vec2(lenU, lenV);
    vec2 corner = uv * 2.0 - 1.0;
    vUv = uv + corner * grow;
    vec3 grown = position + uAxisU * corner.x * grow.x + uAxisV * corner.y * grow.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(grown, 1.0);
}
`;

// (GLSL notes, kept out of the shipped string:)
// The card's own texels per screen px, along each of its axes.
const RING_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform bool uHasMap;
uniform mat3 uMapTransform;
uniform float uCut;
uniform float uWidth;
uniform vec3 uColour;
varying vec2 vUv;
float alphaAt(vec2 uv) {
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
    if (!uHasMap) return 1.0;
    return texture2D(map, (uMapTransform * vec3(uv, 1.0)).xy).a;
}
void main() {
    if (alphaAt(vUv) >= uCut) discard;
    vec2 perPx = vec2(length(vec2(dFdx(vUv.x), dFdy(vUv.x))), length(vec2(dFdx(vUv.y), dFdy(vUv.y))));
    vec2 reach = perPx * uWidth;
    float hit = 0.0;
    for (int i = 0; i < 12; i++) {
        float a = float(i) * 0.5235988;
        vec2 dir = vec2(cos(a), sin(a));
        hit = max(hit, step(uCut, alphaAt(vUv + dir * reach)));
        hit = max(hit, step(uCut, alphaAt(vUv + dir * reach * 0.5)));
    }
    if (hit < 0.5) discard;
    gl_FragColor = vec4(uColour, 1.0);
    #include <colorspace_fragment>
}
`;

const HULL_FRAGMENT = /* glsl */ `
uniform vec3 uColour;
void main() {
    gl_FragColor = vec4(uColour, 1.0);
    #include <colorspace_fragment>
}
`;

const drawingSize = new THREE.Vector2();
const cssSize = new THREE.Vector2();
const NO_RAYCAST = (): void => undefined;

/**
 * The smoothed normal of each vertex of `geometry`: the area-weighted face
 * normals of every triangle at its position, summed over every vertex at
 * that position (a split corner's copies share one), normalized. Kept on
 * the geometry as `OUTLINE_NORMAL`, so it is worked out once per geometry
 * however many meshes share it.
 */
export function ensureOutlineNormals(geometry: THREE.BufferGeometry): THREE.BufferAttribute | null {
    const existing = geometry.getAttribute(OUTLINE_NORMAL) as THREE.BufferAttribute | undefined;
    if (existing) return existing;
    const position = geometry.getAttribute('position');
    if (!position || position.count < 3) return null;
    const count = position.count;
    const keyOf = (i: number) =>
        `${Math.round(position.getX(i) * 1e4)},${Math.round(position.getY(i) * 1e4)},${Math.round(position.getZ(i) * 1e4)}`;
    const keys: string[] = new Array<string>(count);
    const sums = new Map<string, THREE.Vector3>();
    for (let i = 0; i < count; i++) {
        const key = keyOf(i);
        keys[i] = key;
        if (!sums.has(key)) sums.set(key, new THREE.Vector3());
    }
    const index = geometry.getIndex();
    const triangles = Math.floor((index ? index.count : count) / 3);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const face = new THREE.Vector3();
    const edge = new THREE.Vector3();
    for (let t = 0; t < triangles; t++) {
        const ia = index ? index.getX(t * 3) : t * 3;
        const ib = index ? index.getX(t * 3 + 1) : t * 3 + 1;
        const ic = index ? index.getX(t * 3 + 2) : t * 3 + 2;
        a.fromBufferAttribute(position, ia);
        b.fromBufferAttribute(position, ib);
        c.fromBufferAttribute(position, ic);
        // Not normalized: a bigger face weighs more.
        face.subVectors(c, b).cross(edge.subVectors(a, b));
        for (const i of [ia, ib, ic]) sums.get(keys[i])!.add(face);
    }
    const normals = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        const sum = sums.get(keys[i])!;
        const length = sum.length();
        if (length > 1e-12) {
            normals[i * 3] = sum.x / length;
            normals[i * 3 + 1] = sum.y / length;
            normals[i * 3 + 2] = sum.z / length;
        } else {
            normals[i * 3 + 1] = 1;
        }
    }
    const attribute = new THREE.BufferAttribute(normals, 3);
    geometry.setAttribute(OUTLINE_NORMAL, attribute);
    return attribute;
}

/**
 * A flat quad's two edges, local space: from its uv (0,0) corner to its
 * (1,0) and (0,1) corners. Null for anything that is not a four-corner quad
 * with those uvs: such a mesh is a solid, ringed by its hull.
 */
export function cardAxes(geometry: THREE.BufferGeometry): { readonly u: THREE.Vector3; readonly v: THREE.Vector3 } | null {
    const position = geometry.getAttribute('position');
    const uv = geometry.getAttribute('uv');
    if (!position || !uv || position.count !== 4) return null;
    const corner = (s: number, t: number): THREE.Vector3 | null => {
        for (let i = 0; i < 4; i++) {
            if (Math.abs(uv.getX(i) - s) < 1e-4 && Math.abs(uv.getY(i) - t) < 1e-4) return new THREE.Vector3().fromBufferAttribute(position, i);
        }
        return null;
    };
    const origin = corner(0, 0);
    const right = corner(1, 0);
    const up = corner(0, 1);
    if (!origin || !right || !up) return null;
    const u = right.sub(origin);
    const v = up.sub(origin);
    return u.lengthSq() > 0 && v.lengthSq() > 0 ? { u, v } : null;
}

/** Does this mesh draw anything this frame of its own: visible, with a shown material? */
function drawsItself(mesh: THREE.Mesh): boolean {
    const materials = [mesh.material].flat();
    return mesh.visible && materials.some(material => material.visible);
}

/** A mesh the outline cannot follow: skinned, morphed or instanced (none stands for a piece today). */
function unringable(mesh: THREE.Mesh): boolean {
    return (mesh as THREE.SkinnedMesh).isSkinnedMesh === true
        || (mesh as THREE.InstancedMesh).isInstancedMesh === true
        || !!mesh.geometry?.morphAttributes?.['position']?.length;
}

interface Ring {
    readonly source: THREE.Mesh;
    readonly mesh: THREE.Mesh;
    readonly kind: 'hull' | 'card';
}

/**
 * The hover outline (owner 2026-11-20: "should just have a nice outline
 * hover effect over objects that are interactive"): a ring of one colour,
 * `widthPx` CSS px wide on screen at any zoom, round whatever is drawn of
 * the objects handed to `set`. It ADDS to them and changes nothing of
 * theirs: a hovered model stays that model, its meshes, geometry and
 * materials as they were, with no request and no frame drawn without it.
 *
 * Each drawn mesh of a target gets one outline mesh, a child of it (so a
 * card turned to the view, a rocking bell or a moved piece carries its
 * ring), of one of two kinds:
 *
 * - **A hull**, for a solid (a model's meshes, a box): the mesh's own
 *   geometry drawn again, back faces only, each vertex pushed out across
 *   the screen by `widthPx` along its smoothed normal (`outlineNormal`, a
 *   position's averaged face normals, so a hard corner does not crack).
 *   The mesh itself covers the hull's middle, leaving the rim.
 * - **A cut-out ring**, for a card (a flat quad whose picture is cut out by
 *   its alpha): the quad grown by `widthPx` on each side, drawing only the
 *   texels within `widthPx` of the picture's drawn alpha and outside it,
 *   so the ring follows the sprite's own silhouette. It reads the card's
 *   map each draw, so an animated strip's frame is the one ringed.
 *
 * What it costs: nothing at all with nothing outlined (no mesh exists); one
 * extra draw per ringed mesh while something is, a hull's at a model's
 * vertex count and a card's over its small quad, which is what the phone
 * and software presets can carry. The hull's normals are worked out once
 * per geometry and kept on it, so hovering a model again builds nothing.
 *
 * Outline meshes never take a pick (`raycast` is a no-op), cast no shadow,
 * and have the source's bounds, so a box fitted round a target is the same
 * with them as without. A post pass that must not see them (GTAO's normal
 * pass) hides `meshes()`.
 *
 * Its own file, apart from the marks every 3D view reads
 * (`object-outline.ts`: `isOutlineMesh`, `OUTLINE_MESH`): a bundler puts a
 * whole file in one chunk, so a view that only asks "is this a ring?" no
 * longer carries the hull and ring shaders. The camp builds it from its
 * editor's lazy chunk and the room from its own (`camp-3d-chunk.spec.ts`,
 * `home-3d-chunk.spec.ts`).
 */
export class ObjectOutline {
    private targets: THREE.Object3D[] = [];
    private readonly rings: Ring[] = [];
    private readonly colour: THREE.Color;
    private readonly hullUniforms = {
        uResolution: { value: new THREE.Vector2(1, 1) },
        uWidth: { value: 1 },
        uColour: { value: new THREE.Color() },
    };
    private readonly hullMaterial: THREE.ShaderMaterial;
    private disposed = false;
    private widthPx: number;

    constructor(private readonly options: ObjectOutlineOptions) {
        this.widthPx = options.widthPx;
        this.colour = new THREE.Color(options.colour);
        this.hullUniforms.uColour.value.copy(this.colour);
        this.hullMaterial = new THREE.ShaderMaterial({
            name: `${options.name ?? 'object-outline'}:hull`,
            uniforms: this.hullUniforms,
            vertexShader: HULL_VERTEX,
            fragmentShader: HULL_FRAGMENT,
            side: THREE.BackSide,
            // Behind what it rings where the two meet face to face.
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
        });
    }

    /** Draw every ring in another color from the next frame. */
    recolor(color: THREE.ColorRepresentation): void {
        this.colour.set(color);
        this.hullUniforms.uColour.value.copy(this.colour);
        for (const { kind, mesh } of this.rings) {
            if (kind === 'card') ((mesh.material as THREE.ShaderMaterial).uniforms['uColour'].value as THREE.Color).copy(this.colour);
        }
    }

    /** Draw every ring this wide from the next frame, CSS px. */
    rewiden(widthPx: number): void {
        this.widthPx = widthPx;
    }

    /** What is outlined now, as last set. */
    get outlined(): readonly THREE.Object3D[] {
        return this.targets;
    }

    /** Every outline mesh standing now: what a post pass that must not see them hides. */
    meshes(): THREE.Mesh[] {
        return this.rings.map(ring => ring.mesh);
    }

    /**
     * Outline exactly these objects, or none: what is drawn of each (every
     * visible mesh under it with a shown material). Idempotent, and cheap
     * to call every frame: the same objects again keep their rings, and a
     * mesh that came or went under one is followed. Nothing of a target is
     * changed but the ring added under its meshes.
     */
    set(targets: readonly THREE.Object3D[]): void {
        if (this.disposed) return;
        const same = targets.length === this.targets.length && targets.every((target, i) => target === this.targets[i]);
        if (same && this.ringsCurrent()) return;
        this.targets = [...targets];
        const wanted = new Set<THREE.Mesh>();
        for (const target of targets) {
            target.traverseVisible(node => {
                const mesh = node as THREE.Mesh;
                if (mesh.isMesh && !isOutlineMesh(mesh) && drawsItself(mesh) && !unringable(mesh)) wanted.add(mesh);
            });
        }
        for (let i = this.rings.length - 1; i >= 0; i--) {
            const ring = this.rings[i];
            if (wanted.has(ring.source) && ring.mesh.parent === ring.source) {
                wanted.delete(ring.source);
                continue;
            }
            this.drop(ring);
            this.rings.splice(i, 1);
        }
        for (const source of wanted) {
            const ring = this.ring(source);
            if (ring) this.rings.push(ring);
        }
    }

    dispose(): void {
        if (this.disposed) return;
        this.set([]);
        this.disposed = true;
        this.hullMaterial.dispose();
    }

    /** Is every ring still under its mesh, and every ringed mesh still drawing? */
    private ringsCurrent(): boolean {
        for (const ring of this.rings) {
            if (ring.mesh.parent !== ring.source || !drawsItself(ring.source)) return false;
        }
        // A target whose drawn meshes changed (a model that came under a holder) is re-walked.
        let drawn = 0;
        for (const target of this.targets) {
            target.traverseVisible(node => {
                const mesh = node as THREE.Mesh;
                if (mesh.isMesh && !isOutlineMesh(mesh) && drawsItself(mesh) && !unringable(mesh)) drawn++;
            });
        }
        return drawn === this.rings.length;
    }

    private ring(source: THREE.Mesh): Ring | null {
        const geometry = source.geometry;
        if (!geometry) return null;
        const axes = cardAxes(geometry);
        let mesh: THREE.Mesh;
        let kind: Ring['kind'];
        if (axes) {
            kind = 'card';
            mesh = new THREE.Mesh(geometry, this.cardMaterial(axes));
        } else {
            if (!ensureOutlineNormals(geometry)) return null;
            kind = 'hull';
            mesh = new THREE.Mesh(geometry, this.hullMaterial);
        }
        mesh.name = `${this.options.name ?? 'object-outline'}:${source.name}`;
        mesh.userData[OUTLINE_MESH] = true;
        mesh.raycast = NO_RAYCAST;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        // Drawn with what it rings, and after it.
        mesh.renderOrder = source.renderOrder;
        mesh.frustumCulled = source.frustumCulled;
        mesh.onBeforeRender = renderer => this.beforeRender(renderer, kind, source, mesh);
        source.add(mesh);
        return { source, mesh, kind };
    }

    private cardMaterial(axes: { readonly u: THREE.Vector3; readonly v: THREE.Vector3 }): THREE.ShaderMaterial {
        return new THREE.ShaderMaterial({
            name: `${this.options.name ?? 'object-outline'}:card`,
            uniforms: {
                map: { value: null },
                uHasMap: { value: false },
                uMapTransform: { value: new THREE.Matrix3() },
                uCut: { value: 0.5 },
                uResolution: { value: new THREE.Vector2(1, 1) },
                uWidth: { value: 1 },
                uAxisU: { value: axes.u.clone() },
                uAxisV: { value: axes.v.clone() },
                uColour: { value: this.colour.clone() },
            },
            vertexShader: RING_VERTEX,
            fragmentShader: RING_FRAGMENT,
            side: THREE.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
        });
    }

    /**
     * Each draw: the target's px (the render target's, or the canvas's
     * drawing buffer), the ring's width in them, and a card's picture as
     * it stands now (an animated strip swaps its map).
     */
    private beforeRender(renderer: THREE.WebGLRenderer, kind: Ring['kind'], source: THREE.Mesh, mesh: THREE.Mesh): void {
        const target = renderer.getRenderTarget();
        if (target) drawingSize.set(target.width, target.height);
        else renderer.getDrawingBufferSize(drawingSize);
        renderer.getSize(cssSize);
        const perCss = cssSize.x > 0 ? drawingSize.x / cssSize.x : 1;
        const width = Math.max(1, this.widthPx * perCss);
        const material = mesh.material as THREE.ShaderMaterial;
        const uniforms = kind === 'hull' ? this.hullUniforms : material.uniforms;
        (uniforms['uResolution'].value as THREE.Vector2).set(Math.max(1, drawingSize.x), Math.max(1, drawingSize.y));
        uniforms['uWidth'].value = width;
        // A geometry the piece swapped in (a box's, once its picture landed) is the one ringed from the next draw.
        if (mesh.geometry !== source.geometry) {
            if (kind === 'card' || ensureOutlineNormals(source.geometry)) mesh.geometry = source.geometry;
        }
        if (kind !== 'card') return;
        const picture = [source.material].flat()[0] as THREE.MeshBasicMaterial | undefined;
        const map = picture?.map ?? null;
        material.uniforms['map'].value = map;
        material.uniforms['uHasMap'].value = map !== null;
        if (map) {
            if (map.matrixAutoUpdate) map.updateMatrix();
            (material.uniforms['uMapTransform'].value as THREE.Matrix3).copy(map.matrix);
        }
        // A faded card's cut was scaled by its opacity: the picture's own cut is that over it.
        const opacity = picture?.opacity ?? 1;
        const cut = picture?.alphaTest ? picture.alphaTest / (opacity > 0 ? opacity : 1) : 0.5;
        material.uniforms['uCut'].value = Math.min(1, Math.max(0.01, cut));
    }

    private drop(ring: Ring): void {
        ring.mesh.removeFromParent();
        ring.mesh.onBeforeRender = () => undefined;
        if (ring.kind === 'card') (ring.mesh.material as THREE.Material).dispose();
    }
}
