import { TestBed } from '@angular/core/testing';
import { AssetService } from '../../../core/services/asset.service';
import { WorldMapArtService } from './world-map-art.service';
import {
    WORLD_MAP_ART,
    WORLD_MAP_EMBLEM_KEYS,
    WORLD_MAP_MARKER,
    WORLD_MAP_STRIPS,
} from '../../../shared/config/town/world-map.config';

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

    it('is ready once the backdrop and the frame have settled; emblems are inline icons, never fetched', async () => {
        art.ensureLoaded();
        byPath(WORLD_MAP_ART.backdrop).load();
        expect(art.status()).toBe('loading');
        byPath(WORLD_MAP_ART.nodeFrame).load();
        await flush();
        expect(art.status()).toBe('ready');
        // The optional strips are not waited on.
        expect(art.url(WORLD_MAP_STRIPS.sea.file)).toBeNull();
        // No emblem PNG is asked for (doc 69 R4: the region icons replaced them).
        for (const key of WORLD_MAP_EMBLEM_KEYS) {
            expect(Object.keys(art.snapshot()).some(path => path.includes(`/emblem/${key}`))).toBe(false);
        }
    });

    it('never asks for a strip or a party marker that is not shipped, even once the backdrop has loaded', async () => {
        art.ensureLoaded();
        byPath(WORLD_MAP_ART.backdrop).load();
        byPath(WORLD_MAP_ART.nodeFrame).load();
        await flush();
        // 2026-11-28: the unmade strips (and the party marker) 404'd on every open.
        const strips = [...Object.values(WORLD_MAP_STRIPS), WORLD_MAP_MARKER];
        const asked = FakeImage.all.map(image => image.src);
        for (const strip of strips) expect(asked.includes(`cdn/${strip.file}`)).toBe(strip.shipped);
        expect(asked).toHaveLength(2 + strips.filter(strip => strip.shipped).length);
    });

    it('asks for a shipped marker only after the backdrop, and is ready without waiting on it', async () => {
        const row = WORLD_MAP_MARKER as { shipped: boolean };
        const was = row.shipped;
        row.shipped = true;
        try {
            art.ensureLoaded();
            expect(byPath(WORLD_MAP_MARKER.file)).toBeUndefined();
            byPath(WORLD_MAP_ART.backdrop).load();
            byPath(WORLD_MAP_ART.nodeFrame).load();
            await flush();
            expect(byPath(WORLD_MAP_MARKER.file)).toBeDefined();
            expect(WORLD_MAP_MARKER.file in art.snapshot()).toBe(false);
            expect(art.status()).toBe('ready');
        } finally {
            row.shipped = was;
        }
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
