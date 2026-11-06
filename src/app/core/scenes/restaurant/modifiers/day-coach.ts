import { BALANCE } from '../../../../shared/config/balance.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import type { DayModifierKind } from '../../../../shared/config/restaurant/days.config';
import { dayOf, outageAt } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';

/**
 * The run's coach marks (owner report 2026-11-06): each new mechanic of a
 * run is introduced with ONE short card, at the moment it first happens —
 * the first picky ticket, the first flicker of a power cut, the critic at
 * the door — rather than all at once on the day card, which any key skips.
 *
 * Phaser-free and derived from the machine's state alone, so
 * `day-coach.spec.ts` can walk it. A kind is coached only on a day that
 * brings it NEW to the run: one whose kind no earlier day of the run's
 * ledger played. So a plain run coaches days 2–9 once each and day 10's
 * reprise says nothing, while a Remix coaches each kind on whichever day
 * it lands. The card goes away on A / E / a tap, when the day ends, or after
 * `BALANCE.restaurant.coachMarkSeconds` of service — the rule stays on the
 * HUD's day badge all day, so nothing is lost when it does.
 */

/** The line of a kind's coach mark. */
export function dayCoachKey(kind: DayModifierKind): string {
    return `story.restaurant.coach.${kind}`;
}

/** Kinds the day brings that no earlier day of the run played, in the day's order. */
export function newKinds(state: KitchenState): DayModifierKind[] {
    const def = dayOf(state);
    const run = state.run;
    if (!def || !run) return [];
    const played = new Set(run.ledger.filter(row => row.day < run.day).flatMap(row => row.mods));
    return def.mods.map(mod => mod.kind).filter(kind => !played.has(kind));
}

/** Is `kind` happening in the room right now — the moment its card explains? */
export function kindLive(state: KitchenState, kind: DayModifierKind): boolean {
    const groups = state.customers;
    switch (kind) {
        case 'picky':
            return groups.some(g => g.phase === 'ordered' && g.members.some(m => m.change !== undefined));
        case 'outage':
            return outageAt(state) !== null;
        case 'critic':
            return groups.some(g => g.critic === true);
        case 'courses':
            return groups.some(g => g.course === 2 || (g.phase === 'eating' && g.members.some(m => m.next !== undefined)));
        case 'rush':
            return groups.some(g => g.rush === true);
        case 'spills':
            return (state.puddles?.length ?? 0) > 0;
        case 'shortage':
            return !!state.run?.today?.short;
        case 'offMenu':
            return groups.some(g => g.members.some(m => m.fallback !== undefined));
    }
}

const TICKS = Math.round(BALANCE.restaurant.coachMarkSeconds * BALANCE.restaurant.tickHz);

export class DayCoach {
    private day = 0;
    private readonly done = new Set<DayModifierKind>();
    private shown: DayModifierKind | null = null;
    private until = 0;
    private short = '';

    /** The kind on the card now, or null. */
    get current(): DayModifierKind | null {
        return this.shown;
    }

    /** The card's params: the rationed ingredient's name, for Short Supply. */
    get params(): Record<string, string> {
        return { item: this.short };
    }

    /** Once per applied state. */
    update(state: KitchenState): DayModifierKind | null {
        const run = state.run;
        if (!run || (state.phase !== 'service' && state.phase !== 'lastOrders')) {
            this.shown = null;
            return null;
        }
        if (run.day !== this.day) {
            this.day = run.day;
            this.done.clear();
            this.shown = null;
        }
        if (this.shown && state.tick >= this.until) this.dismiss();
        if (this.shown) return this.shown;
        const next = newKinds(state).find(kind => !this.done.has(kind) && kindLive(state, kind));
        if (next) {
            this.shown = next;
            this.until = state.tick + TICKS;
            const short = run.today?.short ?? '';
            this.short = getItemDef(short)?.name ?? short;
        }
        return this.shown;
    }

    /** A / E / a tap, or its time is up: this card is read. */
    dismiss(): void {
        if (!this.shown) return;
        this.done.add(this.shown);
        this.shown = null;
    }
}
