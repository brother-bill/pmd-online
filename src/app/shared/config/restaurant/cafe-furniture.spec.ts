import { getFurnitureDef } from '../furniture-registry';
import { CAFE_FURNITURE, CAFE_FURNITURE_IDS } from './cafe-furniture';

/**
 * The café draws real object sheets (R21): every row names a catalogue piece
 * with a still PNG on the CDN — never a placeholder, never an animated strip
 * a `load.image` would squash — and the stand-ins are the art still owed to
 * #688, pinned here so a painted sheet landing is a visible change.
 */
describe('café furniture art (R21)', () => {
    it('draws every row from a real, still object sheet', () => {
        for (const id of CAFE_FURNITURE_IDS) {
            const def = getFurnitureDef(id);
            expect(def, id).toBeDefined();
            expect(def!.placeholder, id).toBeFalsy();
            expect(def!.animated, id).toBeFalsy();
            expect(def!.baseTexture, id).toMatch(/^[A-Za-z_]+\.(None|Flip)$/);
        }
    });

    it('gives tables, seats, crates and counters their own art', () => {
        for (const kind of ['table', 'seat', 'crate', 'counter'] as const) {
            expect(CAFE_FURNITURE[kind]?.standIn, kind).toBeUndefined();
        }
    });

    it('lists the stations still standing in for their own art (#688)', () => {
        const owed = Object.entries(CAFE_FURNITURE)
            .filter(([, art]) => art?.standIn)
            .map(([kind]) => kind)
            .sort();
        expect(owed).toEqual(['bell', 'bin', 'board', 'hatch', 'pass', 'press', 'rack', 'sink', 'stove']);
    });
});

describe('the kitchen reads as a kitchen (R23)', () => {
    it('stands every stand-in station on the counter block — never a chair, a stump or a plant pot', () => {
        for (const [kind, art] of Object.entries(CAFE_FURNITURE)) {
            if (!art?.standIn) continue;
            expect(art.furniture, kind).toBe(CAFE_FURNITURE.counter!.furniture);
            expect(getFurnitureDef(art.furniture)!.category, kind).not.toMatch(/^(seating|plants)$/);
        }
    });
});
