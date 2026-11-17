import { Injectable, inject, signal } from '@angular/core';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { DailyCycleService } from '../../../core/services/daily-cycle/daily-cycle.service';
import { SaveService } from '../../../core/services/save/save.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { HomeEditorStore } from './home-editor.store';
import { HomeVisitStore } from './home-visit.store';
import { WATERING_CAN_ID } from '../../../shared/config/item-registry';
import { flowerSpeciesOf } from '../../../shared/config/flower-genetics';
import type { FlowerColour, FlowerSpecies } from '../../../shared/config/flower-genetics';
import {
    asFlower,
    asCrop,
    harvestCrop,
    dayKeyAdd,
    emptyGardenRecord,
    gardenDayKey,
    laterDayKey,
    rainedOn,
    recordBlooms,
    rollGarden,
    speciesComplete,
} from '../../../shared/lib/garden/garden';
import type { GardenEvent } from '../../../shared/types/records/garden';
import type { PmdGardenRecord } from '../../../shared/types/records/garden';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';
import { resetGardenRoom } from '../lib/garden-debug';
import { freshSeed } from '../../../shared/lib/util/rng';
import { isRecord } from '../../../shared/lib/util/is-record';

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
    rained: false,
});

/** Why a watering did not happen — each one has a line to say (WCAG 4.1.3). */
export type WaterRefusal = 'visiting' | 'no-can' | 'not-a-flower' | 'already-watered';

export type WaterResult =
    | { ok: true; dayKey: string; stage: string }
    | { ok: false; reason: WaterRefusal };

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

    /**
     * The F3 Garden panel's weather (owner request 2026-11-04). Session only,
     * never saved: `seeded` is the plot's own rain (`rainedOn`), and every
     * live roll sees exactly that unless a tester picked otherwise here.
     */
    readonly debugRain = signal<GardenDebugRain>('seeded');

    /** The Ledger as stored, for the Team Log and the Wares shelf. */
    async record(): Promise<PmdGardenRecord> {
        return this.records.garden();
    }

    /**
     * The garden's day: the game day (02:00 America/New_York, owned by the
     * daily service) on a trusted clock, never behind the stored pointer —
     * and while the clock is untrusted, the pointer itself.
     */
    async today(): Promise<string> {
        return gardenDayKey(await this.records.garden(), await this.reachableDay());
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
        return (await this.records.garden()).rolledDay ?? dayKey;
    }

    /** Is there a Watering Can in the bag? The `water` verb's one gate. */
    async hasWateringCan(): Promise<boolean> {
        const bag = await this.save.getBag();
        return bag.some(row => row.itemId === WATERING_CAN_ID && row.qty > 0);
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
     * Every flower and crop bed back to an unwatered seed planted today
     * (`resetGardenRoom`: genes kept, weeds and the Ledger untouched), for
     * replaying growth from the start. Returns how many beds were reset;
     * refuses (0) while visiting.
     */
    debugResetGarden(): Promise<number> {
        return this.serial(async () => {
            if (this.visits.readOnly()) return 0;
            const day = await this.today();
            const changed = this.editor.rooms()
                .map(room => ({ before: room, after: resetGardenRoom(room, day) }))
                .filter(pair => pair.after !== pair.before);
            if (changed.length === 0) return 0;
            await this.editor.applyRooms(changed.map(pair => pair.after));
            return changed.reduce(
                (sum, pair) => sum + pair.after.placed.filter((item, i) => item !== pair.before.placed[i]).length,
                0,
            );
        });
    }

    harvest(roomId: string, instanceId: string): Promise<HarvestResult> {
        return this.serial(async () => {
            if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
            const report = await this.rollTo(await this.reachableDay());
            if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
            const rooms = this.editor.rooms();
            const room = rooms.find(r => r.id === roomId);
            const harvested = room ? harvestCrop(room, instanceId) : null;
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
        if (!(await this.hasWateringCan())) return { ok: false, reason: 'no-can' };
        // Resolve yesterday before replacing its water stamp with today's.
        const report = await this.rollTo(await this.reachableDay());
        if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };

        const room = this.editor.rooms().find(r => r.id === roomId);
        const item = room?.placed.find(p => p.instanceId === instanceId);
        const flower = item ? asFlower(item) ?? asCrop(item) : undefined;
        if (!flower) return { ok: false, reason: 'not-a-flower' };

        const dayKey = report.dayKey;
        if (flower.state.wateredDay === dayKey) {
            return { ok: false, reason: 'already-watered' };
        }
        await this.editor.setFlowerState(roomId, instanceId, {
            ...flower.state,
            wateredDay: dayKey,
        });
        return { ok: true, dayKey, stage: flower.state.stage };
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
        if (this.visits.readOnly()) return NO_ROLL(target);

        const stored = await this.records.garden();
        const from = stored.rolledDay ?? target;
        const to = laterDayKey(from, target);
        // Nothing to do: the pointer is already there. The common case by far
        // — every plot entry after the first of a day lands here, having read
        // one document and written none.
        if (to === from && stored.rolledDay && !stored.pendingRoll) return NO_ROLL(from);

        const plotSeed = stored.pendingRoll?.seed ?? stored.seed ?? mintPlotSeed();
        const tier = this.editor.tier();
        const rooms = this.editor.rooms();

        const rolled: RoomLayout[] = [];
        const events: GardenEvent[] = [];
        const rainDays = new Set<string>();
        let changed = false;
        for (const room of rooms) {
            const result = rollGarden({
                room, tier, plotSeed, from, to,
                blockedGround: room.id === 'yard' ? this.editor.blockedGround() : undefined,
                rain: debugRainOverride(this.debugRain()),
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
            .map(event => ({ species: event.species, colour: event.colour!, dayKey: event.dayKey ?? pending.dayKey }))
            .sort((a, b) => a.dayKey.localeCompare(b.dayKey));

        const update = await this.records.mutateGarden(rec => {
            const ledger = recordBlooms(rec, blooms, pending.dayKey);
            const next = { ...ledger.rec, rolledDay: pending.dayKey, seed: plotSeed };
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

        if (pending.dayKey < target) return this.rollTo(target);
        return {
            rolled: true,
            dayKey: pending.dayKey,
            events: pending.events,
            firstBlooms: update.firstBlooms,
            tickets: update.tickets,
            completed: update.completed,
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
        const rec = await this.records.garden();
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
        wateredDay: string | null;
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
                    wateredDay: flower.state.wateredDay ?? null,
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
