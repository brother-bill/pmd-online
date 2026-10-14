import { isPresentable, ZONE_REGISTRY, type ZoneFrames, type ZoneRegistryEntry } from './zone-registry';
import { ZONE_REGISTRY as GENERATED_REGISTRY } from './zone-registry.generated';
import MANIFEST from '../../../testing/fixtures/zone-manifest.json';
import { parseZoneManifest } from '../lib/zones/zone-manifest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

describe('Rescue Team zone registry', () => {
    it('pins the staged manifest and the bytes of every painting', () => {
        const staging = 'docs/reference/zone-paintings/staging/';
        const staged: unknown = JSON.parse(readFileSync(`${staging}feature/zone/manifest.json`, 'utf8'));
        expect(staged).toEqual(MANIFEST);
        for (const zone of MANIFEST.zones) {
            const bytes = readFileSync(`${staging}${zone.image}`);
            expect(createHash('sha256').update(bytes).digest('hex')).toBe(zone.sha256);
            // The deterministic encoder emits native-size, 8-bit RGBA PNGs.
            expect(bytes.readUInt32BE(16)).toBe(zone.width);
            expect(bytes.readUInt32BE(20)).toBe(zone.height);
            expect(bytes[24]).toBe(8);
            expect(bytes[25]).toBe(6);
        }
    });

    it('matches the real pipeline manifest row for row', () => {
        const manifest = parseZoneManifest(MANIFEST);
        expect(manifest).not.toBeNull();
        expect(ZONE_REGISTRY).toBe(GENERATED_REGISTRY);
        expect(ZONE_REGISTRY.map(({ slug, name, group, kind }) => ({ slug, name, group, kind }))).toEqual(
            manifest!.zones.map(({ slug, name, group, kind }) => ({ slug, name, group, kind })),
        );
        expect(ZONE_REGISTRY.map(({ slug, sourceId, image }) => ({ slug, sourceId, image }))).toEqual(
            manifest!.zones.map(({ slug, source, image }) => ({ slug, sourceId: source, image })),
        );
        expect(ZONE_REGISTRY.every(zone => zone.source === 'rescue-team')).toBe(true);
        for (const zone of manifest!.zones) {
            expect(zone.source).toMatch(/^[A-Za-z0-9]+$/);
            expect(zone.sha256).toMatch(/^[a-f0-9]{64}$/);
        }
    });

    it('contains 58 friend areas and 11 boss arenas with unique slugs', () => {
        expect(ZONE_REGISTRY).toHaveLength(69);
        expect(ZONE_REGISTRY.filter(zone => zone.kind === 'friend-area')).toHaveLength(58);
        expect(ZONE_REGISTRY.filter(zone => zone.kind === 'boss-arena')).toHaveLength(11);
        expect(new Set(ZONE_REGISTRY.map(zone => zone.slug)).size).toBe(69);
        expect(ZONE_REGISTRY.some(zone => String(zone.slug) === 'section-header')).toBe(false);
    });

    it('retains the corrected catalogue names and distinct glowing cave', () => {
        expect(ZONE_REGISTRY.find(zone => zone.slug === 'mt-thunder')?.name).toBe('Mt. Thunder');
        expect(ZONE_REGISTRY.find(zone => zone.slug === 'seafloor-cave-glowing')?.name).toBe(
            'Seafloor Cave (glowing)',
        );
        expect(ZONE_REGISTRY.find(zone => zone.slug === 'seafloor-cave')?.name).toBe('Seafloor Cave');
    });
});

describe('source-independent zone contract', () => {
    const explorers: ZoneRegistryEntry = {
        slug: 'beach-night',
        source: 'explorers',
        sourceId: 'D01P11A',
        placeId: 'beach',
        tags: ['beach', 'night'],
        image: 'feature/zone/beach-night.png',
        frames: { sheet: 'feature/zone/beach-night-sheet.png', frameW: 256, frameH: 192, count: 4, fps: 8 },
    };

    function expectZoneKey(key: string): void {
        expect(key).toMatch(/^feature\/zone\/[^/]+\.png$/);
        expect(key).not.toContain('..');
    }

    function expectFrames(frames: ZoneFrames): void {
        expectZoneKey(frames.sheet);
        for (const size of [frames.frameW, frames.frameH, frames.count]) {
            expect(Number.isInteger(size)).toBe(true);
            expect(size).toBeGreaterThan(0);
        }
        expect(Number.isFinite(frames.fps)).toBe(true);
        expect(frames.fps).toBeGreaterThan(0);
    }

    it('keeps terrain slugs unique and within the contracts 32-character limit', () => {
        expect(new Set(ZONE_REGISTRY.map(row => row.slug)).size).toBe(ZONE_REGISTRY.length);
        for (const row of ZONE_REGISTRY) {
            expect(row.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
            expect(row.slug.length).toBeLessThanOrEqual(32);
        }
    });

    it('uses only zone CDN keys and well-formed animation frames', () => {
        const rows: readonly ZoneRegistryEntry[] = [...ZONE_REGISTRY, explorers];
        for (const row of rows) {
            expectZoneKey(row.image);
            if (row.frames) expectFrames(row.frames);
        }
    });

    it('requires a translation key before presenting a row, even if it has a catalogue name', () => {
        expect(isPresentable(explorers)).toBe(false);
        expect(isPresentable({ ...explorers, name: 'Beach' })).toBe(false);
        expect(isPresentable({ ...explorers, nameKey: '' })).toBe(false);
        expect(isPresentable({ ...explorers, nameKey: '   ' })).toBe(false);
        expect(isPresentable({ ...explorers, nameKey: 'zone.beach-night' })).toBe(true);
        expect(ZONE_REGISTRY.every(row => !isPresentable(row))).toBe(true);
    });

    it('links the still and glowing seafloor cave to the same place', () => {
        const variants = ZONE_REGISTRY.filter(row => row.placeId === 'seafloor-cave');
        expect(variants.map(row => row.slug)).toEqual(['seafloor-cave', 'seafloor-cave-glowing']);
    });
});
