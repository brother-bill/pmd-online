import { DestroyRef, Injectable, computed, inject } from '@angular/core';
import { CAFE_TIMING_MS, type CafeSettings, type WorldCafeClientFrame } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    cafeCanCancel,
    cafeCanMarkOrder,
    cafeCanOrder,
    cafeCanRequestCrew,
    cafeCanVolunteer,
    cafeCanWithdraw,
    cafeCrewRole,
    cafeFrame,
    cafeMenu,
    cafeMyOrder,
    cafeOfferUntil,
    cafeServedEvents,
    cafeSettingsProblem,
    cafeWaitPlace,
    type CafeServedEvent,
    type CafeState,
} from '../lib/kitchen/zosma-cafe';
import { PartySessionService } from '../../multiplayer/services/party-session.service';

/** The real input that counts as a head chef still being there (doc 75 §2.2: keys and pointer, never timers). */
const ACTIVITY_EVENTS = ['keydown', 'pointerdown'] as const;

/**
 * The Zosma café on this client (#4189, doc 75 §6.1): the relay's café state
 * as signals, and one typed sender per client op. No UI (client-cafe-ui
 * reads this).
 *
 * The state comes through `PartySessionService.worldCafe`, which is `null`
 * outside the café's room, outside a world, and whenever `BALANCE.worldCafe`
 * is off. Every sender checks the café's own rule first (`zosma-cafe.ts`'s
 * `can*`) and returns whether the frame left; the relay never replies, it
 * sends the café's next state.
 *
 * The idle heartbeat (`active`) goes out on real keyboard or pointer input,
 * at most every `CAFE_TIMING_MS.activityMinInterval`, and only while this
 * player is the head chef. A pad press reaches it through `noteActivity()`.
 */
@Injectable({ providedIn: 'root' })
export class ZosmaCafeService {
    private readonly party = inject(PartySessionService);

    /** The café's latest state, or `null` (see the class doc). */
    readonly cafe = computed<CafeState | null>(() => (BALANCE.worldCafe ? this.party.worldCafe() : null));
    /** Our world peer id, or `null` before `welcome`. */
    readonly self = this.party.worldSelfId;

    private readonly view = computed(() => {
        const cafe = this.cafe();
        const self = this.self();
        return cafe === null || self === null ? null : { cafe, self };
    });

    /** Visitor, cook or head chef; `null` with no café. */
    readonly role = computed(() => {
        const v = this.view();
        return v ? cafeCrewRole(v.cafe, v.self) : null;
    });
    readonly isHeadChef = computed(() => this.role() === 'headChef');
    /** Our place on the waitlist, from 1, or `null`. */
    readonly waitPlace = computed(() => {
        const v = this.view();
        return v ? cafeWaitPlace(v.cafe, v.self) : null;
    });
    /** When the café's offer to us runs out (relay clock), or `null`. */
    readonly offerUntil = computed(() => {
        const v = this.view();
        return v ? cafeOfferUntil(v.cafe, v.self) : null;
    });
    /** The dishes a visitor can order, in the head chef's order. */
    readonly menu = computed(() => {
        const cafe = this.cafe();
        return cafe ? cafeMenu(cafe) : [];
    });
    readonly myOrder = computed(() => {
        const v = this.view();
        return v ? cafeMyOrder(v.cafe, v.self) : null;
    });
    readonly canVolunteer = computed(() => {
        const v = this.view();
        return v !== null && cafeCanVolunteer(v.cafe, v.self);
    });
    readonly canRequestCrew = computed(() => {
        const v = this.view();
        return v !== null && cafeCanRequestCrew(v.cafe, v.self);
    });
    /** The idle prompt's deadline (relay clock), sent to the head chef only; `null` when not prompted. */
    readonly idlePromptUntil = computed(() => (this.isHeadChef() ? this.cafe()?.prompt?.until ?? null : null));
    /** The crew's P2P room code, sent to crew members only. Joining it is client-cafe-ui's (doc 75 §3.2). */
    readonly crewCode = computed(() => (this.role() === 'visitor' ? null : this.cafe()?.code ?? null));

    /**
     * Called once for each order that turns `served` (doc 75 §2.6): the
     * visitor's meal when `mine`, the crew's wage when `crew` and not `mine`.
     * One listener; client-dishes is it.
     */
    onServed?: (event: CafeServedEvent) => void;

    /** When the last `active` left (`Date.now()`), so the heartbeat holds to the relay's pace. */
    private lastActiveAt = Number.NEGATIVE_INFINITY;
    private canceledId: string | null = null;
    /** The state the last transition was read against. */
    private seen: CafeState | null = null;

    constructor() {
        const onCafe = (next: CafeState | null): void => this.stateChanged(next);
        this.party.onWorldCafe = onCafe;
        const onInput = (): void => {
            this.noteActivity();
        };
        if (typeof window !== 'undefined') {
            for (const type of ACTIVITY_EVENTS) window.addEventListener(type, onInput, { capture: true, passive: true });
        }
        inject(DestroyRef).onDestroy(() => {
            if (this.party.onWorldCafe === onCafe) this.party.onWorldCafe = undefined;
            if (typeof window === 'undefined') return;
            for (const type of ACTIVITY_EVENTS) window.removeEventListener(type, onInput, { capture: true });
        });
    }

