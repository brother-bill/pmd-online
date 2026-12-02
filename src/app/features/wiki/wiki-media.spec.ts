import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cwd } from 'node:process';
import { WIKI_SECTIONS } from './wiki.content';
import { WIKI_MEDIA, WIKI_MEDIA_MAX, WIKI_MEDIA_MAX_BYTES, wikiMediaLoop, wikiMediaStill, type WikiMedia } from './wiki-media';

const PUBLIC = join(cwd(), 'public');
const PACKS = ['en', 'es', 'ja'] as const;

interface WebpFacts { width: number; height: number; animated: boolean }

/** A WebP's canvas size and whether it is animated, read off its RIFF header. */
function readWebp(bytes: Uint8Array): WebpFacts {
    const text = (at: number, n: number) => String.fromCharCode(...bytes.subarray(at, at + n));
    if (text(0, 4) !== 'RIFF' || text(8, 4) !== 'WEBP') throw new Error('not a WebP');
    const chunk = text(12, 4);
    const u24 = (at: number) => bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
    if (chunk === 'VP8X') {
        return { width: u24(24) + 1, height: u24(27) + 1, animated: (bytes[20] & 0x02) !== 0 };
    }
    if (chunk === 'VP8 ') {
        return { width: (bytes[26] | (bytes[27] << 8)) & 0x3fff, height: (bytes[28] | (bytes[29] << 8)) & 0x3fff, animated: false };
    }
    if (chunk === 'VP8L') {
        const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
        return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, animated: false };
    }
    throw new Error(`unknown WebP chunk ${chunk}`);
}

function filesOf(media: WikiMedia): string[] {
    return [wikiMediaStill(media), wikiMediaLoop(media)].filter((path): path is string => path !== null);
}

function packString(pack: unknown, key: string): unknown {
    return key.split('.').reduce<unknown>((at, part) => (at && typeof at === 'object' ? (at as Record<string, unknown>)[part] : undefined), pack);
}

describe('wiki pictures', () => {
    const rows = Object.values(WIKI_MEDIA);

    it('names each picture by its own id, and keeps to the cap on how many', () => {
        for (const [id, row] of Object.entries(WIKI_MEDIA)) expect(row.id).toBe(id);
        expect(rows.length).toBeLessThanOrEqual(WIKI_MEDIA_MAX);
    });

    it('ships every file a row names, at the size the page reserves and under the byte cap', () => {
        for (const row of rows) {
            for (const path of filesOf(row)) {
                const file = join(PUBLIC, path);
                expect(existsSync(file), path).toBe(true);
                const bytes = readFileSync(file);
                expect(bytes.length, path).toBeLessThanOrEqual(WIKI_MEDIA_MAX_BYTES);
                const facts = readWebp(bytes);
                expect({ width: facts.width, height: facts.height }, path).toEqual({ width: row.width, height: row.height });
                // The still is also a loop's poster: it must hold still.
                expect(facts.animated, path).toBe(path === wikiMediaLoop(row));
            }
        }
    });

    it('ships no file that no row names', () => {
        const named = new Set(rows.flatMap(filesOf).map(path => path.split('/').pop()));
        for (const file of readdirSync(join(PUBLIC, 'wiki-media'))) expect(named.has(file), file).toBe(true);
    });

    it('gives every picture alt text in English, Spanish and Japanese', () => {
        for (const lang of PACKS) {
            const pack: unknown = JSON.parse(readFileSync(join(PUBLIC, 'i18n', `${lang}.json`), 'utf-8'));
            for (const row of rows) {
                const alt = packString(pack, row.altKey);
                expect(typeof alt, `${lang} ${row.altKey}`).toBe('string');
                expect((alt as string).trim().length, `${lang} ${row.altKey}`).toBeGreaterThan(20);
            }
        }
    });

    it('shows every picture on the page, once', () => {
        const shown = WIKI_SECTIONS.flatMap(s => s.topics.flatMap(t => (t.figure?.kind === 'capture' ? [t.figure.media] : [])));
        expect([...shown].sort()).toEqual(rows.map(row => row.id).sort());
    });
});

describe('readWebp', () => {
    const riff = (chunk: string, body: number[]): Uint8Array =>
        Uint8Array.from([...'RIFF'].map(c => c.charCodeAt(0)).concat([0, 0, 0, 0], [...`WEBP${chunk}`].map(c => c.charCodeAt(0)), [0, 0, 0, 0], body));

    it('reads an extended (VP8X) header and its animation flag', () => {
        // flags 0x02 (animation), 3 reserved bytes, width-1 = 959, height-1 = 539.
        expect(readWebp(riff('VP8X', [0x02, 0, 0, 0, 0xbf, 0x03, 0, 0x1b, 0x02, 0]))).toEqual({ width: 960, height: 540, animated: true });
    });

    it('reads a lossy (VP8) header', () => {
        // frame tag (3 bytes), start code 9d 01 2a, then 14-bit width and height.
        expect(readWebp(riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 0xc0, 0x03, 0x1c, 0x02]))).toEqual({ width: 960, height: 540, animated: false });
    });
});
