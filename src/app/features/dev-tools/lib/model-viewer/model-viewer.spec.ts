import { describe, expect, it, vi } from 'vitest';

import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import { MODEL_IDS, MODEL_REGISTRY, ROOM_MODEL_FURNITURE } from '../../../../shared/config/model-registry';
import { MODEL_VIEWER } from '../../config/model-viewer.config';
import {
    MODEL_VIEWER_KINDS,
    checkingTierProbes,
    filterModelViewerEntries,
    formatBytes,
    manifestTierBytes,
    modelRowNumbers,
    modelViewerEntries,
    modelViewerFrame,
    modelViewerKind,
    needsTierProbe,
    probeModelFile,
    type ModelViewerFootprint,
} from './model-viewer';

/**
 * The model viewer's list: every registry id once, by kind, built from the
 * two tables alone. The "no request on open" half is the dialog spec's
 * (no stage, no fetch) and `model-viewer-chunk.spec.ts` (no three.js in
 * the dialog's static imports).
 */
describe('modelViewerEntries', () => {
    const entries = modelViewerEntries();

    it('lists every MODEL_REGISTRY id exactly once', () => {
        expect(entries.map(entry => entry.id).sort()).toEqual([...MODEL_IDS].sort());
        expect(new Set(entries.map(entry => entry.id)).size).toBe(MODEL_IDS.length);
    });

    it('is grouped in kind order, and every kind has rows', () => {
        const order = entries.map(entry => MODEL_VIEWER_KINDS.indexOf(entry.kind));
        expect(order).toEqual([...order].sort((a, b) => a - b));
        for (const kind of MODEL_VIEWER_KINDS) expect(entries.some(entry => entry.kind === kind), kind).toBe(true);
    });

    it('puts each family where its id helper says', () => {
        expect(modelViewerKind('house_tent_mudkip')).toBe('house');
        expect(modelViewerKind('flower_rose_bloom')).toBe('flower');
        expect(modelViewerKind('crop_reviver_bud')).toBe('crop');
        expect(modelViewerKind('pickup_wood')).toBe('pickup');
        expect(modelViewerKind('scenery_boulder')).toBe('scenery');
        expect(modelViewerKind('forest-tree')).toBe('scenery');
        expect(modelViewerKind('lake_jetty')).toBe('lake');
        expect(modelViewerKind('lake_reeds_b')).toBe('lake');
        expect(modelViewerKind('sign_crossroads')).toBe('sign');
        expect(modelViewerKind('mission_board')).toBe('sign');
        expect(modelViewerKind('bench')).toBe('furniture-yard');
        expect(modelViewerKind('bookshelf')).toBe('furniture-room');
    });

    it('carries the furniture row for a furniture id, and none otherwise', () => {
        for (const entry of entries) {
            const isFurniture = Object.prototype.hasOwnProperty.call(FURNITURE_REGISTRY, entry.id);
            expect(entry.furniture?.id ?? null, entry.id).toBe(isFurniture ? entry.id : null);
            if (entry.kind === 'furniture-room') expect(ROOM_MODEL_FURNITURE).toContain(entry.id);
            expect(entry.row).toBe(MODEL_REGISTRY[entry.id as keyof typeof MODEL_REGISTRY]);
        }
    });
});

describe('filterModelViewerEntries', () => {
    const entries = modelViewerEntries();

    it('keeps one kind, or all of them', () => {
        const flowers = filterModelViewerEntries(entries, 'flower', '');
        expect(flowers.length).toBeGreaterThan(0);
        expect(flowers.every(entry => entry.kind === 'flower')).toBe(true);
        expect(filterModelViewerEntries(entries, 'all', '')).toHaveLength(entries.length);
    });

    it('matches every word of the query in the id or the name, case folded', () => {
        expect(filterModelViewerEntries(entries, 'all', 'ROSE bloom').map(entry => entry.id)).toEqual(['flower_rose_bloom']);
        const byName = filterModelViewerEntries(entries, 'all', 'bench', entry => entry.furniture?.label ?? '');
        expect(byName.map(entry => entry.id)).toContain('bench');
        expect(filterModelViewerEntries(entries, 'all', 'no-such-model-anywhere')).toEqual([]);
    });
});

