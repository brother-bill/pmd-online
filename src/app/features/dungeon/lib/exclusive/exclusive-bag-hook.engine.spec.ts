import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { TurnEngine, type ExclusiveBagSource } from '../turn-system/turn-engine';
import { EntityGrid } from '../turn-system/entity-grid';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import { DungeonTurnStore } from '../turn-system/dungeon-turn.store';
import type { DungeonEntity, EntityAction, EntityStats } from '../turn-system/entity-types';
import type { TileState } from '../dungeon-state';
import { statsAfterRebuild } from '../turn-system/leader-switch';
import type { EggItemBinding } from '../../../../shared/lib/items/egg-item-binding';

/**
 * The bag hook in play (doc 88 §3, EX-1b): a REAL turn engine and run store,
 * the bag filled before the floor starts, and the team's stats read after
 * the engine has run its rounds. The pure rules are
 * `exclusive-bag-hook.spec.ts` and `exclusive-grant.spec.ts`; this is the
 * wiring: the hook runs as the floor starts and after a bag change, on the
 * leader and the allies on the grid, and only where the scene turned it on.
 *
 * `EXCLUSIVE_ITEMS_VERIFIED` names this spec for the items below.
 */

interface AllySpec {
    id: string;
    species: string;
}

const LEADER_ROSTER_ID = 'leader-roster-id';

function fixture(opts: {
    leader?: string;
    allies?: AllySpec[];
    actions?: EntityAction[];
    bindings?: EggItemBinding[];
    /** false: the scene left the hook off (a dojo bout). */
    hook?: boolean;
    leaderStats?: EntityStats;
}) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);

    const actions = [...(opts.actions ?? [])];
    const tiles = new Map<string, TileState>();
    const species = opts.leader ?? 'Bulbasaur';
    const player = {
        id: 'player',
        speciesName: species,
        pokemonId: '0001',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: opts.leaderStats ?? createEntityStats(species, 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        heldItem: null as string | null,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
        waitForAction: (): Promise<EntityAction> => {
            const next = actions.shift();
            if (!next) {
                engine.stop();
                return Promise.resolve({ type: 'wait' });
            }
            return Promise.resolve(next);
        },
    };
    const grid = new EntityGrid();
    const allies = new Map<string, DungeonEntity>();
    (opts.allies ?? []).forEach((spec, i) => {
        const ally = {
            id: spec.id,
            speciesName: spec.species,
            pokemonId: '0000',
            // Far apart and far from the leader: nobody swaps or bumps.
            position: { x: 10 + 4 * i, y: 10 },
            direction: 'down' as const,
            stats: createEntityStats(spec.species, 10),
            moves: ['Tackle'],
            isPlayer: false,
            isAlly: true,
            heldItem: null,
            statuses: [] as { type: string; turnsLeft: number }[],
            waitForAction: () => Promise.resolve({ type: 'wait' as const }),
            executeAction: () => Promise.resolve(),
            destroy: () => undefined,
        } as unknown as DungeonEntity;
        grid.add(ally);
        allies.set(spec.id, ally);
    });
    const engine: TurnEngine = new TurnEngine(
        store,
        grid,
        { getTileAt: () => null } as never,
        player as never,
        {
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
            getTileStateAt: (x: number, y: number) => tiles.get(`${x},${y}`),
            setItemAt: (x: number, y: number, itemKey: string, count = 1) => {
                const state = tiles.get(`${x},${y}`) ?? {};
                state.hasItem = { itemKey, count, pickedUp: false };
                tiles.set(`${x},${y}`, state);
            },
        } as never,
    );
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    // What the scene hands over (`DungeonScene.exclusiveMember`): the
    // leader by its roster id, an ally's body id being its roster id.
    const source: ExclusiveBagSource = {
        bindings: opts.bindings ?? [],
        member: body => ({ rosterId: body.isPlayer ? LEADER_ROSTER_ID : body.id }),
    };
    if (opts.hook !== false) engine.setExclusiveBag(source);
    return { engine, store, player, allies };
}

type Fixture = ReturnType<typeof fixture>;

/** The four combat stats and max HP, as numbers to compare. */
function vitals(stats: EntityStats) {
    return { atk: stats.atk, spAtk: stats.spAtk, def: stats.def, spDef: stats.spDef, maxHp: stats.maxHp, hp: stats.hp };
}

function ally(f: Fixture, id: string): DungeonEntity {
    return f.allies.get(id)!;
}

