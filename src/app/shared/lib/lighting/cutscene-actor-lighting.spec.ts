import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { CutsceneStage } from '../../../features/dungeon/lib/cutscene/cutscene-stage';
import { PMDAnimationDriver } from '../../../features/dungeon/lib/dungeon-player/pmd-animation-driver';
import { PokemonSpriteManager } from '../../../features/dungeon/lib/dungeon-player/pokemon-sprite-manager';
import type { PokemonLoaderService } from '../../../features/dungeon/lib/dungeon-player/pokemon-loader.service';
import { DISTRICT_DEPTHS, districtActorDepth } from '../../../features/town/scenes/district/district-plumbing';
import { SQUARE_V5_LIGHT_MAP_DEPTH } from '../../../features/town/scenes/hub-world/square-v5-layout';
import { lightMapAmbient } from './light-map';
import type { LightSource } from './light-map';
import { LightMapLayer, worldLightOn } from './light-map-layer';
import { lightingAtTime, lightingPhaseAtTime } from './lighting-clock';
import type { LightingProfile } from './lighting.types';
import { TownLighting } from './town-lighting';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import { newYorkTime } from '../../../../testing/civil-time';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * Cutscene actors take the scene's light (owner 2026-11-06: "during cutscenes
 * the Pokémon sprites are lit as if it's daytime even when the scene is at
 * dusk or night, so they look pasted on").
 *
 * A town's evening reaches a Pokémon two ways, and a cast member spawned by
 * `CutsceneStage` has to come out of both exactly as a live townsfolk does:
 * - the grade, a tint `TownLighting` writes on every body registered with it
 *   (`registerOutdoorPokemon`, from `PMDAnimationDriver.initSprites`): the
 *   districts, the plot, the beach;
 * - the square's light map, a MULTIPLY layer the night and the lamps are
 *   drawn into, which lights whatever is under its depth. The square's
 *   cutscenes pin their cast at 40 to 42, and the map sat at 40 itself, so
 *   the cast drew over the night.
 */

/** The depths the square's, the shore's and the beach's scripts pin a cast at. */
const CAST_DEPTHS = [40, 41, 42] as const;
/** Where both stand: a lamp's reach, so the lamp's light is in the comparison. */
const SPOT = { x: 300, y: 260 };
const LAMP: LightSource = { id: 'lamp', x: 320, y: 250, radius: 64, colour: 0xffd27a, level: 1, strength: 0.9 };

const HOURS = [
    { label: 'the evening fade (18:00)', at: newYorkTime(2026, 9, 4, 18), phase: 'evening' },
    { label: 'dusk (19:30)', at: newYorkTime(2026, 9, 4, 19, 30), phase: 'dusk' },
    { label: 'night (22:00)', at: newYorkTime(2026, 9, 4, 22), phase: 'night' },
] as const;

/** A sprite scene with what `TownLighting` and `LightMapLayer` reach for. */
function litScene() {
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk'], { id: '0025' }));
    const rt = {
        visible: true,
        texture: { setFilter: vi.fn() },
        setOrigin: () => rt, setDepth: (depth: number) => Object.assign(rt, { depth }), setName: () => rt,
        setBlendMode: () => rt, setVisible: (visible: boolean) => Object.assign(rt, { visible }),
        clear: vi.fn(), fill: vi.fn(), stamp: vi.fn(), render: vi.fn(), destroy: vi.fn(),
    };
    const scene = fake.scene as unknown as Record<string, unknown> & {
        textures: Record<string, unknown>; add: Record<string, unknown>;
    };
    // No `gl`: the crossfade mode is off, which an actor never uses anyway.
    scene['game'] = { events: new TestEventEmitter(), renderer: {} };
    scene['children'] = { moveAbove: vi.fn(), moveBelow: vi.fn() };
    // The lamp's stamp is baked into a canvas the maths never reads.
    scene.textures['createCanvas'] = () => null;
    scene.add['renderTexture'] = () => rt;
    return fake.scene as unknown as Phaser.Scene;
}

function loader(): PokemonLoaderService {
    return {
        loadPokemon: async (scene: Phaser.Scene, id: string) => {
            const manager = new PokemonSpriteManager(scene, id);
            manager.preloadManifest();
            scene.load.start();
            await manager.initialize();
            return manager;
        },
    } as unknown as PokemonLoaderService;
}

