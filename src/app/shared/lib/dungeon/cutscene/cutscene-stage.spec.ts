import { vi } from 'vitest';
import { CutsceneStage } from './cutscene-stage';
import type { CutsceneAnimationDecl } from './cutscene-stage';
import { PokemonSpriteManager } from '../dungeon-player/pokemon-sprite-manager';
import type { PokemonLoaderService } from '../dungeon-player/pokemon-loader.service';
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import type { FakePhaserScene } from '../../../../../testing/phaser-scene.fake';

/**
 * Cutscene animation declarations (the owner's constraint on narrowing:
 * "just have to be careful with animated scenes that might rely on
 * specific animations being loaded").
 *
 * A scene states what it needs up front; the stage guarantees it is in
 * place BEFORE the first beat, and scopes the cast's load to it. A scene
 * that declares nothing is untouched — full load, exactly as before.
 */

const MANIFEST_ANIMS = ['Idle', 'Walk', 'Attack', 'Hurt'];

function makeStage(): {
    fake: FakePhaserScene;
    stage: CutsceneStage;
    loadPokemon: ReturnType<typeof vi.fn>;
} {
    const fake = fakePhaserScene(makeSpriteManifest(MANIFEST_ANIMS, { id: '0025' }));
    const loadPokemon = vi.fn(
        async (
            scene: Phaser.Scene,
            id: string,
            _name: string,
            opts?: { animations?: readonly string[] },
        ) => {
            const manager = new PokemonSpriteManager(scene, id, {
                animations: opts?.animations,
            });
            manager.preloadManifest();
            scene.load.start();
            await manager.initialize();
            return manager;
        },
    );
    const loader = { loadPokemon } as unknown as PokemonLoaderService;
    return { fake, stage: new CutsceneStage(fake.scene, loader), loadPokemon };
}

/** Pikachu — `getPMDSpriteInfo` resolves it to sprite id 0025. */
const CAST = 'Pikachu';

describe('CutsceneStage animation declarations', () => {
    it('has the declared animations loaded before the first beat runs', async () => {
        const { fake, stage } = makeStage();
        const decl: CutsceneAnimationDecl = [
            { species: CAST, animations: ['Idle', 'Walk', 'Hurt'] },
        ];
        let loadedAtFirstBeat: string[] = [];

        await stage.present(decl, async () => {
            loadedAtFirstBeat = fake.loadedAnimNames().sort();
        });

        expect(loadedAtFirstBeat).toEqual(['Hurt', 'Idle', 'Walk']);
    });

    it('lets the first beat play a declared animation for real, with no fallback', async () => {
        const { fake, stage } = makeStage();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        const played = await stage.present(
            [{ species: CAST, animations: ['Idle', 'Walk', 'Hurt'] }],
            async () => {
                const actor = await stage.spawn(CAST, { x: 0, y: 0 });
                actor!.driver.playNamed('Hurt', 'down');
                return (actor!.sprite as unknown as { played: string[] }).played;
            },
        );

        expect(played.some(key => key.includes('_Hurt_'))).toBe(true);
        // No "not loaded" warning: nothing had to degrade
        expect(warn).not.toHaveBeenCalled();
        expect(fake.loadedAnimNames()).not.toContain('Attack');
        warn.mockRestore();
    });

    it('scopes the cast load to what was declared', async () => {
        const { fake, stage, loadPokemon } = makeStage();

        await stage.present([{ species: CAST, animations: ['Idle', 'Walk'] }], async () => {
            await stage.spawn(CAST, { x: 0, y: 0 });
        });

        expect(loadPokemon).toHaveBeenCalledWith(fake.scene, '0025', CAST, {
            animations: ['Idle', 'Walk'],
        });
        expect(fake.loadedAnimNames().sort()).toEqual(['Idle', 'Walk']);
    });

    it('a scene that declares nothing still loads the full set', async () => {
        const { fake, stage, loadPokemon } = makeStage();

        await stage.present(undefined, async () => {
            await stage.spawn(CAST, { x: 0, y: 0 });
        });

        expect(loadPokemon).toHaveBeenCalledWith(fake.scene, '0025', CAST, undefined);
        expect(fake.loadedAnimNames().sort()).toEqual([...MANIFEST_ANIMS].sort());
    });

    it('widens the one manager the scene already spawned from, rather than loading a second', async () => {
        const { stage, loadPokemon } = makeStage();
        await stage.ensureLoaded([{ species: CAST, animations: ['Idle', 'Walk'] }]);
        const actor = await stage.spawn(CAST, { x: 0, y: 0 });

        // A later beat declares more (a scene that stages in two passes)
        await stage.ensureLoaded([{ species: CAST, animations: ['Attack'] }]);
        actor!.driver.playNamed('Attack', 'down');

        expect(loadPokemon).toHaveBeenCalledTimes(1);
        const played = (actor!.sprite as unknown as { played: string[] }).played;
        expect(played.at(-1)).toContain('_Attack_');
    });

    it('forgets its declarations when the set is struck', async () => {
        const { fake, stage, loadPokemon } = makeStage();
        await stage.ensureLoaded([{ species: CAST, animations: ['Idle', 'Walk'] }]);

        stage.destroyAll();
        await stage.spawn(CAST, { x: 0, y: 0 });

        // The next scene's spawn is unscoped again, not stuck with the
        // previous scene's narrow set
        expect(loadPokemon).toHaveBeenLastCalledWith(fake.scene, '0025', CAST, undefined);
    });

    it('does not abort the scene when a cast member fails to load', async () => {
        const { stage, loadPokemon } = makeStage();
        loadPokemon.mockResolvedValueOnce(undefined);

        const beats: string[] = [];
        await stage.present([{ species: CAST, animations: ['Idle'] }], async () => {
            beats.push('played');
        });

        expect(beats).toEqual(['played']);
    });
});

