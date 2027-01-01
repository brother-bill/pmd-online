import { afterEach, describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from './dungeon.scene';
import type { PmdPitPartyMember, PmdRosterEntry } from '../../../core/services/database/database.service';
import { portraitOf } from '../../../shared/lib/portraits/species-portrait';
import { FUSIONS, entryFormeSpecies, getPMDSpecies, moveInForme } from '../../../shared/lib/pokemon-data';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { inBodyForme, peerSpriteVariant, spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';
import { parseCombatSheet, parsePresence } from '../../multiplayer/lib/parse';
import { teachMoveFromTm } from '../lib/progression';
import { learnLevelUpMoves } from '../lib/progression/move-learn';
import { tutorStock } from '../lib/progression/pit-tutor';
import { seededCopyOf } from '../lib/seeded-run';
import { rosterStatusSubject } from '../lib/status/describe-status';
import { combatSheetOf } from '../lib/turn-system/combat-sheet';
import { createEntityStats, createRosterStats } from '../lib/turn-system/entity-stats-factory';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { carriedForme, townEntryForme, type PartyCarry } from '../lib/turn-system/leader-switch';
import { RemotePeerEntity, applyCombatSheet } from '../lib/turn-system/remote-peer-entity';
import { sealedForme } from '../lib/turn-system/sealed-fighter';
import { strikeSpeciesOf } from '../lib/turn-system/strike-inputs';

/**
 * A fused Pokémon (doc 113) in a dungeon and on every page that shows it: the
 * form's stats, types, ability, art and moves on the body, the plain moves
 * back in the save, and the plain Pokémon in the Daily Descent and in a spar
 * against another player.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call => (DungeonScene.prototype as unknown as Record<string, Call>)[name];

const DEX: Record<string, number> = { Kyurem: 646, Necrozma: 800 };
const SAVED: Record<string, string[]> = {
    Kyurem: ['Dragon Pulse', 'Scary Face', 'Glaciate', 'Slash'],
    Necrozma: ['Photon Geyser', 'Slash'],
};

function plain(species = 'Kyurem', overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'base', species, dexNo: DEX[species], level: 60, xp: 0, iq: 0, moves: [...SAVED[species]], heldItem: null,
        partySlot: 0, isBossRecruit: true, recruitedAt: '2026-12-01T00:00:00.000Z', ...overrides,
    };
}
const fused = (partner: string, species = 'Kyurem', overrides: Partial<PmdRosterEntry> = {}) =>
    plain(species, { fusedWith: { id: 'partner', species: partner }, ...overrides });
const BLACK = fused('Zekrom');
const ROWS = FUSIONS.map(row => [row.forme, row] as const);

afterEach(() => vi.restoreAllMocks());

/** The real `readVisitLeader`, with no boss floor to begin. */
async function readLeader(scene: { sceneVisit: object }): Promise<void> {
    vi.spyOn(DungeonScene.prototype as unknown as { bossFloor: unknown }, 'bossFloor', 'get').mockReturnValue({ beginRun: vi.fn() });
    await method('readVisitLeader').call(scene, scene.sceneVisit);
}

/** Who leads this visit. */
async function lead(entry: PmdRosterEntry, run: Record<string, unknown> = {}) {
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        sceneVisit: {}, resolveFirstClearCap: async () => null, pitResumeParty: null,
        run: { isPit: () => false, isSeeded: () => false, isDojo: () => false, dojoLevelCap: () => null, sparring: () => null, ...run },
        saveService: { getLeader: async () => entry, getRoster: async () => [entry] },
        session: {}, rosterIdentity: { currentId: (id: string) => id },
    }) as { sceneVisit: object; leaderEntry?: PmdRosterEntry; leaderForme?: string };
    await readLeader(scene);
    return { entry: scene.leaderEntry!, forme: scene.leaderForme };
}

/** A party ally's body, by the real `spawnAllyEntity` (the `meloetta-entry-forme.spec.ts` way). */
async function ally(entry: PmdRosterEntry) {
    vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories').mockReturnValue([]);
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({ sprite: {}, shadow: {} } as never);
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
    const loadPokemon = vi.fn(async () => ({}));
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        entityGrid: new EntityGrid(), allyCarry: new Map<string, PartyCarry>(), allyRoster: new Map(),
        pokemonLoader: { loadPokemon }, appearance: { getLook: async () => ({ ids: [], fit: {} }) },
        session: { isActive: () => false }, dungeonTurnStore: { addMessage: vi.fn() },
        playerAdapter: { id: 'player', stats: createEntityStats('Pikachu', 20), moves: ['Thunder Shock'] },
    }) as { entityGrid: EntityGrid };
    await method('spawnAllyEntity').call(scene, entry, { x: 1, y: 1 });
    return { scene, body: scene.entityGrid.getAllAllies()[0] as EnemyEntity, loadPokemon };
}

