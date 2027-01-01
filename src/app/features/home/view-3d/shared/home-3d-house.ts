import * as THREE from 'three';

import { houseFlickerColumn, type ResolvedHouseVisual } from '../../lib/house-visual';
import { home3dHouseArt, home3dHouseRegion, home3dSheetUv, type Home3dHouseArt, type Home3dHouseSheet, type Home3dSheetLookup } from './home-3d-art';
import type { Home3dTextureSource } from './home-3d-piece-mesh';
import { stageGradeUniforms } from '../../../../shared/lib/three/stage-grade';

/** Where the facade's picture is cut, in the day sheet's own alpha (the room's facade cut). */
const HOUSE_ALPHA_TEST = 0.5;

const HOUSE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * One cell of each sheet, through its UV window. The cell is clamped half a
 * texel inside its edges so a nearest sample can never reach a neighbour.
 * The DAY's alpha is the only alpha: the two sheets share one silhouette
 * (the accepted cell proof), so the night only ever recolours it.
 */
const HOUSE_FRAGMENT = /* glsl */ `
uniform sampler2D uDay;
uniform sampler2D uNight;
uniform vec4 uDayUv;
uniform vec4 uNightUv;
uniform vec2 uInset;
uniform vec3 uDayTint;
uniform float uNightMix;
uniform float uOpacity;
varying vec2 vUv;
void main() {
    vec2 cell = clamp(vUv, uInset, 1.0 - uInset);
    vec4 day = texture2D(uDay, uDayUv.xy + cell * uDayUv.zw);
    if (day.a < ${HOUSE_ALPHA_TEST.toFixed(1)}) discard;
    vec3 night = texture2D(uNight, uNightUv.xy + cell * uNightUv.zw).rgb;
    gl_FragColor = vec4(day.rgb * uDayTint + night * uNightMix, uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

/** What the facade shows now — for a spec and the probe. */
export interface Home3dHouseLook {
    readonly row: number;
    readonly column: number;
    /** The night sheet's share of the colour: zero until it has loaded, and always zero without one. */
    readonly nightMix: number;
    /** The day sheet's lit colour: the town's tint, faded out as the night fades in. */
    readonly dayTint: number;
    readonly night: boolean;
}

/** The loaded texture is the sheet the manifest describes, at its size. */
function sheetFits(texture: THREE.Texture, sheet: Home3dHouseSheet): boolean {
    const image = texture.image as { width?: unknown; height?: unknown } | null | undefined;
    return image?.width === sheet.width && image.height === sheet.height;
}

/**
 * The yard's authored house (`House_Normal_V2`) as ONE unlit plane carrying
 * both of its sheets — the 2D plot's authored-night pair (`TownLighting.
 * renderAuthored`) in a single draw:
 *
 *  - the day sheet's RGB under the town's tint, faded by `1 - duskMix`, plus
 *    the night sheet's RGB at `duskMix`: the 2D crossfade, alpha-preserving.
 *    The night carries no tint at all — its palette and its lit windows are
 *    already the night's, and the yard's Lambert light on top would darken
 *    them twice. One mesh, so no second silhouette and nothing to z-fight;
 *  - one cell of each, chosen by UV over the WHOLE sheets: the closed door's
 *    row (walking in is the plot's to animate, not the editor's) and the
 *    flicker column `houseFlickerColumn` gives the 2D plot. A tick moves a
 *    UV window; it never cuts or loads a texture;
 *  - the day sheet arriving is what shows it (hidden until then, nothing if
 *    it never does, as before). A night sheet that is late, failed or a size
 *    the manifest did not promise leaves a day house graded by the tint.
 *
 * The sheets are the texture source's; `disposeObject` on the room frees
 * this geometry and material, and a load landing after that is dropped.
 */
export class Home3dHouseFacade {
    readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    private readonly uniforms = {
        uDay: { value: null as THREE.Texture | null },
        uNight: { value: null as THREE.Texture | null },
        uDayUv: { value: new THREE.Vector4(0, 0, 1, 1) },
        uNightUv: { value: new THREE.Vector4(0, 0, 1, 1) },
        uInset: { value: new THREE.Vector2() },
        uDayTint: { value: new THREE.Color(1, 1, 1) },
        uNightMix: { value: 0 },
        /** 1, or `HOME_3D.seeThrough.opacity` while it stands before the walker (`Camp3dProps.setHouseSeeThrough`). */
        uOpacity: { value: 1 },
    };
    private readonly tint = new THREE.Color(1, 1, 1);
    private duskMix = 0;
    private row: number;
    private column = 0;

    constructor(
        at: { readonly x: number; readonly z: number; readonly w: number; readonly h: number },
        private readonly art: Home3dHouseArt,
        textures: Home3dTextureSource,
        private readonly alive: () => boolean,
    ) {
        this.row = art.row;
        this.uniforms.uInset.value.set(0.5 / art.visual.frame.w, 0.5 / art.visual.frame.h);
        const geometry = new THREE.PlaneGeometry(at.w, at.h);
        // Its bottom edge on the door point, upright, facing the open front.
        geometry.translate(0, at.h / 2, 0);
        this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
            // And the time of day's grade, which its tone mapping chunk applies (`stage-grade.ts`).
            uniforms: { ...this.uniforms, ...stageGradeUniforms() },
            vertexShader: HOUSE_VERTEX,
            fragmentShader: HOUSE_FRAGMENT,
            side: THREE.DoubleSide,
        }));
        this.mesh.name = 'home-3d-yard-house';
        this.mesh.position.set(at.x, 0, at.z);
        this.mesh.visible = false;

        void textures.load(art.day.art).then(texture => {
            if (!this.alive() || !sheetFits(texture, art.day)) return;
            this.uniforms.uDay.value = texture;
            this.window(this.uniforms.uDayUv.value, texture, art.day);
            this.mesh.visible = true;
        }, () => undefined);
        if (art.night) {
            const night = art.night;
            void textures.load(night.art).then(texture => {
                if (!this.alive() || !sheetFits(texture, night)) return;
                this.uniforms.uNight.value = texture;
                this.window(this.uniforms.uNightUv.value, texture, night);
                this.blend();
            }, () => undefined);
        }
    }

    /** The town's tint, and how far into the dusk it is (`LightingFrame.duskMix`). */
    setLight(tint: number, duskMix: number): void {
        this.tint.set(tint);
        this.duskMix = Number.isFinite(duskMix) ? Math.max(0, Math.min(1, duskMix)) : 0;
        this.blend();
    }

    /**
     * This draw's cell: the closed row and the flicker column at `nowMs`.
     * Reduced motion holds the first phase. A frame that keeps its cell
     * touches nothing.
     */
    step(nowMs: number, reducedMotion: boolean): void {
        const column = houseFlickerColumn(nowMs, this.art.visual.flickerColumns, reducedMotion);
        if (column === this.column && this.row === this.art.row) return;
        this.column = column;
        this.row = this.art.row;
        const { uDay, uNight, uDayUv, uNightUv } = this.uniforms;
        if (uDay.value) this.window(uDayUv.value, uDay.value, this.art.day);
        if (uNight.value && this.art.night) this.window(uNightUv.value, uNight.value, this.art.night);
    }

    look(): Home3dHouseLook {
        return {
            row: this.row,
            column: this.column,
            nightMix: this.uniforms.uNightMix.value,
            dayTint: this.uniforms.uDayTint.value.getHex(),
            night: this.uniforms.uNight.value !== null,
        };
    }

    private window(target: THREE.Vector4, texture: THREE.Texture, sheet: Home3dHouseSheet): void {
        const region = home3dHouseRegion(this.art, this.row, this.column);
        const [u, v, su, sv] = home3dSheetUv(region, sheet.width, sheet.height, texture.flipY);
        target.set(u, v, su, sv);
    }

    private blend(): void {
        const mix = this.uniforms.uNight.value ? this.duskMix : 0;
        this.uniforms.uNightMix.value = mix;
        this.uniforms.uDayTint.value.copy(this.tint).multiplyScalar(1 - mix);
    }
}

/** The camp's: the facade of a house whose sheets are here, by day (the scene's light does the rest), or null. */
export function home3dHouseFacade(
    at: ConstructorParameters<typeof Home3dHouseFacade>[0],
    visual: ResolvedHouseVisual,
    sheets: Home3dSheetLookup,
    textures: Home3dTextureSource,
    alive: () => boolean,
): Home3dHouseFacade | null {
    const art = home3dHouseArt(visual, sheets);
    if (!art) return null;
    const facade = new Home3dHouseFacade(at, art, textures, alive);
    facade.setLight(0xffffff, 0);
    return facade;
}
