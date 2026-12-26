import { DestroyRef, Injectable, Injector, effect, inject, signal, untracked } from '@angular/core';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { DailyCycleService } from '../../../core/services/daily-cycle/daily-cycle.service';
import { SaveService } from '../../../core/services/save/save.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { HomeEditorStore } from './home-editor.store';
import { HomeVisitStore } from './home-visit.store';
import { HomeResidentsService } from './home-residents.service';
import { getItemDef } from '../../../shared/config/item-registry';
import {
    COMPOST_ITEM_ID,
    HONEY_ITEM_ID,
    SHOVEL_ITEM_ID,
    flowerSpeciesOf,
    isRadiantGenes,
} from '../../../shared/config/flower-genetics';
import type { FlowerColour, FlowerSpecies } from '../../../shared/config/flower-genetics';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import {
    bestWateringCan,
    carriesLuckyCharm,
    gardenHelpers,
    pruneTendMarks,
    sanitizeGardenRecord,
    sanitizeSeedBag,
    wateringCanAt,
    withTendMark,
} from '../../../shared/lib/garden/garden-tend';
import type { GardenHelpers } from '../../../shared/lib/garden/garden-tend';
import {
    bagSeedling,
    compostFlower,
    parseSeedBagToken,
    pickBloom,
    pullWeeds,
    seedBagPlacement,
    seedBagToken,
    transplantFlower,
    wateringTargets,
} from '../../../shared/lib/garden/garden-tools';
import {
    asFlower,
    asCrop,
    harvestCrop,
    dayKeyAdd,
    daysBetweenKeys,
    emptyGardenRecord,
    gardenDayKey,
    laterDayKey,
    rainedOn,
    recordBlooms,
    rollGarden,
    settleGrowth,
    speciesComplete,
    wateredState,
} from '../../../shared/lib/garden/garden';
import {
    HOUR_MS,
    growMsFor,
    isGrowingStage,
    nextGrowthStage,
    nextStageAtMs,
} from '../../../shared/lib/garden/garden-growth';
import type { FlowerStage } from '../../../shared/config/flower-genetics';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import type { GardenEvent } from '../../../shared/types/records/garden';
import type { PmdGardenRecord } from '../../../shared/types/records/garden';
import { EXTERIOR_ID, validatePlacement } from '../../../shared/lib/home-layout/placement';
import type { Cell, PlacementReason, PlacementResult, RoomLayout } from '../../../shared/lib/home-layout/placement';
import type { GardenSeedBag } from '../../../shared/types/records/garden';
import { resetGardenRoom } from '../lib/garden-debug';
import { freshSeed } from '../../../shared/lib/util/rng';
import { isRecord } from '../../../shared/lib/util/is-record';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';

/**
 * The garden's day roll and its watering can (design doc 31 §2.1, ticket D4)
 * — a FACADE over three owners, and an owner of nothing itself.
 *
 * The rules are pure (`shared/lib/garden/garden.ts`), the layout belongs to
 * `HomeEditorStore` (which is the one loader for the picture and the editor
 * alike, doc 22 §5.4) and the records belong to `SaveService` through
 * `TownRecordsService.mutateGarden`. What is left here is the ORDER those
 * three are touched in, which is the only part a spec cannot get from any of
 * them separately:
 *
 *  1. read the record and work out how far the pointer should move,
 *  2. roll the pure rules over the yard AND the house,
 *  3. write the layout once, then the record once.
 *
 * A pending result is journalled with the seed before writing the layout;
 * interrupted saves replay that result before advancing the day pointer.
 *
 * ## Only a trusted clock moves the garden (owner decision, #1453)
 *
 * A roll grants progress — seedlings, crosses, hybrid tickets, Wild rows —
 * so it only moves the pointer to a day the SERVER's clock vouches for.
 * While `ServerClock.trusted()` is false the day is this device's, which a
 * player can wind, so every live entry point (`rollToToday`, `rollForSleep`,
 * watering) reaches no further than the garden's stored `rolledDay`:
 * watering still works, on the pointer's day, and a garden with no pointer
 * yet may still set one. The first roll after a sync makes the clock
 * trusted catches up every missed day exactly as it always did — nothing is
 * lost by being offline, only deferred. `debugAdvanceDay` is exempt: it is
 * `?debug` and the test API, and moving the day is what it is for.
 *
 * ## Growth runs on the server clock (#4607)
 *
 * A planted bed grows from a mound to bloom over its row's hours of SERVER
 * time (`shared/lib/garden/garden-growth.ts`). The day roll settles growth at
 * each day boundary it crosses; this service settles it at the trusted
 * `ServerClock.now()` after every roll, so every entry point above (and every
 * verb, which rolls first) sees today's stages, and `start()` arms a timer
 * for the next threshold so a bed opens while the player watches. Same rule
 * as the roll: an untrusted clock settles nothing, and a growing bed with no
 * `plantedAt` (planted offline, or from a save before #4607) is given one at
 * its first trusted settle, on the rung it stands on. The timer settles only
 * when the garden's pointer is already today: a morning not yet rolled is
 * the entry points' to roll and narrate, and settling past it first would
 * let a boost the roll owes that morning (rain, a resident) land late.
 *
 * ## v2 verbs (doc 31 §2.4)
 *
 * Shovel transplanting, picking, Compost, pulling weeds, seed bags, the can
 * tiers and a visitor's water are the rules in `garden-tools.ts` and
 * `garden-tend.ts`; this file only checks the bag, spends or grants, and
 * writes in the same order `harvest` does (layout first, then the grant, so
 * the worst case is an item owed, never an item paid twice). A verb whose
 * item has no `item-registry.ts` row yet answers `unavailable` and changes
 * nothing.
 *
 * ## Owner-authoritative (MP-1, doc 22 §6)
 *
 * Every entry point here refuses while visiting. A visitor's `HomeEditorStore`
 * is not even the home on screen — the snapshot is — so there is nothing here
 * for a guest to write to; the refusals are the EXPLANATION, said out loud by
 * the scene, not the guard.
 */

