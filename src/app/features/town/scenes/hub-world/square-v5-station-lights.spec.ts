import { describe, expect, it } from 'vitest';
import {
    SQUARE_V5_LAMP_REACH, SQUARE_V5_LANTERNS, SQUARE_V5_LANTERN_CUTS, SQUARE_V5_LANTERN_SHEET, SQUARE_V5_SPILLS,
    lanternFlame, lanternLampDefs, v5GuildGlowLight, v5LampRadius, v5LanternDepth, v5LanternLights, v5Lanterns,
    v5SpillLights, v5Spills,
} from './square-v5-station-lights';
import type { SquareV5Contract } from './square-v5-contract';
import { v5LampLights, v5ObjectDepth, v5WindowLights } from './square-v5-layout';
import { districtActorDepth, WALKER_FEET_DY } from '../../../../core/scenes/district-kit/district-plumbing';
import { lightLuma, lightMapAmbient, lightMapAt, presentLights } from '../../../../shared/lib/lighting/light-map';
import type { LightSource } from '../../../../shared/lib/lighting/light-map';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import {
    SQUARE_V5_NIGHT_LAMPS, SQUARE_V5_NIGHT_OBJECTS, SQUARE_V5_NIGHT_STATIONS, SQUARE_V5_NIGHT_WINDOWS,
} from '../../../../../testing/square-v5-night.fixture';
import {
    GUILD_STAIRS_LAMP_IDS,
    GUILD_STAIRS_STATION,
    SQUARE_V5_GUILD_BANNER,
    SQUARE_V5_GUILD_HOLE,
    SQUARE_V5_GUILD_STAIRS,
    guildStairsLampHeld,
} from './square-guild-stairs';
import { SQUARE_V5_SWAP_SHOP } from './square-swap-shop';

/**
 * The square's station lights (owner playtest 2026-11-22: the Kecleon shop
 * unlit and unwelcoming, Chansey's door with no lights). The geometry is the
 * art's, measured once; the audit lights the live contract's night
 * (`square-v5-night.fixture.ts`) the way `SquareV5Night` does, and holds
 * every counter keeper out of the dark.
 */

type NightContract = Pick<SquareV5Contract, 'lamps' | 'windows' | 'objects'>;

const CONTRACT: NightContract = {
    lamps: SQUARE_V5_NIGHT_LAMPS,
    windows: SQUARE_V5_NIGHT_WINDOWS,
    objects: SQUARE_V5_NIGHT_OBJECTS,
};

/** The lantern sheet's size (`lamp-w-hedge-s-208-393.png`). */
const SHEET = { width: 23, height: 50 };

/** The night at its deepest: midnight, every lamp, window and lantern at full. */
const NIGHT = lightingAtMinute(0);

/** Every light the map lays at full night, as `SquareV5Night.update` builds them. */
function nightLights(contract: NightContract, withStationLights: boolean): LightSource[] {
    const lamps = contract.lamps.map(lamp => ({ ...lamp, radius: withStationLights ? v5LampRadius(lamp) : lamp.radius }));
    const full = (n: number) => Array.from({ length: n }, () => 1);
    const base: LightSource[] = [
        ...v5LampLights({ lamps }, full(lamps.length)),
        ...v5WindowLights(contract, full(contract.windows.length)),
    ];
    if (!withStationLights) return presentLights(base, NIGHT.duskMix);
    const lanterns = v5Lanterns(contract);
    const guild = SQUARE_V5_NIGHT_STATIONS['guild'];
    return presentLights([
        ...base,
        ...v5LanternLights(lanterns, full(lanterns.length)),
        ...v5SpillLights(v5Spills(contract, lanterns), lanterns, full(lanterns.length)),
        ...v5GuildGlowLight({ x: guild.x, y: guild.y, alpha: 1 }),
    ], NIGHT.duskMix);
}

/**
 * How lit a keeper reads: the map's luma halfway up their body (a station's
 * point is the sprite's `y`, the top of the feet box; the body stands over
 * it) relative to the day art.
 */
