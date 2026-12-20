import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { PartyPresence, type PartyGhost, type PartyPresenceHost } from './party-presence';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { megaFormeByName } from '../../../shared/lib/pokemon-data';

/**
 * The player's own Pokémon render in their own coat (owner report
 * 2026-09-30: a shiny Brobot transfer, made leader, fought normal — with the
 * ✨ beside it in the guild list). Every roster-owned body in a dungeon asks
 * the loader for `spriteVariantFor(entry)`: the leader, a party ally and a
 * teammate's ghost (whose coat comes off presence, `peerSpriteVariant`).
 *
 * Private methods are driven through `DungeonScene.prototype[...].call` over
 * a hand-built stand-in, as `teammate-swap.spec.ts` does. The loader resolves
 * nothing, so each path stops right after it asked — what is under test is
 * the coat it asked FOR.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

function entry(overrides: Partial<PmdRosterEntry>): PmdRosterEntry {
    return {
        id: 'r1',
        species: 'Pikachu',
        dexNo: 25,
        level: 20,
        xp: 0,
        moves: ['Thunder Shock'],
        heldItem: null,
        partySlot: 0,
        ...overrides,
    } as PmdRosterEntry;
}

function makeScene(state: Record<string, unknown> = {}) {
    const loadPokemon = vi.fn(async () => undefined);
    const getLoadedPokemon = vi.fn(() => undefined);
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        pokemonLoader: { loadPokemon, getLoadedPokemon },
        pokemonManagers: new Map(),
        leaderMega: undefined,
        currentPokemonId: '0025',
        ...state,
    }) as DungeonScene;
    return { scene, loadPokemon, getLoadedPokemon };
}

describe('the leader wears its roster coat', () => {
    it('a shiny leader skips the pre-built base-coat managers and loads shiny', async () => {
        const baseCoat = { name: 'base-coat manager' };
        const { scene, loadPokemon, getLoadedPokemon } = makeScene({
            leaderEntry: entry({ shiny: true }),
            pokemonManagers: new Map([['0025', baseCoat]]),
            dungeonTurnStore: { dungeonActive: () => false },
            session: { isActive: () => false },
            cleanupTurnSystem: vi.fn(),
            // A load that comes back empty still rebuilds the leader (on
            // the fallback sprite) — the rebuild itself is not under test.
            spawnLeader: vi.fn(),
            followLeader: vi.fn(),
            initTurnSystem: vi.fn(async () => undefined),
        });

        await method('rebuildLeaderSprite').call(scene, '0025');

        expect(getLoadedPokemon).not.toHaveBeenCalled();
        expect(loadPokemon).toHaveBeenCalledWith(
            scene,
            '0025',
            'Pikachu',
            expect.objectContaining({ shiny: true }),
        );
    });

    it('mega-evolved this run: shiny AND the mega forme, the one resolveLeaderMega builds', () => {
        const charizard = entry({
            species: 'Charizard',
            dexNo: 6,
            shiny: true,
            heldItem: 'charizardite_x',
        });
        const { scene } = makeScene({ leaderEntry: charizard, currentPokemonId: '0006' });
        expect(method('leaderSpriteVariant').call(scene)).toEqual({ shiny: true });

        Object.assign(scene, { leaderMega: megaFormeByName('Charizard', 'Mega-X') });
        expect(method('leaderSpriteVariant').call(scene)).toEqual({ shiny: true, mega: 'Mega-X' });
        expect((method('resolveLeaderMega').call(scene) as { forme: string }).forme).toBe('Mega-X');
    });

    it('a debug species swap is not the roster leader, so it wears the base coat', () => {
        const { scene } = makeScene({ leaderEntry: entry({ shiny: true }) });
        expect(method('leaderSpriteVariant').call(scene, '0001')).toEqual({});
    });
});

describe('a party ally wears its roster coat', () => {
    it('a partner that never Mega Evolved: shiny, and never mega, even holding its own stone', async () => {
        // Holding the stone is not being Mega: only a member that Mega
        // Evolved while it led is Mega as an ally (owner, 2026-12-20,
        // `mega-leader-switch.spec.ts`). This one never led, so no carry.
        const { scene, loadPokemon } = makeScene({
            entityGrid: new EntityGrid(),
            allyCarry: new Map(),
        });
        const ally = entry({
            id: 'ally-1',
            species: 'Charizard',
            dexNo: 6,
            shiny: true,
            heldItem: 'charizardite_x',
            moves: ['Ember'],
            partySlot: 1,
        });

        await method('spawnAllyEntity').call(scene, ally, { x: 1, y: 1 });

        expect(loadPokemon).toHaveBeenCalledWith(
            scene,
            '0006',
            'Charizard',
            expect.objectContaining({ shiny: true }),
        );
        expect(loadPokemon).toHaveBeenCalledWith(
            scene,
            '0006',
            'Charizard',
            expect.not.objectContaining({ mega: expect.anything() }),
        );
    });
});

describe("a teammate's ghost wears their coat", () => {
    /** The ghosts live in `PartyPresence` (party-presence.ts) since PMD-05. */
    function presence(loadPokemon = vi.fn(async () => undefined)) {
        const host: PartyPresenceHost = {
            stage: {} as PartyPresenceHost['stage'],
            pokemonLoader: { loadPokemon } as unknown as PartyPresenceHost['pokemonLoader'],
            particleLoader: { preloadMoves: vi.fn(async () => undefined) },
            session: { selfId: 'self', peers: () => [] } as unknown as PartyPresenceHost['session'],
            floorSync: { isSyncing: () => false, roundPeers: () => [] } as unknown as PartyPresenceHost['floorSync'],
            selfSprite: undefined,
            dungeonActive: true,
            bossIntroActive: false,
            peerSampledAt: vi.fn(),
        };
        return { presence: new PartyPresence(host), loadPokemon };
    }

    it('loads shiny off presence', () => {
        const { presence: ghosts, loadPokemon } = presence();

        ghosts.reconcile([{ peerId: 'peer-a', species: 'Eevee', shiny: 1, mega: '', x: 2, y: 2, hp: 10 }]);

        expect(loadPokemon).toHaveBeenCalledWith(
            expect.anything(),
            expect.any(String),
            'Eevee',
            expect.objectContaining({ shiny: true }),
        );
    });

    it('rebuilds a standing ghost whose coat arrived after its species', () => {
        const destroy = vi.fn();
        const { presence: ghosts, loadPokemon } = presence();
        ghosts.ghosts.set('peer-a', {
            species: 'Eevee', identity: 'Eevee', sprite: { destroy }, shadow: { destroy },
        } as unknown as PartyGhost);

        ghosts.reconcile([{ peerId: 'peer-a', species: 'Eevee', shiny: 1, x: 2, y: 2, hp: 10 }]);

        expect(destroy).toHaveBeenCalledTimes(2);
        expect(ghosts.ghosts.has('peer-a')).toBe(false);
        expect(loadPokemon).toHaveBeenCalledWith(
            expect.anything(),
            expect.any(String),
            'Eevee',
            expect.objectContaining({ shiny: true }),
        );
    });
});