/** A live townsfolk, as the districts build one: a driver's body, y-sorted into the actor band. */
async function liveNpc(scene: Phaser.Scene, at: { x: number; y: number }) {
    const manager = await loader().loadPokemon(scene, '0025', 'Pikachu');
    const { sprite } = new PMDAnimationDriver(scene, manager).initSprites(at.x, at.y);
    sprite.setDepth(districtActorDepth(at.y));
    return sprite;
}

async function stage(profile: LightingProfile, at: Date, map: boolean) {
    const scene = litScene();
    const lighting = new TownLighting(scene, profile, () => at);
    const night = map
        ? new LightMapLayer(scene, { width: 944, height: 704, depth: SQUARE_V5_LIGHT_MAP_DEPTH })
        : undefined;
    night?.update(lightMapAmbient(lightingAtTime(at)), [LAMP]);
    return { scene, lighting, night, cast: new CutsceneStage(scene, loader()) };
}

const rounded = (light: { r: number; g: number; b: number }) =>
    [light.r, light.g, light.b].map(channel => Math.round(channel * 1000) / 1000);

describe('cutscene actors are lit as the live townsfolk are', () => {
    it.each(HOURS)('the hours below are the phases they are named for: $label', ({ at, phase }) => {
        expect(lightingPhaseAtTime(at)).toBe(phase);
    });

    describe.each(HOURS)('at $label', ({ at }) => {
        it('takes the outdoor grade on a map without a light map (districts, plot, beach)', async () => {
            const { scene, lighting, cast } = await stage({}, at, false);
            const npc = await liveNpc(scene, SPOT);
            for (const depth of [undefined, ...CAST_DEPTHS]) {
                const actor = await cast.spawn('Pikachu', SPOT, depth === undefined ? {} : { depth });
                const light = worldLightOn(scene, actor!.sprite);
                expect(rounded(light), `depth ${depth}`).toEqual(rounded(worldLightOn(scene, npc)));
                expect(light.r + light.g + light.b, `depth ${depth}`).toBeLessThan(3);
                expect(actor!.sprite.tintTopLeft).toBe(npc.tintTopLeft);
            }
            lighting.destroy();
        });

        it('stands under the square’s light map, ambient and lamp alike', async () => {
            const { scene, lighting, night, cast } = await stage({ lightMap: true }, at, true);
            const npc = await liveNpc(scene, SPOT);
            const npcLight = worldLightOn(scene, npc);
            // The night (and the lamp) is in the map, not in the tint.
            expect(npc.tintTopLeft).toBe(0xffffff);
            expect(npcLight.r + npcLight.g + npcLight.b).toBeLessThan(3);
            for (const depth of CAST_DEPTHS) {
                const actor = await cast.spawn('Pikachu', SPOT, { depth });
                expect(actor!.sprite.depth, `depth ${depth}`).toBeLessThan(night!.depth);
                expect(rounded(worldLightOn(scene, actor!.sprite)), `depth ${depth}`).toEqual(rounded(npcLight));
            }
            lighting.destroy();
            night!.destroy();
        });
    });

    it('the old halfway depth tied with the cast, which then drew over the night', async () => {
        // The regression itself: a map at 40 and a cast pinned at 40 resolve
        // to daylight, which is what the owner saw.
        const at = HOURS[2].at;
        const scene = litScene();
        const lighting = new TownLighting(scene, { lightMap: true }, () => at);
        const halfway = (DISTRICT_DEPTHS.above + DISTRICT_DEPTHS.stationLabel) / 2;
        const night = new LightMapLayer(scene, { width: 944, height: 704, depth: halfway });
        night.update(lightMapAmbient(lightingAtTime(at)), [LAMP]);
        const actor = await new CutsceneStage(scene, loader()).spawn('Pikachu', SPOT, { depth: 40 });
        expect(rounded(worldLightOn(scene, actor!.sprite))).toEqual([1, 1, 1]);
        expect(SQUARE_V5_LIGHT_MAP_DEPTH).toBeGreaterThan(Math.max(...CAST_DEPTHS));
        lighting.destroy();
        night.destroy();
    });
});
