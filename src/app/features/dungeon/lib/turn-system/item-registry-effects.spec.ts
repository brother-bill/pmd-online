import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { isSupportiveEffect } from './item-throw-path';
import { ItemUseHandler } from './item-use-handler';
import { StatusEngine } from './status-engine';
import { ITEM_REGISTRY, KEEPSAKE_ITEMS, getItemDef, tmItemId } from '../../../../shared/config/item-registry';
import type { ItemDef } from '../../../../shared/config/item-registry';
import { BALANCE } from '../../../../shared/config/balance.config';
import { isMoveImplemented } from './move-support';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { EventBus, AppEvents } from '../../../../shared/events';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { PPTracker } from './pp-tracker';
import { pushLog } from '../../../../../testing/log-text';

/**
 * REGISTRY-WIDE effect verification (the "Rawst class" regression net):
 * every item in ITEM_REGISTRY is checked two ways —
 *  1. data invariants: declared fields that no code reads FAIL here
 *     (cure berries once carried effects the throw path never applied);
 *  2. behavior: every effect KIND is exercised through the real
 *     ItemUseHandler and asserted against its documented outcome.
 * When adding an item, if this spec fails the REGISTRY is wrong (or a new
 * field needs a reader + a case here) — do not weaken the invariant.
 */

const ALL_ITEMS: ItemDef[] = Object.values(ITEM_REGISTRY);

/** Every ItemEffect union kind — a new kind must be registered AND covered. */
const EFFECT_KINDS = [
    'heal-hp',
    'heal-belly',
    'restore-pp',
    'cure-status',
    'apply-status',
    'damage',
    'warp',
    'permanent-stat',
    'level-change',
    // Catalogue pass 2026-09-20: the seed shelf's two new verbs.
    'stat-stage',
    'travel-speed',
    'revive',
    'escape',
    'room-effect',
    'teach-move',
    'iq-gain',
    'cleanse-sticky',
    'held',
    'none',
] as const;

