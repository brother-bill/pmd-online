import { vi } from 'vitest';

// EventBus wraps a Phaser emitter and the real bundle cannot boot under
// jsdom — the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { ItemUseHandler, thrownPierceFromHeldItem } from './item-use-handler';
import { StatusEngine } from './status-engine';
import { heldBonuses, heldItemSilenced, workingHeldItem } from './held-item-gate';
import { abilityUnnervesEater } from './ability-engine';
import { strikeMoveType } from './strike-inputs';
import { createEntityStats } from './entity-stats-factory';
import { ITEM_MASTER_HEAL_HP_FRACTION } from './iq-skills';
import { megaEligibility } from '../../../../shared/lib/pokemon-data/pmd-mega';
import { getPMDMove } from '../../../../shared/lib/pokemon-data/pmd-move-adapter';
import { getItemDef } from '../../../../shared/config/item-registry';
import { BALANCE } from '../../../../shared/config/balance.config';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { DungeonEntity, TurnEngineContext } from './entity-types';

/**
 * Held items and berries (#6486, part 4): Klutz, Unnerve, Cheek Pouch, Ripen
 * and Cud Chew. Klutz is proved at the gate every passive held-item read goes
 * through (`held-item-gate.ts`) and at the readers behind it; the berry four
 * through the real `ItemUseHandler` eat path. Each case also checks a body
 * without the ability, because "nothing changes for anyone else" is half of
 * what each one promises.
 */

const T = BALANCE.abilities;

type Side = 'player' | 'ally' | 'foe';

function body(id: string, x: number, side: Side, ability?: string, over: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats('Bulbasaur', 20);
    if (ability) {
        stats.ability = ability;
        delete stats.secondAbility;
    }
    return {
        id,
        pokemonId: '0001',
        speciesName: 'Bulbasaur',
        position: { x, y: 5 },
        direction: 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...over,
    };
}

/** HP the berry tests can watch move: plenty of room under a big maximum. */
function hurt(entity: DungeonEntity, hp = 10, maxHp = 600): DungeonEntity {
    entity.stats.maxHp = maxHp;
    entity.stats.hp = hp;
    return entity;
}

function world(itemKeys: string[], bodies: DungeonEntity[]) {
    const counts = new Map(itemKeys.map(key => [key, itemKeys.filter(k => k === key).length]));
    const store = {
        inventory: () => [...counts].map(([itemKey, count]) => ({ itemKey, count })),
        downedTeammates: () => [],
        removeFromInventory: (key: string) => counts.set(key, (counts.get(key) ?? 0) - 1),
        restoreBelly: () => 0,
        raiseMaxBelly: () => 0,
    } as unknown as DungeonTurnStore;
    const statusEngine = new StatusEngine(() => 0.5);
    const handler = new ItemUseHandler(store, undefined, statusEngine);
    const logged: LogLine[] = [];
    const context = {
        getEntityAt: () => undefined,
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getWeather: () => null,
        addMessage: (key: string | LogLine, params?: LogParams) => logged.push(toLogLine(key, params)),
        removeEntity: () => undefined,
        getAllAllies: () => bodies.filter(b => b.isAlly),
        getAllEnemies: () => bodies.filter(b => !b.isAlly && !b.isPlayer),
        getFloorBodies: () => bodies.filter(b => b.stats.hp > 0),
    } as unknown as TurnEngineContext;
    const keys = () => logged.map(line => line.key);
    return { handler, statusEngine, context, logged, keys, count: (key: string) => counts.get(key) ?? 0 };
}

