import { ITEM_REGISTRY } from './item-registry';
import { itemIconChain } from '../lib/items/item-icon';

/**
 * The berry and seed icon audit (phearow's list, "Fix Item Icons (Berries
 * and Seeds)"; owner, 2026-12-04: audit them against the registry and list
 * the bad ones).
 *
 * Every `berry` and `seed` row is a line below, with the sprite it wears
 * and the verdict on it. Its art order is
 * `docs/art/orders/2026-12-04-berry-seed-icons.md`, and `order` is that
 * file's row number. The audit was taken against PMDODump's sprites
 * (`RawAsset/Item`: 35 berry, 7 seed and 5 herb sprites, the same 287 files
 * the CDN's `item/` mirrors) and against PMDO's own item-to-sprite
 * assignments (`DumpAsset/Data/Item/*.json`, field `Sprite`):
 *
 *   - **own**: the picture is this row's alone among berries and seeds.
 *     For a berry it is the sprite of its own name. For a seed it is PMDO's
 *     assignment, or a sprite nothing else on this shelf wears.
 *   - **shared**: a seed wearing another seed's sprite, so the bag shows
 *     two seeds as one picture (Sleep, Doom and Blinker are one dark-blue
 *     seed). PMDO shares some of these too, but a player cannot tell them
 *     apart at a glance.
 *
 * A seed wears the seed sprite, the Reviver Seed's shape, in whichever of
 * its seven colors (owner, 2026-12-09). Totter, Violent, Vile, Quick and
 * Life wore the dump's `Herb_*` sprites until then, which are leaves (PMDO's
 * White, Mental and Power Herb), and now share a seed color until their own
 * recolors land. The Life Seed's landed first (owner, 2026-12-24: rose). It
 * is the row's `icon`, drawn ahead of the blue `texture` it shared with the
 * Heal Seed, which shows until the file is on the CDN.
 *
 * Pecha, Cheri, Chesto, Rawst and Aspear were the order's rows 1 to 5,
 * berries the dump draws no sprite for, wearing another berry's. Their own
 * icons were made with PixelLab in the style of `Berry_Oran` and published on
 * 2026-12-07, so every berry is `own` now.
 *
 * The lookalikes (doc 06 §3.12) are the one exception, on purpose:
 *
 *   - **disguise**: a lookalike wearing its counterpart's sprite, because
 *     looking like that item is its whole point (the Oren Berry is an Oran
 *     Berry in the bag). It is never ordered art of its own. A lookalike a
 *     player drew a near copy for (painnodanna, 2026-12-16) draws that
 *     `icon` first, and the counterpart's sprite stays its `texture`, behind
 *     it in `itemIconChain`; the Dropeye Seed has none and wears the sprite
 *     alone.
 *
 * The bag, the shops and the dungeon floor all draw the same picture: none of
 * these rows has `objects/` art ahead of it in `itemIconChain`, and the
 * floor reads the same chain (`floor-item-art.ts`), which the first test
 * holds.
 *
 * When art lands, the row's `texture` changes in `item-registry.ts`, this
 * spec fails on that row, and the fix is the new texture here with
 * `verdict: 'own'` and no `order`.
 */
type Verdict = 'own' | 'shared' | 'disguise';

interface IconAuditRow {
    texture: string;
    verdict: Verdict;
    /** The art order's row number. Every row that is not `own` has one. */
    order?: number;
    /** Drawn ahead of `texture`: the item's own `icon`, or a disguise row's near copy (`lookalike.icon`). */
    icon?: string;
}

const AUDIT: Record<string, IconAuditRow> = {
    oran_berry: { texture: 'Berry_Oran.None', verdict: 'own' },
    sitrus_berry: { texture: 'Berry_Sitrus.None', verdict: 'own' },
    lum_berry: { texture: 'Berry_Lum.None', verdict: 'own' },
    leppa_berry: { texture: 'Berry_Leppa.None', verdict: 'own' },
    pecha_berry: { texture: 'Berry_Pecha.None', verdict: 'own' },
    cheri_berry: { texture: 'Berry_Cheri.None', verdict: 'own' },
    chesto_berry: { texture: 'Berry_Chesto.None', verdict: 'own' },
    rawst_berry: { texture: 'Berry_Rawst.None', verdict: 'own' },
    aspear_berry: { texture: 'Berry_Aspear.None', verdict: 'own' },

    reviver_seed: { texture: 'Seed_Yellow.None', verdict: 'own' },
    blast_seed: { texture: 'Seed_Red.None', verdict: 'own' },
    sleep_seed: { texture: 'Seed_DarkBlue.None', verdict: 'own' },
    stun_seed: { texture: 'Seed_Brown.None', verdict: 'own' },
    warp_seed: { texture: 'Seed_Green.None', verdict: 'own' },
    heal_seed: { texture: 'Seed_Blue.None', verdict: 'own' },
    joy_seed: { texture: 'Seed_White.None', verdict: 'own' },
    doom_seed: { texture: 'Seed_DarkBlue.None', verdict: 'shared', order: 6 },
    blinker_seed: { texture: 'Seed_DarkBlue.None', verdict: 'shared', order: 7 },
    eyedrop_seed: { texture: 'Seed_Blue.None', verdict: 'shared', order: 8 },
    golden_seed: { texture: 'Seed_Yellow.None', verdict: 'shared', order: 9 },
    max_reviver_seed: { texture: 'Seed_White.None', verdict: 'shared', order: 10 },
    totter_seed: { texture: 'Seed_Red.None', verdict: 'shared', order: 11 },
    violent_seed: { texture: 'Seed_Red.None', verdict: 'shared', order: 12 },
    vile_seed: { texture: 'Seed_DarkBlue.None', verdict: 'shared', order: 13 },
    quick_seed: { texture: 'Seed_Green.None', verdict: 'shared', order: 14 },
    life_seed: { texture: 'Seed_Blue.None', verdict: 'own', icon: 'item/Seed_Life.None.png' },
    plain_seed: { texture: 'Seed_Brown.None', verdict: 'shared', order: 16 },

    oren_berry: { texture: 'Berry_Oran.None', verdict: 'disguise', icon: 'item/Berry_Oren.None.png' },
    dough_seed: { texture: 'Seed_DarkBlue.None', verdict: 'disguise', icon: 'item/Seed_Dough.None.png' },
    dropeye_seed: { texture: 'Seed_Blue.None', verdict: 'disguise' },
    slip_seed: { texture: 'Seed_DarkBlue.None', verdict: 'disguise', icon: 'item/Seed_Slip.None.png' },
    reviser_seed: { texture: 'Seed_Yellow.None', verdict: 'disguise', icon: 'item/Seed_Reviser.None.png' },
    via_seed: { texture: 'Seed_DarkBlue.None', verdict: 'disguise', icon: 'item/Seed_Via.None.png' },
};

