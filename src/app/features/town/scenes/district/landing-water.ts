import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * The Landing's sea, as a formula: which color each pixel of the water has at
 * a moment of its three-second loop. The painter's preview was drawn by the
 * same one, so the game's sea is that sea.
 *
 * What never moves (how far each pixel is from the shore and from a post, how
 * deep it is, the noise that breaks a line up) is in one picture, `sea.webp`,
 * five maps one under the other; the shader reads those and does the rest. A
 * pixel is a whole pixel of the map: nothing is filtered or rounded away.
 *
 * Phaser-free: `LandingWater` draws it.
 */

/** The rows of the map the sea can reach: the size of every sea picture. */
export const SEA_RECT = { x: 0, y: 256, w: 960, h: 448 } as const;

/** The sheet for a device the shader is too much for: twelve frames, four a row. */
export const SEA_SHEET = { x: 0, y: 271, frameWidth: 960, frameHeight: 433, frames: 12, stillFrame: 2 } as const;

/** Where the sea sparkles: middle x and y, when in the loop, and how wide. */
const GLINTS: readonly (readonly [number, number, number, number])[] = [
    [558, 670, 0.9364, 3],
    [260, 608, 0.5663, 3],
    [79, 648, 0.7182, 3],
    [700, 568, 0.0681, 3],
    [517, 608, 0.3208, 3],
    [260, 646, 0.3569, 3],
    [145, 605, 0.4175, 3],
    [723, 660, 0.182, 2],
    [574, 518, 0.0062, 3],
];

/** The nine lights whose reflection runs down the water: the light, the first water row under it, and the lantern moon last. */
export interface SeaStreak {
    readonly x: number;
    readonly waterY: number;
    readonly moon: boolean;
}

/** The moment of the loop `ms` in, on its own step: 0 to 1. */
export function seaMoment(ms: number): number {
    const { loopMs, steps } = BALANCE.landingSea;
    const step = Math.floor(((((ms % loopMs) + loopMs) % loopMs) / loopMs) * steps);
    return step / steps;
}

const float = (value: number): string => (Number.isInteger(value) ? `${value}.0` : `${value}`);
const color = (rgb: number): string => `vec3(${(rgb >> 16) & 255}.0, ${(rgb >> 8) & 255}.0, ${rgb & 255}.0)`;

/** What both shaders share: the maps, and where the water's edge is now. */
function shared(): string {
    return `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 outTexCoord;
uniform sampler2D uSea;
uniform float uTime;
const float TAU = 6.283185307;
const float SWASH = ${float(BALANCE.landingSea.swashPx)};

vec2 pixel() {
    return floor(vec2(outTexCoord.x, 1.0 - outTexCoord.y) * vec2(${float(SEA_RECT.w)}, ${float(SEA_RECT.h)}));
}
vec3 map(sampler2D source, float index, float count, vec2 p) {
    vec2 at = vec2((p.x + 0.5) / ${float(SEA_RECT.w)}, (p.y + 0.5 + index * ${float(SEA_RECT.h)}) / (${float(SEA_RECT.h)} * count));
    return floor(texture2D(source, vec2(at.x, 1.0 - at.y)).rgb * 255.0 + 0.5);
}
vec3 sea(float index, vec2 p) { return map(uSea, index, 5.0, p); }
float fromShore(vec3 shore) { return (shore.r * 256.0 + shore.g) / 128.0 - 64.0; }
/* The wave's front, and how fast it runs in: y and x. */
vec2 tide(float n1, float nb) {
    float phase = TAU * (uTime + nb * 0.5);
    return vec2(-SWASH * (0.5 - 0.5 * cos(phase)) + (n1 - 0.5) * 5.0, sin(phase));
}
`;
}

