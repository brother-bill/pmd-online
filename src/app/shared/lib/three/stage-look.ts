import * as THREE from 'three';

import { installStageGrade, NEUTRAL_GRADE, setStageGrade, stageGradeValue, type StageGradeRow, type StageGradeValue } from './stage-grade';

/**
 * The light rig a 3D stage is lit by (parent #4819, doc 79 §6): the general
 * part of the camp's look (`CampLook`), taken out so the room, the models
 * and the grade can stand under the same light the camp does.
 *
 * - one hemisphere FILL (sky over ground: a model shades from its top to
 *   its underside) and one directional KEY, which carries the shadow map
 *   when a setting has one;
 * - optional linear fog, closing at the draw distance;
 * - ACES tone mapping at the rows' exposure, and the rows' time-of-day
 *   grade after it (`stage-grade.ts`: tint, saturation and lift, in the
 *   curve, so every program takes it), applied to a renderer;
 * - the weighted blend of named light rows: colours mixed in sRGB (a
 *   half-way dusk is as deep as it looks half way), numbers linearly, the
 *   key's direction as a normalized weighted sum;
 * - `meanLight`, the light a round object takes on average.
 *
 * It takes every number as an argument: shared code imports no feature
 * (`pmd/no-feature-import`). The camp maps its biome rows onto
 * `StageLightRow` (`campStageRows`); a room row has no sun, only a window's
 * key from a direction, and no fog. Every part is a light or a uniform, so
 * a blend never builds a program.
 */

/**
 * How a glTF model's metal-rough material answers the rig (parent #4819,
 * doc 79 §8). `PmdModelLibrary` holds every model to it at load, beside
 * `smoothModel`, unless its `MODEL_REGISTRY` row says `metal`.
 *
 * - `maxMetalness`: the factor is clamped to it, and a metalness map goes
 *   once it is 0 (a factor of 0 leaves the map nothing to scale).
 * - `minRoughness`: the factor is raised to it, and a roughness map goes
 *   (it can only lower the factor, under the floor).
 */
export interface StageModelMaterial {
    readonly maxMetalness: number;
    readonly minRoughness: number;
}

/**
 * Matte, as the room's shell, the camp's ground and the cards are
 * (Lambert): metalness 0, roughness 1. The material audit
 * (`docs/implementation/3d-look/model-materials.md`) found 1,056 of the set's 1,110
 * materials at metalness 0 and roughness 0.9 with a color map and nothing
 * else, so the rule moves every model by 0.1 of roughness. What it takes
 * away is the broad key highlight a Standard material still draws at 0.9,
 * which the Lambert floor beside it never has.
 *
 * The rig gives the models no environment, on purpose. Three (r185) adds a
 * hemisphere fill to a Standard material's diffuse exactly as it does to a
 * Lambert one, so the models already take the fill the surfaces take, and
 * a `scene.environment` reaches Lambert and Phong too: it would be a
 * second fill on every surface, not the models' missing one.
 */
export const STAGE_MODEL_MATERIAL: StageModelMaterial = { maxMetalness: 0, minRoughness: 1 };

/** One named row of light. Colours are sRGB hex. */
export interface StageLightRow {
    /** The key's colour and intensity. A row whose key is off says intensity 0. */
    readonly key: number;
    readonly keyIntensity: number;
    /**
     * Toward the key from what it lights, any length (the rig normalizes
     * it): a sun's elevation and azimuth turned to the camera, or a
     * window's direction into a room.
     */
    readonly keyFrom: THREE.Vector3Like;
    /** The fill: a hemisphere light, sky over ground. Equal colours are a flat ambient. */
    readonly fillSky: number;
    readonly fillGround: number;
    readonly fillIntensity: number;
    /** The exposure ACES reads. */
    readonly exposure: number;
    /** The fog's colour: every row of a rig built with fog has one, and one without never reads it. */
    readonly fog?: number;
    /** The grade after the curve (`stage-grade.ts`). Absent: none. */
    readonly grade?: StageGradeRow;
}

/** How much of each named row the light is: shares that sum to 1. */
export type StageBlend<T extends string> = Readonly<Record<T, number>>;

/**
 * The key's shadow, set once at build. The box (`halfExtent`, `near`,
 * `far`: all three or none) is optional, since a room fits its own to its
 * walls; the camp passes `CAMP_3D.look.shadow` as it is.
 */
