import { ZONE_REGISTRY } from './zone-registry.generated';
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
        expect(ZONE_REGISTRY).toEqual(
            manifest!.zones.map(({ slug, name, group, kind }) => ({ slug, name, group, kind })),
        );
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