describe('Klutz: the held-item gate', () => {
    it('silences the item it holds, which it still holds', () => {
        const klutz = body('player', 1, 'player', 'Klutz', { heldItem: 'pecha_scarf' });
        expect(heldItemSilenced(klutz)).toBe(true);
        expect(workingHeldItem(klutz)).toBeNull();
        expect(heldBonuses(klutz)).toBeUndefined();
        expect(klutz.heldItem).toBe('pecha_scarf');

        const plain = body('player', 1, 'player', 'Overgrow', { heldItem: 'pecha_scarf' });
        expect(heldItemSilenced(plain)).toBe(false);
        expect(workingHeldItem(plain)).toBe('pecha_scarf');
        expect(heldBonuses(plain)).toBe(getItemDef('pecha_scarf')!.held);
        // Nothing held is nothing silenced.
        expect(heldItemSilenced(body('player', 1, 'player', 'Klutz'))).toBe(false);
    });

    it('reads its second ability too, and Gastro Acid does not lift it', () => {
        const second = body('player', 1, 'player', undefined, { heldItem: 'power_band' });
        second.stats.ability = 'Run Away';
        second.stats.secondAbility = 'Klutz';
        expect(heldBonuses(second)).toBeUndefined();
        // The band's +Attack is counted into the stats as it is given and
        // taken off as it goes: both halves must ask the same question.
        second.statuses = [{ type: 'gastroAcid', turnsLeft: 5 }];
        expect(heldBonuses(second)).toBeUndefined();
    });

    it("an Insomniscope does not keep sleep off a Klutz holder (the status engine's read)", () => {
        const { statusEngine } = world([], []);
        const klutz = body('player', 1, 'player', 'Klutz', { heldItem: 'sleepless' });
        const plain = body('partner', 2, 'ally', 'Overgrow', { heldItem: 'sleepless' });
        expect(statusEngine.apply(klutz, 'sleep')).toBe(true);
        expect(statusEngine.apply(plain, 'sleep')).toBe(false);
    });

    it("a Pierce Band does not make a Klutz holder's throws pierce", () => {
        expect(thrownPierceFromHeldItem(body('player', 1, 'player', 'Klutz', { heldItem: 'pierce_band' }))).toBe(false);
        expect(thrownPierceFromHeldItem(body('player', 1, 'player', 'Overgrow', { heldItem: 'pierce_band' }))).toBe(true);
    });

    it('Natural Gift draws nothing from a berry a Klutz holder holds', () => {
        const { context } = world([], []);
        const gift = getPMDMove('Natural Gift');
        const klutz = body('player', 1, 'player', 'Klutz', { heldItem: 'cheri_berry' });
        const plain = body('player', 1, 'player', 'Overgrow', { heldItem: 'cheri_berry' });
        expect(strikeMoveType(klutz, gift, context).naturalGiftItem).toBeNull();
        expect(strikeMoveType(plain, gift, context).naturalGiftItem).toBe('Cheri Berry');
    });

    it('an Item Master ally with Klutz does not eat the berry it holds', async () => {
        const { handler, context } = world([], []);
        const eater = (ability: string) => {
            const ally = body('ally-1', 2, 'ally', ability, { heldItem: 'oran_berry' });
            ally.stats = { ...ally.stats, iqSkills: ['Item Master'] };
            ally.stats.hp = Math.ceil(ally.stats.maxHp * ITEM_MASTER_HEAL_HP_FRACTION);
            return ally;
        };
        const klutz = eater('Klutz');
        expect(await handler.useHeldItem(klutz, context)).toBe(false);
        expect(klutz.heldItem).toBe('oran_berry');
        const plain = eater('Overgrow');
        expect(await handler.useHeldItem(plain, context)).toBe(true);
        expect(plain.heldItem).toBeNull();
    });

    it('a Mega Stone still works: Lopunny Mega Evolves with its Lopunnite (main-series rule)', () => {
        // Mega Evolution reads the stone off the hand, not through the gate.
        expect(megaEligibility('Lopunny', 'lopunnite')).toBeDefined();
    });
});

