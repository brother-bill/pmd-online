/**
 * Item texture audit (design doc 06 §5): HEAD-check every registry texture
 * against the CDN so the registry never references a missing sprite.
 *
 * Run: node --experimental-strip-types scripts/audit-item-assets.ts
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com), SKIP_CDN=1 to skip.
 */
import { ITEM_REGISTRY } from '../src/app/shared/config/item-registry.ts';

const ASSET_BASE = (process.env['ASSET_BASE_URL'] ?? 'https://assets.tahatime.com').replace(/\/+$/, '');

if (process.env['SKIP_CDN'] === '1') {
    console.log('SKIP_CDN=1 — skipping item texture HEAD checks');
    process.exit(0);
}

const textures = [...new Set(Object.values(ITEM_REGISTRY).map(item => item.texture))];
const missing: string[] = [];

const CONCURRENCY = 10;
for (let i = 0; i < textures.length; i += CONCURRENCY) {
    await Promise.all(
        textures.slice(i, i + CONCURRENCY).map(async texture => {
            const url = `${ASSET_BASE}/item/${texture}.png`;
            try {
                const res = await fetch(url, { method: 'HEAD' });
                if (!res.ok) missing.push(texture);
            } catch {
                missing.push(texture);
            }
        }),
    );
}

if (missing.length > 0) {
    console.error(`✗ ${missing.length} item texture(s) missing on the CDN:`);
    for (const texture of missing) console.error(`  - item/${texture}.png`);
    process.exit(1);
}
console.log(`✓ all ${textures.length} distinct item textures present on the CDN`);