function keeperLuma(lights: readonly LightSource[], station: string): number {
    const at = SQUARE_V5_NIGHT_STATIONS[station];
    return lightLuma(lightMapAt(at.x, at.y - 4, lightMapAmbient(NIGHT), lights));
}

const AMBIENT_LUMA = lightLuma(lightMapAt(0, 0, lightMapAmbient(NIGHT), []));

/**
 * Every station a keeper stands at (the gate is the road out; the plot a
 * signpost, drawn over the map). Sudowoodo is not one since his stall moved
 * to the player's base (owner playtest 2026-11-21).
 */
const KEEPERS = ['shop', 'tmshop', 'storage', 'bank', 'party', 'team', 'guild', 'appraisal', 'board', 'visitor'];

describe('square v5 station lights: the art they are cut from and hung on', () => {
    it('cuts both lanterns inside the lamp sheet, each with its flame inside the cut', () => {
        for (const cut of Object.values(SQUARE_V5_LANTERN_CUTS)) {
            expect(cut.x + cut.w).toBeLessThanOrEqual(SHEET.width);
            expect(cut.y + cut.h).toBeLessThanOrEqual(SHEET.height);
            expect(cut.flame.x).toBeGreaterThan(0);
            expect(cut.flame.x).toBeLessThan(cut.w);
            expect(cut.flame.y).toBeGreaterThan(0);
            expect(cut.flame.y).toBeLessThan(cut.h);
        }
    });

    it('cuts from a sheet the live contract ships, and hangs every lantern on it, the guild stairs\' too (the H2 re-export carries their banner)', () => {
        expect(CONTRACT.objects.some(object => object.sheet === SQUARE_V5_LANTERN_SHEET)).toBe(true);
        expect(CONTRACT.objects).toContainEqual(expect.objectContaining(SQUARE_V5_GUILD_BANNER));
        expect(v5Lanterns(CONTRACT).map(lantern => lantern.id)).toEqual(SQUARE_V5_LANTERNS.map(lantern => lantern.id));
        expect(v5Spills(CONTRACT, v5Lanterns(CONTRACT)).map(spill => spill.id)).toEqual(SQUARE_V5_SPILLS.map(spill => spill.id));
        // A contract without the banner draws no stairwell, and hangs no lantern over it.
        const stairs = (row: { station: string }) => row.station === GUILD_STAIRS_STATION;
        const noBanner: NightContract = { ...CONTRACT, objects: CONTRACT.objects.filter(object => object.id !== SQUARE_V5_GUILD_BANNER.id) };
        expect(v5Lanterns(noBanner).map(lantern => lantern.id)).toEqual(SQUARE_V5_LANTERNS.filter(row => !stairs(row)).map(lantern => lantern.id));
        expect(v5Spills(noBanner, v5Lanterns(noBanner)).map(spill => spill.id)).toEqual(SQUARE_V5_SPILLS.filter(row => !stairs(row)).map(spill => spill.id));
    });

    it('hangs the guild stairs\' two lanterns over the opening and their spill down the steps, on the banner the live contract carries (doc 87 §3.5.5)', () => {
        const lanterns = v5Lanterns(CONTRACT).filter(lantern => lantern.station === GUILD_STAIRS_STATION);
        expect(lanterns.map(lantern => [lantern.id, lantern.cut, lantern.flip, lantern.x, lantern.y, lantern.radius])).toEqual([
            ['portal-w', 'sconce', false, 850, 440, 44],
            ['portal-e', 'sconce', true, 878, 440, 44],
        ]);
        expect(v5Spills(CONTRACT, lanterns).filter(spill => spill.station === GUILD_STAIRS_STATION).map(spill => [spill.id, spill.x, spill.y])).toEqual([
            ['portal-steps', 868, 472],
        ]);
        // Over the opening: both flames inside the hole's top edge band, either side of the steps' middle.
        const flames = lanterns.map(lanternFlame);
        for (const flame of flames) {
            expect(flame.x).toBeGreaterThan(SQUARE_V5_GUILD_HOLE.x);
            expect(flame.x).toBeLessThan(SQUARE_V5_GUILD_HOLE.x + SQUARE_V5_GUILD_HOLE.w);
        }
        expect(flames[0].x).toBeLessThan(SQUARE_V5_GUILD_STAIRS.x);
        expect(flames[1].x).toBeGreaterThan(SQUARE_V5_GUILD_STAIRS.x);
        // Their lamp-layer ids are the ones held dark before the guild's books open.
        expect(lanternLampDefs(lanterns).map(def => def.id)).toEqual([...GUILD_STAIRS_LAMP_IDS]);
        expect(guildStairsLampHeld('lantern:portal-w', false)).toBe(true);
        expect(guildStairsLampHeld('lantern:portal-w', true)).toBe(false);
        expect(guildStairsLampHeld('lantern:xatu-w', false)).toBe(false);
    });

    it('hangs Xatu\'s pair the same way over the dome counter, and lights the lantern the dome already paints', () => {
        const [w, e] = ['xatu-w', 'xatu-e'].map(id => SQUARE_V5_LANTERNS.find(lantern => lantern.id === id)!);
        // The yard's fences end on x 620 and start on x 676.
        expect(w.x).toBe(621);
        expect(e.x + SQUARE_V5_LANTERN_CUTS.bracket.w).toBe(676);
        const xatu = SQUARE_V5_NIGHT_STATIONS['appraisal'];
        expect(v5LanternDepth(w)).toBeGreaterThan(districtActorDepth(xatu.y + WALKER_FEET_DY));
        const painted = SQUARE_V5_LANTERNS.find(lantern => lantern.cut === 'painted')!;
        expect(lanternFlame(painted)).toEqual({ x: painted.x, y: painted.y });
    });

    it('hangs the Kecleon lanterns over the counter ends, either side of the brothers', () => {
        const [w, e] = ['kecleon-w', 'kecleon-e'].map(id => SQUARE_V5_LANTERNS.find(lantern => lantern.id === id)!);
        expect(lanternFlame(w)).toEqual({ x: 269.5, y: 244.5 });
        expect(lanternFlame(e)).toEqual({ x: 314.5, y: 244.5 });
        // The side fences end on x 263 and start on x 320: each arm touches its fence.
        expect(w.x).toBe(264);
        expect(e.x + SQUARE_V5_LANTERN_CUTS.bracket.w).toBe(320);
        const shop = SQUARE_V5_NIGHT_STATIONS['shop'];
        const tm = SQUARE_V5_NIGHT_STATIONS['tmshop'];
        expect(lanternFlame(w).x).toBeLessThan(shop.x);
        expect(lanternFlame(e).x).toBeGreaterThan(tm.x);
        // On the counter's row: in front of both brothers, who stand behind it.
        for (const keeper of [shop, tm]) expect(v5LanternDepth(w)).toBeGreaterThan(districtActorDepth(keeper.y + WALKER_FEET_DY));
    });

    it('puts a sconce each side of the three counter houses\' doors, behind the keeper and over the wall', () => {
        const chansey = ['chansey-door-w', 'chansey-door-e'].map(id => SQUARE_V5_LANTERNS.find(lantern => lantern.id === id)!);
        expect(chansey.map(lanternFlame)).toEqual([{ x: 768.5, y: 244.5 }, { x: 799.5, y: 244.5 }]);
        for (const station of ['team', 'bank', 'party'] as const) {
            const sconces = SQUARE_V5_LANTERNS.filter(lantern => lantern.station === station);
            expect(sconces.map(lantern => lantern.cut)).toEqual(['sconce', 'sconce']);
            const keeper = SQUARE_V5_NIGHT_STATIONS[station];
            // Either side of the keeper, who stands on the door's middle column.
            const [left, right] = sconces.map(lanternFlame);
            expect(left.x).toBeLessThan(keeper.x);
            expect(right.x).toBeGreaterThan(keeper.x);
            for (const sconce of sconces) {
                expect(v5LanternDepth(sconce)).toBeGreaterThan(v5ObjectDepth(sconce.object));
                expect(v5LanternDepth(sconce)).toBeLessThan(districtActorDepth(keeper.y + WALKER_FEET_DY));
            }
        }
    });

    it('hangs nothing on an object the contract moved, and nothing at all without the lamp sheet', () => {
        const moved: NightContract = {
            ...CONTRACT,
            objects: CONTRACT.objects.map(object => object.id === 'yard-256-248' ? { ...object, x: object.x + 8 } : object),
        };
        const hung = v5Lanterns(moved).map(lantern => lantern.id);
        expect(hung).not.toContain('kecleon-w');
        expect(hung).not.toContain('kecleon-e');
        expect(hung).toContain('chansey-door-w');
        expect(v5Spills(moved, v5Lanterns(moved)).map(spill => spill.id)).not.toContain('kecleon-front');
        // Without the sheet nothing can be hung; the dome's painted lantern is the art's own and still lights.
        const noSheet: NightContract = { ...CONTRACT, objects: CONTRACT.objects.filter(object => object.sheet !== SQUARE_V5_LANTERN_SHEET) };
        expect(v5Lanterns(noSheet).map(lantern => lantern.id)).toEqual(['dome-painted']);
        expect(v5Spills(noSheet, v5Lanterns(noSheet))).toEqual([]);
    });

    it('schedules each lantern as a lamp whose light is its flame', () => {
        const defs = lanternLampDefs(SQUARE_V5_LANTERNS);
        expect(defs.map(def => def.id)).toEqual(SQUARE_V5_LANTERNS.map(lantern => `lantern:${lantern.id}`));
        for (const [index, def] of defs.entries()) expect(def.light).toEqual(lanternFlame(SQUARE_V5_LANTERNS[index]));
        // A contract lamp can never share a lantern's id.
        expect(defs.some(def => SQUARE_V5_NIGHT_LAMPS.some(lamp => lamp.id === def.id))).toBe(false);
    });

    it('lights a spill as its brightest lantern, and the guild glow only while somebody carries it', () => {
        const lanterns = SQUARE_V5_LANTERNS.filter(lantern => lantern.station === 'shop' || lantern.station === 'tmshop');
        const [spill] = v5SpillLights(SQUARE_V5_SPILLS.filter(row => row.id === 'kecleon-front'), lanterns, [0.2, 0.7]);
        expect(spill.level).toBe(0.7);
        expect(v5SpillLights(SQUARE_V5_SPILLS.filter(row => row.id === 'kecleon-front'), lanterns, [])[0].level).toBe(0);
        expect(v5GuildGlowLight(null)).toEqual([]);
        expect(v5GuildGlowLight({ x: 1, y: 2, alpha: 0 })).toEqual([]);
        expect(v5GuildGlowLight({ x: 760, y: 479, alpha: 0.5 })[0]).toMatchObject({ x: 760, y: 479, level: 0.5 });
    });

    it('reaches the plaza\'s north lamps and the gate\'s out to their mouths, and the south-east one to Croagunk, only while the contract still puts them there', () => {
        expect(SQUARE_V5_LAMP_REACH.map(row => row.id)).toEqual(['n-plaza-w', 'n-plaza-e', 'gate-n', 'gate-s', 's-plaza-e']);
        for (const row of SQUARE_V5_LAMP_REACH) {
            const lamp = SQUARE_V5_NIGHT_LAMPS.find(candidate => candidate.id === row.id)!;
            expect(v5LampRadius(lamp)).toBe(row.radius);
            expect(v5LampRadius({ ...lamp, light: { x: lamp.light.x + 1, y: lamp.light.y } })).toBe(lamp.radius);
        }
        const other = SQUARE_V5_NIGHT_LAMPS.find(lamp => lamp.id === 'e-guild-s')!;
        expect(v5LampRadius(other)).toBe(other.radius);
    });
});

