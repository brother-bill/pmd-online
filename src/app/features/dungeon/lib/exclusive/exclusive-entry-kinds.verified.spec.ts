import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { mulberry32 } from '@singularity/pmd-contracts';
import { TurnEngine } from '../turn-system/turn-engine';
import { EntityGrid } from '../turn-system/entity-grid';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import { DungeonTurnStore } from '../turn-system/dungeon-turn.store';
import { RemotePeerEntity } from '../turn-system/remote-peer-entity';
import type { PPTracker } from '../turn-system/pp-tracker';
import type { SecondaryTerrainKind } from '../turn-system/terrain-traversal';
import type { DungeonEntity, EntityAction, EntityStatus } from '../turn-system/entity-types';
import { BALANCE } from '../../../../shared/config/balance.config';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import type { StatusType } from '../../../../shared/types/status';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * EX-6e's six kinds in play (doc 88 §8 EX-6). A REAL turn engine runs a
 * floor (`run()`): its bag hook puts the item on the body, then its own
 * floor entry (`floorFullHeal`, `floorPpRestore`), turn end (`waterRegen`,
 * `waterCure`), PP slots (`ppBoost`) or item use (`berryHeal`) meets it,
 * each against the same body without it. Every number is Explorers of Sky's.
 *
 * `EXCLUSIVE_ITEMS_VERIFIED` names this spec for Shocker Cape (`ppBoost`),
 * Cater-Belt (`berryHeal`), Wish Mantle (`floorFullHeal`), Ripple Cape and
 * Tidal Cape (`waterRegen`), Chrono Veil (`floorPpRestore`) and Marine Cache
 * (`waterCure`).
 */

interface Floor {
    species: string;
    items?: readonly string[];
    /** Ordinary items in the bag, by id. */
    bag?: readonly string[];
    moves?: string[];
    hp?: number;
    /** PP carried onto the floor, in slot order. */
    pp?: number[];
    statuses?: StatusType[];
    /** What the leader does; the floor ends when it runs out. */
    actions?: EntityAction[];
    /** Run as each prompt opens, before the action: `turn` counts from 0. */
    atPrompt?: (turn: number, store: DungeonTurnStore) => void;
    /** What the leader stands on; plain floor when absent. */
    terrain?: SecondaryTerrainKind;
    /** Turns already spent here: a parked run come back to its floor. */
    turnsOnFloor?: number;
    /** A leader switch: the same floor goes on. */
    continues?: boolean;
    ally?: { species: string; hp: number };
}

const WAIT: EntityAction = { type: 'wait' };

/** Plays the floor to the end of `actions` and says how the leader stands. */
async function play(floor: Floor) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    for (const name of floor.items ?? []) store.addToInventory(exclusiveItemId(name), 1);
    for (const id of floor.bag ?? []) store.addToInventory(id, 1);

    let draws = 0;
    const stream = mulberry32(7);
    setGameplayRng(() => {
        draws++;
        return stream();
    });

    const body = (id: string, species: string, isPlayer: boolean, x: number, hp?: number) => {
        const stats = createEntityStats(species, 50);
        // No ability of its own may answer for the item.
        stats.ability = 'Run Away';
        delete stats.secondAbility;
        stats.iqSkills = [];
        // Room for every heal below to show whole.
        stats.maxHp = 200;
        stats.hp = hp ?? 200;
        return {
            id, speciesName: species, pokemonId: '0000', position: { x, y: 1 }, direction: 'down' as const,
            stats, moves: floor.moves ?? ['Tackle', 'Growl'], isPlayer, isAlly: !isPlayer, heldItem: null,
            statuses: [] as EntityStatus[],
            setConfusionRedirect: () => undefined,
            executeAction: () => Promise.resolve(),
            tickIdleWait: () => false,
            lockInput: () => undefined,
            waitForAction: (): Promise<EntityAction> => Promise.resolve(WAIT),
            destroy: () => undefined,
        };
    };
    const leader = body('hero', floor.species, true, 1, floor.hp);
    leader.statuses = (floor.statuses ?? []).map(type => ({ type, turnsLeft: 50 }));
    const actions = [...(floor.actions ?? [])];
    let turn = 0;
    leader.waitForAction = () => {
        floor.atPrompt?.(turn++, store);
        const next = actions.shift();
        if (!next) engine.stop();
        return Promise.resolve(next ?? WAIT);
    };
    const grid = new EntityGrid();
    const ally = floor.ally ? body('ally', floor.ally.species, false, 20, floor.ally.hp) : undefined;
    if (ally) grid.add(ally as unknown as DungeonEntity);
    const engine: TurnEngine = new TurnEngine(
        store,
        grid,
        { getTileAt: () => ({ type: floor.terrain ? 1 : 2, roomIndex: 0 }) } as never,
        leader as never,
        {
            getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [],
            getBuriedItemLocations: () => [], getTileStateAt: () => undefined,
        } as never,
    );
    const inside = engine as unknown as {
        ppTracker: PPTracker;
        yieldFrame(): Promise<void>;
        delayMs(ms: number): Promise<void>;
        addMessage(key: unknown, params?: Record<string, unknown>): void;
    };
    vi.spyOn(inside, 'yieldFrame').mockResolvedValue();
    vi.spyOn(inside, 'delayMs').mockResolvedValue();
    const messages = vi.spyOn(inside, 'addMessage');
    if (floor.terrain) engine.setSecondaryTerrain(floor.terrain);
    engine.setExclusiveBag({ bindings: [], member: who => ({ rosterId: `${who.id}-roster` }) });
    if (floor.pp) engine.setPpRestore('hero', floor.pp);
    if (floor.turnsOnFloor) engine.setTurnsOnFloor(floor.turnsOnFloor);
    if (floor.continues) engine.continueFloor();
    await engine.run();
    const slots = inside.ppTracker.getMoveSlotsForEntity('hero') ?? [];
    return {
        engine, leader, ally, draws,
        hp: leader.stats.hp,
        bag: store.inventory().filter(slot => slot.count > 0).map(slot => slot.itemKey),
        now: slots.map(slot => slot.currentPp),
        max: slots.map(slot => slot.maxPp),
        statuses: leader.statuses.map(status => status.type),
        /** The bag item each `key` line names, in order. */
        said: (key: string) =>
            messages.mock.calls.filter(call => call[0] === key).map(call => call[1]?.['ability'] ?? call[1]?.['item']),
    };
}

