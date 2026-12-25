import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { ITEM_REGISTRY, POKE_MONEY_ITEM_ID } from '../../../../shared/config/item-registry';
import { treasureBoxIdFrom } from '../../../../shared/config/treasure-box.config';
import type { LogLine, LogParams } from '../../../../shared/lib/log-line/log-line';
import { toLogLine } from '../../../../shared/lib/log-line/log-line';
import { PMD_IMMUNE, PMD_NOT_EFFECTIVE, PMD_SUPER_EFFECTIVE } from '../../../../shared/lib/pokemon-data/pmd-type-effectiveness';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { xpForLevel } from '../../../../shared/lib/xp-engine/xp-engine';
import { CombatResolver } from '../turn-system/combat-resolver';
import { DungeonTurnStore } from '../turn-system/dungeon-turn.store';
import { EntityGrid } from '../turn-system/entity-grid';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import type { DungeonEntity, EntityStatus } from '../turn-system/entity-types';
import { liveTypes } from '../turn-system/live-types';
import { TurnEngine } from '../turn-system/turn-engine';
import { specFloorTileAt } from '../../../../../testing/spec-rooms';

/**
 * EX-6g's three kinds in play (doc 88 §8 EX-6): Exp. Points, Poké and a type
 * that changes. A REAL turn engine stands a leader, a partner and a foe on one
 * row, its bag hook puts the items on the team, and then its own knockout or a
 * real strike meets them, each against the same floor without the item.
 * `EXCLUSIVE_ITEMS_VERIFIED` names this spec.
 */

const TUNING = BALANCE.exclusiveItems;
const HP = 900;
const LEVEL = 40;
/** What one of the floor's Poké piles holds here. */
const PILE = 37;

interface Setup {
    leader?: string;
    ally?: string;
    items?: readonly string[];
    /** What every draw on the seeded stream answers. */
    roll?: number;
    /** The run's Treasure Box chance: 0 off an expedition. */
    boxes?: number;
}

function body(id: string, species: string, x: number, over: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, LEVEL);
    // No ability of its own may answer for an item.
    stats.ability = 'Run Away';
    delete stats.secondAbility;
    stats.iqSkills = [];
    stats.maxHp = stats.hp = HP;
    stats.xp = xpForLevel(LEVEL);
    return {
        id, speciesName: species, pokemonId: '0000', position: { x, y: 2 }, direction: 'right', stats,
        moves: ['Tackle'], isPlayer: false, isAlly: false, heldItem: null,
        statuses: [] as EntityStatus[],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...over,
    } as unknown as DungeonEntity;
}

/** The row y = 2: the leader at x 2, its partner at 3, a foe at 4 and one far off, so the floor is never cleared. */
function floor({ leader = 'Rattata', ally = 'Rattata', items = [], roll = 0.99, boxes = 0.02 }: Setup = {}) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    for (const name of items) store.addToInventory(exclusiveItemId(name), 1);
    const stream = { draws: 0 };
    setGameplayRng(() => {
        stream.draws += 1;
        return roll;
    });
    const hero = body('hero', leader, 2, { isPlayer: true });
    const partner = body('partner', ally, 3, { isAlly: true });
    const enemy = body('enemy-1', 'Rattata', 4, { direction: 'left' });
    const other = body('enemy-2', 'Rattata', 30);
    const grid = new EntityGrid();
    for (const entity of [hero, partner, enemy, other]) grid.add(entity);
    const placed: { itemKey: string; count: number }[] = [];
    const engine = new TurnEngine(
        store, grid, { getTileAt: specFloorTileAt } as never, hero as never,
        {
            getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [],
            getBuriedItemLocations: () => [], getTileStateAt: () => undefined,
            setItemAt: (_x: number, _y: number, itemKey: string, count: number) => void placed.push({ itemKey, count }),
            rollMoneyPile: (rng: () => number) => {
                rng();
                return PILE;
            },
        } as never,
    );
    vi.spyOn(engine, 'isWalkable').mockReturnValue(true);
    engine.setEnemies([enemy, other]);
    engine.setTreasureBoxChance(boxes);
    (engine as unknown as { running: boolean }).running = true;
    engine.setExclusiveBag({ bindings: [], member: who => ({ rosterId: `${who.id}-roster` }) });
    engine.syncExclusiveGrants();
    const said: LogLine[] = [];
    vi.spyOn(engine as unknown as { addMessage(key: string | LogLine, params?: LogParams): void }, 'addMessage')
        .mockImplementation((key, params) => void said.push(toLogLine(key, params)));
    return {
        engine, store, stream, said, hero, partner, enemy, placed,
        earned: (entity: DungeonEntity) => entity.stats.xp! - xpForLevel(LEVEL),
        strike: (attacker: DungeonEntity, moveName?: string) =>
            CombatResolver.resolve(attacker, { type: 'attack', moveName }, engine)[0],
        hold: (...names: string[]) => {
            for (const slot of [...store.inventory()]) store.removeFromInventory(slot.itemKey);
            for (const name of names) store.addToInventory(exclusiveItemId(name), 1);
            engine.syncExclusiveGrants();
        },
    };
}

