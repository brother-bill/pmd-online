import { describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from './dungeon.scene';
import { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { createEntityStats, createRosterStats } from '../lib/turn-system/entity-stats-factory';
import { carriedForme, statsAfterRebuild, type PartyCarry } from '../lib/turn-system/leader-switch';
import type { DungeonEntity, EntityStats } from '../lib/turn-system/entity-types';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';

/**
 * Relic Song switches Meloetta between Aria and Pirouette (player report,
 * Discord). The engine re-forms the body (`relic-song-forme.spec.ts` in
 * turn-system); this is the scene's half: the sprite redrawn in the forme's
 * art (Meloetta-Pirouette is SpriteCollab form 0001), the forme kept for the
 * run across a floor rebuild and a leader switch, and gone on a fresh run.
 * Modeled on `mega-evolve-shiny-sceptile.spec.ts`.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

function meloetta(overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'r-meloetta',
        species: 'Meloetta',
        dexNo: 648,
        level: 30,
        xp: 400,
        iq: 10,
        moves: ['Relic Song', 'Round'],
        heldItem: null,
        shiny: false,
        partySlot: 0,
        ...overrides,
    } as PmdRosterEntry;
}

interface LeaderStandIn {
    id: 'player';
    speciesName: string;
    pokemonId: string;
    position: { x: number; y: number };
    direction: 'right';
    stats: EntityStats;
    moves: string[];
    isPlayer: true;
    isAlly: false;
    heldItem: string | null;
    formeSpecies?: string;
    statuses: never[];
    updateStatusIndicator: ReturnType<typeof vi.fn>;
}

interface SceneState {
    leaderForme?: string;
    carryOver?: PartyCarry;
    allyCarry: Map<string, PartyCarry>;
}

/** The scene around a Meloetta leader, and a real engine whose `onFormeChanged` is the scene's. */
function leaderScene(leaderEntry: PmdRosterEntry, opts: { load?: () => Promise<unknown> } = {}) {
    const adapter: LeaderStandIn = {
        id: 'player',
        speciesName: leaderEntry.species,
        pokemonId: String(leaderEntry.dexNo).padStart(4, '0'),
        position: { x: 2, y: 2 },
        direction: 'right',
        stats: createRosterStats(leaderEntry),
        moves: [...leaderEntry.moves],
        isPlayer: true,
        isAlly: false,
        heldItem: null,
        statuses: [],
        updateStatusIndicator: vi.fn(),
    };
    const manager = { name: 'manager' };
    const loadPokemon = vi.fn(opts.load ?? (async () => manager));
    const swapVisual = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        playerAdapter: adapter,
        leaderEntry,
        leaderMega: undefined,
        leaderForme: undefined,
        carryOver: undefined,
        allyCarry: new Map<string, PartyCarry>(),
        allyRoster: new Map<string, PmdRosterEntry>(),
        currentPokemonId: adapter.pokemonId,
        player: { swapVisual },
        pokemonLoader: { loadPokemon },
        session: { isActive: () => false },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        leaderDriver: () => ({ name: 'driver' }),
    }) as DungeonScene;

    const grid = new EntityGrid();
    grid.add(adapter as unknown as DungeonEntity);
    const store = { inventory: () => [], addMessage: vi.fn(), syncEntities: vi.fn(), setPhase: vi.fn() };
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => null } as never, adapter as never, {} as never);
    engine.onFormeChanged = body => method('redrawBattleForme').call(scene, body);

    const state = scene as unknown as SceneState;
    /** Let the redraw's load resolve. */
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    return { scene, adapter, state, engine, loadPokemon, swapVisual, manager, settle, store };
}

