import { isPresentable, ZONE_REGISTRY, type ZoneFrames, type ZoneRegistryEntry } from './zone-registry';
import { ZONE_REGISTRY as GENERATED_REGISTRY } from './zone-registry.generated';
import MANIFEST from '../../../../testing/fixtures/zone-manifest.json';
import { parseZoneManifest } from './zone-manifest';
import { registryEntryFor } from './zone-contract';
import { ZONE_ACCESS } from '../town/zone-access.config';
import { readFileSync } from 'node:fs';
import ALLOWLIST from '../../../../testing/fixtures/zone-art-allowlist.json';
import { paintingFacts } from '../../../../testing/zone-pixels/pixel-fixtures';
import { RESCUE_ZONE_COUNT } from '../../../../testing/zone-pixels/zone-art-pins';

/**
 * The manifest the CDN serves under `feature/zone/manifest.json`. The fixture
 * is that file's content; the zone pixel generator's audit
 * (`pnpm run fixtures:zone-pixels:check`, `src/testing/zone-pixels/`) holds
 * the staged and CDN copies to it, and every painting's bytes to the pins
 * below, so the suite itself never reads a painting.
 */
const CANONICAL = parseZoneManifest(MANIFEST);

const rescueRows = ZONE_REGISTRY.filter(row => row.source === 'rescue-team');

describe('Rescue Team zone registry', () => {
    it('pins every Rescue Team painting to a native-size, 8-bit RGBA PNG', () => {
        expect(RESCUE_ZONE_COUNT).toBe(69);
        expect(MANIFEST.zones.slice(0, RESCUE_ZONE_COUNT).every(zone => !zone.image.startsWith('feature/zone/eos/'))).toBe(true);
        expect(MANIFEST.zones[RESCUE_ZONE_COUNT]?.image.startsWith('feature/zone/eos/')).toBe(true);
        for (const zone of MANIFEST.zones.slice(0, RESCUE_ZONE_COUNT)) {
            expect(zone.sha256, zone.slug).toMatch(/^[0-9a-f]{64}$/);
            // The deterministic encoder emits native-size, 8-bit RGBA PNGs.
            const facts = paintingFacts(zone.image);
            expect([facts.width, facts.height], zone.slug).toEqual([zone.width, zone.height]);
            expect([facts.bitDepth, facts.colorType], zone.slug).toEqual([8, 6]);
        }
    });

    it('matches the real pipeline manifest row for row', () => {
        const manifest = CANONICAL;
        expect(manifest).not.toBeNull();
        expect(parseZoneManifest(MANIFEST)).toEqual(manifest);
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
        expect(rescueRows.every(row => !isPresentable(row))).toBe(true);
    });

    it('links the still and glowing seafloor cave to the same place', () => {
        const variants = ZONE_REGISTRY.filter(row => row.placeId === 'seafloor-cave');
        expect(variants.map(row => row.slug)).toEqual(['seafloor-cave', 'seafloor-cave-glowing']);
    });
});