const lineOf = (said: readonly LogLine[], key: string) => said.find(line => line.key === key);

afterEach(() => resetGameplayRng());

describe('xpScale: more Exp. Points', () => {
    const paid = async (setup: Setup, skills: string[] = []) => {
        const f = floor(setup);
        f.hero.stats.iqSkills = skills;
        await f.engine.awardSharedExperience({ speciesName: 'Blissey', level: 100 });
        return { hero: f.earned(f.hero), partner: f.earned(f.partner), draws: f.stream.draws };
    };

    it('Growl-Scarf: Growlithe earns 12% more than the award, as in Explorers of Sky, and its partner the plain one', async () => {
        const plain = await paid({ leader: 'Growlithe' });
        const scarf = await paid({ leader: 'Growlithe', items: ['Growl-Scarf'] });
        expect(TUNING.expBoost).toBe(0.12);
        // Big enough that 12% is not the source table's 10%, whatever the rounding.
        expect(plain.hero).toBeGreaterThan(200);
        expect(Math.abs(scarf.hero - plain.hero * 1.12)).toBeLessThanOrEqual(1);
        expect(scarf.hero).toBeGreaterThan(plain.hero);
        expect(scarf.partner).toBe(plain.partner);
        expect(scarf.draws).toBe(plain.draws);
    });

    it('comes on top of Exp. Elite, each a share of the plain award, as in Explorers of Sky', async () => {
        const plain = await paid({ leader: 'Growlithe' });
        const both = await paid({ leader: 'Growlithe', items: ['Growl-Scarf'] }, ['Exp. Elite']);
        expect(Math.abs(both.hero - plain.hero * 1.22)).toBeLessThanOrEqual(1);
    });

    it('does nothing for a Pokémon it does not name', async () => {
        expect(await paid({ items: ['Growl-Scarf'] })).toEqual(await paid({}));
    });

    it('leaves Evolve Charm out: the source gives it no number, so it has no row (doc 88 §11.2)', () => {
        const rows = EXCLUSIVE_ITEMS_TABLE.filter(row => row.effect.kind === 'xpScale');
        expect(rows).toHaveLength(7);
        expect(rows.filter(row => !ITEM_REGISTRY[exclusiveItemId(row.name)]).map(row => row.name)).toEqual(['Evolve Charm']);
    });
});