/** What one roll did, in the form the scene narrates. */
export interface GardenRollReport {
    /** The pointer actually moved and something was written. */
    rolled: boolean;
    /** The garden's day pointer afterwards. */
    dayKey: string;
    events: GardenEvent[];
    /** Species-colours entered in the Ledger for the first time. */
    firstBlooms: { species: FlowerSpecies; colour: FlowerColour }[];
    /** Yard tickets paid for hybrid first blooms. */
    tickets: number;
    /** Species whose set completed — their Wild row is now in Wares. */
    completed: FlowerSpecies[];
    /** v2: species whose first radiant flower bloomed on this roll (absent = none). */
    firstRadiant?: FlowerSpecies[];
    /** Rain did the watering on at least one of the days rolled through. */
    rained: boolean;
}

const NO_ROLL = (dayKey: string): GardenRollReport => ({
    rolled: false,
    dayKey,
    events: [],
    firstBlooms: [],
    tickets: 0,
    completed: [],
    firstRadiant: [],
    rained: false,
});

/** Why a watering did not happen — each one has a line to say (WCAG 4.1.3). */
export type WaterRefusal = 'visiting' | 'no-can' | 'not-a-flower' | 'already-watered';

export type WaterResult =
    /** `watered`: how many beds drank (more than one with a can that reaches, v2). */
    | { ok: true; dayKey: string; stage: string; watered: number }
    | { ok: false; reason: WaterRefusal };

/**
 * Why a v2 garden verb did not happen. Each has a line to say
 * (`story.home.garden.refused.<reason>`, or the editor's
 * `story.home.editor.blocked.<reason>` for a placement reason).
 */
export type GardenToolRefusal =
    | 'visiting'
    | 'no-shovel'
    | 'no-compost'
    | 'unavailable'
    | 'not-a-flower'
    | 'not-in-bloom'
    | 'nothing-to-speed'
    | 'already-composted'
    | 'not-weeds'
    | 'not-a-seed'
    | 'bag-full'
    | 'no-seed-bag'
    | 'no-visitor'
    | PlacementReason;

export type GardenToolResult<T extends object = object> =
    | ({ ok: true; dayKey: string } & T)
    | { ok: false; reason: GardenToolRefusal };

/** Where a bed stands on the server-time ladder (#4607), for the inspect card. */
export interface GardenGrowthStatus {
    stage: FlowerStage;
    /** The rung it grows to next; null for a bloom (ripe crop) or a wilt. */
    nextStage: FlowerStage | null;
    /** When it gets there, in server epoch ms; null when it is not growing or not yet planted on a trusted clock. */
    nextAtMs: number | null;
    /** Watered (or rained on) on the garden's day. */
    watered: boolean;
}

/** What one live settle did, in the roll report's own terms. */
interface SettleReport {
    events: GardenEvent[];
    firstBlooms: { species: FlowerSpecies; colour: FlowerColour }[];
    tickets: number;
    completed: FlowerSpecies[];
    firstRadiant: FlowerSpecies[];
}

/** The `?debug` weather override (`GardenService.debugRain`): the plot's own, always, or never. */
export type GardenDebugRain = 'seeded' | 'rain' | 'dry';

/** What `debugWaterAll` did: how many drank, and each refusal counted by its reason. */
export interface GardenWaterAllResult {
    watered: number;
    refused: Partial<Record<WaterRefusal, number>>;
}

export type HarvestResult =
    | { ok: true; dayKey: string; qty: number }
    | { ok: false; reason: 'visiting' | 'not-ripe' | 'daily-cap' };

@Injectable({ providedIn: 'root' })
export class GardenService {
    private readonly itemGrants = inject(ItemGrantService);
    private readonly save = inject(SaveService);
    private readonly daily = inject(DailyCycleService);
    private readonly clock = inject(ServerClock);
    private pending: Promise<unknown> = Promise.resolve();

