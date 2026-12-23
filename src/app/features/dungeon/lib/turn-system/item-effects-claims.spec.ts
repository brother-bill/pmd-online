import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle cannot boot under
// jsdom: the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { ItemUseHandler } from './item-use-handler';
import { PPTracker } from './pp-tracker';
import { StatusEngine, curableByWonderTile, hasStatus } from './status-engine';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import {
    ITEM_MASTER_HEAL_HP_FRACTION,
    PP_SAVER_CHANCE,
    iqBellyCapMultiplier,
    iqBellyDrainSteps,
    iqHealMultiplier,
    iqMultitalentBonus,
} from './iq-skills';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { DungeonTurnStore } from './dungeon-turn.store';
import {
    GUMMI_DUNGEON_BELLY,
    describeItem,
    getItemDef,
} from '../../../../shared/config/item-registry';
import { BALANCE } from '../../../../shared/config/balance.config';
import { IQ_SKILL_EFFECTS } from '../../../../shared/lib/pokemon-data/pmd-iq-effects';
import { gummiIqGain, iqGainFor } from '../../../../shared/lib/pokemon-data/pmd-gummi';
import type { TypeName } from '@pkmn/data';
import { cafeMealBellyDrainSteps } from '../../../../shared/lib/cafe-meal/cafe-meal';
import { EventBus, AppEvents } from '../../../../shared/events';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLog } from '../../../../../testing/log-text';
import type { StatusType } from '../../../../shared/types/status';
import { ColosseumSim } from '../../../colosseum/lib/colosseum-sim';
import { COLOSSEUM_CONSUMABLES } from '../../../colosseum/lib/colosseum-consumables';
import type { ColosseumMatchup } from '../../../colosseum/lib/colosseum-types';

/**
 * Item effects against the claims made about them (#5448, area 2, and area
 * 1's "seeds, berries, orbs do what their descriptions say").
 *
 * One `it` per claim. Each title names WHERE the claim lives (the Info text
 * `describeItem` builds, an IQ skill line in `pmd-iq-effects.ts`, a BALANCE
 * docstring, a wiki line, doc 06 or doc 07) and the body asserts what the
 * code ACTUALLY does. Where the two disagree and the code is the side in
 * question, the test pins today's behavior and says "FLEET_TICKET" in its
 * title: when the ticket lands, that test is the one to flip.
 *
 * The effects run through the real `ItemUseHandler`, `StatusEngine`,
 * `PPTracker` and (for the Reviver Seed and the belly ceiling) the real
 * `TurnEngine`. Only the turn store is a stand-in, because it is a signal
 * store; its belly keeps the real cap (`restoreBelly` clamps to `maxBelly`).
 */

afterEach(() => resetGameplayRng());

/**
 * The sentence `describeItem` adds for a berry, seed or drink: eaten from
 * the bag it also restores `BALANCE.eatenItemBelly` (eaten-item-belly.spec.ts).
 */
const ATE_BELLY = ` Used in a dungeon, it also restores ${BALANCE.eatenItemBelly} belly.`;

/** Feed the gameplay stream (`chance`, `pick`) these numbers, in order. */
function draws(...values: number[]): void {
    let i = 0;
    setGameplayRng(() => values[Math.min(i++, values.length - 1)]!);
}

function body(id: string, overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id,
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 5, y: 5 },
        direction: 'down',
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle', 'Thunder Shock'],
        isPlayer: id === 'player',
        isAlly: id.startsWith('ally'),
        isBoss: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as DungeonEntity;
}

function harness(items: string[], options: { belly?: number; maxBelly?: number; allies?: DungeonEntity[] } = {}) {
    const inventory = items.map(itemKey => ({ itemKey, count: 5 }));
    const belly = { now: options.belly ?? 50, max: options.maxBelly ?? 100 };
    let endReason: string | null = null;
    let stickyInBag = 0;
    const store = {
        inventory: () => inventory,
        removeFromInventory: (key: string) => {
            const entry = inventory.find(i => i.itemKey === key);
            if (entry) entry.count -= 1;
        },
        restoreBelly: (amount: number) => {
            const before = belly.now;
            belly.now = Math.min(belly.max, belly.now + amount);
            return belly.now - before;
        },
        setEndReason: (reason: string) => void (endReason = reason),
        cleanseStickyItems: () => {
            const freed = stickyInBag;
            stickyInBag = 0;
            return freed;
        },
        terrainData: () => null,
        markExplored: () => undefined,
    } as unknown as DungeonTurnStore;
    const pp = new PPTracker();
    const status = new StatusEngine(() => 0.5);
    const handler = new ItemUseHandler(store, pp, status);
    const messages: string[] = [];
    const allies = options.allies ?? [];
    const context = {
        addMessage: pushLog(messages),
        getEntityAt: () => undefined,
        isWalkable: () => true,
        getAllAllies: () => allies,
        getAllEnemies: () => [],
        isMpPuppet: () => false,
    } as unknown as TurnEngineContext;
    return {
        handler,
        pp,
        status,
        context,
        messages,
        belly,
        endReason: () => endReason,
        setStickyInBag: (n: number) => void (stickyInBag = n),
    };
}

