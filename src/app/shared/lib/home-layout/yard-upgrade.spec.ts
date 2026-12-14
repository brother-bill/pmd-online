import { PutHomeRequestSchema } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../config/furniture-registry';
import { HOME_TIER_COUNT } from '../../config/home.config';
import { YARD_PLOTS, campYardLimit, yardHolds, yardPlotExteriorSlots } from '../../config/home/yard-plots.config';
import { CAMP_IDS } from '../../config/terrain-registry';
import { growHomeRooms } from './home-growth';
import {
    EXTERIOR_ID,
    exteriorSize,
    exteriorSlotCap,
    nextYardPlot,
    ownedYardPlot,
    roomSlotCap,
    roomsForTier,
    savedSize,
    slotCap,
    validatePlacement,
    yardDoorCell,
    yardShape,
} from './placement';
import type { PlacedItem, RoomLayout } from './placement';
import { boundHomeSnapshot, homeSnapshotBytes, sanitizeHomeSnapshot } from '../home-snapshot/home-snapshot';
import type { HomeSnapshot } from '../home-snapshot/home-snapshot';

/**
 * The shared yard-upgrade model (#4606): the sizes, what a saved yard owns,
 * the outdoor cap that comes with it, and growing a saved yard to a bought
 * size without moving anything on the ground.
 */

const tiers = Array.from({ length: HOME_TIER_COUNT }, (_, tier) => tier);
const plot = (id: string) => YARD_PLOTS.find(row => row.id === id)!;

describe('yardShape (#4606)', () => {
    it('is the tier\'s own size when nothing larger is saved', () => {
        for (const tier of tiers) {
            expect(yardShape(tier)).toEqual(exteriorSize(tier));
            expect(yardShape(tier, null)).toEqual(exteriorSize(tier));
            expect(yardShape(tier, { w: 1, h: 1 })).toEqual(exteriorSize(tier));
        }
    });

    it('takes the larger of the tier and the saved yard, side by side', () => {
        expect(yardShape(1, { w: 9, h: 9 })).toEqual({ w: 9, h: 9 });
        expect(yardShape(1, { w: 13, h: 9 })).toEqual({ w: 13, h: 9 });
        // A pre-radius 8×4 yard keeps its width and gains the tier's depth.
        expect(yardShape(1, { w: 8, h: 4 })).toEqual({ w: 8, h: 7 });
        expect(yardShape(4, { w: 15, h: 9 })).toEqual({ w: 15, h: 13 });
    });

    it('ignores a side that is not a whole positive number', () => {
        expect(yardShape(1, { w: Number.NaN, h: 9 })).toEqual({ w: 7, h: 9 });
        expect(yardShape(1, { w: -9, h: 0 })).toEqual({ w: 7, h: 7 });
        expect(yardShape(1, { w: 9.5, h: 9 })).toEqual({ w: 7, h: 9 });
    });

    it('leaves exteriorSize meaning the tier\'s size alone', () => {
        expect(tiers.map(tier => exteriorSize(tier).w)).toEqual(BALANCE.yardRadiusByTier.map(r => r * 2 + 1));
    });
});

