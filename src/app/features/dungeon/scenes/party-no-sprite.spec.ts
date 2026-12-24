import { afterEach, describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { allPokemonList } from '../../../shared/config/pokemon.config';
import { MISSING_SPRITE_DEX_NOS, hasSprite } from '../../../shared/config/sprite-coverage';
import type { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { PokemonSpriteManager } from '../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import { SUBSTITUTE_SPRITE_ID } from '../../../shared/lib/sprites/substitute-doll';
import type { GridPosition } from '../../../shared/types/grid';
import type { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { LeaderSwitchHost } from '../lib/turn-system/leader-switch';
import { DungeonScene } from './dungeon.scene';

/**
 * A party member whose species has no sprite on the CDN joins the run as the
 * Substitute doll (player report 2026-12-24, owner: "Yes, as a substitute").
 * The dungeon asked for `sprites/0520` for a Tranquill partner, the loader
 * found no manifest, and the ally was dropped without a word.
 *
 * Every species in `MISSING_SPRITE_DEX_NOS` is run as a partner and as the
 * leader, through the scene's own spawn, load, redraw and switch, with real
 * sprite managers, drivers and entities on the shared Phaser double. The
 * loader double answers as `PokemonLoaderService` does: undefined for a
 * directory the CDN does not have.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

const pad = (dexNo: number): string => String(dexNo).padStart(4, '0');

const SPRITE_LESS = [...MISSING_SPRITE_DEX_NOS].map(dexNo => {
    const species = allPokemonList.find(p => p.id === pad(dexNo))?.name;
    if (!species) throw new Error(`no species for dex ${dexNo}`);
    return { species, dexNo };
});

function member(over: Partial<PmdRosterEntry>): PmdRosterEntry {
    return {
        id: 'ally-1', species: 'Pikachu', dexNo: 25, level: 20, xp: 0, moves: ['Tackle'],
        heldItem: null, partySlot: 1, ...over,
    } as PmdRosterEntry;
}

function makeScene(state: Record<string, unknown> = {}) {
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk', 'Attack']));
    fake.seedJson(
        `pokemon_${SUBSTITUTE_SPRITE_ID}_manifest`,
        makeSpriteManifest(['Idle', 'Walk', 'Attack'], {
            id: SUBSTITUTE_SPRITE_ID, name: 'Missingno_', variants: ['0000', '0000/0001', '0001'],
        }),
    );
    const loadPokemon = vi.fn(
        async (_scene: object, id: string, _name: string, opts?: SpriteVariant & { animations?: readonly string[] }) => {
            if (id !== SUBSTITUTE_SPRITE_ID && !hasSprite(Number(id))) return undefined;
            const manager = new PokemonSpriteManager(fake.scene, id, { animations: opts?.animations });
            await manager.loadStandalone(opts);
            return manager;
        },
    );
    const leaderEntry = member({ id: 'lead', partySlot: 0 });
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        load: fake.scene.load,
        cache: fake.scene.cache,
        anims: fake.scene.anims,
        textures: fake.scene.textures,
        add: fake.scene.add,
        events: fake.scene.events,
        tweens: fake.scene.tweens,
        time: fake.scene.time,
        pokemonLoader: { loadPokemon, getLoadedPokemon: () => undefined },
        pokemonManagers: new Map(),
        entityGrid: new EntityGrid(),
        allyCarry: new Map(),
        allyRoster: new Map(),
        appearance: { getLook: async () => ({ ids: [], fit: {} }) },
        leaderEntry,
        currentPokemonId: pad(leaderEntry.dexNo),
        dungeonTurnStore: { dungeonActive: () => false },
        session: { isActive: () => false },
        cleanupTurnSystem: vi.fn(),
        spawnLeader: vi.fn(),
        followLeader: vi.fn(),
        initTurnSystem: vi.fn(async () => undefined),
        ...state,
    }) as unknown as Record<string, unknown> & { entityGrid: EntityGrid };
    const askedFor = () => loadPokemon.mock.calls.map(call => call[1]);
    return { scene, loadPokemon, askedFor };
}

const leading = (entry: PmdRosterEntry) => ({ leaderEntry: entry, currentPokemonId: pad(entry.dexNo) });
const heldManager = (scene: Record<string, unknown>) => scene['leaderManager'] as PokemonSpriteManager;

afterEach(() => vi.restoreAllMocks());

describe('a partner with no sprite of its own', () => {
    it('is on the list this spec reads', () => {
        expect(SPRITE_LESS).toContainEqual({ species: 'Tranquill', dexNo: 520 });
    });

    it.each(SPRITE_LESS)('$species joins the run as the doll', async ({ species, dexNo }) => {
        const partner = member({ species, dexNo });
        const { scene, askedFor } = makeScene({
            playerAdapter: { position: { x: 5, y: 5 } },
            mayFieldLocalAllies: () => true,
            findAdjacentFreeTile: (at: GridPosition) => ({ x: at.x, y: at.y + 1 }),
            firstClearCap: null,
            run: { isPit: () => false, isSeeded: () => false, dojoBout: () => null },
            saveService: { getParty: async () => [member({ id: 'lead', partySlot: 0 }), partner] },
        });

        await method('spawnPartyAllies').call(scene, true);

        const [ally] = scene.entityGrid.getAllAllies() as EnemyEntity[];
        expect(ally).toMatchObject({ id: 'ally-1', speciesName: species, position: { x: 5, y: 6 } });
        expect(askedFor()).toEqual([SUBSTITUTE_SPRITE_ID]);
        // Still that Pokémon: a leader switch and its emote bubble's face go by its number.
        expect(ally.pokemonId).toBe(pad(dexNo));
        expect((ally as unknown as { animationDriver: PMDAnimationDriver }).animationDriver.spriteId).toBe(pad(dexNo));
    });

    it('stays the doll when its body is redrawn', async () => {
        const { scene, askedFor } = makeScene();
        await method('spawnAllyEntity').call(scene, member({ species: 'Tranquill', dexNo: 520 }), { x: 1, y: 1 });
        const [ally] = scene.entityGrid.getAllAllies() as EnemyEntity[];
        const swapVisual = vi.spyOn(ally, 'swapVisual');

        await method('redrawAllyForme').call(scene, ally);

        expect(askedFor()).toEqual([SUBSTITUTE_SPRITE_ID, SUBSTITUTE_SPRITE_ID]);
        expect(swapVisual).toHaveBeenCalledOnce();
    });

    it('takes the lead: the switch rebuilds it as the doll, and as itself', async () => {
        const tranquill = member({ species: 'Tranquill', dexNo: 520, shiny: true });
        const { scene, askedFor } = makeScene({
            refreshLeaderSwitchLock: vi.fn(),
            dungeonTurnStore: {
                dungeonActive: () => false, isPlayerTurn: () => true,
                canSwitchLeader: () => true, leaderSwitchLocked: () => false,
            },
        });
        await method('spawnAllyEntity').call(scene, tranquill, { x: 1, y: 1 });
        const host = method('leaderSwitchHost').call(scene) as LeaderSwitchHost;
        const [candidate] = host.request(tranquill.id).candidates;
        scene['leaderEntry'] = { ...tranquill, partySlot: 0 };

        await host.rebuildLeader(candidate.pokemonId, candidate.tile);

        expect(askedFor()).toEqual([SUBSTITUTE_SPRITE_ID, SUBSTITUTE_SPRITE_ID]);
        expect(heldManager(scene).getPokemonId()).toBe(SUBSTITUTE_SPRITE_ID);
        expect(scene['currentPokemonId']).toBe('0520');
        // Its own coat, which its portrait speaks with; the doll itself has one.
        expect(method('leaderSpriteVariant').call(scene)).toEqual({ shiny: true });
        expect(heldManager(scene).getCurrentVariantId()).toBe('0001');
    });

    it('leaves a partner that has a sprite its own', async () => {
        const { scene, askedFor } = makeScene();
        await expect(
            method('spawnAllyEntity').call(scene, member({ species: 'Pidove', dexNo: 519 }), { x: 1, y: 1 }),
        ).resolves.toBe(true);
        expect(askedFor()).toEqual(['0519']);
        // Off the player's roster, so the HUD rings its EXP.
        expect((scene.entityGrid.getAllAllies() as EnemyEntity[])[0].isRosterMember).toBe(true);
    });
});

describe('a leader with no sprite of its own', () => {
    it.each(SPRITE_LESS)('$species loads as the doll on floor 1 and on a rebuild', async ({ species, dexNo }) => {
        const { scene, askedFor } = makeScene(leading(member({ id: 'lead', species, dexNo, partySlot: 0 })));

        const first = (await method('loadInitialLeader').call(scene, {}, true)) as PokemonSpriteManager | undefined;
        expect(first?.getPokemonId()).toBe(SUBSTITUTE_SPRITE_ID);
        expect(askedFor()).toEqual([SUBSTITUTE_SPRITE_ID]);

        await method('rebuildLeaderSprite').call(scene, pad(dexNo));
        expect(heldManager(scene)).toBe(first);
        expect(scene['currentPokemonId']).toBe(pad(dexNo));
        expect((method('leaderDriver').call(scene) as PMDAnimationDriver).spriteId).toBe(pad(dexNo));
    });

    it('stays the doll when its coat is redrawn', async () => {
        const { scene, askedFor } = makeScene({
            ...leading(member({ id: 'lead', species: 'Tranquill', dexNo: 520, partySlot: 0 })),
            player: { swapVisual: vi.fn() },
        });
        const adapter = { speciesName: 'Tranquill', updateStatusIndicator: vi.fn() } as unknown as DungeonEntity;
        scene['playerAdapter'] = adapter;

        await method('redrawLeaderCoat').call(scene, adapter);

        expect(askedFor()).toEqual([SUBSTITUTE_SPRITE_ID]);
        expect((scene['player'] as { swapVisual: unknown }).swapVisual).toHaveBeenCalledOnce();
    });
});