const statusTypes = (entity: DungeonEntity): StatusType[] => (entity.statuses ?? []).map(s => s.type);

// ─── HP, belly and the grimy roll ───────────────────────────────────────────

describe('heal-hp (Oran Berry, Sitrus Berry, Berry Snack)', () => {
    it('Info text "Restores 100 HP." (describeItem): heals 100, never past max, and the log says what it healed', async () => {
        expect(describeItem('oran_berry')).toMatch(/^Restores 100 HP\./);
        const eater = body('player');
        eater.stats.hp = 1;
        const h = harness(['oran_berry', 'oran_berry']);
        expect(await h.handler.useItem('oran_berry', eater, h.context)).toBe(true);
        expect(eater.stats.hp).toBe(Math.min(eater.stats.maxHp, 101));

        eater.stats.hp = eater.stats.maxHp - 3;
        h.messages.length = 0;
        await h.handler.useItem('oran_berry', eater, h.context);
        expect(eater.stats.hp).toBe(eater.stats.maxHp);
        expect(h.messages.join('\n')).toContain('Restored 3 HP.');
    });

    it('IQ line "Healing moves and HP-restoring items heal it 15% more." (pmd-iq-effects Wise Healer): an Oran Berry heals 115', async () => {
        expect(IQ_SKILL_EFFECTS['Wise Healer']).toContain('15% more');
        const eater = body('player');
        eater.stats.iqSkills = ['Wise Healer'];
        eater.stats.maxHp = 500;
        eater.stats.hp = 1;
        expect(iqHealMultiplier(eater)).toBe(1.15);
        const h = harness(['oran_berry']);
        await h.handler.useItem('oran_berry', eater, h.context);
        expect(eater.stats.hp).toBe(1 + 115);
    });

    it('Heal Block holds an eaten berry back (item-use-handler, EoS dungeon moves 2/2): eaten, nothing restored', async () => {
        const eater = body('player', { statuses: [{ type: 'healBlock', turnsLeft: 5 }] });
        eater.stats.hp = 1;
        const h = harness(['oran_berry']);
        expect(await h.handler.useItem('oran_berry', eater, h.context)).toBe(true);
        expect(eater.stats.hp).toBe(1);
    });

    it('FLEET_TICKET: the floor host resolving a party member’s own berry (resolveHostUse) heals through Heal Block', () => {
        const eater = body('player', { statuses: [{ type: 'healBlock', turnsLeft: 5 }] });
        eater.stats.hp = 1;
        const h = harness([]);
        const result = h.handler.resolveHostUse('oran_berry', eater, h.context);
        // The local path above heals 0; this one reports the whole gap.
        expect(result.self.heal).toBe(eater.stats.maxHp - 1);
    });
});

describe('heal-belly (Apple, Big Apple, Grimy Food)', () => {
    it('Info text "Restores 50 belly." (describeItem): fills 50, never past the run’s max belly', async () => {
        expect(describeItem('apple_red')).toBe('Restores 50 belly. Eaten with a full belly, it raises max belly by 5 for the rest of the expedition (up to 200).');
        const h = harness(['apple_red', 'apple_red'], { belly: 10, maxBelly: 100 });
        await h.handler.useItem('apple_red', body('player'), h.context);
        expect(h.belly.now).toBe(60);
        await h.handler.useItem('apple_red', body('player'), h.context);
        expect(h.belly.now).toBe(100);
    });

    it('FLEET_TICKET: the belly log prints the nominal amount even when the belly was capped (heal-hp prints what healed)', async () => {
        const h = harness(['big_apple'], { belly: 95, maxBelly: 100 });
        await h.handler.useItem('big_apple', body('player'), h.context);
        expect(h.belly.now).toBe(100);
        expect(h.messages.join('\n')).toContain('Belly restored by 100.');
    });

    it('Grimy Food Info text names all three outcomes and the chance (describeItem; was "poison or sleep")', () => {
        expect(describeItem('grimy_food')).toBe(
            `Restores 30 belly — grimy: a ${Math.round(BALANCE.grimyStatusChance * 100)}% chance it leaves the eater poisoned, asleep or muzzled.`,
        );
    });

    it.each<[StatusType, number]>([
        ['poison', 0.1],
        ['sleep', 0.5],
        ['muzzled', 0.9],
    ])(
        'Grimy Food can leave %s (stale "poison or sleep": BALANCE.grimyStatusChance docstring, wiki Grimy Trap line)',
        async (status, pickDraw) => {
            const eater = body('player');
            const h = harness(['grimy_food']);
            draws(0, pickDraw); // the risk fires, then `pick` over the pool
            await h.handler.useItem('grimy_food', eater, h.context);
            expect(statusTypes(eater)).toEqual([status]);
        },
    );

    it(`Grimy Food fires at BALANCE.grimyStatusChance (${BALANCE.grimyStatusChance}): a draw at the chance is clean`, async () => {
        const eater = body('player');
        const h = harness(['grimy_food']);
        draws(BALANCE.grimyStatusChance);
        await h.handler.useItem('grimy_food', eater, h.context);
        expect(statusTypes(eater)).toEqual([]);
    });

    it('IQ line "Half the time it shrugs off what spoiled food would do" (Survivalist; BALANCE "Survivalist IQ halves it")', async () => {
        const shrugs = body('player');
        shrugs.stats.iqSkills = ['Survivalist'];
        const h = harness(['grimy_food', 'grimy_food']);
        draws(0, 0.49); // fires, then the 50% resist succeeds
        await h.handler.useItem('grimy_food', shrugs, h.context);
        expect(statusTypes(shrugs)).toEqual([]);

        const unlucky = body('player');
        unlucky.stats.iqSkills = ['Survivalist'];
        draws(0, 0.5, 0.1); // fires, the resist fails, poison
        await h.handler.useItem('grimy_food', unlucky, h.context);
        expect(statusTypes(unlucky)).toEqual(['poison']);
    });
});

