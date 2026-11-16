import { describe, expect, it } from 'vitest';
import type Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    DistrictTextureLedger,
    districtTextureBudgetBytes,
    districtTextureLedger,
    districtTexturePrefixes,
    sceneIsLive,
    sweepDistrictTextures,
    texturesOnScreen,
    type TextureRow,
} from './district-texture-budget';

const MIB = 1024 * 1024;
const RUNNING = 5;
const SHUTDOWN = 8;

/**
 * The town's art as the 2026-11-04 probe measured it (MB, RGBA estimate,
 * docs/audit/2026-11-04-district-texture-budget.md), cut down to the keys
 * that carry the weight.
 */
const SQUARE_ATLAS = 'HubWorldScene-v5:atlas:atlas/square-v5-atlas-61bc2209.png';
const TOWN: Record<string, number> = {
    [SQUARE_ATLAS]: 2.87,
    'HubWorldScene-v5-below': 2.54,
    'HubWorldScene-v4:anim:water': 2.31,
    'HubWorldScene-v4:baked:water': 2.31,
    'HubWorldScene-v5:plant-sway:115eab46': 0.89,
    'DistrictNorthScene-below': 2.42,
    'district:DistrictSouthScene:Water': 2.77,
    'DistrictSouthScene-below': 1.11,
    'plot-forest-below': 1.06,
    'furniture-bed-turnaround': 2.43,
    // Not town art: Pokémon sheets have their own eviction, boot art none.
    'Idle_Anim_0025_0000': 0.41,
    titleScreenPoster: 7.91,
};
/** Square + one map, and no more: the budget that shows the order (and that the phone's is not, see below). */
const TIGHT_MB = 16;
const PREFIXES: Record<string, string[]> = {
    HubWorldScene: [...districtTexturePrefixes('HubWorldScene-v5'), 'HubWorldScene-'],
    DistrictNorthScene: districtTexturePrefixes('DistrictNorthScene'),
    DistrictSouthScene: districtTexturePrefixes('DistrictSouthScene'),
    PlotScene: [...districtTexturePrefixes('plot-forest'), 'furniture-'],
};

/** A town walk on the ledger: `enter` begins a visit, makes it the one live scene, and plans its reveal sweep. */
function town(budgetMb: number) {
    const ledger = new DistrictTextureLedger();
    const resident = new Map<string, number>();
    let live = '';
    const enter = (scene: string, keys: string[], inUse: string[] = []) => {
        ledger.beginVisit(scene, PREFIXES[scene]);
        for (const key of keys) resident.set(key, TOWN[key]! * MIB);
        live = scene;
        const rows: TextureRow[] = [...resident].map(([key, bytes]) => ({ key, bytes }));
        const plan = ledger.plan(rows, key => key === live, new Set(inUse), budgetMb * MIB);
        for (const key of plan.evict) resident.delete(key);
        return plan;
    };
    return { ledger, resident, enter };
}

const SQUARE = [SQUARE_ATLAS, 'HubWorldScene-v5-below', 'HubWorldScene-v4:anim:water', 'HubWorldScene-v4:baked:water',
    'HubWorldScene-v5:plant-sway:115eab46', 'Idle_Anim_0025_0000', 'titleScreenPoster'];
const NORTH = ['DistrictNorthScene-below'];
const SOUTH = ['district:DistrictSouthScene:Water', 'DistrictSouthScene-below'];
const PLOT = ['plot-forest-below', 'furniture-bed-turnaround'];

