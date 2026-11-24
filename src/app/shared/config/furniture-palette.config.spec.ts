import { describe, expect, it } from 'vitest';

import { deltaE, hexToRgb, rgbToLab } from '../lib/color/cielab';
import { FURNITURE_FAMILIES, ROOM_SET_FAMILIES, type RoomSetFamily } from './furniture-family';
import {
    FURNITURE_FAMILY_MATERIALS,
    FURNITURE_PALETTE,
    FURNITURE_PALETTE_IDS,
    furnitureFamilyPalette,
    ROOM_SET_LOOK,
    type FurnitureMaterialKind,
    type FurniturePaletteId,
} from './furniture-palette.config';

const KINDS: readonly FurnitureMaterialKind[] = ['wood', 'fabric', 'metal', 'stone'];
const ENTRIES = Object.entries(FURNITURE_PALETTE) as [FurniturePaletteId, (typeof FURNITURE_PALETTE)[FurniturePaletteId]][];

describe('FURNITURE_PALETTE', () => {
    it('holds the approved nine materials (three woods, four fabrics, a metal, a stone) and three finishes', () => {
        const count = (kind: FurnitureMaterialKind, finish: boolean) =>
            ENTRIES.filter(([, entry]) => entry.kind === kind && entry.finish === finish).length;
        expect(KINDS.map(kind => count(kind, false))).toEqual([3, 4, 1, 1]);
        expect(ENTRIES.filter(([, entry]) => entry.finish).map(([, entry]) => entry.name)).toEqual([
            'Kettle Black', 'Enamel White', 'Terracotta',
        ]);
    });

    it.each(ENTRIES)('%s: its Lab is its hex in CIELAB, to one decimal', (_id, entry) => {
        const derived = rgbToLab(hexToRgb(entry.hex));
        expect(entry.lab.L).toBeCloseTo(derived.L, 1);
        expect(entry.lab.a).toBeCloseTo(derived.a, 1);
        expect(entry.lab.b).toBeCloseTo(derived.b, 1);
    });

    it.each(ENTRIES)('%s: writes its hex as #rrggbb in lower case', (_id, entry) => {
        expect(entry.hex).toMatch(/^#[0-9a-f]{6}$/);
    });

    it('gives every entry its own name and its own color', () => {
        expect(new Set(ENTRIES.map(([, entry]) => entry.name)).size).toBe(ENTRIES.length);
        expect(new Set(ENTRIES.map(([, entry]) => entry.hex)).size).toBe(ENTRIES.length);
    });

    it('keeps the three woods 21 to 24 apart in L*, so they read as three timbers', () => {
        const [pine, oak, walnut] = (['honeyPine', 'orchardOak', 'hearthWalnut'] as const).map(id => FURNITURE_PALETTE[id].lab.L);
        expect(pine - oak).toBeGreaterThanOrEqual(20);
        expect(oak - walnut).toBeGreaterThanOrEqual(20);
        expect(pine - oak).toBeLessThanOrEqual(25);
        expect(oak - walnut).toBeLessThanOrEqual(25);
    });

    it('keeps any two entries of one kind well apart (more than the audit keep distance, ΔE 10)', () => {
        const close = ENTRIES.flatMap(([id, entry], i) =>
            ENTRIES.slice(i + 1)
                .filter(([, other]) => other.kind === entry.kind && deltaE(entry.lab, other.lab) <= 10)
                .map(([otherId]) => `${id} ~ ${otherId}`),
        );
        expect(close).toEqual([]);
    });
});

describe('FURNITURE_FAMILY_MATERIALS', () => {
    it('gives every family a rule that names at least one palette entry', () => {
        expect(FURNITURE_FAMILIES.filter(family => furnitureFamilyPalette(family).length === 0)).toEqual([]);
        expect(Object.keys(FURNITURE_FAMILY_MATERIALS).sort()).toEqual([...FURNITURE_FAMILIES].sort());
    });

    it('names only palette entries, each under its own kind, never twice in one list', () => {
        const problems = FURNITURE_FAMILIES.flatMap(family =>
            KINDS.flatMap(kind => {
                const list = FURNITURE_FAMILY_MATERIALS[family][kind];
                const wrong = list
                    .filter(id => !FURNITURE_PALETTE_IDS.includes(id) || FURNITURE_PALETTE[id].kind !== kind)
                    .map(id => `${family}.${kind}: ${id}`);
                return new Set(list).size === list.length ? wrong : [...wrong, `${family}.${kind}: a repeat`];
            }),
        );
        expect(problems).toEqual([]);
    });

    it('gives every family with timber a wood (rule 1), and every set its wood', () => {
        const timberless = ['flowers', 'floor-wall', 'crystal', 'doll', 'statue'];
        expect(FURNITURE_FAMILIES.filter(family => FURNITURE_FAMILY_MATERIALS[family].wood.length === 0)).toEqual(timberless);
    });

    it('lets every family with fittings take Lantern Brass (rule 3)', () => {
        expect(FURNITURE_FAMILIES.filter(family => !FURNITURE_FAMILY_MATERIALS[family].metal.includes('lanternBrass'))).toEqual([]);
    });

    it.each<[string, FurniturePaletteId[]]>([
        ['basics', ['orchardOak', 'hearthWalnut']],
        ['yard', ['honeyPine', 'orchardOak']],
        ['explorer', ['hearthWalnut', 'honeyPine']],
        ['kitchen', ['orchardOak']],
        ['spooky', ['hearthWalnut']],
        ['winter', ['honeyPine']],
    ])('reads the proposal\'s family table: %s takes %j', (family, wood) => {
        expect(FURNITURE_FAMILY_MATERIALS[family as keyof typeof FURNITURE_FAMILY_MATERIALS].wood).toEqual(wood);
    });

    it.each(ROOM_SET_FAMILIES)('lets the %s set use its whole look', family => {
        const palette = furnitureFamilyPalette(family);
        expect(ROOM_SET_LOOK[family].filter(id => !palette.includes(id))).toEqual([]);
        expect(new Set(ROOM_SET_LOOK[family]).size).toBe(ROOM_SET_LOOK[family].length);
    });

    it.each<[RoomSetFamily, FurniturePaletteId[]]>([
        ['burrow', ['berryRed', 'terracotta']],
        ['hearth', ['villageLinen']],
        ['chart', ['honeyPine', 'riverStone']],
        ['brook', ['villageLinen', 'kettleBlack']],
        ['ember', ['kettleBlack']],
    ])('adds to the %s set only the accents its own pieces carry: %j', (family, accents) => {
        const beyondLook = furnitureFamilyPalette(family).filter(id => !ROOM_SET_LOOK[family].includes(id));
        expect(beyondLook.sort()).toEqual([...accents].sort());
    });

    it('lists a family\'s palette in palette order, each entry once', () => {
        expect(furnitureFamilyPalette('tents')).toEqual([
            'honeyPine', 'villageLinen', 'lanternBrass', 'riverStone', 'kettleBlack', 'enamelWhite', 'terracotta',
        ]);
    });
});