// ─── PP ─────────────────────────────────────────────────────────────────────

describe('restore-pp (Elixir, Leppa Berry, Max Elixir) and the PP tracker', () => {
    it('Info text "Restores 10 PP to one move." (describeItem): one move, +10, capped at its max', async () => {
        expect(describeItem('elixir')).toBe(`Restores 10 PP to one move.${ATE_BELLY}`);
        const eater = body('player');
        const h = harness(['elixir']);
        h.pp.initEntity('player', ['Tackle', 'Thunder Shock']);
        const [tackle, shock] = h.pp.getMoveSlotsForEntity('player')!;
        for (let i = 0; i < tackle!.maxPp; i++) h.pp.deductPP('player', 'Tackle');
        h.pp.deductPP('player', 'Thunder Shock');
        await h.handler.useItem('elixir', eater, h.context, undefined, 'Tackle');
        const after = h.pp.getMoveSlotsForEntity('player')!;
        expect(after[0]!.currentPp).toBe(Math.min(tackle!.maxPp, 10));
        expect(after[1]!.currentPp).toBe(shock!.maxPp - 1);
    });

    it('Info text "Restores all PP for every move." (describeItem, Max Elixir)', async () => {
        expect(describeItem('max_elixir')).toBe(`Restores all PP for every move.${ATE_BELLY}`);
        const h = harness(['max_elixir']);
        h.pp.initEntity('player', ['Tackle', 'Thunder Shock']);
        h.pp.drainPP('player', 'Tackle');
        h.pp.drainPP('player', 'Thunder Shock');
        await h.handler.useItem('max_elixir', body('player'), h.context);
        for (const slot of h.pp.getMoveSlotsForEntity('player')!) expect(slot.currentPp).toBe(slot.maxPp);
    });

    it('FLEET_TICKET: a Leppa Berry (a berry, eaten) logs the drink line "drank the Leppa Berry"', async () => {
        const h = harness(['leppa_berry']);
        h.pp.initEntity('player', ['Tackle']);
        h.pp.deductPP('player', 'Tackle');
        await h.handler.useItem('leppa_berry', body('player'), h.context);
        expect(h.messages.join('\n')).toContain('drank the Leppa Berry');
    });

    it('IQ line "Every one of its moves gets 5 more maximum PP." (Multitalent): +5 max, and it starts full', () => {
        const holder = body('player');
        holder.stats.iqSkills = ['Multitalent'];
        const pp = new PPTracker();
        pp.initEntity('player', ['Tackle'], iqMultitalentBonus(holder));
        const plain = new PPTracker();
        plain.initEntity('player', ['Tackle']);
        const [boosted] = pp.getMoveSlotsForEntity('player')!;
        expect(boosted!.maxPp).toBe(plain.getMoveSlotsForEntity('player')![0]!.maxPp + 5);
        expect(boosted!.currentPp).toBe(boosted!.maxPp);
    });

    it('IQ line "Now and then (8% of the time) a move it uses costs no PP." (PP Saver)', () => {
        expect(IQ_SKILL_EFFECTS['PP Saver']).toContain('8%');
        expect(PP_SAVER_CHANCE).toBe(0.08);
    });
});

// ─── Cures, and the Wonder Tile ─────────────────────────────────────────────

