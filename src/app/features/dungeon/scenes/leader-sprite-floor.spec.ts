import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock, MockInstance } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { PokemonSpriteManager } from '../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import type { PokemonManifest } from '../../../shared/types/sprite-manifest';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { DungeonPlayer } from '../lib/dungeon-player/dungeon-player';
import { SPRITE_PLACEHOLDER_TEXTURE } from '../../../shared/lib/pokemon-sprite/sprite-fallback';
import type { EntityAction } from '../lib/turn-system/entity-types';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { megaFormeByName } from '../../../shared/lib/pokemon-data';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import type { FakePhaserScene, FakeSprite } from '../../../../testing/phaser-scene.fake';
import { installCanvasTextures } from '../../../shared/lib/pokemon-sprite/canvas-textures.fixture';

/**
 * The leader keeps its coat — and its controls — on every floor (owner
 * report 2026-09-30: a shiny Groudon crashed on floor 2 with "Cannot read
 * properties of undefined (reading '_getAnimAtlasKey')", stood as Phaser's
 * green-edged missing-texture box, and could not move).
 *
 * The cause: `advanceFloor` (and the boss floor, and a dungeon switch)
 * rebuilt the leader from `pokemonManagers.get(currentPokemonId)!`. That
 * map holds BASE coats only — a shiny or mega leader's manager has its own
 * loader cache key since #555 and is never put in it — so a species with no
 * pre-built base manager (Groudon is not a starter) got an undefined
 * manager, and the first idle frame threw inside the walker's input stream.
 *
 * Driven through the scene's own `rebuildLeaderSprite` (floor 1, the leader
 * swap path) and `advanceFloor` (floor 2) over a hand-built stand-in, as
 * `roster-coat.spec.ts` does, with a REAL `DungeonPlayer`,
 * `PMDAnimationDriver` and `PokemonSpriteManager` on the shared Phaser scene
 * double. The walker's input stream is fired the way Phaser fires it — the
 * scene's `update` event — which is the stack the crash report carried.
 */

type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

const GROUDON = '0383';
/** The shiny variant's manifest KEY; its name is `Shiny` (makeSpriteManifest). */
const SHINY = '0000/0001';

function entry(overrides: Partial<PmdRosterEntry>): PmdRosterEntry {
    return {
        id: 'r1',
        species: 'Groudon',
        dexNo: 383,
        level: 40,
        xp: 0,
        moves: ['Tackle'],
        heldItem: null,
        partySlot: 0,
        ...overrides,
    } as PmdRosterEntry;
}

/** Every method a no-op returning itself — the walker's debug overlays. */
function inert(): object {
    const self: object = new Proxy(
        {},
        { get: (_target, prop) => (prop === 'then' ? undefined : () => self) },
    );
    return self;
}

function fakeKey() {
    return { isDown: false, on: vi.fn(), off: vi.fn() };
}

interface Harness {
    fake: FakePhaserScene;
    scene: DungeonScene;
    priv: Record<string, unknown>;
    cursors: Record<'left' | 'right' | 'up' | 'down', ReturnType<typeof fakeKey>>;
    loadPokemon: ReturnType<typeof vi.fn>;
    /** The walker's frame, as Phaser fires it. */
    tick(): void;
    player(): DungeonPlayer;
    body(): FakeSprite;
}

/**
 * The stand-in: the Phaser slices the sprite stack and the walker touch,
 * from the fake scene (so the managers, drivers and walker share ONE set of
 * registries), plus just enough floor plumbing for the two rebuilds to run
 * their real bodies.
 */
