import { describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from './dungeon.scene';
import { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { createEntityStats, createRosterStats } from '../lib/turn-system/entity-stats-factory';
import type { EntityStats } from '../lib/turn-system/entity-types';
import type { PartyCarry } from '../lib/turn-system/leader-switch';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { megaFormeByName } from '../../../shared/lib/pokemon-data';
import { PokemonSpriteManager } from '../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';

/**
 * Taking the Mega Stone off ends the Mega form at once (player report
 * 2026-12-04: after Mega Evolving, handing the Pokémon a different held item
 * kept the Mega form, with its stats, for the rest of the floor; it reverted
 * on the next floor).
 *
 * `pmd-mega.ts` calls the stone a reversible held-item "mode switch", so the
 * fix ends the form rather than locking the stone in. The scene's
 * `ITEM_GIVEN` / `ITEM_TAKEN` handlers call `endMegaIfStoneGone` after the
 * engine has moved the item; these drive that method, and the Mega Evolve
 * action before it, through `DungeonScene.prototype[...].call` over a
 * hand-built stand-in, as `roster-coat.spec.ts` does.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

function entry(overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'r1',
        species: 'Charizard',
        dexNo: 6,
        level: 30,
        xp: 500,
        iq: 40,
        statBoosts: { atk: 3 },
        moves: ['Ember', 'Slash'],
        heldItem: 'charizardite_x',
        partySlot: 0,
        ...overrides,
    } as PmdRosterEntry;
}

interface LeaderStandIn {
    id: 'player';
    speciesName: string;
    stats: EntityStats;
    moves: string[];
    heldItem: string | null;
    megaForme?: string;
    statuses: never[];
    updateStatusIndicator: ReturnType<typeof vi.fn>;
}

function leaderScene(leaderEntry: PmdRosterEntry) {
    const adapter: LeaderStandIn = {
        id: 'player',
        speciesName: leaderEntry.species,
        stats: createRosterStats(leaderEntry),
        moves: [...leaderEntry.moves],
        heldItem: leaderEntry.heldItem ?? null,
        statuses: [],
        updateStatusIndicator: vi.fn(),
    };
    const manager = { name: 'manager' };
    const loadPokemon = vi.fn(async () => manager);
    const swapVisual = vi.fn();
    const addMessage = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        playerAdapter: adapter,
        leaderEntry,
        leaderMegaActive: false,
        currentPokemonId: String(leaderEntry.dexNo).padStart(4, '0'),
        player: { swapVisual },
        pokemonLoader: { loadPokemon },
        session: { isActive: () => false },
        dungeonTurnStore: { addMessage },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        // The new driver is not under test here; the walker's swap is.
        leaderDriver: () => ({ name: 'driver' }),
    }) as DungeonScene;
    const state = scene as unknown as { leaderMegaActive: boolean; leaderEntry: PmdRosterEntry };
    return { scene, adapter, state, loadPokemon, swapVisual, addMessage, manager };
}

/** What the engine does on a give: the new item in hand, then the scene's handler. */
function give(h: ReturnType<typeof leaderScene>, itemKey: string | null): void {
    h.adapter.heldItem = itemKey;
    h.state.leaderEntry = { ...h.state.leaderEntry, heldItem: itemKey };
    method('endMegaIfStoneGone').call(h.scene, 'player');
}

describe('the leader: the stone coming off ends the Mega form at once', () => {
    it('a different held item: base stats, types and ability back, and the base sprite', async () => {
        const h = leaderScene(entry());
        const before = structuredClone(h.adapter.stats);
        await method('megaEvolveLeader').call(h.scene);
        expect(h.adapter.megaForme).toBe('Mega-X');
        expect(h.adapter.stats.types).toEqual(['Fire', 'Dragon']);
        h.loadPokemon.mockClear();
        h.swapVisual.mockClear();

        give(h, 'oran_berry');

        expect(h.adapter.megaForme).toBeUndefined();
        expect(h.state.leaderMegaActive).toBe(false);
        expect(h.adapter.stats).toEqual(before);
        expect(h.adapter.stats.types).toEqual(['Fire', 'Flying']);
        expect(h.adapter.stats.ability).toBe(createEntityStats('Charizard', 30).ability);
        expect(h.addMessage).toHaveBeenLastCalledWith('dungeon.log.combat.mega-ended', {
            name: 'Charizard',
            forme: 'Mega Charizard X',
        });
        // The sprite follows its load: base coat, then the walker's swap.
        await vi.waitFor(() => expect(h.swapVisual).toHaveBeenCalledTimes(1));
        expect(h.loadPokemon).toHaveBeenCalledWith(
            h.scene,
            '0006',
            'Charizard',
            expect.not.objectContaining({ mega: expect.anything() }),
        );
    });

    it('a take (empty hand) ends it the same way, and it may Mega Evolve again', async () => {
        const h = leaderScene(entry());
        await method('megaEvolveLeader').call(h.scene);
        give(h, null);
        expect(h.adapter.megaForme).toBeUndefined();

        give(h, 'charizardite_x');
        expect(h.adapter.megaForme).toBeUndefined(); // the stone back is eligibility, not the form
        await method('megaEvolveLeader').call(h.scene);
        expect(h.adapter.megaForme).toBe('Mega-X');
    });

    it('swapping Charizardite X for Y ends Mega X; Mega Evolving again gives Mega Y', async () => {
        const h = leaderScene(entry());
        await method('megaEvolveLeader').call(h.scene);
        give(h, 'charizardite_y');
        expect(h.adapter.megaForme).toBeUndefined();

        await method('megaEvolveLeader').call(h.scene);
        expect(h.adapter.megaForme).toBe('Mega-Y');
        expect(h.adapter.stats.types).toEqual(['Fire', 'Flying']);
        expect(h.adapter.stats.ability).toBe('Drought');
    });

    it("Rayquaza's Mega is Dragon Ascent's, not a stone's: a held item changes nothing", async () => {
        const h = leaderScene(
            entry({ species: 'Rayquaza', dexNo: 384, heldItem: null, moves: ['Dragon Ascent'] }),
        );
        await method('megaEvolveLeader').call(h.scene);
        expect(h.adapter.megaForme).toBe('Mega');
        const mega = structuredClone(h.adapter.stats);

        give(h, 'oran_berry');

        expect(h.adapter.megaForme).toBe('Mega');
        expect(h.state.leaderMegaActive).toBe(true);
        expect(h.adapter.stats).toEqual(mega);
    });

    it('an item that is not a Mega is none of its business', () => {
        const h = leaderScene(entry({ heldItem: null }));
        const before = structuredClone(h.adapter.stats);
        give(h, 'oran_berry');
        expect(h.adapter.stats).toEqual(before);
        expect(h.addMessage).not.toHaveBeenCalled();
    });

    it('Mega Evolving keeps what the body earned: vitamins, IQ, XP, gender', async () => {
        const h = leaderScene(entry({ gender: 'F' }));
        const before = structuredClone(h.adapter.stats);
        await method('megaEvolveLeader').call(h.scene);

        expect(h.adapter.stats.iq).toBe(40);
        expect(h.adapter.stats.xp).toBe(500);
        expect(h.adapter.stats.gender).toBe('F');
        expect(h.adapter.stats.combatBonuses).toEqual(before.combatBonuses);
        const speciesShare = createEntityStats('Charizard-Mega-X', 30).atk - createEntityStats('Charizard', 30).atk;
        expect(h.adapter.stats.atk).toBe(before.atk + speciesShare);
    });

    it('a floor that moved on before the sprite came back is left alone', async () => {
        const h = leaderScene(entry());
        await method('megaEvolveLeader').call(h.scene);
        h.swapVisual.mockClear();
        let release!: (m: typeof h.manager) => void;
        h.loadPokemon.mockImplementationOnce(() => new Promise(resolve => (release = resolve)));

        give(h, 'oran_berry');
        (h.scene as unknown as { playerAdapter: unknown }).playerAdapter = undefined;
        release(h.manager);
        await Promise.resolve();
        await Promise.resolve();

        expect(h.swapVisual).not.toHaveBeenCalled();
    });
});

describe('an ally: it enters Mega holding its stone, and the stone coming off ends it', () => {
    async function allyBody() {
        const manifest = makeSpriteManifest(['Idle', 'Walk', 'Attack', 'Hurt'], { id: '0006', name: 'Charizard' });
        const fake = fakePhaserScene(manifest);
        // The fake's tweens finish inline, so there is never one to kill.
        Object.assign(fake.scene, { cameras: { main: undefined } });
        Object.assign(fake.scene.tweens, { killTweensOf: vi.fn() });
        const manager = new PokemonSpriteManager(fake.scene, '0006');
        manager.preloadManifest();
        fake.scene.load.start();
        await manager.initialize();
        return { fake, manager };
    }

    it('a take: base stats and forme at once, and a new body drawn on the same tile', async () => {
        const { fake, manager } = await allyBody();
        const rosterEntry = entry({ id: 'ally-1', partySlot: 1 });
        const megaSpecies = megaFormeByName('Charizard', 'Mega-X')!.megaSpecies;
        const ally = new EnemyEntity(
            'ally-1', 'Charizard', '0006', { x: 4, y: 5 }, fake.scene,
            new PMDAnimationDriver(fake.scene, manager),
            createRosterStats(rosterEntry, megaSpecies), ['Ember'],
        );
        ally.isAlly = true;
        ally.megaForme = 'Mega-X';
        ally.heldItem = null; // the engine has taken it
        const oldBody = fake.sprites[fake.sprites.length - 1];
        const addMessage = vi.fn();
        const loadPokemon = vi.fn(async () => manager);
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            // The ally's new driver draws on the scene it is given.
            ...(fake.scene as object),
            playerAdapter: { id: 'player' },
            entityGrid: { getAllAllies: () => [ally] },
            allyRoster: new Map([['ally-1', { ...rosterEntry, heldItem: null }]]),
            pokemonLoader: { loadPokemon },
            dungeonTurnStore: { addMessage },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        }) as DungeonScene;

        method('endMegaIfStoneGone').call(scene, 'ally-1');

        expect(ally.megaForme).toBeUndefined();
        expect(ally.stats).toEqual(createRosterStats(rosterEntry));
        expect(addMessage).toHaveBeenCalledWith('dungeon.log.combat.mega-ended', {
            name: 'Charizard',
            forme: 'Mega Charizard X',
        });
        await vi.waitFor(() => expect(oldBody.scene).toBeFalsy());
        expect(loadPokemon).toHaveBeenCalledWith(
            scene,
            '0006', 'Charizard', expect.not.objectContaining({ mega: expect.anything() }),
        );
        const newBody = fake.sprites[fake.sprites.length - 1];
        expect(newBody).not.toBe(oldBody);
        expect(newBody.scene).toBeTruthy();
        expect({ x: newBody.x, y: newBody.y }).toEqual({ x: oldBody.x, y: oldBody.y });
    });

    it('a stone handed over mid-run: Mega from the next floor, on Mega stats', () => {
        const rosterEntry = entry({ id: 'ally-1', partySlot: 1 });
        // Carried in the base forme: the stone was handed over on this floor.
        const carry: PartyCarry = { stats: createRosterStats(rosterEntry), moves: ['Ember'] };
        const mega = megaFormeByName('Charizard', 'Mega-X');
        const scene = Object.create(DungeonScene.prototype) as DungeonScene;

        const stats = method('carriedAllyStats').call(scene, rosterEntry, carry, mega) as EntityStats;

        expect(stats.types).toEqual(['Fire', 'Dragon']);
        const expected = createRosterStats(rosterEntry, mega!.megaSpecies);
        for (const key of ['maxHp', 'atk', 'def', 'spAtk', 'spDef', 'speed'] as const) {
            expect(stats[key]).toBe(expected[key]);
        }
    });

    it('the same forme as the carry is the carry as it was', () => {
        const rosterEntry = entry({ id: 'ally-1', partySlot: 1 });
        const mega = megaFormeByName('Charizard', 'Mega-X');
        const carry: PartyCarry = {
            stats: createRosterStats(rosterEntry, mega!.megaSpecies),
            moves: ['Ember'],
            megaForme: 'Mega-X',
        };
        const scene = Object.create(DungeonScene.prototype) as DungeonScene;
        const stats = method('carriedAllyStats').call(scene, rosterEntry, carry, mega) as EntityStats;
        expect(stats.atk).toBe(carry.stats.atk);
        expect(stats.types).toEqual(carry.stats.types);
    });
});
