import { ACCESSORY_FIT_FACINGS, ACCESSORY_FIT_MAX_TOKENS, HOME_LAYOUT_RULES_MAX, HOME_LIMITS, PmdHomeSchema } from '@singularity/pmd-contracts';
import type { AccessoryFit } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { getFurnitureDef } from '../../config/furniture-registry';
import { HOME_TIER_COUNT } from '../../config/home.config';
import { MODEL_HOMES } from '../../../features/home/config/model-homes';
import {
    DEFAULT_SWATCH_FPS,
    MAX_SWATCH_FPS,
    MIN_SWATCH_FPS,
} from '../../config/swatch-registry';
import {
    MAX_NAME_LENGTH,
    MAX_RESIDENT_ACCESSORIES,
    MAX_RESIDENT_FIT_TOKENS,
    MAX_SNAPSHOT_PLACED,
    MAX_SNAPSHOT_RESIDENTS,
    MAX_SNAPSHOT_ROOMS,
    MAX_TILESET_LENGTH,
    boundHomeSnapshot,
    homeResidentSnap,
    homeSnapshotBytes,
    normalizeVisibility,
    publishableHomeSnapshot,
    residentLook,
    sanitizeHomeSnapshot,
    sanitizePlaced,
} from './home-snapshot';
import type { HomeSnapshot } from './home-snapshot';
import { EXTERIOR_ID, PERCH_RULES, roomDoor, unreachableCells } from '../home-layout/placement';
import { resolveRoomEffects } from '../../../features/home/lib/room-effects';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * The MP-1 boundary (doc 22 §6): everything a peer or a server can say about
 * a house passes through `sanitizeHomeSnapshot`, so this spec is where
 * "visitors render, they never write" is actually proven.
 */

function validSnapshot(): HomeSnapshot {
    return {
        tier: 1,
        // The ground and the structure ride the snapshot since W5a (doc 33 §3).
        terrain: 'forest',
        house: 'house',
        rooms: [
            {
                id: 'main',
                w: 8,
                h: 6,
                placed: [
                    {
                        instanceId: 'chest-1',
                        furnitureId: 'chest',
                        x: 2,
                        y: 2,
                        rot: 0,
                        layer: 'object',
                    },
                ],
            },
        ],
        residents: [{ species: 'Bidoof', shiny: false }],
        teamName: 'Team Test',
        leaderSpecies: 'Pikachu',
        badge: '🥉',
        rankTier: 2,
        visibility: 'public',
        updatedAt: '2026-09-09T00:00:00.000Z',
    };
}