function harness(manifest: PokemonManifest, state: Record<string, unknown> = {}): Harness {
    const fake = fakePhaserScene(manifest);
    // The Substitute doll is its own species on the CDN, with its own manifest.
    fake.seedJson(
        'pokemon_0000_manifest',
        makeSpriteManifest(['Idle', 'Walk'], { id: '0000', name: 'Substitute' }),
    );
    const minted = new Set<string>();
    const textures = {
        ...(fake.scene.textures as object),
        exists: (key: string) => minted.has(key) || fake.scene.textures.exists(key),
    };
    const graphics = (): object => {
        const self: object = new Proxy(
            {},
            {
                get: (_target, prop) =>
                    prop === 'then'
                        ? undefined
                        : prop === 'generateTexture'
                          ? (key: string) => (minted.add(key), self)
                          : () => self,
            },
        );
        return self;
    };
    const cursors = { left: fakeKey(), right: fakeKey(), up: fakeKey(), down: fakeKey() };
    const keyboard = {
        createCursorKeys: () => cursors,
        // No space bar: `JustDown` is Phaser's, and the swing is not what
        // these cases are about (`useMove` drives the one-shot below).
        addKey: (code: string | number) => (code === 32 ? undefined : fakeKey()),
    };

    // PokemonLoaderService.loadPokemon's own sequence, minus the service:
    // manifest, loader pass, straight onto the wanted coat — and undefined,
    // not a throw, when the manifest never arrives.
    const loadPokemon = vi.fn(
        async (
            onScene: object,
            id: string,
            _name: string,
            opts?: SpriteVariant & { animations?: readonly string[] },
        ) => {
            const manager = new PokemonSpriteManager(onScene as never, id, {
                animations: opts?.animations,
            });
            manager.preloadManifest();
            fake.scene.load.start();
            try {
                await manager.initialize(opts);
            } catch {
                return undefined;
            }
            return manager;
        },
    );

    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        load: fake.scene.load,
        cache: fake.scene.cache,
        anims: fake.scene.anims,
        textures,
        add: {
            sprite: (fake.scene.add as unknown as { sprite: Call }).sprite,
            graphics,
            text: () => inert(),
        },
        events: fake.scene.events,
        tweens: fake.scene.tweens,
        time: { ...(fake.scene.time as object), now: 0 },
        input: { keyboard },
        pokemonLoader: { loadPokemon, getLoadedPokemon: () => undefined, beginStretch: vi.fn(), sweepStretch: vi.fn(() => 0) },
        pokemonManagers: new Map(),
        leaderMega: undefined,
        currentPokemonId: GROUDON,
        leaderEntry: entry({ shiny: true }),
        dungeonRenderer: { getDataManager: () => ({ getTileAt: () => ({ type: 2 }) }) },
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        dungeonTurnStore: {
            dungeonActive: () => false,
            floorNumber: () => 1,
            advanceFloor: vi.fn(),
            resetForNewFloor: vi.fn(),
        },
        session: { isActive: () => false },
        run: { isPit: () => false, floorTileset: () => null },
        floorSync: { hostCarryEscorts: vi.fn() },
        crashReports: { reportRejection: () => () => undefined },
        logger: { debug: vi.fn(), info: vi.fn() },
        dungeonGenerationResult: {
            generationSteps: [{ dungeon_generation_info: { player_spawn_x: 5, player_spawn_y: 6 } }],
        },
        cleanupTurnSystem: vi.fn(),
        captureCarryOver: vi.fn(),
        persistLeader: vi.fn(async () => undefined),
        fadeToBlack: vi.fn(async () => true),
        beginFloorEntry: vi.fn(),
        buildDungeon: vi.fn(async () => undefined),
        resolveMpSpawn: (x: number, y: number) => ({ x, y }),
        followLeader: vi.fn(),
        initTurnSystem: vi.fn(async () => undefined),
        announceFloorEntry: vi.fn(),
        ...state,
    }) as DungeonScene;
    const priv = scene as unknown as Record<string, unknown>;
    const player = () => priv['player'] as DungeonPlayer;
    return {
        fake,
        scene,
        priv,
        cursors,
        loadPokemon,
        tick: () => fake.fireSceneEvent('update'),
        player,
        body: () => player().sprite as unknown as FakeSprite,
    };
}

/** Floor 1: the leader built by the scene (the leader-swap path), then the stairs. */
async function descend(h: Harness, beforeStairs?: () => void): Promise<void> {
    await method('rebuildLeaderSprite').call(h.scene, GROUDON, { at: { x: 5, y: 6 } });
    h.tick();
    beforeStairs?.();
    await method('advanceFloor').call(h.scene);
}

/** One step right through the walker's own input stream; the move it decided. */
function stepRight(h: Harness): EntityAction[] {
    const decided: EntityAction[] = [];
    const player = h.player();
    player.onTurnActionDecided = action => void decided.push(action);
    h.cursors.right.isDown = true;
    h.tick();
    h.cursors.right.isDown = false;
    return decided;
}

function groudon(): PokemonManifest {
    return makeSpriteManifest(['Idle', 'Walk', 'Attack'], {
        id: GROUDON,
        name: 'Groudon',
        variants: ['0000', SHINY],
    });
}