const HEALED = 'dungeon.log.ability.healed-by';

afterEach(() => resetGameplayRng());

describe('ppBoost: 2 PP more on every move', () => {
    it('Shocker Cape: a Pikachu starts a run full at the raised maximum, and nobody else does', async () => {
        const bare = await play({ species: 'Pikachu' });
        const caped = await play({ species: 'Pikachu', items: ['Shocker Cape'] });
        expect(caped.max).toEqual(bare.max.map(pp => pp + 2));
        expect(caped.now).toEqual(caped.max);
        expect((await play({ species: 'Bulbasaur', items: ['Shocker Cape'] })).max).toEqual(bare.max);
    });

    it('keeps the PP carried down the stairs, up to the raised maximum', async () => {
        const { max } = await play({ species: 'Pikachu' });
        const carried = [max[0] + 2, 3];
        expect((await play({ species: 'Pikachu', items: ['Shocker Cape'], pp: carried })).now).toEqual(carried);
        expect((await play({ species: 'Pikachu', pp: carried })).now).toEqual([max[0], 3]);
    });

    it('comes off with the item, and taking it back refills nothing', async () => {
        const { max } = await play({ species: 'Pikachu' });
        const cape = exclusiveItemId('Shocker Cape');
        const dropped = await play({
            species: 'Pikachu', items: ['Shocker Cape'], actions: [WAIT],
            atPrompt: (turn, store) => { if (turn === 0) store.removeFromInventory(cape); },
        });
        expect(dropped.max).toEqual(max);
        expect(dropped.now).toEqual(max);
        const back = await play({
            species: 'Pikachu', items: ['Shocker Cape'], actions: [WAIT, WAIT],
            atPrompt: (turn, store) => {
                if (turn === 0) store.removeFromInventory(cape);
                if (turn === 1) store.addToInventory(cape, 1);
            },
        });
        expect(back.max).toEqual(max.map(pp => pp + 2));
        expect(back.now).toEqual(max);
    });
});