    /**
     * Real input happened: tell the relay the head chef is still here, unless
     * an `active` left inside `CAFE_TIMING_MS.activityMinInterval` (the relay
     * counts no more often than that). Nothing while not the head chef.
     */
    noteActivity(): boolean {
        if (!this.isHeadChef() || Date.now() - this.lastActiveAt < CAFE_TIMING_MS.activityMinInterval) return false;
        return this.sendActive();
    }

    /** Answer the idle prompt ("still cooking?") at once, whatever the heartbeat's pace. */
    stillCooking(): boolean {
        return this.isHeadChef() && this.sendActive();
    }

    volunteer(): boolean {
        return this.guarded(cafeCanVolunteer, { t: 'cafe', op: 'volunteer' });
    }

    withdraw(): boolean {
        return this.guarded(cafeCanWithdraw, { t: 'cafe', op: 'withdraw' });
    }

    acceptOffer(): boolean {
        return this.offerUntil() !== null && this.send({ t: 'cafe', op: 'accept' });
    }

    declineOffer(): boolean {
        return this.offerUntil() !== null && this.send({ t: 'cafe', op: 'decline' });
    }

    /** The head chef sets the whole of the café's settings (doc 75 §2.4); false for any `cafeSettingsProblem`. */
    setSettings(settings: CafeSettings): boolean {
        if (!this.isHeadChef() || cafeSettingsProblem(settings) !== null) return false;
        return this.send({ t: 'cafe', op: 'settings', ...settings });
    }

    requestCrew(): boolean {
        return this.guarded(cafeCanRequestCrew, { t: 'cafe', op: 'crew', action: 'request' });
    }

    /** A cook leaves the crew. The head chef cannot: they hand the café over instead. */
    leaveCrew(): boolean {
        return this.role() === 'cook' && this.send({ t: 'cafe', op: 'crew', action: 'leave' });
    }

    /** The head chef takes a visitor who asked onto the crew. */
    acceptCrew(peer: string): boolean {
        const cafe = this.cafe();
        return (
            this.isHeadChef() &&
            cafe !== null &&
            !cafe.crew.includes(peer) &&
            this.send({ t: 'cafe', op: 'crew', action: 'accept', peer })
        );
    }

    /** The head chef takes a cook off the crew. */
    removeCrew(peer: string): boolean {
        const cafe = this.cafe();
        return (
            this.isHeadChef() &&
            cafe !== null &&
            peer !== this.self() &&
            cafe.crew.includes(peer) &&
            this.send({ t: 'cafe', op: 'crew', action: 'remove', peer })
        );
    }

    order(dish: string): boolean {
        return this.guarded((cafe, self) => cafeCanOrder(cafe, self, dish), { t: 'cafe', op: 'order', dish });
    }

    cancelOrder(orderId: string): boolean {
        const sent = this.guarded((cafe, self) => cafeCanCancel(cafe, self, orderId), {
            t: 'cafe',
            op: 'cancel',
            order: orderId,
        });
        if (sent) this.canceledId = orderId;
        return sent;
    }

    /** The last order this player took back themselves, or `null`: any other that goes unserved, the café dropped. */
    canceledByUs(): string | null {
        return this.canceledId;
    }

    markOrder(orderId: string, st: 'cooking' | 'ready' | 'served'): boolean {
        return this.guarded((cafe, self) => cafeCanMarkOrder(cafe, self, orderId, st), {
            t: 'cafe',
            op: 'orderState',
            order: orderId,
            st,
        });
    }

    /** Report the café's name (a visitor or cook; never the head chef's own). */
    reportName(): boolean {
        const role = this.role();
        return role !== null && role !== 'headChef' && this.send({ t: 'cafe', op: 'report', kind: 'name' });
    }

    private sendActive(): boolean {
        const sent = this.send({ t: 'cafe', op: 'active' });
        if (sent) this.lastActiveAt = Date.now();
        return sent;
    }

    private guarded(rule: (cafe: CafeState, self: string) => boolean, frame: WorldCafeClientFrame): boolean {
        const v = this.view();
        return v !== null && rule(v.cafe, v.self) && this.send(frame);
    }

    /** Every café request leaves through here: the flag, then the contract, then the world room. */
    private send(frame: WorldCafeClientFrame): boolean {
        if (!BALANCE.worldCafe) return false;
        const parsed = cafeFrame(frame);
        return parsed !== null && this.party.sendWorldCafe(parsed);
    }

    private stateChanged(next: CafeState | null): void {
        const prev = this.seen;
        this.seen = BALANCE.worldCafe ? next : null;
        const self = this.self();
        if (this.seen === null || self === null) return;
        for (const event of cafeServedEvents(prev, this.seen, self)) this.onServed?.(event);
    }
}
