import { afterEach, describe, expect, it, vi } from 'vitest';
import { HubWorldScene } from './hub-world.scene';
import { SQUARE_LAYOUT, SQUARE_V2_LAYOUT } from './square-layout';
import type { SquareLayout } from './square-layout';
import { FIXTURE_CLOUD_SHADOW_KEY, SQUARE_CLOUD_SHADOW_KEY, SquareDecorLayer } from './square-decor-layer';
import type { SquareDecorMountOptions, SquareDecorReport } from './square-decor-layer';
import { parseSquareDecorManifest } from './square-decor';
import type { SquareDecorManifest } from './square-decor';
import { FIXTURE_PLACEMENTS, squareDecorFixture } from './square-decor-fixture';
import type { CanvasFactory } from '../../../shared/lib/lighting/lighting-textures';

/**
 * The square's half of the decor pass (owner 2026-10-20): it runs on the
 * native-density repaint ONLY, it is a no-op until the operator publishes
 * the manifest, and a visit that moved on never gets it. What the layer
 * itself stands up is `square-decor-layer.spec.ts`.
 */

interface SceneDouble {
    layout: SquareLayout;
    hubVisitId: number;
    decor?: SquareDecorLayer;
    createDecor(): Promise<void>;
    decorReport(): SquareDecorReport | null;
    mountDecorFixture(): Promise<SquareDecorReport | null>;
    resetVisitState(): void;
}

const MANIFEST: SquareDecorManifest = parseSquareDecorManifest({
    cell: 24,
    sprites: [{ id: 'flower-red', sheet: 'feature/hub-world/decor/flower-red.png', frame: [24, 24], frames: 6, fps: 4, layer: 'below' }],
    placements: [{ id: 'flower-red', x: 612, y: 500 }],
}).manifest!;

const REPORT: SquareDecorReport = { placements: [], lamps: [], cloud: null };

function fakeLayer() {
    const destroy = vi.fn();
    return { layer: { destroy, report: () => REPORT } as unknown as SquareDecorLayer, destroy };
}

function scene(opts: { layout: SquareLayout; manifest: SquareDecorManifest | null; cloudUrl?: string | null }) {
    const manifest = vi.fn(async () => opts.manifest);
    const markCloudMissing = vi.fn();
    const double = Object.assign(Object.create(HubWorldScene.prototype) as SceneDouble, {
        layout: opts.layout,
        hubVisitId: 1,
        scene: { isActive: () => true },
        map: { widthPx: 1416, heightPx: 1056 },
        squareDecor: {
            manifest,
            url: (path: string) => `https://cdn.test/${path}`,
            cloudShadowUrl: () => opts.cloudUrl === undefined ? 'https://cdn.test/cloud.png' : opts.cloudUrl,
            markCloudMissing,
        },
        outdoorLightingFrame: () => ({ emissiveStrength: 0, nightStrength: 0 }),
        registerLightingArt: vi.fn(),
        // resetVisitState's other fields.
        townsfolkLooks: new Map(),
        roads: new Map(),
        stations: [],
    });
    const { layer, destroy } = fakeLayer();
    const mount = vi.spyOn(SquareDecorLayer, 'mount').mockResolvedValue(layer);
    return { double, manifest, mount, destroy, markCloudMissing };
}

afterEach(() => vi.restoreAllMocks());

