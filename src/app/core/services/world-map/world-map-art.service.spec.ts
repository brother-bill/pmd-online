import { TestBed } from '@angular/core/testing';
import { AssetService } from '../asset.service';
import { WorldMapArtService } from './world-map-art.service';
import {
    WORLD_MAP_ART,
    WORLD_MAP_EMBLEM_KEYS,
    worldMapEmblemPath,
} from '../../../shared/config/world-map.config';

/**
 * The map's art probes (doc 41 §9 W2): a file counts only once it has
 * DECODED, and `status` is what the overlay waits on before it draws
 * anything (owner, 2026-10-13).
 */

/** An Image whose load, error and decode the spec settles by hand. */
class FakeImage {
    static all: FakeImage[] = [];
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    src = '';
    private resolveDecode!: () => void;
    private readonly decoded = new Promise<void>(resolve => (this.resolveDecode = resolve));
    constructor() {
        FakeImage.all.push(this);
    }
    decode(): Promise<void> {
        return this.decoded;
    }
    /** The bytes arrived (onload) — and, unless held, decoded too. */
    load(decode = true): void {
        this.onload?.();
        if (decode) this.resolveDecode();
    }
    finishDecode(): void {
        this.resolveDecode();
    }
    fail(): void {
        this.onerror?.();
    }
}

const byPath = (path: string) => FakeImage.all.find(image => image.src === `cdn/${path}`)!;
const flush = () => new Promise<void>(resolve => setTimeout(resolve));

describe('WorldMapArtService', () => {
    let art: WorldMapArtService;

    beforeEach(() => {
        FakeImage.all = [];
        vi.stubGlobal('Image', FakeImage);
        TestBed.configureTestingModule({
            providers: [{ provide: AssetService, useValue: { getAssetUrl: (path: string) => `cdn/${path}` } }],
        });
        art = TestBed.inject(WorldMapArtService);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        TestBed.resetTestingModule();
    });

    it('is idle until asked, then loading — and asking twice probes once', () => {
        expect(art.status()).toBe('idle');
        art.ensureLoaded();
        art.ensureLoaded();
        expect(art.status()).toBe('loading');
        expect(FakeImage.all.map(image => image.src)).toEqual([
            `cdn/${WORLD_MAP_ART.backdrop}`,
            `cdn/${WORLD_MAP_ART.nodeFrame}`,
        ]);
    });

    it('reports a file only once it has decoded, not on load', async () => {
        art.ensureLoaded();
        byPath(WORLD_MAP_ART.backdrop).load(false);
        await flush();
        expect(art.url(WORLD_MAP_ART.backdrop)).toBeNull();
        expect(art.status()).toBe('loading');
        byPath(WORLD_MAP_ART.backdrop).finishDecode();
        await flush();
        expect(art.url(WORLD_MAP_ART.backdrop)).toBe(`cdn/${WORLD_MAP_ART.backdrop}`);
    });

    it('is ready once the backdrop, the frame and every emblem have settled', async () => {
        art.ensureLoaded();
        byPath(WORLD_MAP_ART.backdrop).load();
        byPath(WORLD_MAP_ART.nodeFrame).load();
        await flush();
        // The frame's riders are asked for now, and the reveal waits on them.
        expect(art.status()).toBe('loading');
        const [first, ...rest] = WORLD_MAP_EMBLEM_KEYS;
        // One emblem missing keeps its placeholder disc; it is not "missing".
        byPath(worldMapEmblemPath(first)).fail();
        for (const key of rest) byPath(worldMapEmblemPath(key)).load();
        await flush();
        expect(art.status()).toBe('ready');
        // The optional strips and the flag are not waited on.
        expect(art.url(WORLD_MAP_ART.sea)).toBeNull();
        expect(art.snapshot()[worldMapEmblemPath(first)]).toBeNull();
        expect(art.snapshot()[worldMapEmblemPath(rest[0])]).toBe(`cdn/${worldMapEmblemPath(rest[0])}`);
    });

    it('is missing as soon as the backdrop fails — the placeholder is the map', () => {
        art.ensureLoaded();
        byPath(WORLD_MAP_ART.backdrop).fail();
        expect(art.status()).toBe('missing');
    });

    it('settles on the placeholder where there is no DOM image at all', () => {
        vi.stubGlobal('Image', undefined);
        art.ensureLoaded();
        expect(art.status()).toBe('missing');
    });
});