describe('district texture budget — eviction order', () => {
    it('drops the map visited longest ago first, and the square it keeps walking back to never', () => {
        const walk = town(TIGHT_MB);
        const evicted: string[] = [];
        for (const [scene, keys] of [
            ['HubWorldScene', SQUARE], ['DistrictNorthScene', NORTH], ['HubWorldScene', []],
            ['DistrictSouthScene', SOUTH], ['HubWorldScene', []], ['PlotScene', PLOT], ['HubWorldScene', []],
        ] as const) evicted.push(...walk.enter(scene, [...keys]).evict);

        // The Guild Grounds (oldest) went at the Landing's reveal, the Landing's
        // sea (its largest) at the plot's, which was enough.
        expect(evicted).toEqual(['DistrictNorthScene-below', 'district:DistrictSouthScene:Water']);
        expect(walk.resident.has(SQUARE_ATLAS)).toBe(true);
    });

    it('evicts the largest texture of one visit first, and only as much as the budget needs', () => {
        const walk = town(14);
        walk.enter('DistrictSouthScene', SOUTH);
        // Square 10.92 + Landing 3.88 = 14.8 MB of town art against 14: one texture is enough.
        expect(walk.enter('HubWorldScene', SQUARE).evict).toEqual(['district:DistrictSouthScene:Water']);
        expect(walk.resident.has('DistrictSouthScene-below')).toBe(true);
    });

    it('keeps the square\'s atlas over a round trip to a map and back when the budget holds both', () => {
        const walk = town(TIGHT_MB);
        walk.enter('HubWorldScene', SQUARE);
        expect(walk.enter('DistrictNorthScene', NORTH).evict).toEqual([]);
        expect(walk.enter('HubWorldScene', []).evict).toEqual([]);
        expect(walk.resident.has(SQUARE_ATLAS)).toBe(true);
    });

    it('holds the whole core loop (square, Guild Grounds, Landing, plot) on a phone, so walking it never refetches', () => {
        const mb = (keys: string[]) => keys.reduce((sum, key) => sum + TOWN[key]!, 0);
        const square = mb(SQUARE.filter(key => key.startsWith('HubWorldScene')));
        for (const map of [NORTH, SOUTH, PLOT]) expect(square + mb(map)).toBeLessThanOrEqual(TIGHT_MB);
        const loop = square + mb(NORTH) + mb(SOUTH) + mb(PLOT);
        expect(loop).toBeLessThanOrEqual(BALANCE.districtTextureBudget.phoneMb);
        expect(BALANCE.districtTextureBudget.phoneMb).toBeLessThanOrEqual(BALANCE.districtTextureBudget.desktopMb);

        const walk = town(BALANCE.districtTextureBudget.phoneMb);
        const evicted: string[] = [];
        for (let round = 0; round < 3; round++) {
            for (const [scene, keys] of [['HubWorldScene', SQUARE], ['DistrictNorthScene', NORTH], ['HubWorldScene', []],
                ['DistrictSouthScene', SOUTH], ['HubWorldScene', []], ['PlotScene', PLOT]] as const) {
                evicted.push(...walk.enter(scene, [...keys]).evict);
            }
        }
        expect(evicted).toEqual([]);
    });

    it('never counts or evicts art no town map claims (Pokémon sheets, the title poster)', () => {
        const walk = town(0);
        walk.enter('HubWorldScene', SQUARE);
        const plan = walk.enter('DistrictNorthScene', NORTH);
        expect(plan.evict).not.toContain('Idle_Anim_0025_0000');
        expect(plan.evict).not.toContain('titleScreenPoster');
        expect(walk.resident.has('titleScreenPoster')).toBe(true);
    });
});