describe('sanitizeHomeSnapshot (doc 22 §6, MP-1)', () => {
    it('round-trips a well-formed snapshot', () => {
        const out = sanitizeHomeSnapshot(validSnapshot());
        expect(out).not.toBeNull();
        expect(out!.rooms[0].placed).toHaveLength(1);
        expect(out!.residents).toEqual([{ species: 'Bidoof', shiny: false }]);
        expect(out!.teamName).toBe('Team Test');
    });

    it.each([
        ['beau-plains', 'forest'],
        ['mt-cleft', 'cliff'],
        ['rub-a-dub-river', 'spring'],
        ['magma-cavern', 'forest'],
        ['moon', 'forest'],
    ] as const)('stands a host whose ground is %s on the %s camp (only camps are bases since 2026-11-05)', (terrain, camp) => {
        const out = sanitizeHomeSnapshot({ ...validSnapshot(), terrain });
        expect(out?.terrain).toBe(camp);
    });

    it('refuses anything that is not an object', () => {
        for (const junk of [null, undefined, 42, 'a home', [], true]) {
            expect(sanitizeHomeSnapshot(junk)).toBeNull();
        }
    });

    it('refuses a payload with no drawable room', () => {
        // "Nobody is home" must be a narrated state, not an empty void
        expect(sanitizeHomeSnapshot({ ...validSnapshot(), rooms: [] })).toBeNull();
        expect(sanitizeHomeSnapshot({ ...validSnapshot(), rooms: [{ w: 0, h: 0 }] })).toBeNull();
    });

    it('drops furniture this build does not know instead of trusting it', () => {
        const hostile = validSnapshot();
        hostile.rooms[0].placed.push({
            instanceId: 'x-1',
            furnitureId: 'definitely_not_a_real_piece',
            x: 1,
            y: 1,
            rot: 0,
            layer: 'object',
        });
        const out = sanitizeHomeSnapshot(hostile)!;
        expect(out.rooms[0].placed.map(p => p.furnitureId)).toEqual(['chest']);
    });

    it('takes the LAYER from the registry, never from the sender', () => {
        // A bookshelf claiming to be a walkable rug would draw a floor you
        // can walk through — depth and walkability are ours to decide.
        const lying = validSnapshot();
        lying.rooms[0].placed = [
            {
                instanceId: 'b-1',
                furnitureId: 'bookshelf',
                x: 1,
                y: 1,
                rot: 0,
                layer: 'rug',
            },
        ];
        const out = sanitizeHomeSnapshot(lying)!;
        expect(out.rooms[0].placed[0].layer).toBe(getFurnitureDef('bookshelf')!.layer);
    });

    it('drops pieces parked outside the room', () => {
        const outside = validSnapshot();
        outside.rooms[0].placed = [
            { instanceId: 'a', furnitureId: 'chest', x: 99, y: 1, rot: 0, layer: 'object' },
            { instanceId: 'b', furnitureId: 'chest', x: -4, y: 1, rot: 0, layer: 'object' },
            { instanceId: 'c', furnitureId: 'chest', x: 1, y: 999, rot: 0, layer: 'object' },
            { instanceId: 'd', furnitureId: 'chest', x: 1, y: 1, rot: 0, layer: 'object' },
        ];
        const out = sanitizeHomeSnapshot(outside)!;
        expect(out.rooms[0].placed.map(p => p.instanceId)).toEqual(['d']);
    });

    it('carries a room up to the contract\'s side and drops one past it (#6142)', () => {
        // The bought yard reaches past 16 a side now (17×17 and 19×19), so the
        // ceiling is the contract's `HOME_LIMITS.maxRoomSide`, not a copy.
        const side = HOME_LIMITS.maxRoomSide;
        expect(side).toBeGreaterThanOrEqual(19);
        const yard = (w: number, h: number) => ({ id: EXTERIOR_ID, w, h, placed: [] });
        const home = validSnapshot();
        home.rooms = [home.rooms[0], yard(19, 19), yard(side, side)];
        expect(sanitizeHomeSnapshot(home)!.rooms.map(room => [room.w, room.h])).toEqual([[8, 6], [19, 19], [side, side]]);
        home.rooms = [home.rooms[0], yard(side + 1, 9), yard(9, side + 1)];
        expect(sanitizeHomeSnapshot(home)!.rooms.map(room => [room.w, room.h])).toEqual([[8, 6]]);
    });

    // ─── surfaces, in both shapes (doc 31 §2.2, D3) ───

    it('carries an ANIMATED wallpaper and floor to the visitor', () => {
        // A wall that moves for the owner and is flat for the guest is the
        // same bug as a missing sofa: the room has to arrive whole.
        const moving = validSnapshot();
        moving.rooms[0].wallpaper = { sheet: 'Wall_CrystalCave1.None', fps: 6 };
        moving.rooms[0].floor = {
            sheet: 'Sea_Cradle.None',
            fps: 6,
            tileset: 'StormySea1',
            variant: '0',
        };
        const out = sanitizeHomeSnapshot(moving)!;
        expect(out.rooms[0].wallpaper).toEqual({ sheet: 'Wall_CrystalCave1.None', fps: 6 });
        expect(out.rooms[0].floor).toEqual({
            sheet: 'Sea_Cradle.None',
            fps: 6,
            tileset: 'StormySea1',
            variant: '0',
        });
        // …and the same room resolves the same effects on both devices.
        expect(resolveRoomEffects(out.rooms[0])).toEqual(
            resolveRoomEffects(moving.rooms[0]),
        );
    });

    it('still round-trips the static shape a pre-D3 home carries', () => {
        const classic = validSnapshot();
        classic.rooms[0].wallpaper = { tileset: 'TinyWoods', variant: '0' };
        const out = sanitizeHomeSnapshot(classic)!;
        expect(out.rooms[0].wallpaper).toEqual({ tileset: 'TinyWoods', variant: '0' });
    });

    it('clamps a hostile animation rate rather than registering it', () => {
        const hostile = validSnapshot();
        hostile.rooms[0].floor = { sheet: 'Sea_Cradle.None', fps: 100_000 } as never;
        expect(sanitizeHomeSnapshot(hostile)!.rooms[0].floor).toEqual({
            sheet: 'Sea_Cradle.None',
            fps: MAX_SWATCH_FPS,
        });

        const stopped = validSnapshot();
        stopped.rooms[0].floor = { sheet: 'Sea_Cradle.None', fps: -4 } as never;
        expect(sanitizeHomeSnapshot(stopped)!.rooms[0].floor).toEqual({
            sheet: 'Sea_Cradle.None',
            fps: MIN_SWATCH_FPS,
        });

        const silent = validSnapshot();
        silent.rooms[0].floor = { sheet: 'Sea_Cradle.None' } as never;
        expect(sanitizeHomeSnapshot(silent)!.rooms[0].floor).toEqual({
            sheet: 'Sea_Cradle.None',
            fps: DEFAULT_SWATCH_FPS,
        });
    });

    it('drops a surface that names neither a sheet nor an atlas', () => {
        const junk = validSnapshot();
        junk.rooms[0].wallpaper = { tileset: 'OnlyHalf' } as never;
        junk.rooms[0].floor = { fps: 12 } as never;
        const out = sanitizeHomeSnapshot(junk)!;
        expect(out.rooms[0].wallpaper).toBeUndefined();
        expect(out.rooms[0].floor).toBeUndefined();
    });

    it('truncates a sheet key rather than passing a payload through', () => {
        const flood = validSnapshot();
        flood.rooms[0].floor = { sheet: 'x'.repeat(4096), fps: 6 } as never;
        const floor = sanitizeHomeSnapshot(flood)!.rooms[0].floor as { sheet: string };
        expect(floor.sheet).toHaveLength(MAX_TILESET_LENGTH);
    });

    it('preserves the chest’s fourth rotation', () => {
        const spun = validSnapshot();
        spun.rooms[0].placed[0].rot = 3 as 0 | 1 | 2 | 3; // box rows now allow all four rotations
        expect(sanitizeHomeSnapshot(spun)!.rooms[0].placed[0].rot).toBe(3);
    });

    it('still clamps a rotation on a piece that only faces one way', () => {
        const spun = validSnapshot();
        spun.rooms[0].placed[0].furnitureId = 'sign';
        spun.rooms[0].placed[0].rot = 3;
        expect(getFurnitureDef('sign')!.rotations).toBe(1);
        expect(sanitizeHomeSnapshot(spun)!.rooms[0].placed[0].rot).toBe(0);
    });

    it('keeps a whole-tile row exactly as sent, with no heading added (doc 73 H1)', () => {
        const row = { instanceId: 'chest-1', furnitureId: 'chest', x: 2, y: 3, rot: 1, layer: 'object' };
        expect(sanitizePlaced(row, { w: 8, h: 6 })).toEqual(row);
        expect(sanitizePlaced(row, { w: 8, h: 6 })).not.toHaveProperty('heading');
    });

    it('puts an anchor off the grid on the 1/16-tile quantum rather than truncating it', () => {
        const row = { instanceId: 'chest-1', furnitureId: 'chest', x: 2.7, y: 3.53, rot: 0 };
        expect(sanitizePlaced(row, { w: 8, h: 6 })).toMatchObject({ x: 2.6875, y: 3.5 });
        // Still inside the room or not at all: the anchor is what is bounded.
        expect(sanitizePlaced({ ...row, x: 7.99 }, { w: 8, h: 6 })).toBeNull();
        expect(sanitizePlaced({ ...row, x: 7.9 }, { w: 8, h: 6 })).toMatchObject({ x: 7.875 });
        expect(sanitizePlaced({ ...row, x: -0.5 }, { w: 8, h: 6 })).toBeNull();
        expect(sanitizePlaced({ ...row, x: Number.NaN }, { w: 8, h: 6 })).toBeNull();
    });

    it('normalises a heading and writes rot from it, whatever rot was sent', () => {
        const row = { instanceId: 'chest-1', furnitureId: 'chest', x: 2, y: 2, rot: 0 };
        expect(sanitizePlaced({ ...row, heading: -90 }, { w: 8, h: 6 })).toMatchObject({ rot: 3, heading: 270 });
        expect(sanitizePlaced({ ...row, rot: 1, heading: 181.4 }, { w: 8, h: 6 })).toMatchObject({ rot: 2, heading: 181 });
        // A heading that is not a number is no heading: rot reads as before.
        const junk = sanitizePlaced({ ...row, rot: 1, heading: 'north' }, { w: 8, h: 6 })!;
        expect(junk.rot).toBe(1);
        expect(junk).not.toHaveProperty('heading');
        // One view: a heading nearest another turn is the authored front.
        expect(sanitizePlaced({ ...row, furnitureId: 'sign', heading: 90 }, { w: 8, h: 6 }))
            .toMatchObject({ rot: 0, heading: 0 });
    });

    it('keeps a top for a perch row only, and the row\'s own layer for anything else (#4859)', () => {
        const room = { w: 8, h: 6 };
        const doll = { instanceId: 'doll_eevee-1', furnitureId: 'doll_eevee', x: 3, y: 3, rot: 0, layer: 'surface' };
        expect(sanitizePlaced(doll, room)).toEqual({ ...doll, rules: PERCH_RULES });
        // On the floor it is what it always was.
        expect(sanitizePlaced({ ...doll, layer: 'object' }, room)).toEqual({ ...doll, layer: 'object' });
        // A perch row claims nothing else, and a row that is not one claims nothing at all.
        expect(sanitizePlaced({ ...doll, layer: 'rug' }, room)!.layer).toBe('object');
        expect(sanitizePlaced({ ...doll, layer: 'wall' }, room)!.layer).toBe('object');
        expect(sanitizePlaced({ ...doll, furnitureId: 'chest', layer: 'surface' }, room)!.layer).toBe('object');
        expect(sanitizePlaced({ ...doll, furnitureId: 'chest', layer: 'surface' }, room)).not.toHaveProperty('rules');
        // A row that is not perched carries no stamp, whatever was sent.
        expect(sanitizePlaced({ ...doll, layer: 'object', rules: 9 }, room)).not.toHaveProperty('rules');
        expect(sanitizePlaced({ ...doll, furnitureId: 'chest', layer: 'surface', rules: 2 }, room)).not.toHaveProperty('rules');
    });

    it('reads a perched row\'s stamp off the wire, and stamps only a row stored before the wire carried it (#4876)', () => {
        const room = { w: 8, h: 6 };
        const doll = { instanceId: 'doll_eevee-1', furnitureId: 'doll_eevee', x: 3, y: 3, rot: 0, layer: 'surface' };
        // As sent since #4876: the row's own stamp, today's or a later build's.
        expect(sanitizePlaced({ ...doll, rules: PERCH_RULES }, room)).toEqual({ ...doll, rules: PERCH_RULES });
        expect(sanitizePlaced({ ...doll, rules: 7 }, room)).toEqual({ ...doll, rules: 7 });
        expect(sanitizePlaced({ ...doll, rules: HOME_LAYOUT_RULES_MAX }, room)!.rules).toBe(HOME_LAYOUT_RULES_MAX);
        // Stored before #4876, when api-time's schema stripped it: the perch rules.
        expect(sanitizePlaced(doll, room)).toEqual({ ...doll, rules: PERCH_RULES });
        // A stamp a perched piece cannot have is no stamp.
        for (const rules of [1, 0, -2, 2.5, HOME_LAYOUT_RULES_MAX + 1, '3', null, NaN, Infinity]) {
            expect(sanitizePlaced({ ...doll, rules }, room)!.rules, String(rules)).toBe(PERCH_RULES);
        }
    });

    it('keeps a garden piece on its cell, whatever a sender wrote', () => {
        const bed = {
            instanceId: 'flowers_town_3-1', furnitureId: 'flowers_town_3', x: 2.75, y: 3.5, rot: 0, heading: 30,
            state: { genes: '100', stage: 'bloom' },
        };
        expect(sanitizePlaced(bed, { w: 8, h: 6 })).toMatchObject({ x: 2, y: 3, rot: 0, heading: 0 });
    });

    it('truncates every list to its cap', () => {
        const flood = validSnapshot();
        flood.rooms = Array.from({ length: 12 }, () => ({
            id: 'main',
            w: 8,
            h: 6,
            placed: Array.from({ length: MAX_SNAPSHOT_PLACED - 100 }, (_, i) => ({
                instanceId: `c-${i}`,
                furnitureId: 'chest',
                x: i % 8,
                y: 1 + (i % 5),
                rot: 0 as const,
                layer: 'object' as const,
            })),
        }));
        flood.residents = Array.from({ length: 50 }, () => ({
            species: 'Bidoof',
            shiny: false,
        }));

        const out = sanitizeHomeSnapshot(flood)!;
        expect(out.rooms).toHaveLength(MAX_SNAPSHOT_ROOMS);
        // Over the whole home, not room by room, as the contract counts them.
        expect(out.rooms.map(room => room.placed.length)).toEqual([MAX_SNAPSHOT_PLACED - 100, 100, 0]);
        expect(out.residents).toHaveLength(MAX_SNAPSHOT_RESIDENTS);
    });

    it('clamps free text so a name cannot be a payload', () => {
        const long = sanitizeHomeSnapshot({
            ...validSnapshot(),
            teamName: 'x'.repeat(5000),
            leaderSpecies: 'y'.repeat(5000),
        })!;
        expect(long.teamName).toHaveLength(MAX_NAME_LENGTH);
        expect(long.leaderSpecies).toHaveLength(MAX_NAME_LENGTH);
    });

    it('carries nothing a save could be written from', () => {
        // The shape IS the guarantee: no roster ids, no items, no keys, no
        // money, no tokens. If this list ever grows, MP-1 needs re-arguing.
        const out = sanitizeHomeSnapshot(validSnapshot())!;
        expect(Object.keys(out).sort()).toEqual([
            'badge',
            // W5a's two (doc 33 §3) are ids out of this build's own
            // registries, clamped below — a camp name and a structure name,
            // neither of which is a path, a URL or a texture key.
            'house',
            'leaderSpecies',
            // The rank the card shows, as a NUMBER now as well as a glyph
            // (doc 04 §Badges): the tier is what names the badge for a
            // screen reader. Same class of data as `badge` — a label off
            // the ladder, nothing a save could be written from.
            'rankTier',
            'residents',
            'rooms',
            'teamName',
            'terrain',
            'tier',
            'updatedAt',
            'visibility',
        ]);
    });

    it('reads a resident sent as a bare species string', () => {
        const out = sanitizeHomeSnapshot({
            ...validSnapshot(),
            residents: ['Chansey', '', 7],
        })!;
        expect(out.residents).toEqual([{ species: 'Chansey', shiny: false }]);
    });

    it("carries a resident's worn look, as catalog ids one a slot", () => {
        const out = sanitizeHomeSnapshot({
            ...validSnapshot(),
            residents: [{ species: 'Bidoof', shiny: true, accessories: ['gold-pendant', 'straw-hat'] }],
        })!;
        // Catalog order, whatever order the sender listed them in.
        expect(out.residents).toEqual([
            { species: 'Bidoof', shiny: true, accessories: ['straw-hat', 'gold-pendant'] },
        ]);
    });

    it('loads a resident from before the look as bare, with no field at all', () => {
        const out = sanitizeHomeSnapshot(validSnapshot())!;
        expect(out.residents[0]).toEqual({ species: 'Bidoof', shiny: false });
        expect('accessories' in out.residents[0]).toBe(false);
    });

    it.each([
        ['an unknown id', ['https://evil.example/hat.png', 'not-a-piece']],
        ['a comma string', 'straw-hat,gold-pendant'],
        ['a number', 7],
        ['an object', { hat: 'straw-hat' }],
        ['non-strings', [7, null, { id: 'straw-hat' }]],
    ])('draws a resident whose look is %s as bare', (_label, accessories) => {
        const out = sanitizeHomeSnapshot({
            ...validSnapshot(),
            residents: [{ species: 'Bidoof', shiny: false, accessories }],
        })!;
        expect(out.residents).toEqual([{ species: 'Bidoof', shiny: false }]);
    });

    it('keeps one piece a slot and reads no further than a slot each', () => {
        const out = sanitizeHomeSnapshot({
            ...validSnapshot(),
            residents: [{ species: 'Bidoof', shiny: false, accessories: ['ribbon-hat', 'straw-hat', 'ribbon-hat'] }],
        })!;
        expect(out.residents[0].accessories).toEqual(['straw-hat']);

        const flood = Array.from({ length: 500 }, () => 'straw-hat');
        const long = sanitizeHomeSnapshot({
            ...validSnapshot(),
            residents: [{ species: 'Bidoof', shiny: false, accessories: [...flood, 'gold-pendant'] }],
        })!;
        // The neck piece sits past the bound, so it is never read.
        expect(long.residents[0].accessories).toEqual(['straw-hat']);
        expect(MAX_RESIDENT_ACCESSORIES).toBe(3);
    });

    it('builds a host resident the way the sanitiser reads it back', () => {
        expect(homeResidentSnap({ species: 'Eevee', shiny: null })).toEqual({ species: 'Eevee', shiny: false });
        expect(homeResidentSnap({ species: 'Eevee' }, ['unknown'])).toEqual({ species: 'Eevee', shiny: false });
        const dressed = homeResidentSnap({ species: 'Eevee', shiny: true }, ['gold-pendant', 'ribbon-hat']);
        expect(dressed).toEqual({ species: 'Eevee', shiny: true, accessories: ['ribbon-hat', 'gold-pendant'] });
        expect(sanitizeHomeSnapshot({ ...validSnapshot(), residents: [dressed] })!.residents).toEqual([dressed]);
    });

    it("uploads residents without their looks, which api-time's home schema refuses", () => {
        const bare = validSnapshot();
        expect(publishableHomeSnapshot(bare)).toBe(bare);
        const dressed: HomeSnapshot = {
            ...bare,
            residents: [homeResidentSnap({ species: 'Eevee', shiny: true }, ['straw-hat'])],
        };
        const upload = publishableHomeSnapshot(dressed);
        expect(upload.residents).toEqual([{ species: 'Eevee', shiny: true }]);
        expect(PmdHomeSchema.safeParse(upload).success).toBe(true);
        expect(PmdHomeSchema.safeParse(dressed).success).toBe(false);
        // The live snapshot keeps them.
        expect(dressed.residents[0].accessories).toEqual(['straw-hat']);
    });

    describe("a resident's nudges (parent #7316)", () => {
        const HAT_FIT: AccessoryFit = { hat: { x: 2, y: -1, rotation: 15, layer: 'behind' } };
        const NECK_FIT: AccessoryFit = { neck: { x: 0, y: 3, rotation: 0, layer: 'front' } };

        it('round-trips: the host builds tokens beside the ids, the sanitiser and the scene read the same look', () => {
            const snap = homeResidentSnap({ species: 'Eevee', shiny: true }, ['straw-hat', 'gold-pendant'], {
                ...HAT_FIT,
                ...NECK_FIT,
            });
            expect(snap).toEqual({
                species: 'Eevee',
                shiny: true,
                accessories: ['straw-hat', 'gold-pendant'],
                fit: ['hat_2_-1_b_r15', 'neck_0_3_f'],
            });
            // Across the wire, as a live visit's `homeSnap` travels.
            const wire = JSON.parse(JSON.stringify({ ...validSnapshot(), residents: [snap] })) as unknown;
            const out = sanitizeHomeSnapshot(wire)!;
            expect(out.residents).toEqual([snap]);
            expect(residentLook(out.residents[0])).toEqual({
                ids: ['straw-hat', 'gold-pendant'],
                fit: { ...HAT_FIT, ...NECK_FIT },
            });
        });

        it('round-trips a nudge of its own for each of the 8 facings, and still strips it from the upload', () => {
            const facings = Object.fromEntries(ACCESSORY_FIT_FACINGS.map((facing, i) => [
                facing, { x: i - 3, y: 1 - i, rotation: 5 * (i - 3), layer: (['auto', 'front', 'behind'] as const)[i % 3] },
            ]));
            const fit: AccessoryFit = {
                hat: { ...HAT_FIT.hat!, facings },
                face: { x: 0, y: 0, rotation: 0, layer: 'auto', facings },
                neck: { ...NECK_FIT.neck!, facings },
            };
            const ids = ['straw-hat', 'gold-pendant', 'sunglasses'];
            const snap = homeResidentSnap({ species: 'Eevee', shiny: true }, ids, fit);
            const home: HomeSnapshot = { ...validSnapshot(), residents: [snap] };
            const out = sanitizeHomeSnapshot(JSON.parse(JSON.stringify(home)))!;
            expect(residentLook(out.residents[0])).toEqual({ ids, fit });
            const upload = publishableHomeSnapshot(home);
            expect(upload.residents).toEqual([{ species: 'Eevee', shiny: true }]);
            expect(PmdHomeSchema.safeParse(upload).success).toBe(true);
        });

        it('writes no fit for a look with no nudge, and none for a slot it does not wear', () => {
            expect(homeResidentSnap({ species: 'Eevee' }, ['straw-hat'])).toEqual({
                species: 'Eevee', shiny: false, accessories: ['straw-hat'],
            });
            // A neck nudge with nothing on the neck is dropped, as the look string drops it.
            expect(homeResidentSnap({ species: 'Eevee' }, ['straw-hat'], NECK_FIT)).toEqual({
                species: 'Eevee', shiny: false, accessories: ['straw-hat'],
            });
            // A nudge on a bare resident is no look at all.
            expect(homeResidentSnap({ species: 'Eevee' }, [], HAT_FIT)).toEqual({ species: 'Eevee', shiny: false });
            // A default nudge is no nudge.
            expect(homeResidentSnap({ species: 'Eevee' }, ['straw-hat'], {
                hat: { x: 0, y: 0, rotation: 0, layer: 'auto' },
            })).toEqual({ species: 'Eevee', shiny: false, accessories: ['straw-hat'] });
        });

        it.each([
            ['junk tokens', ['https://evil.example/x.png', 'hat_two_1', 'hat_1_1_z', 'straw-hat'], {}],
            ['a comma string', 'hat_2_-1_b_r15', {}],
            ['a number', 7, {}],
            ['an object', { hat: 'hat_2_-1' }, {}],
            ['non-strings', [7, null, { hat: 1 }], {}],
            ['an unworn slot', ['face_1_1'], {}],
            ['a value out of range, clamped and snapped', ['hat_99_-99_r13'], { hat: { x: 6, y: -8, rotation: 15, layer: 'auto' } }],
            ['two tokens for one slot, the first wins', ['hat_1_0', 'hat_-3_0'], { hat: { x: 1, y: 0, rotation: 0, layer: 'auto' } }],
        ] as const)('reads %s through the contract parser', (_label, fit, expected) => {
            const out = sanitizeHomeSnapshot({
                ...validSnapshot(),
                residents: [{ species: 'Bidoof', shiny: false, accessories: ['straw-hat'], fit }],
            })!;
            expect(out.residents[0].accessories).toEqual(['straw-hat']);
            expect(residentLook(out.residents[0])).toEqual({ ids: ['straw-hat'], fit: expected });
            if (Object.keys(expected).length === 0) expect('fit' in out.residents[0]).toBe(false);
        });

        it('round-trips the longest look there is: every slot and facing far off its seat', () => {
            const far = { x: 200, y: -300, rotation: 30, layer: 'behind' as const };
            const facings = Object.fromEntries(ACCESSORY_FIT_FACINGS.map(facing => [facing, far]));
            const fit: AccessoryFit = { hat: { ...far, facings }, face: { ...far, facings }, neck: { ...far, facings } };
            const ids = ['straw-hat', 'gold-pendant', 'sunglasses'];
            const snap = homeResidentSnap({ species: 'Eevee' }, ids, fit);
            expect(snap.fit).toHaveLength(ACCESSORY_FIT_MAX_TOKENS);
            const out = sanitizeHomeSnapshot({ ...validSnapshot(), residents: [snap] })!;
            expect(residentLook(out.residents[0])).toEqual({ ids, fit });
        });

        it('reads no more tokens than one look\'s nudges take', () => {
            const flood = Array.from({ length: 500 }, () => 'not-a-token');
            const out = sanitizeHomeSnapshot({
                ...validSnapshot(),
                residents: [{ species: 'Bidoof', shiny: false, accessories: ['straw-hat'], fit: [...flood, 'hat_2_0'] }],
            })!;
            // The hat's token sits past the bound, so it is never read.
            expect('fit' in out.residents[0]).toBe(false);
            expect(MAX_RESIDENT_FIT_TOKENS).toBe(ACCESSORY_FIT_MAX_TOKENS);
        });

        it('loads an old snapshot with ids and no fit as the pieces on their own seats', () => {
            const out = sanitizeHomeSnapshot({
                ...validSnapshot(),
                residents: [{ species: 'Bidoof', shiny: false, accessories: ['straw-hat'] }],
            })!;
            expect(out.residents[0]).toEqual({ species: 'Bidoof', shiny: false, accessories: ['straw-hat'] });
            expect(residentLook(out.residents[0])).toEqual({ ids: ['straw-hat'], fit: {} });
            // And one from before looks at all draws bare.
            expect(residentLook(sanitizeHomeSnapshot(validSnapshot())!.residents[0])).toEqual({ ids: [], fit: {} });
        });

        it('strips the nudges from the upload exactly as it strips the looks', () => {
            const dressed: HomeSnapshot = {
                ...validSnapshot(),
                residents: [
                    homeResidentSnap({ species: 'Eevee', shiny: true }, ['straw-hat'], HAT_FIT),
                    { species: 'Bidoof', shiny: false },
                ],
            };
            expect(dressed.residents[0].fit).toEqual(['hat_2_-1_b_r15']);
            const upload = publishableHomeSnapshot(dressed);
            expect(upload.residents).toEqual([
                { species: 'Eevee', shiny: true },
                { species: 'Bidoof', shiny: false },
            ]);
            expect(PmdHomeSchema.safeParse(upload).success).toBe(true);
            expect(PmdHomeSchema.safeParse(dressed).success).toBe(false);
            // The live snapshot keeps them.
            expect(dressed.residents[0].fit).toEqual(['hat_2_-1_b_r15']);
        });

        it('strips a stray fit with no look too', () => {
            const stray: HomeSnapshot = { ...validSnapshot(), residents: [{ species: 'Eevee', shiny: false, fit: ['hat_1_0'] }] };
            expect(publishableHomeSnapshot(stray).residents).toEqual([{ species: 'Eevee', shiny: false }]);
            expect(residentLook(stray.residents[0])).toEqual({ ids: [], fit: {} });
        });
    });

    it('defaults an unknown tier and visibility to the safe end', () => {
        const out = sanitizeHomeSnapshot({
            ...validSnapshot(),
            tier: 99,
            visibility: 'everyone-forever',
        })!;
        expect(out.tier).toBe(HOME_TIER_COUNT - 1);
        expect(out.visibility).toBe('private');
    });
});

