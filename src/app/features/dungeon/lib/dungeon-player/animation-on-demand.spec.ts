import { vi } from 'vitest';
import { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import type { FakePhaserScene } from '../../../../../testing/phaser-scene.fake';

/**
 * The safety net under animation-set narrowing (`sprite-animation-sets.ts`).
 *
 * Narrowing what a role loads is only safe if asking for an animation that
 * was left out degrades HONESTLY: the sprite keeps rendering something,
 * the real animation is fetched, and the next play is correct. These specs
 * pin all three, plus the dedupe that keeps a per-frame fallback path from
 * queueing the same atlas over and over.
 */

const MANIFEST_ANIMS = ['Idle', 'Walk', 'Attack', 'Hurt', 'Sleep'];

/** A manager scoped to `animations`, initialised and ready to play. */
async function narrowManager(
    animations?: readonly string[],
): Promise<{ fake: FakePhaserScene; manager: PokemonSpriteManager }> {
    const fake = fakePhaserScene(makeSpriteManifest(MANIFEST_ANIMS, { id: '0025' }));
    const manager = new PokemonSpriteManager(fake.scene, '0025', { animations });
    manager.preloadManifest();
    fake.scene.load.start();
    await manager.initialize();
    return { fake, manager };
}

describe('PokemonSpriteManager.loadAnimations (on-demand upgrade)', () => {
    it('loads only the animations the scoped variant is missing', async () => {
        const { fake, manager } = await narrowManager(['Idle', 'Walk']);
        expect(manager.getAnimationNames().sort()).toEqual(['Idle', 'Walk']);
        const before = fake.loads.length;

        await manager.loadAnimations(['Idle', 'Attack']);

        // Idle was already there; only Attack's three files were queued
        const queued = fake.loads.slice(before).map(call => call.key);
        expect(queued).toEqual([
            'Attack_Anim_0025_0000',
            'Attack_Shadow_0025_0000',
            'Attack_Offsets_0025_0000',
        ]);
        expect(manager.getAnimationNames().sort()).toEqual(['Attack', 'Idle', 'Walk']);
    });

    it('registers the direction animations for the new set only', async () => {
        const { fake, manager } = await narrowManager(['Idle']);
        const created = fake.createdAnims.length;

        await manager.loadAnimations(['Hurt']);

        const fresh = fake.createdAnims.slice(created);
        expect(fresh.length).toBeGreaterThan(0);
        expect(fresh.every(key => key.includes('_Hurt_'))).toBe(true);
    });

    it('resolves two concurrent requests for the same animation with one load', async () => {
        const { fake, manager } = await narrowManager(['Idle']);
        const before = fake.loads.length;
        const starts = fake.startCount();
        fake.deferLoads(true);

        const first = manager.loadAnimations(['Attack']);
        const second = manager.loadAnimations(['Attack']);
        let settled = 0;
        void first.then(() => settled++);
        void second.then(() => settled++);

        // Still in flight: neither resolved, and the files were queued once
        await Promise.resolve();
        expect(settled).toBe(0);
        expect(fake.loads.slice(before).map(call => call.key)).toEqual([
            'Attack_Anim_0025_0000',
            'Attack_Shadow_0025_0000',
            'Attack_Offsets_0025_0000',
        ]);
        expect(fake.startCount()).toBe(starts + 1);

        fake.flush();
        await Promise.all([first, second]);
        expect(settled).toBe(2);
        // And the second caller did not re-register the animations
        expect(
            fake.createdAnims.filter(key => key === fake.createdAnims[0]).length,
        ).toBe(1);
    });

    it('is a no-op for an animation this species does not have', async () => {
        const { fake, manager } = await narrowManager(['Idle']);
        const before = fake.loads.length;

        await expect(manager.loadAnimations(['Moonwalk'])).resolves.toBeUndefined();

        expect(fake.loads.length).toBe(before);
        expect(manager.hasAnimationInManifest('Moonwalk')).toBe(false);
    });

    it('carries the upgrade into a variant switch', async () => {
        const fake = fakePhaserScene(
            makeSpriteManifest(MANIFEST_ANIMS, { id: '0025', variants: ['0000', '0001'] }),
        );
        const manager = new PokemonSpriteManager(fake.scene, '0025', {
            animations: ['Idle', 'Walk'],
        });
        manager.preloadManifest();
        fake.scene.load.start();
        await manager.initialize();
        await manager.loadAnimations(['Attack']);

        await manager.switchVariant('0001');

        expect(manager.getAnimationNames().sort()).toEqual(['Attack', 'Idle', 'Walk']);
    });
});

describe('PMDAnimationDriver fallback for an unloaded animation', () => {
    function driverOn(manager: PokemonSpriteManager, fake: FakePhaserScene) {
        const driver = new PMDAnimationDriver(fake.scene, manager);
        const { sprite } = driver.initSprites(0, 0);
        return { driver, sprite: sprite as unknown as { played: string[] } };
    }

    it('does not play a freed attack frame even if its animation is still registered', async () => {
        const { fake, manager } = await narrowManager(['Attack']);
        const { driver, sprite } = driverOn(manager, fake);
        const attack = fake.scene.anims.get(manager.getAnimationKey('Attack', 'down'));
        const freed = attack!.frames[0].frame as unknown as { data: object | null; source: object | null };
        freed.data = null;
        freed.source = null;
        expect(() => driver.playAttack('down')).not.toThrow();
        expect(sprite.played).toEqual([]);
        // The shadow has its own frames and can still play safely.
        expect(fake.sprites[0].played).toEqual([manager.getShadowAnimationKey('Attack', 'down')]);
    });

    it('does not play or request an upgrade through a destroyed sprite wrapper', async () => {
        const { fake, manager } = await narrowManager(['Idle']);
        const { driver, sprite } = driverOn(manager, fake);
        const upgrade = vi.spyOn(manager, 'loadAnimations');
        fake.sprites[1].destroy();
        driver.playAttack('down');
        driver.playWalk('down');
        driver.setIdle('down');
        driver.playNamed('Sleep', 'down');
        driver.setDirection('down');
        expect(sprite.played).toEqual([]);
        expect(upgrade).not.toHaveBeenCalled();
    });

    it('renders Idle instead of nothing, and does not throw', async () => {
        const { fake, manager } = await narrowManager(['Idle', 'Walk']);
        const { driver, sprite } = driverOn(manager, fake);

        expect(() => driver.playNamed('Attack', 'down')).not.toThrow();

        expect(sprite.played).toEqual([manager.getAnimationKey('Idle', 'down')]);
    });

    it('falls back to Walk when Idle is the animation that is missing', async () => {
        const { fake, manager } = await narrowManager(['Walk']);
        const { driver, sprite } = driverOn(manager, fake);

        driver.playNamed('Sleep', 'down');

        expect(sprite.played).toEqual([manager.getAnimationKey('Walk', 'down')]);
    });

    it('falls back to the first loaded animation when neither Idle nor Walk is there', async () => {
        const { fake, manager } = await narrowManager(['Hurt']);
        const { driver, sprite } = driverOn(manager, fake);

        driver.playNamed('Attack', 'down');

        expect(sprite.played).toEqual([manager.getAnimationKey('Hurt', 'down')]);
    });

    it('plays the real animation on the next call, once the on-demand load lands', async () => {
        const { fake, manager } = await narrowManager(['Idle', 'Walk']);
        const upgrade = vi.spyOn(manager, 'loadAnimations');
        const { driver, sprite } = driverOn(manager, fake);

        driver.playNamed('Attack', 'down');
        expect(upgrade).toHaveBeenCalledWith(['Attack']);
        await Promise.all(upgrade.mock.results.map(r => r.value));

        driver.playNamed('Attack', 'down');
        expect(sprite.played).toEqual([
            manager.getAnimationKey('Idle', 'down'),
            manager.getAnimationKey('Attack', 'down'),
        ]);
    });

    it('requests the upgrade once, however many times the play repeats', async () => {
        const { fake, manager } = await narrowManager(['Idle', 'Walk']);
        const upgrade = vi.spyOn(manager, 'loadAnimations');
        const { driver } = driverOn(manager, fake);
        fake.deferLoads(true);

        driver.playNamed('Attack', 'down');
        driver.playNamed('Attack', 'down');
        driver.playNamed('Attack', 'down');

        expect(upgrade).toHaveBeenCalledTimes(1);
    });

    it('keeps walking and idling on a set that has neither Walk nor Idle', async () => {
        const { fake, manager } = await narrowManager(['Hurt']);
        const { driver, sprite } = driverOn(manager, fake);
        // Hold the on-demand loads in flight: this is what the player sees
        // in the frames between the miss and the upgrade landing.
        fake.deferLoads(true);

        driver.playWalk('down');
        driver.setIdle('down');

        expect(sprite.played.length).toBeGreaterThan(0);
        expect(sprite.played.every(key => key.includes('_Hurt_'))).toBe(true);
    });
});

/**
 * The blank case, which is the one narrowing to a SINGLE animation makes
 * reachable: a sprite that has nothing at all to fall back on.
 *
 * Everywhere else the driver degrades to something already loaded and
 * repairs the real animation for the next play. With nothing loaded there
 * is no "next play" — a standing NPC is played exactly once, at creation —
 * so the repair has to put itself on screen when it lands, or the keeper is
 * an invisible sprite with a shadow under it.
 */
describe('PMDAnimationDriver with nothing playable at all', () => {
    /** A manager scoped to a name the manifest does not have: loads nothing. */
    async function emptyManager(manifestAnims: readonly string[]) {
        const fake = fakePhaserScene(makeSpriteManifest(manifestAnims, { id: '0025' }));
        const manager = new PokemonSpriteManager(fake.scene, '0025', {
            animations: ['Bounce'],
        });
        manager.preloadManifest();
        fake.scene.load.start();
        await manager.initialize();
        expect(manager.getAnimationNames()).toEqual([]);
        const driver = new PMDAnimationDriver(fake.scene, manager);
        const { sprite } = driver.initSprites(0, 0);
        return { fake, manager, driver, sprite: sprite as unknown as { played: string[] } };
    }

    it('setIdle does not throw, and asks for the Idle it is missing', async () => {
        const { manager, driver, sprite } = await emptyManager(MANIFEST_ANIMS);
        const upgrade = vi.spyOn(manager, 'loadAnimations');

        expect(() => driver.setIdle('down')).not.toThrow();

        expect(upgrade).toHaveBeenCalledWith(['Idle']);
        // …and the idle is on screen once the load lands, with no second
        // play call from anyone.
        await Promise.all(upgrade.mock.results.map(r => r.value));
        expect(sprite.played).toEqual([manager.getAnimationKey('Idle', 'down')]);
    });

    it('asks for Walk when the variant has no Idle to ask for', async () => {
        const { manager, driver, sprite } = await emptyManager(['Walk', 'Attack']);
        const upgrade = vi.spyOn(manager, 'loadAnimations');

        driver.setIdle('down');

        expect(upgrade).toHaveBeenCalledWith(['Walk']);
        await Promise.all(upgrade.mock.results.map(r => r.value));
        expect(sprite.played).toEqual([manager.getAnimationKey('Walk', 'down')]);
    });

    it('asks this manager for nothing when the variant has neither — and falls back', async () => {
        const { manager, driver, sprite } = await emptyManager(['Attack', 'Hurt']);
        const upgrade = vi.spyOn(manager, 'loadAnimations');
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        expect(() => driver.setIdle('down')).not.toThrow();

        expect(upgrade).not.toHaveBeenCalled();
        expect(sprite.played).toEqual([]);
        // Nothing left to ask this manager for used to mean blank forever;
        // now the Substitute doll stands in (sprite-fallback.spec.ts).
        await vi.waitFor(() =>
            expect(sprite.played.some(key => key.startsWith('0000_'))).toBe(true),
        );
        warn.mockRestore();
    });

    it('does not interrupt a sprite that found something to play meanwhile', async () => {
        const { fake, manager } = await narrowManager(['Walk']);
        const driver = new PMDAnimationDriver(fake.scene, manager);
        const { sprite } = driver.initSprites(0, 0);
        const upgrade = vi.spyOn(manager, 'loadAnimations');

        // Idle is missing but Walk is loaded, so the sprite is never blank:
        // the upgrade must land without stopping the walk fallback.
        driver.setIdle('down');
        expect(upgrade).toHaveBeenCalledWith(['Idle']);
        await Promise.all(upgrade.mock.results.map(r => r.value));

        expect((sprite as unknown as { played: string[] }).played).toEqual([
            manager.getAnimationKey('Walk', 'down'),
        ]);
    });
});

describe('the missing-animation warning', () => {
    /**
     * `isDevMode()` reads the `ngDevMode` global on every call, so flipping
     * it is the production build, as far as this code can tell.
     */
    function withDevMode<T>(on: boolean, body: () => T): T {
        const globals = globalThis as { ngDevMode?: unknown };
        const previous = globals.ngDevMode;
        globals.ngDevMode = on;
        try {
            return body();
        } finally {
            globals.ngDevMode = previous;
        }
    }

    it('names the species, the animation and the set that was loaded — in dev', async () => {
        const { fake, manager } = await narrowManager(['Idle', 'Walk']);
        const driver = new PMDAnimationDriver(fake.scene, manager);
        driver.initSprites(0, 0);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        withDevMode(true, () => driver.playNamed('Attack', 'down'));

        expect(warn).toHaveBeenCalledTimes(1);
        const line = String(warn.mock.calls[0][0]);
        expect(line).toContain('Pikachu');
        expect(line).toContain('Attack');
        expect(line).toContain('Idle');
        expect(line).toContain('Walk');
        warn.mockRestore();
    });

    it('says nothing in production, and still loads on demand', async () => {
        const { fake, manager } = await narrowManager(['Idle', 'Walk']);
        const upgrade = vi.spyOn(manager, 'loadAnimations');
        const driver = new PMDAnimationDriver(fake.scene, manager);
        driver.initSprites(0, 0);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

        withDevMode(false, () => driver.playNamed('Attack', 'down'));

        expect(warn).not.toHaveBeenCalled();
        expect(log).not.toHaveBeenCalled();
        expect(upgrade).toHaveBeenCalledWith(['Attack']);
        warn.mockRestore();
        log.mockRestore();
    });
});