    /** Serialize watering, harvesting and rollover, including callers arriving together. */
    private serial<T>(work: () => Promise<T>): Promise<T> {
        const result = this.pending.then(work);
        this.pending = result.catch(() => undefined);
        return result;
    }
    private readonly records = inject(TownRecordsService);
    private readonly editor = inject(HomeEditorStore);
    private readonly visits = inject(HomeVisitStore);
    private readonly residents = inject(HomeResidentsService);
    private readonly crashReports = inject(CrashReportService);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);

    /** The garden's day as the last roll left it, for `growthStatus`'s `watered`. */
    private readonly lastDay = signal<string | null>(null);
    private growthTimer: ReturnType<typeof setTimeout> | null = null;
    private growthWatchStarted = false;

    /**
     * Arm the live growth settle (#4607): a timer for the next bed's next
     * threshold, re-armed whenever the rooms, the clock's trust or a visit
     * change. `AppComponent` calls this at boot beside `startVisitorWater`,
     * so a bed opens on time wherever the owner stands. Idempotent.
     */
    start(): void {
        if (this.growthWatchStarted) return;
        this.growthWatchStarted = true;
        effect(() => {
            this.editor.rooms();
            this.clock.trusted();
            this.visits.readOnly();
            untracked(() => this.armGrowthTimer());
        }, { injector: this.injector });
        this.destroyRef.onDestroy(() => this.clearGrowthTimer());
    }

    private clearGrowthTimer(): void {
        if (this.growthTimer !== null) clearTimeout(this.growthTimer);
        this.growthTimer = null;
    }

    /** Schedule the settle for the soonest threshold on the plot; nothing when nothing grows. */
    private armGrowthTimer(retryMs?: number): void {
        this.clearGrowthTimer();
        if (!this.clock.trusted() || this.visits.readOnly()) return;
        const nowMs = this.clock.now().getTime();
        const next = soonestGrowthMs(this.editor.rooms(), nowMs);
        if (next === null) return;
        // `retryMs` is a past-due bed the last settle could not move (the
        // morning is not rolled yet), tried again later, never in a loop.
        const wait = retryMs ?? (next > nowMs ? next - nowMs + SETTLE_LATE_MS : 0);
        this.growthTimer = setTimeout(() => {
            this.growthTimer = null;
            void this.settleOnTimer().catch(this.crashReports.reportRejection('GardenService.settleOnTimer'));
        }, Math.min(BALANCE.gardenGrowth.settleMaxDelayMs, Math.max(0, wait)));
    }

    /** The timer's settle: only on a pointer that is already today (see the header). */
    private async settleOnTimer(): Promise<void> {
        const ran = await this.serial(async () => {
            if (this.visits.readOnly() || !this.clock.trusted()) return false;
            const stored = await this.garden();
            if (stored.pendingRoll || !stored.rolledDay) return false;
            const today = await this.reachableDay();
            if (daysBetweenKeys(stored.rolledDay, today) > 0) return false;
            await this.settleNow(stored.rolledDay);
            return true;
        });
        const nowMs = this.clock.now().getTime();
        const stillDue = soonestGrowthMs(this.editor.rooms(), nowMs);
        this.armGrowthTimer(!ran || (stillDue !== null && stillDue <= nowMs) ? BALANCE.gardenGrowth.settleRetryMs : undefined);
    }

    /** The trusted server instant growth may move to, or null: an untrusted clock grows nothing. */
    private growthNow(): number | null {
        return this.clock.trusted() ? this.clock.now().getTime() : null;
    }

    /**
     * A friend's water (v2): the visit store hears the party message and
     * hands each accepted request here. A plain hand-off, no listener of
     * this service's own: the wire is armed by `HomeVisitStore.installHost`.
     * `AppComponent` calls this at boot beside `installHost`, so a request is
     * granted from the first frame, wherever the owner stands, and never
     * waits on something else having injected this service first.
     */
    startVisitorWater(): void {
        this.visits.setVisitorWaterHandler((roomId, instanceId, visitorId) => {
            void this.waterForVisitor(roomId, instanceId, visitorId)
                .catch(this.crashReports.reportRejection('GardenService.waterForVisitor'));
        });
    }

    /**
     * The F3 Garden panel's weather (owner request 2026-11-04). Session only,
     * never saved: `seeded` is the plot's own rain (`rainedOn`), and every
     * live roll sees exactly that unless a tester picked otherwise here.
     */
    readonly debugRain = signal<GardenDebugRain>('seeded');

    /** The Ledger as stored, for the Team Log and the Wares shelf. */
    async record(): Promise<PmdGardenRecord> {
        return this.garden();
    }

    /** The stored record with its v2 fields clamped (a save is as untrusted as a peer). */
    private async garden(): Promise<PmdGardenRecord> {
        return sanitizeGardenRecord(await this.records.garden());
    }

    /**
     * The garden's day: the game day (02:00 America/New_York, owned by the
     * daily service) on a trusted clock, never behind the stored pointer —
     * and while the clock is untrusted, the pointer itself.
     */
    async today(): Promise<string> {
        return gardenDayKey(await this.garden(), await this.reachableDay());
    }

    /**
     * The furthest day a live roll may reach. Resolve FIRST: it is what
     * attempts the sync, so the trust read after it is this call's answer.
     * Untrusted, that is the stored pointer — or, with none yet, the device's
     * day, which only sets the pointer and grows nothing.
     */
    private async reachableDay(): Promise<string> {
        const { dayKey } = await this.daily.resolve();
        if (this.clock.trusted()) return dayKey;
        return (await this.garden()).rolledDay ?? dayKey;
    }

    /** The bag's item ids with something in them. */
    private async bagIds(): Promise<Set<string>> {
        const bag = await this.save.getBag();
        return new Set(bag.filter(row => row.qty > 0).map(row => row.itemId));
    }

    /** Is there a watering can (any tier) in the bag? The `water` verb's one gate. */
    async hasWateringCan(): Promise<boolean> {
        return bestWateringCan(await this.bagIds()) >= 0;
    }

    /** Is there a Shovel in the bag? What digging a flower up whole needs (v2). */
    async hasShovel(): Promise<boolean> {
        return (await this.bagIds()).has(SHOVEL_ITEM_ID);
    }

    /** Is there Compost in the bag (and a row for it)? What the Compost verb needs (v2). */
    async hasCompost(): Promise<boolean> {
        return !!getItemDef(COMPOST_ITEM_ID) && (await this.bagIds()).has(COMPOST_ITEM_ID);
    }

    /** Catch up every missed daily boundary before drawing or watering. */
    rollToToday(): Promise<GardenRollReport> {
        return this.serial(async () => this.rollTo(await this.reachableDay()));
    }

    /** Rest never grants an extra daily watering or breeding attempt. */
    rollForSleep(): Promise<GardenRollReport> {
        return this.rollToToday();
    }

    /**
     * Explicit test hook; the scene exposes it only behind ?debug. Exempt
     * from the trusted-clock gate — it rolls one day past `today()`, which
     * untrusted is the pointer, so it is always exactly one morning.
     */
    debugAdvanceDay(): Promise<GardenRollReport> {
        return this.serial(async () => this.rollTo(dayKeyAdd(await this.today(), 1)));
    }

    water(roomId: string, instanceId: string): Promise<WaterResult> {
        return this.serial(() => this.waterOnce(roomId, instanceId));
    }

    /**
     * Water every flower and crop bed on the plot (the F3 Garden panel),
     * one `water` call each, so every refusal is the real one: no can,
     * visiting, already watered today. The beds are listed first and
     * watered after, so the first call's catch-up roll cannot change the list.
     */
    async debugWaterAll(): Promise<GardenWaterAllResult> {
        const beds = this.editor.rooms().flatMap(room =>
            room.placed.filter(item => asFlower(item) ?? asCrop(item)).map(item => [room.id, item.instanceId] as const),
        );
        const result: GardenWaterAllResult = { watered: 0, refused: {} };
        for (const [roomId, instanceId] of beds) {
            const answer = await this.water(roomId, instanceId);
            if (answer.ok) result.watered++;
            else result.refused[answer.reason] = (result.refused[answer.reason] ?? 0) + 1;
        }
        return result;
    }

    /**
     * Every flower and crop bed back to an unwatered mound planted NOW on the
     * server clock (`resetGardenRoom`: genes kept, weeds and the Ledger
     * untouched; untrusted, planted at the first trusted settle), for
     * replaying growth from the start. Returns how many beds were reset;
     * refuses (0) while visiting.
     */
    debugResetGarden(): Promise<number> {
        return this.serial(async () => {
            if (this.visits.readOnly()) return 0;
            const day = await this.today();
            const now = this.growthNow() ?? undefined;
            const changed = this.editor.rooms()
                .map(room => ({ before: room, after: resetGardenRoom(room, day, now) }))
                .filter(pair => pair.after !== pair.before);
            if (changed.length === 0) return 0;
            await this.editor.applyRooms(changed.map(pair => pair.after));
            return changed.reduce(
                (sum, pair) => sum + pair.after.placed.filter((item, i) => item !== pair.before.placed[i]).length,
                0,
            );
        });
    }

    /**
     * The F3 Garden panel's "Grow +6 h" (#4607): every growing bed with a
     * `plantedAt` is moved `hours` earlier, then the garden settles, as if
     * that much server time had passed for the beds alone (the day pointer,
     * wilting and breeding do not move). Owner-only: refuses (0) while
     * visiting. Returns how many beds moved and what the settle did.
     */
    debugGrowHours(hours: number): Promise<{ shifted: number; report: GardenRollReport }> {
        return this.serial(async () => {
            if (this.visits.readOnly()) return { shifted: 0, report: NO_ROLL((await this.garden()).rolledDay ?? '') };
            const shiftMs = Math.max(0, Math.round(hours * HOUR_MS));
            let shifted = 0;
            const rooms = this.editor.rooms().map(room => {
                let moved = false;
                const placed = room.placed.map(item => {
                    const state = (asFlower(item) ?? asCrop(item))?.state;
                    if (!state || !isGrowingStage(state.stage) || state.plantedAt === undefined) return item;
                    moved = true;
                    shifted++;
                    return { ...item, state: { ...state, plantedAt: Math.max(0, state.plantedAt - shiftMs) } };
                });
                return moved ? { ...room, placed } : room;
            });
            if (shifted > 0) await this.editor.applyRooms(rooms);
            return { shifted, report: await this.rollTo(await this.reachableDay()) };
        });
    }

    /**
     * Where a bed stands on the growth ladder (#4607), for the inspect card:
     * its rung, the next one and when it arrives (server epoch ms), and
     * whether it drank on the garden's day. Null for anything that is not a
     * flower or a crop bed. Read-only and synchronous: the stage is the one
     * last settled, which every entry point and the threshold timer keep
     * current on a trusted clock.
     */
    growthStatus(item: PlacedItem): GardenGrowthStatus | null {
        const state = (asFlower(item) ?? asCrop(item))?.state;
        if (!state) return null;
        const day = this.lastDay();
        return {
            stage: state.stage,
            nextStage: nextGrowthStage(state.stage),
            nextAtMs: nextStageAtMs(state, growMsFor(item.furnitureId)),
            watered: !!day && state.wateredDay === day,
        };
    }

    harvest(roomId: string, instanceId: string): Promise<HarvestResult> {
        return this.serial(async () => {
            if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
            const report = await this.rollTo(await this.reachableDay());
            if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
            const rooms = this.editor.rooms();
            const room = rooms.find(r => r.id === roomId);
            const harvested = room ? harvestCrop(room, instanceId, this.growthNow()) : null;
            if (!harvested) return { ok: false, reason: 'not-ripe' };

            const dayKey = report.dayKey;
            const allowed = await this.save.mutateTownRecords(current => {
                const home = isRecord(current.home) ? current.home : {};
                const stamp = isRecord(home['harvest']) ? home['harvest'] : {};
                // Never let a clock moving backwards reopen the cap either.
                const day = typeof stamp['day'] === 'string'
                    ? laterDayKey(stamp['day'], dayKey) : dayKey;
                const count = stamp['day'] === day && typeof stamp['count'] === 'number'
                    ? Math.max(0, stamp['count']) : 0;
                if (count >= BALANCE.homeCrops.harvestsPerGameDay) {
                    return { patch: {}, result: false };
                }
                return {
                    patch: { home: { ...current.home, harvest: { day, count: count + 1 } } },
                    result: true,
                };
            });
            if (!allowed) return { ok: false, reason: 'daily-cap' };

            // The once-bound is recorded before resetting the bed and paying.
            await this.editor.applyRooms(rooms.map(r => r.id === roomId ? harvested.room : r));
            await this.itemGrants.grant({
                id: `harvest:${instanceId}:${dayKey}`,
                itemId: harvested.itemId,
                qty: harvested.qty,
                source: 'harvest',
            });
            return { ok: true, dayKey, qty: harvested.qty };
        });
    }

    private async waterOnce(roomId: string, instanceId: string): Promise<WaterResult> {
        if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
        const canIndex = bestWateringCan(await this.bagIds());
        const can = wateringCanAt(canIndex);
        if (!can) return { ok: false, reason: 'no-can' };
        // Resolve yesterday before replacing its water stamp with today's.
        const report = await this.rollTo(await this.reachableDay());
        if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };

        const room = this.editor.rooms().find(r => r.id === roomId);
        const item = room?.placed.find(p => p.instanceId === instanceId);
        const flower = item ? asFlower(item) ?? asCrop(item) : undefined;
        if (!room || !flower) return { ok: false, reason: 'not-a-flower' };

        const dayKey = report.dayKey;
        if (flower.state.wateredDay === dayKey) {
            return { ok: false, reason: 'already-watered' };
        }
        // v2: a can that reaches waters the patch around the bed you face.
        const targets = wateringTargets(room, instanceId, can.reach)
            .map(target => ({ target, state: (asFlower(target) ?? asCrop(target))!.state }))
            .filter(entry => entry.state.wateredDay !== dayKey);
        // The stamp, and on a growing bed the watered boost (#4607).
        const nowMs = this.growthNow();
        for (const { target, state } of targets) {
            await this.editor.setFlowerState(roomId, target.instanceId, wateredState(state, target.furnitureId, dayKey, nowMs));
        }
        // A can that does more than water leaves a mark for tonight's roll.
        if (can.breedBonus > 0 || can.radiant) {
            await this.records.mutateGarden(rec => {
                let tended = sanitizeGardenRecord(rec).tended;
                for (const { target } of targets) {
                    tended = withTendMark(tended, target.instanceId, dayKey, mark => ({
                        ...mark, can: Math.max(mark.can ?? -1, canIndex),
                    }));
                }
                return { rec: { ...rec, tended }, result: null };
            });
        }
        return { ok: true, dayKey, stage: flower.state.stage, watered: targets.length };
    }

    // ─── v2 verbs (doc 31 §2.4) ───

    /**
     * A friend's water, applied by the OWNER (MP-1: the visitor never
     * writes; the party channel hands the owner a request and the owner's
     * client decides). The flower drinks if it has not yet, and the visitor
     * is counted on its tend mark either way, which is what raises tonight's
     * chance (`visitorBreedBonus`). No can check: the can is the visitor's.
     */
    waterForVisitor(roomId: string, instanceId: string, visitorId: string): Promise<GardenToolResult<{ visitors: number }>> {
        return this.serial(async () => {
            if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
            if (!visitorId || visitorId.length > 64) return { ok: false, reason: 'no-visitor' };
            const report = await this.rollTo(await this.reachableDay());
            const room = this.editor.rooms().find(r => r.id === roomId);
            const item = room?.placed.find(p => p.instanceId === instanceId);
            const flower = item ? asFlower(item) : undefined;
            if (!flower) return { ok: false, reason: 'not-a-flower' };
            const dayKey = report.dayKey;
            if (flower.state.wateredDay !== dayKey) {
                await this.editor.setFlowerState(
                    roomId, instanceId, wateredState(flower.state, flower.item.furnitureId, dayKey, this.growthNow()),
                );
            }
            const visitors = await this.records.mutateGarden(rec => {
                const tended = withTendMark(sanitizeGardenRecord(rec).tended, instanceId, dayKey, mark => ({
                    ...mark, visitors: [...new Set([...(mark.visitors ?? []), visitorId])].slice(0, 8),
                }));
                return { rec: { ...rec, tended }, result: tended[instanceId].visitors?.length ?? 0 };
            });
            return { ok: true, dayKey, visitors };
        });
    }

    /**
     * Dig a flower up with the Shovel and set it down at `cell` in
     * `toRoomId`, state and all (`transplantFlower`). Without a Shovel the
     * answer is `no-shovel`, and the scene offers Pick instead.
     */
    transplant(fromRoomId: string, instanceId: string, toRoomId: string, cell: Cell): Promise<GardenToolResult> {
        return this.serial(async () => {
            if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
            if (!(await this.hasShovel())) return { ok: false, reason: 'no-shovel' };
            const report = await this.rollTo(await this.reachableDay());
            const rooms = this.editor.rooms();
            const moved = transplantFlower({
                rooms, fromRoomId, instanceId, toRoomId, to: cell,
                tier: this.editor.tier(),
                bucketCount: bucketCount(rooms, toRoomId),
                ...(toRoomId === EXTERIOR_ID && { blockedGround: this.editor.blockedGround(), coveredGround: this.editor.coveredGround() }),
            });
            if (!moved.ok) return moved;
            await this.editor.applyRooms(moved.rooms);
            return { ok: true, dayKey: report.dayKey };
        });
    }

    /**
     * Pick a bloom (`pickBloom`): `bloom_<colour>` into the bag, the plant
     * back to a bud. The layout is written before the grant, as `harvest`
     * does, and the grant id is the flower and the day, so a retry pays once.
     */
    pick(roomId: string, instanceId: string): Promise<GardenToolResult<{ itemId: string }>> {
        return this.serial(async () => {
            if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
            const report = await this.rollTo(await this.reachableDay());
            const rooms = this.editor.rooms();
            const room = rooms.find(r => r.id === roomId);
            const picked = room ? pickBloom(room, instanceId, this.growthNow()) : ({ ok: false, reason: 'not-a-flower' } as const);
            if (!picked.ok) return picked;
            if (!getItemDef(picked.itemId)) return { ok: false, reason: 'unavailable' };
            await this.editor.applyRooms(rooms.map(r => (r.id === roomId ? picked.room : r)));
            await this.itemGrants.grant({
                id: `pick:${instanceId}:${report.dayKey}`, itemId: picked.itemId, qty: 1, source: 'harvest',
            });
            return { ok: true, dayKey: report.dayKey, itemId: picked.itemId };
        });
    }

    /** Spend one Compost to take `compostBoostHours` off a growing flower (#4607), once a flower a day. */
    compost(roomId: string, instanceId: string): Promise<GardenToolResult<{ stage: string }>> {
        return this.serial(async () => {
            if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
            if (!getItemDef(COMPOST_ITEM_ID)) return { ok: false, reason: 'unavailable' };
            if (!(await this.bagIds()).has(COMPOST_ITEM_ID)) return { ok: false, reason: 'no-compost' };
            const report = await this.rollTo(await this.reachableDay());
            const dayKey = report.dayKey;
            const mark = (await this.garden()).tended?.[instanceId];
            if (mark?.day === dayKey && mark.composted) return { ok: false, reason: 'already-composted' };
            const rooms = this.editor.rooms();
            const room = rooms.find(r => r.id === roomId);
            const fed = room ? compostFlower(room, instanceId, this.growthNow()) : ({ ok: false, reason: 'not-a-flower' } as const);
            if (!fed.ok) return fed;
            if (!(await this.save.removeFromBag(COMPOST_ITEM_ID, 1))) return { ok: false, reason: 'no-compost' };
            await this.editor.applyRooms(rooms.map(r => (r.id === roomId ? fed.room : r)));
            await this.records.mutateGarden(rec => ({
                rec: {
                    ...rec,
                    tended: withTendMark(sanitizeGardenRecord(rec).tended, instanceId, dayKey, m => ({ ...m, composted: true })),
                },
                result: null,
            }));
            return { ok: true, dayKey, stage: fed.stage };
        });
    }

    /**
     * Pull a weed patch (`pullWeeds`): no tool needed. Plant Fiber, and a
     * Lucky Clover from a clover patch.
     */
    pullWeeds(roomId: string, instanceId: string): Promise<GardenToolResult<{ items: { itemId: string; qty: number }[] }>> {
        return this.serial(async () => {
            if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
            const report = await this.rollTo(await this.reachableDay());
            const rooms = this.editor.rooms();
            const room = rooms.find(r => r.id === roomId);
            const pulled = room ? pullWeeds(room, instanceId) : ({ ok: false, reason: 'not-weeds' } as const);
            if (!pulled.ok) return pulled;
            await this.editor.applyRooms(rooms.map(r => (r.id === roomId ? pulled.room : r)));
            const items = pulled.items.filter(entry => !!getItemDef(entry.itemId));
            for (const entry of items) {
                await this.itemGrants.grant({
                    id: `weeds:${instanceId}:${entry.itemId}`, itemId: entry.itemId, qty: entry.qty, source: 'harvest',
                });
            }
            return { ok: true, dayKey: report.dayKey, items };
        });
    }

    /** The seed bags this save holds, oldest first. */
    async seedBags(): Promise<GardenSeedBag[]> {
        return (await this.garden()).seedBags ?? [];
    }

    /** Dig a seed up into a seed bag with the Shovel (`bagSeedling`). */
    bagSeed(roomId: string, instanceId: string): Promise<GardenToolResult<{ bag: GardenSeedBag }>> {
        return this.serial(async () => {
            if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
            if (!(await this.hasShovel())) return { ok: false, reason: 'no-shovel' };
            const report = await this.rollTo(await this.reachableDay());
            if (((await this.garden()).seedBags?.length ?? 0) >= BALANCE.gardenV2.seedBagCap) {
                return { ok: false, reason: 'bag-full' };
            }
            const rooms = this.editor.rooms();
            const room = rooms.find(r => r.id === roomId);
            const dug = room ? bagSeedling(room, instanceId) : ({ ok: false, reason: 'not-a-flower' } as const);
            if (!dug.ok) return dug;
            // Bag first, then the layout: a crash between them leaves a copy, never a lost line.
            await this.addSeedBag(dug.bag);
            await this.editor.applyRooms(rooms.map(r => (r.id === roomId ? dug.room : r)));
            return { ok: true, dayKey: report.dayKey, bag: dug.bag };
        });
    }

    /** Whether something new may stand there: the editor's rules. */
    fits(room: RoomLayout, item: PlacedItem): PlacementResult {
        return validatePlacement({
            room, tier: this.editor.tier(), placedInBucket: bucketCount(this.editor.rooms(), room.id),
            ...(room.id === EXTERIOR_ID && { blockedGround: this.editor.blockedGround(), coveredGround: this.editor.coveredGround() }),
        }, item);
    }

    /** Plant seed bag `index` at `cell` in `roomId`, as an unwatered mound born today and planted now (#4607). */
    plantSeedBag(index: number, roomId: string, cell: Cell): Promise<GardenToolResult> {
        return this.serial(async () => {
            if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
            const report = await this.rollTo(await this.reachableDay());
            const bag = (await this.garden()).seedBags?.[index];
            if (!bag) return { ok: false, reason: 'no-seed-bag' };
            const rooms = this.editor.rooms();
            const room = rooms.find(r => r.id === roomId);
            if (!room) return { ok: false, reason: 'out-of-bounds' };
            const taken = new Set(rooms.flatMap(r => r.placed.map(p => p.instanceId)));
            let counter = 0;
            const id = (): string => `${seedBagPlacement(bag, cell, report.dayKey, '').furnitureId}-bag-${report.dayKey}-${counter}`;
            while (taken.has(id())) counter++;
            const item = seedBagPlacement(bag, cell, report.dayKey, id(), this.growthNow() ?? undefined);
            const checked = this.fits(room, item);
            if (!checked.ok) return { ok: false, reason: checked.reason };
            // Layout first, then the bag: a crash between them leaves the bag, never a lost line.
            await this.editor.applyRooms(rooms.map(r => (r.id === roomId ? { ...r, placed: [...r.placed, item] } : r)));
            await this.takeSeedBagAt(index, bag);
            return { ok: true, dayKey: report.dayKey };
        });
    }

    /**
     * Take seed bag `index` out of the save as a gift or trade token
     * (`seedBagToken`), for the parcel or market that carries it. The token
     * is the whole seed; `receiveSeedBag` is the other end.
     */
    giveSeedBag(index: number): Promise<GardenToolResult<{ token: string }>> {
        return this.serial(async () => {
            if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
            const rec = await this.garden();
            const bag = rec.seedBags?.[index];
            if (!bag) return { ok: false, reason: 'no-seed-bag' };
            await this.takeSeedBagAt(index, bag);
            return { ok: true, dayKey: rec.rolledDay ?? '', token: seedBagToken(bag) };
        });
    }

    /** A gifted or traded seed bag arrives (`parseSeedBagToken`); refused when it is not a seed. */
    receiveSeedBag(token: string): Promise<GardenToolResult<{ bag: GardenSeedBag }>> {
        return this.serial(async () => {
            const bag = parseSeedBagToken(token);
            if (!bag) return { ok: false, reason: 'no-seed-bag' };
            const rec = await this.garden();
            if ((rec.seedBags?.length ?? 0) >= BALANCE.gardenV2.seedBagCap) return { ok: false, reason: 'bag-full' };
            await this.addSeedBag(bag);
            return { ok: true, dayKey: rec.rolledDay ?? '', bag };
        });
    }

    private async addSeedBag(bag: GardenSeedBag): Promise<void> {
        await this.records.mutateGarden(rec => {
            const bags = sanitizeGardenRecord(rec).seedBags ?? [];
            return { rec: { ...rec, seedBags: [...bags, bag].slice(0, BALANCE.gardenV2.seedBagCap) }, result: null };
        });
    }

    /** Remove the bag at `index`, but only if it is still the one the caller read. */
    private async takeSeedBagAt(index: number, expected: GardenSeedBag): Promise<void> {
        await this.records.mutateGarden(rec => {
            const bags = [...(sanitizeGardenRecord(rec).seedBags ?? [])];
            const at = bags[index] && sanitizeSeedBag(bags[index])?.genes === expected.genes &&
                bags[index].species === expected.species
                ? index
                : bags.findIndex(bag => bag.species === expected.species && bag.genes === expected.genes);
            if (at < 0) return { rec, result: null };
            bags.splice(at, 1);
            return { rec: { ...rec, seedBags: bags }, result: null };
        });
    }

    /** What the residents do tonight, from who lives here and their types. */
    private async helpers(): Promise<GardenHelpers> {
        const residents = await this.residents.residents();
        return gardenHelpers(residents.map(entry => ({
            species: entry.species,
            types: getPMDSpecies(entry.species)?.types ?? [],
        })));
    }

    /**
     * The whole roll, for one target day.
     *
     * Every room is rolled, not just the yard: doc 31 §2.1 never says a flower
     * indoors is a different flower, the beds are `outdoors: true` but not
     * `yardOnly`, and a windowsill bed that never grew would be a silent
     * inconsistency nobody could debug from the screen.
     */
    private async rollTo(target: string): Promise<GardenRollReport> {
        const report = await this.rollDays(target);
        this.lastDay.set(report.dayKey);
        const settled = await this.settleNow(report.dayKey);
        if (!settled) return report;
        // A flower that climbed counts as the garden having moved, so the
        // plot says it (`roll.grew` / `roll.bloomed`). A crop raises no event
        // and only redraws (the yard watches its room).
        return {
            ...report,
            rolled: report.rolled || settled.events.length > 0,
            events: [...report.events, ...settled.events],
            firstBlooms: [...report.firstBlooms, ...settled.firstBlooms],
            tickets: report.tickets + settled.tickets,
            completed: [...report.completed, ...settled.completed],
            firstRadiant: [...(report.firstRadiant ?? []), ...settled.firstRadiant],
        };
    }

    /**
     * Settle every bed at the trusted `now` (#4607), with `migrate`: a
     * growing bed with no `plantedAt` is anchored where it stands. The Ledger
     * first, then the layout, as the roll writes them: a crash between the
     * two leaves a first bloom recorded and a bed one settle behind, and the
     * next settle raises the same `bloomed` again, which `recordBlooms`
     * ignores. Null when nothing moved, the clock is untrusted or a visit is
     * on.
     */
    private async settleNow(dayKey: string): Promise<SettleReport | null> {
        if (this.visits.readOnly()) return null;
        const nowMs = this.growthNow();
        if (nowMs === null) return null;
        const first = settleRooms(this.editor.rooms(), nowMs);
        if (!first) return null;
        const blooms = first.events
            .filter(event => event.kind === 'bloomed' && event.colour)
            .map(event => ({ species: event.species, colour: event.colour!, dayKey, radiant: event.radiant === true }));
        for (const event of first.events) event.dayKey = dayKey;
        const update = blooms.length === 0
            ? null
            : await this.records.mutateGarden(rec => {
                const ledger = recordBlooms(sanitizeGardenRecord(rec), blooms, dayKey);
                return { rec: ledger.rec, result: ledger };
            });
        if (update && update.tickets > 0) await this.payTickets(update.tickets);
        // The rooms as they stand after those awaits, settled at the same
        // instant: an editor commit made meanwhile is kept, not overwritten.
        if (!this.visits.readOnly()) {
            const fresh = settleRooms(this.editor.rooms(), nowMs);
            if (fresh) await this.editor.applyRooms(fresh.rooms);
        }
        return {
            events: first.events,
            firstBlooms: update?.firstBlooms ?? [],
            tickets: update?.tickets ?? 0,
            completed: update?.completed ?? [],
            firstRadiant: update?.firstRadiant ?? [],
        };
    }

    /** The day roll alone, for one target day (see `rollTo`, which settles after it). */
    private async rollDays(target: string): Promise<GardenRollReport> {
        if (this.visits.readOnly()) return NO_ROLL(target);

        const stored = await this.garden();
        const from = stored.rolledDay ?? target;
        const to = laterDayKey(from, target);
        // Nothing to do: the pointer is already there. The common case by far
        // — every plot entry after the first of a day lands here, having read
        // one document and written none.
        if (to === from && stored.rolledDay && !stored.pendingRoll) return NO_ROLL(from);

        const plotSeed = stored.pendingRoll?.seed ?? stored.seed ?? mintPlotSeed();
        const tier = this.editor.tier();
        const rooms = this.editor.rooms();
        const helpers = stored.pendingRoll ? undefined : await this.helpers();
        const luckyCharm = stored.pendingRoll ? false : carriesLuckyCharm(await this.bagIds());

        const rolled: RoomLayout[] = [];
        const events: GardenEvent[] = [];
        const rainDays = new Set<string>();
        let changed = false;
        for (const room of rooms) {
            const result = rollGarden({
                room, tier, plotSeed, from, to,
                blockedGround: room.id === 'yard' ? this.editor.closedGround() : undefined,
                rain: debugRainOverride(this.debugRain()),
                // v2 (doc 31 §2.4): tend marks, residents, seasons, weeds and
                // a Lucky Charm in the bag.
                tended: stored.tended,
                helpers,
                seasons: true,
                weeds: true,
                luckyCharm,
            });
            rolled.push(result.room);
            events.push(...result.events);
            for (const day of result.rainDays) rainDays.add(day);
            if (result.room !== room) changed = true;
        }

        // Persist the complete result BEFORE the layout. Reloading between
        // writes re-applies the same rooms instead of breeding a second time.
        const pending = stored.pendingRoll ?? {
            rooms: rolled, dayKey: to, events, rainDays: [...rainDays], seed: plotSeed,
        };
        if (!stored.pendingRoll) {
            await this.records.mutateGarden(rec => ({
                rec: { ...rec, seed: plotSeed, pendingRoll: pending }, result: null,
            }));
        }
        if (changed || stored.pendingRoll) await this.editor.applyRooms(pending.rooms);

        // What bloomed, in the order it happened — a `bloomed` event is the
        // only thing that can enter the Ledger, because a bud is not a flower
        // anybody has seen the colour of yet.
        const blooms = pending.events
            .filter(event => event.kind === 'bloomed' && event.colour)
            .map(event => ({
                species: event.species,
                colour: event.colour!,
                dayKey: event.dayKey ?? pending.dayKey,
                radiant: event.radiant === true,
            }))
            .sort((a, b) => a.dayKey.localeCompare(b.dayKey));

        const update = await this.records.mutateGarden(rec => {
            const ledger = recordBlooms(sanitizeGardenRecord(rec), blooms, pending.dayKey);
            const next = { ...ledger.rec, rolledDay: pending.dayKey, seed: plotSeed };
            // A tend mark is for one night; the nights rolled have used theirs.
            const tended = pruneTendMarks(next.tended, pending.dayKey);
            if (tended) next.tended = tended;
            delete next.pendingRoll;
            return {
                rec: next,
                result: ledger,
            };
        });

        // Tickets last, and outside the records mutation: they land in the
        // Play Yard's ledger, which is a different field of the same document
        // and therefore a different serialised write (`recordYardTable` owns
        // that one). Paying after recording means the worst case is a hybrid
        // recorded but unpaid — a missing five tickets — rather than tickets
        // paid for a bloom no ledger remembers, which would pay again.
        if (update.tickets > 0) await this.payTickets(update.tickets);

        // v2: Honey a Combee left. One grant per room and day, so a replayed
        // journal pays once; nothing until the Honey item row exists.
        if (getItemDef(HONEY_ITEM_ID)) {
            for (const event of pending.events.filter(e => e.kind === 'honey')) {
                await this.itemGrants.grant({
                    id: `honey:${event.roomId ?? ''}:${event.dayKey ?? pending.dayKey}`,
                    itemId: HONEY_ITEM_ID,
                    qty: BALANCE.gardenV2.helpers.honeyQty,
                    source: 'harvest',
                });
            }
        }

        if (pending.dayKey < target) return this.rollDays(target);
        return {
            rolled: true,
            dayKey: pending.dayKey,
            events: pending.events,
            firstBlooms: update.firstBlooms,
            tickets: update.tickets,
            completed: update.completed,
            firstRadiant: update.firstRadiant,
            rained: pending.rainDays.length > 0,
        };
    }

    /**
     * Credit hybrid tickets straight onto the Play Yard balance.
     *
     * Deliberately NOT through `recordYardTable`: that function records a
     * finished GAME and applies the daily earn cap, and neither is true here
     * — a hybrid's first bloom is a once-per-save event (the Ledger's own
     * idempotence is the guard) and letting a pacing cap eat it would lose it
     * forever. `BALANCE.flowerHybridTickets` says the same thing.
     */
    private async payTickets(amount: number): Promise<void> {
        await this.save.mutateTownRecords(current => {
            const yard = current.yard;
            if (!yard) {
                return {
                    patch: {
                        yard: {
                            tickets: amount,
                            day: '',
                            earnedToday: 0,
                            games: {},
                            prizes: [],
                        },
                    },
                    result: null,
                };
            }
            return {
                patch: { yard: { ...yard, tickets: yard.tickets + amount } },
                result: null,
            };
        });
    }

    /**
     * Whether a species' set is complete, for the Ledger page's summary line.
     * A thin pass-through so the dialog does not import the pure module AND
     * the service to ask two halves of one question.
     */
    speciesComplete(rec: PmdGardenRecord, species: FlowerSpecies): boolean {
        return speciesComplete(rec, species);
    }

    /** Did it rain on the plot on a given day? (`?debug` and the specs.) */
    async rainedOn(dayKey: string): Promise<boolean> {
        const rec = await this.garden();
        return rec.seed === undefined ? false : rainedOn(rec.seed, dayKey);
    }

    /**
     * A snapshot of every flower on the plot, for `__pmdTestApi.gardenState()`
     * and the `?debug` overlay. Read-only and allocation-cheap; a probe that
     * had to infer a genotype from a tint would be asserting on the art.
     */
    gardenState(): {
        roomId: string;
        instanceId: string;
        furnitureId: string;
        species: string;
        genes: string;
        colour: string;
        stage: string;
        /** v2: a radiant flower. */
        radiant: boolean;
        wateredDay: string | null;
        /** #4607: the server instant it was planted at, in epoch ms (null until a trusted clock planted it). */
        plantedAt: number | null;
        /** #4607: growth watering and Compost took off, in ms. */
        boostMs: number;
        /** #4607: when it reaches its next rung, in server epoch ms; null when it is not growing. */
        nextStageAt: number | null;
        x: number;
        y: number;
    }[] {
        const out: ReturnType<GardenService['gardenState']> = [];
        const rooms = this.visits.snapshot()?.rooms ?? this.editor.rooms();
        for (const room of rooms) {
            for (const item of room.placed) {
                const flower = asFlower(item);
                if (!flower) continue;
                out.push({
                    roomId: room.id,
                    instanceId: item.instanceId,
                    furnitureId: item.furnitureId,
                    species: flower.species,
                    genes: flower.state.genes,
                    colour: flower.colour,
                    stage: flower.state.stage,
                    radiant: isRadiantGenes(flower.state.genes),
                    wateredDay: flower.state.wateredDay ?? null,
                    plantedAt: flower.state.plantedAt ?? null,
                    boostMs: flower.state.boostMs ?? 0,
                    nextStageAt: nextStageAtMs(flower.state, growMsFor(item.furnitureId)),
                    x: item.x,
                    y: item.y,
                });
            }
        }
        return out;
    }
}

