import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * No shader raises a base that can go negative (owner playtest 2026-11-15:
 * a grey square over most of the West road's 3D view near its road home, on
 * Medium and up, never on Low).
 *
 * GLSL leaves `pow(x, y)` undefined for x < 0, and on Windows (ANGLE over
 * Direct3D, `exp2(y * log2(x))`) it is NaN. The road home's light column
 * (`camp-3d-light-column.ts`) faded its shaft with `pow(1.0 - vRise, 1.8)`,
 * `vRise` being the interpolated uv. Under MSAA (the post chain's target,
 * Medium and up) a pixel the shaft's top edge only partly covers is shaded
 * at its centre, past the edge, where `vRise` runs a hair over 1. The NaN it
 * wrote lives in the half-float target, and the bloom's blur spread it over
 * every mip into one big block. Low draws straight to an 8-bit canvas, which
 * stores a NaN as 0, so it never showed there.
 *
 * Every 3D view's shader source is read here, and every `pow` base must be
 * one that cannot go negative: wrapped in `clamp`, `max` or `abs`, or a
 * local declared from one of them.
 */

const APP_ROOT = ['.', 'apps/pmd-online'].find(root => existsSync(join(root, 'src/app/shared/lib/three')))!;

/** The folders whose `.ts` files carry GLSL: each 3D view and the shared three lib. */
const SHADER_DIRS = [
    'src/app/features/home/view-3d/camp',
    'src/app/features/colosseum/view-3d',
    'src/app/features/fishing/view-3d',
    'src/app/features/home/view-3d/shared',
    'src/app/shared/lib/three',
];

const GUARDS = ['clamp(', 'max(', 'abs('];

/** The text of the call's first argument, from just past `pow(`. */
function firstArgument(source: string, from: number): string {
    let depth = 0;
    for (let i = from; i < source.length; i++) {
        const c = source[i];
        if (c === '(') depth++;
        else if (c === ')') depth--;
        else if (c === ',' && depth === 0) return source.slice(from, i).trim();
        if (depth < 0) break;
    }
    throw new Error(`unbalanced pow( at ${from}`);
}

/** Every `pow(` base in GLSL source (a JS `Math.pow` is not one). */
function powBases(source: string): string[] {
    const bases: string[] = [];
    const re = /(^|[^.\w])pow\(/g;
    for (let m = re.exec(source); m; m = re.exec(source)) bases.push(firstArgument(source, m.index + m[0].length));
    return bases;
}

/** Is `base` one that cannot go negative in `source`? */
function guardedBase(base: string, source: string): boolean {
    if (GUARDS.some(guard => base.startsWith(guard))) return true;
    // One minus a value clamped to [0, 1] (the foliage's rim light).
    if (/^1\.0\s*-\s*clamp\(.*,\s*0\.0,\s*1\.0\)$/.test(base)) return true;
    if (!/^\w+$/.test(base)) return false;
    // A local declared from a guard: `float s = max(dot(d, l), 0.0);`.
    const declared = new RegExp(`\\bfloat\\s+${base}\\s*=\\s*([^;]+);`).exec(source);
    return !!declared && GUARDS.some(guard => declared[1].trim().startsWith(guard));
}

function shaderFiles(): string[] {
    return SHADER_DIRS.flatMap(dir => readdirSync(join(APP_ROOT, dir))
        .filter(name => name.endsWith('.ts') && !name.endsWith('.spec.ts'))
        .map(name => join(dir, name)))
        .filter(file => /gl_FragColor|glsl|gl_Position/.test(readFileSync(join(APP_ROOT, file), 'utf8')));
}

describe('shader pow bases', () => {
    it('finds the shaders (the light column, the camp water and sky, the blades and their ground cover, the lake)', () => {
        const files = shaderFiles();
        for (const expected of ['camp-3d-light-column.ts', 'camp-3d-water.ts', 'camp-3d-look.ts', 'camp-3d-blade-grass.ts', 'camp-3d-ground-cover.ts', 'lakeside-shaders.ts']) {
            expect(files.some(file => file.endsWith(expected)), expected).toBe(true);
        }
    });

    it('never raises a base that can go negative (NaN on Direct3D, a grey block after bloom)', () => {
        const offenders: string[] = [];
        for (const file of shaderFiles()) {
            const source = readFileSync(join(APP_ROOT, file), 'utf8');
            for (const base of powBases(source)) {
                if (!guardedBase(base, source)) offenders.push(`${file}: pow(${base}, …)`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it('reads a base the way the check means it', () => {
        // The light column's shaft fade as it shipped, and as it is now.
        expect(powBases('float rise = smoothstep(0.0, 0.03, vRise) * pow(1.0 - vRise, 1.8);')).toEqual(['1.0 - vRise']);
        expect(guardedBase('1.0 - vRise', '')).toBe(false);
        expect(guardedBase('clamp(1.0 - vRise, 0.0, 1.0)', '')).toBe(true);
        expect(guardedBase('1.0 - clamp(dot(n, v), 0.0, 1.0)', '')).toBe(true);
        expect(guardedBase('1.0 - max(dot(n, v), 0.0)', '')).toBe(false);
        // Nested calls in the base, and a JS Math.pow, which is not GLSL.
        expect(powBases('x = pow(max(dot(a, b), 0.0), 3.0) + Math.pow(2, 3);')).toEqual(['max(dot(a, b), 0.0)']);
        // A local declared from a guard, and one that is not.
        expect(guardedBase('s', 'float s = max(dot(d, l), 0.0);')).toBe(true);
        expect(guardedBase('s', 'float s = dot(d, l);')).toBe(false);
    });
});