describe('the exclusive bag hook in a dungeon run (doc 88 §3, EX-1b)', () => {
    it('Grass Silk helps a Grass member, once for a dual type, and not a Fire one', async () => {
        const f = fixture({ leader: 'Bulbasaur', allies: [{ id: 'charmander-1', species: 'Charmander' }] });
        const leaderBefore = vitals(f.player.stats);
        const fireBefore = vitals(ally(f, 'charmander-1').stats);
        f.store.addToInventory('grass_silk', 1);

        await f.engine.run();

        // Bulbasaur is Grass and Poison: helped once, by EoS's numbers.
        expect(vitals(f.player.stats)).toEqual({
            ...leaderBefore,
            spAtk: leaderBefore.spAtk + 10,
            spDef: leaderBefore.spDef + 7,
        });
        expect(f.player.stats.combatBonuses).toEqual({ spAtk: 10, spDef: 7 });
        expect(f.player.stats.exclusiveGrant).toEqual({ spAtk: 10, spDef: 7 });
        expect(vitals(ally(f, 'charmander-1').stats)).toEqual(fireBefore);
        expect(ally(f, 'charmander-1').stats.exclusiveGrant).toBeUndefined();
    });

    it('adds different items together, and a second copy of one adds nothing', async () => {
        const f = fixture({ leader: 'Bulbasaur' });
        const before = vitals(f.player.stats);
        f.store.addToInventory('grass_silk', 1);
        f.store.addToInventory('grass_silk', 1);
        f.store.addToInventory('grass_dust', 1);
        expect(f.store.inventory().filter(slot => slot.itemKey === 'grass_silk')).toHaveLength(2);

        await f.engine.run();

        // Silk: Sp. Atk +10, Sp. Def +7. Dust: Def +7, Sp. Def +7.
        expect(vitals(f.player.stats)).toEqual({
            ...before,
            spAtk: before.spAtk + 10,
            def: before.def + 7,
            spDef: before.spDef + 14,
        });
    });

    it('Scizor Wing helps Scyther and Scizor, and nobody else', async () => {
        const f = fixture({
            leader: 'Charmander',
            allies: [
                { id: 'scyther-1', species: 'Scyther' },
                { id: 'scizor-1', species: 'Scizor' },
            ],
        });
        const leaderBefore = vitals(f.player.stats);
        const scytherAtk = ally(f, 'scyther-1').stats.atk;
        const scizorAtk = ally(f, 'scizor-1').stats.atk;
        f.store.addToInventory('scizor_wing', 1);

        await f.engine.run();

        expect(ally(f, 'scyther-1').stats.atk).toBe(scytherAtk + 5);
        expect(ally(f, 'scizor-1').stats.atk).toBe(scizorAtk + 5);
        expect(vitals(f.player.stats)).toEqual(leaderBefore);
    });

    it('a species maxHpBoost item (Leafy Tie) raises max HP and HP together', async () => {
        const f = fixture({ leader: 'Bulbasaur', allies: [{ id: 'ivysaur-1', species: 'Ivysaur' }] });
        f.player.stats.hp = 5;
        const max = f.player.stats.maxHp;
        const ivyMax = ally(f, 'ivysaur-1').stats.maxHp;
        f.store.addToInventory('leafy_tie', 1);

        await f.engine.run();

        expect(f.player.stats.maxHp).toBe(max + 10);
        expect(f.player.stats.hp).toBe(15);
        expect(ally(f, 'ivysaur-1').stats.maxHp).toBe(ivyMax + 10);
        expect(ally(f, 'ivysaur-1').stats.hp).toBe(ivyMax + 10);
    });

    it('an egg item helps the Elekid it is bound to and not another Elekid', async () => {
        const f = fixture({
            leader: 'Charmander',
            allies: [
                { id: 'elekid-hatched', species: 'Elekid' },
                { id: 'elekid-wild', species: 'Elekid' },
            ],
            bindings: [{ itemId: 'yellow_jewel', rosterId: 'elekid-hatched' }],
        });
        const hatchedMax = ally(f, 'elekid-hatched').stats.maxHp;
        const wildMax = ally(f, 'elekid-wild').stats.maxHp;
        f.store.addToInventory('yellow_jewel', 1);

        await f.engine.run();

        expect(ally(f, 'elekid-hatched').stats.maxHp).toBe(hatchedMax + 10);
        expect(ally(f, 'elekid-wild').stats.maxHp).toBe(wildMax);
    });

    it('takes the bonus off when the item is put down on the floor', async () => {
        const f = fixture({ leader: 'Bulbasaur', actions: [{ type: 'wait' }, { type: 'placeItem', itemKey: 'grass_silk' }] });
        const before = vitals(f.player.stats);
        f.store.addToInventory('grass_silk', 1);

        await f.engine.run();

        expect(f.store.inventory().some(slot => slot.itemKey === 'grass_silk')).toBe(false);
        expect(vitals(f.player.stats)).toEqual(before);
        expect(f.player.stats.exclusiveGrant).toBeUndefined();
        expect(f.player.stats.combatBonuses).toEqual({ spAtk: 0, spDef: 0 });
    });

    it('takes the bonus off when a Trip Trap scatters the item, and holds HP to the new max', async () => {
        const f = fixture({ leader: 'Bulbasaur' });
        // Two rounds: the floor starts with the Tie on, the second prompt
        // trips the leader (the trap handler's own path out of the bag).
        const prompts: EntityAction[] = [{ type: 'wait' }];
        let maxWithTie = 0;
        const wait = f.player.waitForAction;
        f.player.waitForAction = () => {
            if (prompts.length === 0 && maxWithTie === 0) {
                maxWithTie = f.player.stats.maxHp;
                (f.engine as unknown as { trapHandler: { trip(e: unknown, c: unknown): unknown } }).trapHandler.trip(
                    f.player,
                    f.engine,
                );
                return Promise.resolve({ type: 'wait' });
            }
            const next = prompts.shift();
            return next ? Promise.resolve(next) : wait();
        };
        const max = f.player.stats.maxHp;
        f.store.addToInventory('leafy_tie', 1);

        await f.engine.run();

        expect(maxWithTie).toBe(max + 10);
        expect(f.store.inventory()).toEqual([]);
        expect(f.player.stats.maxHp).toBe(max);
        expect(f.player.stats.hp).toBe(max);
    });

    it('does nothing with a sticky copy, or where the scene left the hook off (a dojo bout)', async () => {
        const sticky = fixture({ leader: 'Bulbasaur' });
        const before = vitals(sticky.player.stats);
        sticky.store.addToInventory('grass_silk', 1);
        sticky.store.makeInventorySlotSticky(0);
        await sticky.engine.run();
        expect(vitals(sticky.player.stats)).toEqual(before);

        const off = fixture({ leader: 'Bulbasaur', hook: false });
        const offBefore = vitals(off.player.stats);
        off.store.addToInventory('grass_silk', 1);
        await off.engine.run();
        expect(vitals(off.player.stats)).toEqual(offBefore);
    });

    it("publishes its set and team to the store for the bag's Helps line (EX-1f), and nothing while off", async () => {
        const f = fixture({
            leader: 'Bulbasaur',
            allies: [{ id: 'elekid-hatched', species: 'Elekid' }],
            bindings: [{ itemId: 'yellow_jewel', rosterId: 'elekid-hatched' }],
        });
        f.store.addToInventory('yellow_jewel', 1);
        f.store.addToInventory('grass_silk', 1);
        await f.engine.run();
        expect(f.store.exclusiveTeam()).toEqual({
            set: [{ item: 'grass_silk' }, { item: 'yellow_jewel', rosterId: 'elekid-hatched' }],
            members: [
                { id: 'player', species: 'Bulbasaur', rosterId: LEADER_ROSTER_ID },
                { id: 'elekid-hatched', species: 'Elekid', rosterId: 'elekid-hatched' },
            ],
        });

        // The scene turns it off for a dojo bout: it reaches nobody.
        f.engine.setExclusiveBag(null);
        expect(f.store.exclusiveTeam()).toEqual({ set: [], members: [] });

        const off = fixture({ leader: 'Bulbasaur', hook: false });
        off.store.addToInventory('grass_silk', 1);
        await off.engine.run();
        expect(off.store.exclusiveTeam()).toEqual({ set: [], members: [] });
    });

    it('does not apply it twice to stats carried down the stairs or across a leader switch', async () => {
        const first = fixture({ leader: 'Bulbasaur' });
        const fresh = vitals(first.player.stats);
        first.store.addToInventory('grass_silk', 1);
        first.store.addToInventory('leafy_tie', 1);
        await first.engine.run();
        const withItems = vitals(first.player.stats);
        expect(withItems.maxHp).toBe(fresh.maxHp + 10);

        for (const board of [undefined, { position: { x: 1, y: 1 }, direction: 'down', statuses: [] }]) {
            // The next floor's engine (no board) and a switch's rebuild (a
            // board), each over the carried stats and the same bag.
            const carried = statsAfterRebuild({ stats: first.player.stats, board } as never);
            const next = fixture({ leader: 'Bulbasaur', leaderStats: carried });
            next.store.addToInventory('grass_silk', 1);
            next.store.addToInventory('leafy_tie', 1);
            await next.engine.run();
            expect(vitals(next.player.stats)).toEqual(withItems);
        }
    });
});
