import { monDepth, SHADOW_DEPTH_GAP } from '../../../../features/town/scenes/district/district-plumbing';
import { standOnCell } from '../restaurant-map';
import { applyCustomerShadow, customerShadow, SEATED_SHADOW, tableDepth, WALKING_SHADOW, type ShadowTarget } from './seated-shadow';
import { TABLE_FOOD_DEPTH_LIFT } from './table-tops';

/** A café 9 cells wide with a round table at row 3, column 4. */
const W = 9;
const TABLE = 3 * W + 4;
/** The tablecloth's lift over its table (`restaurant.scene.ts`'s `drawTablecloth` depth). */
const CLOTH_LIFT = 0.0002;
/** A room piece drawn above its feet (`addRoomPiece`): the table art itself. */
const TABLE_ART_LIFT = 0.0001;

const STOOLS = {
    'side (left)': TABLE - 1,
    'side (right)': TABLE + 1,
    front: TABLE + W,
    back: TABLE - W,
} as const;

/** The body depth of a customer standing on `cell`, as `sortMonByFeet` sorts it. */
const bodyOn = (cell: number) => monDepth(standOnCell(W, cell));

describe('customerShadow', () => {
    const table = tableDepth(TABLE, W);

    it('is the table row the furniture sorts at, under the cloth and the food', () => {
        expect(CLOTH_LIFT).toBeGreaterThan(0);
        expect(TABLE_FOOD_DEPTH_LIFT).toBeGreaterThan(CLOTH_LIFT);
        // Any cell of the row gives the same table depth.
        expect(tableDepth(3 * W, W)).toBe(table);
    });

    for (const [name, seat] of Object.entries(STOOLS)) {
        it(`puts a ${name}-stool shadow under the table, its cloth and its food`, () => {
            const body = bodyOn(seat);
            const look = customerShadow(body, table);
            expect(look.depth).toBeLessThan(table);
            expect(look.depth).toBeLessThan(table + TABLE_ART_LIFT);
            expect(look.depth).toBeLessThan(table + CLOTH_LIFT);
            expect(look.depth).toBeLessThan(table + TABLE_FOOD_DEPTH_LIFT);
            // Still under its own body, and never as far as the row behind the table's.
            expect(look.depth).toBeLessThan(body);
            expect(look.depth).toBeGreaterThan(tableDepth(TABLE - W, W) - SHADOW_DEPTH_GAP);
            expect(look.scale).toBe(SEATED_SHADOW.scale);
            expect(look.alpha).toBe(SEATED_SHADOW.alpha);
        });
    }

    it('was over the table before for a side and a front stool (the bug)', () => {
        expect(bodyOn(STOOLS['side (left)']) - SHADOW_DEPTH_GAP).toBeGreaterThan(table + TABLE_FOOD_DEPTH_LIFT);
        expect(bodyOn(STOOLS.front) - SHADOW_DEPTH_GAP).toBeGreaterThan(table + TABLE_FOOD_DEPTH_LIFT);
    });

    it('keeps a back-stool shadow one notch under its body, which is already under the table', () => {
        const body = bodyOn(STOOLS.back);
        expect(customerShadow(body, table).depth).toBeCloseTo(body - SHADOW_DEPTH_GAP, 10);
    });

    it('is smaller and fainter seated than walking, and a walker a little lighter than a plain shadow', () => {
        expect(SEATED_SHADOW.scale).toBeLessThan(WALKING_SHADOW.scale);
        expect(SEATED_SHADOW.alpha).toBeLessThan(WALKING_SHADOW.alpha);
        expect(WALKING_SHADOW.alpha).toBeLessThan(1);
    });

    for (const cell of [TABLE - 1, TABLE + W, TABLE - W, 0, 7 * W + 2]) {
        it(`keeps a walking shadow at body − gap (cell ${cell})`, () => {
            const body = bodyOn(cell);
            expect(customerShadow(body, null)).toEqual({ depth: body - SHADOW_DEPTH_GAP, ...WALKING_SHADOW });
        });
    }
});

describe('applyCustomerShadow', () => {
    function shadow(): ShadowTarget & { calls: string[] } {
        const calls: string[] = [];
        const s = {
            depth: 0,
            scaleX: 1,
            scaleY: 1,
            alpha: 1,
            calls,
            setDepth(depth: number) {
                calls.push('depth');
                s.depth = depth;
                return s;
            },
            setScale(scale: number) {
                calls.push('scale');
                s.scaleX = scale;
                s.scaleY = scale;
                return s;
            },
            setAlpha(alpha: number) {
                calls.push('alpha');
                s.alpha = alpha;
                return s;
            },
        };
        return s;
    }

    it('writes the look, and nothing again while it holds', () => {
        const s = shadow();
        const look = customerShadow(bodyOn(TABLE + 1), tableDepth(TABLE, W));
        applyCustomerShadow(s, look);
        expect([s.depth, s.scaleX, s.scaleY, s.alpha]).toEqual([look.depth, look.scale, look.scale, look.alpha]);
        expect(s.calls).toEqual(['depth', 'scale', 'alpha']);
        applyCustomerShadow(s, look);
        expect(s.calls).toHaveLength(3);
    });

    it('puts a guest who stands up back to the walking look', () => {
        const s = shadow();
        const body = bodyOn(TABLE + 1);
        applyCustomerShadow(s, customerShadow(body, tableDepth(TABLE, W)));
        applyCustomerShadow(s, customerShadow(body, null));
        expect([s.depth, s.scaleX, s.alpha]).toEqual([body - SHADOW_DEPTH_GAP, WALKING_SHADOW.scale, WALKING_SHADOW.alpha]);
    });
});