describe('floorFullHeal: full HP on each new floor', () => {
    it('Wish Mantle: Jirachi walks onto a floor at 12 HP and stands at full, and a teammate does not', async () => {
        const bare = await play({ species: 'Jirachi', hp: 12 });
        expect(bare.hp).toBe(12);
        const mantled = await play({
            species: 'Jirachi', hp: 12, items: ['Wish Mantle'], ally: { species: 'Pikachu', hp: 12 },
        });
        expect(mantled.hp).toBe(200);
        expect(mantled.ally!.stats.hp).toBe(12);
        expect(mantled.said(HEALED)).toEqual(['Wish Mantle']);
        expect(mantled.draws).toBe((await play({ species: 'Jirachi', hp: 12, ally: { species: 'Pikachu', hp: 12 } })).draws);
    });

    it('works for an ally too, and says nothing at full HP', async () => {
        const led = await play({ species: 'Pikachu', items: ['Searing Ring'], ally: { species: 'Heatran', hp: 1 } });
        expect(led.ally!.stats.hp).toBe(200);
        expect((await play({ species: 'Heatran', items: ['Searing Ring'] })).said(HEALED)).toEqual([]);
    });

    it('is no heal for a leader switch, a parked run back on its floor or a Heal-Blocked holder', async () => {
        const mantle = { species: 'Jirachi', hp: 12, items: ['Wish Mantle'] };
        expect((await play({ ...mantle, continues: true })).hp).toBe(12);
        expect((await play({ ...mantle, turnsOnFloor: 40 })).hp).toBe(12);
        expect((await play({ ...mantle, statuses: ['healBlock'] })).hp).toBe(12);
    });
});

describe('floorPpRestore: 1 PP to each move on each new floor', () => {
    it('Chrono Veil: each of Celebi\'s moves gets 1 PP back, none past its maximum', async () => {
        const { max } = await play({ species: 'Celebi' });
        const pp = [0, max[1]];
        expect((await play({ species: 'Celebi', pp })).now).toEqual(pp);
        const veiled = await play({ species: 'Celebi', pp, items: ['Chrono Veil'] });
        expect(veiled.now).toEqual([1, max[1]]);
        expect(veiled.said('dungeon.log.item.exclusive-floor-pp')).toEqual(['Chrono Veil']);
        expect((await play({ species: 'Celebi', pp, items: ['Chrono Veil'], turnsOnFloor: 9 })).now).toEqual(pp);
        expect((await play({ species: 'Celebi', items: ['Chrono Veil'] })).said('dungeon.log.item.exclusive-floor-pp')).toEqual([]);
    });
});

describe('waterRegen and waterCure: standing on water', () => {
    const TURNS = [WAIT, WAIT, WAIT];

    it.each([['Phione', 'Ripple Cape'], ['Manaphy', 'Tidal Cape']])('%s\'s %s: 20 HP at the end of each turn on water', async (species, item) => {
        const wet = { species, hp: 10, terrain: 'water' as const, actions: TURNS };
        const bare = await play(wet);
        const caped = await play({ ...wet, items: [item] });
        expect(caped.hp - bare.hp).toBe(60);
        expect(caped.said(HEALED)).toEqual([item, item, item]);
        expect(caped.draws).toBe(bare.draws);
        // Water is the word: not dry floor, lava or a chasm.
        for (const terrain of [undefined, 'lava', 'chasm'] as const) {
            expect((await play({ ...wet, items: [item], terrain })).hp, terrain ?? 'floor').toBe(bare.hp);
        }
    });

    it('Marine Cache: every affliction washes off Phione on water, and its own Reflect stays', async () => {
        const ill = { species: 'Phione', statuses: ['confusion', 'reflect', 'blinker'] as StatusType[], actions: [WAIT] };
        expect((await play({ ...ill, terrain: 'water' })).statuses).toEqual(['confusion', 'reflect', 'blinker']);
        expect((await play({ ...ill, items: ['Marine Cache'] })).statuses).toEqual(['confusion', 'reflect', 'blinker']);
        const washed = await play({ ...ill, terrain: 'water', items: ['Marine Cache'] });
        expect(washed.statuses).toEqual(['reflect']);
        expect(washed.said('dungeon.log.ability.hydration')).toEqual(['Marine Cache']);
    });
});

/**
 * Explorers of Sky's `APPLES_AND_BERRIES_ITEM_IDS`
 * (`asm/overlay_10_rodata_022C490C.s`, pret/pmd-sky at `0952645`), in its own
 * order, by the ids of the items this game has. Its Gummis are named by
 * color there and by type here (White is Normal, and so on). This game has
 * 60 of its 65: not Ginseng, nor the X-Eye, Hunger, Pure and Vanish Seeds.
 */
