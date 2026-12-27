import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Subject } from 'rxjs';
import type { WorldCafeServerFrame } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { ZosmaCafePromptDialogComponent } from '../ui/dialog/zosma-cafe/zosma-cafe-prompt-dialog.component';
import { emptyRestaurantRecord } from '../lib/economy/restaurant-records';
import type { PmdRestaurantRecord } from '../lib/economy/restaurant-records';
import { cafeSettingsProblem } from '../lib/kitchen/zosma-cafe';
import { enText } from '../../../../testing/en-pack';
import { fakeCafeState } from '../../../../testing/fake-world-socket';
import { fakeZosmaCafe, type FakeZosmaCafe } from '../../../../testing/fake-zosma-cafe';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { RestaurantRecordsService } from './restaurant-records.service';
import { RestaurantSessionService } from './restaurant-session.service';
import { ZosmaCafeMealService, type CafeMealOutcome } from './zosma-cafe-meal.service';
import { ZosmaCafePromptsService } from './zosma-cafe-prompts.service';
import { ZosmaCafeService } from './zosma-cafe.service';

/**
 * The café's unasked moments (doc 75 §2.2, §2.4, §6.2): the offer and the
 * idle prompt open and close with the relay's deadlines and answer through
 * the café's senders; a new head chef's preset goes up; and the news a
 * player hears anywhere in the room goes to the polite announcer.
 */

