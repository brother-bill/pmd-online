import { afterEach, describe, expect, it, vi } from 'vitest';
import { PokemonSpriteManager } from './pokemon-sprite-manager';
import { PMDAnimationDriver } from './pmd-animation-driver';
import {
    SPRITE_PLACEHOLDER_TEXTURE,
    SUBSTITUTE_SPRITE_ID,
    provideSpriteFallback,
} from './sprite-fallback';
import type { SpriteFault } from './sprite-fallback';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import type { FakePhaserScene, FakeSprite } from '../../../../testing/phaser-scene.fake';

/**
 * Never softlock on a sprite (owner requirement, 2026-09-30).
 *
 * `PMDAnimationDriver` is the one seam every Pokémon body in a dungeon is
 * drawn through — the leader, an ally, an enemy, a teammate's ghost — so the
 * guard lives there, once: a missing manager, an evicted one, a variant the
 * manifest lacks, or atlases that never arrived all fall back — base coat of
 * the same species, then the Substitute doll, then an in-memory
 * placeholder — with one breadcrumb, and never a throw.
 * `leader-sprite-floor.spec.ts` drives the same chain under a real walker.
 */

const ANIMS = ['Idle', 'Walk', 'Attack', 'Sleep'];
const SHINY = '0000/0001';

interface Scene {
    fake: FakePhaserScene;
    faults: SpriteFault[];
}

/**
 * The fake scene with a game (so the reporter can be provided the way
 * phaser-game.component provides it) and a Graphics that can mint the
 * placeholder into the fake's own texture registry.
 */
function sceneWith(opts: { variants?: string[] } = {}): Scene {
    const fake = fakePhaserScene(
        makeSpriteManifest(ANIMS, { id: '0025', variants: opts.variants ?? ['0000', SHINY] }),
    );
    fake.seedJson(
        `pokemon_${SUBSTITUTE_SPRITE_ID}_manifest`,
        makeSpriteManifest(['Idle', 'Walk'], { id: SUBSTITUTE_SPRITE_ID, name: 'Missingno_', variants: ['0000', '0001'] }),
    );
    const scene = fake.scene as unknown as Record<string, unknown> & {
        add: Record<string, unknown>;
        textures: Record<string, unknown>;
    };
    const minted = new Set<string>();
    const exists = scene.textures['exists'] as (key: string) => boolean;
    scene.textures['exists'] = (key: string) => minted.has(key) || exists(key);
    scene.add['graphics'] = () => {
        const g: Record<string, unknown> = {};
        for (const name of ['setVisible', 'fillStyle', 'fillEllipse', 'destroy']) g[name] = () => g;
        g['generateTexture'] = (key: string) => (minted.add(key), g);
        return g;
    };
    const faults: SpriteFault[] = [];
    const game = {};
    scene['game'] = game;
    provideSpriteFallback(game, { resolveUrl: rel => rel, report: fault => void faults.push(fault) });
    return { fake, faults };
}

async function loaded(fake: FakePhaserScene, id = '0025', variant?: { shiny?: boolean }, fails = false) {
    const manager = new PokemonSpriteManager(fake.scene, id, { animations: ANIMS });
    if (fails) await expect(manager.loadStandalone(variant)).rejects.toThrow('Sprite resource failed');
    else await manager.loadStandalone(variant);
    return manager;
}

function drive(fake: FakePhaserScene, manager: PokemonSpriteManager | undefined, id?: string) {
    const driver = new PMDAnimationDriver(fake.scene, manager, id);
    const { sprite, shadow } = driver.initSprites(0, 0);
    return {
        driver,
        body: sprite as unknown as FakeSprite,
        shadow: shadow as unknown as FakeSprite,
    };
}

