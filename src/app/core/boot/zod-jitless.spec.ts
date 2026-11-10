import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { config, z } from 'zod';
import './zod-jitless';

/**
 * The site's CSP has no 'unsafe-eval', and zod's caught `new Function` probe
 * was still reported as a violation, 342 times in the first report week
 * (audit 2026-11 PMD-02). `zod-jitless.ts` turns the probe and the JIT off.
 * These hold that it does, and that it runs before anything builds a schema.
 */

const cwd = () => (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';

/** Runs `body` with `globalThis.Function` counting every call and construct. */
function countFunctionUses(body: () => void): number {
    const real = globalThis.Function;
    let uses = 0;
    globalThis.Function = new Proxy(real, {
        construct(target, args, newTarget) {
            uses++;
            return Reflect.construct(target, args, newTarget) as object;
        },
        apply(target, self, args) {
            uses++;
            return Reflect.apply(target, self, args) as unknown;
        },
    });
    try {
        body();
    } finally {
        globalThis.Function = real;
    }
    return uses;
}

/** An object schema built and parsed inside the count, as the game's are. */
const buildAndParse = () => {
    const schema = z.object({ id: z.string(), at: z.object({ x: z.number(), y: z.number() }) });
    expect(schema.parse({ id: 'zosma', at: { x: 1, y: 2 } })).toEqual({ id: 'zosma', at: { x: 1, y: 2 } });
};

describe('zod without its JIT (audit 2026-11 PMD-02)', () => {
    it('is switched on by importing the boot module', () => {
        expect(config().jitless).toBe(true);
    });

    it('builds and parses an object schema without ever touching Function', () => {
        expect(countFunctionUses(buildAndParse)).toBe(0);
    });

    it('…which is what the JIT would otherwise do (the count is not vacuous)', () => {
        // Specs share a worker (isolate: false), so the setting is put back.
        config({ jitless: false });
        try {
            expect(countFunctionUses(buildAndParse)).toBeGreaterThan(0);
        } finally {
            config({ jitless: true });
        }
    });

    it("is main.ts's first import, so no schema is built before it", () => {
        // zod decides per object schema when the schema is CONSTRUCTED, and an
        // import's module body runs before the importer's: anything imported
        // ahead of this module could build a schema with the JIT still on.
        const main = readFileSync(join(cwd(), 'src/main.ts'), 'utf8');
        const imports = [...main.matchAll(/^import\s[^;]*?['"]([^'"]+)['"];?$/gm)].map(match => match[1]);
        expect(imports[0]).toBe('./app/core/boot/zod-jitless');
    });

    it('adds only the config setter to the first script, not zod itself', () => {
        // `z.config(...)` would pull all of zod (~450 KB) into the script the
        // loading screen waits on; `config` imported by name is ~200 bytes.
        const source = readFileSync(join(cwd(), 'src/app/core/boot/zod-jitless.ts'), 'utf8');
        expect(source.match(/^import\s.*$/gm)).toEqual(["import { config } from 'zod';"]);
        expect(source).toMatch(/^config\(\{ jitless: true \}\);$/m);
    });
});