describe.each(ROWS)('%s', (forme, row) => {
    const entry = fused(row.partner, row.base);
    const read = SAVED[row.base].map(move => moveInForme(move, forme));

    it('leads in the form, with its form’s moves', async () => {
        const led = await lead(entry);
        expect(led.forme).toBe(forme);
        expect(led.entry.moves).toEqual(read);
        expect(led.entry.moves).not.toEqual(SAVED[row.base]);
        // The save's own document is not touched.
        expect(entry.moves).toEqual(SAVED[row.base]);
    });

    it('walks in as a partner with the form’s numbers, art and moves', async () => {
        const { body, loadPokemon } = await ally({ ...entry, partySlot: 1 });
        const numbers = createEntityStats(forme, 60);
        expect(body.formeSpecies).toBe(forme);
        expect(body.speciesName).toBe(row.base);
        expect(body.stats).toMatchObject({ types: numbers.types, ability: numbers.ability, atk: numbers.atk, spAtk: numbers.spAtk });
        // The damage roll types it by the form (doc 113 §2).
        expect(strikeSpeciesOf(body)).toBe(forme);
        expect(body.moves).toEqual(read);
        expect(loadPokemon).toHaveBeenCalledWith(
            expect.anything(), String(DEX[row.base]).padStart(4, '0'), row.base,
            expect.objectContaining({ form: spriteVariantFor(entry).form }),
        );
    });

    it('every reader gives one answer: town, portrait, status page, dungeon entry, teammates (trap 2)', () => {
        expect(entryFormeSpecies(entry)).toBe(forme);
        expect(townEntryForme(entry)).toBe(forme);
        expect(portraitOf(entry).species).toBe(forme);
        const { stats } = rosterStatusSubject(entry);
        expect(stats.types).toEqual([...getPMDSpecies(forme)!.types]);
        expect(stats.ability).toBe(createEntityStats(forme, 60).ability);
        const coat = spriteVariantFor(entry, 'held-stone');
        expect(coat.form).toMatch(/^000[12]$/);
        expect(spriteVariantFor(inBodyForme(entry, forme))).toEqual(spriteVariantFor(entry));
        // A body that is in no form is drawn in none, whatever its entry says.
        expect(spriteVariantFor(inBodyForme(entry, undefined))).toEqual({});
        // A teammate: presence `tf` in town, `fm` in a dungeon.
        const peer = { name: 'Team', species: row.base, badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0 };
        const suffix = forme.slice(row.base.length + 1);
        expect(peerSpriteVariant(parsePresence({ ...peer, tf: suffix })!, 'town')).toEqual(coat);
        expect(peerSpriteVariant(parsePresence({ ...peer, fm: forme })!, 'dungeon')).toEqual(coat);
    });

    it('rides the stairs, and a teammate’s copy is the same body', async () => {
        const { body } = await ally({ ...entry, partySlot: 1 });
        expect(carriedForme({ species: row.base }, { formeSpecies: body.formeSpecies })).toBe(forme);
        const sheet = parseCombatSheet(JSON.parse(JSON.stringify(combatSheetOf(body as unknown as DungeonEntity))))!;
        const mirror = new RemotePeerEntity('peer', row.base, 60, { x: 0, y: 0 });
        applyCombatSheet(mirror, sheet);
        expect(mirror.formeSpecies).toBe(forme);
        expect(mirror.stats).toMatchObject({ types: body.stats.types, ability: body.stats.ability, maxHp: body.stats.maxHp });
    });
});

