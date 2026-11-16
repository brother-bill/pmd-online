import { describe, expect, it } from 'vitest';
import OBJECTS_MANIFEST from '../../../../testing/fixtures/objects-manifest.json';
import type { BeamEntry, BeamLayer } from '../../../features/dungeon/lib/sheets/sheet-manifest';
import {
    GALLERY_KINDS,
    GALLERY_SHEET_CATEGORY,
    GALLERY_VERDICTS,
    GALLERY_VERDICT_STORAGE_KEY,
    GalleryVerdictStore,
    beamGalleryRows,
    filterGalleryRows,
    formatGeometry,
    galleryVerdictKey,
    itemGalleryRows,
    sheetGalleryRows,
} from './asset-gallery';
import type { GalleryVerdictStorage } from './asset-gallery';

/**
 * The asset gallery's data layer (design doc 30 §4, ticket A4).
 *
 * Two things are worth holding here, and they are the two the panel cannot
 * tell you about: that a row's geometry is whatever the MANIFEST said (the
 * gallery exists to show art the game has no opinions about yet, so a number
 * invented in code would be the one lie it could tell), and that a verdict
 * survives a round trip through storage without a hand-edited value getting
 * in. The objects manifest is the real shipped one — the same frozen copy
 * `animated-objects.config.spec.ts` judges against — so the row builder is
 * asserted against art, not against a mock of it.
 */

/** A beam layer with the manifest's own field names. */
function layer(overrides: Partial<BeamLayer> = {}): BeamLayer {
    return {
        image: 'X/Head.png',
        json: 'X/Head.json',
        width: 64,
        height: 32,
        frames: 2,
        frame_width: 32,
        frame_height: 32,
        frame_prefix: 'X.Head.None_000_',
        stretch: false,
        ...overrides,
    };
}

/** The dump's "this layer is absent" placeholder: a 1×1 image. */
const ABSENT = layer({ width: 1, height: 1, frames: 1, frame_width: 1, frame_height: 1 });

function fakeStorage(seed?: string): GalleryVerdictStorage & { value: string | null } {
    return {
        value: seed ?? null,
        getItem(key: string) {
            return key === GALLERY_VERDICT_STORAGE_KEY ? this.value : null;
        },
        setItem(key: string, value: string) {
            if (key === GALLERY_VERDICT_STORAGE_KEY) this.value = value;
        },
    };
}

describe('asset gallery rows', () => {
    it('names a sheet category for every kind that reads one', () => {
        // Three flat categories; particles/items/beams have their own builder.
        expect(Object.keys(GALLERY_SHEET_CATEGORY).sort()).toEqual(['bg', 'icons', 'objects']);
        for (const kind of Object.keys(GALLERY_SHEET_CATEGORY)) {
            expect(GALLERY_KINDS).toContain(kind);
        }
    });

    it('builds one row per sheet, straight off the shipped objects manifest', () => {
        const rows = sheetGalleryRows('objects', OBJECTS_MANIFEST.sheets);

        expect(rows).toHaveLength(OBJECTS_MANIFEST.sheets.length);
        expect(rows.every(row => row.kind === 'objects')).toBe(true);
        // Keys round-trip exactly — they are what `play(kind, key)` takes.
        expect(rows.map(row => row.key)).toEqual(OBJECTS_MANIFEST.sheets.map(s => s.key));
    });

    it('reports frame geometry as the manifest states it', () => {
        const rows = sheetGalleryRows('objects', OBJECTS_MANIFEST.sheets);
        const assembly = rows.find(row => row.key === 'Assembly.Flip');
        const source = OBJECTS_MANIFEST.sheets.find(s => s.key === 'Assembly.Flip');

        expect(assembly).toBeDefined();
        expect(assembly?.frames).toBe(source?.frames_per_row);
        expect(assembly?.frameWidth).toBe(source?.frame_width);
        expect(assembly?.frameHeight).toBe(source?.frame_height);
        expect(assembly?.geometry).toBe(
            formatGeometry(
                source!.frame_width,
                source!.frame_height,
                source!.frames_per_row,
                source!.rows,
            ),
        );
    });

    it('flags a strip as animated and a single square as not', () => {
        const rows = new Map(
            sheetGalleryRows('objects', OBJECTS_MANIFEST.sheets).map(row => [row.key, row]),
        );

        // Doc 30 §3.2's own example pair: Assembly is a 4-frame strip,
        // Campfire "reads like it must animate" and is one square.
        expect(rows.get('Assembly.Flip')?.animated).toBe(true);
        expect(rows.get('Campfire.Flip')?.animated).toBe(false);
    });

    it('names row directions only when there is more than one row', () => {
        const multi = sheetGalleryRows('particles', [
            {
                key: 'Bite.Dir8',
                name: 'Bite',
                rows: 8,
                frames_per_row: 6,
                frame_width: 32,
                frame_height: 32,
                row_directions: ['down', 'down-left', 'left', 'up-left', 'up', 'up-right', 'right', 'down-right'],
            },
        ]);
        const single = sheetGalleryRows('particles', [
            {
                key: 'Absorb.None',
                rows: 1,
                frames_per_row: 4,
                frame_width: 16,
                frame_height: 16,
                row_directions: ['down'],
            },
        ]);

        expect(multi[0].note).toContain('up-left');
        expect(single[0].note).toBe('');
        // No name in the manifest entry: the key stands in for it.
        expect(single[0].label).toBe('Absorb.None');
    });

    it('survives a sheet claiming zero rows or frames', () => {
        const rows = sheetGalleryRows('bg', [
            { key: 'Broken', rows: 0, frames_per_row: 0, frame_width: 8, frame_height: 8 },
        ]);

        expect(rows[0].rows).toBe(1);
        expect(rows[0].frames).toBe(1);
        expect(rows[0].animated).toBe(false);
    });
});

