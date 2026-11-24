/**
 * Sprite-coverage audit (doc 02 §7): HEAD every sprite manifest 1..1025 on
 * the CDN and print the missing dex numbers for sprite-coverage.ts.
 *
 * Run: node --experimental-strip-types scripts/audit-sprite-coverage.ts
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com).
 */
import { assetBase } from './assets/asset-base.ts';

const ASSET_BASE = assetBase();
const MAX_SPRITE_ID = 1025;
const CONCURRENCY = 25;

const missing: number[] = [];
const ids = Array.from({ length: MAX_SPRITE_ID }, (_, i) => i + 1);

for (let i = 0; i < ids.length; i += CONCURRENCY) {
    await Promise.all(
        ids.slice(i, i + CONCURRENCY).map(async id => {
            const padded = String(id).padStart(4, '0');
            try {
                const res = await fetch(`${ASSET_BASE}/sprites/${padded}/manifest.json`, {
                    method: 'HEAD',
                });
                if (!res.ok) missing.push(id);
            } catch {
                missing.push(id);
            }
        }),
    );
}

missing.sort((a, b) => a - b);
console.log(`${MAX_SPRITE_ID - missing.length}/${MAX_SPRITE_ID} sprites present; missing ${missing.length}:`);
console.log(missing.join(', '));
