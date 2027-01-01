import { describe, expect, it, vi } from 'vitest';
import { Scenes } from '../../../../shared/enums/scenes';
import { HubWorldScene } from './hub-world.scene';
import {
    GUILD_STAIRS_BEAT,
    GUILD_STAIRS_DARK_LINE,
    GUILD_STAIRS_DOWN,
    GUILD_STAIRS_EXIT,
    GUILD_STAIRS_STATION,
    SQUARE_V5_GUILD_BANNER,
    SQUARE_V5_GUILD_HOLE,
    SQUARE_V5_GUILD_STAIRS,
    SQUARE_V5_GUILD_STEP,
    v5GuildStairsColliders,
    v5GuildStairsDrawn,
} from './square-guild-stairs';
import { v5Colliders, v5Descriptor } from './square-v5-layout';
import type { SquareV5Contract } from './square-v5-contract';
import { SQUARE_ROADS } from './square-stations';

/**
 * The Lampkeepers' Guild's way in from the square (doc 87 §3, G-3): the
 * stairwell's geometry as code places it, and what the square does at it,
 * dark (before A1-3) and lit. Whether the station can be walked to is
 * `hub-station-reach.spec.ts`'s (5327) and `square-v5-reach.spec.ts`'s (v5).
 */

const BANNER = { ...SQUARE_V5_GUILD_BANNER, sheet: 'objects/guild-portal-banner.png' };

function inside(point: { x: number; y: number }, rect: { x: number; y: number; w: number; h: number }): boolean {
    return point.x >= rect.x && point.x < rect.x + rect.w && point.y >= rect.y && point.y < rect.y + rect.h;
}

describe('the stairwell on v5 (doc 87 §3.5.1)', () => {
    it('is drawn only where the contract carries the banner, where the H2 export put it', () => {
        expect(v5GuildStairsDrawn({ objects: [] })).toBe(false);
        expect(v5GuildStairsDrawn({ objects: [BANNER] } as Pick<SquareV5Contract, 'objects'>)).toBe(true);
        const moved = { ...BANNER, x: BANNER.x + 8 };
        expect(v5GuildStairsDrawn({ objects: [moved] } as Pick<SquareV5Contract, 'objects'>)).toBe(false);
    });

    it('walls the hole but its bottom step, on the 8 px grid, and stands the station a step south of it', () => {
        const hole = SQUARE_V5_GUILD_HOLE;
        expect([hole.x % 8, hole.y % 8, hole.w, hole.h]).toEqual([4, 0, 64, 64]);
        const walls = v5GuildStairsColliders();
        // The walls and the step tile the hole exactly, without overlap.
        const area = walls.reduce((sum, r) => sum + r.w * r.h, 0) + SQUARE_V5_GUILD_STEP.w * SQUARE_V5_GUILD_STEP.h;
        expect(area).toBe(hole.w * hole.h);
        for (const wall of walls) {
            expect(inside(wall, hole)).toBe(true);
            expect(wall.y + wall.h <= SQUARE_V5_GUILD_STEP.y || wall.x + wall.w <= SQUARE_V5_GUILD_STEP.x || wall.x >= SQUARE_V5_GUILD_STEP.x + SQUARE_V5_GUILD_STEP.w).toBe(true);
        }
        // The bottom step is the hole's south edge, and the station below it, on the steps' middle.
        expect(SQUARE_V5_GUILD_STEP.y + SQUARE_V5_GUILD_STEP.h).toBe(hole.y + hole.h);
        expect(SQUARE_V5_GUILD_STAIRS.y).toBeGreaterThan(hole.y + hole.h);
        expect(SQUARE_V5_GUILD_STAIRS.x).toBe(SQUARE_V5_GUILD_STEP.x + SQUARE_V5_GUILD_STEP.w / 2);
    });

    it('adds its walls and its way down only to a contract that draws it', () => {
        const bare = { colliders: [], objects: [], stations: {}, exits: {} } as unknown as SquareV5Contract;
        expect(v5Colliders(bare)).toEqual([]);
        const drawn = { ...bare, objects: [BANNER] } as unknown as SquareV5Contract;
        expect(v5Colliders(drawn)).toEqual(v5GuildStairsColliders());
        expect(GUILD_STAIRS_DOWN).toMatchObject({ to: Scenes.GuildHall, spawnOnArrival: Scenes.HubWorld, intent: 'up', rect: SQUARE_V5_GUILD_STEP });
    });

    it('walks down from the bottom step on a v5 square that draws it, and only there', () => {
        const contract = (objects: unknown[]) => ({
            size: { width: 960, height: 720 },
            layers: { base: 'base.png' },
            colliders: [],
            objects,
            stations: {},
            spawn: { x: 300, y: 300 },
            exits: {},
        }) as unknown as SquareV5Contract;
        const roads = SQUARE_ROADS.map(road => ({ ...road, exit: { ...road.exit, rect: { x: 0, y: 0, w: 8, h: 8 } } }));
        expect(v5Descriptor(contract([]), roads, p => p).exits[GUILD_STAIRS_EXIT]).toBeUndefined();
        expect(v5Descriptor(contract([BANNER]), roads, p => p).exits[GUILD_STAIRS_EXIT]).toEqual(GUILD_STAIRS_DOWN);
    });
});