describe('beam gallery rows', () => {
    const beams: BeamEntry[] = [
        {
            key: 'Lightning',
            name: 'Lightning',
            total_frames: 6,
            frame_ms: null,
            layers: {
                Head: layer({ frame_width: 32, frame_height: 32 }),
                Body: layer({ frame_width: 32, frame_height: 128 }),
                Tail: ABSENT,
            },
        },
        {
            key: 'Beam',
            name: 'Beam',
            total_frames: 2,
            frame_ms: null,
            layers: {
                Head: layer({ frame_width: 32, frame_height: 32 }),
                Body: layer({ frame_width: 32, frame_height: 1, stretch: true }),
                Tail: layer({ frame_width: 42, frame_height: 42 }),
            },
        },
    ];

    it('states which layers a beam actually has, and which it lacks', () => {
        const rows = beamGalleryRows(beams);
        const lightning = rows.find(row => row.key === 'Lightning');

        // The 1×1 placeholder is ABSENCE, not a layer (sheet-manifest.ts).
        expect(lightning?.note).toContain('Tail —');
        expect(lightning?.note).toContain('Body 32×128');
        expect(lightning?.frames).toBe(6);
    });

    it('marks a stretch body as stretched', () => {
        const beam = beamGalleryRows(beams).find(row => row.key === 'Beam');

        expect(beam?.note).toContain('Body 32×1 stretch');
        // A <tile>×1 body is PRESENT — only 1×1 means absent — so the tail
        // it does have is reported rather than the body being dropped.
        expect(beam?.note).toContain('Tail 42×42');
    });

    it('takes its geometry from the first present layer, Tail → Body → Head', () => {
        const rows = beamGalleryRows(beams);

        // Beam has a tail, so the tail's 42×42 speaks for it…
        expect(rows.find(row => row.key === 'Beam')?.frameWidth).toBe(42);
        // …Lightning has none, so its body does.
        expect(rows.find(row => row.key === 'Lightning')?.frameHeight).toBe(128);
    });
});

describe('item gallery rows', () => {
    it('keys a row on the texture, because that is what the CDN path takes', () => {
        const rows = itemGalleryRows([
            { id: 'oran-berry', name: 'Oran Berry', category: 'food', texture: 'Berry_Oran.None' },
        ]);

        expect(rows[0].key).toBe('Berry_Oran.None');
        expect(rows[0].label).toBe('Oran Berry');
        expect(rows[0].note).toBe('oran-berry · food');
        expect(rows[0].animated).toBe(false);
        expect(rows[0].geometry).toBe('still');
    });
});