describe('a shiny leader on floor 2 (owner report 2026-09-30)', () => {
    let warn: MockInstance<typeof console.warn>;
    beforeEach(() => {
        warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => vi.restoreAllMocks());

    it('keeps its shiny coat, idles without throwing, and can still move', async () => {
        const h = harness(groudon());

        await descend(h);
        expect(() => h.tick()).not.toThrow();

        // Floor 2's body is drawn in the shiny coat the leader was loaded in,
        // not the base coat and not nothing.
        expect(h.body().played).toContain(`${GROUDON}_${SHINY}_Idle_down`);
        expect(h.body().played.some(key => key.includes('_0000_'))).toBe(false);
        // One load for the whole run: floor 2 reuses the leader's manager.
        expect(h.loadPokemon).toHaveBeenCalledTimes(1);

        expect(stepRight(h)).toEqual([
            expect.objectContaining({ type: 'move', targetPosition: { x: 6, y: 6 } }),
        ]);
        // Nothing fell back: the happy path leaves no breadcrumb.
        expect(warn.mock.calls.some(call => String(call[0]).includes('sprite fallback'))).toBe(
            false,
        );
    });

    it('a mega leader keeps its mega coat across the stairs too', async () => {
        const manifest = makeSpriteManifest(['Idle', 'Walk', 'Attack'], {
            id: '0006',
            name: 'Charizard',
            variants: ['0000', '0001', '0001/0001'],
        });
        manifest.variants['0001'].metadata.name = 'Mega_X';
        manifest.variants['0001/0001'].metadata.name = 'Mega_X_Shiny';
        const h = harness(manifest, {
            currentPokemonId: '0006',
            leaderMega: megaFormeByName('Charizard', 'Mega-X'),
            leaderEntry: entry({
                species: 'Charizard',
                dexNo: 6,
                shiny: true,
                heldItem: 'charizardite_x',
            }),
        });

        await method('rebuildLeaderSprite').call(h.scene, '0006', { at: { x: 5, y: 6 } });
        await method('advanceFloor').call(h.scene);
        h.tick();

        expect(h.body().played).toContain('0006_0001/0001_Idle_down');
        expect(stepRight(h)).toHaveLength(1);
    });

    it('frees the last floor\'s Pokémon once the new floor stands, and never the leader\'s (PMD-ONLINE-HA)', async () => {
        const h = harness(groudon());
        await descend(h);

        const loader = h.priv['pokemonLoader'] as { beginStretch: Mock; sweepStretch: Mock };
        const order = (fn: unknown) => (fn as Mock).mock.invocationCallOrder[0];
        expect(order(loader.beginStretch)).toBeLessThan(order(h.priv['buildDungeon']));
        expect(order(h.priv['initTurnSystem'])).toBeLessThan(order(loader.sweepStretch));
        expect(loader.sweepStretch).toHaveBeenCalledExactlyOnceWith(h.scene, new Set([h.priv['leaderManager']]));
    });

    it('a side room frees nothing: the run comes back to the same Pokémon', async () => {
        const h = harness(groudon(), { detourPending: 'hidden' });
        await descend(h);
        expect((h.priv['pokemonLoader'] as { sweepStretch: Mock }).sweepStretch).not.toHaveBeenCalled();
    });

    it('the boss floor and a dungeon switch rebuild from the same manager', async () => {
        const h = harness(groudon());
        await method('rebuildLeaderSprite').call(h.scene, GROUDON, { at: { x: 5, y: 6 } });
        const floorOne = h.player();

        await method('switchDungeon').call(h.scene, 'TinyWoods');
        h.tick();

        expect(h.player()).not.toBe(floorOne);
        expect(h.body().played).toContain(`${GROUDON}_${SHINY}_Idle_down`);
    });
});

/**
 * The owner's second ask: a sprite that cannot load falls back — base coat,
 * then the Substitute doll, then a placeholder — leaves one breadcrumb, and
 * never costs the player their controls.
 */
describe('a leader whose sprite fails to load still plays', () => {
    let warn: MockInstance<typeof console.warn>;
    beforeEach(() => {
        warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => vi.restoreAllMocks());

    /** The fallback breadcrumbs left, as the console default reporter writes them. */
    const breadcrumbs = () =>
        warn.mock.calls.map(call => String(call[0])).filter(line => line.includes('sprite fallback'));

    it('manifest 404: the Substitute doll stands in, one breadcrumb, and the leader moves', async () => {
        const h = harness(groudon());
        // Groudon's manifest never arrives — for the leader's load and for
        // the base-coat retry alike.
        h.fake.seedJson(`pokemon_${GROUDON}_manifest`, undefined);

        await descend(h);

        // The placeholder went up at once — never the missing-texture box…
        await vi.waitFor(() => expect(h.body().played).toContain('0000_0000_Idle_down'));
        // …and the Substitute replaced it when it landed.
        expect(breadcrumbs()).toEqual([
            expect.stringContaining(`${GROUDON} (none) — no-manager`),
        ]);
        expect(stepRight(h)).toEqual([
            expect.objectContaining({ type: 'move', targetPosition: { x: 6, y: 6 } }),
        ]);
    });

    it('a variant the manifest no longer has: the base coat of the same species', async () => {
        const manifest = groudon();
        const h = harness(manifest);

        await descend(h, () => {
            // The coat the manager points at is gone from under it.
            delete (manifest.variants as Record<string, unknown>)[SHINY];
        });
        h.tick();

        await vi.waitFor(() =>
            expect(h.body().played).toContain(`${GROUDON}_0000_Idle_down`),
        );
        expect(breadcrumbs()).toEqual([expect.stringContaining('missing-variant')]);
        expect(stepRight(h)).toHaveLength(1);
    });

    it('a manager evicted under a live leader: the base coat, loaded fresh, in silence', async () => {
        const h = harness(groudon());

        await descend(h, () => {
            (h.priv['leaderManager'] as PokemonSpriteManager).destroy();
        });
        h.tick();

        await vi.waitFor(() =>
            expect(h.body().played).toContain(`${GROUDON}_0000_Idle_down`),
        );
        // An eviction is the scene's lifecycle, not missing art: no
        // breadcrumb (launch day, 2026-12-02: Mudkip's six reports).
        expect(breadcrumbs()).toEqual([]);
        expect(stepRight(h)).toHaveLength(1);
    });

    it('nothing loads at all: the placeholder stays, and a move still ends its turn', async () => {
        const h = harness(groudon());
        h.fake.seedJson(`pokemon_${GROUDON}_manifest`, undefined);
        h.fake.seedJson('pokemon_0000_manifest', undefined);

        await descend(h);
        await vi.waitFor(() => expect(h.body().texture).toBe(SPRITE_PLACEHOLDER_TEXTURE));
        // Settle the whole chain before judging it.
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(h.body().texture).toBe(SPRITE_PLACEHOLDER_TEXTURE);
        expect(h.body().played).toEqual([]);

        // A move with no art to play still completes — the attack lock and
        // the turn it spends clear, so the next step is taken.
        const completed: EntityAction[] = [];
        const player = h.player();
        player.onTurnActionComplete = action => void completed.push(action);
        player.useMove('Tackle');
        expect(completed).toEqual([expect.objectContaining({ type: 'attack' })]);
        expect(stepRight(h)).toHaveLength(1);
    });
});

/**
 * Sentry PMD-ONLINE-BJ (2026-12-18): a floor advance freed the leader's
 * sprite sheets while its shadow still drew them. The stack ran
 * `advanceFloor` → `DungeonPlayer.destroy` → the body's `destroy` event →
 * `PMDAnimationDriver.releaseOwnedManagers` → `TextureManager.remove`, and
 * the live object was a Sprite on `Walk_Shadow_0253_0000`.
 *
 * A leader drawing on a fallback (its cached manager evicted, so the driver
 * loaded the base coat itself) holds its sheets in a manager the driver
 * owns, the last holder of them. `DungeonPlayer.destroy` destroys the body
 * first and the shadow after, and Phaser emits a sprite's `destroy` before
 * the sprite is gone. Freed on the body's event, the sheets went one line
 * before the shadow did.
 *
 * The orphan test here is the orphaned-frame guard's own condition, read on
 * the double: at the moment a texture is removed, a sprite that is not
 * destroyed or being destroyed still plays an animation built on it.
 */
describe('a floor advance frees no sheet a live sprite still draws (PMD-ONLINE-BJ)', () => {
    beforeEach(() => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => vi.restoreAllMocks());

    interface Orphan {
        texture: string;
        sprite: FakeSprite;
    }

    /**
     * Sprites that destroy the way Phaser's do (`GameObject.destroy`:
     * `isDestroyed`, then the `destroy` event, then off its scene), and a
     * watch on every texture removal for a live sprite drawing it.
     */
    function watchOrphans(h: Harness) {
        const add = h.priv['add'] as { sprite: Call };
        const make = add.sprite;
        add.sprite = (...args: unknown[]) => {
            const sprite = make(...args) as FakeSprite & { isDestroyed?: boolean };
            const bare = sprite.destroy.bind(sprite);
            sprite.destroy = () => {
                if (!sprite.scene) return;
                sprite.isDestroyed = true;
                sprite.emit('destroy');
                bare();
            };
            return sprite;
        };
        // Which atlas each animation's frames come from.
        const atlasOf = new Map<string, string>();
        const anims = h.fake.scene.anims as unknown as {
            create: (config: { key: string; frames: { key: string }[] }) => unknown;
        };
        const create = anims.create;
        anims.create = config => {
            const atlas = config.frames[0]?.key;
            if (atlas) atlasOf.set(config.key, atlas);
            return create(config);
        };
        const removed: string[] = [];
        const orphans: Orphan[] = [];
        let watching = false;
        (h.fake.scene.textures as unknown as { on(event: string, fn: (key: string) => void): void }).on(
            'removetexture',
            texture => {
                if (!watching) return;
                removed.push(texture);
                for (const sprite of h.fake.sprites as (FakeSprite & { isDestroyed?: boolean })[]) {
                    if (!sprite.scene || sprite.isDestroyed) continue;
                    const anim = sprite.anims.currentAnim?.key;
                    if (anim && atlasOf.get(anim) === texture) orphans.push({ texture, sprite });
                }
            },
        );
        return {
            removed,
            orphans,
            start: () => void (watching = true),
        };
    }

    it('a leader on a fallback: its sheets go with its shadow, never before it', async () => {
        const h = harness(groudon());
        const watch = watchOrphans(h);

        // Floor 1 → 2 with the leader's cached manager evicted: floor 2's
        // leader finds it destroyed and loads the base coat itself.
        await descend(h, () => {
            (h.priv['leaderManager'] as PokemonSpriteManager).destroy();
        });
        h.tick();
        await vi.waitFor(() =>
            expect(h.body().played).toContain(`${GROUDON}_0000_Idle_down`),
        );
        const floorTwo = h.player();
        const shadow = floorTwo.shadow as unknown as FakeSprite;
        expect(shadow.anims.currentAnim?.key).toBe(`${GROUDON}_0000_Idle_shadow_down`);

        // Floor 2 → 3: the stairs tear that leader down.
        watch.start();
        await method('advanceFloor').call(h.scene);

        expect(h.player()).not.toBe(floorTwo);
        expect(
            watch.orphans.map(({ texture, sprite }) => `${texture} under ${sprite === shadow ? 'the shadow' : 'a sprite'}`),
        ).toEqual([]);
        // …and the fallback's sheets were freed, not kept: the release ran.
        expect(watch.removed).toEqual(
            expect.arrayContaining([`Idle_Anim_${GROUDON}_0000`, `Idle_Shadow_${GROUDON}_0000`]),
        );
    });
});

/** The sprite viewer's "Use as leader" for a Spinda (doc 94 §19): the seed is part of the coat it is loaded in. */
describe('a Spinda leader picked in the sprite viewer', () => {
    const SPINDA = '0327';
    /** A floor on canvas textures, which the painted sheets are made of. */
    const floor = () => {
        const h = harness(makeSpriteManifest(['Idle', 'Walk', 'Attack'], { id: SPINDA, name: 'Spinda', variants: ['0000', SHINY] }));
        installCanvasTextures(h.scene);
        return h;
    };
    const swap = (h: Harness, variantId: string, seed: number | null) =>
        method('swapSpottedLeader').call(h.scene, SPINDA, variantId, seed) as Promise<void>;
    const coats = (h: Harness) => h.loadPokemon.mock.calls.map(call => {
        const { variantId, spots } = call[3] as SpriteVariant;
        return { variantId, spots };
    });

    it('is built from the seed, keeps it across the stairs, and takes another seed as the same species', async () => {
        const h = floor();
        await swap(h, SHINY, 77);
        expect(h.priv['currentPokemonId']).toBe(SPINDA);
        await method('advanceFloor').call(h.scene);
        h.tick();
        expect(h.body().played).toContain(`${SPINDA}_${SHINY}:spots:77_Idle_down`);

        await swap(h, SHINY, 77);
        expect(coats(h)).toEqual([{ variantId: SHINY, spots: 77 }]);
        await swap(h, '0000', 78);
        await swap(h, '0000', null);
        expect(coats(h).slice(1)).toEqual([{ variantId: '0000', spots: 78 }, { variantId: '0000', spots: undefined }]);
    });

    it('another species swapped in afterwards wears its own coat', async () => {
        const h = floor();
        await swap(h, '0000', 77);
        const variant = method('leaderSpriteVariant');
        expect(variant.call(h.scene, SPINDA)).toEqual({ variantId: '0000', spots: 77 });
        expect(variant.call(h.scene, '0025')).toEqual({});
    });
});
