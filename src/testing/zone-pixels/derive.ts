/**
 * The zone pixel generator's one verb. A `*.derive.ts` file calls
 * `deriveFixture(name, compute)` once per fixture; under
 * `pnpm run fixtures:zone-pixels` (ZONE_PIXELS=write) the result is written
 * to `src/testing/fixtures/zone-pixels/<name>.json`, and under
 * `pnpm run fixtures:zone-pixels:check` it has to equal the committed file
 * byte for byte. A painting that changed on the CDN, or a deriver whose rule
 * changed, therefore fails the check until the fixtures are regenerated and
 * the specs that read them pass again.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { APP_ROOT } from './zone-art';
import { stringifyFixture } from './fixture-json';

export const FIXTURE_DIR = join(APP_ROOT, 'src/testing/fixtures/zone-pixels');

const writing = (): boolean => process.env['ZONE_PIXELS'] === 'write';

export function deriveFixture(name: string, compute: () => unknown | Promise<unknown>): void {
    it(`${name}.json`, async () => {
        const text = stringifyFixture(await compute());
        const path = join(FIXTURE_DIR, `${name}.json`);
        if (writing()) {
            mkdirSync(FIXTURE_DIR, { recursive: true });
            writeFileSync(path, text);
            return;
        }
        expect(existsSync(path), `${path} is missing: run pnpm run fixtures:zone-pixels`).toBe(true);
        const committed = readFileSync(path, 'utf8');
        if (committed !== text) {
            // The structural diff names the field; the text check catches formatting drift.
            expect(JSON.parse(committed), `${name}.json is stale: run pnpm run fixtures:zone-pixels`).toEqual(JSON.parse(text));
            expect(committed, `${name}.json is not in the generator's format: run pnpm run fixtures:zone-pixels`).toBe(text);
        }
    });
}