/**
 * Mint this plot's breeding seed, once ever.
 *
 * `Math.random` here and nowhere else in the feature, and it is the right
 * tool for exactly this: the seed has to differ BETWEEN players (or every
 * garden in the world breeds identically) and must never change again for
 * one of them, which is what storing it achieves. Every roll after this is
 * derived from it (`garden.ts`), so nothing downstream is random at all.
 */
function mintPlotSeed(): number {
    return freshSeed({ nonZero: 'one' });
}

/** The timer fires this long after a threshold, so the settle lands on the far side of it. */
const SETTLE_LATE_MS = 50;

/** Every room settled at `nowMs` with `migrate`, or null when nothing moved. */
function settleRooms(rooms: readonly RoomLayout[], nowMs: number): { rooms: RoomLayout[]; events: GardenEvent[] } | null {
    const events: GardenEvent[] = [];
    let changed = false;
    const out = rooms.map(room => {
        const settled = settleGrowth(room, nowMs, { migrate: true });
        if (settled.room !== room) changed = true;
        events.push(...settled.events);
        return settled.room;
    });
    return changed ? { rooms: out, events } : null;
}

/**
 * The soonest instant a bed on the plot needs settling: its next threshold,
 * or `nowMs` for a growing bed with no `plantedAt` yet (its trusted settle
 * anchors it). Null when nothing is growing.
 */
