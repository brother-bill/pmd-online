import { describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from './dungeon.scene';
import { createEntityStats, createRosterStats } from '../lib/turn-system/entity-stats-factory';
import type { EntityStats } from '../lib/turn-system/entity-types';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { getPMDSpecies, megaEligibility, resolveMega } from '../../../shared/lib/pokemon-data';
import type { MegaForme } from '../../../shared/lib/pokemon-data';
import { spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';

/**
 * Player report 2026-12-03: a shiny Sceptile leader holding a Sceptilite,
 * and the player could not work out how to Mega Evolve in a dungeon.
 *
 * This reproduces the whole path for exactly that leader: the eligibility
 * the ground menu's row reads, the transform the action runs (stats, types,
 * the shiny Mega coat and the base-art fallback), a Sceptile that was a
 * Grovyle earlier in the same save, the roster's spelling, and the party
 * path (the turn is spent on the wire, the cue goes out).
 *
 * What it found: the transform itself works for this leader. The action
 * read the held item and moves from the ROSTER entry while the menu's row
 * reads the LIVE body, so whenever the two disagreed the row was offered
 * and choosing it spent the turn and did nothing, without a word. In a
 * party the action spent nothing on the wire at all, so a peer got a free
 * turn out of it. Both are fixed; the rest of the report was that nothing
 * told the player the row exists (`mega-floor-hint.spec.ts`).
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

function sceptile(overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'r-sceptile',
        species: 'Sceptile',
        dexNo: 254,
        level: 40,
        xp: 900,
        iq: 20,
        moves: ['Leaf Blade', 'Quick Attack'],
        heldItem: 'sceptilite',
        shiny: true,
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

function leaderScene(
    leaderEntry: PmdRosterEntry,
    opts: { load?: () => Promise<unknown>; party?: boolean; live?: Partial<LeaderStandIn> } = {},
) {
    const adapter: LeaderStandIn = {
        id: 'player',
        speciesName: leaderEntry.species,
        stats: createRosterStats(leaderEntry),
        moves: [...leaderEntry.moves],
        heldItem: leaderEntry.heldItem ?? null,
        statuses: [],
        updateStatusIndicator: vi.fn(),
        ...opts.live,
    };
    const manager = { name: 'manager' };
    const loadPokemon = vi.fn(opts.load ?? (async () => manager));
    const swapVisual = vi.fn();
    const addMessage = vi.fn();
    const submitIntent = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        playerAdapter: adapter,
        leaderEntry,
        leaderMega: undefined,
        currentPokemonId: String(leaderEntry.dexNo).padStart(4, '0'),
        player: { swapVisual },
        pokemonLoader: { loadPokemon },
        session: { isActive: () => opts.party === true, selfId: 'me' },
        floorSync: { submitIntent, isAtStairsShared: () => false },
        dungeonTurnStore: { addMessage },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        leaderDriver: () => ({ name: 'driver' }),
    }) as DungeonScene;
    const state = scene as unknown as { leaderMega?: MegaForme };
    return { scene, adapter, state, loadPokemon, swapVisual, addMessage, submitIntent, manager };
}

describe('a shiny Sceptile holding a Sceptilite (player report 2026-12-03)', () => {
    it('is eligible: Mega Sceptile, Grass/Dragon, whatever the roster spelling', () => {
        for (const spelling of ['Sceptile', 'sceptile', 'SCEPTILE', ' Sceptile ']) {
            const forme = megaEligibility(spelling, 'sceptilite', []);
            expect(forme?.megaSpecies, spelling).toBe('Sceptile-Mega');
            expect(forme?.forme).toBe('Mega');
            expect(forme?.types).toEqual(['Grass', 'Dragon']);
        }
    });

    it('a Sceptile that was a Grovyle in the same save: the evolved species name is the dex name and matches', () => {
        // `SaveService.applyEvolution` writes the dex's own name.
        const evolved = getPMDSpecies('Sceptile')!.name;
        expect(resolveMega(evolved, 'sceptilite')?.displayName).toBe('Mega Sceptile');
        // Before it evolved the stone is not its own (the hint names Sceptile).
        expect(megaEligibility('Grovyle', 'sceptilite', [])).toBeUndefined();
        expect(megaEligibility('Treecko', 'sceptilite', [])).toBeUndefined();
    });

    it('Mega Evolve transforms stats, types and the sprite, in the shiny Mega coat', async () => {
        const h = leaderScene(sceptile());
        const base = createEntityStats('Sceptile', 40);
        expect(h.adapter.stats.types).toEqual(['Grass']);

        await method('megaEvolveLeader').call(h.scene);

        expect(h.adapter.megaForme).toBe('Mega');
        expect(h.state.leaderMega?.megaSpecies).toBe('Sceptile-Mega');
        expect(h.adapter.stats.types).toEqual(['Grass', 'Dragon']);
        expect(h.adapter.stats.ability).toBe('Lightning Rod');
        expect(h.adapter.stats.atk).toBeGreaterThan(base.atk);
        expect(h.adapter.stats.spAtk).toBeGreaterThan(base.spAtk);
        // The shiny coat AND the Mega forme are asked for together.
        expect(h.loadPokemon).toHaveBeenCalledWith(
            h.scene,
            '0254',
            'Sceptile',
            expect.objectContaining({ shiny: true, mega: 'Mega' }),
        );
        expect(h.swapVisual).toHaveBeenCalledTimes(1);
        expect(h.addMessage).toHaveBeenLastCalledWith('dungeon.log.combat.mega-evolved', {
            name: 'Sceptile',
            forme: 'Mega Sceptile',
        });
        // The coat the next floor is drawn in.
        expect(spriteVariantFor(sceptile(), 'evolved')).toEqual({ shiny: true, mega: 'Mega' });
    });

    it('with no Mega art to load, the base sprite stays and the stats still transform', async () => {
        for (const load of [async () => undefined, async () => { throw new Error('cdn'); }]) {
            const h = leaderScene(sceptile(), { load });
            await method('megaEvolveLeader').call(h.scene);
            expect(h.swapVisual).not.toHaveBeenCalled();
            expect(h.adapter.megaForme).toBe('Mega');
            expect(h.adapter.stats.types).toEqual(['Grass', 'Dragon']);
        }
    });

    it('reads what the leader holds NOW, as the menu row does, not a roster entry that lags', async () => {
        // The live body holds the stone (a carried board, an unwritten
        // equip); the entry the run started from does not.
        const h = leaderScene(sceptile({ heldItem: null }), { live: { heldItem: 'sceptilite' } });
        await method('megaEvolveLeader').call(h.scene);
        expect(h.adapter.megaForme).toBe('Mega');
        expect(h.adapter.stats.types).toEqual(['Grass', 'Dragon']);
    });

    it('a Rayquaza that learned Dragon Ascent this run Mega Evolves off the live moveset', async () => {
        const entry = { ...sceptile(), id: 'r-ray', species: 'Rayquaza', dexNo: 384, heldItem: null, shiny: false, moves: ['Outrage'] };
        const h = leaderScene(entry as PmdRosterEntry, { live: { moves: ['Outrage', 'Dragon Ascent'] } });
        await method('megaEvolveLeader').call(h.scene);
        expect(h.adapter.megaForme).toBe('Mega');
    });

    it('a leader with nothing to Mega Evolve with says so instead of spending the turn in silence', async () => {
        const h = leaderScene(sceptile({ heldItem: null }), { live: { heldItem: null } });
        await method('megaEvolveLeader').call(h.scene);
        expect(h.adapter.megaForme).toBeUndefined();
        expect(h.addMessage).toHaveBeenLastCalledWith('dungeon.log.combat.mega-failed', { name: 'Sceptile' });
    });

    describe('in a co-op party (each player is the leader of their own body)', () => {
        it('the transform goes out as the megaEvolve cue, which teammates replay', async () => {
            const h = leaderScene(sceptile(), { party: true });
            await method('megaEvolveLeader').call(h.scene);
            expect(h.submitIntent).toHaveBeenCalledWith({ kind: 'peerCue', cue: 'megaEvolve', forme: 'Mega Sceptile' });
        });

        it('the action spends the round like any other (a wait on the wire), not a free turn', () => {
            const h = leaderScene(sceptile(), { party: true });
            (h.adapter.stats as EntityStats).travelSpeed = 1;
            method('mirrorActionToParty').call(h.scene, { type: 'megaEvolve' });
            expect(h.submitIntent).toHaveBeenCalledWith({ kind: 'wait', spd: 1, act: true });
        });
    });
});
