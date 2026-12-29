import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { TurnEngine, type ExclusiveBagSource, type PartyMemberExclusiveSet } from '../turn-system/turn-engine';
import { RemotePeerEntity } from '../turn-system/remote-peer-entity';
import type { ExclusiveBagEntry } from '../../../../shared/lib/items/exclusive-bag-set';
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
    /** The other players' sets (EX-1e), read on every sync. */
    party?: () => PartyMemberExclusiveSet[];
    /** Told this player's own set (EX-1e). */
    publish?: (set: readonly ExclusiveBagEntry[], leader: string | null) => void;
    /** Teammates' mirrors standing on the grid. */
    mirrors?: RemotePeerEntity[];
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
    for (const mirror of opts.mirrors ?? []) grid.add(mirror);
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
        ...(opts.party ? { party: opts.party } : {}),
        ...(opts.publish ? { publish: opts.publish } : {}),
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

/**
 * The co-op set (EX-1e, doc 88 §3 Co-op, §9 Q2): the other players' sets come
 * in through `ExclusiveBagSource.party` (the party channel's
 * `runExclusiveSets`), this player's goes out through `publish`, and a
 * teammate's mirror is given the record of the grant its owner applies.
 */
describe('the exclusive bag hook in a party dungeon (EX-1e)', () => {
    it('raises the host leader\'s stats with a guest\'s Grass Silk, and one copy across players adds nothing', async () => {
        const guest: PartyMemberExclusiveSet = { peerId: 'guest', set: [{ item: 'grass_silk' }], leader: 'guest-lead' };
        const f = fixture({ leader: 'Bulbasaur', party: () => [guest] });
        const before = vitals(f.player.stats);

        await f.engine.run();

        expect(vitals(f.player.stats)).toEqual({ ...before, spAtk: before.spAtk + 10, spDef: before.spDef + 7 });
        expect(f.player.stats.exclusiveGrant).toEqual({ spAtk: 10, spDef: 7 });
        // The Status panel says it is in somebody else's bag.
        expect(f.store.exclusiveTeam().lent).toEqual(['grass_silk']);

        const both = fixture({ leader: 'Bulbasaur', party: () => [guest] });
        const bothBefore = vitals(both.player.stats);
        both.store.addToInventory('grass_silk', 1);
        await both.engine.run();
        expect(vitals(both.player.stats)).toEqual({
            ...bothBefore,
            spAtk: bothBefore.spAtk + 10,
            spDef: bothBefore.spDef + 7,
        });
        expect(both.store.exclusiveTeam().lent).toBeUndefined();
    });

    it('takes a guest\'s item off when its set changes or the guest leaves', async () => {
        let party: PartyMemberExclusiveSet[] = [{ peerId: 'guest', set: [{ item: 'grass_silk' }], leader: null }];
        const f = fixture({
            leader: 'Bulbasaur',
            party: () => party,
            actions: [{ type: 'wait' }, { type: 'wait' }],
        });
        const before = vitals(f.player.stats);
        let sawSilk = false;
        const wait = f.player.waitForAction;
        f.player.waitForAction = () => {
            // First prompt: the Silk is on. Then the guest goes.
            if (!sawSilk) {
                sawSilk = f.player.stats.spAtk === before.spAtk + 10;
                party = [];
            }
            return wait();
        };

        await f.engine.run();

        expect(sawSilk).toBe(true);
        expect(vitals(f.player.stats)).toEqual(before);
        expect(f.player.stats.exclusiveGrant).toBeUndefined();
    });

    it('never helps a member with another player\'s egg item, even under a roster id two saves share', async () => {
        const f = fixture({
            leader: 'Charmander',
            allies: [{ id: 'elekid-1', species: 'Elekid' }],
            party: () => [{ peerId: 'guest', set: [{ item: 'yellow_jewel', rosterId: 'elekid-1' }], leader: 'elekid-1' }],
        });
        const max = ally(f, 'elekid-1').stats.maxHp;

        await f.engine.run();

        expect(ally(f, 'elekid-1').stats.maxHp).toBe(max);
    });

    it('publishes this player\'s own set and leader, never the party\'s union', async () => {
        const publish = vi.fn();
        const f = fixture({
            leader: 'Bulbasaur',
            allies: [{ id: 'elekid-1', species: 'Elekid' }],
            bindings: [{ itemId: 'yellow_jewel', rosterId: 'elekid-1' }],
            party: () => [{ peerId: 'guest', set: [{ item: 'white_silk' }], leader: null }],
            publish,
        });
        f.store.addToInventory('grass_silk', 1);
        f.store.addToInventory('yellow_jewel', 1);

        await f.engine.run();

        expect(publish).toHaveBeenLastCalledWith(
            [{ item: 'grass_silk' }, { item: 'yellow_jewel', rosterId: 'elekid-1' }],
            LEADER_ROSTER_ID,
        );
    });

    it('gives a guest Pokémon\'s mirror the record of its grants and leaves its numbers to presence', async () => {
        // The guest's leader is a Chikorita (Grass) and an Elekid bound to
        // its owner's Yellow Jewel; the host holds the Grass Silk.
        const chikorita = new RemotePeerEntity('guest-a', 'Chikorita', 10, { x: 30, y: 30 });
        const elekid = new RemotePeerEntity('guest-b', 'Elekid', 10, { x: 34, y: 30 });
        const numbers = [vitals(chikorita.stats), vitals(elekid.stats)];
        const f = fixture({
            leader: 'Charmander',
            mirrors: [chikorita, elekid],
            party: () => [
                { peerId: 'guest-a', set: [], leader: 'chiko-1' },
                { peerId: 'guest-b', set: [{ item: 'yellow_jewel', rosterId: 'elekid-9' }], leader: 'elekid-9' },
            ],
        });
        f.store.addToInventory('grass_silk', 1);

        await f.engine.run();

        expect(chikorita.stats.exclusiveGrant).toEqual({ spAtk: 10, spDef: 7 });
        expect(elekid.stats.exclusiveGrant).toEqual({ maxHp: 10 });
        // Presence and the combat sheet carry the owner's granted numbers;
        // the host moving them too would count the grant twice.
        expect([vitals(chikorita.stats), vitals(elekid.stats)]).toEqual(numbers);
    });
});