describe('pokeDropUp: Poké from a foe the holder knocks out', () => {
    const WINS = TUNING.pokeDropChance - 0.01;
    const down = async (setup: Setup, killer: 'hero' | 'partner' = 'hero') => {
        const f = floor(setup);
        f.engine.setXpDisabled(true);
        f.enemy.stats.hp = 0;
        await f.engine.defeatEntity(f.enemy, f[killer]);
        return f;
    };

    it('Spring Bow: Spoink\'s knockout leaves one of the floor\'s piles, and the log names the item', async () => {
        const f = await down({ leader: 'Spoink', items: ['Spring Bow'], roll: WINS });
        expect(f.placed).toEqual([{ itemKey: POKE_MONEY_ITEM_ID, count: PILE }]);
        expect(lineOf(f.said, 'dungeon.log.item.exclusive-poke')?.params).toMatchObject({ item: 'Spring Bow', amount: PILE });
        // The box's roll, this one, and the pile's.
        expect(f.stream.draws).toBe(3);
    });

    it('stops at the chance, for one draw more than a floor without the item', async () => {
        const lost = await down({ leader: 'Spoink', items: ['Spring Bow'], roll: TUNING.pokeDropChance });
        expect(lost.placed).toEqual([]);
        expect(lost.stream.draws).toBe(2);
        const without = await down({ leader: 'Spoink', roll: WINS });
        expect(without.placed).toEqual([]);
        expect(without.stream.draws).toBe(1);
    });

    it('asks the Pokémon that made the knockout, not its team', async () => {
        const f = await down({ leader: 'Spoink', items: ['Spring Bow'], roll: WINS }, 'partner');
        expect(f.placed).toEqual([]);
        expect(f.stream.draws).toBe(1);
    });

    it('leaves none beside a box, and none off an expedition', async () => {
        const boxed = await down({ leader: 'Spoink', items: ['Spring Bow'], roll: 0.01 });
        expect(boxed.placed.map(item => item.itemKey)).toEqual([treasureBoxIdFrom('rattata')]);
        const elsewhere = await down({ leader: 'Spoink', items: ['Spring Bow'], roll: WINS, boxes: 0 });
        expect(elsewhere.placed).toEqual([]);
        expect(elsewhere.stream.draws).toBe(0);
    });

    it('pays our own knockout the floor host resolved, by the same roll', async () => {
        const f = floor({ leader: 'Spoink', items: ['Spring Bow'], roll: WINS });
        await f.engine.settleOwnOrderedKill({
            species: 'Rattata', level: LEVEL, moves: [], position: { x: 4, y: 2 }, isBoss: false, shiny: false,
        });
        expect(f.placed).toEqual([{ itemKey: POKE_MONEY_ITEM_ID, count: PILE }]);
    });
});