describe('Relic Song in a dungeon: the scene follows the forme', () => {
    it("redraws the leader in Pirouette's art, and the body fights as Pirouette", async () => {
        const h = leaderScene(meloetta());
        const aria = { ...h.adapter.stats };

        expect(h.engine.changeForme(h.adapter as unknown as DungeonEntity, 'Meloetta-Pirouette')).toBe(true);
        await h.settle();

        // The body.
        expect(h.adapter.formeSpecies).toBe('Meloetta-Pirouette');
        expect(h.adapter.speciesName).toBe('Meloetta');
        expect(h.adapter.stats.types).toEqual(['Normal', 'Fighting']);
        expect(h.adapter.stats.atk).toBeGreaterThan(aria.atk);
        // The sprite: Meloetta's own id and name, in form 0001.
        expect(h.state.leaderForme).toBe('Meloetta-Pirouette');
        expect(h.loadPokemon).toHaveBeenCalledWith(
            h.scene,
            '0648',
            'Meloetta',
            expect.objectContaining({ form: '0001' }),
        );
        expect(h.swapVisual).toHaveBeenCalledTimes(1);
        // The status rig is rebuilt on the new sprite.
        expect(h.adapter.updateStatusIndicator).toHaveBeenCalled();
        expect(method('leaderSpriteVariant').call(h.scene)).toEqual({ form: '0001' });
    });

    it('back to Aria: the base art, and no forme kept', async () => {
        const h = leaderScene(meloetta());
        const start = { ...h.adapter.stats };
        h.engine.changeForme(h.adapter as unknown as DungeonEntity, 'Meloetta-Pirouette');
        await h.settle();
        h.engine.changeForme(h.adapter as unknown as DungeonEntity, 'Meloetta');
        await h.settle();

        expect(h.adapter.formeSpecies).toBeUndefined();
        expect(h.state.leaderForme).toBeUndefined();
        expect(h.adapter.stats.types).toEqual(start.types);
        expect(h.adapter.stats.atk).toBe(start.atk);
        expect(h.loadPokemon).toHaveBeenLastCalledWith(
            h.scene,
            '0648',
            'Meloetta',
            expect.not.objectContaining({ form: expect.anything() }),
        );
        expect(method('leaderSpriteVariant').call(h.scene)).toEqual({});
    });

    it('a shiny Meloetta keeps its shiny coat in Pirouette', async () => {
        const h = leaderScene(meloetta({ shiny: true }));
        h.engine.changeForme(h.adapter as unknown as DungeonEntity, 'Meloetta-Pirouette');
        await h.settle();
        expect(method('leaderSpriteVariant').call(h.scene)).toEqual({ shiny: true, form: '0001' });
    });

    it('with no Pirouette art to load, the old sprite stays and the body still changes', async () => {
        for (const load of [async () => undefined, async () => { throw new Error('cdn'); }]) {
            const h = leaderScene(meloetta(), { load });
            h.engine.changeForme(h.adapter as unknown as DungeonEntity, 'Meloetta-Pirouette');
            await h.settle();
            expect(h.swapVisual).not.toHaveBeenCalled();
            expect(h.adapter.stats.types).toEqual(['Normal', 'Fighting']);
            expect(h.state.leaderForme).toBe('Meloetta-Pirouette');
        }
    });

    it('carries to the next floor: the carry holds the forme, and the rebuilt leader is built and drawn in it', async () => {
        const h = leaderScene(meloetta());
        h.engine.changeForme(h.adapter as unknown as DungeonEntity, 'Meloetta-Pirouette');
        await h.settle();

        method('captureCarryOver').call(h.scene);

        const carry = h.state.carryOver!;
        expect(carry.formeSpecies).toBe('Meloetta-Pirouette');
        // The stats the next floor's body takes (`statsAfterRebuild`) are Pirouette's.
        expect(statsAfterRebuild(carry).types).toEqual(['Normal', 'Fighting']);
        // The next floor's build reads `resolveLeaderForme` for the body and
        // `leaderSpriteVariant` for the sprite; a floor advance keeps `leaderForme`.
        expect(method('resolveLeaderForme').call(h.scene)).toBe('Meloetta-Pirouette');
        expect(method('leaderSpriteVariant').call(h.scene)).toEqual({ form: '0001' });
    });

    it('a fresh scene visit starts in Aria', async () => {
        const h = leaderScene(meloetta());
        h.engine.changeForme(h.adapter as unknown as DungeonEntity, 'Meloetta-Pirouette');
        await h.settle();
        Object.assign(h.scene, { megaHintsShown: new Set() });

        method('onInit').call(h.scene);

        expect(h.state.leaderForme).toBeUndefined();
        expect(method('leaderSpriteVariant').call(h.scene)).toEqual({});
    });

    it('a forme that is not the leader own species is never built or drawn', () => {
        const h = leaderScene(meloetta({ species: 'Pikachu', dexNo: 25, moves: ['Relic Song'] }));
        h.state.leaderForme = 'Meloetta-Pirouette';
        expect(method('resolveLeaderForme').call(h.scene)).toBeUndefined();
        expect(method('leaderSpriteVariant').call(h.scene)).toEqual({});
    });

    it('the roster entry is never written: it stays the base species', async () => {
        const entry = meloetta();
        const h = leaderScene(entry);
        h.engine.changeForme(h.adapter as unknown as DungeonEntity, 'Meloetta-Pirouette');
        await h.settle();
        expect(entry.species).toBe('Meloetta');
        expect(spriteVariantFor(entry)).toEqual({});
    });

    describe('a party ally Meloetta', () => {
        function allyMeloetta(h: ReturnType<typeof leaderScene>) {
            const entry = meloetta({ id: 'r-ally', partySlot: 1, shiny: true });
            const swapVisual = vi.fn();
            const updateStatusIndicator = vi.fn();
            const ally = Object.assign(Object.create(EnemyEntity.prototype) as EnemyEntity, {
                id: 'r-ally',
                speciesName: 'Meloetta',
                pokemonId: '0648',
                position: { x: 1, y: 2 },
                direction: 'right',
                stats: createRosterStats(entry),
                moves: ['Relic Song'],
                isAlly: true,
                isShiny: true,
                statuses: [],
                swapVisual,
                updateStatusIndicator,
            });
            (h.scene as unknown as { allyRoster: Map<string, PmdRosterEntry> }).allyRoster.set(entry.id, entry);
            const grid = new EntityGrid();
            grid.add(ally);
            Object.assign(h.scene, { entityGrid: grid });
            return { entry, ally, swapVisual, updateStatusIndicator };
        }

        it('is redrawn in its own shiny coat, in Pirouette', async () => {
            const h = leaderScene(meloetta());
            const a = allyMeloetta(h);

            expect(h.engine.changeForme(a.ally, 'Meloetta-Pirouette')).toBe(true);
            await h.settle();

            expect(a.ally.formeSpecies).toBe('Meloetta-Pirouette');
            expect(a.ally.stats.types).toEqual(['Normal', 'Fighting']);
            expect(h.loadPokemon).toHaveBeenCalledWith(
                h.scene,
                '0648',
                'Meloetta',
                expect.objectContaining({ shiny: true, form: '0001' }),
            );
            expect(a.swapVisual).toHaveBeenCalledTimes(1);
            expect(a.updateStatusIndicator).toHaveBeenCalled();
            // The leader's forme is its own business.
            expect(h.state.leaderForme).toBeUndefined();
        });

        it("carries its forme in `allyCarry` to the next floor", async () => {
            const h = leaderScene(meloetta());
            const a = allyMeloetta(h);
            h.engine.changeForme(a.ally, 'Meloetta-Pirouette');
            await h.settle();

            method('captureCarryOver').call(h.scene);

            const carry = h.state.allyCarry.get('r-ally')!;
            expect(carry.formeSpecies).toBe('Meloetta-Pirouette');
            expect(carriedForme(a.entry, carry)).toBe('Meloetta-Pirouette');
            expect(statsAfterRebuild(carry).types).toEqual(['Normal', 'Fighting']);
        });

        it('a leader switch hands the promoted ally its own forme, and the old leader keeps its own', async () => {
            const h = leaderScene(meloetta());
            const a = allyMeloetta(h);
            h.engine.changeForme(a.ally, 'Meloetta-Pirouette');
            await h.settle();
            const switchHost = method('leaderSwitchHost').call(h.scene) as {
                captureParty(): void;
                repointCarry(id: string): boolean;
                promoteInRoster(id: string): Promise<void>;
            };
            Object.assign(h.scene, {
                saveService: { setLeader: vi.fn(async () => undefined), getLeader: vi.fn(async () => a.entry) },
                session: { isActive: () => false, reannounceIdentity: vi.fn(async () => undefined) },
                firstClearCap: undefined,
            });

            switchHost.captureParty();
            expect(switchHost.repointCarry('r-ally')).toBe(true);
            await switchHost.promoteInRoster('r-ally');

            // The promoted Pirouette leads in Pirouette…
            expect(h.state.leaderForme).toBe('Meloetta-Pirouette');
            expect(h.state.carryOver?.formeSpecies).toBe('Meloetta-Pirouette');
            // …and the old leader, in Aria, goes back to the party in Aria.
            expect(h.state.allyCarry.get('r-meloetta')?.formeSpecies).toBeUndefined();
        });
    });

    it('carriedForme keeps only a forme the member really has, and never its base', () => {
        expect(carriedForme({ species: 'Meloetta' }, { formeSpecies: 'Meloetta-Pirouette' })).toBe('Meloetta-Pirouette');
        expect(carriedForme({ species: 'Meloetta' }, { formeSpecies: 'Meloetta' })).toBeUndefined();
        expect(carriedForme({ species: 'Meloetta' }, {})).toBeUndefined();
        expect(carriedForme({ species: 'Eevee' }, { formeSpecies: 'Meloetta-Pirouette' })).toBeUndefined();
        expect(createEntityStats('Meloetta-Pirouette', 30).types).toEqual(['Normal', 'Fighting']);
    });
});