describe('filterGalleryRows', () => {
    const rows = sheetGalleryRows('objects', OBJECTS_MANIFEST.sheets);

    it('returns everything for an empty or whitespace query', () => {
        expect(filterGalleryRows(rows, '')).toHaveLength(rows.length);
        expect(filterGalleryRows(rows, '   ')).toHaveLength(rows.length);
    });

    it('matches anywhere in the key, not just at the front', () => {
        const flowers = filterGalleryRows(rows, 'flowers_town');

        expect(flowers.length).toBeGreaterThan(0);
        expect(flowers.every(row => row.key.toLowerCase().includes('flowers_town'))).toBe(true);
    });

    it('ignores case', () => {
        expect(filterGalleryRows(rows, 'ASSEMBLY').map(row => row.key)).toEqual(
            filterGalleryRows(rows, 'assembly').map(row => row.key),
        );
    });

    it('matches the note as well as the key and label', () => {
        const items = itemGalleryRows([
            { id: 'reviver-seed', name: 'Reviver Seed', category: 'seed', texture: 'Seed_Life.None' },
            { id: 'apple', name: 'Apple', category: 'food', texture: 'Food_Apple.None' },
        ]);

        // "food" appears in NEITHER key nor name — it is the category, which
        // the note carries. Searching by it is the whole reason the note is
        // part of the haystack.
        expect(filterGalleryRows(items, 'food').map(row => row.key)).toEqual([
            'Food_Apple.None',
        ]);
    });

    it('does not mutate the rows it was given', () => {
        const filtered = filterGalleryRows(rows, '');

        expect(filtered).not.toBe(rows);
        expect(filtered).toEqual(rows);
    });
});

describe('GalleryVerdictStore', () => {
    it('starts empty with no storage at all', () => {
        const store = new GalleryVerdictStore(null);

        expect(store.all()).toEqual({});
        expect(store.get('icons', 'Sleep.None')).toBeNull();
    });

    it('round-trips a verdict through storage, keyed by kind and key', () => {
        const storage = fakeStorage();
        const store = new GalleryVerdictStore(storage);

        store.set('icons', 'Sleep.None', 'good');

        expect(store.get('icons', 'Sleep.None')).toBe('good');
        expect(JSON.parse(storage.value!)).toEqual({
            [galleryVerdictKey('icons', 'Sleep.None')]: 'good',
        });
        // Reloading reads the same answer back.
        expect(new GalleryVerdictStore(storage).get('icons', 'Sleep.None')).toBe('good');
    });

    it('keeps the same key under two kinds apart', () => {
        const store = new GalleryVerdictStore(fakeStorage());

        store.set('icons', 'Tile_Signal.None', 'good');
        store.set('objects', 'Tile_Signal.None', 'unused');

        expect(store.get('icons', 'Tile_Signal.None')).toBe('good');
        expect(store.get('objects', 'Tile_Signal.None')).toBe('unused');
    });

    it('clears a verdict with null rather than storing one', () => {
        const storage = fakeStorage();
        const store = new GalleryVerdictStore(storage);

        store.set('beams', 'Lightning', 'wrong-split');
        store.set('beams', 'Lightning', null);

        expect(store.get('beams', 'Lightning')).toBeNull();
        expect(JSON.parse(storage.value!)).toEqual({});
    });

    it('drops values that are not verdicts — storage is hand-editable', () => {
        const storage = fakeStorage(
            JSON.stringify({ 'icons/Sleep.None': 'good', 'icons/Burn.None': 'looks fine to me' }),
        );

        const store = new GalleryVerdictStore(storage);

        expect(store.all()).toEqual({ 'icons/Sleep.None': 'good' });
    });

    it('survives junk in storage', () => {
        for (const junk of ['not json', '[]', 'null', '"good"']) {
            expect(new GalleryVerdictStore(fakeStorage(junk)).all()).toEqual({});
        }
    });

    it('offers exactly the three verdicts doc 30 §4 asks for', () => {
        expect([...GALLERY_VERDICTS]).toEqual(['good', 'wrong-split', 'unused']);
    });
});