const EOS_APPLES_AND_BERRIES = [
    'heal_seed', 'oran_berry', 'sitrus_berry', 'eyedrop_seed', 'reviver_seed', 'blinker_seed', 'doom_seed', 'life_seed',
    'rawst_berry', 'quick_seed', 'pecha_berry', 'cheri_berry', 'totter_seed', 'sleep_seed', 'plain_seed', 'warp_seed',
    'blast_seed', 'joy_seed', 'chesto_berry', 'stun_seed', 'golden_seed', 'vile_seed', 'violent_seed', 'max_elixir',
    'protein', 'calcium', 'iron', 'nectar', 'dropeye_seed', 'reviser_seed', 'slip_seed', 'via_seed', 'zinc',
    'apple_red', 'big_apple', 'grimy_food', 'huge_apple', 'golden_apple', 'mix_elixir', 'oren_berry', 'dough_seed',
    'normal_gummi', 'fire_gummi', 'water_gummi', 'grass_gummi', 'electric_gummi', 'ice_gummi', 'fighting_gummi',
    'poison_gummi', 'ground_gummi', 'flying_gummi', 'psychic_gummi', 'bug_gummi', 'rock_gummi', 'ghost_gummi',
    'dragon_gummi', 'dark_gummi', 'steel_gummi', 'wonder_gummi', 'gravelyrock',
];
/** This game's own, which follow their family (doc 88 §8 EX-6h). */
const OUR_OWN_FOOD = [
    'lum_berry', 'aspear_berry', 'leppa_berry', 'max_reviver_seed', 'elixir', 'dream_juice', 'power_drink', 'guard_drink',
    'swift_drink', 'fairy_gummi', 'rainbow_gummi', 'wander_gummi', 'meal_box', 'berry_snack',
];

describe('berryHeal: 10 HP more from anything eaten or drunk', () => {
    /** HP gained by eating `food`, with and without the belt. */
    async function eaten(food: string, species = 'Caterpie', statuses: StatusType[] = []) {
        const meal = {
            species, hp: 20, statuses, bag: [food], actions: [{ type: 'useItem' as const, itemKey: food }],
        };
        const bare = await play(meal);
        const belted = await play({ ...meal, items: ['Cater-Belt'] });
        // Both really ate it.
        for (const run of [bare, belted]) expect(run.bag, food).not.toContain(food);
        expect(belted.draws).toBe(bare.draws);
        return belted.hp - bare.hp;
    }

    it('Cater-Belt: 10 HP on a Berry, an apple, a seed, a drink and a Gummi, a Blast Seed at nobody included', async () => {
        expect(BALANCE.exclusiveItems.berryHealHp).toBe(10);
        for (const food of [
            'oran_berry', 'pecha_berry', 'apple_red', 'golden_apple', 'plain_seed', 'blast_seed', 'blinker_seed',
            'violent_seed', 'protein', 'power_drink', 'nectar', 'bug_gummi', 'wonder_gummi',
        ]) {
            expect(await eaten(food), food).toBe(10);
        }
    });

    it('gives nothing for an orb, for another species or under Heal Block', async () => {
        expect(await eaten('luminous_orb')).toBe(0);
        expect(await eaten('oran_berry', 'Pikachu')).toBe(0);
        expect(await eaten('plain_seed', 'Pikachu')).toBe(0);
        expect(await eaten('apple_red', 'Caterpie', ['healBlock'])).toBe(0);
    });

    it('counts everything on Explorers of Sky\'s list that this game has, and its own food by its family', () => {
        const eatenHere = Object.values(ITEM_REGISTRY).filter(item => ['food', 'berry', 'seed', 'drink'].includes(item.category));
        // A new food fails here: say in doc 88 §8 (EX-6h) which family it follows.
        expect(eatenHere.map(item => item.id).sort()).toEqual([...EOS_APPLES_AND_BERRIES, ...OUR_OWN_FOOD].sort());
    });

    it('is in the heal a party\'s floor host resolves for the eater', async () => {
        const { engine } = await play({ species: 'Bulbasaur' });
        const healFor = (grant?: { mechanics: readonly string[] }, food = 'oran_berry') => {
            const mirror = new RemotePeerEntity('peer', 'Caterpie', 50, { x: 1, y: 1 });
            Object.assign(mirror.stats, { maxHp: 200, hp: 20, ability: 'Run Away', secondAbility: undefined, exclusiveGrant: grant });
            return engine.resolvePartyItemUse(mirror, food, 37, 2, true).self.heal;
        };
        expect(healFor()).toBe(100);
        expect(healFor({ mechanics: [exclusiveItemId('Cater-Belt')] })).toBe(110);
        // A seed whose status the host lays heals too.
        expect(healFor(undefined, 'blinker_seed')).toBeUndefined();
        expect(healFor({ mechanics: [exclusiveItemId('Cater-Belt')] }, 'blinker_seed')).toBe(10);
    });
});
