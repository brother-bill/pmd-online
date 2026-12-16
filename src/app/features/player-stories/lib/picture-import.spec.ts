import { BALANCE } from '../../../shared/config/balance.config';
import {
    KEPT_PNG_CHUNKS,
    fitPicture,
    importPicture,
    inspectPicture,
    pngChunkTypes,
    sniffPicture,
    stripPngMetadata,
    type DecodedPicture,
    type PictureCodec,
} from './picture-import';
import {
    EXIF_GPS,
    bytesOf,
    concat,
    gifFile,
    ihdr,
    indexOfBytes,
    jpegComment,
    jpegFile,
    pngChunk,
    pngFile,
    webpFile,
    zipDirectoryEnd,
    zipFile,
} from './picture-import.testing';

/**
 * PS-11's acceptance (doc 90 §6, §11): SVG, oversized, wrong-magic and
 * polyglot files refused; EXIF absent after re-encode. The importer's own
 * checks run here on files built byte by byte; the browser's decoder and
 * encoder are a recording stand-in (jsdom has neither), which is handed
 * what the importer would hand the browser and answers as a hostile
 * encoder might, with metadata chunks of its own.
 */

interface CodecLog {
    readonly decoded: { type: string; bytes: number }[];
    readonly drawn: { width: number; height: number; smooth: boolean }[];
    closed: number;
}

/**
 * A codec that decodes anything to `size` and writes a PNG of the size it
 * is asked for, carrying an eXIf chunk and a text chunk with the GPS line,
 * as a careless encoder would.
 */
function recordingCodec(size: { width: number; height: number }, opts: { fail?: 'decode' | 'encode'; wrongSize?: boolean } = {}): { codec: PictureCodec; log: CodecLog } {
    const log: CodecLog = { decoded: [], drawn: [], closed: 0 };
    const codec: PictureCodec = {
        async decode(blob) {
            log.decoded.push({ type: blob.type, bytes: blob.size });
            if (opts.fail === 'decode') return null;
            const decoded: DecodedPicture = {
                ...size,
                async toPng(width, height, smooth) {
                    log.drawn.push({ width, height, smooth });
                    if (opts.fail === 'encode') return null;
                    return pngFile(opts.wrongSize ? width + 1 : width, height, [
                        pngChunk('eXIf', concat(bytesOf('MM\0*'), bytesOf(EXIF_GPS))),
                        pngChunk('tEXt', `Comment\0${EXIF_GPS}`),
                        pngChunk('iTXt', `XML:com.adobe.xmp\0\0\0\0\0${EXIF_GPS}`),
                        pngChunk('tIME', new Uint8Array(7)),
                        pngChunk('pHYs', new Uint8Array(9)),
                        pngChunk('sRGB', new Uint8Array([0])),
                    ]);
                },
                close() {
                    log.closed += 1;
                },
            };
            return decoded;
        },
    };
    return { codec, log };
}

function file(bytes: Uint8Array, type = 'image/png'): Blob {
    return new Blob([bytes as Uint8Array<ArrayBuffer>], { type });
}