/** The sea by day. `uGray` drains the water (never the sand) to gray: 0 none, 1 all. */
export function seaShader(): string {
    const { bands } = BALANCE.landingSea;
    const deeper = bands.slice(1).map(band => `    if (q >= ${float(band.from)}) c = ${color(band.colour)};`).join('\n');
    const glints = GLINTS.map(([x, y, phase, half]) => `    c = glint(c, p, vec2(${float(x)}, ${float(y - SEA_RECT.y)}), ${float(phase)}, ${float(half)});`).join('\n');
    return `${shared()}
uniform float uGray;

vec3 glint(vec3 under, vec2 p, vec2 at, float phase, float half_) {
    float a = fract(uTime + phase);
    if (a >= 0.3 || p.y != at.y) return under;
    float reach = floor(half_ * sin(a / 0.3 * 3.14159265) + 0.5);
    float dx = abs(p.x - at.x);
    if (dx > reach) return under;
    return dx == reach && reach > 0.0 ? vec3(170.0, 240.0, 250.0) : vec3(240.0, 255.0, 255.0);
}

void main() {
    vec2 p = pixel();
    vec3 shore = sea(0.0, p);
    vec3 depth = sea(1.0, p);
    vec3 crest = sea(2.0, p);
    vec3 noiseA = sea(3.0, p) / 255.0;
    vec3 noiseB = sea(4.0, p) / 255.0;
    float sd = fromShore(shore);
    float od = shore.b / 28.0;
    float deep = fromShore(depth);
    bool shade = depth.b > 127.0;
    float wave = (crest.r * 256.0 + crest.g) / 64.0 - 128.0;
    float n1 = crest.b / 255.0;
    float nb = noiseA.r;
    float big = noiseA.g;
    float big2 = noiseA.b;
    float env = noiseB.r;
    float n2 = noiseB.g;
    float n5 = noiseB.b;

    vec2 edge = tide(n1, nb);
    float front = edge.x;
    float vel = edge.y;
    float reach = -SWASH + (n1 - 0.5) * 5.0;

    if (sd <= front) {
        /* Sand the last wave left wet. */
        vec3 c = vec3(0.0);
        bool wet = false;
        if (sd > -30.0 && sd > reach - 7.0 - (nb - 0.5) * 3.0) { c = vec3(248.0, 248.0, 208.0); wet = true; }
        if (sd > -30.0 && sd > reach - (nb - 0.5) * 3.0) { c = vec3(240.0, 232.0, 184.0); wet = true; }
        if (sd > reach + 1.0 && front - sd < SWASH * 1.1 * clamp(-vel, 0.0, 1.0) - 0.5) { c = vec3(228.0, 222.0, 178.0); wet = true; }
        if (!wet) { gl_FragColor = vec4(0.0); return; }
        gl_FragColor = vec4(c * (shade ? 0.8 : 1.0) / 255.0, 1.0);
        return;
    }

    float e = sd - front;
    float d = deep - front * clamp(1.0 - sd / 40.0, 0.0, 1.0);
    float q = d + (big - 0.5) * 16.0 * clamp(sd / 90.0, 0.0, 1.0) + sin(TAU * (uTime - min(sd, 60.0) / 70.0) + big * 5.0) * 1.5;
    vec3 c = ${color(bands[0].colour)};
${deeper}

    /* The crests, rolling in. */
    float k = fract(wave / 46.0 + uTime) * 46.0;
    float v = clamp((env - 0.5) / 0.16, 0.0, 1.0) * clamp((sd - SWASH - 4.0) / 14.0, 0.0, 1.0) * clamp(1.15 - sd / 520.0, 0.6, 1.0)
        * (0.62 + 0.38 * sin(TAU * (uTime + big2 * 2.0)));
    float lift = 0.0;
    if (k < v * 5.0 && v > 0.12) lift = 0.13;
    if (k < v * 2.3 && v > 0.22) lift = 0.36;
    if (k < v * 1.15 && v > 0.55) lift = 0.72;
    c += (vec3(244.0, 255.0, 255.0) - c) * lift;
    if (k > 46.0 - 1.6 * v - 0.4 && v > 0.35) c *= vec3(0.90, 0.95, 0.97);

    /* Foam on the front, and round what stands in the water. */
    vec3 foam = vec3(255.0);
    vec3 lace = vec3(232.0, 255.0, 240.0);
    float fw = 1.8 + 2.0 * clamp(vel, 0.0, 1.0) + (n2 - 0.5) * 1.6;
    if (e < fw) c = foam;
    else if (e < fw + 9.0 && n5 + 0.25 * n2 > 0.66 + 0.03 * (e - fw) + 0.22 * clamp(-vel, -0.3, 1.0)) c = lace;
    float ring = 1.5 + 0.9 * sin(TAU * (uTime + nb * 1.5));
    if (od > 0.0 && od <= ring) c = foam;
    else if (od > ring && od <= ring + 1.1 && n2 > 0.5) c = lace;

${glints}
    if (shade) c *= vec3(0.66, 0.78, 0.88);
    c = mix(c, vec3(dot(c, vec3(0.299, 0.587, 0.114))), uGray);
    gl_FragColor = vec4(c / 255.0, 1.0);
}
`;
}

/**
 * What lies on the sea at night, over the dark: the lamps' long reflections,
 * the moon's lane, and the foam's own pale edge. `uLevels` is each lamp's
 * light, `uMoon` the moon's, `uDark` how much of a night it is, `uAmbient`
 * the hour's own dark (`lightMapAmbient`).
 */
