import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { ACCESSORIES } from '../../../../shared/config/accessories.config';
import { TownLighting } from '../../../../shared/lib/lighting/town-lighting';
import { LightingSpriteFixture, sceneFixture } from '../../../../shared/lib/lighting/lighting-test-fixtures';
import type { CornerTints } from '../../../../shared/lib/lighting/lighting.types';
import { newYorkTime } from '../../../../../testing/civil-time';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';

/**
 * The night grade reaches a Pokémon's wardrobe (owner playtest 2026-10-06:
 * a hat stayed day-bright on a night-dark wearer).
 *
 * Town lighting is a TINT per registered sprite (`TownLighting`), not an
 * overlay, so anything the scene's controller does not know about is drawn
 * at full brightness. Every walker, peer ghost and NPC is a
 * `PMDAnimationDriver`, whose body registers in `initSprites` — so these run
 * the real driver, rig and controller together, and compare the hat's tint
 * with the body's rather than with a number: "lit exactly like the wearer".
 */
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

const NIGHT = newYorkTime(2026, 9, 6, 22);
const NOON = newYorkTime(2026, 9, 6, 12);
const WHITE: CornerTints = [0xffffff, 0xffffff, 0xffffff, 0xffffff];

/** A driver's body: the lighting fixture plus what the rig reads off a sprite. */
class BodyFixture extends LightingSpriteFixture {
    displayOriginX = 16; displayOriginY = 20; active = true; cameraFilter = 0;
    override width = 32; override height = 40;
    override frame = { name: 'Walk-Anim_000_000.png' };
    constructor(readonly scene: Phaser.Scene) { super(); }
}

function town(at: Date | null) {
    const { scene, events } = sceneFixture();
    const images: LightingSpriteFixture[] = [];
    const textures = scene.textures as unknown as { exists(key: string): boolean };
    // The accessory atlas is a canvas texture; the rig skips painting it when it exists.
    textures.exists = () => true;
    const add = scene.add as unknown as Record<string, unknown>;
    const image = add['image'] as (x: number, y: number, key: string) => LightingSpriteFixture;
    add['image'] = (x: number, y: number, key: string) => { const made = image(x, y, key); images.push(made); return made; };
    add['sprite'] = () => new BodyFixture(scene);
    (scene as unknown as { cache: unknown }).cache = { json: { get: () => undefined } };
    let now = at ?? NOON;
    const controller = at ? new TownLighting(scene, {}, () => now) : undefined;
    const driver = new PMDAnimationDriver(scene, new PokemonSpriteManager(scene, '0025'));
    const { sprite } = driver.initSprites(100, 200);
    const body = sprite as unknown as BodyFixture;
    const frame = () => events.emit('postupdate');
    return {
        scene, events, controller, driver, body, images, frame,
        setTime: (time: Date) => { now = time; },
        wearing: () => driver.accessoryImages() as unknown as LightingSpriteFixture[],
    };
}

const tints = (sprite: LightingSpriteFixture): CornerTints =>
    [sprite.tintTopLeft, sprite.tintTopRight, sprite.tintBottomLeft, sprite.tintBottomRight];

describe('wardrobe accessories under town lighting', () => {
    it('darkens a hat and a neck piece exactly as far as the body wearing them, and follows the clock', () => {
        const t = town(NIGHT);
        t.driver.setAccessories(['straw-hat', 'gold-pendant']);
        t.frame();
        expect(tints(t.body)).not.toEqual(WHITE);
        expect(t.wearing()).toHaveLength(2);
        for (const piece of t.wearing()) {
            expect(tints(piece)).toEqual(tints(t.body));
            expect(piece.tintMode).toBe(t.body.tintMode);
        }
        const night = tints(t.body);
        t.setTime(NOON);
        t.frame();
        expect(tints(t.body)).not.toEqual(night);
        for (const piece of t.wearing()) expect(tints(piece)).toEqual(tints(t.body));
    });

    it('lights every wardrobe piece but the ones that are lights themselves', () => {
        const t = town(NIGHT);
        for (const definition of ACCESSORIES) {
            t.driver.setAccessories([definition.id]);
            t.frame();
            const [piece] = t.wearing();
            expect(tints(piece), definition.id).toEqual(definition.emissive ? WHITE : tints(t.body));
        }
        // Pinned on purpose: an emissive piece is a design call, never a default.
        expect(ACCESSORIES.filter(definition => definition.emissive).map(definition => definition.id))
            .toEqual(['halo']);
    });

    it('lets go of a piece when it is taken off, a scene sleeps, or the wardrobe remounts the rig', () => {
        const t = town(NIGHT);
        t.driver.setAccessories(['top-hat']);
        t.frame();
        const [first] = t.wearing();
        expect(tints(first)).not.toEqual(WHITE);
        // Remounting (a wardrobe change) builds fresh images: they are lit too.
        t.driver.setAccessories(['top-hat', 'gold-pendant']);
        t.frame();
        const [second] = t.wearing();
        expect(second).not.toBe(first);
        expect(tints(second)).toEqual(tints(t.body));
        // Sleep restores body and hat together; waking relights both.
        t.events.emit('sleep');
        expect(tints(t.body)).toEqual(WHITE);
        expect(tints(second)).toEqual(WHITE);
        t.events.emit('wake');
        expect(tints(second)).toEqual(tints(t.body));
        expect(tints(second)).not.toEqual(WHITE);
        // Unequipped: the registration goes with the image, which is restored on its way out.
        t.driver.setAccessories([]);
        expect(second.destroy).toHaveBeenCalled();
        expect(tints(second)).toEqual(WHITE);
        t.controller?.destroy();
    });

    it('leaves the wardrobe alone where a scene has no town lighting (the dungeon draws its darkness over everyone)', () => {
        const t = town(null);
        t.driver.setAccessories(['straw-hat', 'sunglasses', 'scarf-red']);
        t.frame();
        for (const piece of t.wearing()) expect(tints(piece)).toEqual(WHITE);
    });
});