describe('ownedYardPlot and nextYardPlot (#4606)', () => {
    it('owns nothing on the tier default and offers the first size', () => {
        expect(ownedYardPlot(1)).toBeUndefined();
        expect(ownedYardPlot(1, exteriorSize(1))).toBeUndefined();
        expect(nextYardPlot(1, exteriorSize(1), 'forest')?.id).toBe('ring');
    });

    it('reads the owned size off the saved yard, and offers the next one', () => {
        expect(ownedYardPlot(1, { w: 9, h: 9 })?.id).toBe('ring');
        expect(nextYardPlot(1, { w: 9, h: 9 }, 'forest')?.id).toBe('farm-strip');
        expect(ownedYardPlot(1, { w: 13, h: 9 })?.id).toBe('farm-strip');
        expect(nextYardPlot(1, { w: 13, h: 9 }, 'forest')?.id).toBe('wide');
        expect(ownedYardPlot(1, { w: 13, h: 13 })?.id).toBe('wide');
        // `full` is on sale since the 3D camp draws it (#4606), so a `wide` yard is offered it…
        expect(nextYardPlot(1, { w: 13, h: 13 }, 'forest')?.id).toBe('full');
        // …and a yard that holds it owns it. Past it, the camp decides
        // (#6142): the Forest sells the 17×17 and the 19×19, and the Garden
        // stops at 15×15.
        expect(ownedYardPlot(1, { w: 15, h: 15 })?.id).toBe('full');
        expect(nextYardPlot(1, { w: 15, h: 15 }, 'forest')?.id).toBe('broad');
        expect(ownedYardPlot(1, { w: 17, h: 17 })?.id).toBe('broad');
        expect(nextYardPlot(1, { w: 17, h: 17 }, 'forest')?.id).toBe('grand');
        expect(nextYardPlot(1, { w: 19, h: 19 }, 'forest')).toBeUndefined();
        expect(nextYardPlot(1, { w: 15, h: 15 }, 'garden')).toBeUndefined();
    });

    it('owns the largest size the yard holds, not one it only half holds', () => {
        expect(ownedYardPlot(1, { w: 15, h: 9 })?.id).toBe('farm-strip');
        expect(ownedYardPlot(1, { w: 9, h: 15 })?.id).toBe('ring');
        expect(nextYardPlot(1, { w: 9, h: 15 }, 'forest')?.id).toBe('farm-strip');
    });

    it('counts a tier default that is already as big as a size as owning it', () => {
        // Tier 4's yard is 13×13: the 7×7 default (#4606) changed tiers 0-2 only.
        expect(exteriorSize(4)).toEqual({ w: 13, h: 13 });
        expect(ownedYardPlot(4)?.id).toBe('wide');
        expect(nextYardPlot(4, undefined, 'forest')?.id).toBe('full');
    });

    it('owns each size once grown to it, and is offered the next size the camp sells', () => {
        for (const terrain of CAMP_IDS) {
            const limit = campYardLimit(terrain);
            for (const [index, row] of YARD_PLOTS.entries()) {
                const yard = { w: row.w, h: row.h };
                expect(ownedYardPlot(1, yard)?.id).toBe(row.id);
                const next = YARD_PLOTS.slice(index + 1).find(later => later.offered && yardHolds(limit, later));
                expect(nextYardPlot(1, yard, terrain)?.id, `${terrain} ${row.id}`).toBe(next?.id);
            }
        }
    });

    it('never offers a row past the camp\'s limit: 19×19 on Forest, Snow, Cliff, Canyon and Cave Stop, 17×17 on the Spring, 15×15 on the Garden (#6142)', () => {
        const limits = { snow: 'grand', cliff: 'grand', canyon: 'grand', cavestop: 'grand', spring: 'broad', forest: 'grand', garden: 'full' };
        for (const terrain of CAMP_IDS) {
            const limit = campYardLimit(terrain);
            expect(limit.id, terrain).toBe(limits[terrain]);
            expect(nextYardPlot(1, { w: limit.w, h: limit.h }, terrain), terrain).toBeUndefined();
            for (const tier of tiers) {
                for (const yard of [exteriorSize(tier), ...YARD_PLOTS]) {
                    const next = nextYardPlot(tier, yard, terrain);
                    if (next) expect(yardHolds(campYardLimit(terrain), next), `${terrain} tier ${tier} ${yard.w}×${yard.h}`).toBe(true);
                }
            }
        }
    });

    it('still owns a row past the camp\'s limit a yard already holds, and offers nothing', () => {
        // A yard grown on a camp that held it, then moved to one that does not.
        expect(ownedYardPlot(1, { w: 19, h: 19 })?.id).toBe('grand');
        expect(nextYardPlot(1, { w: 19, h: 19 }, 'spring')).toBeUndefined();
        expect(nextYardPlot(1, { w: 17, h: 17 }, 'garden')).toBeUndefined();
    });
});