function soonestGrowthMs(rooms: readonly RoomLayout[], nowMs: number): number | null {
    let soonest: number | null = null;
    for (const room of rooms) {
        for (const item of room.placed) {
            const state = (asFlower(item) ?? asCrop(item))?.state;
            if (!state || !isGrowingStage(state.stage)) continue;
            const at = state.plantedAt === undefined ? nowMs : nextStageAtMs(state, growMsFor(item.furnitureId));
            if (at !== null && (soonest === null || at < soonest)) soonest = at;
        }
    }
    return soonest;
}

/**
 * Pieces already in the slot bucket `roomId` counts against: the yard has its
 * own cap, and every interior room shares one (`PlacementContext.placedInBucket`).
 */
function bucketCount(rooms: readonly RoomLayout[], roomId: string): number {
    const exterior = roomId === EXTERIOR_ID;
    return rooms
        .filter(room => (room.id === EXTERIOR_ID) === exterior)
        .reduce((sum, room) => sum + room.placed.length, 0);
}

/** The roll's `rain` option for a debug weather choice: undefined keeps the plot's own. */
function debugRainOverride(choice: GardenDebugRain): boolean | undefined {
    return choice === 'seeded' ? undefined : choice === 'rain';
}

/** Flowers only: a convenience the scene uses before it offers the verb. */
export function isFlowerPlacement(furnitureId: string): boolean {
    return !!flowerSpeciesOf(furnitureId);
}

/** A fresh record, re-exported so callers need one import, not two. */
export { emptyGardenRecord };