describe('picture-import: sniffing the type from the bytes', () => {
    it('knows the four raster types by their magic, whatever the file claims', () => {
        expect(sniffPicture(pngFile(4, 4))).toBe('png');
        expect(sniffPicture(jpegFile(4, 4))).toBe('jpeg');
        expect(sniffPicture(gifFile(4, 4))).toBe('gif');
        expect(sniffPicture(webpFile(4, 4))).toBe('webp');
    });

    it('names SVG, bare or after a byte-order mark, white space and an XML prolog', () => {
        expect(sniffPicture(bytesOf('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe('svg');
        expect(sniffPicture(bytesOf('﻿ \n<?xml version="1.0"?>\n<!-- a drawing -->\n<SVG onload="alert(1)"></SVG>'))).toBe('svg');
    });

    it('knows nothing else: text, a bitmap, HTML, an empty file', () => {
        expect(sniffPicture(bytesOf('hello'))).toBeNull();
        expect(sniffPicture(concat(bytesOf('BM'), new Uint8Array(60)))).toBeNull();
        expect(sniffPicture(bytesOf('<html><body>hi</body></html>'))).toBeNull();
        expect(sniffPicture(new Uint8Array(0))).toBeNull();
    });
});

describe('picture-import: reading a file as its type claims', () => {
    it('reads each type\'s size from its own header', () => {
        expect(inspectPicture(pngFile(300, 200))).toEqual({ ok: true, kind: 'png', width: 300, height: 200 });
        expect(inspectPicture(jpegFile(4032, 3024))).toEqual({ ok: true, kind: 'jpeg', width: 4032, height: 3024 });
        expect(inspectPicture(gifFile(48, 32))).toEqual({ ok: true, kind: 'gif', width: 48, height: 32 });
        expect(inspectPicture(webpFile(640, 360))).toEqual({ ok: true, kind: 'webp', width: 640, height: 360 });
    });

    it('refuses SVG by name and a wrong magic as not a picture', () => {
        expect(inspectPicture(bytesOf('<svg/>'))).toEqual({ ok: false, reason: 'svg' });
        expect(inspectPicture(bytesOf('PNG? no.'))).toEqual({ ok: false, reason: 'notAPicture' });
        // The PNG signature with one byte wrong is not a PNG.
        const nearly = pngFile(4, 4);
        nearly[1] = 0x51;
        expect(inspectPicture(nearly)).toEqual({ ok: false, reason: 'notAPicture' });
    });

    it('refuses a file cut short, or one whose structure breaks, as damaged', () => {
        const png = pngFile(4, 4);
        expect(inspectPicture(png.subarray(0, png.length - 6))).toEqual({ ok: false, reason: 'damaged' });
        expect(inspectPicture(concat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IDAT'), pngChunk('IEND')))).toEqual({ ok: false, reason: 'damaged' });
        expect(inspectPicture(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toEqual({ ok: false, reason: 'damaged' });
        const gif = gifFile(4, 4);
        expect(inspectPicture(gif.subarray(0, gif.length - 1))).toEqual({ ok: false, reason: 'damaged' });
        const webp = webpFile(4, 4);
        expect(inspectPicture(webp.subarray(0, webp.length - 2))).toEqual({ ok: false, reason: 'damaged' });
    });

    it('refuses a header that claims more pixels than a tab can decode', () => {
        expect(inspectPicture(pngFile(30_000, 30_000))).toEqual({ ok: false, reason: 'tooManyPixels' });
        expect(inspectPicture(jpegFile(8064, 6048)).ok).toBe(true);
        expect(8064 * 6048).toBeLessThan(BALANCE.playerStories.pictureDecodePixels);
    });

    describe('a polyglot, a file that is two things at once, is refused', () => {
        const page = bytesOf('<html><script>alert(document.cookie)</script></html>');
        it.each([
            ['a page after a PNG\'s IEND', concat(pngFile(4, 4), page)],
            ['script in a PNG text chunk', pngFile(4, 4, [pngChunk('tEXt', 'Comment\0<script src=//x.test/a.js></script>')])],
            ['a PDF header in a PNG\'s first kilobyte', pngFile(4, 4, [pngChunk('tEXt', 'Comment\0%PDF-1.7')])],
            ['a ZIP after a GIF\'s trailer (a GIFAR)', gifFile(4, 4, zipFile())],
            ['a ZIP closing a JPEG', jpegFile(4, 4, { trailer: zipFile() })],
            ['an SVG in a JPEG comment', jpegFile(4, 4, { extra: [jpegComment('<svg onload=alert(1)>')] })],
            ['a page after a JPEG\'s end', jpegFile(4, 4, { trailer: page })],
            ['bytes after a WebP\'s RIFF', webpFile(4, 4, page)],
            ['bytes after a GIF\'s trailer', gifFile(4, 4, bytesOf('trailing'))],
        ])('%s', (_name, bytes) => {
            expect(inspectPicture(bytes)).toEqual({ ok: false, reason: 'polyglot' });
        });

        it('but not a phone\'s own trailer after a JPEG\'s end, nor picture bytes that happen to spell a ZIP signature', () => {
            // A Samsung trailer, or a motion photo's video, follows the picture's EOI.
            expect(inspectPicture(jpegFile(4, 4, { trailer: concat(bytesOf('\0\0\0\x18ftypmp42'), new Uint8Array(40)) })).ok).toBe(true);
            // PK\x05\x06 inside the pixels, not closing the file, is not a ZIP's directory.
            expect(inspectPicture(pngFile(4, 4, [], concat(zipDirectoryEnd(), new Uint8Array(30)))).ok).toBe(true);
            // XMP metadata is markup of its own kind, not a page.
            expect(inspectPicture(pngFile(4, 4, [pngChunk('iTXt', 'XML:com.adobe.xmp\0\0\0\0\0<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF/></x:xmpmeta>')])).ok).toBe(true);
        });
    });
});

describe('picture-import: the size it is drawn at', () => {
    it('scales pixel art at or below the stage up by a whole factor, nearest-neighbor', () => {
        expect(fitPicture(320, 180)).toEqual({ width: 640, height: 360, smooth: false });
        expect(fitPicture(100, 100)).toEqual({ width: 300, height: 300, smooth: false });
        expect(fitPicture(1, 1)).toEqual({ width: 360, height: 360, smooth: false });
    });

    it('keeps a picture between the stage and the limit at its own size', () => {
        expect(fitPicture(500, 300)).toEqual({ width: 500, height: 300, smooth: false });
        expect(fitPicture(640, 360)).toEqual({ width: 640, height: 360, smooth: false });
    });

    it('scales a larger one down to fit, smoothed, its shape kept', () => {
        expect(fitPicture(4032, 3024)).toEqual({ width: 480, height: 360, smooth: true });
        expect(fitPicture(1920, 1080)).toEqual({ width: 640, height: 360, smooth: true });
        expect(fitPicture(3000, 10)).toEqual({ width: 640, height: 2, smooth: true });
    });
});

describe('picture-import: what a stored PNG may hold', () => {
    it('keeps only the chunks a picture needs, dropping every metadata chunk', () => {
        const png = pngFile(8, 8, [
            pngChunk('PLTE', new Uint8Array(6)),
            pngChunk('tRNS', new Uint8Array(2)),
            pngChunk('eXIf', bytesOf(EXIF_GPS)),
            pngChunk('tEXt', `GPS\0${EXIF_GPS}`),
            pngChunk('zTXt', 'Raw\0\0x'),
            pngChunk('iCCP', 'icc\0\0x'),
        ]);
        const stripped = stripPngMetadata(png)!;
        expect(pngChunkTypes(stripped)).toEqual(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
        expect(indexOfBytes(stripped, bytesOf('GPSLatitude'))).toBe(-1);
        expect(pngChunkTypes(stripped).every(type => KEPT_PNG_CHUNKS.has(type))).toBe(true);
        expect(stripPngMetadata(bytesOf('not a png'))).toBeNull();
    });
});

describe('picture-import: importPicture', () => {
    it('refuses a file over 4 MiB from its size, before reading a byte of it', async () => {
        const arrayBuffer = vi.fn();
        const huge = { size: BALANCE.playerStories.pictureFileBytes + 1, type: 'image/png', arrayBuffer } as unknown as Blob;
        const { codec, log } = recordingCodec({ width: 4, height: 4 });
        expect(await importPicture(huge, codec)).toEqual({ ok: false, reason: 'tooLarge' });
        expect(arrayBuffer).not.toHaveBeenCalled();
        expect(log.decoded).toEqual([]);
        // Exactly at the limit is read.
        const atLimit = concat(pngFile(4, 4));
        expect((await importPicture(file(atLimit), codec)).ok).toBe(true);
    });

    it.each([
        ['an SVG, even named and typed as a PNG', bytesOf('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'svg'],
        ['text with a picture\'s type', bytesOf('just text'), 'notAPicture'],
        ['an empty file', new Uint8Array(0), 'empty'],
        ['a polyglot', concat(pngFile(4, 4), bytesOf('<html>')), 'polyglot'],
    ] as const)('refuses %s and never decodes it', async (_name, bytes, reason) => {
        const { codec, log } = recordingCodec({ width: 4, height: 4 });
        expect(await importPicture(file(bytes, 'image/png'), codec)).toEqual({ ok: false, reason });
        expect(log.decoded).toEqual([]);
    });

    it('hands the decoder a Blob typed by the bytes, not by the file\'s claim', async () => {
        const { codec, log } = recordingCodec({ width: 4032, height: 3024 });
        const photo = jpegFile(4032, 3024);
        const imported = await importPicture(file(photo, 'image/png'), codec);
        expect(imported).toMatchObject({ ok: true, kind: 'jpeg', width: 480, height: 360 });
        expect(log.decoded).toEqual([{ type: 'image/jpeg', bytes: photo.length }]);
        expect(log.drawn).toEqual([{ width: 480, height: 360, smooth: true }]);
        expect(log.closed).toBe(1);
    });

    it('keeps no EXIF: neither the photo\'s own nor an encoder\'s metadata survives the re-encode', async () => {
        const photo = jpegFile(1024, 768);
        // The photo carries its GPS position…
        expect(indexOfBytes(photo, bytesOf(EXIF_GPS))).toBeGreaterThan(0);
        const { codec } = recordingCodec({ width: 1024, height: 768 });
        const imported = await importPicture(file(photo, 'image/jpeg'), codec);
        if (!imported.ok) throw new Error(`refused: ${imported.reason}`);
        // …and what is kept is a PNG of the fitted size with none of it.
        expect(pngChunkTypes(imported.png)).toEqual(['IHDR', 'sRGB', 'IDAT', 'IEND']);
        expect(indexOfBytes(imported.png, bytesOf('GPS'))).toBe(-1);
        expect(indexOfBytes(imported.png, bytesOf('Exif'))).toBe(-1);
        expect(indexOfBytes(imported.png, bytesOf('eXIf'))).toBe(-1);
        expect([imported.width, imported.height]).toEqual([480, 360]);
    });

    it('scales pixel art up crisp, and takes a GIF and a WebP', async () => {
        const gif = recordingCodec({ width: 160, height: 90 });
        expect(await importPicture(file(gifFile(160, 90), 'image/gif'), gif.codec)).toMatchObject({ ok: true, kind: 'gif', width: 640, height: 360 });
        expect(gif.log.drawn).toEqual([{ width: 640, height: 360, smooth: false }]);
        const webp = recordingCodec({ width: 640, height: 360 });
        expect(await importPicture(file(webpFile(640, 360), 'image/webp'), webp.codec)).toMatchObject({ ok: true, kind: 'webp', width: 640, height: 360 });
    });

    it('calls a picture the browser cannot decode or encode, or encodes at the wrong size, undecodable', async () => {
        for (const opts of [{ fail: 'decode' as const }, { fail: 'encode' as const }, { wrongSize: true }]) {
            const { codec, log } = recordingCodec({ width: 4, height: 4 }, opts);
            expect(await importPicture(file(pngFile(4, 4)), codec)).toEqual({ ok: false, reason: 'undecodable' });
            expect(log.closed).toBe(opts.fail === 'decode' ? 0 : 1);
        }
        const throwing: PictureCodec = { decode: () => Promise.reject(new Error('EncodingError')) };
        expect(await importPicture(file(pngFile(4, 4)), throwing)).toEqual({ ok: false, reason: 'undecodable' });
    });

    it('gives up on a decode that never answers', async () => {
        vi.useFakeTimers();
        try {
            const hanging: PictureCodec = { decode: () => new Promise(() => undefined) };
            // Read through `arrayBuffer`, as a browser's Blob is: jsdom's FileReader waits on the faked clock.
            const png = pngFile(4, 4);
            const blob = { size: png.length, type: 'image/png', arrayBuffer: async () => png.buffer } as unknown as Blob;
            const imported = importPicture(blob, hanging);
            await vi.advanceTimersByTimeAsync(BALANCE.playerStories.pictureReencodeMs);
            expect(await imported).toEqual({ ok: false, reason: 'undecodable' });
        } finally {
            vi.useRealTimers();
        }
    });

    it('builds its files right: each fixture is the structure it claims', () => {
        // A guard on the fixtures, so a refusal above is the importer's, not a broken file's.
        expect(pngChunkTypes(pngFile(4, 4, [ihdr(1, 1)]))).toEqual(['IHDR', 'IHDR', 'IDAT', 'IEND']);
    });
});