// ─── the square at the stairs (HubWorldScene) ───

const call = (scene: object, method: string, ...args: unknown[]): unknown =>
    (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

function square(lit: boolean) {
    const said: string[] = [];
    const scene = Object.assign(Object.create(HubWorldScene.prototype), {
        guildStairsLit: lit,
        guildStairsDarkShown: false,
        scene: { isActive: () => true },
        player: { inputLocked: false },
        hubMenu: { open: () => false },
        roads: new Map(),
        storyText: (key: string) => key,
        sayStory: vi.fn(async (lines: string[]) => void said.push(...lines)),
        transitionTo: vi.fn(async function (this: { leavingFor?: string }, key: string) { this.leavingFor = key; }),
        transitionToLazy: vi.fn(async function (this: { leavingFor?: string }, key: string) { this.leavingFor = key; }),
        storyState: { hasBeat: vi.fn(async (beat: string) => lit && beat === GUILD_STAIRS_BEAT) },
    });
    return { scene, said };
}

describe('the square at the guild stairs (doc 87 §3.2, §3.3)', () => {
    it('dark: pressing says it is dark all the way down, and goes nowhere', async () => {
        const { scene, said } = square(false);
        await call(scene, 'openStation', GUILD_STAIRS_STATION);
        expect(said).toEqual([GUILD_STAIRS_DARK_LINE]);
        expect(scene.transitionToLazy).not.toHaveBeenCalled();
        expect(scene.player.inputLocked).toBe(false);
    });

    it('lit: pressing goes down into the hall, arriving at the stairs\' foot', async () => {
        const { scene, said } = square(true);
        await call(scene, 'openStation', GUILD_STAIRS_STATION);
        expect(said).toEqual([]);
        expect(scene.player.inputLocked).toBe(true);
        expect(scene.transitionToLazy).toHaveBeenCalledExactlyOnceWith(Scenes.GuildHall, { from: Scenes.HubWorld });
    });

    it('walking into the dark stairs is refused, with its line once per approach; lit, it is a way out', () => {
        const dark = square(false);
        expect(call(dark.scene, 'canDepart', GUILD_STAIRS_EXIT)).toBe(false);
        expect(call(dark.scene, 'canDepart', GUILD_STAIRS_EXIT)).toBe(false);
        expect(dark.said).toEqual([GUILD_STAIRS_DARK_LINE]);
        const lit = square(true);
        expect(call(lit.scene, 'canDepart', GUILD_STAIRS_EXIT)).toBe(true);
        expect(lit.said).toEqual([]);
    });

    it('hands the walk down to the hall\'s own chunk, and draws no road sign on the steps', async () => {
        const { scene } = square(true);
        await call(scene, 'departTo', GUILD_STAIRS_DOWN);
        expect(scene.transitionToLazy).toHaveBeenCalledExactlyOnceWith(Scenes.GuildHall, { from: Scenes.HubWorld });
        expect(scene.transitionTo).not.toHaveBeenCalled();
        expect(call(scene, 'exitSignShown', GUILD_STAIRS_EXIT)).toBe(false);
        expect(call(scene, 'exitSignShown', 'north')).toBe(true);
    });

    it('reads the stairs lit from the beat that opens the guild\'s books (A1-3), and dark on a save it cannot read', async () => {
        expect(GUILD_STAIRS_BEAT).toBe('act1.alakazam-sighting');
        expect(await call(square(true).scene, 'readGuildStairsLit')).toBe(true);
        expect(await call(square(false).scene, 'readGuildStairsLit')).toBe(false);
        const broken = square(true).scene;
        broken.storyState.hasBeat = vi.fn(async () => { throw new Error('save closed'); });
        expect(await call(broken, 'readGuildStairsLit')).toBe(false);
    });
});