describe('cure-status (berries, Heal Seed, Eyedrop Seed) and doc 07', () => {
    it('Info text "Cures poison and bad poison." (describeItem, Pecha; doc 06 §2 said "cure poison"; was the raw id "badPoison")', async () => {
        expect(describeItem('pecha_berry')).toMatch(/^Cures poison and bad poison\./);
        const eater = body('player', { statuses: [{ type: 'badPoison', turnsLeft: 99 }] });
        const h = harness(['pecha_berry']);
        await h.handler.useItem('pecha_berry', eater, h.context);
        expect(statusTypes(eater)).toEqual(['poisonGuard']);
    });

    it('Info text "Cures sleep and yawning." (describeItem, Chesto; doc 06 §2 said "cure sleep")', async () => {
        expect(describeItem('chesto_berry')).toMatch(/^Cures sleep and yawning\./);
        const eater = body('player', { statuses: [{ type: 'yawn', turnsLeft: 2 }] });
        const h = harness(['chesto_berry']);
        await h.handler.useItem('chesto_berry', eater, h.context);
        expect(statusTypes(eater)).toEqual(['sleepGuard']);
    });

    it('held immunity text spells statuses as words (describeItem, Pecha Scarf and Insomniscope)', () => {
        expect(describeItem('pecha_scarf')).toContain('blocks poison/bad poison');
        expect(describeItem('sleepless')).toContain('blocks sleep/yawning');
    });

    it.each(['heal_seed', 'lum_berry'])(
        '%s "Cures every status condition." cures the afflictions and keeps the eater’s own Protect, Reflect, Safeguard, Slip and Invisible (owner, 2026-12-19, doc 06 §3.12)',
        async item => {
            expect(describeItem(item)).toMatch(/^Cures every status condition\./);
            const eater = body('player', {
                statuses: [
                    { type: 'poison', turnsLeft: 99 },
                    { type: 'reflect', turnsLeft: 5 },
                    { type: 'protect', turnsLeft: 2 },
                    { type: 'safeguard', turnsLeft: 5 },
                    { type: 'slip', turnsLeft: -1 },
                    { type: 'invisible', turnsLeft: 10 },
                ],
            });
            const h = harness([item]);
            await h.handler.useItem(item, eater, h.context);
            expect(statusTypes(eater).filter(type => type !== 'lumGuard')).toEqual(['reflect', 'protect', 'safeguard', 'slip', 'invisible']);
        },
    );

    it('…as the team cures keep them (StatusEngine.cureAfflictions, Heal Bell and the rest)', () => {
        const holder = body('player', {
            statuses: [
                { type: 'poison', turnsLeft: 99 },
                { type: 'reflect', turnsLeft: 5 },
            ],
        });
        new StatusEngine(() => 0.5).cureAfflictions(holder);
        expect(statusTypes(holder)).toEqual(['reflect']);
    });

    it('a Heal Seed with only a boon present is still eaten, keeps it and says nothing happened', async () => {
        const eater = body('player', { statuses: [{ type: 'reflect', turnsLeft: 5 }] });
        const h = harness(['heal_seed']);
        expect(await h.handler.useItem('heal_seed', eater, h.context)).toBe(true);
        expect(statusTypes(eater)).toEqual(['reflect']);
        expect(h.messages.join('\n')).toContain('Nothing happened');
    });

    it('doc 07 §1 cure column (corrected): the Heal Seed and the Lum Berry cure every afflicting row', async () => {
        for (const item of ['heal_seed', 'lum_berry']) {
            for (const type of ['sleep', 'poison', 'badPoison', 'burn', 'paralysis', 'freeze', 'confusion', 'yawn'] as StatusType[]) {
                const eater = body('player', { statuses: [{ type, turnsLeft: 3 }] });
                const h = harness([item]);
                await h.handler.useItem(item, eater, h.context);
                expect(statusTypes(eater), `${item} on ${type}`).toEqual(item === 'lum_berry' ? ['lumGuard'] : []);
            }
        }
    });

    it('BALANCE.nappingTurns docstring: a Heal Seed cuts a nap short and forfeits its full-HP payout', async () => {
        const napper = body('player', { statuses: [{ type: 'napping', turnsLeft: 2 }] });
        napper.stats.hp = 1;
        const h = harness(['heal_seed']);
        await h.handler.useItem('heal_seed', napper, h.context);
        expect(statusTypes(napper)).toEqual([]);
        expect(napper.stats.hp).toBe(1);
    });

    it('BALANCE.blinkerTurns docstring: the answer to Blinker is an Eyedrop Seed, a Heal Seed or a Wonder Tile', async () => {
        for (const item of ['eyedrop_seed', 'heal_seed']) {
            const eater = body('player', { statuses: [{ type: 'blinker', turnsLeft: 15 }] });
            const h = harness([item]);
            await h.handler.useItem(item, eater, h.context);
            expect(statusTypes(eater), item).toEqual([]);
        }
        expect(curableByWonderTile('blinker')).toBe(true);
    });

    it('doc 07 §5 / wiki "The Wonder Tile": timed afflictions go, poison, burn and the holder’s guards stay', () => {
        for (const type of ['sleep', 'paralysis', 'confusion', 'yawn', 'muzzled'] as StatusType[]) {
            expect(curableByWonderTile(type), type).toBe(true);
        }
        for (const type of ['poison', 'badPoison', 'burn', 'leechSeed', 'reflect', 'protect', 'safeguard'] as StatusType[]) {
            expect(curableByWonderTile(type), type).toBe(false);
        }
        // "EoS wipes the lot, and so do we" (BALANCE docstring).
        expect(BALANCE.wonderTileMaxStatusesCured).toBeGreaterThanOrEqual(99);
    });

    it('BALANCE.muzzledTurns docstring "cannot eat": a berry is refused unspent, an orb still works', async () => {
        const muzzled = body('player', { statuses: [{ type: 'muzzled', turnsLeft: 12 }] });
        muzzled.stats.hp = 1;
        const h = harness(['oran_berry', 'escape_orb']);
        expect(await h.handler.useItem('oran_berry', muzzled, h.context)).toBe(false);
        expect(muzzled.stats.hp).toBe(1);
        expect(await h.handler.useItem('escape_orb', muzzled, h.context)).toBe(true);
        expect(h.endReason()).toBe('escape');
    });
});

// ─── Permanent stats, levels, stages, speed ─────────────────────────────────

