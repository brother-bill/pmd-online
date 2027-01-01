import { describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from './dungeon.scene';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { createEntityStats, createRosterStats } from '../lib/turn-system/entity-stats-factory';
import { carriedForme, townEntryForme } from '../lib/turn-system/leader-switch';
import { combatSheetOf } from '../lib/turn-system/combat-sheet';
import { applyCombatSheet, RemotePeerEntity } from '../lib/turn-system/remote-peer-entity';
import type { DungeonEntity, EntityStats } from '../lib/turn-system/entity-types';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { parseCombatSheet } from '../../multiplayer/lib/parse';
import { HELD_FORMES, formeFormVariant } from '../../../shared/lib/pokemon-data';
import { spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';

/**
 * Origin Dialga, Palkia and Giratina (doc 109 §2), and Ogerpon in each of her
 * masks (§11): in the forme for as long
 * as they hold their own item, leader and partner alike, with no turn and no
 * menu. The scene's own `followHeldItem` (what its `ITEM_GIVEN` and
 * `ITEM_TAKEN` handlers call) over a real engine.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call => (DungeonScene.prototype as unknown as Record<string, Call>)[name];

const DEX = { Dialga: 483, Palkia: 484, Giratina: 487, Ogerpon: 1017, Zacian: 888, Zamazenta: 889 } as const;
const ROWS = HELD_FORMES.filter(row => row.how === 'held');

function entry(species: string, heldItem: string | null, id = 'r1'): PmdRosterEntry {
    return {
        id, species, dexNo: DEX[species as keyof typeof DEX], level: 50, xp: 0, iq: 0,
        moves: ['Dragon Claw'], heldItem, partySlot: 0,
    } as PmdRosterEntry;
}

interface Body {
    id: string;
    speciesName: string;
    pokemonId: string;
    position: { x: number; y: number };
    direction: 'right';
    stats: EntityStats;
    moves: string[];
    isPlayer: boolean;
    isAlly: boolean;
    heldItem: string | null;
    formeSpecies?: string;
    statuses: never[];
    updateStatusIndicator: ReturnType<typeof vi.fn>;
}

function body(id: string, from: PmdRosterEntry, x: number): Body {
    const forme = townEntryForme(from);
    return {
        id, speciesName: from.species, pokemonId: String(from.dexNo).padStart(4, '0'),
        position: { x, y: 2 }, direction: 'right',
        stats: createRosterStats(from, forme), moves: [...from.moves],
        isPlayer: id === 'player', isAlly: id !== 'player',
        heldItem: from.heldItem ?? null, ...(forme ? { formeSpecies: forme } : {}),
        statuses: [], updateStatusIndicator: vi.fn(),
    };
}

function floor(leaderEntry: PmdRosterEntry, allyEntry?: PmdRosterEntry) {
    const leader = body('player', leaderEntry, 2);
    const ally = allyEntry && body('ally-1', allyEntry, 3);
    const grid = new EntityGrid();
    grid.add(leader as unknown as DungeonEntity);
    if (ally) grid.add(ally as unknown as DungeonEntity);
    const addMessage = vi.fn();
    const submitIntent = vi.fn();
    const loadPokemon = vi.fn(async () => ({ name: 'manager' }));
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        playerAdapter: leader, leaderEntry, leaderMega: undefined, leaderForme: leader.formeSpecies,
        allyRoster: new Map(allyEntry ? [['ally-1', allyEntry]] : []), entityGrid: grid,
        currentPokemonId: leader.pokemonId, player: { swapVisual: vi.fn() }, pokemonLoader: { loadPokemon },
        session: { isActive: () => true }, floorSync: { submitIntent }, partyPresenceController: { publishSoon: vi.fn() },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        leaderDriver: () => ({}),
    }) as DungeonScene;
    const store = { inventory: () => [], addMessage, syncEntities: vi.fn(), setPhase: vi.fn() };
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => null } as never, leader as never, {} as never);
    engine.onFormeChanged = changed => method('redrawBattleForme').call(scene, changed);
    Object.assign(scene, { turnEngine: engine });
    /** A hand changed: the item is in it (or not), then the scene's handler. */
    const hold = (who: Body, itemKey: string | null) => {
        who.heldItem = itemKey;
        method('followHeldItem').call(scene, who.id);
    };
    const lines = () => addMessage.mock.calls.map(([line]) => (typeof line === 'string' ? line : (line as { key: string }).key));
    return { scene, engine, leader, ally: ally as Body, hold, lines, submitIntent, loadPokemon };
}

describe.each(ROWS.map(row => [row.forme, row] as const))('%s', (_forme, row) => {
    const species = row.species;
    it('enters a dungeon in the forme when it holds its item, with the dex’s numbers and ability', () => {
        const holder = floor(entry(species, row.itemId)).leader;
        const origin = createEntityStats(row.forme, 50);
        expect(holder.formeSpecies).toBe(row.forme);
        expect(holder.stats).toMatchObject({
            atk: origin.atk, def: origin.def, spAtk: origin.spAtk, spDef: origin.spDef, maxHp: origin.maxHp,
            types: origin.types, ability: origin.ability,
        });
        expect(floor(entry(species, 'power_band')).leader.formeSpecies).toBeUndefined();
    });

    it('changes as the item comes to its hands and goes, for no turn, and says so', () => {
        const f = floor(entry(species, null));
        const before = structuredClone(f.leader.stats);
        f.hold(f.leader, row.itemId);
        expect(f.leader.formeSpecies).toBe(row.forme);
        expect(f.leader.stats.ability).toBe(createEntityStats(row.forme, 50).ability);
        expect(f.submitIntent).toHaveBeenLastCalledWith({ kind: 'peerCue', cue: 'formeChange', forme: row.forme });
        f.hold(f.leader, null);
        expect(f.leader.formeSpecies).toBeUndefined();
        expect(f.leader.stats).toEqual(before);
        expect(f.lines()).toEqual(row.mask
            ? ['dungeon.log.combat.mask-on', 'dungeon.log.combat.mask-off']
            : ['dungeon.log.combat.forme-changed', 'dungeon.log.combat.forme-changed']);
        // Nothing more to change: no line, no cue.
        f.hold(f.leader, 'power_band');
        expect(f.lines()).toHaveLength(2);
    });

    it('a partner changes too, and draws the forme’s art', async () => {
        const f = floor(entry('Dialga', null), entry(species, null, 'r2'));
        f.hold(f.ally, row.itemId);
        expect(f.ally.formeSpecies).toBe(row.forme);
        expect(f.leader.formeSpecies).toBeUndefined();
        expect(spriteVariantFor(entry(species, row.itemId))).toMatchObject({ form: formeFormVariant(row.forme)! });
    });

    it('rides the stairs and a leader switch with its member, and a teammate’s copy is the same body', () => {
        const f = floor(entry(species, row.itemId));
        expect(carriedForme({ species }, { formeSpecies: f.leader.formeSpecies })).toBe(row.forme);
        const sheet = parseCombatSheet(JSON.parse(JSON.stringify(combatSheetOf(f.leader as unknown as DungeonEntity))))!;
        const mirror = new RemotePeerEntity('peer', species, 50, { x: 0, y: 0 });
        applyCombatSheet(mirror, sheet);
        expect(mirror.formeSpecies).toBe(row.forme);
        expect(mirror.stats).toMatchObject({
            maxHp: f.leader.stats.maxHp, types: f.leader.stats.types, ability: f.leader.stats.ability,
        });
    });

    it('another’s item does nothing for it', () => {
        const other = ROWS.find(r => r.species !== species)!;
        const f = floor(entry(species, other.itemId));
        expect(f.leader.formeSpecies).toBeUndefined();
        f.hold(f.leader, other.itemId);
        expect(f.lines()).toEqual([]);
    });
});

it('one mask for another changes her at once, with nothing of the first left', () => {
    const f = floor(entry('Ogerpon', 'wellspring_mask'));
    for (const row of ROWS.filter(held => held.mask)) {
        f.hold(f.leader, row.itemId);
        expect(f.leader.formeSpecies).toBe(row.forme);
        const masked = createEntityStats(row.forme, 50);
        expect(f.leader.stats).toMatchObject({ types: masked.types, ability: masked.ability, maxHp: masked.maxHp, atk: masked.atk });
    }
    f.hold(f.leader, null);
    const plain = createEntityStats('Ogerpon', 50);
    expect(f.leader.stats).toMatchObject({ types: ['Grass'], ability: 'Defiant', maxHp: plain.maxHp, atk: plain.atk });
});

it('a Pokémon stored as its forme is always in it and changes with nothing', () => {
    const stored = { species: 'Giratina-Origin', moves: [], heldItem: 'griseous_core' };
    expect(townEntryForme(stored)).toBeUndefined();
    expect(townEntryForme({ ...stored, heldItem: null })).toBeUndefined();
});