export interface StageShadowSettings {
    /** PCF soft radius, and how dark a full shadow is (1 = black). */
    readonly radius: number;
    readonly intensity: number;
    readonly bias: number;
    readonly normalBias: number;
    /** The shadow camera's half extent round the key's target, and its depth range. */
    readonly halfExtent?: number;
    readonly near?: number;
    readonly far?: number;
}

/** One step of the shadow box (`followInSteps`), of its half width: whole texels at every map size that divides by 128. */
const SHADOW_BOX_STEP = 3 / 64;

/** The keys of a row that hold a number (an sRGB hex or a scalar). */
export type StageRowNumberKey<R> = { [K in keyof R]-?: R[K] extends number | undefined ? K : never }[keyof R];

/** Linear fog: from `min(nearCap, draw × nearOfDraw)` to `draw × farOfDraw`. */
export interface StageFogShape {
    readonly nearCap: number;
    readonly nearOfDraw: number;
    readonly farOfDraw: number;
}

export interface StageLightRigOptions<T extends string> {
    /** The rows' order: every blend is summed in it, and a tie for nearest goes to the earlier row. */
    readonly order: readonly T[];
    /** The blend the rig is lit by until the next `setBlend`. */
    readonly initial: StageBlend<T>;
    readonly shadow?: StageShadowSettings;
    /** Absent or null: no fog, and the scene's fog is left alone. */
    readonly fog?: StageFogShape | null;
}