describe('normalizeVisibility', () => {
    it('maps T2a\'s vocabulary onto doc 22 §4\'s', () => {
        expect(normalizeVisibility('party')).toBe('friends');
        expect(normalizeVisibility('open')).toBe('public');
    });

    it('passes the current vocabulary through', () => {
        expect(normalizeVisibility('private')).toBe('private');
        expect(normalizeVisibility('friends')).toBe('friends');
        expect(normalizeVisibility('public')).toBe('public');
    });

    it('defaults anything else to private', () => {
        for (const junk of [undefined, null, '', 'PUBLIC', 42, {}]) {
            expect(normalizeVisibility(junk)).toBe('private');
        }
    });
});

describe('boundHomeSnapshot (doc 22 §6.1)', () => {
    it('leaves a normal home alone', () => {
        const snapshot = validSnapshot();
        // The same object, which is how `HomeService` knows nothing was left out.
        expect(boundHomeSnapshot(snapshot)).toBe(snapshot);
    });

    it('sends the largest home the game writes whole, every list at its cap', () => {
        const x = (n: number) => 'x'.repeat(n);
        const swatch = { sheet: x(MAX_TILESET_LENGTH), fps: 12, tileset: x(MAX_TILESET_LENGTH), variant: '0' };
        const room = (id: string, count: number) => ({
            id, w: 24, h: 24, wallpaper: swatch, floor: swatch,
            placed: Array.from({ length: count }, () => ({
                instanceId: x(64), furnitureId: 'flowers_windflower_wild', x: 15, y: 15, rot: 0, heading: 0, layer: 'floor',
                state: { genes: '111', stage: 'bloom', wateredDay: '2026-12-29', birthDay: '2026-12-01', plantedAt: 1_798_070_400_000, boostMs: 3_600_000 },
            })),
        });
        /** Pieces under heavy names, cut to the most bytes the contract takes. */
        const full = <T extends { pieces: object[] }>(of: T, most: number): T => {
            const bytes = () => new TextEncoder().encode(JSON.stringify(of)).length;
            while (bytes() > most) of.pieces.pop();
            return of;
        };
        const pieces = (count: number) => Array.from({ length: count }, (_, i) => ({ f: 360, n: x(48), c: i + 1, x: -11.12, y: 1.12, z: -8.12, t: 187 }));
        const pack = full({
            rooms: [{ id: 1, x: 0, z: 0, w: 6, d: 5, kind: 'livingRoom', floor: 164, looks: { left: 1, back: 1, right: 1, front: 1 } }],
            ways: {}, pieces: pieces(HOME_LIMITS.packPieces),
        }, HOME_LIMITS.packBytes);
        const yard = full({ pieces: pieces(HOME_LIMITS.yardPieces) }, HOME_LIMITS.yardBytes);
        const home = sanitizeHomeSnapshot({
            ...validSnapshot(), tier: HOME_TIER_COUNT - 1, teamName: 'あ'.repeat(MAX_NAME_LENGTH),
            rooms: [room('main', 150), room('ext', 150), room('yard', MAX_SNAPSHOT_PLACED - 300)],
            residents: Array.from({ length: MAX_SNAPSHOT_RESIDENTS }, () => homeResidentSnap({ species: 'Crabominable', shiny: true }, ['straw-hat'])),
            pack, yard,
        })!;
        expect(home.rooms.map(({ placed }) => placed.length)).toEqual([150, 150, MAX_SNAPSHOT_PLACED - 300]);
        expect(home.rooms[0].placed[0].state).toMatchObject({ stage: 'bloom', plantedAt: 1_798_070_400_000 });
        expect(home).toMatchObject({ pack, yard });
        expect(homeSnapshotBytes(home)).toBeGreaterThan(150 * 1024);
        expect(boundHomeSnapshot(home)).toBe(home);
        expect(PmdHomeSchema.safeParse(publishableHomeSnapshot(home)).error?.issues ?? []).toEqual([]);
    });

    it('stays under what api-time reads of an upload, and a teammate of a message', () => {
        // api-time's PMD_HOME_MAX_BODY_BYTES (home-body-limit.ts).
        expect(BALANCE.homeSnapshotMaxBytes).toBeLessThan(256 * 1024);
        expect(BALANCE.homeSnapshotMaxBytes).toBeLessThan(BALANCE.partyMaxInboundBytes);
    });

    it('trims a home no game wrote until it fits, keeping the rooms', () => {
        const huge: HomeSnapshot = {
            ...validSnapshot(),
            rooms: [
                {
                    id: 'main',
                    w: 12,
                    h: 8,
                    placed: Array.from({ length: 60 }, (_, i) => ({
                        instanceId: `instance-with-a-long-name-${i}`.repeat(200),
                        furnitureId: 'chest',
                        x: i % 12,
                        y: 1 + (i % 7),
                        rot: 0 as const,
                        layer: 'object' as const,
                    })),
                },
                { id: EXTERIOR_ID, w: 8, h: 4, placed: [] },
            ],
        };
        expect(homeSnapshotBytes(huge)).toBeGreaterThan(BALANCE.homeSnapshotMaxBytes);

        const bounded = boundHomeSnapshot(huge);
        expect(homeSnapshotBytes(bounded)).toBeLessThanOrEqual(BALANCE.homeSnapshotMaxBytes);
        // A trimmed house is still a house — never a failed visit
        expect(bounded.rooms).toHaveLength(2);
    });

    it('measures UTF-8 bytes, not JS string length', () => {
        const jp = { ...validSnapshot(), teamName: 'あ'.repeat(20) };
        expect(homeSnapshotBytes(jp)).toBeGreaterThan(JSON.stringify(jp).length);
    });
});