describe("square v5 at night: Ampharos's tail light and his house's orb are one place (owner 2026-11-22)", () => {
    const guild = SQUARE_V5_NIGHT_STATIONS['guild'];
    const orb = SQUARE_V5_NIGHT_WINDOWS.find(window => window.id === 'guild-ampharos-orb')!;

    it('stands him under the orb, at the house drawn for him, and not out on the crossroads', () => {
        expect(guild).toEqual({ x: 760, y: 479 });
        expect(orb.building).toBe('guild-ampharos');
        // The glow he carries rises on the orb's own column, a pixel apart, in front of the house's foot row (the orb's).
        expect(Math.abs(orb.light.x - guild.x)).toBeLessThanOrEqual(1);
        expect(guild.y).toBeGreaterThanOrEqual(orb.footY!);
        const [glow] = v5GuildGlowLight({ ...guild, alpha: 1 });
        expect(Math.abs(glow.x - orb.light.x)).toBeLessThanOrEqual(1);
        expect(Math.hypot(guild.x - 476, guild.y - 340)).toBeGreaterThan(200);
    });
});

describe('square v5 at night: no counter keeper stands in the dark (the live contract, 2026-11-22)', () => {
    const before = nightLights(CONTRACT, false);
    const after = nightLights(CONTRACT, true);

    it('found the Kecleon brothers, the board, Ampharos and the visitor at the bare ambient, Xatu barely out of it', () => {
        for (const station of ['shop', 'tmshop', 'board', 'guild', 'visitor']) {
            expect(keeperLuma(before, station), station).toBeCloseTo(AMBIENT_LUMA, 2);
        }
        expect(keeperLuma(before, 'appraisal')).toBeLessThan(0.5);
    });

    it('lights every keeper to at least half the day art, and the Kecleon brothers and Chansey well over it', () => {
        for (const station of KEEPERS) expect(keeperLuma(after, station), station).toBeGreaterThanOrEqual(0.5);
        // Croagunk (doc 88 §5), placed from code under the plaza's south-east lamp.
        const croagunk = SQUARE_V5_SWAP_SHOP;
        expect(lightLuma(lightMapAt(croagunk.x, croagunk.y - 4, lightMapAmbient(NIGHT), after)), 'swapshop').toBeGreaterThanOrEqual(0.5);
        for (const station of ['shop', 'tmshop', 'team']) expect(keeperLuma(after, station), station).toBeGreaterThanOrEqual(0.7);
    });

    it('spills onto the ground a shopper stands on in front of the Kecleon counter and Chansey\'s', () => {
        const ambient = lightMapAmbient(NIGHT);
        for (const at of [{ x: 292, y: 268 }, { x: 784, y: 262 }]) {
            expect(lightLuma(lightMapAt(at.x, at.y, ambient, before)), `${at.x},${at.y}`).toBeLessThan(0.5);
            expect(lightLuma(lightMapAt(at.x, at.y, ambient, after)), `${at.x},${at.y}`).toBeGreaterThanOrEqual(0.6);
        }
    });

    it('lights the Dungeon Gate\'s mouth, where Set Out Exploring is drawn, between its two lamps (owner 2026-11-22)', () => {
        // The middle of the gate's touch strip (`v4GateTrigger`: x 920..944, y 276..332).
        const mouth = { x: 932, y: 304 };
        const ambient = lightMapAmbient(NIGHT);
        expect(lightLuma(lightMapAt(mouth.x, mouth.y, ambient, before))).toBeLessThan(0.5);
        expect(lightLuma(lightMapAt(mouth.x, mouth.y, ambient, after))).toBeGreaterThanOrEqual(0.5);
    });

    it('lights warm: a lit keeper reads orange-gold over the night\'s blue', () => {
        for (const station of ['shop', 'team']) {
            const at = SQUARE_V5_NIGHT_STATIONS[station];
            const rgb = lightMapAt(at.x, at.y - 4, lightMapAmbient(NIGHT), after);
            expect(rgb.r, station).toBeGreaterThan(rgb.b);
        }
    });
});