/**
 * A cast member's coat (owner report 2026-09-30): the hero is the player's
 * own leader, so a shiny one is shiny in their story too.
 */
describe('CutsceneStage coats', () => {
    it('stages a coated actor on its own manager, with the declared set', async () => {
        const { stage, loadPokemon } = makeStage();
        await stage.ensureLoaded([{ species: CAST, animations: ['Idle', 'Walk'] }]);

        const npc = await stage.spawn(CAST, { x: 0, y: 0 });
        const hero = await stage.spawn(CAST, { x: 0, y: 0 }, { variant: { shiny: true } });

        expect(loadPokemon).toHaveBeenLastCalledWith(
            expect.anything(),
            '0025',
            CAST,
            { shiny: true, animations: ['Idle', 'Walk'] },
        );
        expect(hero!.driver).not.toBe(npc!.driver);
        // …and a second shiny of that species reuses the first.
        await stage.spawn(CAST, { x: 0, y: 0 }, { variant: { shiny: true } });
        expect(loadPokemon).toHaveBeenCalledTimes(2);
    });
});

describe('StageActor.fadeTo', () => {
    it('fades the body to the alpha asked and the shadow to half of it, over the time asked', async () => {
        const { fake, stage } = makeStage();
        const actor = (await stage.spawn(CAST, { x: 0, y: 0 }))!;
        const before = fake.tweenCalls.length;
        await actor.fadeTo(0.8, 300);

        expect(actor.sprite.alpha).toBe(0.8);
        expect(actor.shadow.alpha).toBeCloseTo(0.4);
        expect(fake.tweenCalls.slice(before).map(t => t['duration'])).toEqual([300, 300]);
    });
});

describe('CutsceneStage.actorFrames (ticket #3303, B3D-12)', () => {
    it('lists the cast in spawn order, as copies: id, species, coat, feet, facing, walk and alpha', async () => {
        const { stage } = makeStage();
        expect(stage.actorFrames()).toEqual([]);
        const npc = (await stage.spawn(CAST, { x: 10, y: 20 }, { facing: 'left' }))!;
        await stage.spawn(CAST, { x: 30, y: 40 }, { variant: { shiny: true } });
        npc.setAlpha(0.5);
        expect(stage.actorFrames()).toEqual([
            { id: '1', species: CAST, variant: {}, x: 10, y: 20, dir: 'left', moving: false, alpha: 0.5 },
            { id: '2', species: CAST, variant: { shiny: true }, x: 30, y: 40, dir: 'down', moving: false, alpha: 1 },
        ]);
        // A hidden sprite is not drawn, whatever its alpha.
        npc.sprite.setVisible(false);
        expect(stage.actorFrames()[0].alpha).toBe(0);
        // Writing to a frame moves nobody.
        const [frame] = stage.actorFrames();
        (frame as { x: number }).x = 999;
        expect(npc.sprite.x).toBe(10);
    });

    it('says an actor is moving only while a walk is under way, and where it has got to', async () => {
        const { fake, stage } = makeStage();
        const actor = (await stage.spawn(CAST, { x: 0, y: 0 }))!;
        const tweens = fake.scene.tweens as unknown as { add: (config: { onComplete?: () => void }) => unknown };
        const inline = tweens.add;
        let arrive: () => void = () => undefined;
        tweens.add = config => {
            arrive = () => {
                inline(config);
            };
            return config;
        };
        const walk = actor.walkTo({ x: 48, y: 0 });
        expect(stage.actorFrames()[0]).toMatchObject({ moving: true, dir: 'right', x: 0 });
        arrive();
        await walk;
        expect(stage.actorFrames()[0]).toMatchObject({ moving: false, dir: 'right', x: 48 });
    });

    it('never hands out an id twice, not after a removal nor after the set is struck', async () => {
        const { stage } = makeStage();
        const first = (await stage.spawn(CAST, { x: 0, y: 0 }))!;
        stage.remove(first);
        await stage.spawn(CAST, { x: 0, y: 0 });
        stage.destroyAll();
        await stage.spawn(CAST, { x: 0, y: 0 });
        expect(stage.actorFrames().map(frame => frame.id)).toEqual(['3']);
        expect(first.cast.id).toBe('1');
    });
});
