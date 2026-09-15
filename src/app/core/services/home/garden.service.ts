import { Injectable, inject } from '@angular/core';
import { localDayKey } from '@singularity/pmd-contracts';
import { SaveService } from '../save/save.service';
import { TownRecordsService } from '../town-records/town-records.service';
import { HomeEditorStore } from './home-editor.store';
import { HomeVisitStore } from './home-visit.store';
import { WATERING_CAN_ID } from '../../../shared/config/item-registry';
import { flowerSpeciesOf } from '../../../shared/config/flower-genetics';
import type { FlowerColour, FlowerSpecies } from '../../../shared/config/flower-genetics';
import {
    asFlower,
    dayKeyAdd,
    emptyGardenRecord,
    gardenDayKey,
    laterDayKey,
    rainedOn,
    recordBlooms,
    rollGarden,
    speciesComplete,
} from '../../../shared/lib/home/garden';
import type { GardenEvent, PmdGardenRecord } from '../../../shared/lib/home/garden';
import type { RoomLayout } from '../../../shared/lib/home/placement';

/**
 * The garden's day roll and its watering can (design doc 31 §2.1, ticket D4)
 * — a FACADE over three owners, and an owner of nothing itself.
 *
 * The rules are pure (`shared/lib/home/garden.ts`), the layout belongs to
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
 * Layout before record is deliberate. A crash between them re-runs the roll
 * next time (the pointer never moved) against a layout that has already
 * advanced — so a flower grows twice at worst. The other order loses a
 * morning's growth and can pay a hybrid's tickets for a bloom that then
 * un-happened. In a client-authoritative save, "do it again" beats "lose it",
 * which is the same call `recordCoinFlip` documents from the other side.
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

@Injectable({ providedIn: 'root' })
export class GardenService {
    private readonly save = inject(SaveService);
    private readonly records = inject(TownRecordsService);
    private readonly editor = inject(HomeEditorStore);
    private readonly visits = inject(HomeVisitStore);

    /** The Ledger as stored, for the Team Log and the Wares shelf. */
    async record(): Promise<PmdGardenRecord> {
        return this.records.garden();
    }

    /**
     * What day it is in the garden right now — the local day, or later if a
     * nap has pushed the pointer ahead of the calendar (`gardenDayKey`).
     */
    async today(now = new Date()): Promise<string> {
        return gardenDayKey(await this.records.garden(), localDayKey(now));
    }

    /** Is there a Watering Can in the bag? The `water` verb's one gate. */
    async hasWateringCan(): Promise<boolean> {
        const bag = await this.save.getBag();
        return bag.some(row => row.itemId === WATERING_CAN_ID && row.qty > 0);
    }

    /**
     * Roll the garden up to the current calendar day.
     *
     * Called when the plot scene comes up — which is also the reason the whole
     * thing had to be seeded rather than random: walking onto the plot is
     * something a player does over and over, and a reload must not be a
     * reroll (doc 31 §2.1). A pointer already at or past today does nothing
     * and writes nothing.
     */
    async rollToToday(now = new Date()): Promise<GardenRollReport> {
        return this.rollTo(localDayKey(now), now);
    }

    /**
     * Sleep advances the garden by one day (doc 31 §2.3: a bed "passes the
     * day → the flower timer ticks, and this is the *only* way to advance a
     * day without leaving").
     *
     * One day past wherever the pointer is, which after a normal afternoon is
     * tomorrow. `TownRecordsService.recordHomeSleep` is what stops a second
     * nap counting — it reports `advanced: false` on the same local day — so
     * the scene calls this ONLY on a real advance and the garden never grows
     * by pressing a key twice.
     */
    async rollForSleep(now = new Date()): Promise<GardenRollReport> {
        const rec = await this.records.garden();
        const from = gardenDayKey(rec, localDayKey(now));
        return this.rollTo(dayKeyAdd(from, 1), now);
    }

    /**
     * Water one flower: stamp the garden's current day onto it.
     *
     * The stamp is the garden's day, never `localDayKey` — after a nap the
     * pointer is a day ahead, and a can that wrote the calendar date would be
     * watering yesterday, which the next roll would read as a flower that
     * went unwatered (`garden.ts`'s second load-bearing rule).
     *
     * Watering twice in a day is refused rather than being a no-op write: the
     * player gets told the flower is already watered, which is the difference
     * between a rule and a key that seems broken (doc 19 §7).
     */
    async water(roomId: string, instanceId: string, now = new Date()): Promise<WaterResult> {
        if (this.visits.readOnly()) return { ok: false, reason: 'visiting' };
        if (!(await this.hasWateringCan())) return { ok: false, reason: 'no-can' };

        const room = this.editor.rooms().find(r => r.id === roomId);
        const item = room?.placed.find(p => p.instanceId === instanceId);
        const flower = item ? asFlower(item) : undefined;
        if (!flower) return { ok: false, reason: 'not-a-flower' };

        const dayKey = await this.today(now);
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
    private async rollTo(target: string, now: Date): Promise<GardenRollReport> {
        if (this.visits.readOnly()) return NO_ROLL(target);

        const stored = await this.records.garden();
        const local = localDayKey(now);
        const from = gardenDayKey(stored, local);
        const to = laterDayKey(from, target);
        // Nothing to do: the pointer is already there. The common case by far
        // — every plot entry after the first of a day lands here, having read
        // one document and written none.
        if (to === from && stored.rolledDay) return NO_ROLL(from);

        const plotSeed = stored.seed ?? mintPlotSeed();
        const tier = this.editor.tier();
        const rooms = this.editor.rooms();

        const rolled: RoomLayout[] = [];
        const events: GardenEvent[] = [];
        const rainDays = new Set<string>();
        let changed = false;
        for (const room of rooms) {
            const result = rollGarden({ room, tier, plotSeed, from, to });
            rolled.push(result.room);
            events.push(...result.events);
            for (const day of result.rainDays) rainDays.add(day);
            if (result.room !== room) changed = true;
        }

        if (changed) await this.editor.applyRooms(rolled);

        // What bloomed, in the order it happened — a `bloomed` event is the
        // only thing that can enter the Ledger, because a bud is not a flower
        // anybody has seen the colour of yet.
        const blooms = events
            .filter(event => event.kind === 'bloomed' && event.colour)
            .map(event => ({ species: event.species, colour: event.colour! }));

        const update = await this.records.mutateGarden(rec => {
            const ledger = recordBlooms(rec, blooms, to);
            return {
                rec: { ...ledger.rec, rolledDay: to, seed: plotSeed },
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

        return {
            rolled: true,
            dayKey: to,
            events,
            firstBlooms: update.firstBlooms,
            tickets: update.tickets,
            completed: update.completed,
            rained: rainDays.size > 0,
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
    return Math.floor(Math.random() * 0x7fffffff) || 1;
}

/** Flowers only: a convenience the scene uses before it offers the verb. */
export function isFlowerPlacement(furnitureId: string): boolean {
    return !!flowerSpeciesOf(furnitureId);
}

/** A fresh record, re-exported so callers need one import, not two. */
export { emptyGardenRecord };