describe('vitamins, levels, stages and travel speed', () => {
    it('Info text "Permanently raises Attack by 1." (describeItem, Protein): +1 now, in combat too, and the boost is announced for the save', async () => {
        expect(describeItem('protein')).toBe(`Permanently raises Attack by 1.${ATE_BELLY}`);
        const eater = body('player');
        const atk = eater.stats.atk;
        const boosts: unknown[] = [];
        const off = (data: unknown) => boosts.push(data);
        EventBus.on(AppEvents.ITEM_STAT_BOOST, off);
        const h = harness(['protein']);
        await h.handler.useItem('protein', eater, h.context);
        EventBus.off(AppEvents.ITEM_STAT_BOOST, off);
        expect(eater.stats.atk).toBe(atk + 1);
        expect(eater.stats.combatBonuses?.atk).toBe(1);
        expect(boosts).toEqual([{ entityId: 'player', stat: 'atk', amount: 1 }]);
    });

    it(`Info text "Permanently raises max HP by ${BALANCE.lifeSeedMaxHp}." (Life Seed, BALANCE "PMD's own +5"): max and current both rise`, async () => {
        expect(describeItem('life_seed')).toBe(`Permanently raises max HP by ${BALANCE.lifeSeedMaxHp}.${ATE_BELLY}`);
        const eater = body('player');
        const { hp, maxHp } = eater.stats;
        const h = harness(['life_seed']);
        await h.handler.useItem('life_seed', eater, h.context);
        expect(eater.stats.maxHp).toBe(maxHp + BALANCE.lifeSeedMaxHp);
        expect(eater.stats.hp).toBe(hp + BALANCE.lifeSeedMaxHp);
    });

    it.each([
        ['joy_seed', 1],
        ['golden_seed', BALANCE.goldenSeedLevels],
        ['doom_seed', -1],
    ] as const)('Info text for %s: the level moves by %i', async (item, delta) => {
        const eater = body('player');
        const level = eater.stats.level;
        const h = harness([item]);
        await h.handler.useItem(item, eater, h.context);
        expect(eater.stats.level).toBe(level + delta);
    });

    it(`Info text "Raises the eater's Attack and Sp. Attack by ${BALANCE.violentSeedStages} stages" (Violent Seed)`, async () => {
        expect(describeItem('violent_seed')).toContain(`by ${BALANCE.violentSeedStages} stages`);
        const eater = body('player');
        const h = harness(['violent_seed']);
        await h.handler.useItem('violent_seed', eater, h.context);
        expect(eater.stats.statStages.atk).toBe(10 + BALANCE.violentSeedStages);
        expect(eater.stats.statStages.spAtk).toBe(10 + BALANCE.violentSeedStages);
    });

    it(`Info text "Lowers Defense and Sp. Defense by ${BALANCE.vileSeedStages} stages" (Vile Seed)`, async () => {
        const eater = body('player');
        const h = harness(['vile_seed']);
        await h.handler.useItem('vile_seed', eater, h.context);
        expect(eater.stats.statStages.def).toBe(10 - BALANCE.vileSeedStages);
        expect(eater.stats.statStages.spDef).toBe(10 - BALANCE.vileSeedStages);
    });

    it(`Info text (Quick Seed): double travel speed for BALANCE.travelSpeedBoostTurns (${BALANCE.travelSpeedBoostTurns}) turns, not "the rest of the floor"`, async () => {
        expect(describeItem('quick_seed')).toBe(
            `Gives the eater double travel speed for ${BALANCE.travelSpeedBoostTurns} turns.${ATE_BELLY}`,
        );
        const eater = body('player');
        eater.playSpeedUpAnim = () => Promise.resolve();
        const h = harness(['quick_seed']);
        await h.handler.useItem('quick_seed', eater, h.context);
        expect(eater.stats.travelSpeed).toBe(BALANCE.itemTravelSpeedLevel);
        expect(BALANCE.itemTravelSpeedLevel).toBe(2);
        expect(eater.stats.travelSpeedChanges).toEqual([{ stages: 1, turnsLeft: BALANCE.travelSpeedBoostTurns }]);
    });

    it('Info text (All-Mach Orb): the whole team, timed the same way (doc 06 §2 said "speed+1 team")', async () => {
        expect(describeItem('all_mach_orb')).toBe(
            `Gives the whole team double travel speed for ${BALANCE.travelSpeedBoostTurns} turns.`,
        );
        const ally = body('ally-1');
        const leader = body('player');
        for (const member of [ally, leader]) member.playSpeedUpAnim = () => Promise.resolve();
        const h = harness(['all_mach_orb'], { allies: [ally] });
        await h.handler.useItem('all_mach_orb', leader, h.context);
        for (const member of [leader, ally]) {
            expect(member.stats.travelSpeed).toBe(2);
            expect(member.stats.travelSpeedChanges?.[0]?.turnsLeft).toBe(BALANCE.travelSpeedBoostTurns);
        }
    });
});

// ─── Gummis ─────────────────────────────────────────────────────────────────

