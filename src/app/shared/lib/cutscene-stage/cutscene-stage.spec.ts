import { vi } from 'vitest';
import { CutsceneStage } from './cutscene-stage';
import { stageGround } from './stage-ground';
import type { StageGround } from './stage-ground';
import type { CutsceneAnimationDecl, StageSort } from './cutscene-stage';
import { STAGE_CURTAIN_DEPTH, curtainRects } from './stage-frame';
import type { StageFrame } from './stage-frame';
import { offViewClearancePx } from './off-view';
import { BALANCE } from '../../config/balance.config';
import { PokemonSpriteManager } from '../pokemon-sprite/pokemon-sprite-manager';
import { PMDAnimationDriver } from '../pokemon-sprite/pmd-animation-driver';
import type { PokemonLoaderService } from '../pokemon-sprite/pokemon-loader.service';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import type { FakePhaserScene } from '../../../../testing/phaser-scene.fake';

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

function makeStage(ground?: StageGround, sort?: StageSort, frame?: StageFrame): {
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
    return { fake, stage: new CutsceneStage(fake.scene, loader, ground, sort, frame), loadPokemon };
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

/**
 * Gives the fake scene what an accessory rig builds with: the shared canvas
 * atlas and one image per worn piece (the driver spec's stand-ins).
 */
function letSceneDrawAccessories(fake: FakePhaserScene): { images: { name: string; destroyed: boolean }[] } {
    const images: { name: string; destroyed: boolean }[] = [];
    Object.assign(fake.scene.add, {
        image: () => {
            const image = {
                name: '', destroyed: false, visible: false, depth: 0, cameraFilter: 0,
                setVisible(visible: boolean) { this.visible = visible; return this; },
                setName(name: string) { this.name = name; return this; },
                setOrigin() { return this; }, setPosition() { return this; }, setScale() { return this; },
                setFlip() { return this; }, setRotation() { return this; },
                setDepth(depth: number) { this.depth = depth; return this; }, setAlpha() { return this; },
                setScrollFactor() { return this; }, destroy() { this.destroyed = true; },
            };
            images.push(image);
            return image;
        },
    });
    Object.assign(fake.scene.textures, { createCanvas: () => ({
        add() {}, refresh() {}, getContext: () => ({ fillStyle: '', fillRect() {} }),
    }) });
    return { images };
}

describe('CutsceneStage accessories (docs/pokemon-accessories.md)', () => {
    it("dresses an actor in the look it was spawned with, and leaves a bare one bare", async () => {
        const { fake, stage } = makeStage();
        const { images } = letSceneDrawAccessories(fake);
        const hero = (await stage.spawn(CAST, { x: 0, y: 0 }, {
            variant: { shiny: true },
            accessories: ['gold-pendant', 'straw-hat', 'not-a-piece'],
        }))!;
        const npc = (await stage.spawn(CAST, { x: 0, y: 0 }))!;

        // Catalog order, unknown ids dropped — the driver's own reading.
        expect(hero.driver.getAccessories()).toEqual(['straw-hat', 'gold-pendant']);
        expect(hero.driver.accessoryImages()).toHaveLength(2);
        expect(images.map(image => image.name)).toEqual(['accessory:straw-hat', 'accessory:gold-pendant']);
        // The look is the actor's, not its species' shared manager's.
        expect(npc.driver.getAccessories()).toEqual([]);
        expect(npc.driver.accessoryImages()).toHaveLength(0);
        expect(stage.actorFrames().map(frame => frame.accessories)).toEqual([['straw-hat', 'gold-pendant'], []]);
    });

    it('keeps one piece a slot, as the wardrobe does', async () => {
        const { fake, stage } = makeStage();
        letSceneDrawAccessories(fake);
        const actor = (await stage.spawn(CAST, { x: 0, y: 0 }, { accessories: ['ribbon-hat', 'straw-hat'] }))!;
        expect(actor.driver.getAccessories()).toEqual(['straw-hat']);
        expect(actor.cast.accessories).toEqual(['straw-hat']);
    });

    it('takes the worn pieces off with the actor', async () => {
        const { fake, stage } = makeStage();
        const { images } = letSceneDrawAccessories(fake);
        const actor = (await stage.spawn(CAST, { x: 0, y: 0 }, { accessories: ['straw-hat'] }))!;
        // Phaser emits DESTROY from `destroy()`; the fake sprite only flags it.
        const destroy = actor.sprite.destroy.bind(actor.sprite);
        vi.spyOn(actor.sprite, 'destroy').mockImplementation(() => {
            actor.sprite.emit('destroy');
            return destroy();
        });
        expect(images.map(image => image.destroyed)).toEqual([false]);
        stage.remove(actor);
        expect(images.map(image => image.destroyed)).toEqual([true]);
    });

    it("mounts the rig after the feet sort, so a hat follows this frame's depth", async () => {
        const sort = vi.fn<StageSort>();
        const { fake, stage } = makeStage(undefined, sort);
        letSceneDrawAccessories(fake);
        const dress = vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories');
        await stage.spawn(CAST, { x: 0, y: 0 }, { accessories: ['straw-hat'] });
        expect(sort).toHaveBeenCalled();
        // No nudge was given: none is drawn.
        expect(dress).toHaveBeenCalledWith(['straw-hat'], undefined);
        // Both listen on postupdate, and they run in the order they listened.
        expect(sort.mock.invocationCallOrder[0]).toBeLessThan(dress.mock.invocationCallOrder[0]);
        dress.mockRestore();
    });

    it('keeps the worn slots\' nudges on the cast member, draws them, and reports them in its frame', async () => {
        const { fake, stage } = makeStage();
        letSceneDrawAccessories(fake);
        const hero = (await stage.spawn(CAST, { x: 0, y: 0 }, {
            accessories: ['straw-hat'],
            fit: {
                hat: { x: 2, y: -1, rotation: 0, layer: 'front' },
                // Nothing is worn at the neck: that nudge is dropped.
                neck: { x: 1, y: 1, rotation: 0, layer: 'auto' },
            },
        }))!;
        const bare = (await stage.spawn(CAST, { x: 0, y: 0 }, { accessories: ['straw-hat'] }))!;
        const kept = { hat: { x: 2, y: -1, rotation: 0, layer: 'front' } };
        expect(hero.cast.fit).toEqual(kept);
        expect(hero.driver.getAccessoryFit()).toEqual(kept);
        expect(bare.cast.fit).toBeUndefined();
        expect(bare.driver.getAccessoryFit()).toEqual({});
        const [heroFrame, bareFrame] = stage.actorFrames();
        expect(heroFrame.fit).toEqual(kept);
        expect('fit' in bareFrame).toBe(false);
        // A frame's copy is its own.
        delete (heroFrame.fit as Record<string, unknown>)['hat'];
        expect(stage.actorFrames()[0].fit).toEqual(kept);
    });

    it("ignores a frame's copy of the look", async () => {
        const { fake, stage } = makeStage();
        letSceneDrawAccessories(fake);
        const actor = (await stage.spawn(CAST, { x: 0, y: 0 }, { accessories: ['straw-hat'] }))!;
        const [frame] = stage.actorFrames();
        (frame.accessories as string[]).push('gold-pendant');
        expect(actor.cast.accessories).toEqual(['straw-hat']);
        expect(stage.actorFrames()[0].accessories).toEqual(['straw-hat']);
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
            { id: '1', species: CAST, variant: {}, accessories: [], x: 10, y: 20, dir: 'left', moving: false, alpha: 0.5 },
            { id: '2', species: CAST, variant: { shiny: true }, accessories: [], x: 30, y: 40, dir: 'down', moving: false, alpha: 1 },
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

describe('CutsceneStage footing on a stage with ground (owner report 2026-11-06)', () => {
    /** 200×200, a wall across the middle (x 40..160, y 90..110), the player above it. */
    const ground = () => stageGround({
        width: 200,
        height: 200,
        colliders: [{ kind: 'rect', x: 40, y: 90, w: 120, h: 20 }],
        home: { x: 100, y: 30 },
    });
    /** Every tween target point a walk asked for, in order. */
    const walkedTo = (fake: FakePhaserScene) =>
        fake.tweenCalls.filter(call => typeof call['x'] === 'number').map(call => ({ x: call['x'], y: call['y'] }));

    it('spawns a walker beside the wall it was put in, and walks it round, not through', async () => {
        const g = ground();
        const { fake, stage } = makeStage(g);
        const actor = (await stage.spawn(CAST, { x: 100, y: 96 }))!;
        expect(g.standable(actor.position)).toBe(true);

        stage.place(actor, { x: 100, y: 30 });
        await actor.walkTo({ x: 100, y: 170 });
        expect(actor.position).toEqual({ x: 100, y: 170 });
        expect(walkedTo(fake).length).toBeGreaterThan(1);
        let at = { x: 100, y: 30 };
        for (const leg of walkedTo(fake) as { x: number; y: number }[]) {
            expect(g.lineClear(at, leg)).toBe(true);
            at = leg;
        }
    });

    it('stands a post actor exactly where it is put, and walks it back onto that spot', async () => {
        const g = ground();
        const { stage } = makeStage(g);
        const post = { x: 100, y: 96 };
        const keeper = (await stage.spawn(CAST, post, { footing: 'post' }))!;
        expect(keeper.position).toEqual(post);

        const legs = keeper.legsTo({ x: 100, y: 170 });
        expect(legs[0]).toEqual(g.nearest(post));
        await keeper.walkTo({ x: 100, y: 170 });
        await keeper.walkTo(post);
        expect(keeper.position).toEqual(post);
    });

    it("gives a walker a seat off the ground: spawned on the ground, it steps onto the seat from the ground beside it", async () => {
        const g = ground();
        const { stage } = makeStage(g);
        const seat = { x: 100, y: 96 };
        const sitter = (await stage.spawn(CAST, { x: 100, y: 30 }, { post: seat }))!;
        expect(sitter.footing).toBe('ground');
        expect(sitter.post).toEqual(seat);
        expect(g.standable(sitter.position)).toBe(true);

        const legs = sitter.legsTo(seat);
        expect(legs.at(-1)).toEqual(seat);
        expect(g.standable(legs.at(-2)!)).toBe(true);
        await sitter.walkTo(seat);
        expect(sitter.position).toEqual(seat);
        // A keeper's post is where it was put; a flier has none.
        expect((await stage.spawn(CAST, { x: 40, y: 30 }, { footing: 'post', post: seat }))!.post).toEqual({ x: 40, y: 30 });
        expect((await stage.spawn(CAST, { x: 40, y: 30 }, { footing: 'air', post: seat }))!.post).toBeUndefined();
    });

    it('flies an air actor straight over everything', async () => {
        const { stage } = makeStage(ground());
        const flier = (await stage.spawn(CAST, { x: 100, y: 96 }, { footing: 'air' }))!;
        expect(flier.position).toEqual({ x: 100, y: 96 });
        expect(flier.legsTo({ x: 100, y: 170 })).toEqual([{ x: 100, y: 170 }]);
    });

    it('leaves a stage without ground as it was: straight lines, spots as asked', async () => {
        const { stage } = makeStage();
        const actor = (await stage.spawn(CAST, { x: 100, y: 96 }))!;
        expect(actor.position).toEqual({ x: 100, y: 96 });
        expect(actor.legsTo({ x: 100, y: 170 })).toEqual([{ x: 100, y: 170 }]);
    });
});

describe('CutsceneStage depth on a stage that sorts (owner report 2026-11-06)', () => {
    /** The map's sort, as a spec sees it: depth = feet y / 10, shadow one notch under. */
    const byFeet: StageSort = (sprite, shadow) => {
        sprite.setDepth(sprite.y / 10);
        shadow.setDepth(sprite.y / 10 - 0.001);
    };

    it('sorts a walker or a keeper by its feet every frame, its asked-for depth ignored, walks included', async () => {
        const { fake, stage } = makeStage(undefined, byFeet);
        const walker = (await stage.spawn(CAST, { x: 50, y: 100 }, { depth: 40 }))!;
        const keeper = (await stage.spawn(CAST, { x: 80, y: 120 }, { depth: 40, footing: 'post' }))!;
        expect(walker.sprite.depth).toBe(10);
        expect(walker.shadow.depth).toBeCloseTo(9.999);
        expect(keeper.sprite.depth).toBe(12);

        // The fake completes a tween at once; the next frame re-sorts.
        await walker.walkTo({ x: 50, y: 300 });
        fake.fireSceneEvent('postupdate');
        expect(walker.sprite.depth).toBe(30);
    });

    it('keeps an air actor at the depth it asked for (a flier, a set drawn over the map)', async () => {
        const { fake, stage } = makeStage(undefined, byFeet);
        const flier = (await stage.spawn(CAST, { x: 50, y: 100 }, { depth: 40, footing: 'air' }))!;
        await flier.walkTo({ x: 50, y: 300 });
        fake.fireSceneEvent('postupdate');
        expect(flier.sprite.depth).toBe(40);
    });

    it('stops sorting an actor once it is struck', async () => {
        const sort = vi.fn(byFeet);
        const { fake, stage } = makeStage(undefined, sort);
        const actor = (await stage.spawn(CAST, { x: 50, y: 100 }))!;
        stage.remove(actor);
        sort.mockClear();
        fake.fireSceneEvent('postupdate');
        expect(sort).not.toHaveBeenCalled();
    });

    it('pins the asked-for depth on a stage without a sort, as before', async () => {
        const { stage } = makeStage();
        const actor = (await stage.spawn(CAST, { x: 50, y: 100 }, { depth: 40 }))!;
        expect(actor.sprite.depth).toBe(40);
    });
});

/**
 * The stage's frame (owner, R1: on the beach the Partner walked in across
 * the black bars past the art). Every spot an actor is put at or sent to is
 * held to the art and its wings, the black past the art is curtained over
 * the cast, and an off-view mark is past the art's edge when the art ends
 * inside the view. The beach's sweep over screen shapes is
 * `beach-stage.spec.ts`.
 */
describe('CutsceneStage frame (owner R1)', () => {
    /** The beach's shape: 640×360 of art under a 22:9 view 880 wide. */
    const ART = { x: 0, y: 0, width: 640, height: 360 };
    const VIEW = { x: -120, y: 0, width: 880, height: 360 };
    const wing = offViewClearancePx();
    const { spriteWidthFloorPx: floor, marginPx: margin } = BALANCE.cutsceneOffView;

    interface Curtain { x: number; y: number; width: number; height: number; color: number; depth: number; destroyed: boolean }
    /** A stage over a fake that also draws rectangles and has a camera. */
    function framed(frame: StageFrame | undefined, ground?: StageGround) {
        const made = makeStage(ground, undefined, frame);
        const curtains: Curtain[] = [];
        Object.assign(made.fake.scene.add, {
            rectangle: (x: number, y: number, width: number, height: number, color: number) => {
                const rect: Curtain & { setOrigin(): typeof rect; setDepth(depth: number): typeof rect; destroy(): void } = {
                    x, y, width, height, color, depth: 0, destroyed: false,
                    setOrigin: () => rect,
                    setDepth: (depth: number) => { rect.depth = depth; return rect; },
                    destroy: () => { rect.destroyed = true; },
                };
                curtains.push(rect);
                return rect;
            },
        });
        Object.assign(made.fake.scene, { cameras: { main: { worldView: VIEW } } });
        return { ...made, curtains };
    }

    it('takes its art from the frame, else from the ground\'s map, else has none', () => {
        expect(framed({ art: ART }).stage.art).toEqual(ART);
        const g = stageGround({ width: 300, height: 200, colliders: [], home: { x: 150, y: 100 } });
        expect(framed(undefined, g).stage.art).toEqual({ x: 0, y: 0, width: 300, height: 200 });
        expect(framed({ art: ART }, g).stage.art).toEqual(ART);
        expect(framed(undefined).stage.art).toBeUndefined();
    });

    it('reads an off-view mark past the art\'s edge when the art ends inside the view', () => {
        const { stage } = framed({ art: ART });
        expect(stage.offView({ side: 'east', y: 188 })).toEqual({ x: 640 + wing, y: 188 });
        expect(stage.offView({ side: 'west', y: 212 })).toEqual({ x: -wing, y: 212 });
        // Without art, past the camera's edge, as before.
        const bare = framed(undefined).stage;
        expect(bare.offView({ side: 'east', y: 188 })).toEqual({ x: 760 + wing, y: 188 });
    });

    it('spawns an entry where the mark puts it, and pulls a spot out in the black back to the art\'s wing', async () => {
        const { stage } = framed({ art: ART });
        const entry = (await stage.spawn(CAST, stage.offView({ side: 'east', y: 188 }), { footing: 'air' }))!;
        expect(entry.position).toEqual({ x: 640 + wing, y: 188 });
        // Out at the camera's edge, the old entry: back to the wing.
        const far = (await stage.spawn(CAST, { x: 760 + wing, y: 188 }, { footing: 'air' }))!;
        expect(far.position).toEqual({ x: 640 + wing, y: 188 });
        // On the art: untouched.
        const on = (await stage.spawn(CAST, { x: 320, y: 200 }, { footing: 'air' }))!;
        expect(on.position).toEqual({ x: 320, y: 200 });
    });

    it('holds a walk\'s end and a placing to the wing, measured by the actor\'s own drawn width', async () => {
        const { stage } = framed({ art: ART });
        const actor = (await stage.spawn(CAST, { x: 320, y: 200 }))!;
        expect(actor.legsTo({ x: -400, y: 212 })).toEqual([{ x: -wing, y: 212 }]);
        // A sprite wider than the floor gets a wider wing: wholly past the edge.
        Object.assign(actor.sprite, { displayWidth: floor + 40 });
        actor.placeAt({ x: 2000, y: 200 });
        expect(actor.position).toEqual({ x: 640 + floor + 40 + margin, y: 200 });
        stage.place(actor, { x: -2000, y: 200 });
        expect(actor.position).toEqual({ x: -(floor + 40 + margin), y: 200 });
        // Up and down too, by its drawn height (the fake draws 24, under the floor).
        await actor.walkTo({ x: 320, y: -900 });
        expect(actor.position).toEqual({ x: 320, y: -wing });
    });

    it('leaves every spot alone on a stage without art', async () => {
        const { stage } = framed(undefined);
        const actor = (await stage.spawn(CAST, { x: 5000, y: -5000 }))!;
        expect(actor.position).toEqual({ x: 5000, y: -5000 });
        expect(actor.legsTo({ x: -9000, y: 0 })).toEqual([{ x: -9000, y: 0 }]);
    });

    it('curtains the black past the art over the cast, in the frame\'s color, once, and strikes it with the set', async () => {
        const { stage, curtains } = framed({ art: ART, curtain: 0x000000 });
        expect(curtains).toHaveLength(0);
        await stage.spawn(CAST, { x: 320, y: 200 });
        await stage.spawn(CAST, { x: 330, y: 200 });
        expect(curtains.map(({ x, y, width, height }) => ({ x, y, width, height }))).toEqual(curtainRects(ART));
        for (const curtain of curtains) {
            expect(curtain.color).toBe(0x000000);
            expect(curtain.depth).toBe(STAGE_CURTAIN_DEPTH);
        }
        stage.destroyAll();
        expect(curtains.every(curtain => curtain.destroyed)).toBe(true);
        // A stage reused for the next scene raises them again.
        await stage.spawn(CAST, { x: 320, y: 200 });
        expect(curtains).toHaveLength(8);
    });

    it('draws no curtain where the scene dresses its own margin (no color), or for a cast that never loads', async () => {
        const g = stageGround({ width: 300, height: 200, colliders: [], home: { x: 150, y: 100 } });
        const district = framed(undefined, g);
        await district.stage.spawn(CAST, { x: 150, y: 100 });
        expect(district.curtains).toHaveLength(0);

        const failing = framed({ art: ART, curtain: 0 });
        failing.loadPokemon.mockResolvedValueOnce(undefined);
        expect(await failing.stage.spawn(CAST, { x: 320, y: 200 })).toBeNull();
        expect(failing.curtains).toHaveLength(0);
    });
});