describe('AI Brooch (typeShiftResist)', () => {
    const SHIFTED = 'dungeon.log.item.exclusive-type-shift';
    const brooch = (over: Setup = {}) => floor({ ally: 'Porygon', items: ['AI Brooch'], ...over });

    it('turns Porygon into a Ghost once a Fighting move has hit it, and the next one does a fraction', () => {
        const bare = floor({ ally: 'Porygon' });
        const f = brooch();
        const first = f.strike(f.enemy, 'Karate Chop');
        expect(first.hit).toBe(true);
        // The hit that sets it off lands on Porygon's own type.
        expect(first.damage).toBe(bare.strike(bare.enemy, 'Karate Chop').damage);
        expect(first.typeEffectiveness).toBe(PMD_SUPER_EFFECTIVE);
        expect(first.typeShift).toBe('Ghost');
        expect(f.partner.stats.types).toEqual(['Ghost']);
        expect(lineOf(f.said, SHIFTED)?.params).toMatchObject({ item: 'AI Brooch', type: { key: 'dungeon.log.type.ghost' } });

        const second = f.strike(f.enemy, 'Karate Chop');
        expect(second.typeEffectiveness).toBe(PMD_IMMUNE);
        expect(second.damage / first.damage).toBeCloseTo(PMD_IMMUNE / PMD_SUPER_EFFECTIVE, 1);
        // The same type again is no news.
        expect(second.typeShift).toBeUndefined();
        expect(f.said.filter(line => line.key === SHIFTED)).toHaveLength(1);
        expect(bare.strike(bare.enemy, 'Karate Chop').typeEffectiveness).toBe(PMD_SUPER_EFFECTIVE);
        expect(bare.partner.stats.types).toEqual(['Normal']);
    });

    it('draws nothing of its own', () => {
        const draws = (items: string[]) => {
            const f = floor({ ally: 'Porygon', items });
            f.strike(f.enemy, 'Karate Chop');
            return f.stream.draws;
        };
        expect(draws(['AI Brooch'])).toBe(draws([]));
    });

    it('changes again with each move, and ends as the item leaves the bag', () => {
        const f = brooch();
        f.strike(f.enemy, 'Water Gun');
        expect(f.partner.stats.types).toEqual(['Grass']);
        expect(f.strike(f.enemy, 'Water Gun').typeEffectiveness).toBe(PMD_NOT_EFFECTIVE);
        expect(f.strike(f.enemy, 'Ember').typeEffectiveness).toBe(PMD_SUPER_EFFECTIVE);
        expect(f.partner.stats.types).toEqual(['Water']);
        f.hold();
        expect(f.partner.stats.types).toEqual(['Normal']);
        expect(f.partner.stats.typeShift).toBeUndefined();
        expect(f.strike(f.enemy, 'Karate Chop').typeEffectiveness).toBe(PMD_SUPER_EFFECTIVE);
    });

    it('takes turns with a Soak, the latest change winning (doc 98 §5)', () => {
        const f = brooch({ roll: 0 });
        f.strike(f.enemy, 'Soak');
        expect(liveTypes(f.partner)).toEqual(['Water']);
        // The hit lands on the Water type, then its answer takes the Soak off, with the item's line alone.
        expect(f.strike(f.enemy, 'Absorb')).toMatchObject({ typeEffectiveness: PMD_SUPER_EFFECTIVE, typeShift: 'Bug' });
        expect(liveTypes(f.partner)).toEqual(['Bug']);
        expect(f.partner.statuses).toEqual([]);
        expect(lineOf(f.said, 'dungeon.log.status.soaked.expired')).toBeUndefined();
        f.strike(f.enemy, 'Soak');
        expect(liveTypes(f.partner)).toEqual(['Water']);
        expect(f.strike(f.enemy, 'Ember')).toMatchObject({ typeEffectiveness: PMD_NOT_EFFECTIVE });
        expect(liveTypes(f.partner)).toEqual(['Water']);
        // Purely Water already, so the Soak stayed, and the item's type is back as it ends.
        f.engine.cureStatusOnEntity(f.partner, 'soaked');
        expect(liveTypes(f.partner)).toEqual(['Bug']);
    });

    it('takes its own same-type bonus with it: a Ghost Porygon\'s Swift is weaker', () => {
        const f = brooch();
        const before = f.strike(f.partner, 'Swift').damage;
        f.strike(f.enemy, 'Karate Chop');
        const after = f.strike(f.partner, 'Swift').damage;
        expect(after / before).toBeCloseTo(1 / 1.5, 1);
    });

    it('answers neither the regular attack nor a status move, and nobody else\'s hit', () => {
        const f = brooch();
        expect(f.strike(f.enemy).damage).toBeGreaterThan(0);
        f.strike(f.enemy, 'Growl');
        expect(f.partner.stats.types).toEqual(['Normal']);
        const other = brooch({ ally: 'Rattata' });
        other.strike(other.enemy, 'Karate Chop');
        expect(other.partner.stats.types).toEqual(['Normal']);
    });

    it('meets a multi-hit move with the new type from its second strike on', () => {
        const f = brooch();
        const factors: (number | undefined)[] = [];
        for (const resolve of CombatResolver.strikes(f.enemy, { type: 'attack', moveName: 'Double Kick' }, f.engine)) {
            factors.push(...resolve().filter(result => result.hit).map(result => result.typeEffectiveness));
        }
        expect(factors.length).toBeGreaterThan(1);
        expect(factors[0]).toBe(PMD_SUPER_EFFECTIVE);
        expect(new Set(factors.slice(1))).toEqual(new Set([PMD_IMMUNE]));
    });
});

it('covers every item of the three kinds the source gives a number', () => {
    const count = (kind: string) =>
        EXCLUSIVE_ITEMS_TABLE.filter(row => row.effect.kind === kind && ITEM_REGISTRY[exclusiveItemId(row.name)]).length;
    expect([count('xpScale'), count('pokeDropUp'), count('typeShiftResist')]).toEqual([6, 3, 1]);
});
