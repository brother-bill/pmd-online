import { describe, expect, it, vi } from 'vitest';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`).
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from './dungeon.scene';
import type { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats, createRosterStats, reformStats } from '../lib/turn-system/entity-stats-factory';
import type { EntityStats } from '../lib/turn-system/entity-types';
import type { PartyCarry } from '../lib/turn-system/leader-switch';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { getPMDSpecies, megaFormeByName, unlockedIqSkills } from '../../../shared/lib/pokemon-data';
import type { MegaForme } from '../../../shared/lib/pokemon-data';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';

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
        leaderMega: undefined,
        allyRoster: new Map(),
        currentPokemonId: String(leaderEntry.dexNo).padStart(4, '0'),
        player: { swapVisual },
        pokemonLoader: { loadPokemon },
        session: { isActive: () => false },
        dungeonTurnStore: { addMessage },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        // The new driver is not under test here; the walker's swap is.
        leaderDriver: () => ({ name: 'driver' }),
    }) as DungeonScene;
    const state = scene as unknown as { leaderMega?: MegaForme; leaderEntry: PmdRosterEntry };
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
        expect(h.state.leaderMega).toBeUndefined();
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
        expect(h.state.leaderMega?.megaSpecies).toBe('Rayquaza-Mega');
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

/**
 * The Discord pass dec7 reports (owner, 2026-12-06: fix the bugs only):
 * "Mega Evolving sets IQ to 0 and removes IQ passives for the floor",
 * "Charizardite Y draws Mega X", the stats of a Mega Blastoise, "Lucarionite
 * doesnt work" and "tried to mega evolve Gyarados ... stats don't grow". Each
 * species through the real `megaEvolveLeader`, from a body that earned IQ,
 * vitamins and XP.
 */
describe('the leader Mega Evolves into its own forme, keeping its IQ (dec7 reports)', () => {
    const CASES = [
        { species: 'Lucario', dexNo: 448, stone: 'lucarionite', mega: 'Lucario-Mega', forme: 'Mega' },
        { species: 'Gyarados', dexNo: 130, stone: 'gyaradosite', mega: 'Gyarados-Mega', forme: 'Mega' },
        { species: 'Blastoise', dexNo: 9, stone: 'blastoisinite', mega: 'Blastoise-Mega', forme: 'Mega' },
        { species: 'Charizard', dexNo: 6, stone: 'charizardite_y', mega: 'Charizard-Mega-Y', forme: 'Mega-Y' },
    ] as const;
    const STATS = [
        ['atk', 'atk'],
        ['def', 'def'],
        ['spAtk', 'spa'],
        ['spDef', 'spd'],
        ['speed', 'spe'],
    ] as const;

    it.each(CASES)('$species holding $stone', async ({ species, dexNo, stone, mega, forme }) => {
        const h = leaderScene(entry({ species, dexNo, heldItem: stone, iq: 300, moves: ['Tackle'] }));
        const before = structuredClone(h.adapter.stats);
        const skills = unlockedIqSkills(before.iq!, before.iqGroup!).map(skill => skill.name);
        expect(skills.length).toBeGreaterThan(0);

        await method('megaEvolveLeader').call(h.scene);

        expect(h.adapter.megaForme).toBe(forme);
        expect(h.state.leaderMega?.megaSpecies).toBe(mega);
        // The Mega's own base stats: each stat moves by the dex's share.
        const dexBase = getPMDSpecies(species)!.baseStats;
        const dexMega = getPMDSpecies(mega)!.baseStats;
        for (const [key, dexKey] of STATS) {
            const share = createEntityStats(mega, 30)[key] - createEntityStats(species, 30)[key];
            expect(h.adapter.stats[key] - before[key], key).toBe(share);
            if (dexMega[dexKey] > dexBase[dexKey]) expect(h.adapter.stats[key], key).toBeGreaterThan(before[key]);
        }
        expect(h.adapter.stats.types).toEqual(getPMDSpecies(mega)!.types);
        // IQ, its group and every passive it unlocks come through the change.
        expect(h.adapter.stats.iq).toBe(300);
        expect(h.adapter.stats.iqGroup).toBe(before.iqGroup);
        expect(unlockedIqSkills(h.adapter.stats.iq!, h.adapter.stats.iqGroup!).map(skill => skill.name)).toEqual(skills);
        // The sprite is asked for in this forme, never another letter's.
        expect(h.loadPokemon).toHaveBeenCalledWith(
            h.scene,
            String(dexNo).padStart(4, '0'),
            species,
            expect.objectContaining({ mega: forme }),
        );
        expect(h.addMessage).toHaveBeenLastCalledWith('dungeon.log.combat.mega-evolved', {
            name: species,
            forme: megaFormeByName(species, forme)!.displayName,
        });
    });
});

/**
 * A Mega stays on its member for the expedition (owner, 2026-12-20,
 * replacing 2026-12-04's "only the leader is ever Mega"): the Mega Evolve
 * action is the leader's, but a member that Mega Evolved while it led is
 * still Mega as an ally, and a Mega ally leads as a Mega. A partner that
 * never led stays base whatever it holds. The whole journey, switch by
 * switch, is `mega-leader-switch.spec.ts`; these are the pieces.
 */
describe('a party ally is Mega only when it Mega Evolved while it led (owner, 2026-12-20)', () => {
    /** A stand-in scene that runs the real `spawnAllyEntity` (as `item-lifecycle-claims.spec.ts`). */
    function allyScene() {
        vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories').mockReturnValue([]);
        vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({ sprite: {}, shadow: {} } as never);
        vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
        const loadPokemon = vi.fn(async () => ({}));
        const addMessage = vi.fn();
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            entityGrid: new EntityGrid(),
            allyCarry: new Map<string, PartyCarry>(),
            allyRoster: new Map(),
            pokemonLoader: { loadPokemon },
            appearance: { getLook: async () => ({ ids: [], fit: {} }) },
            session: { isActive: () => false },
            playerAdapter: { id: 'player', stats: createEntityStats('Pikachu', 20), moves: ['Thunder Shock'] },
            dungeonTurnStore: { addMessage },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        }) as unknown as { entityGrid: EntityGrid; allyCarry: Map<string, PartyCarry> };
        return { scene, loadPokemon, addMessage };
    }

    const allyEntry = () => entry({ id: 'ally-1', partySlot: 1 });
    const MEGA_X = () => megaFormeByName('Charizard', 'Mega-X')!;

    /** The demoted Mega leader's carry, as `repointPartyCarry` hands it over. */
    function megaCarry(rosterEntry: PmdRosterEntry): PartyCarry {
        const base = createRosterStats(rosterEntry);
        return {
            stats: reformStats(base, 'Charizard', MEGA_X().megaSpecies),
            moves: ['Ember'],
            megaForme: 'Mega-X',
        };
    }

    it('holding its own stone but never having led, it spawns in its base forme: base stats, types, ability and sprite', async () => {
        const { scene, loadPokemon } = allyScene();

        await method('spawnAllyEntity').call(scene, allyEntry(), { x: 1, y: 1 });

        const ally = scene.entityGrid.getAllAllies()[0] as EnemyEntity;
        expect(ally.megaForme).toBeUndefined();
        expect(ally.heldItem).toBe('charizardite_x');
        expect(ally.stats.types).toEqual(['Fire', 'Flying']);
        expect(ally.stats.ability).toBe(createRosterStats(allyEntry()).ability);
        expect(ally.stats.atk).toBe(createRosterStats(allyEntry()).atk);
        expect(loadPokemon).toHaveBeenCalledWith(
            scene, '0006', 'Charizard', expect.not.objectContaining({ mega: expect.anything() }),
        );
    });

    it('a stone handed to a base ally mid-run changes nothing on the next floor', async () => {
        const { scene } = allyScene();
        await method('spawnAllyEntity').call(scene, entry({ id: 'ally-1', partySlot: 1, heldItem: null }), { x: 1, y: 1 });
        scene.entityGrid.getAllAllies()[0].heldItem = 'charizardite_x';
        method('captureCarryOver').call(scene);
        scene.entityGrid = new EntityGrid();

        await method('spawnAllyEntity').call(scene, allyEntry(), { x: 1, y: 1 });

        const ally = scene.entityGrid.getAllAllies()[0] as EnemyEntity;
        expect(ally.megaForme).toBeUndefined();
        expect(ally.stats.types).toEqual(['Fire', 'Flying']);
    });

    it("a base ally's held item changing is none of the stone-off handler's business", async () => {
        const { scene, addMessage } = allyScene();
        await method('spawnAllyEntity').call(scene, allyEntry(), { x: 1, y: 1 });
        scene.entityGrid.getAllAllies()[0].heldItem = 'oran_berry';
        method('endMegaIfStoneGone').call(scene, 'ally-1');
        expect(addMessage).not.toHaveBeenCalled();
    });

    it('a Mega leader demoted by a leader switch comes back as a Mega ally, with its Mega stats and coat', async () => {
        const { scene, loadPokemon } = allyScene();
        const rosterEntry = allyEntry();
        const carry = megaCarry(rosterEntry);
        scene.allyCarry.set('ally-1', carry);

        await method('spawnAllyEntity').call(scene, rosterEntry, { x: 1, y: 1 });

        const ally = scene.entityGrid.getAllAllies()[0] as EnemyEntity;
        expect(ally.megaForme).toBe('Mega-X');
        expect(ally.stats.types).toEqual(MEGA_X().types);
        expect(ally.stats.ability).toBe(MEGA_X().ability);
        for (const key of ['maxHp', 'atk', 'def', 'spAtk', 'spDef', 'speed'] as const) {
            expect(ally.stats[key]).toBe(carry.stats[key]);
        }
        expect(loadPokemon).toHaveBeenCalledWith(scene, '0006', 'Charizard', expect.objectContaining({ mega: 'Mega-X' }));
    });

    it('a Mega ally records its forme in its carry, so the stairs and a switch keep it', async () => {
        const { scene } = allyScene();
        const rosterEntry = allyEntry();
        scene.allyCarry.set('ally-1', megaCarry(rosterEntry));
        await method('spawnAllyEntity').call(scene, rosterEntry, { x: 1, y: 1 });

        method('captureCarryOver').call(scene);

        expect(scene.allyCarry.get('ally-1')?.megaForme).toBe('Mega-X');
        expect(scene.allyCarry.get('ally-1')?.stats.types).toEqual(MEGA_X().types);
    });

    it('a Mega ally whose stone comes off goes back to its base forme at once, sprite and all', async () => {
        const { scene, loadPokemon, addMessage } = allyScene();
        const rosterEntry = allyEntry();
        scene.allyCarry.set('ally-1', megaCarry(rosterEntry));
        await method('spawnAllyEntity').call(scene, rosterEntry, { x: 1, y: 1 });
        const ally = scene.entityGrid.getAllAllies()[0] as EnemyEntity;
        const swapVisual = vi.spyOn(ally, 'swapVisual').mockImplementation(() => undefined);
        vi.spyOn(ally, 'updateStatusIndicator').mockImplementation(() => undefined);
        loadPokemon.mockClear();

        ally.heldItem = null;
        method('endMegaIfStoneGone').call(scene, 'ally-1');

        const base = createRosterStats(rosterEntry);
        expect(ally.megaForme).toBeUndefined();
        expect(ally.stats.types).toEqual(['Fire', 'Flying']);
        expect(ally.stats.ability).toBe(base.ability);
        expect(ally.stats.atk).toBe(base.atk);
        expect(addMessage).toHaveBeenLastCalledWith('dungeon.log.combat.mega-ended', {
            name: 'Charizard',
            forme: 'Mega Charizard X',
        });
        await vi.waitFor(() => expect(swapVisual).toHaveBeenCalledTimes(1));
        expect(loadPokemon).toHaveBeenCalledWith(
            scene, '0006', 'Charizard', expect.not.objectContaining({ mega: expect.anything() }),
        );
    });

    it("the leader's carry records the forme its stats were built in, so a switch hands the Mega on", async () => {
        const h = leaderScene(entry());
        await method('megaEvolveLeader').call(h.scene);
        Object.assign(h.scene, { allyCarry: new Map(), entityGrid: new EntityGrid() });

        method('captureCarryOver').call(h.scene);

        const carry = (h.scene as unknown as { carryOver: PartyCarry }).carryOver;
        expect(carry.megaForme).toBe('Mega-X');
        expect(carry.stats.types).toEqual(['Fire', 'Dragon']);
    });

    /** `promoteInRoster` over the leader stand-in, the promoted member's carry already repointed. */
    async function promote(h: ReturnType<typeof leaderScene>, promoted: PmdRosterEntry, carry: PartyCarry) {
        Object.assign(h.scene, {
            carryOver: carry,
            saveService: { setLeader: vi.fn(async () => undefined), getLeader: vi.fn(async () => promoted) },
            session: { reannounceIdentity: vi.fn(async () => undefined) },
        });
        const host = method('leaderSwitchHost').call(h.scene) as { promoteInRoster(id: string): Promise<void> };
        await host.promoteInRoster(promoted.id);
    }

    it('a switch to a base partner: the new leader has not Mega Evolved, whatever it holds', async () => {
        const h = leaderScene(entry());
        await method('megaEvolveLeader').call(h.scene);
        expect(h.state.leaderMega?.forme).toBe('Mega-X');
        const promoted = entry({ id: 'ally-1', species: 'Venusaur', dexNo: 3, heldItem: 'venusaurite' });

        await promote(h, promoted, { stats: createRosterStats(promoted), moves: ['Vine Whip'] });

        expect(h.state.leaderMega).toBeUndefined();
        expect(method('resolveLeaderMega').call(h.scene)).toBeUndefined();
    });

    it('a switch to a Mega ally: it leads as the Mega it is', async () => {
        const h = leaderScene(entry({ species: 'Venusaur', dexNo: 3, heldItem: 'venusaurite' }));
        const promoted = entry({ id: 'ally-1', partySlot: 0 });

        await promote(h, promoted, megaCarry(promoted));

        expect(h.state.leaderMega?.megaSpecies).toBe('Charizard-Mega-X');
        expect((method('resolveLeaderMega').call(h.scene) as MegaForme).forme).toBe('Mega-X');
        // The rebuild asks for the promoted member's sprite (`rebuildLeaderSprite`).
        expect(method('leaderSpriteVariant').call(h.scene, '0006')).toEqual({ mega: 'Mega-X' });
    });

    it("a carried Mega that is not the promoted member's own species' forme is no Mega", async () => {
        const h = leaderScene(entry());
        const promoted = entry({ id: 'ally-1', species: 'Venusaur', dexNo: 3, heldItem: 'venusaurite' });

        await promote(h, promoted, { stats: createRosterStats(promoted), moves: ['Vine Whip'], megaForme: 'Mega-X' });

        expect(h.state.leaderMega).toBeUndefined();
    });
});