export function seaNightShader(streaks: readonly SeaStreak[]): string {
    const { moonlight, streak } = BALANCE.landingNight;
    const rows = streaks.map((row, index) => {
        const length = float(row.moon ? streak.moonLength : streak.length);
        const width = float((row.moon ? streak.moonWidth : streak.width));
        return `    a = 1.0 - (1.0 - a) * (1.0 - streak(p, vec2(${float(row.x)}, ${float(row.waterY - SEA_RECT.y)}), ${length}, ${width}, rc, rp) * uLevels[${index}]);`;
    }).join('\n');
    return `${shared()}
uniform sampler2D uRipple;
uniform float uGray;
uniform float uLevels[${streaks.length}];
uniform float uMoon;
uniform float uDark;
uniform vec3 uAmbient;

float streak(vec2 p, vec2 at, float len, float width, float rc, float rp) {
    float v = clamp((p.y - at.y) / len, 0.0, 1.0);
    if (p.y < at.y - 1.0 || v >= 1.0) return 0.0;
    float wide = width * (1.0 + 1.72 * v);
    float cx = at.x + sin(TAU * (uTime + (p.y + ${float(SEA_RECT.y)}) / 34.0)) * 1.6 * v + (rc - 0.5) * 7.0 * v;
    float off = (p.x - cx) / wide;
    float core = exp(-off * off) * pow(1.0 - v, 1.35) * clamp((p.y - at.y + 4.0) / 7.0, 0.0, 1.0);
    return core * clamp((rp - 0.30 - 0.22 * v) / 0.42, 0.0, 1.0);
}

void main() {
    vec2 p = pixel();
    vec3 rippleB = map(uRipple, 1.0, 2.0, p);
    vec3 shore = sea(0.0, p);
    float n1 = sea(2.0, p).b / 255.0;
    float nb = sea(3.0, p).r / 255.0;
    float sd = fromShore(shore);
    vec2 edge = tide(n1, nb);
    if (rippleB.b < 128.0 || sd <= edge.x) { gl_FragColor = vec4(0.0); return; }
    vec3 rippleA = map(uRipple, 0.0, 2.0, p);
    float rc = rippleA.b / 255.0;
    vec4 r = (vec4(rippleA.rg, rippleB.rg) - 128.0) / 32.0;
    float t = TAU * uTime;
    float rp = clamp(0.5 + 0.24 * (cos(t) * r.x + sin(t) * r.y + 0.55 * (cos(2.0 * t) * r.z + sin(2.0 * t) * r.w)), 0.0, 1.0);

    float a = 0.0;
${rows}
    a = floor(a * 9.0 + 0.5) / 9.0 * ${float(streak.strength)} * (1.0 - 0.6 * uGray);

    float y = p.y + ${float(SEA_RECT.y)};
    float mv = clamp((y - 470.0) / 234.0, 0.0, 1.0);
    float mo = (p.x - 742.0 - 22.0 * mv) / (16.0 + 44.0 * mv);
    float lane = exp(-mo * mo) * clamp((y - 498.0) / 70.0, 0.0, 1.0);
    float m = lane * (clamp((rp - 0.50) / 0.34, 0.0, 1.0) * 0.62 + 0.07) * ${float(moonlight.strength)} * uMoon * (1.0 - 0.6 * uGray);

    vec3 noiseB = sea(4.0, p) / 255.0;
    float n2 = noiseB.g;
    float n5 = noiseB.b;
    float od = shore.b / 28.0;
    float e = sd - edge.x;
    float fw = 1.8 + 2.0 * clamp(edge.y, 0.0, 1.0) + (n2 - 0.5) * 1.6;
    bool foam = e < fw || (od > 0.0 && od <= 1.5 + 0.9 * sin(TAU * (uTime + nb * 1.5)));
    bool lace = e < fw + 9.0 && n5 + 0.25 * n2 > 0.66 + 0.03 * (e - fw) + 0.22 * clamp(-edge.y, -0.3, 1.0);
    float f = (foam ? 0.75 : lace ? 0.6 : 0.0) * uDark;

    /* Foam, the lamps over it, the moon over both. */
    vec3 c = vec3(128.0, 166.0, 206.0) * f;
    float alpha = f;
    c = c * (1.0 - a) + ${color(streak.colour)} * a;
    alpha = alpha * (1.0 - a) + a;
    c = c * (1.0 - m) + ${color(moonlight.colour)} * m;
    alpha = alpha * (1.0 - m) + m;
    c = mix(c, vec3(dot(c, vec3(0.299, 0.587, 0.114))), uGray);
    /*
     * A wave run up onto the sand lies where the lamps light the ground, and
     * lamplight turns shallow water olive. It is drawn over again here in the
     * hour's own dark, as the rest of the sea is.
     */
    if (sd <= 0.0) {
        vec3 wash = foam ? vec3(255.0) : lace ? vec3(232.0, 255.0, 240.0) : ${color(BALANCE.landingSea.bands[0].colour)};
        if (sea(1.0, p).b > 127.0) wash *= vec3(0.66, 0.78, 0.88);
        wash = mix(wash, vec3(dot(wash, vec3(0.299, 0.587, 0.114))), uGray) * uAmbient;
        c += wash * (1.0 - alpha);
        alpha = 1.0;
    }
    gl_FragColor = vec4(c / 255.0, alpha);
}
`;
}

/** What the sea sheet's sand is colored: the gray sea leaves these alone. */
export const isSeaSand = (r: number, b: number): boolean => r > b;

/** Drain a picture of the sea to gray in place, leaving its wet sand. */
export function drainSea(data: Uint8ClampedArray): void {
    for (let i = 0; i < data.length; i += 4) {
        if (isSeaSand(data[i], data[i + 2])) continue;
        data[i] = data[i + 1] = data[i + 2] = Math.round(data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
    }
}
