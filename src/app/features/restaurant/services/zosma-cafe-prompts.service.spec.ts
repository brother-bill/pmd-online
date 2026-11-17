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
import { RestaurantRecordsService } from './restaurant-records.service';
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
    TestBed.configureTestingModule({
        providers: [
            { provide: ZosmaCafeService, useValue: cafe },
            {
                provide: DialogService,
                useValue: {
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
            { provide: ServerClock, useValue: { now: () => new Date(NOW) } },
            {
                provide: PartySessionService,
                useValue: { worldRoster: signal([{ id: 'w-bea', alias: 'Brave Bea #0002', room: 'restaurant' }]) },
            },
            { provide: TranslationService, useValue: trans },
            { provide: LiveAnnouncer, useValue: { announce: async (text: string) => void announced.push(text) } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    const service = TestBed.inject(ZosmaCafePromptsService);
    const flush = () => TestBed.tick();
    flush();
    return { service, cafe, prompts, announced, flush };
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
            'Your Steak was served.',
            'The café is free! Volunteer within 5 seconds.',
            "You're the head chef now.",
        ]);
    });

    it('does nothing at all with no café', () => {
        const { prompts, announced, cafe } = harness(null);
        expect(prompts).toEqual([]);
        expect(announced).toEqual([]);
        expect(cafe.setSettings).not.toHaveBeenCalled();
    });
});