const shelf = Object.values(ITEM_REGISTRY).filter(def => def.category === 'berry' || def.category === 'seed');
const rows = Object.entries(AUDIT);

/** What the row draws: its `icon` when it has one, else its `texture`. */
function pictureOf(row: IconAuditRow): string {
    return row.icon ?? `item/${row.texture}.png`;
}

/** `Pecha Berry` → `Berry_Pecha.None`, the sprite a berry's own art is named. */
function ownBerrySprite(name: string): string {
    return `Berry_${name.replace(/ Berry$/, '')}.None`;
}

describe('berry and seed icons (the audit, docs/art/orders/2026-12-04-berry-seed-icons.md)', () => {
    it('audits every berry and seed row, and its line is what the bag and the floor draw', () => {
        expect(shelf.map(def => def.id).sort()).toEqual(Object.keys(AUDIT).sort());
        for (const def of shelf) {
            expect({ id: def.id, texture: def.texture }).toEqual({ id: def.id, texture: AUDIT[def.id].texture });
            const icon = AUDIT[def.id].icon;
            expect({ id: def.id, icon: def.icon ?? def.lookalike?.icon }).toEqual({ id: def.id, icon });
            const sprite = { path: `item/${def.texture}.png`, strip: false };
            expect(itemIconChain(def.id)).toEqual(icon ? [{ path: icon, strip: false }, sprite] : [sprite]);
        }
    });

    it('gives each sprite at most one own row, and a berry its own name', () => {
        const owners = new Map<string, string>();
        for (const [id, row] of rows.filter(([, r]) => r.verdict === 'own')) {
            expect({ id, sharedWith: owners.get(pictureOf(row)) }).toEqual({ id, sharedWith: undefined });
            owners.set(pictureOf(row), id);
            const def = ITEM_REGISTRY[id];
            if (def.category === 'berry') expect(row.texture).toBe(ownBerrySprite(def.name));
        }
    });

    it('holds each verdict to what the row really wears', () => {
        const ownPictures = new Set(rows.filter(([, r]) => r.verdict === 'own').map(([, r]) => pictureOf(r)));
        for (const [id, row] of rows) {
            const def = ITEM_REGISTRY[id];
            const facts = { id, verdict: row.verdict, texture: row.texture };
            if (row.verdict === 'shared') {
                expect({ ...facts, ok: def.category === 'seed' && ownPictures.has(pictureOf(row)) }).toEqual({ ...facts, ok: true });
            }
            if (row.verdict === 'disguise') {
                const of = def.lookalike && 'of' in def.lookalike ? def.lookalike.of : undefined;
                expect({ ...facts, ok: of !== undefined && ITEM_REGISTRY[of].texture === row.texture }).toEqual({ ...facts, ok: true });
            }
        }
    });

    it('dresses every seed in the seed sprite the Reviver Seed wears, never a herb leaf', () => {
        const reviverFamily = /^Seed_[A-Za-z]+\.None$/;
        expect(ITEM_REGISTRY['reviver_seed'].texture).toMatch(reviverFamily);
        const offFamily = shelf
            .filter(def => def.category === 'seed' && !reviverFamily.test(def.texture))
            .map(def => ({ id: def.id, texture: def.texture }));
        expect(offFamily).toEqual([]);
    });

    it('numbers every bad row once in the art order, and no own row', () => {
        const bad = rows.filter(([, r]) => r.verdict === 'shared');
        expect(rows.filter(([, r]) => r.verdict !== 'shared' && r.order !== undefined)).toEqual([]);
        // A row keeps the order file's number after the rows ahead of it land
        // (Pecha to Aspear, 1 to 5, on 2026-12-07), so the numbers left have
        // gaps; each is still a row of its own.
        const orders = bad.map(([, r]) => r.order);
        expect(orders.filter(n => !Number.isInteger(n) || (n ?? 0) < 1)).toEqual([]);
        expect(new Set(orders).size).toBe(orders.length);
    });
});