describe('district texture budget — what is never evicted', () => {
    it('never evicts what the entering scene declares, even alone over the budget', () => {
        const walk = town(0);
        const plan = walk.enter('HubWorldScene', SQUARE);
        expect(plan.trackedBytes).toBeGreaterThan(0);
        expect(plan.evict).toEqual([]);
    });

    it('never evicts a painting the entering scene holds by name (the home room\'s yard draws another camp)', () => {
        const ledger = new DistrictTextureLedger();
        ledger.beginVisit('PlotScene', PREFIXES['PlotScene']);
        ledger.beginVisit('HomeRoomScene', districtTexturePrefixes('home-room'));
        ledger.hold('HomeRoomScene', ['plot-forest-below']);
        const plan = ledger.plan([{ key: 'plot-forest-below', bytes: MIB }], key => key === 'HomeRoomScene', new Set(), 0);
        expect(plan.evict).toEqual([]);
    });

    it('never evicts a texture a live scene displays, whoever claimed it (a cutscene, another map)', () => {
        const ledger = new DistrictTextureLedger();
        ledger.beginVisit('DistrictNorthScene', PREFIXES['DistrictNorthScene']);
        ledger.beginVisit('HubWorldScene', PREFIXES['HubWorldScene']);
        const rows = [{ key: 'DistrictNorthScene-below', bytes: 3 * MIB }];
        expect(ledger.plan(rows, key => key === 'HubWorldScene', new Set(['DistrictNorthScene-below']), 0).evict).toEqual([]);
        expect(ledger.plan(rows, key => key === 'HubWorldScene', new Set(), 0).evict).toEqual(['DistrictNorthScene-below']);
    });

    it('keeps shared art (the plot\'s and the café\'s furniture) while either scene is live, dated by the later visit', () => {
        const ledger = new DistrictTextureLedger();
        ledger.beginVisit('PlotScene', ['furniture-']);
        ledger.beginVisit('DistrictNorthScene', PREFIXES['DistrictNorthScene']);
        ledger.beginVisit('RestaurantScene', ['furniture-']);
        const rows = [{ key: 'furniture-bed', bytes: MIB }, { key: 'DistrictNorthScene-below', bytes: MIB }];
        expect(ledger.plan(rows, key => key === 'RestaurantScene', new Set(), 0).evict).toEqual(['DistrictNorthScene-below']);
        // Café left too: the furniture's date is the café's visit, newer than the Guild Grounds'.
        expect(ledger.plan(rows, () => false, new Set(), MIB).evict).toEqual(['DistrictNorthScene-below']);
    });

    it('a scene that stands on many maps (the friend areas) claims only the one it is on now', () => {
        const ledger = new DistrictTextureLedger();
        const rows: TextureRow[] = [];
        for (const slug of ['beau-plains', 'safari', 'crater']) {
            ledger.beginVisit('ZoneScene', districtTexturePrefixes(`zone-${slug}`));
            ledger.hold('ZoneScene', [`zone-${slug}-below`]);
            rows.push({ key: `zone-${slug}-below`, bytes: 2 * MIB });
        }
        // Still in the Zone scene, on the crater: the plains go, oldest first.
        expect(ledger.plan(rows, key => key === 'ZoneScene', new Set(), 2 * MIB).evict)
            .toEqual(['zone-beau-plains-below', 'zone-safari-below']);
    });

    it('a new visit drops the last visit\'s by-name claims, but the art stays tracked and evictable', () => {
        const ledger = new DistrictTextureLedger();
        ledger.beginVisit('HomeRoomScene', []);
        ledger.hold('HomeRoomScene', ['plot-beach-below']);
        const rows = [{ key: 'plot-beach-below', bytes: MIB }];
        expect(ledger.plan(rows, () => true, new Set(), 0).evict).toEqual([]);
        ledger.beginVisit('HomeRoomScene', []);
        expect(ledger.plan(rows, () => true, new Set(), 0).evict).toEqual(['plot-beach-below']);
    });
});