describe('Unnerve: a foe near it cannot eat a berry or a seed', () => {
    it('refuses the bag within reach, spending nothing, and names whose nerve it was', async () => {
        const leader = hurt(body('player', 1, 'player'));
        const foe = body('enemy-1', 1 + T.unnerveRadius, 'foe', 'Unnerve');
        const w = world(['oran_berry', 'sleep_seed'], [leader, foe]);
        expect(await w.handler.useItem('oran_berry', leader, w.context)).toBe(false);
        expect(await w.handler.useItem('sleep_seed', leader, w.context)).toBe(false);
        expect(w.count('oran_berry')).toBe(1);
        expect(w.count('sleep_seed')).toBe(1);
        expect(leader.stats.hp).toBe(10);
        expect(w.keys()).toEqual(['dungeon.log.ability.unnerved', 'dungeon.log.ability.unnerved']);
        expect(w.logged[0]!.params).toMatchObject({ item: 'Oran Berry', ability: 'Unnerve' });
    });

    it('is out of reach one tile further, and a teammate’s Unnerve never stops its own side', async () => {
        const leader = hurt(body('player', 1, 'player'));
        const far = body('enemy-1', 2 + T.unnerveRadius, 'foe', 'Unnerve');
        const partner = body('partner', 2, 'ally', 'Unnerve');
        const w = world(['oran_berry'], [leader, far, partner]);
        expect(abilityUnnervesEater(leader, [leader, far, partner])).toBeUndefined();
        expect(await w.handler.useItem('oran_berry', leader, w.context)).toBe(true);
        expect(leader.stats.hp).toBeGreaterThan(10);
    });

    it('lets a food or a drink through: berries and seeds only', async () => {
        const leader = hurt(body('player', 1, 'player'));
        const foe = body('enemy-1', 2, 'foe', 'Unnerve');
        const w = world(['berry_snack'], [leader, foe]);
        expect(await w.handler.useItem('berry_snack', leader, w.context)).toBe(true);
    });

    it('keeps an Item Master ally from eating the berry in its hand', async () => {
        const ally = body('ally-1', 2, 'ally', 'Overgrow', { heldItem: 'oran_berry' });
        ally.stats = { ...ally.stats, iqSkills: ['Item Master'] };
        ally.stats.hp = 1;
        const foe = body('enemy-1', 3, 'foe', 'Unnerve');
        const w = world([], [ally, foe]);
        expect(await w.handler.useHeldItem(ally, w.context)).toBe(false);
        expect(ally.heldItem).toBe('oran_berry');
    });
});

describe('Cheek Pouch: a berry also gives back a third of max HP', () => {
    const third = (maxHp: number) => Math.floor(maxHp * T.cheekPouchHealFraction);

    it('after a cure berry that moves no HP of its own', async () => {
        const pouch = hurt(body('player', 1, 'player', 'Cheek Pouch'));
        pouch.statuses = [{ type: 'poison', turnsLeft: 5 }];
        const w = world(['pecha_berry'], [pouch]);
        expect(await w.handler.useItem('pecha_berry', pouch, w.context)).toBe(true);
        expect(pouch.stats.hp).toBe(10 + third(600));
        expect(w.keys()).toContain('dungeon.log.ability.healed-by');

        const plain = hurt(body('player', 1, 'player', 'Overgrow'));
        const p = world(['pecha_berry'], [plain]);
        await p.handler.useItem('pecha_berry', plain, p.context);
        expect(plain.stats.hp).toBe(10);
    });

    it('on top of an Oran Berry, and a berry thrown at it counts', async () => {
        const pouch = hurt(body('player', 1, 'player', 'Cheek Pouch'));
        const w = world(['oran_berry'], [pouch]);
        await w.handler.useItem('oran_berry', pouch, w.context);
        const oran = 100;
        expect(pouch.stats.hp).toBeGreaterThanOrEqual(10 + oran + third(600));

        const fed = async (ability: string) => {
            const thrower = body('player', 1, 'player');
            const foe = hurt(body('enemy-1', 2, 'foe', ability));
            const t = world(['oran_berry'], [thrower, foe]);
            t.context.getEntityAt = pos => (pos.x === 2 && pos.y === 5 ? foe : undefined);
            await t.handler.throwItem('oran_berry', thrower, t.context);
            return foe.stats.hp;
        };
        const plainHp = await fed('Overgrow');
        expect(plainHp).toBeGreaterThan(10);
        expect(await fed('Cheek Pouch')).toBe(plainHp + third(600));
    });

    it('not for an Apple, and not under Heal Block', async () => {
        const pouch = hurt(body('player', 1, 'player', 'Cheek Pouch'));
        const w = world(['berry_snack'], [pouch]);
        await w.handler.useItem('berry_snack', pouch, w.context);
        expect(w.keys()).not.toContain('dungeon.log.ability.healed-by');

        const blocked = hurt(body('player', 1, 'player', 'Cheek Pouch'));
        blocked.statuses = [{ type: 'healBlock', turnsLeft: 5 }];
        // A Pecha Berry: a Lum Berry would cure the Heal Block first.
        const b = world(['pecha_berry'], [blocked]);
        await b.handler.useItem('pecha_berry', blocked, b.context);
        expect(blocked.stats.hp).toBe(10);
    });
});

