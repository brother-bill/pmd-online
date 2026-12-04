// The phaser mock's `Math.RandomDataGenerator` is a PORT of Phaser's own, so
// the dungeon renderer's position-seeded variant pick draws in a spec what it
// draws in the game. This holds the port to the vendor SOURCE module, loaded
// by absolute path the way `phaser-gamepad-upstream.spec.ts` loads its
// prototype (the package's `exports` map does not expose `src/`, and the real
// bundle cannot boot under jsdom), so a Phaser bump that changes the
// generator fails here.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TestRandomDataGenerator, phaserModuleMock } from './phaser.mock';

interface VendorRandom {
    frac(): number;
    integer(): number;
    between(min: number, max: number): number;
    pick<T>(array: readonly T[]): T;
}

function vendorGenerator(seeds: string[]): VendorRandom {
    const require = createRequire(join(process.cwd(), 'package.json'));
    const Ctor = require(
        join(process.cwd(), 'node_modules/phaser/src/math/random-data-generator/RandomDataGenerator.js'),
    ) as new (seeds: string[]) => VendorRandom;
    return new Ctor(seeds);
}

describe('phaser mock: Math.RandomDataGenerator', () => {
    it('is the port, on both module shapes', () => {
        const mock = phaserModuleMock() as { Math: unknown; default: { Math: unknown } };
        expect(mock.Math).toEqual({ RandomDataGenerator: TestRandomDataGenerator });
        expect(mock.default.Math).toBe(mock.Math);
    });

    it("draws Phaser's own sequence for the same seeds", () => {
        // `DungeonDataManager` seeds with `String(x * 10000 + y)`.
        for (const seeds of [['0'], ['10003'], ['550031'], ['a', 'b'], ['']]) {
            const port = new TestRandomDataGenerator(seeds);
            const vendor = vendorGenerator(seeds);
            const fromPort = [port.frac(), port.integer(), port.between(0, 9), port.pick(['p', 'q', 'r'])];
            const fromVendor = [vendor.frac(), vendor.integer(), vendor.between(0, 9), vendor.pick(['p', 'q', 'r'])];
            expect(fromPort, `seeds ${JSON.stringify(seeds)}`).toEqual(fromVendor);
        }
    });
});