/** A hex colour's sRGB components, 0..1. */
function srgb(hex: number): readonly [number, number, number] {
    return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

/** `Σ row[key] × blend[row]`, summed in `order`. */
export function blendRowNumber<T extends string, R>(
    order: readonly T[],
    rows: Readonly<Record<T, R>>,
    blend: StageBlend<T>,
    key: StageRowNumberKey<R>,
): number {
    return order.reduce((sum, t) => sum + (rows[t][key] as number) * blend[t], 0);
}

/** The rows' `key` colours (sRGB hex) mixed in sRGB by the blend, written into `out` (working space). */
export function blendRowColour<T extends string, R>(
    order: readonly T[],
    rows: Readonly<Record<T, R>>,
    blend: StageBlend<T>,
    key: StageRowNumberKey<R>,
    out: THREE.Color,
): THREE.Color {
    let r = 0, g = 0, b = 0;
    for (const t of order) {
        const [cr, cg, cb] = srgb(rows[t][key] as number);
        r += cr * blend[t];
        g += cg * blend[t];
        b += cb * blend[t];
    }
    return out.setRGB(r, g, b, THREE.SRGBColorSpace);
}

/**
 * The rows' grades (`stage-grade.ts`) mixed by a blend, into `out` as the
 * shader reads them: tint and lift in sRGB (`blendRowColour`, as every
 * colour of the rig), saturation linearly. The mixed tint is then held to
 * a luminance of 1: a hue, never a brightness (`StageGradeRow.tint`).
 */
export function blendStageGrade<T extends string>(
    order: readonly T[],
    grades: Readonly<Record<T, StageGradeRow>>,
    blend: StageBlend<T>,
    out: StageGradeValue,
): StageGradeValue {
    const tint = blendRowColour(order, grades, blend, 'tint', out.tintOffset);
    const luma = 0.2126 * tint.r + 0.7152 * tint.g + 0.0722 * tint.b;
    (luma > 1e-4 ? tint.multiplyScalar(1 / luma) : tint.setRGB(1, 1, 1)).addScalar(-1);
    blendRowColour(order, grades, blend, 'lift', out.lift);
    out.saturationOffset = blendRowNumber(order, grades, blend, 'saturation') - 1;
    return out;
}

/** One row's grade as the shader reads it. */
export function stageGradeOf(row: StageGradeRow, out = stageGradeValue()): StageGradeValue {
    return blendStageGrade(['row'], { row }, { row: 1 }, out);
}

/** The row with the most of the blend; a tie goes to the earlier row in `order`. */
export function nearestRow<T extends string>(order: readonly T[], blend: StageBlend<T>): T {
    let best = order[0];
    for (const t of order) if (blend[t] > blend[best]) best = t;
    return best;
}

/**
 * The unit directions mixed by the blend: their weighted sum, normalized.
 * Where the sum vanishes (two opposite keys half and half), the nearest
 * row's own direction.
 */
export function blendDirection<T extends string>(
    order: readonly T[],
    dirs: Readonly<Record<T, THREE.Vector3>>,
    blend: StageBlend<T>,
    out = new THREE.Vector3(),
): THREE.Vector3 {
    out.set(0, 0, 0);
    for (const t of order) out.addScaledVector(dirs[t], blend[t]);
    if (out.lengthSq() < 1e-8) out.copy(dirs[nearestRow(order, blend)]);
    return out.normalize();
}

/** The fog for a draw distance: from `min(nearCap, draw × nearOfDraw)` to `draw × farOfDraw`. */
export function stageFogRange(drawDistance: number, fog: StageFogShape): { readonly near: number; readonly far: number } {
    return { near: Math.min(fog.nearCap, drawDistance * fog.nearOfDraw), far: drawDistance * fog.farOfDraw };
}

/** What `StageLightRig.applyTo` writes: a renderer, or a stand-in for one. */
export type StageToneTarget = Pick<THREE.WebGLRenderer, 'toneMapping' | 'toneMappingExposure'>;

export class StageLightRig<T extends string> {
    readonly fill = new THREE.HemisphereLight();
    readonly key = new THREE.DirectionalLight();
    /** Null when the rig was built without fog. */
    readonly fog: THREE.Fog | null;
    /** Toward the key, unit length. */
    readonly keyDir = new THREE.Vector3(0, 1, 0);
    readonly order: readonly T[];
    /** Each row's key direction, normalized once. */
    private readonly rowDirs: Readonly<Record<T, THREE.Vector3>>;
    private readonly fogShape: StageFogShape | null;
    private current: StageBlend<T>;
    private nearest: T;
    private exposureNow = 1;
    private readonly scratch = new THREE.Color();
    /** Where the shadow box stands (`followInSteps`); nowhere yet. */
    private readonly held = new THREE.Vector3(NaN);
    /**
     * The grade after the curve at this blend, as the shader reads it. An
     * owner whose time of day is not its rows (the room's hour) writes its
     * own here after `setBlend`; `applyTo` hands it to every program.
     */
    readonly grade: StageGradeValue = stageGradeValue();
    private readonly rowGrades: Readonly<Record<T, StageGradeRow>>;

    constructor(
        scene: THREE.Scene,
        private readonly rows: Readonly<Record<T, StageLightRow>>,
        options: StageLightRigOptions<T>,
    ) {
        installStageGrade();
        this.order = options.order;
        this.rowGrades = Object.fromEntries(this.order.map(t => [t, rows[t].grade ?? NEUTRAL_GRADE])) as Record<T, StageGradeRow>;
        this.fogShape = options.fog ?? null;
        this.fog = this.fogShape ? new THREE.Fog(0xffffff, 1, 2) : null;
        const dirs = {} as Record<T, THREE.Vector3>;
        for (const t of this.order) {
            const from = rows[t].keyFrom;
            dirs[t] = new THREE.Vector3(from.x, from.y, from.z).normalize();
        }
        this.rowDirs = dirs;
        this.key.castShadow = false;
        const shadow = options.shadow;
        if (shadow) {
            const { halfExtent: half, near, far } = shadow;
            const map = this.key.shadow;
            if (half !== undefined && near !== undefined && far !== undefined) {
                Object.assign(map.camera, { left: -half, right: half, top: half, bottom: -half, near, far });
                map.camera.updateProjectionMatrix();
            }
            map.bias = shadow.bias;
            map.normalBias = shadow.normalBias;
            map.radius = shadow.radius;
            map.intensity = shadow.intensity;
        }
        if (this.fog) scene.fog = this.fog;
        scene.add(this.fill, this.key, this.key.target);
        this.current = options.initial;
        this.nearest = nearestRow(this.order, this.current);
        this.setBlend(this.current);
    }

    /** The row with the most of the light now. */
    get time(): T {
        return this.nearest;
    }

    /** How much of each row the light is now. */
    get blend(): StageBlend<T> {
        return this.current;
    }

    /** The exposure ACES reads at this blend. */
    get exposure(): number {
        return this.exposureNow;
    }

    /** How much of each row the light is now (`campTimeBlend('day')` for one row wholly). */
    setBlend(blend: StageBlend<T>): void {
        const { order, rows } = this;
        this.current = blend;
        this.nearest = nearestRow(order, blend);
        blendDirection(order, this.rowDirs, blend, this.keyDir);
        blendRowColour(order, rows, blend, 'key', this.key.color);
        this.key.intensity = blendRowNumber(order, rows, blend, 'keyIntensity');
        blendRowColour(order, rows, blend, 'fillSky', this.fill.color);
        blendRowColour(order, rows, blend, 'fillGround', this.fill.groundColor);
        this.fill.intensity = blendRowNumber(order, rows, blend, 'fillIntensity');
        if (this.fog) blendRowColour(order, rows, blend, 'fog', this.fog.color);
        this.exposureNow = blendRowNumber(order, rows, blend, 'exposure');
        blendStageGrade(order, this.rowGrades, blend, this.grade);
    }

    /**
     * The graded curve (`stage-grade.ts`: ACES, then this blend's grade) on
     * `renderer`, at this blend's exposure and grade (`applyGrade`). Setting
     * the curve again is free: three rebuilds a program only when it changes.
     */
    applyTo(renderer: StageToneTarget): void {
        renderer.toneMapping = THREE.CustomToneMapping;
        this.applyGrade(renderer);
    }

    /**
     * This blend's exposure on `renderer`, and its grade into the uniform
     * every program reads, leaving the curve as it was set (so a look
     * probe's switch holds). Call it before each draw: the uniform is one
     * per page, and the view that draws is the one it must speak for.
     */
    applyGrade(renderer: StageToneTarget): void {
        renderer.toneMappingExposure = this.exposureNow;
        setStageGrade(this.grade);
    }

    /**
     * The light a round object takes on average, linear: half the fill's
     * sky and ground and a quarter of the key's (the mean of `max(n·l, 0)`
     * over a sphere).
     */
    meanLight(out = new THREE.Color()): THREE.Color {
        const { fill, key } = this;
        return out.copy(fill.color).add(fill.groundColor).multiplyScalar(0.5 * fill.intensity)
            .add(this.scratch.copy(key.color).multiplyScalar(0.25 * key.intensity));
    }

    /** The fog for a draw distance. A rig without fog ignores it. */
    setDrawDistance(drawDistance: number): void {
        if (!this.fog || !this.fogShape) return;
        const { near, far } = stageFogRange(drawDistance, this.fogShape);
        this.fog.near = near;
        this.fog.far = far;
    }

    /** A shadow map of `size` px a side, or none at 0. Returns whether the map changed size. */
    setShadowMap(size: number): boolean {
        this.key.castShadow = size > 0;
        if (size <= 0 || this.key.shadow.mapSize.x === size) return false;
        this.key.shadow.mapSize.set(size, size);
        this.key.shadow.map?.dispose();
        this.key.shadow.map = null;
        return true;
    }

    /** Aim the key at `target` from `distance` along its direction (its shadow box follows the target). */
    follow(target: THREE.Vector3Like, distance: number): void {
        this.key.target.position.set(target.x, target.y, target.z);
        this.key.position.copy(this.key.target.position).addScaledVector(this.keyDir, distance);
        this.key.target.updateMatrixWorld();
    }

    /**
     * `follow`, moving the shadow box in steps: it stays where it is until
     * `target` is most of a step off its middle, then lands on the light's
     * own grid, a whole number of the map's texels away. A map that is drawn
     * only when it changes (`StaticShadows`) is then drawn a few times a
     * second behind a walker, not every frame (round 8: +1M vertices each at
     * the Spring), and its edges do not crawl. For a rig with a box.
     */
    followInSteps(target: THREE.Vector3Like, distance: number): void {
        const { held } = this;
        const step = this.key.shadow.camera.right * SHADOW_BOX_STEP;
        if (!(held.distanceTo(target as THREE.Vector3) < step * 0.75)) {
            const grid = new THREE.Matrix4().lookAt(this.keyDir, new THREE.Vector3(), this.key.up).scale(new THREE.Vector3(step, step, step));
            held.copy(target as THREE.Vector3).applyMatrix4(grid.clone().invert()).round().applyMatrix4(grid);
        }
        this.follow(held, distance);
    }

    dispose(): void {
        this.key.shadow.map?.dispose();
        this.key.shadow.dispose();
    }
}