describe('iq-gain (Gummis, Wonder Gummi, Nectar)', () => {
    it(`a Gummi eaten in a dungeon restores GUMMI_DUNGEON_BELLY (${GUMMI_DUNGEON_BELLY}) and asks the save for its IQ (wiki "restores 20 Belly")`, async () => {
        expect(GUMMI_DUNGEON_BELLY).toBe(20);
        for (const item of ['fire_gummi', 'wonder_gummi', 'nectar']) {
            const gains: unknown[] = [];
            const on = (data: unknown) => gains.push(data);
            EventBus.on(AppEvents.ITEM_IQ_GAIN, on);
            const h = harness([item], { belly: 10 });
            await h.handler.useItem(item, body('player'), h.context);
            EventBus.off(AppEvents.ITEM_IQ_GAIN, on);
            expect(h.belly.now, item).toBe(10 + GUMMI_DUNGEON_BELLY);
            expect(gains, item).toEqual([{ entityId: 'player', itemKey: item }]);
        }
    });

    it('the Rainbow Gummi is a Gummi (Discord 2026-12-08: it only filled 30 belly): it announces its IQ and keeps its own 30 belly', async () => {
        expect(getItemDef('rainbow_gummi')!.effect).toEqual({ kind: 'iq-gain', allTypes: true, belly: 30 });
        const gains: unknown[] = [];
        const on = (data: unknown) => gains.push(data);
        EventBus.on(AppEvents.ITEM_IQ_GAIN, on);
        const h = harness(['rainbow_gummi'], { belly: 10 });
        await h.handler.useItem('rainbow_gummi', body('player'), h.context);
        EventBus.off(AppEvents.ITEM_IQ_GAIN, on);
        expect(h.belly.now).toBe(40);
        expect(gains).toEqual([{ entityId: 'player', itemKey: 'rainbow_gummi' }]);
        expect(describeItem('rainbow_gummi')).toBe(
            "A Gummi of every type: raises the eater's IQ as much as a Gummi of its own type does. Eaten in a dungeon, it also restores 30 belly.",
        );
    });

    it('the Rainbow Gummi counts as every type: +5 (own type) for any eater, mono or dual, where a Fire Gummi varies', () => {
        const rainbow = getItemDef('rainbow_gummi')!.effect;
        const fire = getItemDef('fire_gummi')!.effect;
        if (rainbow.kind !== 'iq-gain' || fire.kind !== 'iq-gain') throw new Error('not Gummis');
        for (const types of [['Fire'], ['Water'], ['Ghost'], ['Water', 'Ground'], ['Steel', 'Fairy']] as TypeName[][]) {
            expect(iqGainFor(rainbow, types), types.join('/')).toBe(5);
        }
        expect(iqGainFor(fire, ['Water'])).toBe(2);
    });

    it('Info text says the IQ and the dungeon belly (describeItem; was "when fed at base" only)', () => {
        expect(describeItem('wonder_gummi')).toBe(
            `Raises the eater's IQ by 15. Eaten in a dungeon, it also restores ${GUMMI_DUNGEON_BELLY} belly.`,
        );
        expect(describeItem('nectar')).toContain("Raises the eater's IQ by 10.");
        expect(describeItem('fire_gummi')).toBe(
            `A Fire-type Gummi: raises the eater's IQ, most for a Fire-type eater. Eaten in a dungeon, it also restores ${GUMMI_DUNGEON_BELLY} belly.`,
        );
    });

    it('wiki "Gummis and IQ": +5 own type, +4 super effective, +3 neutral, +2 resisted, +1 immune; the better of a dual type', () => {
        expect(gummiIqGain('Fire', ['Fire'])).toBe(5);
        expect(gummiIqGain('Water', ['Fire'])).toBe(4);
        expect(gummiIqGain('Normal', ['Fire'])).toBe(3);
        expect(gummiIqGain('Fire', ['Water'])).toBe(2);
        expect(gummiIqGain('Normal', ['Ghost'])).toBe(1);
        expect(gummiIqGain('Water', ['Ghost', 'Fire'])).toBe(4);
        expect(getItemDef('wonder_gummi')!.effect).toEqual({ kind: 'iq-gain', flat: 15 });
        expect(getItemDef('nectar')!.effect).toEqual({ kind: 'iq-gain', flat: 10 });
    });

    it('doc 06 §2 (corrected): 18 type Gummis plus the Wonder Gummi and Nectar raise IQ', () => {
        const types = ['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground',
            'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'];
        for (const type of types) expect(getItemDef(`${type}_gummi`)?.effect.kind, type).toBe('iq-gain');
        expect(getItemDef('wonder_gummi')?.effect.kind).toBe('iq-gain');
        expect(getItemDef('nectar')?.effect.kind).toBe('iq-gain');
    });
});

// ─── Orbs ───────────────────────────────────────────────────────────────────

describe('orbs', () => {
    it('Info text "Frees every sticky item in the bag and on the team." (Cleanse Orb)', async () => {
        const ally = body('ally-1', { heldItemSticky: true, heldItem: 'power_band' });
        const h = harness(['cleanse_orb'], { allies: [ally] });
        h.setStickyInBag(2);
        await h.handler.useItem('cleanse_orb', body('player'), h.context);
        expect(ally.heldItemSticky).toBe(false);
        expect(h.messages.join('\n')).toContain('3');
    });

    it('Info text "Whisks the team out of the dungeon" (Escape Orb): the run ends as an escape', async () => {
        const h = harness(['escape_orb']);
        await h.handler.useItem('escape_orb', body('player'), h.context);
        expect(h.endReason()).toBe('escape');
    });
});