function makeEntity(
    overrides: Partial<{ hp: number; maxHp: number; species: string; isPlayer: boolean; id: string }> = {},
): DungeonEntity {
    return {
        id: overrides.id ?? (overrides.isPlayer === false ? 'enemy-t1' : 'player'),
        speciesName: overrides.species ?? 'Charmander',
        pokemonId: '0004',
        position: { x: 5, y: 5 },
        direction: 'down',
        stats: {
            hp: overrides.hp ?? 10,
            maxHp: overrides.maxHp ?? 30,
            atk: 10,
            def: 10,
            spAtk: 10,
            spDef: 10,
            speed: 10,
            level: 5,
            xp: 0,
            // Normal-type: type immunities (Fire can't burn) must not
            // mask cure-status coverage
            types: ['Normal'],
            statStages: {
                atk: 10,
                def: 10,
                spAtk: 10,
                spDef: 10,
                speed: 10,
                accuracy: 10,
                evasion: 10,
            },
            travelSpeed: 1,
        },
        moves: ['Scratch'],
        isPlayer: overrides.isPlayer ?? true,
        isAlly: false,
        isBoss: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as DungeonEntity;
}

interface Harness {
    handler: ItemUseHandler;
    statusEngine: StatusEngine;
    context: TurnEngineContext;
    messages: string[];
    flags: {
        bellyRestored: number;
        endReason: string | null;
        explored: number;
        warped: string[];
        reportedEffects: { enemyId: string; statuses: string[] }[];
        ppRestored: string[];
    };
    entity: DungeonEntity;
    setPuppet(v: boolean): void;
}

function makeHarness(itemKeys: string[], entity: DungeonEntity, enemies: DungeonEntity[] = []): Harness {
    const inventory = itemKeys.map(itemKey => ({ itemKey, count: 3 }));
    const flags: Harness['flags'] = {
        bellyRestored: 0,
        endReason: null,
        explored: 0,
        warped: [],
        reportedEffects: [],
        ppRestored: [],
    };
    const store = {
        inventory: () => inventory,
        removeFromInventory: (key: string) => {
            const entry = inventory.find(i => i.itemKey === key);
            if (entry) entry.count -= 1;
        },
        restoreBelly: (n: number) => void (flags.bellyRestored += n),
        raiseMaxBelly: () => 0,
        setEndReason: (r: string) => void (flags.endReason = r),
        // Cleanse Orb (doc 30 §1.4): nothing here is sticky, so the honest
        // stand-in returns 0 — the orb's "nothing was stuck" branch.
        cleanseStickyItems: () => 0,
        terrainData: () => [
            [1, 1],
            [1, 1],
        ],
        markExplored: (tiles: unknown[]) => void (flags.explored += tiles.length),
    } as unknown as DungeonTurnStore;
    const ppTracker = {
        getMoveSlotsForEntity: () => [{ name: 'Scratch', currentPp: 1, maxPp: 30 }],
        restorePP: (_id: string, move: string) => void flags.ppRestored.push(move),
        restoreAllPP: () => void flags.ppRestored.push('ALL'),
        addMove: () => undefined,
    } as unknown as PPTracker;
    const statusEngine = new StatusEngine(() => 0.9); // no grimy procs
    const handler = new ItemUseHandler(store, ppTracker, statusEngine);
    const messages: string[] = [];
    let puppet = false;
    const context = {
        getEntityAt: (pos: { x: number; y: number }) =>
            [entity, ...enemies].find(
                e => e.position.x === pos.x && e.position.y === pos.y && e.id !== entity.id,
            ) ?? enemies.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllEnemies: () => enemies,
        warpEntity: (e: DungeonEntity) => {
            flags.warped.push(e.id);
            return true;
        },
        reportEnemyItemEffect: (enemyId: string, statuses: string[]) =>
            void flags.reportedEffects.push({ enemyId, statuses }),
        isMpPuppet: () => puppet,
        addDamageTrace: () => undefined,
        notifyEntityDamaged: () => undefined,
        applyStatusToEntity: (t: DungeonEntity, st: string) => {
            statusEngine.apply(t, st as never);
            return true;
        },
    } as unknown as TurnEngineContext;
    return { handler, statusEngine, context, messages, flags, entity, setPuppet: v => (puppet = v) };
}

// ─────────────────────────────────────────────────────────────────────────
// 1. Data invariants — declared fields must have readers
// ─────────────────────────────────────────────────────────────────────────

describe('item registry — data invariants', () => {
    it('every effect kind in the union is represented by at least one item', () => {
        const present = new Set(ALL_ITEMS.map(i => i.effect.kind));
        for (const kind of EFFECT_KINDS) {
            expect(present.has(kind), `no registry item exercises effect kind '${kind}'`).toBe(
                true,
            );
        }
    });

    it('every throwable with a deliverable effect declares applyEffectOnHit (the Rawst bug class)', () => {
        const deliverable = new Set([
            'heal-hp',
            'cure-status',
            'restore-pp',
            'heal-belly',
            'apply-status',
            'warp',
            // A thrown Vile Seed is eaten by whoever it hits, exactly like a
            // thrown Sleep Seed — without the flag it would be a 300 Poké
            // pebble.
            'stat-stage',
        ]);
        for (const item of ALL_ITEMS) {
            if (!item.throwable) continue;
            if (!deliverable.has(item.effect.kind)) continue;
            expect(
                item.throwable.applyEffectOnHit,
                `${item.id}: throwable with '${item.effect.kind}' effect but no applyEffectOnHit — thrown it does NOTHING`,
            ).toBe(true);
        }
    });

    it('throwable damage matches the declared damage effect where both exist', () => {
        for (const item of ALL_ITEMS) {
            if (item.throwable?.damage && item.effect.kind === 'damage') {
                expect(item.throwable.damage, `${item.id}: throwable/effect damage mismatch`).toBe(
                    item.effect.amount,
                );
            }
        }
    });

    /**
     * A TM is a promise: buy it and your Pokémon performs that move. Three
     * ways to break the promise, all caught here — a move the engine
     * withholds (`isMoveImplemented`), an id that no longer matches the
     * slug saved bags use, and a disc whose colour lies about the move's
     * type (2026-10-04; it encoded the damage class before that).
     */
    it('every TM teaches a move the engine performs, keyed and coloured by the dex', () => {
        const gen = pmdGenerations.get(9);
        const tms = ALL_ITEMS.filter(item => item.effect.kind === 'teach-move');
        expect(tms.length).toBeGreaterThan(30);
        // Dragon and Steel discs are not on the CDN yet; those TMs keep the
        // damage-class disc until they are.
        const fallback: Record<string, string> = {
            Physical: 'Disc_Blue.None',
            Special: 'Disc_Yellow.None',
            Status: 'Disc_Black.None',
        };
        const pendingTypes = new Set(['Dragon', 'Steel']);
        for (const item of tms) {
            const move = (item.effect as { move: string }).move;
            expect(
                isMoveImplemented(move),
                `${item.id}: the engine does not perform ${move} — the TM would be a dud`,
            ).toBe(true);
            expect(item.id, `${move}: id does not match the slug rule`).toBe(tmItemId(move));
            const data = gen.moves.get(move);
            const type = data?.type ?? '';
            const disc = pendingTypes.has(type) ? fallback[data?.category ?? ''] : `TM_Disc_${type}.None`;
            expect(item.texture, `${item.id}: disc vs ${type} ${data?.category ?? ''}`).toBe(disc);
        }
        // Every one of the launch ten still resolves — saved bags hold them.
        for (const legacy of ['tm_dig', 'tm_earthquake', 'tm_swords_dance']) {
            expect(getItemDef(legacy), legacy).toBeDefined();
        }
    });

    it("held bonuses only appear on category 'held' items", () => {
        for (const item of ALL_ITEMS) {
            if (item.held) {
                expect(item.category, `${item.id} has held bonuses but category ${item.category}`).toBe('held');
            }
        }
    });

    it("every effect-kind 'held' item either has bonuses, is a mega stone, or is deliberately inert", () => {
        // poke_money never enters a bag (tile pickup credits run money);
        // mega stones act via the megaStone flag at dungeon entry, and the
        // orbs through `HELD_FORMES` (doc 109).
        const deliberatelyInert = new Set(['poke_money']);
        for (const item of ALL_ITEMS) {
            if (item.effect.kind !== 'held') continue;
            const ok = !!item.held || item.megaStone === true || item.formeFor !== undefined || deliberatelyInert.has(item.id);
            expect(ok, `${item.id}: 'held' item with NO held bonuses, no megaStone flag, not allowlisted — it does nothing`).toBe(true);
        }
    });

    it("effect-kind 'none' is an explicit allowlist, never a default", () => {
        // Evolution items act at the Luminous Spring via the evolutionItem
        // flag; the ribbon is a keepsake; furniture and swatches (doc 22 §5)
        // act through the home placement editor, not through eating.
        // Everything else must do something.
        //
        // Crafting materials and tools (doc 53 §1) are inert by category: a
        // material is spent at a station and a tool gates a verb — the
        // Watering Can unlocks `water` on the plot (`plot.scene.ts` refuses
        // the interaction without it). Neither is an effect anything eats,
        // and an `ItemEffect` kind for them would be a handler that can
        // never fire from the bag, which is a worse lie than this rule.
        //
        // A3-4b's keepsakes (`KEEPSAKE_ITEMS`) are carried, never used: a
        // deliver job's client takes them on its floor, which is their verb.
        // The Mirror Ribbon's verb is the town's (`GenderItemService`, doc 111).
        const allowed = new Set(['luminous_ribbon', 'mirror_ribbon', ...Object.values(KEEPSAKE_ITEMS)]);
        for (const item of ALL_ITEMS) {
            if (item.effect.kind === 'none') {
                const ok =
                    allowed.has(item.id) ||
                    item.category === 'furniture' ||
                    item.category === 'material' ||
                    item.category === 'tool' ||
                    (item as { evolutionItem?: boolean }).evolutionItem === true;
                expect(ok, `${item.id} declares kind 'none' — flag it (evolutionItem) or allowlist it only if REALLY inert by design`).toBe(true);
            }
        }
    });
});

// ─────────────────────────────────────────────────────────────────────────
// 2. Behavior — every kind through the real handler
// ─────────────────────────────────────────────────────────────────────────

describe('item registry — every effect kind behaves as documented', () => {
    const firstOfKind = (kind: string): ItemDef =>
        ALL_ITEMS.find(i => i.effect.kind === kind)!;

    it('heal-hp: raises HP by its amount, capped at maxHp', async () => {
        for (const item of ALL_ITEMS.filter(i => i.effect.kind === 'heal-hp')) {
            const entity = makeEntity({ hp: 10, maxHp: 30 });
            const h = makeHarness([item.id], entity);
            expect(await h.handler.useItem(item.id, entity, h.context)).toBe(true);
            const amount = (item.effect as { amount: number }).amount;
            expect(entity.stats.hp, item.id).toBe(Math.min(30, 10 + amount));
        }
    });

    it('heal-belly: restores its amount through the store', async () => {
        for (const item of ALL_ITEMS.filter(i => i.effect.kind === 'heal-belly')) {
            const entity = makeEntity();
            const h = makeHarness([item.id], entity);
            expect(await h.handler.useItem(item.id, entity, h.context)).toBe(true);
            expect(h.flags.bellyRestored, item.id).toBe((item.effect as { amount: number }).amount);
        }
    });

    it('restore-pp: restores PP through the tracker', async () => {
        for (const item of ALL_ITEMS.filter(i => i.effect.kind === 'restore-pp')) {
            const entity = makeEntity();
            const h = makeHarness([item.id], entity);
            expect(await h.handler.useItem(item.id, entity, h.context)).toBe(true);
            expect(h.flags.ppRestored.length, item.id).toBeGreaterThan(0);
        }
    });

    it('cure-status: cures every listed status it finds', async () => {
        for (const item of ALL_ITEMS.filter(i => i.effect.kind === 'cure-status')) {
            const listed = (item.effect as { statuses: string[] | 'all' }).statuses;
            const status = listed === 'all' ? 'burn' : listed[0];
            const entity = makeEntity();
            const h = makeHarness([item.id], entity);
            h.statusEngine.apply(entity, status as never);
            expect(entity.statuses?.some(s => s.type === status), `${item.id} setup`).toBe(true);
            await h.handler.useItem(item.id, entity, h.context);
            expect(
                entity.statuses?.some(s => s.type === status),
                `${item.id} failed to cure ${status}`,
            ).toBe(false);
        }
    });

    it('apply-status: applies its status', async () => {
        for (const item of ALL_ITEMS.filter(i => i.effect.kind === 'apply-status')) {
            const status = (item.effect as { status: string }).status;
            const entity = makeEntity();
            const h = makeHarness([item.id], entity);
            await h.handler.useItem(item.id, entity, h.context);
            expect(entity.statuses?.some(s => s.type === status), item.id).toBe(true);
        }
    });

    it('damage: hits the entity in front for its amount', async () => {
        const item = firstOfKind('damage');
        const entity = makeEntity();
        const enemy = makeEntity({ isPlayer: false, hp: 30, maxHp: 30 });
        enemy.position = { x: 5, y: 6 }; // directly below (facing down)
        const h = makeHarness([item.id], entity, [enemy]);
        await h.handler.useItem(item.id, entity, h.context);
        expect(enemy.stats.hp).toBe(Math.max(0, 30 - (item.effect as { amount: number }).amount));
    });

    it('warp: warps the user via context.warpEntity', async () => {
        const item = ALL_ITEMS.find(i => i.effect.kind === 'warp' && !i.throwable) ?? firstOfKind('warp');
        const entity = makeEntity();
        const h = makeHarness([item.id], entity);
        await h.handler.useItem(item.id, entity, h.context);
        expect(h.flags.warped).toContain(entity.id);
    });

    it('permanent-stat: raises the raw stat AND the combat bonus (mid-run vitamins must hit the calc)', async () => {
        for (const item of ALL_ITEMS.filter(i => i.effect.kind === 'permanent-stat')) {
            const effect = item.effect as { stat: string; amount: number };
            const entity = makeEntity();
            const h = makeHarness([item.id], entity);
            const before = (entity.stats as unknown as Record<string, number>)[effect.stat] ?? 0;
            await h.handler.useItem(item.id, entity, h.context);
            const stats = entity.stats as unknown as Record<string, number>;
            if (effect.stat === 'maxHp') {
                expect(stats['maxHp'], item.id).toBe(before + effect.amount);
            } else {
                expect(stats[effect.stat], item.id).toBe(before + effect.amount);
                if (['atk', 'def', 'spAtk', 'spDef'].includes(effect.stat)) {
                    expect(
                        entity.stats.combatBonuses?.[effect.stat as 'atk'],
                        `${item.id}: combatBonuses not updated — the damage calc never sees this vitamin`,
                    ).toBe(effect.amount);
                }
            }
        }
    });

    it('level-change: moves the level in its direction', async () => {
        for (const item of ALL_ITEMS.filter(i => i.effect.kind === 'level-change')) {
            const delta = (item.effect as { delta: number }).delta;
            const entity = makeEntity();
            const h = makeHarness([item.id], entity);
            await h.handler.useItem(item.id, entity, h.context);
            if (delta > 0) expect(entity.stats.level, item.id).toBe(5 + delta);
            else expect(entity.stats.level, item.id).toBe(Math.max(1, 5 + delta));
        }
    });

    it('stat-stage: moves every listed stage in its direction, clamped to 0–20', async () => {
        for (const item of ALL_ITEMS.filter(i => i.effect.kind === 'stat-stage')) {
            const effect = item.effect as unknown as { stats: string[]; delta: number };
            expect(effect.stats.length, `${item.id}: no stats listed`).toBeGreaterThan(0);
            expect(effect.delta, `${item.id}: a zero delta is an inert item`).not.toBe(0);
            // Speed is a travel LEVEL here, not a 0–20 stage — an item that
            // wrote it as a stage would be the "slows work on my screen
            // only" bug wearing a seed.
            expect(effect.stats, item.id).not.toContain('speed');
            const entity = makeEntity();
            const h = makeHarness([item.id], entity);
            const before = { ...entity.stats.statStages } as unknown as Record<string, number>;
            expect(await h.handler.useItem(item.id, entity, h.context), item.id).toBe(true);
            const after = entity.stats.statStages as unknown as Record<string, number>;
            for (const stat of effect.stats) {
                expect(after[stat], `${item.id}: ${stat}`).toBe(
                    Math.max(0, Math.min(20, before[stat] + effect.delta)),
                );
            }
        }
    });

    it('stat-stage: a puppet cannot move an ENEMY stage (host-authoritative stats)', async () => {
        const item = ALL_ITEMS.find(
            i => i.effect.kind === 'stat-stage' && i.throwable?.applyEffectOnHit,
        )!;
        const entity = makeEntity();
        const enemy = makeEntity({ isPlayer: false, id: 'enemy-s1' });
        const before = { ...enemy.stats.statStages };
        const h = makeHarness([item.id], entity, [enemy]);
        h.setPuppet(true);
        const applied = await (h.handler as unknown as {
            execute(e: unknown, d: unknown, u: DungeonEntity, t: DungeonEntity, c: TurnEngineContext): Promise<boolean>;
        }).execute(item.effect, item, entity, enemy, h.context);
        // Consumed (PMD spends the seed) but the foe is untouched, and the
        // refusal is said out loud rather than dropped silently.
        expect(applied).toBe(true);
        expect(enemy.stats.statStages).toEqual(before);
        expect(h.messages.length).toBeGreaterThan(0);
    });

    it('travel-speed: raises the eater to the item speed level', async () => {
        for (const item of ALL_ITEMS.filter(i => i.effect.kind === 'travel-speed')) {
            const entity = makeEntity();
            const h = makeHarness([item.id], entity);
            expect(await h.handler.useItem(item.id, entity, h.context), item.id).toBe(true);
            expect(entity.stats.travelSpeed, item.id).toBe(BALANCE.itemTravelSpeedLevel);
            // Spent again at full speed: an item that refunded itself would
            // let a player poll "am I fast already?" for nothing.
            expect(await h.handler.useItem(item.id, entity, h.context), item.id).toBe(true);
            expect(entity.stats.travelSpeed, item.id).toBe(BALANCE.itemTravelSpeedLevel);
        }
    });

    it('cleanse-sticky: runs and reports, even on a bag with nothing stuck', async () => {
        for (const item of ALL_ITEMS.filter(i => i.effect.kind === 'cleanse-sticky')) {
            const entity = makeEntity();
            const h = makeHarness([item.id], entity);
            expect(await h.handler.useItem(item.id, entity, h.context), item.id).toBe(true);
            expect(h.messages.length, item.id).toBeGreaterThan(0);
        }
    });

    it('sealed-key: refuses direct use and says where it IS spent', async () => {
        // The Key is taken by the staircase itself (`tile-interaction-
        // handler`), so using it from the bag must cost neither the Key nor
        // the turn — a `false` return is what keeps both.
        const item = firstOfKind('sealed-key');
        const entity = makeEntity();
        const h = makeHarness([item.id], entity);
        expect(await h.handler.useItem(item.id, entity, h.context)).toBe(false);
        expect(h.messages.join(' ')).toMatch(/sealed staircase/i);
    });

    it('deposit-box: refuses direct use and names who opens it', async () => {
        for (const item of ALL_ITEMS.filter(i => i.effect.kind === 'deposit-box')) {
            const entity = makeEntity();
            const h = makeHarness([item.id], entity);
            expect(await h.handler.useItem(item.id, entity, h.context), item.id).toBe(false);
            expect(h.messages.join(' '), item.id).toMatch(/Xatu/);
        }
    });

    it('egg: refuses direct use and says the Egg is walked (doc 91 §2.2)', async () => {
        const item = firstOfKind('egg');
        const entity = makeEntity();
        const h = makeHarness([item.id], entity);
        expect(await h.handler.useItem(item.id, entity, h.context)).toBe(false);
        expect(h.messages.join(' ')).toMatch(/hatch/i);
    });

    it('exclusive: refuses use, keeps the item and says it works from the bag (doc 88 §3)', async () => {
        const item = firstOfKind('exclusive');
        const entity = makeEntity();
        const h = makeHarness([item.id], entity);
        expect(await h.handler.useItem(item.id, entity, h.context)).toBe(false);
        expect(h.messages.join(' ')).toMatch(/works from the bag/);
    });

    it('revive: refuses direct use with an explanation (auto-trigger only)', async () => {
        const item = firstOfKind('revive');
        const entity = makeEntity();
        const h = makeHarness([item.id], entity);
        expect(await h.handler.useItem(item.id, entity, h.context)).toBe(false);
        expect(h.messages.join(' ')).toMatch(/activates automatically/i);
    });

    it('escape: sets the escape end-reason', async () => {
        const item = firstOfKind('escape');
        const entity = makeEntity();
        const h = makeHarness([item.id], entity);
        expect(await h.handler.useItem(item.id, entity, h.context)).toBe(true);
        expect(h.flags.endReason).toBe('escape');
    });

    it('room-effect: each orb effect acts (reveal/confuse/hold/warp/speed)', async () => {
        for (const item of ALL_ITEMS.filter(i => i.effect.kind === 'room-effect')) {
            const roomEffect = (item.effect as { effect: string }).effect;
            const entity = makeEntity();
            const enemy = makeEntity({ isPlayer: false, id: 'enemy-r1' });
            enemy.position = { x: 1, y: 1 };
            const h = makeHarness([item.id], entity, [enemy]);
            expect(await h.handler.useItem(item.id, entity, h.context), item.id).toBe(true);
            switch (roomEffect) {
                case 'reveal-map':
                    expect(h.flags.explored, item.id).toBeGreaterThan(0);
                    break;
                case 'confuse-foes':
                    expect(enemy.statuses?.some(s => s.type === 'confusion'), item.id).toBe(true);
                    expect(h.flags.reportedEffects, item.id).toContainEqual({
                        enemyId: 'enemy-r1',
                        statuses: ['confusion'],
                    });
                    break;
                case 'hold-foes':
                    expect(enemy.statuses?.some(s => s.type === 'petrified'), item.id).toBe(true);
                    expect(h.flags.reportedEffects, item.id).toContainEqual({
                        enemyId: 'enemy-r1',
                        statuses: ['petrified'],
                    });
                    break;
                case 'sleep-foes':
                    expect(enemy.statuses?.some(s => s.type === 'sleep'), item.id).toBe(true);
                    expect(h.flags.reportedEffects, item.id).toContainEqual({
                        enemyId: 'enemy-r1',
                        statuses: ['sleep'],
                    });
                    break;
                case 'warp-foes':
                    expect(h.flags.warped, item.id).toContain('enemy-r1');
                    break;
                case 'team-speed':
                    expect(entity.stats.travelSpeed, item.id).toBe(
                        BALANCE.itemTravelSpeedLevel,
                    );
                    break;
                case 'team-protect':
                    // Aimed at the team: the user is shielded, and no foe
                    // was touched.
                    expect(entity.statuses?.some(s => s.type === 'protect'), item.id).toBe(true);
                    expect(enemy.statuses ?? [], item.id).toHaveLength(0);
                    break;
                case 'team-invisible':
                    // The Invisify Orb (G4d), built to team-protect's shape:
                    // the user drops out of sight and the foe is untouched.
                    expect(entity.statuses?.some(s => s.type === 'invisible'), item.id).toBe(
                        true,
                    );
                    expect(enemy.statuses ?? [], item.id).toHaveLength(0);
                    break;
                default:
                    throw new Error(`room effect '${roomEffect}' has no assertion — add one`);
            }
        }
    });

    it('teach-move: teaches a compatible move or cleanly refuses', async () => {
        const item = getItemDef('tm_flamethrower')!;
        const entity = makeEntity({ species: 'Charmander' });
        const h = makeHarness([item.id], entity);
        const taught = await h.handler.useItem(item.id, entity, h.context);
        if (taught) expect(entity.moves).toContain('Flamethrower');
        else expect(h.messages.length).toBeGreaterThan(0);
    });

    it('iq-gain: gummis restore belly and announce the gain', async () => {
        const item = firstOfKind('iq-gain');
        const entity = makeEntity();
        const h = makeHarness([item.id], entity);
        const emit = vi.spyOn(EventBus, 'emit');
        expect(await h.handler.useItem(item.id, entity, h.context)).toBe(true);
        expect(h.flags.bellyRestored).toBeGreaterThan(0);
        expect(emit).toHaveBeenCalledWith(
            AppEvents.ITEM_IQ_GAIN,
            expect.objectContaining({ itemKey: item.id }),
        );
        emit.mockRestore();
    });

    it("held/none: direct use is a clean, message-carrying refusal", async () => {
        for (const kind of ['held', 'none'] as const) {
            const item = firstOfKind(kind);
            const entity = makeEntity();
            const h = makeHarness([item.id], entity);
            expect(await h.handler.useItem(item.id, entity, h.context), item.id).toBe(false);
            expect(h.messages.length, item.id).toBeGreaterThan(0);
        }
    });
});

// ─────────────────────────────────────────────────────────────────────────
// 3. Netcode-sensitive item semantics
// ─────────────────────────────────────────────────────────────────────────

describe('item registry — MP semantics', () => {
    it('supportive gate covers exactly the heal/cure family (no friendly-fire status/warp/damage)', () => {
        for (const item of ALL_ITEMS) {
            const supportive = isSupportiveEffect(item.effect.kind);
            // Food is not here: a teammate CATCHES a thrown Apple into the
            // bag instead of eating it on hit (owner, 2026-09-25)
            const friendly = ['heal-hp', 'cure-status', 'restore-pp'];
            expect(supportive, item.id).toBe(friendly.includes(item.effect.kind));
        }
    });

    it('a puppet cannot warp an enemy with a warp item (host-authoritative positions)', async () => {
        const item = ALL_ITEMS.find(i => i.effect.kind === 'warp')!;
        const entity = makeEntity();
        const enemy = makeEntity({ isPlayer: false, id: 'enemy-w1' });
        const h = makeHarness([item.id], entity, [enemy]);
        h.setPuppet(true);
        // Direct execute against the enemy target (thrown-hit path)
        const applied = await (h.handler as unknown as {
            execute(e: unknown, d: unknown, u: DungeonEntity, t: DungeonEntity, c: TurnEngineContext): Promise<boolean>;
        }).execute(item.effect, item, entity, enemy, h.context);
        expect(applied).toBe(true);
        expect(h.flags.warped).not.toContain('enemy-w1');
    });

    it('a puppet warp-foes orb flashes but moves nothing', async () => {
        const item = ALL_ITEMS.find(
            i => i.effect.kind === 'room-effect' && (i.effect as { effect: string }).effect === 'warp-foes',
        )!;
        const entity = makeEntity();
        const enemy = makeEntity({ isPlayer: false, id: 'enemy-w2' });
        const h = makeHarness([item.id], entity, [enemy]);
        h.setPuppet(true);
        await h.handler.useItem(item.id, entity, h.context);
        expect(h.flags.warped).toHaveLength(0);
    });

    it('a self-warp still works on a puppet (owner-authoritative position)', async () => {
        const item = ALL_ITEMS.find(i => i.effect.kind === 'warp')!;
        const entity = makeEntity();
        const h = makeHarness([item.id], entity);
        h.setPuppet(true);
        await h.handler.useItem(item.id, entity, h.context);
        expect(h.flags.warped).toContain(entity.id);
    });
});
