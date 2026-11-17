import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BOSS_ARENAS } from '../../../../shared/config/maps/boss-arenas.config';
import { BOSS_ARENA_AMBIENCE } from '../../../dungeon/config/boss-arena-ambience.config';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import { selectBiome } from '../../../../core/scenes/district-kit/ambience/biome/biome-selection';
import { parseZoneAmbienceSpec } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import type Phaser from 'phaser';
import BG_MANIFEST from '../../../../../testing/fixtures/bg-manifest.json';
import { sheetFrameName, sheetTextureKey } from '../../../../shared/lib/rendering/sheet-manifest';
import { bossArenaRoom } from '../../../dungeon/lib/boss/boss-arena-backdrop';
import { buildBossArena } from '../../../dungeon/lib/boss/boss-arena-builder';
import { nativeCoverZoneAmbiencePresentation } from '../../../../shared/lib/zone-ambience/zone-ambience-presentation';
import { BiomeRenderer } from '../../../../core/scenes/district-kit/ambience/biome';
import type { BiomeRendererOptions } from '../../../../core/scenes/district-kit/ambience/biome/biome-renderer';
import { ZoneAmbienceBudget } from '../../../../core/scenes/district-kit/ambience/water';

const manifest = JSON.parse(readFileSync('docs/reference/zone-paintings/staging/feature/zone/manifest.json', 'utf8')) as {
    zones: { slug: string; width: number; height: number; sha256: string; source: string }[];
};