const trans = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`)),
};

interface FakePrompt {
    component: unknown;
    config: { data: { kind: string; until: number }; role?: string; ariaDescribedBy?: string };
    options: unknown;
    closed: Subject<unknown>;
    close: (result?: unknown) => void;
}

const NOW = 9_000_000;
const MENU = ['steak', 'hotcakes', 'apple_slices'];

function harness(initial: WorldCafeServerFrame | null, record: PmdRestaurantRecord = emptyRestaurantRecord()) {
    const cafe: FakeZosmaCafe = fakeZosmaCafe(initial);
    const prompts: FakePrompt[] = [];
    const announced: string[] = [];
    const notices: string[] = [];
    const lastMeal = signal<{ order: string; dish: string; outcome: CafeMealOutcome } | null>(null);
    const room = { dialogOpen: false, cooking: false, beaOnRoster: true };
    TestBed.configureTestingModule({
        providers: [
            { provide: ZosmaCafeService, useValue: cafe },
            {
                provide: DialogService,
                useValue: {
                    hasOpenDialogs: () => room.dialogOpen,
                    open: (component: unknown, config: FakePrompt['config'], options: unknown) => {
                        const closed = new Subject<unknown>();
                        const prompt: FakePrompt = {
                            component,
                            config,
                            options,
                            closed,
                            close: (result?: unknown) => {
                                closed.next(result);
                                closed.complete();
                            },
                        };
                        prompts.push(prompt);
                        return prompt;
                    },
                },
            },
            { provide: RestaurantRecordsService, useValue: { load: async () => record } },
            { provide: ZosmaCafeMealService, useValue: { lastMeal } },
            {
                provide: RestaurantSessionService,
                useValue: {
                    get active() {
                        return room.cooking;
                    },
                },
            },
            { provide: ScreenNoticeService, useValue: { show: ({ text }: { text: string }) => void notices.push(text) } },
            { provide: ServerClock, useValue: { now: () => new Date(NOW) } },
            {
                provide: PartySessionService,
                useValue: { worldPeerName: (peer: string) => (room.beaOnRoster && peer === 'w-bea' ? 'Brave Bea #0002' : null) },
            },
            { provide: TranslationService, useValue: trans },
            { provide: LiveAnnouncer, useValue: { announce: async (text: string) => void announced.push(text) } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    const service = TestBed.inject(ZosmaCafePromptsService);
    const flush = () => TestBed.tick();
    flush();
    return { service, cafe, prompts, announced, notices, lastMeal, room, flush };
}

const offeredTo = (peer: string, until = NOW + 15_000) =>
    fakeCafeState({ status: 'offering', offer: { peer, until }, waitlist: [] });

describe('ZosmaCafePromptsService', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('opens the offer as an alert prompt with its deadline, and closes it when the offer goes', () => {
        const { cafe, prompts, flush } = harness(fakeCafeState());
        expect(prompts).toHaveLength(0);
        cafe.set(offeredTo('w-me'));
        flush();
        expect(prompts).toHaveLength(1);
        expect(prompts[0].component).toBe(ZosmaCafePromptDialogComponent);
        expect(prompts[0].config.role).toBe('alertdialog');
        expect(prompts[0].config.data).toMatchObject({ kind: 'offer', until: NOW + 15_000 });
        expect(prompts[0].config.ariaDescribedBy).toBe('zosma-cafe-offer-body zosma-cafe-offer-time');
        expect(prompts[0].options).toEqual({ prompt: true });
        const closed = vi.fn();
        prompts[0].closed.subscribe({ complete: closed });
        // Taken by the next in line (we timed out): the prompt goes, and nothing is answered.
        cafe.set(offeredTo('w-amy'));
        flush();
        expect(closed).toHaveBeenCalled();
        expect(cafe.acceptOffer).not.toHaveBeenCalled();
        expect(cafe.declineOffer).not.toHaveBeenCalled();
        expect(prompts).toHaveLength(1);
    });

    it('answers the offer as pressed, and treats Escape or the X as a decline', () => {
        const { cafe, prompts, flush } = harness(offeredTo('w-me'));
        prompts[0].close('accept');
        expect(cafe.acceptOffer).toHaveBeenCalledTimes(1);
        cafe.set(fakeCafeState());
        flush();
        cafe.set(offeredTo('w-me', NOW + 30_000));
        flush();
        prompts[1].close(undefined);
        expect(cafe.declineOffer).toHaveBeenCalledTimes(1);
    });

    it('asks an idle head chef, and "Still cooking" answers at once', () => {
        const held = fakeCafeState({ status: 'held', chef: { peer: 'w-me', since: 1 }, crew: ['w-me'], settings: { name: 'Bolt', menu: MENU, theme: 'classic', open: 1 } });
        const { cafe, prompts, flush } = harness(held);
        cafe.set({ ...held, prompt: { until: NOW + 30_000 } });
        flush();
        const idle = prompts.find(p => p.config.data.kind === 'idle')!;
        expect(idle.config.data.until).toBe(NOW + 30_000);
        idle.close('accept');
        expect(cafe.stillCooking).toHaveBeenCalledTimes(1);
        // Answered, the relay drops the prompt: nothing re-opens.
        cafe.set(held);
        flush();
        expect(prompts.filter(p => p.config.data.kind === 'idle')).toHaveLength(1);
    });

    it("puts the new head chef's own name, menu and theme up as they take the café", async () => {
        const record: PmdRestaurantRecord = {
            ...emptyRestaurantRecord(),
            cafeName: 'Bolt Bistro',
            zosmaMenu: ['oran_stew', 'dream_juice', 'steak'],
            zosmaTheme: 'check',
            cosmetics: { owned: ['cloth_check'] },
        };
        const { cafe, flush } = harness(offeredTo('w-me'), record);
        cafe.set(fakeCafeState({ status: 'held', chef: { peer: 'w-me', since: 2 }, crew: ['w-me'], settings: { name: "Spinda's Café", menu: [], theme: 'classic', open: 0 } }));
        flush();
        await vi.waitFor(() => expect(cafe.setSettings).toHaveBeenCalled());
        const settings = cafe.setSettings.mock.calls[0][0] as Parameters<typeof cafeSettingsProblem>[0];
        expect(settings).toEqual({ name: 'Bolt Bistro', menu: ['oran_stew', 'dream_juice', 'steak'], theme: 'check', open: 0 });
        expect(cafeSettingsProblem(settings)).toBeNull();
    });

    it("sends the theme's translated name for a chef with none of their own", async () => {
        const { cafe, flush } = harness(offeredTo('w-me'));
        cafe.set(fakeCafeState({ status: 'held', chef: { peer: 'w-me', since: 2 }, crew: ['w-me'] }));
        flush();
        await vi.waitFor(() => expect(cafe.setSettings).toHaveBeenCalled());
        expect((cafe.setSettings.mock.calls[0][0] as { name: string }).name).toBe("Spinda's Café");
    });

    it('announces the claim window, a new head chef and our order moving on, never the snapshot on walking in', () => {
        const beas = fakeCafeState({ status: 'held', chef: { peer: 'w-bea', since: 1 }, crew: ['w-bea'], settings: { name: 'Bea', menu: MENU, theme: 'classic', open: 1 } });
        const { cafe, announced, flush } = harness(beas);
        expect(announced).toEqual([]);
        cafe.set({ ...beas, orders: [{ id: 'o1', from: 'w-me', dish: 'steak', st: 'placed' }] });
        flush();
        cafe.set({ ...beas, orders: [{ id: 'o1', from: 'w-me', dish: 'steak', st: 'cooking' }] });
        flush();
        cafe.set({ ...beas, orders: [{ id: 'o1', from: 'w-me', dish: 'steak', st: 'served' }] });
        flush();
        cafe.set(fakeCafeState({ status: 'claiming', claimUntil: NOW + 5_000 }));
        flush();
        cafe.set({ ...beas, chef: { peer: 'w-me', since: 3 }, crew: ['w-me'] });
        flush();
        expect(announced).toEqual([
            'Your Steak is ordered.',
            'Your Steak is cooking.',
            'The café is free! Volunteer within 5 seconds.',
            "You're the head chef now.",
        ]);
    });

    describe('what is put on screen, not only read out', () => {
        const run = (chef: string, crew: string[], orders: WorldCafeServerFrame['orders'] = [], requests?: string[]) =>
            fakeCafeState({
                status: 'held',
                chef: { peer: chef, since: 1 },
                crew,
                settings: { name: 'Bea', menu: MENU, theme: 'classic', open: 1 },
                orders,
                ...(requests ? { requests } : {}),
            });
        const mine = (st: 'placed' | 'cooking' | 'ready' | 'served') => [{ id: 'o1', from: 'w-me', dish: 'steak', st }];

        it("the visitor's dish is ready, then served and what it came to, in one line", () => {
            const { cafe, notices, announced, lastMeal, flush } = harness(run('w-bea', ['w-bea'], mine('cooking')));
            cafe.set(run('w-bea', ['w-bea'], mine('ready')));
            flush();
            expect(notices).toEqual(['Your Steak is ready!']);
            cafe.set(run('w-bea', ['w-bea'], mine('served')));
            flush();
            expect(notices).toHaveLength(1);
            lastMeal.set({ order: 'o1', dish: 'steak', outcome: 'eaten' });
            flush();
            expect(notices[1]).toBe(
                'Your Steak was served. You paid 80 Poké. The meal goes with you on your next expedition, in place of any meal before it.',
            );
            lastMeal.set({ order: 'o2', dish: 'steak', outcome: 'short' });
            flush();
            expect(notices[2]).toContain('You no longer had 80 Poké');
            // The notice reads itself out: nothing is said twice.
            expect(announced).toEqual([]);
        });

        it('an order the café dropped, and not one its visitor took back', () => {
            const { cafe, notices, flush } = harness(run('w-bea', ['w-bea'], mine('placed')));
            cafe.set(run('w-bea', ['w-bea'], []));
            flush();
            expect(notices).toEqual(['Order canceled.']);
            cafe.set(run('w-bea', ['w-bea'], [{ id: 'o2', from: 'w-me', dish: 'steak', st: 'placed' }]));
            flush();
            cafe.canceledByUs.mockReturnValue('o2');
            cafe.set(run('w-bea', ['w-bea'], []));
            flush();
            expect(notices).toEqual(['Order canceled.']);
        });

        it('to the crew: a new order until their kitchen cooks, and to the head chef who asks to cook', () => {
            const { cafe, notices, room, flush } = harness(run('w-me', ['w-me']));
            const order = { id: 'o1', from: 'w-bea', dish: 'steak', st: 'placed' as const };
            cafe.set(run('w-me', ['w-me'], [order]));
            flush();
            expect(notices).toEqual(['Steak for Brave Bea #0002: Ordered']);
            cafe.set(run('w-me', ['w-me'], [order], ['w-bea']));
            flush();
            expect(notices[1]).toBe('Brave Bea #0002 asks to cook');
            room.cooking = true;
            cafe.set(run('w-me', ['w-me'], [order, { ...order, id: 'o2' }], ['w-bea']));
            flush();
            expect(notices).toHaveLength(2);
        });

        it('to a visitor taken onto the crew, and only spoken with a dialog up', () => {
            const { cafe, notices, announced, room, flush } = harness(run('w-bea', ['w-bea']));
            room.dialogOpen = true;
            cafe.set(run('w-bea', ['w-bea', 'w-me']));
            flush();
            expect(notices).toEqual([]);
            expect(announced).toEqual([expect.stringContaining('joined the crew.')]);
        });
    });

    it('still names a head chef whose connection dropped: the roster has let them go, the café has not', () => {
        const held = fakeCafeState({ status: 'held', chef: { peer: 'w-bea', since: 1 }, crew: ['w-bea'] });
        const { service, cafe, room, flush } = harness(held);
        room.beaOnRoster = false;
        cafe.set({ ...held, status: 'grace' });
        flush();
        expect(service.aliasOf('w-bea')).toBe('Brave Bea #0002');
        // Gone from the café too: forgotten.
        cafe.set(fakeCafeState());
        flush();
        expect(service.aliasOf('w-bea')).toBe('…');
    });

    it('does nothing at all with no café', () => {
        const { prompts, announced, cafe } = harness(null);
        expect(prompts).toEqual([]);
        expect(announced).toEqual([]);
        expect(cafe.setSettings).not.toHaveBeenCalled();
    });
});
