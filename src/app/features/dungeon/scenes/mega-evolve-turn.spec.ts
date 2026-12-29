import { describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from './dungeon.scene';
import { createRosterStats } from '../lib/turn-system/entity-stats-factory';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import type { DungeonEntitySnapshot, EntityAction } from '../lib/turn-system/entity-types';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { getPMDSpecies, megaFormes } from '../../../shared/lib/pokemon-data';
import type { MegaForme } from '../../../shared/lib/pokemon-data';
import { logText } from '../../../../testing/log-text';

/**
 * "Mega evolution isnt working" (in-game report 2026-12-28, Treeshroud
 * Thicket B1F). It could not be reproduced: every Mega transforms.
 *
 * The other Mega specs start past the turn loop, at the scene's
 * `megaEvolveLeader`. This one starts where the menu's pick lands: the real
 * `TurnEngine` takes the `megaEvolve` action at the leader's prompt and runs
 * the scene's real transform, for every Mega in the dex. What it reads is
 * what the HUD reads: the snapshot the round leaves in the store.
 */
type Call = (...args: unknown[]) => unknown;
const megaEvolveLeader = (DungeonScene.prototype as unknown as Record<string, Call>)['megaEvolveLeader'];

function entryFor(mega: MegaForme): PmdRosterEntry {
    return {
        id: 'r1',
        species: mega.baseSpecies,
        dexNo: getPMDSpecies(mega.baseSpecies)!.num,
        level: 40,
        xp: 900,
        iq: 0,
        moves: [mega.viaMove ?? 'Tackle'],
        heldItem: mega.stoneId || null,
        partySlot: 0,
    } as PmdRosterEntry;
}

/** One round in which the leader picks Mega Evolve. `load` is the sprite's download. */
async function megaTurn(mega: MegaForme, load: () => Promise<unknown>) {
    const leaderEntry = entryFor(mega);
    const before = createRosterStats(leaderEntry);
    let turns = 0;
    let snapshot: DungeonEntitySnapshot[] = [];
    const lines: string[] = [];
    const store = {
        dungeonActive: () => turns < 1,
        turnNumber: () => turns,
        advanceTurn: () => { turns++; },
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: () => null,
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: (entities: DungeonEntitySnapshot[]) => { snapshot = entities; },
        setPhase: vi.fn(),
        addMessage: (line: Parameters<typeof logText>[0], params?: Parameters<typeof logText>[1]) => {
            lines.push(logText(line, params));
        },
    };
    const player = {
        id: 'player',
        speciesName: mega.baseSpecies,
        pokemonId: String(leaderEntry.dexNo).padStart(4, '0'),
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createRosterStats(leaderEntry),
        moves: [...leaderEntry.moves],
        heldItem: leaderEntry.heldItem ?? null,
        isPlayer: true,
        isAlly: false,
        statuses: [],
        updateStatusIndicator: vi.fn(),
        setConfusionRedirect: vi.fn(),
        waitForAction: () => Promise.resolve<EntityAction>({ type: 'megaEvolve' }),
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
    };
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        playerAdapter: player,
        leaderEntry,
        leaderMega: undefined,
        currentPokemonId: player.pokemonId,
        player: { swapVisual: vi.fn() },
        pokemonLoader: { loadPokemon: load },
        session: { isActive: () => false, selfId: 'me' },
        dungeonTurnStore: store,
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        leaderDriver: () => ({ name: 'driver' }),
    });
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => null } as never,
        player as never,
        {
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
        } as never,
    );
    // Pacing, not behavior.
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    // As `initTurnSystem` wires it.
    engine.onMegaEvolve = () => megaEvolveLeader.call(scene) as Promise<void>;
    await engine.run();
    return { before, leader: snapshot.find(entity => entity.isPlayer)!, lines, turns };
}

const attackTotal = (stats: { atk: number; def: number; spAtk: number; spDef: number; speed: number }): number =>
    stats.atk + stats.def + stats.spAtk + stats.spDef + stats.speed;

describe('Mega Evolve, from the leader\'s prompt to the HUD', () => {
    it.each(megaFormes().map(mega => [mega.displayName, mega] as const))('%s', async (name, mega) => {
        const { before, leader, lines, turns } = await megaTurn(mega, async () => ({ getManifest: () => null }));
        expect(turns).toBe(1);
        expect(leader.megaForme).toBe(mega.forme);
        expect(leader.stats.types).toEqual(mega.types);
        expect(leader.stats.ability).toBe(mega.ability);
        expect(attackTotal(leader.stats)).toBeGreaterThan(attackTotal(before));
        expect(lines.some(line => line.includes(name))).toBe(true);
    });

    it('a sprite that fails to download changes only the look: the turn ends and the leader is Mega', async () => {
        const mega = megaFormes().find(forme => forme.megaSpecies === 'Lucario-Mega')!;
        const { leader, turns } = await megaTurn(mega, () => Promise.reject(new Error('offline')));
        expect(turns).toBe(1);
        expect(leader.megaForme).toBe('Mega');
        expect(leader.stats.ability).toBe('Adaptability');
    });
});