describe('what a fused body learns', () => {
    const body = (moves: string[], level: number, formeSpecies?: string) => ({
        id: 'player', speciesName: 'Kyurem', moves, stats: createEntityStats('Kyurem', level), isPlayer: true, ...(formeSpecies ? { formeSpecies } : {}),
    }) as unknown as DungeonEntity;
    const deps = () => ({ addMessage: vi.fn(), promptMoveReplace: vi.fn(async () => null) });

    it('by level is its form’s, and one it has is not offered twice', async () => {
        const black = body(['Slash'], 47, 'Kyurem-Black');
        await learnLevelUpMoves(black, 47, 80, deps());
        expect(black.moves).toContain('Fusion Bolt');
        expect(black.moves).not.toContain('Scary Face');

        const has = body(['Fusion Bolt'], 47, 'Kyurem-Black');
        const asked = deps();
        await learnLevelUpMoves(has, 47, 48, asked);
        expect(has.moves).toEqual(['Fusion Bolt']);
        expect(asked.addMessage).not.toHaveBeenCalled();
    });

    it('from a disc is asked by the disc’s name and learned under the form’s', async () => {
        const learner = { speciesName: 'Kyurem', moves: ['Slash'], formeSpecies: 'Kyurem-White' };
        expect(await teachMoveFromTm(learner, 'Scary Face', async () => null)).toEqual({ kind: 'learned', moves: ['Slash', 'Fusion Flare'], forgot: null });
        expect(await teachMoveFromTm({ ...learner, moves: ['Fusion Flare'] }, 'Scary Face', async () => null)).toEqual({ kind: 'knows' });
    });

    it('at the Pit’s counter is listed once, as the form has it, and marked when known', async () => {
        const stock = await tutorStock(body(['Fusion Bolt'], 80, 'Kyurem-Black'));
        expect(stock.find(row => row.move === 'Fusion Bolt')?.known).toBe(true);
        expect(stock.some(row => row.move === 'Scary Face' || row.move === 'Glaciate')).toBe(false);
    });
});

describe('what goes back to the save', () => {
    it('a parked Pit run keeps the plain names, and its resume reads them as the form’s again', async () => {
        const run = { isPit: () => true };
        const { entry } = await lead(BLACK, run);
        // A level-5 copy: whatever it knows, in its form's words.
        const moves = ['Fusion Bolt', 'Freeze Shock'];
        const parked = method('snapshotPitParty').call({
            leaderEntry: entry, playerAdapter: { stats: createEntityStats('Kyurem', 9), moves, heldItem: null },
            turnEngine: { getMoveLinks: () => [true] }, entityGrid: { getAllAllies: () => [] }, allyRoster: new Map(),
        }) as PmdPitPartyMember[];
        expect(parked[0].moves).toEqual(['Scary Face', 'Glaciate']);

        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            sceneVisit: {}, resolveFirstClearCap: async () => null, pitResumeParty: parked,
            run: { isPit: () => true, isSeeded: () => false, isDojo: () => false },
            saveService: { getLeader: async () => BLACK, getRoster: async () => [BLACK] },
            session: {}, rosterIdentity: { currentId: (id: string) => id },
        }) as { sceneVisit: object; leaderEntry?: PmdRosterEntry; leaderForme?: string };
        await readLeader(scene);
        expect(scene.leaderEntry).toMatchObject({ level: 9, moves, moveLinks: [true] });
        expect(scene.leaderForme).toBe('Kyurem-Black');
    });
});

describe('where the two fight apart', () => {
    it('the Daily Descent’s copy of a fused Kyurem equals a plain one’s (trap 3)', async () => {
        const moveset = async (): Promise<string[]> => ['Scary Face', 'Slash'];
        const copy = await seededCopyOf(BLACK, moveset);
        expect(copy).toEqual(await seededCopyOf(plain(), moveset));
        expect('fusedWith' in copy).toBe(false);
        const parked = { rosterId: 'base', species: 'Kyurem', dexNo: 646, level: 12, xp: 30, moves: ['Slash'] };
        expect(await seededCopyOf(BLACK, moveset, parked)).toEqual(await seededCopyOf(plain(), moveset, parked));
        expect(townEntryForme(copy)).toBeUndefined();
        expect(createRosterStats(copy)).toEqual(createRosterStats(await seededCopyOf(plain(), moveset)));
    });

    it('a spar against another player: plain on our own side, as the other side refuses the form', async () => {
        const spar = await lead(BLACK, { isDojo: () => true, sparring: () => ({}) });
        const alone = await lead(plain(), { isDojo: () => true, sparring: () => ({}) });
        expect(spar).toEqual(alone);
        expect(spar.forme).toBeUndefined();
        const sealed = { species: 'Kyurem', dexNo: 646, mirror: { level: 60, xp: 0, iq: 0, moves: SAVED['Kyurem'], heldItem: null, statBoosts: {} } };
        expect(sealedForme(sealed as never, 'Kyurem-Black')).toBe('');
    });

    it('a solo dojo bout keeps the form, as a Primal does', async () => {
        expect((await lead(BLACK, { isDojo: () => true })).forme).toBe('Kyurem-Black');
    });
});
