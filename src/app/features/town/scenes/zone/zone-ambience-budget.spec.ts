import { EventEmitter } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import BG_MANIFEST from '../../../../../testing/fixtures/bg-manifest.json';
import { standInPainting } from '../../../../../testing/zone-pixels/pixel-fixtures';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import { sheetFrameName, sheetTextureKey } from '../../../../shared/lib/rendering/sheet-manifest';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import { parseZoneAmbienceSpec } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import type { ZoneAmbienceDiagnostics, ZoneAmbienceQuality, ZoneAmbienceSpec } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { DistrictAmbience } from '../../../../core/scenes/district-kit/ambience/district-ambience';
import { WATER_GLINT_TEXTURE, ZoneAmbienceBudget, waterAtlasClaim } from '../../../../core/scenes/district-kit/ambience/water';
import { lavaAtlasClaim } from '../../../../core/scenes/district-kit/ambience/lava';
import { selectBiome } from '../../../../core/scenes/district-kit/ambience/biome';

/**
 * Every shipped sidecar inside one visit's budget (2026-11-22).
 *
 * The per-group specs mount a sidecar's water or lava renderer on its own.
 * A visit mounts them TOGETHER with the biome the zone's registry row picks,
 * on one `ZoneAmbienceBudget`, and that is where Rub-a-Dub River lost its
 * east waterfall: #1746 gave the River group fireflies, the mote's texture
 * was reserved while the water still waited on the painting's pixels, and
 * the eighth region found the texture cap spent. So this mounts the real
 * `DistrictAmbience` on each painting's stand-in (its size and its real
 * alpha, which is all a budget reads of the pixels), with its registry row, its
 * weather sheets from the manifest fixture, at both qualities, by day and at
 * night (when glints and fireflies join), and holds every one to: ready, no
 * issue, every authored water and lava region on, inside every limit. A new
 * sidecar is covered by being in `public/zone-ambience/`.
 */

const SLUGS = readdirSync('public/zone-ambience').filter(file => file.endsWith('.json')).map(file => file.slice(0, -'.json'.length)).sort();
const limits = BALANCE.zoneAmbience.limits;
const CASES = [
    { quality: 'full', minute: 12 * 60, label: 'Full by day' },
    { quality: 'full', minute: 0, label: 'Full at night' },
    { quality: 'light', minute: 0, label: 'Light at night' },
] as const;
/** Every zone at every case, one test each. */
const VISITS = SLUGS.flatMap(slug => CASES.map(visitCase => ({ slug, ...visitCase })));

/** A Phaser object whose every setter chains; only destruction is observable. */
function fakeObject(): unknown {
    const events = new EventEmitter();
    const own: Record<string, unknown> = { texture: { key: '' }, once: events.once.bind(events), destroy: () => events.emit('destroy') };
    const proxy: unknown = new Proxy(own, { get: (target, key: string) => key in target ? target[key] : () => proxy });
    return proxy;
}
function fakeContext(): unknown {
    const own: Record<string, unknown> = { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) };
    return new Proxy(own, { get: (target, key: string) => key in target ? target[key] : () => undefined, set: () => true });
}