describe('the numbers the viewer states', () => {
    it('gives back the size and base a shipped row was written with', () => {
        // `shipped('bench', 1.19, 0.289)`.
        expect(modelRowNumbers(MODEL_REGISTRY.bench)).toEqual({ size: 1.19, base: 0.289, lift: MODEL_REGISTRY.bench.yOffset });
    });

    it('reads a tier size off the manifest, null where it lists none', () => {
        const manifest = { models: { bench: { phone: 1000, desktop: 2048 } } };
        expect(manifestTierBytes(manifest, 'bench', 'desktop')).toBe(2048);
        expect(manifestTierBytes(manifest, 'bench', 'high')).toBeNull();
        expect(manifestTierBytes(null, 'bench', 'phone')).toBeNull();
    });

    it('formats bytes short', () => {
        expect(formatBytes(812)).toBe('812 B');
        expect(formatBytes(14_540)).toBe('14.2 KB');
        expect(formatBytes(1_551_892)).toBe('1.48 MB');
    });
});

describe('modelViewerFrame: the whole model in frame, any size', () => {
    const house: ModelViewerFootprint = { x: 0, reach: Math.hypot(1.5, 1.5), minY: 0, maxY: 3 };
    const pickup: ModelViewerFootprint = { x: 0, reach: 0.12, minY: 0, maxY: 0.1 };

    /** Points over the cylinder a footprint sweeps as the turntable turns. */
    function sweep(f: ModelViewerFootprint): { x: number; y: number; z: number }[] {
        const points: { x: number; y: number; z: number }[] = [];
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 16) {
            for (const y of [f.minY, f.maxY]) points.push({ x: f.x + f.reach * Math.cos(a), y, z: f.reach * Math.sin(a) });
        }
        return points;
    }

    /** Does every swept point sit inside the frame's sphere? */
    function holds(frame: ReturnType<typeof modelViewerFrame>, footprints: ModelViewerFootprint[]): boolean {
        return footprints.flatMap(sweep).every(p =>
            Math.hypot(p.x - frame.target.x, p.y - frame.target.y, p.z - frame.target.z) <= frame.radius + 1e-9);
    }

    /** The half-angle the sphere fills from the frame's distance. */
    const halfAngle = (frame: ReturnType<typeof modelViewerFrame>) => Math.asin(frame.radius / frame.distance);

    it('aims at the middle of a house and holds all of it, roof included, at every turn', () => {
        const frame = modelViewerFrame([house], 40, 16 / 9);
        expect(frame.target).toEqual({ x: 0, y: 1.5, z: 0 });
        expect(holds(frame, [house])).toBe(true);
        // The sphere fits inside the vertical field of view, with the margin to spare.
        expect(halfAngle(frame)).toBeLessThan((20 * Math.PI) / 180);
        expect(Math.sin((20 * Math.PI) / 180) / Math.sin(halfAngle(frame))).toBeCloseTo(MODEL_VIEWER.fitMargin, 6);
    });

    it('stands back further on a narrow stage, where the width is the tighter fit', () => {
        const wide = modelViewerFrame([house], 40, 16 / 9);
        const narrow = modelViewerFrame([house], 40, 0.5);
        expect(narrow.distance).toBeGreaterThan(wide.distance);
        const halfH = Math.atan(Math.tan((20 * Math.PI) / 180) * 0.5);
        expect(Math.asin(narrow.radius / narrow.distance)).toBeLessThan(halfH);
    });

    it('frames a pickup close, so it is not a speck, and a house far, so it is whole', () => {
        const small = modelViewerFrame([pickup], 40, 16 / 9);
        const big = modelViewerFrame([house], 40, 16 / 9);
        expect(small.distance).toBeLessThan(1);
        expect(big.distance).toBeGreaterThan(small.distance * 5);
        // Neither is past the camera's reach, so the fit is never clamped short.
        expect(big.distance).toBeLessThan(MODEL_VIEWER.camera.maxDistance);
        expect(small.distance).toBeGreaterThan(MODEL_VIEWER.camera.minDistance);
    });

    it('holds both of a pair, the yard copy and the room fit side by side', () => {
        const pair: ModelViewerFootprint[] = [
            { x: -0.8, reach: 0.6, minY: 0, maxY: 0.9 },
            { x: 0.5, reach: 0.3, minY: 0, maxY: 0.5 },
        ];
        const frame = modelViewerFrame(pair, 40, 16 / 9);
        expect(holds(frame, pair)).toBe(true);
        // The middle of -1.4 … 0.8, the two sweeps' outer edges.
        expect(frame.target.x).toBeCloseTo(-0.3, 6);
    });

    it('nothing standing still gives a finite, sensible framing', () => {
        const frame = modelViewerFrame([], 40, 16 / 9);
        expect(Number.isFinite(frame.distance)).toBe(true);
        expect(frame.distance).toBeGreaterThan(0);
    });
});