describe('real boss-zone ambience sidecars', () => {
    it('strictly parses each shipped sidecar against its unchanged native painting provenance and selects its authored biome', () => {
        const expected: Record<string, string> = {
            'mt-thunder': 'sky', 'mt-blaze': 'volcano', 'mt-faraway': 'cave', 'northern-range': 'cave',
            'stormy-sea': 'relic', 'magma-cavern': 'volcano', 'sky-tower': 'sky', 'mt-steel': 'cave',
        };
        expect(Object.keys(BOSS_ARENA_AMBIENCE).sort()).toEqual(Object.keys(expected).sort());
        for (const [slug, biome] of Object.entries(expected)) {
            const record = manifest.zones.find(row => row.slug === slug)!;
            const path = `docs/reference/zone-paintings/staging/feature/zone/${slug}.png`;
            const image = readFileSync(path);
            expect(createHash('sha256').update(image).digest('hex')).toBe(record.sha256);
            expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([record.width, record.height]);

            const input: unknown = JSON.parse(readFileSync(`public/zone-ambience/${slug}.json`, 'utf8'));
            const row = ZONE_REGISTRY.find(candidate => candidate.slug === slug)!;
            expect(row.sourceId).toBe(record.source);
            const parsed = parseZoneAmbienceSpec(input, slug, { width: record.width, height: record.height });
            expect(parsed).toMatchObject({ version: 1, slug, painting: { width: record.width, height: record.height }, water: [], biome });
            expect(selectBiome(row, parsed?.biome)).toMatchObject({ effect: biome });
        }
    });

    it('keeps missing or malformed sidecars from inferring a boss biome and preserves all arena variants', () => {
        expect(BOSS_ARENAS).toEqual({
            'mt-thunder': 'mt-thunder', 'mt-blaze': 'mt-blaze', 'mt-faraway': 'mt-faraway',
            'northern-range': 'northern-range', 'stormy-sea': 'stormy-sea', 'magma-cavern': 'magma-cavern',
            'sky-tower': 'sky-tower', 'mt-steel': 'mt-steel', 'magma-cavern-pit': 'magma-cavern',
            'mt-steel-depths': 'mt-steel', 'northern-range-peak': 'northern-range',
        });
        expect(Object.keys(BOSS_ARENAS)).toHaveLength(11);
        expect(BOSS_ARENAS['magma-cavern-pit']).toBe(BOSS_ARENAS['magma-cavern']);
        expect(BOSS_ARENAS['mt-steel-depths']).toBe(BOSS_ARENAS['mt-steel']);
        expect(BOSS_ARENAS['northern-range-peak']).toBe(BOSS_ARENAS['northern-range']);
        for (const slug of Object.values(BOSS_ARENAS)) {
            if (!slug) continue;
            const row = ZONE_REGISTRY.find(candidate => candidate.slug === slug)!;
            expect(selectBiome(row)).toBeNull();
            expect(parseZoneAmbienceSpec({ version: 1, slug, painting: { width: 1, height: 1 }, water: [], biome: 'volcano' }, slug,
                BOSS_ARENA_AMBIENCE[slug!]?.painting)).toBeNull();
            expect(selectBiome(row, undefined)).toBeNull();
        }
    });

    // The effect each boss floor's ambience puts in front of its painting, as the
    // boss-arena e2e found it by name on the live floor. Mounted from the shipped
    // sidecar with the boss backdrop's own presentation (cover crop, depth -0.5).
    it.each([
        { slug: 'mt-blaze', effect: 'Heat_Wave.1' },
        { slug: 'mt-thunder', effect: 'Clouds_Overhead.1' },
        { slug: 'stormy-sea', effect: '__zone-biome-' },
    ])('$slug shows a visible $effect member above the painting', async ({ slug, effect }) => {
        const metadata = BOSS_ARENA_AMBIENCE[slug]!;
        const spec = parseZoneAmbienceSpec(JSON.parse(readFileSync(`public/zone-ambience/${slug}.json`, 'utf8')), slug, metadata.painting)!;
        const presentation = nativeCoverZoneAmbiencePresentation(metadata.painting, bossArenaRoom(buildBossArena()), -0.5);
        const sprites: { name: string; depth: number; visible: boolean }[] = [];
        const sprite = () => {
            const item = { name: '', depth: 0, visible: true, setOrigin: () => item, setFrame: () => item,
                setDepth: (depth: number) => { item.depth = depth; return item; },
                setName: (name: string) => { item.name = name; return item; },
                setVisible: (visible: boolean) => { item.visible = visible; return item; },
                setAlpha: () => item, setPosition: () => item, setScale: () => item, setCrop: () => item, setTint: () => item,
                once: () => item, destroy: () => undefined };
            sprites.push(item); return item;
        };
        const keys = new Set<string>();
        const context = { fillStyle: '', fillRect: () => undefined, clearRect: () => undefined };
        const scene = {
            textures: { exists: (key: string) => keys.has(key), remove: (key: string) => keys.delete(key), get: () => ({ add: () => undefined }),
                createCanvas: (key: string) => { keys.add(key); return { getContext: () => context, refresh: () => undefined }; } },
            cameras: { main: { zoom: 1 } }, events: { on: () => undefined, once: () => undefined, off: () => undefined },
            add: { sprite },
        } as unknown as Phaser.Scene;
        const sheets = {
            get: (_category: string, key: string) => BG_MANIFEST.sheets.find(sheet => sheet.key === key),
            ensureLoaded: (_scene: Phaser.Scene, _category: string, key: string) => { keys.add(sheetTextureKey('bg', key)); return Promise.resolve(true); },
            frameNames: (_category: string, key: string) => Array.from(
                { length: BG_MANIFEST.sheets.find(sheet => sheet.key === key)!.frames_per_row }, (_, i) => sheetFrameName(key, 0, i)),
        } as unknown as BiomeRendererOptions['sheets'];
        const renderer = new BiomeRenderer(scene, spec, {
            isVisitValid: () => true, reducedMotion: () => false,
            lightingFrame: () => ({ tint: 0xffffff, duskMix: 0, nightStrength: 0, emissiveStrength: 0, shadow: { x: 0, y: 0 }, lightModulation: 1 }),
        }, { row: ZONE_REGISTRY.find(row => row.slug === slug)!, sheets, budget: new ZoneAmbienceBudget(),
            alwaysDaytime: () => true, presentation, depth: presentation.depth });
        try {
            expect(await renderer.ready).toBe(true);
            expect(renderer.diagnostics().issues).toEqual([]);
            const members = sprites.filter(item => item.name.startsWith(`${slug}:biome:`) && item.name.includes(effect));
            expect(members.length, `${effect} is mounted`).toBeGreaterThan(0);
            expect(members.some(item => item.visible), `${effect} has a visible member`).toBe(true);
            for (const item of members) expect(item.depth).toBeGreaterThan(-1);
        } finally { renderer.destroy(); }
    });
});