describe('the home of the furniture packs in the snapshot', () => {
    it('takes where the house and the shop stand as the contract has it, and leaves a bad one out', () => {
        for (const spots of [{ house: { x: 2, y: -1 }, shop: { x: 0, y: 3 } }, { house: { x: 2.3, y: -1.07 }, shop: { x: 0.5, y: 3 } }]) {
            const snapshot = sanitizeHomeSnapshot({ ...validSnapshot(), spots })!;
            expect(snapshot.spots).toEqual(spots);
            expect(boundHomeSnapshot(snapshot).spots).toEqual(spots);
            expect(PmdHomeSchema.parse(publishableHomeSnapshot(snapshot))).toMatchObject({ spots });
        }
        for (const bad of [null, { house: { x: '2', y: 0 } }, { house: { x: 99, y: 0 } }, { camp: 'forest' }]) {
            expect(sanitizeHomeSnapshot({ ...validSnapshot(), spots: bad })).not.toHaveProperty('spots');
        }
    });

    it('takes the yard as the contract has it, beside a home or alone, and leaves a bad one out', () => {
        const yard = { pieces: [{ f: 9999, n: 'BirchTree_1', x: 2, z: 1 }, { f: 1, n: 'R1_Chair_1', x: 0, z: 1, t: 90 }] };
        const snapshot = sanitizeHomeSnapshot({ ...validSnapshot(), yard })!;
        expect(snapshot.yard).toEqual(yard);
        expect(boundHomeSnapshot(snapshot).yard).toEqual(yard);
        expect(PmdHomeSchema.parse(publishableHomeSnapshot(snapshot))).toMatchObject({ yard });
        for (const bad of [null, {}, { pieces: [] }, { pieces: [{ f: 1 }] }, { ...yard, owned: {} }]) {
            expect(sanitizeHomeSnapshot({ ...validSnapshot(), yard: bad })).not.toHaveProperty('yard');
        }
    });

    const pack = {
        rooms: [{ id: 1, x: 0, z: 0, w: 6, d: 5, kind: 'livingRoom', floor: 164, looks: { left: 1, back: 1, right: 1, front: 1 } }],
        ways: {}, pieces: [{ f: 1, n: 'R1_Sofa_1', x: 1, z: 1 }],
    };

    it('comes through, and one that is not a home leaves the old rooms to show', () => {
        expect(sanitizeHomeSnapshot({ ...validSnapshot(), pack })?.pack).toEqual(pack);
        for (const bad of [null, 'home', {}, { ...pack, rooms: [] }, { ...pack, pieces: [{ f: 1 }] }, { ...pack, pieces: [{ ...pack.pieces[0], o: 0 }] }]) {
            const snapshot = sanitizeHomeSnapshot({ ...validSnapshot(), pack: bad });
            expect(snapshot).not.toHaveProperty('pack');
            expect(snapshot?.rooms).toHaveLength(1);
        }
    });

    it('is never cut, and is what the upload carries', () => {
        const full = { ...pack, pieces: Array.from({ length: HOME_LIMITS.packPieces }, (_, i) => ({ f: 1, n: 'R1_Sofa_1', c: i + 1, x: 1, z: 1 })) };
        const snapshot = { ...validSnapshot(), pack: full };
        expect(boundHomeSnapshot(snapshot)).toEqual(snapshot);
        expect(PmdHomeSchema.parse(publishableHomeSnapshot(snapshot))).toMatchObject({ pack: full });
    });
});

