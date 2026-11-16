/**
 * Sync sprite-coverage.ts with CDN reality (doc 02 §7).
 *
 * HEADs every sprite manifest 1..1025 on the CDN (same audit as
 * audit-sprite-coverage.ts) and REWRITES
 * src/app/features/dev-tools/config/sprite-coverage.ts with the fresh missing set.
 *
 * Run AFTER uploading new sprites (see docs/asset-pipeline.md):
 *   pnpm sync:sprite-coverage
 * then regenerate spawn pools (they exclude sprite-less species):
 *   pnpm generate:spawn-tables
 *
 * NOTE: don't run this while a bulk HEAD sweep (diff-cdn.sh) is hammering
 * the CDN — rate-limited responses read as false "missing".
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ASSET_BASE = (process.env['ASSET_BASE_URL'] ?? 'https://assets.tahatime.com').replace(/\/+$/, '');
const MAX_SPRITE_ID = 1025;
const CONCURRENCY = 25;
const RETRIES = 2;

async function isMissing(id: number): Promise<boolean> {
    const padded = String(id).padStart(4, '0');
    for (let attempt = 0; attempt <= RETRIES; attempt++) {
        try {
            const res = await fetch(`${ASSET_BASE}/sprites/${padded}/manifest.json`, { method: 'HEAD' });
            if (res.ok) return false;
            // retry transient failures; only a stable 404 counts as missing
            if (res.status === 404 && attempt === RETRIES) return true;
        } catch {
            /* network hiccup — retry */
        }
        await new Promise(r => setTimeout(r, 500 * (attempt + 1)));
    }
    return true;
}

const missing: number[] = [];
const ids = Array.from({ length: MAX_SPRITE_ID }, (_, i) => i + 1);
for (let i = 0; i < ids.length; i += CONCURRENCY) {
    await Promise.all(
        ids.slice(i, i + CONCURRENCY).map(async id => {
            if (await isMissing(id)) missing.push(id);
        }),
    );
}
missing.sort((a, b) => a - b);

const present = MAX_SPRITE_ID - missing.length;
const today = new Date().toISOString().slice(0, 10);

// 18 numbers per line to match the existing formatting
const lines: string[] = [];
for (let i = 0; i < missing.length; i += 18) {
    lines.push('    ' + missing.slice(i, i + 18).join(', ') + ',');
}

const file = `/**
 * Sprite-coverage audit result (design doc 02 §7 / README open question 1).
 *
 * Dex numbers 1..1025 with NO sprite directory on the CDN, as of the
 * ${today} HEAD audit (${present} of 1025 present).
 *
 * GENERATED FILE — do not hand-edit the set. Refresh it from a live CDN
 * audit with \`pnpm sync:sprite-coverage\`, then re-run
 * \`pnpm generate:spawn-tables\` (spawn pools depend on hasSprite) and
 * commit both. Full procedure: docs/asset-pipeline.md.
 *
 * Used by the spawn-table generator (sprite-less species stay out of wild
 * pools so floors don't fill with "?" mobs), by content validation, and by
 * getPMDSpriteInfo. DECIDED 2026-07-04: species in this list render as the
 * Substitute "?" Pokémon (0000) with their real stats/moves/abilities —
 * \`pnpm validate:content\` warns which main-quest bosses are affected.
 */
export const MISSING_SPRITE_DEX_NOS: ReadonlySet<number> = new Set([
${lines.join('\n')}
]);

export function hasSprite(dexNo: number): boolean {
    return dexNo >= 1 && dexNo <= 1025 && !MISSING_SPRITE_DEX_NOS.has(dexNo);
}
`;

const target = join(dirname(fileURLToPath(import.meta.url)), '../src/app/features/dev-tools/config/sprite-coverage.ts');
writeFileSync(target, file);
console.log(`${present}/${MAX_SPRITE_ID} sprites present; ${missing.length} missing.`);
console.log(`Rewrote ${target}`);
console.log('Next: pnpm generate:spawn-tables && pnpm validate:content && pnpm test');