describe('Explorers import', () => {
    it('retains 383 exports and every source alias while naming only supported places', () => {
        const rows = ZONE_REGISTRY.filter(row => row.source === 'explorers');
        expect(rows).toHaveLength(383);
        expect(rows.filter(row => row.frames)).toHaveLength(57);
        expect(rows.flatMap(row => row.sourceAliases ?? [])).toHaveLength(420);
        expect(new Set(rows.flatMap(row => row.sourceAliases?.map(a => a.filename) ?? [])).size).toBe(420);
        for (const row of rows) {
            expect(row.sourceId).toMatch(/^[A-Z0-9]+$/);
            if (!isPresentable(row)) {
                expect(row.placeId).toBe(`eos-${row.sourceId!.toLowerCase()}`);
                expect(row.tags).toEqual([]);
                expect(row.nameKey).toBeUndefined();
            }
            expect(row.kind).toBe('map-background');
        }
    });

    it('generates canonical metadata without changing frozen import assets or access', () => {
        expect(CANONICAL).not.toBeNull();
        expect(ZONE_REGISTRY).toEqual(CANONICAL!.zones.map(registryEntryFor));
        const artAndProvenance = (row: Record<string, unknown>) => Object.fromEntries(
            Object.entries(row).filter(([key]) => !['name', 'nameKey', 'placeId', 'tags'].includes(key)),
        );
        expect(CANONICAL!.zones.map(row => artAndProvenance({ ...row }))).toEqual(
            MANIFEST.zones.map(row => artAndProvenance({ ...row })),
        );
        expect(CANONICAL!.zones.slice(0, 69)).toEqual(MANIFEST.zones.slice(0, 69));
        const rows = ZONE_REGISTRY.filter(row => row.source === 'explorers');
        const named = rows.filter(isPresentable);
        expect(named).toHaveLength(110);
        expect(rows.filter(row => !isPresentable(row))).toHaveLength(273);
        expect(new Set(named.map(row => row.nameKey)).size).toBe(75);
        for (const lang of ['en', 'es', 'ja']) {
            const pack = JSON.parse(readFileSync(`public/i18n/${lang}.json`, 'utf8')) as
                { zone: { eos: Record<string, string> } };
            expect(Object.keys(pack.zone.eos)).toHaveLength(75);
            for (const row of named) {
                expect(row.nameKey).toBe(`zone.eos.${row.placeId.slice(4)}`);
                expect(pack.zone.eos[row.placeId.slice(4)]?.trim().length).toBeGreaterThan(0);
            }
        }
        for (const row of rows) expect(Object.prototype.hasOwnProperty.call(ZONE_ACCESS, row.slug)).toBe(false);
        const gates = Object.values(ZONE_ACCESS);
        expect(gates.filter(gate => gate.kind === 'all')).toHaveLength(60);
        expect(gates.filter(gate => gate.kind === 'beat')).toHaveLength(9);
    });

    it('links verified guild lighting and town aliases without suffix guesses', () => {
        const guild = ZONE_REGISTRY.filter(row => row.placeId === 'eos-guild-exterior');
        expect(guild).toHaveLength(6);
        expect(guild.filter(row => row.tags.includes('day'))).toHaveLength(2);
        expect(guild.filter(row => row.tags.includes('evening'))).toHaveLength(2);
        expect(guild.filter(row => row.tags.includes('night'))).toHaveLength(2);
        expect(ZONE_REGISTRY.find(row => row.slug === 'eos-g01p01a2-png-878')?.nameKey).toBeUndefined();
        expect(ZONE_REGISTRY.filter(row => row.placeId === 'eos-treasure-town').map(row => row.slug))
            .toEqual(['eos-t00p02-png-878', 'eos-t00p03-png-878']);
        expect(ZONE_REGISTRY.find(row => row.slug === 'eos-d08p11a-gif-908')?.placeId)
            .toBe('eos-expedition-base-camp');
    });

    it('marks only verified intro views as candidates without opening any EOS location', () => {
        const candidates = ZONE_REGISTRY.filter(row => row.tags.includes('intro-candidate'));
        expect(candidates.map(row => row.slug).sort()).toEqual([
            'eos-d01p11a-png-878', 'eos-d01p11b-png-878', 'eos-p01p02a-png-878', 'eos-p01p02a-apng-879',
            'eos-g01p01a-png-878', 'eos-g01p01a-apng-879',
            'eos-g01p01b-png-878', 'eos-g01p01b-apng-879',
            'eos-g01p01c-png-878', 'eos-g01p01c-apng-879',
        ].sort());
        for (const row of candidates) {
            expect(row.source).toBe('explorers'); expect(isPresentable(row)).toBe(true);
            expect(Object.prototype.hasOwnProperty.call(ZONE_ACCESS, row.slug)).toBe(false);
        }
    });

    it('pins every Explorers still, atlas page, JSON and the manifest in the upload allowlist', () => {
        // The bytes behind each row are the generator's audit; this holds the rows together.
        const allowlist: { key: string; bytes: number; sha256: string }[] = ALLOWLIST;
        expect(new Set(allowlist.map(row => row.key)).size).toBe(allowlist.length);
        for (const row of allowlist) {
            expect(row.key === 'feature/zone/manifest.json' || row.key.startsWith('feature/zone/eos/'), row.key).toBe(true);
            expect(row.bytes, row.key).toBeGreaterThan(0);
            expect(row.sha256, row.key).toMatch(/^[0-9a-f]{64}$/);
        }
        for (const row of MANIFEST.zones.slice(RESCUE_ZONE_COUNT)) {
            expect(allowlist.find(file => file.key === row.image)?.sha256, row.slug).toBe(row.sha256);
            for (const page of row.frames?.pages ?? []) {
                for (const key of [page.image, page.atlas]) expect(allowlist.some(file => file.key === key), key).toBe(true);
            }
        }
    });
});