/** Let every fallback load in the chain land. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

afterEach(() => vi.restoreAllMocks());

describe('the guard: nothing reads through a manager that cannot draw', () => {
    it('with no manager at all, every call is safe and returns its empty answer', () => {
        const { fake } = sceneWith();
        const { driver } = drive(fake, undefined, '0025');

        expect(() => {
            driver.setIdle('down');
            driver.playWalk('left', true);
            driver.playAttack('down');
            driver.playNamed('Sleep', 'down');
            driver.setDirection('up');
            driver.updateAttackTint(fake.sprites[1] as never, 0);
        }).not.toThrow();
        expect(driver.hasAnimation('Idle', 'down')).toBe(false);
        expect(driver.hasAnimationInManifest('Idle')).toBe(false);
        expect(driver.resolveAttackAnim('special', 'Ember', 'down')).toBe('Attack');
        expect(driver.getAvailableDirections('Idle')).toEqual([]);
        expect(driver.getWalkFrameCount()).toBe(1);
        expect(driver.getAttackHitDelayMs()).toBe(0);
        expect(driver.getAnimDurationMs('Attack')).toBe(0);
        expect(driver.getOffsets('Idle')).toBeUndefined();
        expect(driver.spriteId).toBe('0025');
    });

    it('a manager still loading is waited for, not treated as a failure', () => {
        const { fake, faults } = sceneWith();
        const manager = new PokemonSpriteManager(fake.scene, '0025', { animations: ANIMS });
        const { driver, body } = drive(fake, manager);

        driver.setIdle('down');

        expect(faults).toEqual([]);
        expect(body.texture).toBe('');
    });
});

describe('the fallback chain', () => {
    it('no manager: the placeholder at once, then the Substitute doll — one breadcrumb', async () => {
        const { fake, faults } = sceneWith();
        // The species' own manifest is gone too, so the base-coat step misses.
        fake.seedJson('pokemon_0025_manifest', undefined);
        const { driver, body, shadow } = drive(fake, undefined, '25');

        // Never Phaser's green-edged missing-texture box: the placeholder
        // is up before the first frame, and the shadow waits for real art.
        expect(body.texture).toBe(SPRITE_PLACEHOLDER_TEXTURE);
        expect(shadow.visible).toBe(false);
        driver.setIdle('down');
        driver.setIdle('down');

        await settle();
        expect(body.played).toContain(`${SUBSTITUTE_SPRITE_ID}_0001_Idle_down`);
        expect(shadow.visible).toBe(true);
        expect(faults).toEqual([{ species: '0025', variant: 'none', reason: 'no-manager' }]);
    });

    it('a stand-in goes straight to the doll, and never asks for the species again', async () => {
        const { fake, faults } = sceneWith();
        const driver = PMDAnimationDriver.standIn(fake.scene, '25');
        const body = driver.initSprites(0, 0).sprite as unknown as FakeSprite;
        expect(body.texture).toBe(SPRITE_PLACEHOLDER_TEXTURE);
        driver.setIdle('down');
        await settle();
        expect(body.played).toContain(`${SUBSTITUTE_SPRITE_ID}_0000_Idle_down`);
        expect(fake.loads.filter(load => load.key.includes('0025'))).toEqual([]);
        // Still the species, for the portrait and the breadcrumb.
        expect(driver.spriteId).toBe('0025');
        expect(faults).toEqual([{ species: '0025', variant: 'none', reason: 'no-manager' }]);
    });

    it("a rejected shiny load retains its intended coat without publishing readiness", async () => {
        const { fake, faults } = sceneWith();
        for (const anim of ANIMS) fake.failLoads(`${anim}_Anim_0025_${SHINY}`);
        const manager = await loaded(fake, '0025', { shiny: true }, true);
        expect(manager.getCurrentVariantId()).toBe(SHINY);
        const { driver, body } = drive(fake, manager);

        driver.setIdle('down');
        await settle();

        expect(manager.getCurrentVariantId()).toBe(SHINY);
        expect(manager.isReady()).toBe(false);
        expect(body.played).toEqual([]);
        expect(faults).toEqual([]);
    });

    it('a rejected base load cannot be satisfied by Substitute art', async () => {
        const { fake, faults } = sceneWith({ variants: ['0000'] });
        for (const anim of ANIMS) fake.failLoads(`${anim}_Anim_0025_0000`);
        const manager = await loaded(fake, '0025', undefined, true);
        const { driver, body } = drive(fake, manager);

        driver.setIdle('down');
        await settle();

        expect(body.played).toEqual([]);
        expect(manager.isReady()).toBe(false);
        expect(faults).toEqual([]);
    });

    it('everything failing leaves the placeholder, and stops trying', async () => {
        const { fake, faults } = sceneWith();
        fake.seedJson('pokemon_0025_manifest', undefined);
        fake.seedJson(`pokemon_${SUBSTITUTE_SPRITE_ID}_manifest`, undefined);
        const { driver, body } = drive(fake, undefined, '0025');
        await settle();
        const starts = fake.startCount();

        driver.setIdle('down');
        driver.playWalk('down');
        await settle();

        expect(body.texture).toBe(SPRITE_PLACEHOLDER_TEXTURE);
        expect(body.played).toEqual([]);
        expect(fake.startCount()).toBe(starts);
        expect(faults).toHaveLength(1);
    });

    it('a whole floor of one broken species is one breadcrumb, not one per sprite', () => {
        const { fake, faults } = sceneWith();
        for (let i = 0; i < 5; i++) drive(fake, undefined, '0025').driver.setIdle('down');
        expect(faults).toHaveLength(1);
    });

    it('a sprite already torn down is not reported — its scene is gone', async () => {
        const { fake, faults } = sceneWith();
        const manager = await loaded(fake);
        const { driver, body } = drive(fake, manager);
        body.destroy();
        manager.destroy();

        // A read that is not a play (those bail on a dead sprite first).
        expect(driver.hasAnimation('Idle', 'down')).toBe(false);

        expect(faults).toEqual([]);
    });

    it('a manager evicted under a live sprite reloads its coat in silence', async () => {
        const { fake, faults } = sceneWith();
        const manager = await loaded(fake);
        const { driver, body } = drive(fake, manager);
        manager.destroy();

        driver.setIdle('down');
        await settle();

        expect(body.played).toContain('0025_0000_Idle_down');
        expect(faults).toEqual([]);
    });

    it('a manager evicted on a scene that has shut down is cancelled: no report, no fallback load', async () => {
        const { fake, faults } = sceneWith();
        const manager = await loaded(fake);
        const { driver, body } = drive(fake, manager);
        const loadsBefore = fake.loads.length;
        // Phaser.Scenes.SHUTDOWN; the sprites are not destroyed yet.
        (fake.scene as unknown as { sys: object }).sys = { settings: { status: 8 } };
        manager.destroy();

        driver.setIdle('down');
        await settle();

        expect(faults).toEqual([]);
        expect(body.texture).not.toBe(SPRITE_PLACEHOLDER_TEXTURE);
        expect(fake.loads.length).toBe(loadsBefore);
    });

    it("a manifest whose default form has no art draws its first form, not a fallback (Oricorio 0741, Gimmighoul 0999)", async () => {
        // The CDN's shape on 2026-12-02: default_variant 0000, variants 0001 and its shiny.
        const manifest = makeSpriteManifest(ANIMS, { id: '0741', name: 'Oricorio', variants: ['0001', '0001/0001'] });
        const fake = fakePhaserScene(manifest);
        manifest.default_variant = '0000';
        const faults: SpriteFault[] = [];
        const game = {};
        (fake.scene as unknown as { game: object }).game = game;
        provideSpriteFallback(game, { resolveUrl: rel => rel, report: fault => void faults.push(fault) });

        const manager = await loaded(fake, '0741');
        expect(manager.getDefaultVariantId()).toBe('0001');
        expect(manager.getCurrentVariantId()).toBe('0001');
        expect(manager.fault()).toBeUndefined();
        const { driver, body } = drive(fake, manager);
        driver.setIdle('down');
        await settle();

        expect(body.played).toContain('0741_0001_Idle_down');
        expect(faults).toEqual([]);
    });

    const substituteHeld = (fake: FakePhaserScene) =>
        fake.liveTextureKeys().some(key => key.includes(`_${SUBSTITUTE_SPRITE_ID}_`));

    it('the managers a fallback built are freed with the sprites', async () => {
        const { fake } = sceneWith();
        fake.seedJson('pokemon_0025_manifest', undefined);
        const { body, shadow } = drive(fake, undefined, '0025');
        await settle();
        expect(substituteHeld(fake)).toBe(true);

        body.emit('destroy');
        shadow.emit('destroy');

        expect(substituteHeld(fake)).toBe(false);
    });

    it('…the body AND its shadow: the body going first frees nothing the shadow still draws (PMD-ONLINE-BJ)', async () => {
        const { fake } = sceneWith();
        fake.seedJson('pokemon_0025_manifest', undefined);
        const { body, shadow } = drive(fake, undefined, '0025');
        await settle();

        // `DungeonPlayer.destroy`'s order: body, then shadow.
        body.emit('destroy');
        expect(substituteHeld(fake)).toBe(true);

        shadow.emit('destroy');
        expect(substituteHeld(fake)).toBe(false);
    });

    it('…in either order', async () => {
        const { fake } = sceneWith();
        fake.seedJson('pokemon_0025_manifest', undefined);
        const { body, shadow } = drive(fake, undefined, '0025');
        await settle();

        shadow.emit('destroy');
        expect(substituteHeld(fake)).toBe(true);

        body.emit('destroy');
        expect(substituteHeld(fake)).toBe(false);
    });

    it('a pair a later initSprites replaced frees nothing; the new pair does', async () => {
        const { fake } = sceneWith();
        fake.seedJson('pokemon_0025_manifest', undefined);
        const { driver, body, shadow } = drive(fake, undefined, '0025');
        await settle();
        const next = driver.initSprites(0, 0);

        body.emit('destroy');
        shadow.emit('destroy');
        expect(substituteHeld(fake)).toBe(true);

        (next.sprite as unknown as FakeSprite).emit('destroy');
        (next.shadow as unknown as FakeSprite).emit('destroy');
        expect(substituteHeld(fake)).toBe(false);
    });
});

describe('a one-shot always ends (whoever waits on it must not wait forever)', () => {
    it('a looping stand-in for a one-shot plays once', async () => {
        const { fake } = sceneWith({ variants: ['0000'] });
        const manager = new PokemonSpriteManager(fake.scene, '0025', { animations: ['Idle'] });
        await manager.loadStandalone();
        const { driver, body } = drive(fake, manager);
        fake.deferLoads(true); // Attack stays in flight: Idle stands in

        driver.playAttack('down');

        expect(body.playConfig).toEqual({ key: '0025_0000_Idle_down', repeat: 0 });
    });

    it('a looping request keeps looping on its stand-in', async () => {
        const { fake } = sceneWith({ variants: ['0000'] });
        const manager = new PokemonSpriteManager(fake.scene, '0025', { animations: ['Walk'] });
        await manager.loadStandalone();
        const { driver, body } = drive(fake, manager);
        fake.deferLoads(true);

        driver.playNamed('Sleep', 'down');

        expect(body.playConfig).toEqual({ key: '0025_0000_Walk_down', repeat: -1 });
    });

    it('a one-shot with nothing to play still completes', () => {
        const { fake } = sceneWith();
        const { driver, body } = drive(fake, undefined, '0025');
        const complete = vi.fn();
        body.on('animationcomplete', complete);

        driver.playAttack('down');
        driver.playNamed('Hurt', 'down');
        driver.playNamed('Sleep', 'down'); // loops: nobody waits for its end

        expect(complete).toHaveBeenCalledTimes(2);
    });
});


describe('intended-only failures', () => {
    it('reports a missing manager without minting a placeholder or loading a substitute', async () => {
        const { fake, faults } = sceneWith();
        const driver = new PMDAnimationDriver(fake.scene, undefined, '0025', 'intended-only');
        const { sprite, shadow } = driver.initSprites(0, 0);
        driver.setIdle('down');
        driver.playAttack('down');
        await settle();
        expect(sprite.visible).toBe(false);
        expect(shadow.visible).toBe(false);
        expect(fake.loads).toEqual([]);
        expect(fake.scene.textures.exists(SPRITE_PLACEHOLDER_TEXTURE)).toBe(false);
        expect(faults).toHaveLength(1);
    });

    it('retains the resolved shiny variant when its atlases fail and draws no recovery art', async () => {
        const { fake, faults } = sceneWith();
        for (const anim of ANIMS) fake.failLoads(`${anim}_Anim_0025_${SHINY}`);
        const manager = await loaded(fake, '0025', { shiny: true }, true);
        const driver = new PMDAnimationDriver(fake.scene, manager, '0025', 'intended-only');
        const { sprite, shadow } = driver.initSprites(0, 0);
        driver.setIdle('down');
        await settle();
        expect(manager.getCurrentVariantId()).toBe(SHINY);
        expect(sprite.visible).toBe(false);
        expect(shadow.visible).toBe(false);
        expect(fake.loads.some(load => load.key === `pokemon_${SUBSTITUTE_SPRITE_ID}_manifest`)).toBe(false);
        expect(fake.scene.textures.exists(SPRITE_PLACEHOLDER_TEXTURE)).toBe(false);
        expect(manager.isReady()).toBe(false);
        expect(faults).toEqual([]);
    });
});

it('loads the standalone Substitute through resource publication', async () => {
    const { fake } = sceneWith();
    const manager = await loaded(fake, SUBSTITUTE_SPRITE_ID);
    expect(manager.isReady()).toBe(true);
    expect(manager.getAnimationNames()).toContain('Idle');
    manager.destroy();
});