describe('exteriorSlotCap and slotCap (#4606)', () => {
    it('keeps slotCap reading the tier tables as before', () => {
        for (const tier of tiers) {
            expect(slotCap(tier, true)).toBe(BALANCE.homeExteriorSlotsByTier[tier]);
            expect(slotCap(tier, false)).toBe(BALANCE.homeSlotsByTier[tier]);
        }
    });

    it('is the tier\'s cap on a yard that owns no size', () => {
        for (const tier of [0, 1, 2, 3]) {
            expect(exteriorSlotCap(tier)).toBe(slotCap(tier, true));
            expect(exteriorSlotCap(tier, exteriorSize(tier))).toBe(slotCap(tier, true));
        }
    });

    it('is the owned size\'s cap, and never below the tier\'s', () => {
        for (const tier of tiers) {
            for (const row of YARD_PLOTS) {
                const yard = { w: row.w, h: row.h };
                const owned = ownedYardPlot(tier, yard)!;
                const cap = exteriorSlotCap(tier, yard);
                expect(cap, `${row.id} at tier ${tier}`).toBe(Math.max(slotCap(tier, true), yardPlotExteriorSlots(owned.id)));
                expect(cap).toBeGreaterThanOrEqual(slotCap(tier, true));
            }
        }
        expect(exteriorSlotCap(1, { w: 9, h: 9 })).toBe(8);
        expect(exteriorSlotCap(1, { w: 15, h: 15 })).toBe(20);
        // Tier 4's default (13×13) already holds `wide`, so a bought `ring`
        // reads as the larger size it sits inside.
        expect(exteriorSlotCap(4, { w: 9, h: 9 })).toBe(yardPlotExteriorSlots('wide'));
    });

    it('gives a default yard the tier\'s cap at tiers 0-3, and tier 4 its 13×13 `wide` cap (#4606)', () => {
        expect([0, 1, 2, 3, 4].map(tier => exteriorSlotCap(tier, exteriorSize(tier)))).toEqual([4, 4, 8, 8, 16]);
    });

    it('is what roomSlotCap answers for the yard, and the tier\'s indoors', () => {
        for (const tier of tiers) {
            for (const yard of [exteriorSize(tier), ...YARD_PLOTS]) {
                expect(roomSlotCap(tier, { id: EXTERIOR_ID, w: yard.w, h: yard.h })).toBe(exteriorSlotCap(tier, yard));
                expect(roomSlotCap(tier, { id: 'main', w: yard.w, h: yard.h })).toBe(slotCap(tier, false));
            }
        }
    });

    it('is the cap validatePlacement applies when its context names none', () => {
        const flower = getFurnitureDef('flowers_town_3')!;
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 9, h: 9, placed: [] };
        const piece = { instanceId: 'f', furnitureId: flower.id, x: 0, y: 0, rot: 0 as const, layer: flower.layer };
        // Tier 1 grants 4, a 9×9 `ring` yard 8.
        expect(validatePlacement({ room: yard, tier: 1, placedInBucket: 7 }, piece)).toEqual({ ok: true });
        expect(validatePlacement({ room: yard, tier: 1, placedInBucket: 8 }, piece)).toEqual({ ok: false, reason: 'slots-full' });
        expect(validatePlacement({ room: yard, tier: 1, placedInBucket: 4, cap: 4 }, piece)).toEqual({ ok: false, reason: 'slots-full' });
    });

    it('rises with each size at the same tier', () => {
        for (const tier of tiers) {
            const caps = YARD_PLOTS.map(row => exteriorSlotCap(tier, { w: row.w, h: row.h }));
            for (let i = 1; i < caps.length; i++) expect(caps[i]).toBeGreaterThanOrEqual(caps[i - 1]);
        }
    });
});

