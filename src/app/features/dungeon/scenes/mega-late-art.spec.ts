import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from './dungeon.scene';
import { createRosterStats } from '../lib/turn-system/entity-stats-factory';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import type { PokemonManifest } from '../../../shared/types/sprite-manifest';
import { BALANCE } from '../../../shared/config/balance.config';
import SETS from '../../../../testing/fixtures/sprite-sets.json';
import type { SpriteSets } from '../../../../testing/sprite-sets';

/**
 * Mega Evolving is awaited inside the round, and its sprite's download was
 * awaited with no limit (Sentry PMD-ONLINE-HM: a round held at
 * `megaEvolve`). The turn now waits `BALANCE.megaSpriteHoldMs`; the body
 * transforms in the art it has, and the Mega's is drawn when it comes, unless
 * the leader, the floor or the forme changed meanwhile.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

/** Charizard's fixture row as the loader's manifest: it draws Mega X and has no Mega Y. */
function charizardManifest(): PokemonManifest {
    const entry = (SETS as SpriteSets).sprites['0006'];
    const variants: PokemonManifest['variants'] = {};
    for (const [key, name] of Object.entries(entry.variants)) {
        variants[key] = { animations: {}, metadata: { id: key, name, path: key } };
    }
    return { id: '0006', name: '0006', default_variant: entry.default, variants };
}

function slowMega(heldItem: 'charizardite_x' | 'charizardite_y' = 'charizardite_x') {
    const leaderEntry = {
        id: 'r-charizard', species: 'Charizard', dexNo: 6, level: 40, xp: 900, iq: 20,
        moves: ['Flamethrower'], heldItem, partySlot: 0,
    } as PmdRosterEntry;
    const adapter = {
        id: 'player',
        speciesName: 'Charizard',
        stats: createRosterStats(leaderEntry),
        moves: [...leaderEntry.moves],
        heldItem: heldItem as string | null,
        megaForme: undefined as string | undefined,
        statuses: [],
        updateStatusIndicator: vi.fn(),
    };
    const manager = { getManifest: charizardManifest };
    let settle!: (answer: unknown) => void;
    // One shared request, as the loader's cache hands it to every caller.
    const pending = new Promise<unknown>(resolve => (settle = resolve));
    const swapVisual = vi.fn();
    const addMessage = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        playerAdapter: adapter,
        leaderEntry,
        leaderMega: undefined,
        currentPokemonId: '0006',
        player: { swapVisual },
        pokemonLoader: { loadPokemon: vi.fn(() => pending) },
        session: { isActive: () => false, selfId: 'me' },
        dungeonTurnStore: { addMessage },
        allyRoster: new Map(),
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        leaderDriver: () => ({ name: 'driver' }),
    }) as Record<string, unknown>;
    const lines = () => addMessage.mock.calls.map(call => call[0] as string);
    return { scene, adapter, manager, settle, swapVisual, lines };
}

/** Mega Evolves, and lets the turn's wait for the art run out. */
async function evolvePastTheHold(h: ReturnType<typeof slowMega>): Promise<void> {
    let done = false;
    const turn = (method('megaEvolveLeader').call(h.scene) as Promise<void>).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(BALANCE.megaSpriteHoldMs - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await turn;
}

describe('a Mega whose sprite is slow to download', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('the turn goes on after the hold: transformed, in the old art', async () => {
        const h = slowMega();
        await evolvePastTheHold(h);
        expect(h.adapter.megaForme).toBe('Mega-X');
        expect(h.adapter.stats.types).toEqual(['Fire', 'Dragon']);
        expect(h.lines()).toEqual(['dungeon.log.combat.mega-evolved']);
        expect(h.swapVisual).not.toHaveBeenCalled();
    });

    it('the Mega art is drawn once when it comes, and held for the next floor', async () => {
        const h = slowMega();
        await evolvePastTheHold(h);
        h.settle(h.manager);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.swapVisual).toHaveBeenCalledTimes(1);
        expect(h.scene['leaderManager']).toBe(h.manager);
        expect(h.lines()).toEqual(['dungeon.log.combat.mega-evolved']);
    });

    it('art in time is drawn in the turn, once, and leaves no timer behind', async () => {
        const h = slowMega();
        const turn = method('megaEvolveLeader').call(h.scene) as Promise<void>;
        h.settle(h.manager);
        await turn;
        expect(h.swapVisual).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('a Mega with no art of its own still says so when its manifest comes late', async () => {
        const h = slowMega('charizardite_y');
        await evolvePastTheHold(h);
        expect(h.lines()).toEqual(['dungeon.log.combat.mega-evolved']);
        h.settle(h.manager);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.lines()).toEqual(['dungeon.log.combat.mega-evolved', 'dungeon.log.combat.mega-no-art']);
    });

    it('a load that comes back empty leaves the old art, without a word', async () => {
        const h = slowMega('charizardite_y');
        await evolvePastTheHold(h);
        h.settle(undefined);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.swapVisual).not.toHaveBeenCalled();
        expect(h.lines()).toEqual(['dungeon.log.combat.mega-evolved']);
    });

    it('late art is dropped when another body leads by then (a leader switch, the stairs)', async () => {
        const h = slowMega('charizardite_y');
        await evolvePastTheHold(h);
        h.scene['playerAdapter'] = { ...h.adapter };
        h.settle(h.manager);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.swapVisual).not.toHaveBeenCalled();
        expect(h.lines()).toEqual(['dungeon.log.combat.mega-evolved']);
    });

    it('late art is dropped when the Mega has ended by then', async () => {
        const h = slowMega();
        await evolvePastTheHold(h);
        h.scene['leaderMega'] = undefined;
        h.settle(h.manager);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.swapVisual).not.toHaveBeenCalled();
    });
});
