/**
 * How much light an actor's pixel sprite takes (owner capture, 2026-11-27:
 * in the day room "the whole Pikachu turns a glowing pale yellow-white with
 * a soft halo round it"). No three.js: plain numbers, and the GLSL twin the
 * billboard's fragment shader uses (`pmd-billboard-shaders.ts`).
 *
 * A lit billboard is a card in the scene: its texels are its albedo, times
 * the Lambert light the view's own lights put on a standing card
 * (`card-lighting.ts`). That is right for a model, whose albedo is a
 * material's (the room's mid floor is 0.21). A sprite's texels are AUTHORED
 * DISPLAY COLORS, as bright and saturated as the art is (Pikachu's yellow
 * is about 0.94, 0.75, 0.04 linear, its whites 1), and nothing held the
 * light on them: the room's day fill alone is 0.85 on a card, 1.09 where
 * the window's sun reaches and up to 1.28 beside a lamp, against 0.21 to
 * 0.48 in the camp. Bright texels times that, with the window's additive
 * shaft over them, are over the post chain's bloom threshold (0.92), so the
 * sprite bloomed (the halo, and the black outline washed by it), and the
 * tone curve's shoulder took what color was left.
 *
 * So the LIGHT on a sprite goes through a soft shoulder, by its luminance,
 * keeping its hue (`actorLightResponse`): unchanged up to `knee`, then
 * easing toward `cap`, which it never reaches. A sprite still dims at night,
 * warms by a fire and brightens a little in the sun, and a white texel's
 * luminance can never pass `cap`, which sits well under the bloom threshold. The
 * rim light is added after, so the finished color is held to `cap` too.
 */

/** A view's sprite-light numbers (`HOME_3D.actorLight`). */
export interface ActorLightConfig {
    /** Light up to this luminance reaches the sprite unchanged. */
    readonly knee: number;
    /** The most light, by luminance, a sprite ever takes: under every post chain's bloom threshold. */
    readonly cap: number;
}

/** Rec. 709 luminance weights (`card-lighting.ts`'s `luminance`). */
const LUMA = [0.2126, 0.7152, 0.0722] as const;

/**
 * The luminance of the light a sprite takes for `lum` falling on it: `lum`
 * itself up to the knee, then `knee + span × (1 − e^(−(lum − knee) / span))`
 * with `span = cap − knee`. Continuous and smooth at the knee (slope 1),
 * always rising, never `cap`.
 */
export function actorLightResponse(lum: number, config: ActorLightConfig): number {
    if (!(lum > 0)) return 0;
    const { knee, cap } = config;
    const span = cap - knee;
    if (lum <= knee || !(span > 0)) return Math.min(lum, cap);
    return knee + span * (1 - Math.exp(-(lum - knee) / span));
}

/**
 * The light (linear RGB, already over π) a sprite takes for `light` falling
 * on it: scaled as one color, so its hue is the scene's light's, to the
 * luminance `actorLightResponse` gives. Into `out`, which is returned.
 */
export function actorLight<T extends { r: number; g: number; b: number }>(light: { readonly r: number; readonly g: number; readonly b: number }, config: ActorLightConfig, out: T): T {
    const lum = LUMA[0] * light.r + LUMA[1] * light.g + LUMA[2] * light.b;
    const scale = lum > 0 ? actorLightResponse(lum, config) / lum : 0;
    out.r = light.r * scale;
    out.g = light.g * scale;
    out.b = light.b * scale;
    return out;
}

/**
 * The same two steps in GLSL, for `BILLBOARD_FRAGMENT`. `uLightCap` is
 * (knee, cap). `pmdActorLight` is the shoulder on the light;
 * `pmdActorHold` holds a finished color (the lit texel plus its rim) to the
 * cap's luminance.
 */
export const ACTOR_LIGHT_GLSL = /* glsl */ `
uniform vec2 uLightCap;
const vec3 PMD_ACTOR_LUMA = vec3(${LUMA.join(', ')});
vec3 pmdActorLight(vec3 light) {
    float lum = dot(light, PMD_ACTOR_LUMA);
    float span = uLightCap.y - uLightCap.x;
    if (lum <= uLightCap.x || span <= 0.0) return light * (min(lum, uLightCap.y) / max(lum, 1e-5));
    return light * ((uLightCap.x + span * (1.0 - exp(-(lum - uLightCap.x) / span))) / lum);
}
vec3 pmdActorHold(vec3 col) {
    float lum = dot(col, PMD_ACTOR_LUMA);
    return lum > uLightCap.y ? col * (uLightCap.y / lum) : col;
}
`;
