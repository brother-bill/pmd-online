import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';

/**
 * The camp's sky gradient (`CAMP_3D.look.sky`), one copy for the two that
 * draw it: the dome (`camp-3d-look.ts`) and the water's reflection
 * (`camp-3d-water.ts`), so the water always reflects the sky the camp
 * shows, its sun's glow too, by day and by night. `campSky(d)` is
 * `mix(horizon, zenith, h^zenithPower)`, eased to the ground's shade below
 * the horizon, then eased into the haze (the fog's colour,
 * `camp-3d-atmosphere.config.ts`) within `uHazeBand` of the horizon either
 * way, so the far trees, fogged to the haze, fade into the sky; plus the
 * glow round the sun, over the haze. The lake's sky
 * (`SKY_GRADIENT_GLSL`) is another formula and stays the lake's.
 */
const { sky } = CAMP_3D.look;
export const CAMP_SKY_GLSL = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunDir;
uniform vec3 uGlow;
uniform vec3 uHaze;
uniform float uHazeBand;
vec3 campSky(vec3 d) {
    vec3 c = mix(uHorizon, uZenith, pow(clamp(d.y, 0.0, 1.0), ${sky.zenithPower.toFixed(3)}));
    c = mix(c, uGround, smoothstep(0.0, -0.2, d.y));
    c = mix(uHaze, c, smoothstep(0.0, uHazeBand, abs(d.y)));
    float s = max(dot(d, uSunDir), 0.0);
    return c + uGlow * (pow(s, ${sky.glow.softPower.toFixed(1)}) * ${sky.glow.soft.toFixed(3)} + pow(s, ${sky.glow.sharpPower.toFixed(1)}) * ${sky.glow.sharp.toFixed(3)});
}
`;

/** The uniforms `CAMP_SKY_GLSL` reads: linear colours, the unit direction toward the sun and the haze band's reach. */
export function campSkyUniforms() {
    return {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGround: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3() },
        uGlow: { value: new THREE.Color() },
        uHaze: { value: new THREE.Color() },
        uHazeBand: { value: 0 },
    };
}

export type CampSkyUniforms = ReturnType<typeof campSkyUniforms>;