interface Visit { diagnostics: ZoneAmbienceDiagnostics; authoredBytes: number }
async function visit(slug: string, sidecar: unknown, painting: { width: number; height: number; data: Uint8ClampedArray },
    quality: ZoneAmbienceQuality, minute: number): Promise<Visit> {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => sidecar })));
    // What the authored atlases actually reserve, to hold the up-front claim to it.
    let authoredBytes = 0;
    const reserve = ZoneAmbienceBudget.prototype.reserve;
    vi.spyOn(ZoneAmbienceBudget.prototype, 'reserve').mockImplementation(function (this: ZoneAmbienceBudget, ...args) {
        const release = reserve.apply(this, args);
        if (release && args[3] === 'authored') authoredBytes += args[0];
        return release;
    });
    const events = new EventEmitter();
    // Phaser's own white texture is always there; the glints draw with it.
    const keys = new Set(['painting', WATER_GLINT_TEXTURE]);
    const textures = {
        exists: (key: string) => keys.has(key), get: () => ({ add: () => undefined }), remove: (key: string) => keys.delete(key),
        createCanvas: (key: string) => {
            keys.add(key);
            return { add: () => undefined, refresh: () => undefined, setFilter: () => undefined, getContext: fakeContext };
        },
    };
    const scene = { events, textures, cameras: { main: { zoom: 4 } }, add: { sprite: fakeObject } };
    const row = ZONE_REGISTRY.find(entry => entry.slug === slug);
    expect(row, `${slug} is a registry zone`).toBeDefined();
    const sheets = {
        get: (_category: string, key: string) => BG_MANIFEST.sheets.find(sheet => sheet.key === key),
        ensureLoaded: async (_scene: unknown, _category: string, key: string) => { keys.add(sheetTextureKey('bg', key)); return true; },
        frameNames: (_category: string, key: string) => [sheetFrameName(key, 0, 0)],
    };
    const owner = new DistrictAmbience(scene as unknown as Phaser.Scene, { slug, sidecarUrl: `zone-ambience/${slug}.json`, biome: row! }, {
        isVisitValid: () => true, reducedMotion: () => false, quality: () => quality,
        lightingFrame: () => lightingAtMinute(minute, { alwaysDaytime: false }),
    }, {
        paintingKey: 'painting', painting: { width: painting.width, height: painting.height },
        pixels: async () => painting,
        sheets: sheets as never, alwaysDaytime: () => false,
    });
    await owner.ready;
    // One frame: night glints and fireflies are made on the first frame with emission.
    events.emit('update', 0, 16);
    const diagnostics = owner.diagnostics();
    owner.destroy();
    vi.restoreAllMocks();
    return { diagnostics, authoredBytes };
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('every shipped zone sidecar fits one visit budget', () => {
    it('finds the sidecars', () => {
        expect(SLUGS.length).toBeGreaterThan(50);
        expect(SLUGS).toContain('rub-a-dub-river');
    });

    // One visit a test, never a zone's three in one body: a visit mounts the
    // whole ambience (~300ms alone for the largest sidecars), and three in a
    // row made one test of ~1.1s that took 5.2s and timed out under a loaded
    // whole-suite run (2026-11-29).
    it.each(VISITS)('$slug mounts every authored region with nothing dropped ($label)', async ({ slug, quality, minute, label }) => {
        const sidecar: unknown = JSON.parse(readFileSync(`public/zone-ambience/${slug}.json`, 'utf8'));
        const image = standInPainting(slug);
        const spec: ZoneAmbienceSpec | null = parseZoneAmbienceSpec(sidecar, slug, image);
        expect(spec, `${slug} parses against its painting`).not.toBeNull();
        // A biome's surface (caustics, the pulse) is one more region, drawn only over a sidecar's water.
        const surface = selectBiome(ZONE_REGISTRY.find(entry => entry.slug === slug)!, spec!.biome)?.surface && spec!.water.length ? 1 : 0;
        const regions = spec!.water.length + (spec!.lava?.length ?? 0) + surface;
        const claim = waterAtlasClaim(spec!) + lavaAtlasClaim(spec!);
        const { diagnostics, authoredBytes } = await visit(slug, sidecar, image, quality, minute);
        expect(diagnostics, `${slug}, ${label}`).toMatchObject({ state: 'ready', regionCount: regions, issues: [] });
        expect(diagnostics.textureCount, `${slug}, ${label}`).toBeLessThanOrEqual(limits.maxTextures + limits.maxDecorationTextures);
        expect(diagnostics.retainedBytes, `${slug}, ${label}`).toBeLessThanOrEqual(limits.resourceBudgetBytes);
        expect(diagnostics.particleCount, `${slug}, ${label}`).toBeLessThanOrEqual(limits.maxParticles);
        // The claim set aside up front covers what the atlases then take.
        expect(authoredBytes, `${slug}, ${label}: authored atlases within their claim`).toBeLessThanOrEqual(claim);
    });
});
