import { vi } from 'vitest';
import { computed, signal } from '@angular/core';
import type { WorldCafeServerFrame } from '@singularity/pmd-contracts';
import {
    cafeCanRequestCrew,
    cafeCanVolunteer,
    cafeCrewRole,
    cafeMenu,
    cafeMyOrder,
    cafeOfferUntil,
    cafeWaitPlace,
} from '../app/features/restaurant/lib/kitchen/zosma-cafe';

/**
 * A stand-in `ZosmaCafeService` for the café's UI specs (doc 75 §6.2): the
 * same signals, derived by the same pure reads (`zosma-cafe.ts`) from a
 * state the test sets, and every sender a spy that returns `sent`. The real
 * service, over the real world room, is `zosma-cafe.service.spec.ts`'s.
 */
export function fakeZosmaCafe(initial: WorldCafeServerFrame | null = null, self = 'w-me') {
    const state = signal<WorldCafeServerFrame | null>(initial);
    const me = signal<string | null>(self);
    const view = computed(() => {
        const cafe = state();
        const id = me();
        return cafe && id !== null ? { cafe, self: id } : null;
    });
    let sent = true;
    const spy = () => vi.fn((..._args: unknown[]) => sent);
    const role = computed(() => {
        const v = view();
        return v ? cafeCrewRole(v.cafe, v.self) : null;
    });
    const isHeadChef = computed(() => role() === 'headChef');
    return {
        cafe: state.asReadonly(),
        self: me.asReadonly(),
        role,
        isHeadChef,
        waitPlace: computed(() => {
            const v = view();
            return v ? cafeWaitPlace(v.cafe, v.self) : null;
        }),
        offerUntil: computed(() => {
            const v = view();
            return v ? cafeOfferUntil(v.cafe, v.self) : null;
        }),
        menu: computed(() => {
            const cafe = state();
            return cafe ? cafeMenu(cafe) : [];
        }),
        myOrder: computed(() => {
            const v = view();
            return v ? cafeMyOrder(v.cafe, v.self) : null;
        }),
        canVolunteer: computed(() => {
            const v = view();
            return v !== null && cafeCanVolunteer(v.cafe, v.self);
        }),
        canRequestCrew: computed(() => {
            const v = view();
            return v !== null && cafeCanRequestCrew(v.cafe, v.self);
        }),
        idlePromptUntil: computed(() => (isHeadChef() ? state()?.prompt?.until ?? null : null)),
        crewCode: computed(() => (role() === 'visitor' ? null : state()?.code ?? null)),
        noteActivity: spy(),
        stillCooking: spy(),
        volunteer: spy(),
        withdraw: spy(),
        acceptOffer: spy(),
        declineOffer: spy(),
        setSettings: spy(),
        requestCrew: spy(),
        leaveCrew: spy(),
        acceptCrew: spy(),
        removeCrew: spy(),
        order: spy(),
        cancelOrder: spy(),
        canceledByUs: vi.fn((): string | null => null),
        markOrder: spy(),
        reportName: spy(),
        /** Test controls. */
        set: (next: WorldCafeServerFrame | null) => state.set(next),
        setSelf: (id: string | null) => me.set(id),
        failSends: () => void (sent = false),
    };
}

export type FakeZosmaCafe = ReturnType<typeof fakeZosmaCafe>;