// ─── The Reviver Seed (turn-engine) ─────────────────────────────────────────

function reviverEngine(seeds: string[]) {
    const inventory = seeds.map(itemKey => ({ itemKey, count: 1 }));
    let belly = 0;
    const store = {
        belly: () => belly,
        maxBelly: () => 100,
        restoreBelly: (amount: number) => void (belly = Math.min(100, belly + amount)),
        dungeonActive: () => false,
        inventory: () => inventory,
        removeFromInventory: (key: string) => {
            const entry = inventory.find(i => i.itemKey === key);
            if (entry) entry.count -= 1;
        },
        syncEntities: () => undefined,
        addMessage: () => undefined,
    };
    const player = body('player', {
        stats: createEntityStats('Pikachu', 10),
        statuses: [{ type: 'poison', turnsLeft: 99 }],
        setConfusionRedirect: () => undefined,
        lockInput: () => undefined,
        warpTo: () => undefined,
    } as Partial<DungeonEntity>);
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => null } as never,
        player as never,
        { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
    );
    const pp = (engine as unknown as { ppTracker: PPTracker }).ppTracker;
    pp.initEntity('player', ['Tackle', 'Thunder Shock']);
    for (const slot of pp.getMoveSlotsForEntity('player')!) pp.drainPP('player', slot.name);
    player.stats.hp = 0;
    return { engine, player, pp, inventory, belly: () => store.belly() };
}

describe('revive (Reviver Seed, Max Reviver Seed)', () => {
    it('Info text "full HP and half PP" (Reviver Seed, leader’s faint): full HP, statuses gone, every move at half PP or more', () => {
        const { engine, player, pp, inventory } = reviverEngine(['reviver_seed', 'max_reviver_seed']);
        expect(engine.tryReviverIntercept(player)).toBe(true);
        expect(player.stats.hp).toBe(player.stats.maxHp);
        expect(player.statuses).toEqual([]);
        for (const slot of pp.getMoveSlotsForEntity('player')!) {
            expect(slot.currentPp).toBe(Math.ceil(slot.maxPp / 2));
        }
        // The plain seed goes first; the Max one is kept.
        expect(inventory.map(i => i.count)).toEqual([0, 1]);
    });

    it('Info text "full HP and all PP restored" (Max Reviver Seed, leader’s faint)', () => {
        const { engine, player, pp } = reviverEngine(['max_reviver_seed']);
        expect(engine.tryReviverIntercept(player)).toBe(true);
        expect(player.stats.hp).toBe(player.stats.maxHp);
        for (const slot of pp.getMoveSlotsForEntity('player')!) expect(slot.currentPp).toBe(slot.maxPp);
    });

    it('Info text "Reviving the leader also fills the Belly" (both seeds, leader’s faint): Explorers of Sky’s full Belly', () => {
        for (const seed of ['reviver_seed', 'max_reviver_seed']) {
            expect(describeItem(seed)).toContain('Reviving the leader also fills the Belly');
            const { engine, player, belly } = reviverEngine([seed]);
            expect(belly()).toBe(0);
            expect(engine.tryReviverIntercept(player)).toBe(true);
            expect(belly()).toBe(100);
        }
    });

    it('FLEET_TICKET: a party friend gets up with half HP and half PP from EITHER seed (doc 10 §5, wiki "half HP and half PP"), not the Info text’s "full HP" / "all PP"', () => {
        const { engine, player, pp } = reviverEngine([]);
        // `handleCoopRevive` (dungeon.scene.ts) passes floor(maxHp / 2) and
        // no seed: the plain and the Max seed land exactly alike, half PP.
        expect(describeItem('max_reviver_seed')).toContain('all PP restored');
        engine.reviveDownedPlayer(Math.floor(player.stats.maxHp / 2));
        expect(player.stats.hp).toBe(Math.floor(player.stats.maxHp / 2));
        for (const slot of pp.getMoveSlotsForEntity('player')!) {
            expect(slot.currentPp).toBe(Math.ceil(slot.maxPp / 2));
        }
    });

    it('Item Master IQ line: an ally uses its held item at half HP (wiki "a healing berry at half HP")', () => {
        expect(ITEM_MASTER_HEAL_HP_FRACTION).toBe(0.5);
        expect(IQ_SKILL_EFFECTS['Item Master']).toContain('held Reviver Seed revives it');
    });
});

// ─── Belly drain and the belly ceiling (turn-engine) ────────────────────────

function enterFloor(configure: (engine: TurnEngine, player: DungeonEntity) => void) {
    let belly = 100;
    let maxBelly = 100;
    const store = {
        dungeonActive: () => false,
        turnNumber: () => 0,
        belly: () => belly,
        maxBelly: () => maxBelly,
        setMaxBelly: (max: number) => {
            maxBelly = max;
            belly = Math.min(belly, max);
        },
        restoreBelly: (amount: number) => {
            belly = Math.min(maxBelly, belly + amount);
        },
        inventory: () => [],
        markExplored: () => undefined,
        setMinimapPois: () => undefined,
        syncEntities: () => undefined,
        setPhase: () => undefined,
        addMessage: () => undefined,
    };
    const player = body('player', {
        setConfusionRedirect: () => undefined,
        lockInput: () => undefined,
    } as Partial<DungeonEntity>);
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => null } as never,
        player as never,
        { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
    );
    configure(engine, player);
    return async () => {
        await engine.run();
        return { belly, maxBelly };
    };
}