describe('growHomeRooms to a bought yard (#4606)', () => {
    const cabin = { id: 'main', w: 8, h: 6, placed: [] };
    /** A tier-1 yard with a piece in every corner, one on the door and state on one. */
    const smallYard = {
        id: EXTERIOR_ID, w: 5, h: 5, keepsake: 'kept',
        placed: [
            { instanceId: 'a', x: 0, y: 0 },
            { instanceId: 'b', x: 4, y: 0 },
            { instanceId: 'c', x: 0, y: 4, state: { stage: 'bloom' } },
            { instanceId: 'd', x: 4, y: 4 },
            { instanceId: 'e', x: 2.5, y: 1.25 },
        ],
    };

    interface Yard { w: number; h: number; placed: { instanceId: string; x: number; y: number }[] }
    const yardOf = (rooms: Record<string, unknown>[]): Yard =>
        rooms.find(room => room['id'] === EXTERIOR_ID) as unknown as Yard;
    /** Each piece's place relative to the door, which is where the world puts it. */
    const worldOffsets = (yard: Yard) => {
        const door = yardDoorCell(yard);
        return Object.fromEntries(yard.placed.map(item => [item.instanceId, { x: item.x - door.x, y: item.y - door.y }]));
    };

    it('grows to every size and keeps every piece at the same world position', () => {
        const start = worldOffsets(smallYard);
        let stepped = growHomeRooms(1, [cabin, smallYard]);
        for (const row of YARD_PLOTS) {
            const direct = yardOf(growHomeRooms(1, [cabin, smallYard], row));
            expect(direct).toMatchObject({ w: row.w, h: row.h, keepsake: 'kept' });
            expect(worldOffsets(direct), `straight to ${row.id}`).toEqual(start);

            stepped = growHomeRooms(1, stepped, row);
            expect(yardOf(stepped)).toMatchObject({ w: row.w, h: row.h });
            expect(worldOffsets(yardOf(stepped)), `one size at a time to ${row.id}`).toEqual(start);
            expect(yardOf(stepped)).toEqual(direct);
        }
        expect(yardOf(stepped).placed[2]).toMatchObject({ state: { stage: 'bloom' } });
    });

    it('is idempotent, never shrinks and leaves the interior alone', () => {
        const ring = growHomeRooms(1, [cabin, smallYard], plot('ring'));
        expect(growHomeRooms(1, ring, plot('ring'))).toEqual(ring);
        // Growing again with no target, or a smaller one, keeps the bought size.
        expect(growHomeRooms(1, ring)).toEqual(ring);
        const wide = growHomeRooms(1, ring, plot('wide'));
        expect(growHomeRooms(1, wide, plot('ring'))).toEqual(wide);
        expect(wide[0]).toEqual(growHomeRooms(1, [cabin, smallYard])[0]);
        expect(smallYard.placed[0]).toEqual({ instanceId: 'a', x: 0, y: 0 });
    });

    it('takes the larger of tier, saved and target side by side', () => {
        // Tier 4's own yard is 13×13 today, deeper than the farm strip.
        expect(yardOf(growHomeRooms(4, [cabin], plot('farm-strip')))).toMatchObject({ w: 13, h: 13 });
        expect(yardOf(growHomeRooms(1, [cabin, { ...smallYard, w: 15, h: 5 }], plot('ring')))).toMatchObject({ w: 15, h: 9 });
        // A yard with nothing saved is created at the target.
        expect(yardOf(growHomeRooms(1, [cabin], plot('wide')))).toEqual({ id: EXTERIOR_ID, w: 13, h: 13, placed: [] });
    });

    it('leaves a tier-0 save alone: a campsite has no editable yard', () => {
        expect(growHomeRooms(0, [], plot('full'))).toEqual([]);
        expect(growHomeRooms(0, [cabin, smallYard], plot('full'))).toEqual([cabin, smallYard]);
    });

    it('changes nothing for a caller that passes no target', () => {
        for (const tier of tiers) {
            expect(growHomeRooms(tier, [cabin, smallYard], undefined)).toEqual(growHomeRooms(tier, [cabin, smallYard]));
        }
    });
});