describe('friend plots, which are gone (doc 22 §6.4)', () => {
    it("reads an older client's snapshot as it always did, without its plots", () => {
        const plain = sanitizeHomeSnapshot(validSnapshot());
        for (const plots of [{ host: 1, plots: [{ slot: 0, owner: null, mayDecorate: false, placed: [], version: 0, updatedAt: '' }] }, 'nope', null]) {
            expect(sanitizeHomeSnapshot({ ...validSnapshot(), plots })).toEqual(plain);
        }
    });
});

describe('model homes (doc 22 §3.1, §6.3 — the offline face)', () => {
    it('all three survive their own sanitiser', () => {
        expect(MODEL_HOMES).toHaveLength(3);
        for (const home of MODEL_HOMES) {
            const out = sanitizeHomeSnapshot(home.snapshot);
            expect(out, `${home.id} sanitises`).not.toBeNull();
            // Nothing may be silently dropped: an authored home that loses a
            // piece to the sanitiser is an authoring bug, not a payload one.
            for (const [index, room] of home.snapshot.rooms.entries()) {
                expect(out!.rooms[index].placed.length, `${home.id} room ${room.id} keeps every piece`)
                    .toBe(room.placed.length);
            }
        }
    });

    it('fits the budget, so a model home can also be sent over P2P', () => {
        for (const home of MODEL_HOMES) {
            expect(homeSnapshotBytes(home.snapshot), home.id)
                .toBeLessThanOrEqual(BALANCE.homeSnapshotMaxBytes);
        }
    });

    it('never seals its own door or strands a corner', () => {
        for (const home of MODEL_HOMES) {
            for (const room of home.snapshot.rooms) {
                if (room.id === EXTERIOR_ID) continue;
                const door = roomDoor(room);
                expect(room.placed.some(p => p.x === door.x && p.y === door.y), `${home.id} leaves its doorway clear`)
                    .toBe(false);
                expect(unreachableCells(room), `${home.id} has no walled-off corner`)
                    .toEqual([]);
            }
        }
    });

    it('holds no more residents than its tier allows', () => {
        for (const home of MODEL_HOMES) {
            expect(home.snapshot.residents.length, home.id)
                .toBeLessThanOrEqual(BALANCE.homeResidentsByTier[home.snapshot.tier]);
        }
    });
});