describe('belly drain and max belly', () => {
    it('IQ line "When it leads, the Belly holds 10% more." (Survivalist): a leader’s max belly is 110', async () => {
        expect(IQ_SKILL_EFFECTS['Survivalist']).toMatch(/^When it leads, the Belly holds 10% more\./);
        const run = enterFloor((engine, player) => {
            player.stats.iqSkills = ['Survivalist'];
            engine.setRestedBellyBonus(0, true);
        });
        expect((await run()).maxBelly).toBe(110);
        // The engine asks the LEADER only: `setMaxBelly(… iqBellyCapMultiplier(playerAdapter))`.
        const plain = enterFloor(engine => engine.setRestedBellyBonus(0, true));
        expect((await plain()).maxBelly).toBe(100);
        expect(iqBellyCapMultiplier(body('player'))).toBe(1);
    });

    it('Well rested and a café meal stack on top (BALANCE.home / BALANCE.cafeMeal docstrings)', async () => {
        const run = enterFloor(engine => {
            engine.setRestedBellyBonus(BALANCE.home.restedMaxBellyBonus, true);
            engine.setCafeMeal({ bellyBonus: BALANCE.cafeMeal.maxBellyBonus.max, buff: null });
        });
        const expected = 100 + BALANCE.home.restedMaxBellyBonus + BALANCE.cafeMeal.maxBellyBonus.max;
        expect(await run()).toEqual({ belly: expected, maxBelly: expected });
    });

    it('IQ line "When it leads, the team’s Belly empties more slowly." (Energy Saver): a step down the drain table', () => {
        expect(IQ_SKILL_EFFECTS['Energy Saver']).toBe("When it leads, the team's Belly empties more slowly.");
        const plain = body('player');
        const saver = body('player');
        saver.stats.iqSkills = ['Energy Saver'];
        expect(iqBellyDrainSteps(plain)).toBe(0);
        expect(iqBellyDrainSteps(saver)).toBe(BALANCE.energySaverBellyDrainSteps);
        expect(iqBellyDrainSteps(saver)).toBeLessThan(0);
    });

    it('BALANCE.cafeMeal "hearty" docstring: one slow-down step, adding to Energy Saver\'s (#6317)', () => {
        expect(cafeMealBellyDrainSteps('hearty')).toBe(BALANCE.cafeMeal.buffs.hearty.bellyDrainSteps);
        expect(cafeMealBellyDrainSteps('hearty')).toBeLessThan(0);
        expect(cafeMealBellyDrainSteps(null)).toBe(0);
        expect(cafeMealBellyDrainSteps('bright')).toBe(0);
    });
});

// ─── The Colosseum's tokens ─────────────────────────────────────────────────

describe('Colosseum consumables (story.colosseum.consumable.* and BALANCE.colosseum)', () => {
    const C = BALANCE.colosseum;
    const rattata = { species: 'Rattata', level: 14, moves: ['Tackle'] };
    const duel: ColosseumMatchup = {
        id: 'claims', bout: 0, archetype: 'spec',
        red: [rattata, rattata].map(f => ({ ...f, moves: [...f.moves] })),
        blue: [rattata, rattata].map(f => ({ ...f, moves: [...f.moves] })),
        pit: { w: 16, h: 10 },
    };

    it(`Heal Seed "cures its conditions, and heals ${C.healSeedPct}%" — and keeps a Reflect, as the dungeon seed does`, () => {
        const sim = new ColosseumSim(duel, { seed: 1, record: true });
        const r0 = sim.entities.find(e => e.id === 'r0')!;
        r0.stats.hp = 1;
        r0.statuses = [
            { type: 'poison', turnsLeft: 5 },
            { type: 'reflect', turnsLeft: 5 },
        ];
        expect(sim.useConsumable(0, 'heal_seed', 'r0')).toBeNull();
        sim.step();
        expect(hasStatus(r0, 'poison')).toBe(false);
        expect(hasStatus(r0, 'reflect')).toBe(true);
        // Turn 1 is all walking (the lines start apart), so nothing else moved the HP.
        expect(r0.stats.hp).toBe(1 + Math.round((r0.stats.maxHp * C.healSeedPct) / 100));
    });

    it('All-Protect Orb "from every attack this turn": Protect for allProtectTurns = 1 (its docstring)', () => {
        expect(C.allProtectTurns).toBe(1);
        expect(COLOSSEUM_CONSUMABLES.all_protect_orb.effect).toEqual({ kind: 'status', status: 'protect', turns: 1 });
    });

    it('Violent Seed "(the dungeon seed’s own 3)" (BALANCE.colosseum.violentSeedStages docstring)', () => {
        expect(C.violentSeedStages).toBe(BALANCE.violentSeedStages);
    });
});
