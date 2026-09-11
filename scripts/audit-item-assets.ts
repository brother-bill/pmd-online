/**
 * Texture audit (design docs 06 §5 and 22 §8): HEAD-check every texture the
 * registries reference against the CDN, so no registry can name a sprite
 * that is not there.
 *
 * Covers `item/<texture>.png` for every ItemDef — consumables, held items,
 * TMs, and the furniture/swatch bag icons — plus `objects/<texture>.png` for
 * every furniture piece that HAS art. Rows whose `baseTexture` is empty are
 * the labelled placeholders (doc 22 §8): a first-class state, and correctly
 * nothing to check.
 *
 * The registries are read as TEXT, not imported. `item-registry.ts` now
 * reaches `furniture-registry`/`swatch-registry` through extensionless
 * specifiers, which `node --experimental-strip-types` cannot resolve — and
 * chasing that with `.ts` specifiers would push `allowImportingTsExtensions`
 * onto the whole app build for one script's benefit. Scanning the literals
 * keeps this gate independent of the app's import graph; the count floors
 * below turn a format change into a loud failure instead of an empty sweep.
 *
 * Run: node --experimental-strip-types scripts/audit-item-assets.ts
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com), SKIP_CDN=1 to skip.
 */
import { readFileSync } from 'node:fs';

const ASSET_BASE = (process.env['ASSET_BASE_URL'] ?? 'https://assets.tahatime.com').replace(/\/+$/, '');

if (process.env['SKIP_CDN'] === '1') {
    console.log('SKIP_CDN=1 — skipping texture HEAD checks');
    process.exit(0);
}

const CONFIG = new URL('../src/app/shared/config/', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, CONFIG), 'utf-8');

/**
 * Bag icons come from three declaration sites, matched by FIELD rather than
 * by shape: a blanket `'*.None'` sweep also swallows a furniture prop's
 * `baseTexture`, which lives under `objects/` and would be reported missing
 * from `item/` forever.
 */
const itemTextures = [
    ...new Set([
        ...[...read('item-registry.ts').matchAll(/\btexture:\s*'([A-Za-z0-9_.]+)'/g)],
        ...[...read('furniture-registry.ts').matchAll(/\bitemTexture:\s*'([A-Za-z0-9_.]+)'/g)],
        ...[...read('swatch-registry.ts').matchAll(/'([A-Za-z0-9_]+\.None)'/g)],
    ].map(m => m[1])),
];

/** Furniture props name their art `<Name>.None` or `<Name>.Flip` under objects/. */
const propTextures = [
    ...new Set(
        [
            ...read('furniture-registry.ts').matchAll(
                /\bprop\(\s*'[a-z0-9_]+',\s*'([A-Za-z0-9_]+\.(?:None|Flip))'/g,
            ),
        ].map(m => m[1]),
    ),
];

// Floors, so a rename or a reformat fails here rather than passing vacuously
if (itemTextures.length < 50) {
    console.error(`✗ only ${itemTextures.length} item textures found — the scanner is stale`);
    process.exit(1);
}
if (propTextures.length < 6) {
    console.error(`✗ only ${propTextures.length} furniture props found — the scanner is stale`);
    process.exit(1);
}

const missing: string[] = [];

/** HEAD with retries — one CDN/network blip must not fail CI (see
 *  validate-dungeon-registry.ts, 2026-07-22). */
async function headOk(url: string): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await new Promise(r => setTimeout(r, 500 * attempt));
        try {
            const res = await fetch(url, { method: 'HEAD' });
            if (res.ok) return true;
        } catch {
            // network throw → retry
        }
    }
    return false;
}

const CONCURRENCY = 10;

async function checkAll(prefix: string, textures: string[]): Promise<void> {
    for (let i = 0; i < textures.length; i += CONCURRENCY) {
        await Promise.all(
            textures.slice(i, i + CONCURRENCY).map(async texture => {
                if (!(await headOk(`${ASSET_BASE}/${prefix}/${texture}.png`))) {
                    missing.push(`${prefix}/${texture}`);
                }
            }),
        );
    }
}

await checkAll('item', itemTextures);
await checkAll('objects', propTextures);

if (missing.length > 0) {
    console.error(`✗ ${missing.length} texture(s) missing on the CDN:`);
    for (const texture of missing) console.error(`  - ${texture}.png`);
    process.exit(1);
}
console.log(
    `✓ all ${itemTextures.length} item textures and ${propTextures.length} furniture props present on the CDN`,
);
