import * as THREE from 'three';

import type { CampBiomeLightColumn } from '../../config/camp-biome.config';
import { stageGradeDefines, stageGradeUniforms } from '../../../../shared/lib/three/stage-grade';
import { mixByTime, type CampTimeBlend } from './camp-time-of-day';

/**
 * A shaft of light standing on the camp (doc 67 §14.3: the Spring's, from
 * the sky into its pool). One open cylinder, unlit and additive, brightest
 * at its core and its foot and fading up into the sky; it writes no depth,
 * casts no shadow and stays out of the AO pass (`Camp3dScene.hiddenFromAo`),
 * as the campfire's flames do. One draw. Its foot's glow on the water is the
 * water's own (`CampPond.setGlow`), so it costs no second draw.
 */

const VERTEX = /* glsl */ `
varying float vRise;
varying vec3 vNormalView;
varying vec3 vView;
void main() {
    vRise = uv.y;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
}
`;

// (GLSL notes, kept out of the shipped string:)
// Brightest where the eye looks through the most light: the core, not the rim.
// The rise, clamped: under MSAA a pixel the shaft's top edge only partly
// covers is shaded at its centre, past the edge, where the interpolated
// uv runs a hair over 1. A negative base raised to a power is NaN on
// Direct3D, and the bloom spread that one pixel into a grey block over
// most of the screen (owner playtest 2026-11-15, the road home's shaft).
// Bright at the foot, gone into the sky, with a soft start at the water.
const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
uniform float uTime;
varying float vRise;
varying vec3 vNormalView;
varying vec3 vView;
void main() {
    float core = pow(abs(dot(normalize(vNormalView), normalize(vView))), 1.6);
    float h = clamp(vRise, 0.0, 1.0);
    float rise = smoothstep(0.0, 0.03, h) * pow(clamp(1.0 - h, 0.0, 1.0), 1.8);
    float shimmer = 0.9 + 0.1 * sin(h * 40.0 - uTime * 1.7);
    float a = core * rise * shimmer * uStrength;
    gl_FragColor = vec4(uColor * a, a);
    #include <tonemapping_fragment>
}
`;

export class CampLightColumn {
    readonly mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;

    /** `at`: the column's foot in world units, on the water or the ground. */
    constructor(private readonly config: CampBiomeLightColumn, at: THREE.Vector3) {
        const geometry = new THREE.CylinderGeometry(config.radius, config.radius * 1.15, config.height, 24, 1, true);
        // The foot at y 0, so `position` is the foot.
        geometry.translate(0, config.height / 2, 0);
        const material = new THREE.ShaderMaterial({
            uniforms: {
                uColor: { value: new THREE.Color(config.colour) },
                uStrength: { value: config.strength.golden },
                uTime: { value: 0 },
                ...stageGradeUniforms(),
            },
            // Off the curve as it always was, but graded by the time of day as an additive glow is (stage-grade.ts).
            defines: stageGradeDefines({ noCurve: true, additive: true }),
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            fog: false,
        });
        this.mesh = new THREE.Mesh(geometry, material);
        this.mesh.name = 'camp-3d-light-column';
        this.mesh.position.copy(at);
        this.mesh.renderOrder = 3;
        this.mesh.castShadow = false;
        this.mesh.receiveShadow = false;
    }

    /** The shaft is brighter in the dark: its strength per time of day, mixed by the blend. */
    setTime(blend: CampTimeBlend): void {
        this.mesh.material.uniforms['uStrength'].value = mixByTime(this.config.strength, blend);
    }

    /** Its shimmer's clock; reduced motion holds it at 0. */
    setClock(seconds: number): void {
        this.mesh.material.uniforms['uTime'].value = seconds;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
    }
}
