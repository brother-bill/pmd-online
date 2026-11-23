import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The unit suite, the scripts and the e2e suite never read a zone painting
 * (epic 74: the paintings are other people's art and leave the repository).
 * A spec judges a painting through the facts `fixtures:zone-pixels` derived
 * from it (`README.md` here). So no file that runs under a test, lint or
 * validate step names the trees the paintings were staged in, nor the
 * Explorers contact sheet; only the generator's reader (`zone-art.ts`) and
 * its derivers may. A path built in a fixture counts too: one fixture held a
 * PNG path its spec read.
 */
const FORBIDDEN = [
    ['docs/reference', 'explorers-backgrounds'].join('/'),
    ['docs/reference', 'zone-paintings', 'staging'].join('/'),
    ['eos-zone-contact-sheet', 'png'].join('.'),
];
const ROOTS = ['src', 'scripts', 'e2e', 'eslint-rules'];
const CODE = /\.(?:ts|mts|cts|js|mjs|cjs|json|html)$/;
/** The generator: it reads the paintings, and nothing in the suite runs it. */
const GENERATOR = /^src\/testing\/zone-pixels\/(?:zone-art\.ts|[^/]+\.derive\.ts)$/;
/** Generated credits name each source tree as provenance, which is not a read. */
const PROVENANCE = new Set(['src/app/shared/lib/credits/credits.generated.ts']);

function files(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        if (name === 'node_modules' || name.startsWith('.')) return [];
        return statSync(path).isDirectory() ? files(path) : CODE.test(name) ? [path] : [];
    });
}

describe('no unit, script or e2e file reads a zone painting', () => {
    const app = process.cwd().endsWith('apps/pmd-online') ? process.cwd() : join(process.cwd(), 'apps/pmd-online');
    const checked = ROOTS.flatMap(root => files(join(app, root))).map(path => relative(app, path))
        .filter(path => !GENERATOR.test(path) && !PROVENANCE.has(path));

    it('walks the trees', () => {
        expect(checked.length).toBeGreaterThan(1000);
        expect(checked).toContain('src/testing/zone-pixels/pixel-fixtures.ts');
    });

    it('names none of the painting source paths', () => {
        const hits = checked.flatMap(path => {
            const text = readFileSync(join(app, path), 'utf8');
            return FORBIDDEN.filter(needle => text.includes(needle)).map(needle => `${path}: ${needle}`);
        });
        expect(hits).toEqual([]);
    });
});