describe('the tier sizes when the manifest does not list a model', () => {
    const head = (status: number, length?: string) => vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => ({
        ok: status >= 200 && status < 300,
        status,
        headers: new Headers(length === undefined ? {} : { 'content-length': length }),
    }) as Response);

    it('HEADs only a tiered, shipped row the manifest lacks', () => {
        const row = MODEL_REGISTRY.house_dome;
        expect(row.tiered && row.status === 'shipped').toBe(true);
        expect(needsTierProbe(null, 'house_dome', row)).toBe(true);
        expect(needsTierProbe({ models: {} }, 'house_dome', row)).toBe(true);
        expect(needsTierProbe({ models: { house_dome: { desktop: 10 } } }, 'house_dome', row)).toBe(false);
        expect(needsTierProbe(null, 'house_dome', { ...row, tiered: false })).toBe(false);
        expect(needsTierProbe(null, 'house_dome', { ...row, status: 'placeholder' })).toBe(false);
    });

    it('a 2xx HEAD gives the size from Content-Length, and asks with HEAD, never GET', async () => {
        const fetcher = head(200, '512331');
        expect(await probeModelFile('https://cdn.test/models/house_dome.desktop.glb', 1000, fetcher)).toEqual({ kind: 'present', bytes: 512331 });
        expect(fetcher).toHaveBeenCalledWith('https://cdn.test/models/house_dome.desktop.glb', expect.objectContaining({ method: 'HEAD' }));
    });

    it('a 2xx with no Content-Length is present with no size', async () => {
        expect(await probeModelFile('u', 1000, head(200))).toEqual({ kind: 'present', bytes: null });
    });

    it('only a HEAD miss is missing; a network error is unchecked', async () => {
        expect(await probeModelFile('u', 1000, head(404))).toEqual({ kind: 'missing' });
        const offline = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
        expect(await probeModelFile('u', 1000, offline)).toEqual({ kind: 'unchecked' });
    });

    it('a HEAD past its bound is unchecked and reported as a timeout', async () => {
        vi.useFakeTimers();
        try {
            const hang = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
            }));
            const onTimeout = vi.fn();
            const probe = probeModelFile('u', 500, hang, onTimeout);
            await vi.advanceTimersByTimeAsync(500);
            expect(await probe).toEqual({ kind: 'unchecked' });
            expect(onTimeout).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('every tier starts as checking', () => {
        expect(checkingTierProbes()).toEqual({ phone: { kind: 'checking' }, desktop: { kind: 'checking' }, high: { kind: 'checking' } });
    });
});
