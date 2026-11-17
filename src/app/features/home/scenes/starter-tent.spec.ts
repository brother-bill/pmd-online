import { describe, expect, it, vi } from 'vitest';
import { getHouse, houseForTier } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import type { HomeSnapshot } from '../../../shared/lib/home-snapshot/home-snapshot';
import { LightingSpriteFixture, textureFixture } from '../../../shared/lib/lighting/lighting-test-fixtures';
import { PlotScene } from './plot.scene';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The starter tent on the plot (ticket #1583, part 4), through the scene's
 * own `viewStructure` / `createStructure` with stand-ins for its services —
 * the `plot-lighting.spec.ts` way, without constructing Angular.
 */
const methods = PlotScene.prototype as unknown as {
    viewStructure(): HouseDef;
    standingStructure(): HouseDef;
    createStructure(): Promise<void>;
};

/** Which objects/ keys the "live manifest" carries in a test. */
function scene(opts: {
    live: readonly string[];
    snapshot?: Pick<HomeSnapshot, 'house' | 'tier'>;
    heroTent?: 'tent_charmander';
}) {
    const drawn: string[] = [];
    const subject = {
        visits: { snapshot: () => opts.snapshot ?? null },
        terrains: { structureFor: (tier: number) => houseForTier('house', tier, opts.heroTent) },
        editor: { tier: () => 0 },
        debugMarkers: false,
        structureLoad: 0,
        structure: undefined as HouseDef | undefined,
        structureSprite: undefined,
        anchors: { door: { x: 200, y: 300 } },
        scene: { isActive: () => true },
        yardSize: () => ({ w: 8, h: 4 }),
        time: { now: 0 },
        sheetLoader: {
            exists: (_category: string, sheet: string) => opts.live.includes(sheet),
            // A bare entry: enough for a held-frame sheet, never the accepted V2 grid.
            get: (_category: string, sheet: string) => opts.live.includes(sheet) ? { key: sheet } : undefined,
            ensureLoaded: vi.fn().mockResolvedValue(true),
            textureKey: (_category: string, sheet: string) => sheet,
        },
        textures: { exists: () => true },
        add: {
            sprite: (_x: number, _y: number, key: string) => {
                drawn.push(key);
                return new LightingSpriteFixture(textureFixture(key, 80, 80));
            },
        },
        registerLightingArt: vi.fn(),
        loadHouseVisual: vi.fn().mockResolvedValue(null),
        viewStructure: () => methods.viewStructure.call(subject),
        standingStructure: () => methods.standingStructure.call(subject),
    };
    return { subject, drawn };
}

describe('PlotScene — the starter tent', () => {
    it('draws the hero\'s tent at tier 0 once its sheet is live', async () => {
        const { subject, drawn } = scene({ live: ['Tent.Flip', 'Tent_Charmander.None'], heroTent: 'tent_charmander' });
        await methods.createStructure.call(subject);
        expect(subject.structure?.id).toBe('tent_charmander');
        expect(drawn).toEqual(['Tent_Charmander.None']);
    });

    it('draws the plain tent while the themed sheet is missing', async () => {
        const { subject, drawn } = scene({ live: ['Tent.Flip'], heroTent: 'tent_charmander' });
        await methods.createStructure.call(subject);
        expect(subject.structure).toBe(getHouse('tent'));
        expect(drawn).toEqual(['Tent.Flip']);
    });

    it('a visitor sees the host\'s themed tent at tier 0, and the plain house from tier 1', () => {
        const live = ['Tent.Flip', 'Tent_Pikachu.None', 'House_Normal.None'];
        expect(scene({ live, snapshot: { house: 'tent_pikachu', tier: 0 } }).subject.viewStructure().id)
            .toBe('tent_pikachu');
        expect(scene({ live, snapshot: { house: 'tent_pikachu', tier: 1 } }).subject.viewStructure().id)
            .toBe('house');
        // Without the accepted V2 sheet that plain house is its legacy painting.
        expect(scene({ live, snapshot: { house: 'tent_pikachu', tier: 1 } }).subject.viewStructure())
            .toBe(getHouse('house')!.visual!.legacy);
        // The visitor's own manifest decides: no art here, the plain tent.
        expect(scene({ live: ['Tent.Flip'], snapshot: { house: 'tent_pikachu', tier: 0 } }).subject.viewStructure().id)
            .toBe('tent');
    });
});
