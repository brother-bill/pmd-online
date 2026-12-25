import { describe, expect, it, vi } from 'vitest';
import { getHouse, houseForTier } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import type { HomeSnapshot } from '../../../shared/lib/home-snapshot/home-snapshot';
import { LightingSpriteFixture, textureFixture } from '../../../shared/lib/lighting/lighting-test-fixtures';
import { PlotScene } from './plot.scene';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The tent on the plot: the regular one for every starter (owner
 * 2026-12-21), while the 3D camp still hears whose it is; through the scene's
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
        structureDepth: () => 0,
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

describe('PlotScene — one tent for every starter', () => {
    it('draws the regular tent for a hero on a starter line, though that line\'s sheet is live', async () => {
        const { subject, drawn } = scene({ live: ['Tent.Flip', 'Tent_Charmander.None'], heroTent: 'tent_charmander' });
        await methods.createStructure.call(subject);
        expect(subject.structure).toBe(getHouse('tent'));
        expect(drawn).toEqual(['Tent.Flip']);
        // The 3D camp asks for this one's model (`intended`).
        expect(subject.standingStructure().id).toBe('tent_charmander');
    });

    it('draws the same tent for a hero on no line', async () => {
        const { subject, drawn } = scene({ live: ['Tent.Flip'] });
        await methods.createStructure.call(subject);
        expect(subject.structure).toBe(getHouse('tent'));
        expect(drawn).toEqual(['Tent.Flip']);
        expect(subject.standingStructure().id).toBe('tent');
    });

    it('a visitor sees the regular tent at tier 0 and the plain house from tier 1, whatever the host\'s starter', () => {
        const live = ['Tent.Flip', 'Tent_Pikachu.None', 'House_Normal.None'];
        const at = (tier: number) => scene({ live, snapshot: { house: 'tent_pikachu', tier } }).subject;
        expect(at(0).viewStructure()).toBe(getHouse('tent'));
        expect(at(0).standingStructure().id).toBe('tent_pikachu');
        // Without the accepted V2 sheet that plain house is its legacy painting.
        expect(at(1).viewStructure()).toBe(getHouse('house')!.visual!.legacy);
    });
});
