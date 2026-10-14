import { isPresentable, ZONE_REGISTRY, type ZoneFrames, type ZoneRegistryEntry } from './zone-registry';
import { ZONE_REGISTRY as GENERATED_REGISTRY } from './zone-registry.generated';
import MANIFEST from '../../../testing/fixtures/zone-manifest.json';
import { parseZoneManifest } from '../lib/zones/zone-manifest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const rescueRows = ZONE_REGISTRY.filter(row => row.source === 'rescue-team');

describe('Rescue Team zone registry', () => {
    it('pins the staged manifest and the bytes of every painting', () => {
        const staging = 'docs/reference/zone-paintings/staging/';
        const staged: unknown = JSON.parse(readFileSync(`${staging}feature/zone/manifest.json`, 'utf8'));
        expect((staged as { zones: unknown[] }).zones).toEqual(MANIFEST.zones.slice(0, 69));
        for (const zone of MANIFEST.zones.slice(0, 69)) {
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
            manifest!.zones.map(({ slug, source, sourceId, image }) => ({ slug, sourceId: sourceId ?? source, image })),
        );
        expect(rescueRows).toHaveLength(69);
        for (const zone of manifest!.zones) {
            expect(zone.source).toMatch(/^[A-Za-z0-9]+$/);
            expect(zone.sha256).toMatch(/^[a-f0-9]{64}$/);
        }
    });

    it('contains 58 friend areas and 11 boss arenas with unique slugs', () => {
        expect(rescueRows).toHaveLength(69);
        expect(ZONE_REGISTRY.filter(zone => zone.kind === 'friend-area')).toHaveLength(58);
        expect(ZONE_REGISTRY.filter(zone => zone.kind === 'boss-arena')).toHaveLength(11);
        expect(new Set(rescueRows.map(zone => zone.slug)).size).toBe(69);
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
        expect(key).toMatch(/^feature\/zone\/(?:eos\/[a-z0-9-]+\/)?[^/]+\.png$/);
        expect(key).not.toContain('..');
    }

    function expectFrames(frames: ZoneFrames): void {
        if ('pages' in frames) {
            expect(frames.durationsMs).toHaveLength(frames.count);
            expect(frames.locations).toHaveLength(frames.count);
            for (const page of frames.pages) {
                expectZoneKey(page.image);
                expect(page.width).toBeLessThanOrEqual(4096);
                expect(page.height).toBeLessThanOrEqual(4096);
            }
            return;
        }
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


describe('Explorers import', () => {
    it('adds 383 unique exports with every original source alias and no presentation names', () => {
        const rows = ZONE_REGISTRY.filter(row => row.source === 'explorers');
        expect(rows).toHaveLength(383);
        expect(rows.filter(row => row.frames)).toHaveLength(57);
        expect(rows.flatMap(row => row.sourceAliases ?? [])).toHaveLength(420);
        expect(new Set(rows.flatMap(row => row.sourceAliases?.map(a => a.filename) ?? [])).size).toBe(420);
        for (const row of rows) {
            expect(row.sourceId).toMatch(/^[A-Z0-9]+$/);
            expect(row.placeId).toBe(`eos-${row.sourceId!.toLowerCase()}`);
            expect(row.tags).toEqual([]);
            expect(row.nameKey).toBeUndefined();
            expect(row.kind).toBe('map-background');
        }
    });

    it('pins every staged still, atlas page, JSON and manifest to the upload allowlist', () => {
        const root = 'docs/reference/explorers-backgrounds/';
        const allowlist = JSON.parse(readFileSync(`${root}upload-allowlist.json`, 'utf8')) as
            { key: string; bytes: number; sha256: string }[];
        const staged: unknown = JSON.parse(readFileSync(`${root}staging/feature/zone/manifest.json`, 'utf8'));
        expect(staged).toEqual(MANIFEST);
        expect(new Set(allowlist.map(row => row.key)).size).toBe(allowlist.length);
        for (const row of allowlist) {
            const bytes = readFileSync(`${root}staging/${row.key}`);
            expect(bytes.length).toBe(row.bytes);
            expect(createHash('sha256').update(bytes).digest('hex')).toBe(row.sha256);
            expect(row.key === 'feature/zone/manifest.json' || row.key.startsWith('feature/zone/eos/')).toBe(true);
        }
        for (const row of MANIFEST.zones.slice(69)) {
            expect(allowlist.find(file => file.key === row.image)?.sha256).toBe(row.sha256);
        }
    });
});
