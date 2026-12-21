import { describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from './dungeon.scene';
import { createRosterStats } from '../lib/turn-system/entity-stats-factory';
import type { EntityStats } from '../lib/turn-system/entity-types';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import type { PokemonManifest } from '../../../shared/types/sprite-manifest';
import SETS from '../../../../testing/fixtures/sprite-sets.json';
import type { SpriteSets } from '../../../../testing/sprite-sets';

/**
 * #7348 (in-game report, es: "when you Mega Evolve Charizard Y, its look
 * doesn't change"). The CDN has no Mega Charizard Y sprite, so the leader
 * keeps the base Charizard on purpose (`pickSpriteVariant`), and the log
 * now says so once, after the `mega-evolved` line (owner, 2026-12-20,
 * option B): `dungeon.log.combat.mega-no-art`.
 *
 * Said only off a manifest in hand: a load that threw, came back empty or
 * carries no manifest is a network fault, never "no sprite yet". A peer's
 * `megaEvolve` cue never says it either.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

const sets = SETS as SpriteSets;

/** A fixture row (`emit:sprite-sets`) as the manifest the loader hands back. */
function manifestOf(spriteId: string): PokemonManifest {
    const entry = sets.sprites[spriteId];
    const variants: PokemonManifest['variants'] = {};
    for (const [key, name] of Object.entries(entry.variants)) {
        variants[key] = { animations: {}, metadata: { id: key, name, path: key } };
    }
    return { id: spriteId, name: spriteId, default_variant: entry.default, variants };
}

function charizard(heldItem: string, overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'r-charizard',
        species: 'Charizard',
        dexNo: 6,
        level: 40,
        xp: 900,
        iq: 20,
        moves: ['Flamethrower', 'Air Slash'],
        heldItem,
        partySlot: 0,
        ...overrides,
    } as PmdRosterEntry;
}

function sceptile(): PmdRosterEntry {
    return {
        id: 'r-sceptile',
        species: 'Sceptile',
        dexNo: 254,
        level: 40,
        xp: 900,
        iq: 20,
        moves: ['Leaf Blade'],
        heldItem: 'sceptilite',
        shiny: true,
        partySlot: 0,
    } as PmdRosterEntry;
}

interface LeaderStandIn {
    id: 'player';
    speciesName: string;
    nickname?: string;
    stats: EntityStats;
    moves: string[];
    heldItem: string | null;
    megaForme?: string;
    statuses: never[];
    updateStatusIndicator: ReturnType<typeof vi.fn>;
}

function leaderScene(leaderEntry: PmdRosterEntry, load: () => Promise<unknown>) {
    const adapter: LeaderStandIn = {
        id: 'player',
        speciesName: leaderEntry.species,
        stats: createRosterStats(leaderEntry),
        moves: [...leaderEntry.moves],
        heldItem: leaderEntry.heldItem ?? null,
        statuses: [],
        updateStatusIndicator: vi.fn(),
    };
    const addMessage = vi.fn();
    const loadPokemon = vi.fn(load);
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        playerAdapter: adapter,
        leaderEntry,
        leaderMega: undefined,
        currentPokemonId: String(leaderEntry.dexNo).padStart(4, '0'),
        player: { swapVisual: vi.fn() },
        pokemonLoader: { loadPokemon },
        session: { isActive: () => false, selfId: 'me' },
        floorSync: { submitIntent: vi.fn() },
        dungeonTurnStore: { addMessage },
        leaderDriver: () => ({ name: 'driver' }),
    }) as DungeonScene;
    return { scene, adapter, addMessage, loadPokemon };
}

const managerWith = (manifest: PokemonManifest | null) => async () => ({ getManifest: () => manifest });
const keys = (addMessage: ReturnType<typeof vi.fn>) => addMessage.mock.calls.map(call => call[0] as string);

describe('the log says when a Mega has no sprite of its own (#7348)', () => {
    it('a Charizard holding Charizardite Y keeps Charizard\'s look, and the log says why', async () => {
        const h = leaderScene(charizard('charizardite_y'), managerWith(manifestOf('0006')));
        await method('megaEvolveLeader').call(h.scene);

        expect(h.adapter.megaForme).toBe('Mega-Y');
        expect(h.loadPokemon).toHaveBeenCalledWith(h.scene, '0006', 'Charizard', expect.objectContaining({ mega: 'Mega-Y' }));
        expect(h.addMessage.mock.calls).toEqual([
            ['dungeon.log.combat.mega-evolved', { name: 'Charizard', forme: 'Mega Charizard Y' }],
            ['dungeon.log.combat.mega-no-art', { name: 'Charizard', forme: 'Mega Charizard Y', species: 'Charizard' }],
        ]);
    });

    it('names the nickname as the Pokémon and the base species as the look', async () => {
        const h = leaderScene(charizard('charizardite_y'), managerWith(manifestOf('0006')));
        h.adapter.nickname = 'Blaze';
        await method('megaEvolveLeader').call(h.scene);
        expect(h.addMessage).toHaveBeenLastCalledWith('dungeon.log.combat.mega-no-art', {
            name: 'Blaze',
            forme: 'Mega Charizard Y',
            species: 'Charizard',
        });
    });

    it('a Charizard holding Charizardite X draws Mega X: no line', async () => {
        const h = leaderScene(charizard('charizardite_x'), managerWith(manifestOf('0006')));
        await method('megaEvolveLeader').call(h.scene);
        expect(h.adapter.megaForme).toBe('Mega-X');
        expect(keys(h.addMessage)).toEqual(['dungeon.log.combat.mega-evolved']);
    });

    it('a load that throws, finds nothing, or has no manifest says nothing about art', async () => {
        const loads: (() => Promise<unknown>)[] = [
            async () => { throw new Error('cdn'); },
            async () => undefined,
            managerWith(null),
        ];
        for (const load of loads) {
            const h = leaderScene(charizard('charizardite_y'), load);
            await method('megaEvolveLeader').call(h.scene);
            // The stats still transform; only the art is unknown.
            expect(h.adapter.megaForme).toBe('Mega-Y');
            expect(keys(h.addMessage)).toEqual(['dungeon.log.combat.mega-evolved']);
        }
    });

    it('a shiny Mega Sceptile wears its shiny Mega: no line', async () => {
        const h = leaderScene(sceptile(), managerWith(manifestOf('0254')));
        await method('megaEvolveLeader').call(h.scene);
        expect(h.adapter.megaForme).toBe('Mega');
        expect(h.loadPokemon).toHaveBeenCalledWith(h.scene, '0254', 'Sceptile', expect.objectContaining({ shiny: true, mega: 'Mega' }));
        expect(keys(h.addMessage)).toEqual(['dungeon.log.combat.mega-evolved']);
    });

    it('a teammate\'s megaEvolve cue prints its mega-evolved line and never the art line', () => {
        const addMessage = vi.fn();
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            session: { selfId: 'me' },
            partyPresenceController: { ghosts: new Map() },
            dungeonTurnStore: { addMessage },
            playGhostPose: vi.fn(),
            peerName: () => 'Ally',
            peerMirrors: new Map(),
        }) as DungeonScene;
        method('renderPeerCue').call(scene, { kind: 'peerCue', peerId: 'peer-1', cue: 'megaEvolve', forme: 'Mega Charizard Y' });
        expect(addMessage.mock.calls).toEqual([
            ['dungeon.log.combat.mega-evolved', { name: 'Ally', forme: 'Mega Charizard Y' }],
        ]);
    });
});