describe('district texture budget — against a registry', () => {
    interface FakeAnim { key: string; frames: { textureKey: string }[] }

    function fakeGame(textures: Record<string, [number, number]>) {
        const list: Record<string, { source: { width: number; height: number }[] }> = {};
        for (const [key, [width, height]] of Object.entries(textures)) list[key] = { source: [{ width, height }] };
        const anims = new Map<string, FakeAnim>();
        const scenes: { sys: { settings: { status: number }; displayList: { list: unknown[] } }; scene: { key: string } }[] = [];
        const registry = {
            list,
            exists: (key: string) => key in list,
            remove: (key: string) => { delete list[key]; },
        };
        const manager = { scenes, keys: {} as Record<string, unknown> };
        const addScene = (key: string, status: number, display: unknown[] = []) => {
            const scene = {
                sys: { settings: { status }, displayList: { list: display } },
                scene: { key, manager },
                textures: registry,
                anims: { anims: { getArray: () => [...anims.values()] }, remove: (k: string) => anims.delete(k) },
            };
            scenes.push(scene);
            manager.keys[key] = scene;
            return scene as unknown as Phaser.Scene;
        };
        return { list, anims, addScene, registry };
    }

    it('removes evicted textures and the animations cut from them, and keeps the entering map\'s', () => {
        const game = fakeGame({ 'DistrictNorthScene-below': [1024, 1024], 'district:DistrictSouthScene:Water': [512, 512], 'HubWorldScene-v5-below': [1024, 1024] });
        game.anims.set('district:DistrictSouthScene:Water@6', { key: 'district:DistrictSouthScene:Water@6', frames: [{ textureKey: 'district:DistrictSouthScene:Water' }] });
        game.anims.set('walk', { key: 'walk', frames: [{ textureKey: 'Walk_Anim_0025_0000' }] });
        game.addScene('DistrictNorthScene', SHUTDOWN);
        game.addScene('DistrictSouthScene', SHUTDOWN);
        const hub = game.addScene('HubWorldScene', RUNNING);
        const ledger = districtTextureLedger(game.registry);
        ledger.beginVisit('DistrictNorthScene', PREFIXES['DistrictNorthScene']);
        ledger.beginVisit('DistrictSouthScene', PREFIXES['DistrictSouthScene']);
        ledger.beginVisit('HubWorldScene', PREFIXES['HubWorldScene']);

        const plan = sweepDistrictTextures(hub, 5 * MIB);

        expect(plan.evict).toEqual(['DistrictNorthScene-below']);
        expect(Object.keys(game.list).sort()).toEqual(['HubWorldScene-v5-below', 'district:DistrictSouthScene:Water']);
        sweepDistrictTextures(hub, 4 * MIB);
        expect(game.list['district:DistrictSouthScene:Water']).toBeUndefined();
        expect([...game.anims.keys()]).toEqual(['walk']);
        expect(ledger.evictions().map(e => e.key)).toEqual(['DistrictNorthScene-below', 'district:DistrictSouthScene:Water']);
    });

    it('keeps what a sleeping scene shows, and what a live display list draws through a container or tileset', () => {
        const game = fakeGame({ 'DistrictNorthScene-below': [1024, 1024], 'tiles': [256, 256], 'DistrictSouthScene-below': [256, 256] });
        game.addScene('DistrictNorthScene', 7 /* SLEEPING */);
        const south = game.addScene('DistrictSouthScene', SHUTDOWN, [{ texture: { key: 'DistrictSouthScene-below' } }]);
        const hub = game.addScene('HubWorldScene', RUNNING, [
            { list: [{ texture: { key: 'x' } }] },
            { tileset: [{ image: { key: 'tiles' } }] },
        ]);
        const ledger = districtTextureLedger(game.registry);
        ledger.beginVisit('DistrictNorthScene', PREFIXES['DistrictNorthScene']);
        ledger.beginVisit('DistrictSouthScene', [...PREFIXES['DistrictSouthScene'], 'tiles']);
        ledger.beginVisit('HubWorldScene', PREFIXES['HubWorldScene']);

        expect(sceneIsLive(south as never)).toBe(false);
        // Added and booted but never started (INIT): owns nothing. Starting (START) owns its claims.
        expect(sceneIsLive({ sys: { settings: { status: 1 } } })).toBe(false);
        expect(sceneIsLive({ sys: { settings: { status: 2 } } })).toBe(true);
        expect([...texturesOnScreen([hub as never])].sort()).toEqual(['tiles', 'x']);
        // The shut-down Landing's display list is not read: its painting goes; the sleeping Guild Grounds' stays.
        expect(sweepDistrictTextures(hub, 0).evict).toEqual(['DistrictSouthScene-below']);
    });

    it('scopes the ledger to the registry, never the process', () => {
        const a = fakeGame({}).registry;
        const b = fakeGame({}).registry;
        expect(districtTextureLedger(a)).toBe(districtTextureLedger(a));
        expect(districtTextureLedger(a)).not.toBe(districtTextureLedger(b));
    });

    it('gives a phone the lower budget', () => {
        expect(districtTextureBudgetBytes({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' }, false))
            .toBe(BALANCE.districtTextureBudget.phoneMb * MIB);
        expect(districtTextureBudgetBytes({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }, true))
            .toBe(BALANCE.districtTextureBudget.phoneMb * MIB);
        expect(districtTextureBudgetBytes({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }, false))
            .toBe(BALANCE.districtTextureBudget.desktopMb * MIB);
    });
});
