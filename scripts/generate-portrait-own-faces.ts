/**
 * Which portrait FORMS are really different art, not the species' own
 * drawing in other colors (owner, 2026-12-21: a face emote is bought per
 * Pokémon, works for that species' recolors, and a variant "with special
 * portraits" is bought separately).
 *
 * Reads the portrait tree the CDN is built from (`PMD_ASSETS_DIR`, or a
 * folder given as the first argument) and compares the LINES of each form's
 * Normal and Happy with the base form's: where two neighboring pixels
 * differ. A recolor keeps its lines, so it scores near 1 (a Squawkabilly's
 * blue is 1.0); a redrawn portrait does not (Alolan Rattata 0.41, Shellos
 * East 0.38, Pikachu in a cap 0.62). The better of the two faces counts, so
 * one retouched file does not make a form its own.
 *
 * Run after a SpriteCollab upload, beside `pnpm generate:portrait-forms`:
 *   PMD_ASSETS_DIR=… pnpm generate:portrait-own-faces
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pngjs from 'pngjs';

const { PNG } = pngjs;

/** At or over this share of shared lines, a form is a recolor. */
const RECOLOR = 0.65;
const FACES = ['Normal', 'Happy'];
const OUT = join(
    dirname(fileURLToPath(import.meta.url)),
    '../src/app/shared/lib/pokemon-data/portrait-own-faces.generated.ts',
);

const assets = process.argv[2] ?? process.env['PMD_ASSETS_DIR'];
if (!assets) throw new Error('Set PMD_ASSETS_DIR to the asset folder (the one with portraits/ in it).');
const root = join(assets, 'portraits');

/** Every place a pixel differs from its right or lower neighbor. */
function lines(file: string): Set<number> {
    const { width, height, data } = PNG.sync.read(readFileSync(file));
    const pixels = new Uint32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
    const out = new Set<number>();
    for (let i = 0; i < width * height; i++) {
        if ((i + 1) % width && pixels[i] !== pixels[i + 1]) out.add(i * 2);
        if (i + width < width * height && pixels[i] !== pixels[i + width]) out.add(i * 2 + 1);
    }
    return out;
}

function likeness(a: Set<number>, b: Set<number>): number {
    let both = 0;
    for (const at of a) if (b.has(at)) both++;
    return both / Math.max(1, a.size + b.size - both);
}

const rows: string[] = [];
let forms = 0;
let own = 0;
for (const dex of readdirSync(root).sort()) {
    const manifestFile = join(root, dex, 'manifest.json');
    if (dex === '0000' || !existsSync(manifestFile)) continue;
    const { variants } = JSON.parse(readFileSync(manifestFile, 'utf8')) as {
        variants: Record<string, { path: string; traits?: string[] }>;
    };
    const base = variants['0000'];
    if (!base) continue;
    const mine: string[] = [];
    for (const [form, variant] of Object.entries(variants)) {
        if (!/^\d{4}$/.test(form) || form === '0000' || !variant.traits?.length) continue;
        forms++;
        const scores = FACES.map(face => [base, variant].map(v => join(root, dex, v.path, `${face}.png`)))
            .filter(files => files.every(existsSync))
            .map(([a, b]) => likeness(lines(a), lines(b)));
        if (Math.max(0, ...scores) < RECOLOR) mine.push(form);
    }
    own += mine.length;
    if (mine.length) rows.push(`    ${Number(dex)}: '${mine.sort().join(' ')}',`);
}

writeFileSync(
    OUT,
    `/**
 * The portrait forms drawn as their own art, per dex number: a regional
 * form, a costume, an Unown letter. A form that is not listed shares the
 * species' own drawing in other colors (or has no portraits), so a face
 * bought for the species is its face too (\`emote-faces.ts\`).
 *
 * GENERATED FILE — do not hand-edit. \`pnpm generate:portrait-own-faces\`
 * compares the portraits themselves (scripts/generate-portrait-own-faces.ts).
 */
export const PORTRAIT_OWN_FACES: Readonly<Record<number, string>> = {
${rows.join('\n')}
};
`,
);
console.log(`${own} of ${forms} forms have faces of their own`);
