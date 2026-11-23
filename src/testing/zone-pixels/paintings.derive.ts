/**
 * `paintings.json`: each painting a spec stands on, decoded once: its size,
 * its PNG header and its alpha as runs. That is what `standInPainting` builds
 * a buffer from, and what the specs that once read a PNG's IHDR read now.
 *
 * Also the byte-pin audit: every file the zone manifest and the upload
 * allowlist pin (69 Rescue Team stills, every Explorers still, atlas page and
 * page JSON) is read from the art source and held to its sha256 and size.
 * With `PMD_ZONE_ART=cdn` that is an audit of what the CDN serves.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import MANIFEST from '../fixtures/zone-manifest.json';
import ALLOWLIST from '../fixtures/zone-art-allowlist.json';
import { decodePng } from '../../app/shared/lib/wardrobe/wardrobe-art';
import { deriveFixture } from './derive';
import { encodeRuns } from './pixel-fixtures';
import { APP_ROOT, localZoneArtPath, readZoneArt } from './zone-art';
import { RESCUE_ZONE_COUNT, ZONE_ART_KEYS } from './zone-art-pins';

/** The Explorers stills a spec stands on, beside every Rescue Team painting. */
const EXPLORERS_STILLS = [
    'feature/zone/eos/d01p11a-png-878/frame0.png',
    'feature/zone/eos/g01p03a-png-878/frame0.png',
];

describe('zone paintings', () => {
    deriveFixture('paintings', async () => {
        const keys = [...MANIFEST.zones.slice(0, RESCUE_ZONE_COUNT).map(zone => zone.image), ...EXPLORERS_STILLS];
        const paintings = [];
        for (const key of keys) {
            const bytes = await readZoneArt(key);
            const image = decodePng(bytes, input => new Uint8Array(inflateSync(input)));
            const alpha = new Uint8Array(image.width * image.height);
            for (let p = 0; p < alpha.length; p++) alpha[p] = image.data[p * 4 + 3]!;
            paintings.push({ key, width: image.width, height: image.height, bitDepth: bytes[24], colorType: bytes[25], alpha: encodeRuns(alpha) });
        }
        return { paintings };
    });

    it('every pinned file is the bytes its pin names', async () => {
        // Every mismatch at once: an audit that stops at the first one hides the rest.
        const failures: string[] = [];
        for (const key of ZONE_ART_KEYS) {
            try {
                await readZoneArt(key);
            } catch (error) {
                failures.push(error instanceof Error ? error.message : String(error));
            }
        }
        expect(failures).toEqual([]);
        expect(ZONE_ART_KEYS.length).toBe(new Set([...MANIFEST.zones.map(zone => zone.image), ...ALLOWLIST.map(row => row.key)]).size);
    });

    it('the staged manifests, where a checkout still has them, are the fixture copies', () => {
        const explorers = localZoneArtPath('feature/zone/manifest.json');
        if (explorers) expect(JSON.parse(readFileSync(explorers, 'utf8'))).toEqual(MANIFEST);
        const rescue = join(APP_ROOT, 'docs/reference/zone-paintings/staging/feature/zone/manifest.json');
        try {
            expect((JSON.parse(readFileSync(rescue, 'utf8')) as { zones: unknown[] }).zones).toEqual(MANIFEST.zones.slice(0, RESCUE_ZONE_COUNT));
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        const allowlist = join(APP_ROOT, 'docs/reference/explorers-backgrounds/upload-allowlist.json');
        try {
            expect(JSON.parse(readFileSync(allowlist, 'utf8'))).toEqual(ALLOWLIST);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
    });
});