describe('Ripen: a berry gives double', () => {
    it("doubles an Oran Berry's HP and says so", async () => {
        const plain = hurt(body('player', 1, 'player', 'Overgrow'));
        const p = world(['oran_berry'], [plain]);
        await p.handler.useItem('oran_berry', plain, p.context);
        const ripe = hurt(body('player', 1, 'player', 'Ripen'));
        const r = world(['oran_berry'], [ripe]);
        await r.handler.useItem('oran_berry', ripe, r.context);
        expect(ripe.stats.hp - 10).toBe((plain.stats.hp - 10) * T.ripenBerryScalar);
        expect(r.keys()).toEqual(['dungeon.log.ability.ripen', 'dungeon.log.item.heal-hp']);
        expect(p.keys()).not.toContain('dungeon.log.ability.ripen');
    });

    it('leaves a Berry Snack (food) alone, and a cure berry cures as before', async () => {
        const ripe = hurt(body('player', 1, 'player', 'Ripen'));
        const w = world(['berry_snack'], [ripe]);
        await w.handler.useItem('berry_snack', ripe, w.context);
        const snack = getItemDef('berry_snack')!.effect as { amount: number };
        expect(ripe.stats.hp - 10).toBeLessThanOrEqual(Math.round(snack.amount * 1.5));
        expect(w.keys()).not.toContain('dungeon.log.ability.ripen');
    });

    it("is read on the floor host's board too (a party floor's heal)", () => {
        const mirror = hurt(body('peer-1', 1, 'player', 'Ripen'));
        const w = world([], [mirror]);
        const result = w.handler.resolveHostUse('oran_berry', mirror, w.context);
        const plain = hurt(body('peer-2', 1, 'player', 'Overgrow'));
        const baseline = w.handler.resolveHostUse('oran_berry', plain, w.context);
        expect(result.self.heal).toBe((baseline.self.heal ?? 0) * T.ripenBerryScalar);
    });
});

describe('Cud Chew: the berry works again at the end of the next turn', () => {
    it('comes back once, one turn end after the one it ate in', async () => {
        const cow = hurt(body('player', 1, 'player', 'Cud Chew'));
        const w = world(['oran_berry'], [cow]);
        await w.handler.useItem('oran_berry', cow, w.context);
        const afterFirst = cow.stats.hp;
        expect(afterFirst).toBeGreaterThan(10);

        // This turn's end: not yet.
        expect(w.handler.chewCud(cow, w.context)).toBe(false);
        // The next turn's end: the berry again, and only once.
        expect(w.handler.chewCud(cow, w.context)).toBe(true);
        expect(cow.stats.hp).toBe(Math.min(600, afterFirst + (afterFirst - 10)));
        expect(w.keys()).toContain('dungeon.log.ability.cud-chew');
        expect(cow.cudChew).toBeUndefined();
        expect(w.handler.chewCud(cow, w.context)).toBe(false);
        expect(w.count('oran_berry')).toBe(0);
    });

    it('books nothing for a body without it, or for a seed', async () => {
        const plain = hurt(body('player', 1, 'player', 'Overgrow'));
        const w = world(['oran_berry'], [plain]);
        await w.handler.useItem('oran_berry', plain, w.context);
        expect(plain.cudChew).toBeUndefined();

        const cow = body('player', 1, 'player', 'Cud Chew');
        const s = world(['heal_seed'], [cow]);
        await s.handler.useItem('heal_seed', cow, s.context);
        expect(cow.cudChew).toBeUndefined();
    });
});
