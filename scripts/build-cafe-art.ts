import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCafeArt } from './assets/cafe-art.ts';

/**
 * `pnpm run build:cafe-art` — Spinda's Café art for the CDN, from the
 * approved concept (`docs/design/cafe-art/assets/`) into
 * `docs/design/cafe-art/cdn/`, laid out as the CDN is (`feature/cafe/<version>/…`).
 * `--check` writes nothing and fails when a committed file is out of date.
 *
 * Publishing is the operator's (`docs/asset-cdn.md`): copy `cdn/feature/cafe`
 * into the pipeline's `staging/feature/cafe`, then `cdn.plan feature/cafe`
 * and `cdn.upload`. Every key is new under its version folder, so nothing
 * needs a purge; a redraw bumps `CAFE_ART_VERSION` rather than overwriting.
 */
const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(app, 'docs/design/cafe-art/assets');
const target = join(app, 'docs/design/cafe-art/cdn');
const check = process.argv.includes('--check');

const files = buildCafeArt(name => readFileSync(join(source, `${name}.png`)));
const stale: string[] = [];
for (const [path, bytes] of files) {
    const file = join(target, path);
    if (check) {
        let current: Buffer | null = null;
        try {
            current = readFileSync(file);
        } catch {
            current = null;
        }
        if (!current || !current.equals(Buffer.from(bytes))) stale.push(path);
        continue;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
}
if (check && stale.length > 0) {
    console.error(`Café art is out of date (run pnpm run build:cafe-art):\n  ${stale.join('\n  ')}`);
    process.exit(1);
}
console.log(check ? `Café art up to date (${files.size} files).` : `Wrote ${files.size} files under ${target}.`);