describe('the fullest home at the largest yard (#4606)', () => {
    const tier = HOME_TIER_COUNT - 1;
    // The table's last row (19×19), not the largest any camp sells today: the
    // wire has to carry every row before any camp is raised to it (#6142).
    const largest = YARD_PLOTS[YARD_PLOTS.length - 1];
    const objects = Object.keys(FURNITURE_REGISTRY).filter(id => FURNITURE_REGISTRY[id].layer === 'object').sort();
    /** Every standing piece the house takes, and every one the yard takes, in catalog order. */
    const catalog = {
        indoor: objects.filter(id => !FURNITURE_REGISTRY[id].yardOnly),
        outdoor: objects.filter(id => FURNITURE_REGISTRY[id].outdoors),
    };
    /** The same lists with the longest id first: the heaviest row the catalog can write. */
    const longestFirst = (ids: string[]) => [...ids].sort((a, b) => b.length - a.length || a.localeCompare(b));
    const heaviest = { indoor: longestFirst(catalog.indoor).slice(0, 1), outdoor: longestFirst(catalog.outdoor).slice(0, 1) };

    /** A piece off the grid at a free heading (doc 73), the longest pose the wire carries. */
    const piece = (furnitureId: string, counter: number, size: { w: number; h: number }, i: number): PlacedItem => ({
        instanceId: `${furnitureId}-${counter}`,
        furnitureId,
        x: (i % size.w) + 0.4375,
        y: (Math.floor(i / size.w) % size.h) + 0.8125,
        rot: 3,
        heading: 271,
        layer: 'object',
    });

    /** Every slot the tier and the largest yard allow, filled from `ids`. */
    function fullestHome(ids: { indoor: string[]; outdoor: string[] }): HomeSnapshot {
        const [main, ext] = roomsForTier(tier);
        const interiorCap = slotCap(tier, false);
        const inMain = Math.ceil(interiorCap * (main.w * main.h) / (main.w * main.h + ext.w * ext.h));
        const yardCap = exteriorSlotCap(tier, largest);
        let counter = 1000;
        const swatch = { tileset: 'x'.repeat(32), variant: '0' };
        const room = (id: string, size: { w: number; h: number }, from: string[], count: number): RoomLayout => ({
            id, ...size,
            placed: Array.from({ length: count }, (_, i) => piece(from[i % from.length], counter++, size, i)),
        });
        return {
            tier,
            terrain: 'forest',
            house: 'house',
            rooms: [
                { ...room('main', main, ids.indoor, inMain), wallpaper: swatch, floor: swatch },
                { ...room('ext', ext, ids.indoor, interiorCap - inMain), wallpaper: swatch, floor: swatch },
                room(EXTERIOR_ID, { w: largest.w, h: largest.h }, ids.outdoor, yardCap),
            ],
            residents: Array.from({ length: BALANCE.homeResidentsByTier[tier] }, () => ({ species: 'Crabominable', shiny: true })),
            // Japanese is three bytes a character on the wire.
            teamName: 'あ'.repeat(32),
            leaderSpecies: 'Crabominable',
            badge: '🏆',
            rankTier: 10,
            visibility: 'public',
            updatedAt: '2026-11-22T00:00:00.000Z',
        };
    }

    it('places every slot the tier and the largest size allow', () => {
        const home = fullestHome(catalog);
        expect(home.rooms[0].placed.length + home.rooms[1].placed.length).toBe(slotCap(tier, false));
        expect(home.rooms[2]).toMatchObject({ w: 19, h: 19 });
        expect(home.rooms[2].placed).toHaveLength(yardPlotExteriorSlots(largest.id));
    });

    it('fits homeSnapshotMaxBytes through boundHomeSnapshot with nothing trimmed', () => {
        const home = fullestHome(catalog);
        const bytes = homeSnapshotBytes(home);
        expect(bytes, `${bytes} bytes`).toBeLessThanOrEqual(BALANCE.homeSnapshotMaxBytes);
        expect(boundHomeSnapshot(home)).toEqual(home);
    });

    it('keeps the whole house and the 19×19 yard when every piece has the longest id', () => {
        // The bound's own worst case: it drops the residents, then the yard's
        // last pieces, and never a room or an indoor piece, so a visitor still
        // walks the full house and the full yard.
        const home = fullestHome(heaviest);
        const bounded = boundHomeSnapshot(home);
        expect(homeSnapshotBytes(bounded)).toBeLessThanOrEqual(BALANCE.homeSnapshotMaxBytes);
        expect(bounded.rooms.map(room => [room.id, room.w, room.h])).toEqual(home.rooms.map(room => [room.id, room.w, room.h]));
        expect(bounded.rooms.slice(0, 2)).toEqual(home.rooms.slice(0, 2));
        expect(bounded.rooms[2].placed.length).toBeGreaterThan(slotCap(tier, true) / 2);
    });

    it('survives the visitor sanitiser and api-time\'s PUT schema at 19×19', () => {
        for (const ids of [catalog, heaviest]) {
            const home = JSON.parse(JSON.stringify(fullestHome(ids))) as HomeSnapshot;
            const read = sanitizeHomeSnapshot(home)!;
            expect(read.rooms.map(room => [room.id, room.w, room.h, room.placed.length]))
                .toEqual(home.rooms.map(room => [room.id, room.w, room.h, room.placed.length]));
            const parsed = PutHomeRequestSchema.safeParse(home);
            expect(parsed.error?.issues ?? []).toEqual([]);
        }
    });
});

describe('savedSize (#4606)', () => {
    it('reads a saved room\'s sides off its raw record for yardShape', () => {
        expect(savedSize(undefined)).toBeNull();
        expect(savedSize(null)).toBeNull();
        expect(savedSize({ id: 'yard', w: 13, h: 9 })).toEqual({ w: 13, h: 9 });
        expect(yardShape(1, savedSize({ id: 'yard', w: 13, h: 9 }))).toEqual({ w: 13, h: 9 });
        // A side that is not a number is ignored, not trusted.
        expect(yardShape(1, savedSize({ id: 'yard', w: '13', h: 9 }))).toEqual({ w: 7, h: 9 });
        expect(yardShape(1, savedSize({ id: 'yard' }))).toEqual(exteriorSize(1));
    });
});