describe('HubWorldScene: the decor pass is the repaint\'s', () => {
    it('on the shipped 5327.png square nothing is asked for and nothing mounts', async () => {
        const { double, manifest, mount } = scene({ layout: SQUARE_LAYOUT, manifest: MANIFEST });
        await double.createDecor();
        expect(manifest).not.toHaveBeenCalled();
        expect(mount).not.toHaveBeenCalled();
        expect(double.decorReport()).toBeNull();
    });

    it('on the repaint with no manifest on the CDN (every square until the operator publishes one): a no-op', async () => {
        const { double, manifest, mount } = scene({ layout: SQUARE_V2_LAYOUT, manifest: null });
        await double.createDecor();
        expect(manifest).toHaveBeenCalledOnce();
        expect(mount).not.toHaveBeenCalled();
        expect(double.decorReport()).toBeNull();
    });

    it('on the repaint with a manifest: mounted in native px over the whole painting, with its cloud', async () => {
        const { double, mount, markCloudMissing } = scene({ layout: SQUARE_V2_LAYOUT, manifest: MANIFEST });
        await double.createDecor();
        expect(mount).toHaveBeenCalledOnce();
        const opts = mount.mock.calls[0][1] as SquareDecorMountOptions;
        expect(opts).toMatchObject({
            manifest: MANIFEST,
            layoutScale: 1.5,
            worldWidth: 1416,
            worldHeight: 1056,
            cloudShadow: { key: SQUARE_CLOUD_SHADOW_KEY, url: 'https://cdn.test/cloud.png' },
        });
        expect(opts.url('feature/x.png')).toBe('https://cdn.test/feature/x.png');
        opts.onCloudMissing?.();
        expect(markCloudMissing).toHaveBeenCalledOnce();
        expect(double.decorReport()).toBe(REPORT);
    });

    it('a cloud known missing this session is not asked for', async () => {
        const { double, mount } = scene({ layout: SQUARE_V2_LAYOUT, manifest: MANIFEST, cloudUrl: null });
        await double.createDecor();
        expect((mount.mock.calls[0][1] as SquareDecorMountOptions).cloudShadow).toBeNull();
    });

    it('a visit that moved on while the manifest was out gets no decor', async () => {
        const { double, manifest, mount } = scene({ layout: SQUARE_V2_LAYOUT, manifest: MANIFEST });
        manifest.mockImplementation(async () => {
            double.hubVisitId++;
            return MANIFEST;
        });
        await double.createDecor();
        expect(mount).not.toHaveBeenCalled();
    });

    it('the visit check the layer is handed is this visit\'s', async () => {
        const { double, mount } = scene({ layout: SQUARE_V2_LAYOUT, manifest: MANIFEST });
        await double.createDecor();
        const opts = mount.mock.calls[0][1] as SquareDecorMountOptions;
        expect(opts.current()).toBe(true);
        double.hubVisitId++;
        expect(opts.current()).toBe(false);
    });

    it('the next visit takes the decor down', async () => {
        const { double, destroy } = scene({ layout: SQUARE_V2_LAYOUT, manifest: MANIFEST });
        await double.createDecor();
        double.resetVisitState();
        expect(destroy).toHaveBeenCalledOnce();
        expect(double.decorReport()).toBeNull();
    });
});

/** Enough of a 2D canvas for the fixture's strips; `toDataURL` names the size. */
const fakeCanvas: CanvasFactory = (width, height) => {
    const ctx = {
        fillStyle: '',
        fillRect: vi.fn(),
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: vi.fn(),
    };
    return { width, height, getContext: () => ctx, toDataURL: () => `data:image/png;base64,${width}x${height}` } as unknown as HTMLCanvasElement;
};

describe('the test API fixture (`__pmdTestApi.squareDecorFixture`)', () => {
    it('is two placements, a lamp post and a flower, with sheets as data: URLs and a cloud', () => {
        const fixture = squareDecorFixture(fakeCanvas);
        expect(fixture.manifest.placements).toEqual(FIXTURE_PLACEMENTS);
        expect(fixture.manifest.sprites.map(sprite => [sprite.id, sprite.sheet])).toEqual([
            ['fixture-lamp-post', 'data:image/png;base64,32x40'],
            ['fixture-flower', 'data:image/png;base64,64x16'],
        ]);
        // The lamp is a lamp by its id, so the fixture exercises the glow too.
        expect(fixture.manifest.sprites[0].glow).toBeDefined();
        expect(fixture.manifest.sprites[1].glow).toBeUndefined();
        expect(fixture.cloudShadowUrl).toBe('data:image/png;base64,128x128');
    });

    it('mounts on whichever painting is up, under its own cloud key, and replaces this visit\'s decor', async () => {
        const create = document.createElement.bind(document);
        vi.spyOn(document, 'createElement').mockImplementation((tag, options) =>
            tag === 'canvas' ? fakeCanvas(8, 8) : create(tag, options));
        const { double, mount, destroy } = scene({ layout: SQUARE_LAYOUT, manifest: null });
        double.decor = fakeLayer().layer;
        const previous = double.decor;
        await expect(double.mountDecorFixture()).resolves.toBe(REPORT);
        const opts = mount.mock.calls[0][1] as SquareDecorMountOptions;
        expect(opts.layoutScale).toBe(1);
        expect(opts.manifest.placements).toHaveLength(2);
        expect(opts.cloudShadow?.key).toBe(FIXTURE_CLOUD_SHADOW_KEY);
        expect(opts.onCloudMissing).toBeUndefined();
        expect((previous.destroy as ReturnType<typeof vi.fn>)).toHaveBeenCalledOnce();
        expect(destroy).not.toHaveBeenCalled();
    });
});
