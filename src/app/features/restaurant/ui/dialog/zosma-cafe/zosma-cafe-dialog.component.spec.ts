import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import type { WorldCafeServerFrame } from '@singularity/pmd-contracts';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService, type InputDevice } from '../../../../../core/services/input/input-device.service';
import { RestaurantRecordsService } from '../../../services/restaurant-records.service';
import { ZosmaCafeMealService } from '../../../services/zosma-cafe-meal.service';
import { ZosmaCafePromptsService } from '../../../services/zosma-cafe-prompts.service';
import { ZosmaCafeService } from '../../../services/zosma-cafe.service';
import { ZosmaCafeKitchenService } from '../../../services/zosma-cafe-kitchen.service';
import { emptyRestaurantRecord } from '../../../lib/economy/restaurant-records';
import type { PmdRestaurantRecord } from '../../../lib/economy/restaurant-records';
import { enText } from '../../../../../../testing/en-pack';
import { fakeCafeState } from '../../../../../../testing/fake-world-socket';
import { fakeZosmaCafe, type FakeZosmaCafe } from '../../../../../../testing/fake-zosma-cafe';
import { fakeInputDevice } from '../../../../../../testing/input-device-drive';
import { ZosmaCafeDialogComponent } from './zosma-cafe-dialog.component';

/**
 * The Zosma café's counter (doc 75 §6.2) over a stand-in café service: what
 * each player sees for who they are to the café (visitor, waiting, offered,
 * cook, head chef), every action a named native button that calls the café's
 * sender, and one polite live region saying what a press did and a countdown
 * at its marks.
 */

const trans = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`)),
};

const ALIASES: Record<string, string> = {
    'w-me': 'Quiet Me #0001',
    'w-bea': 'Brave Bea #0002',
    'w-amy': 'Calm Amy #0003',
    'w-cook': 'Bold Cook #0004',
};

const MENU = ['steak', 'hotcakes', 'apple_slices'];
const NOW = 5_000_000;

/** Bea runs it, open. */
const BEAS = fakeCafeState({
    status: 'held',
    chef: { peer: 'w-bea', since: 1 },
    crew: ['w-bea'],
    settings: { name: 'Bea Bistro', menu: MENU, theme: 'check', open: 1 },
});

/** We run it, closed, with a cook, Amy asking, and an order of Amy's. */
const MINE = fakeCafeState({
    status: 'held',
    chef: { peer: 'w-me', since: 1 },
    crew: ['w-me', 'w-cook'],
    requests: ['w-amy'],
    settings: { name: 'Bolt Bistro', menu: MENU, theme: 'classic', open: 0 },
    orders: [{ id: 'o1', from: 'w-amy', dish: 'steak', st: 'placed' }],
});

interface Setup {
    cafe: FakeZosmaCafe;
    root: HTMLElement;
    detect: () => void;
    live: () => string;
    button: (text: string) => HTMLButtonElement | undefined;
    confirm: ReturnType<typeof vi.fn>;
    records: { renameCafe: ReturnType<typeof vi.fn>; saveZosmaPreset: ReturnType<typeof vi.fn> };
    clock: { now: number };
    kitchen: { canJoinCrew: WritableSignal<boolean>; inCrewKitchen: WritableSignal<boolean>; joinCrew: ReturnType<typeof vi.fn> };
}

async function setup(state: WorldCafeServerFrame | null, opts: { eligible?: boolean; record?: PmdRestaurantRecord } = {}): Promise<Setup> {
    const cafe = fakeZosmaCafe(state);
    const clock = { now: NOW };
    const confirm = vi.fn(async () => true);
    const kitchen = { canJoinCrew: signal(false), inCrewKitchen: signal(false), joinCrew: vi.fn(async () => true) };
    const record = signal<PmdRestaurantRecord>(opts.record ?? { ...emptyRestaurantRecord(), cafeName: 'Bolt Bistro' });
    const records = {
        record: record.asReadonly(),
        load: vi.fn(async () => record()),
        renameCafe: vi.fn(async (raw: string) => ({ ok: true, name: raw === '' ? null : raw })),
        saveZosmaPreset: vi.fn(async () => undefined),
    };
    await TestBed.configureTestingModule({
        imports: [ZosmaCafeDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { eligible: opts.eligible ?? true } },
            { provide: DialogRef, useValue: { close: vi.fn(), disableClose: false } },
            { provide: ZosmaCafeService, useValue: cafe },
            { provide: ZosmaCafeKitchenService, useValue: kitchen },
            { provide: ZosmaCafePromptsService, useValue: { now: () => clock.now, aliasOf: (p: string) => ALIASES[p] ?? '…' } },
            { provide: RestaurantRecordsService, useValue: records },
            {
                provide: ZosmaCafeMealService,
                useValue: { money: signal(500).asReadonly(), lastMeal: signal(null).asReadonly(), refreshMoney: vi.fn(async () => undefined) },
            },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: TranslationService, useValue: trans },
            { provide: DialogService, useValue: { walkFocus: vi.fn(), claimInput: () => () => undefined, confirm, drivesInput: () => false } },
            { provide: InputDeviceService, useValue: fakeInputDevice(signal<InputDevice>('keyboard')) },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => new Subject(), analog: () => new Subject() },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ZosmaCafeDialogComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const detect = () => fixture.detectChanges();
    const live = () => root.querySelector('.announce')?.textContent?.trim() ?? '';
    const button = (text: string) =>
        Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent?.trim() === text);
    return { cafe, root, detect, live, button, confirm, records, clock, kitchen };
}

/** Let the live region's clear-then-say settle. */
async function settle(s: Setup): Promise<void> {
    await Promise.resolve();
    s.detect();
}

describe('ZosmaCafeDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it("offers the crew the crew's kitchen, and says so once this party is it (doc 75 §3.2)", async () => {
        const cook = fakeCafeState({ ...BEAS, crew: ['w-bea', 'w-me'] });
        const s = await setup(cook);
        expect(s.button("Go to the crew's kitchen")).toBeUndefined();
        s.kitchen.canJoinCrew.set(true);
        s.detect();
        s.button("Go to the crew's kitchen")!.click();
        expect(s.kitchen.joinCrew).toHaveBeenCalled();
        await Promise.resolve();
        await settle(s);
        expect(s.live()).toBe("You're in the crew's kitchen.");
        s.kitchen.canJoinCrew.set(false);
        s.kitchen.inCrewKitchen.set(true);
        s.detect();
        expect(s.root.textContent).toContain("You're in the crew's kitchen. Cook the orders at the chef's table.");
    });

    it("never offers a visitor the crew's kitchen", async () => {
        const s = await setup(BEAS);
        s.kitchen.canJoinCrew.set(true);
        s.detect();
        expect(s.button("Go to the crew's kitchen")).toBeUndefined();
    });

    it("shows a vacant café's sign: Spinda's name, no head chef, closed, in words", async () => {
        const s = await setup(fakeCafeState({ settings: { name: "Spinda's Café", menu: [], theme: 'classic', open: 0 } }));
        expect(s.root.querySelector('h2')?.textContent).toContain("Spinda's Café");
        expect(s.root.textContent).toContain('No head chef');
        expect(s.root.textContent).toContain('Closed');
        expect(s.root.textContent).toContain('The café is free. Volunteer to run it.');
        s.button('Volunteer as head chef')!.click();
        expect(s.cafe.volunteer).toHaveBeenCalled();
        await settle(s);
        expect(s.live()).toBe('You volunteered to run the café.');
        // Nobody to report while nobody runs it.
        expect(s.button('Report café name')).toBeUndefined();
    });

    it('counts a hand-over down in words, spoken at 10 and 5 seconds and not between', async () => {
        vi.useFakeTimers();
        try {
            const offering = fakeCafeState({ status: 'offering', offer: { peer: 'w-amy', until: NOW + 15_000 }, waitlist: ['w-me'] });
            const s = await setup(offering);
            expect(s.root.querySelector('.status')?.textContent).toContain('The café is offered to Calm Amy #0003: 15 seconds left.');
            const heard: string[] = [];
            for (let ms = 500; ms <= 15_000; ms += 500) {
                s.clock.now = NOW + ms;
                await vi.advanceTimersByTimeAsync(500);
                s.detect();
                const text = s.live();
                if (text && heard.at(-1) !== text) heard.push(text);
            }
            expect(heard).toEqual([
                'The café is offered to Calm Amy #0003: 10 seconds left.',
                'The café is offered to Calm Amy #0003: 5 seconds left.',
            ]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('puts a visitor in line by number with every name, and lets them leave the line', async () => {
        const s = await setup(fakeCafeState({ ...BEAS, waitlist: ['w-amy', 'w-me'] }));
        expect(s.root.textContent).toContain("You're #2 of 2 in line.");
        const rows = Array.from(s.root.querySelectorAll('ol.waitlist li')).map(li => li.textContent?.trim());
        expect(rows).toEqual(['Calm Amy #0003', 'Quiet Me #0001 (you)']);
        expect(s.button('Volunteer as head chef')).toBeUndefined();
        s.button('Leave the line')!.click();
        expect(s.cafe.withdraw).toHaveBeenCalled();
    });

    it('answers an offer from the counter too', async () => {
        const s = await setup(fakeCafeState({ status: 'offering', offer: { peer: 'w-me', until: NOW + 15_000 }, waitlist: [] }));
        expect(s.root.querySelector('.status')?.textContent).toContain('The café is offered to you: 15 seconds to accept.');
        s.button('Accept')!.click();
        expect(s.cafe.acceptOffer).toHaveBeenCalled();
        s.button('Decline')!.click();
        expect(s.cafe.declineOffer).toHaveBeenCalled();
    });

    it('lets a visitor order from an open café with a head chef, and ask to cook once', async () => {
        const s = await setup(BEAS);
        expect(s.root.querySelector('h2')?.textContent).toContain('Bea Bistro');
        expect(s.root.textContent).toContain('Run by Brave Bea #0002');
        expect(s.root.textContent).toContain('Open for orders');
        s.button('Order Steak')!.click();
        expect(s.cafe.order).toHaveBeenCalledWith('steak');
        const ask = s.button('Ask to cook')!;
        ask.click();
        s.detect();
        expect(s.cafe.requestCrew).toHaveBeenCalledTimes(1);
        const asked = s.button('Asked to cook')!;
        expect(asked.getAttribute('aria-disabled')).toBe('true');
        asked.click();
        expect(s.cafe.requestCrew).toHaveBeenCalledTimes(1);
    });

    it('shows no order board while the café is closed or its chef is reconnecting', async () => {
        const s = await setup({ ...BEAS, settings: { ...BEAS.settings, open: 0 } });
        expect(s.root.querySelector('app-zosma-cafe-order-board')).toBeNull();
        expect(s.root.textContent).toContain("The café isn't taking orders right now.");
        expect(s.root.querySelector('app-zosma-cafe-order-board')).toBeNull();
        // Our order from before it closed is still on the book: in view, and ours to cancel.
        s.cafe.set({ ...BEAS, settings: { ...BEAS.settings, open: 0 }, orders: [{ id: 'o9', from: 'w-me', dish: 'steak', st: 'placed' }] });
        s.detect();
        s.button('Cancel the Steak')!.click();
        expect(s.cafe.cancelOrder).toHaveBeenCalledWith('o9');
        s.cafe.set({ ...BEAS, status: 'grace' });
        s.detect();
        expect(s.root.querySelector('app-zosma-cafe-order-board')).toBeNull();
        expect(s.root.textContent).toContain('Run by Brave Bea #0002, reconnecting');
    });

    it('offers no Volunteer or Ask to cook to a player who may not cook yet, and says why', async () => {
        const s = await setup(BEAS, { eligible: false });
        expect(s.button('Volunteer as head chef')).toBeUndefined();
        expect(s.button('Ask to cook')).toBeUndefined();
        expect(s.root.textContent).toContain("Work Spinda's tutorial shift first");
        expect(s.button('Order Steak')).toBeDefined();
    });

    it("reports the café's name only after a confirm that defaults to Cancel", async () => {
        const s = await setup(BEAS);
        s.button('Report café name')!.click();
        await settle(s);
        expect(s.confirm).toHaveBeenCalledWith(expect.objectContaining({ defaultTo: 'cancel' }));
        expect(s.cafe.reportName).toHaveBeenCalled();
        await settle(s);
        expect(s.live()).toBe('Thanks. The name was reported.');
        s.confirm.mockResolvedValueOnce(false);
        s.button('Report café name')!.click();
        await settle(s);
        expect(s.cafe.reportName).toHaveBeenCalledTimes(1);
    });

    it('gives a cook the order book and Leave the crew', async () => {
        const s = await setup({ ...MINE, chef: { peer: 'w-bea', since: 1 }, crew: ['w-bea', 'w-me'], requests: undefined });
        expect(s.root.querySelector('app-zosma-cafe-orders')).not.toBeNull();
        expect(s.root.querySelector('app-zosma-cafe-chef-panel')).toBeNull();
        s.root.querySelector<HTMLButtonElement>('button[aria-label="Mark Steak for Calm Amy #0003 as cooking"]')!.click();
        expect(s.cafe.markOrder).toHaveBeenCalledWith('o1', 'cooking');
        s.button('Leave the crew')!.click();
        expect(s.cafe.leaveCrew).toHaveBeenCalled();
    });

    it('gives the head chef the panel, puts settings up and keeps them as the preset', async () => {
        const s = await setup(MINE);
        expect(s.root.querySelector('app-zosma-cafe-chef-panel')).not.toBeNull();
        expect(s.button('Volunteer as head chef')).toBeUndefined();
        expect(s.button('Report café name')).toBeUndefined();
        s.root.querySelector<HTMLButtonElement>('button[aria-pressed]')!.click();
        expect(s.cafe.setSettings).toHaveBeenCalledWith({ ...MINE.settings, open: 1 });
        expect(s.records.saveZosmaPreset).toHaveBeenCalledWith({ menu: MENU, theme: 'classic' });
        s.root.querySelector<HTMLButtonElement>('button[aria-label="Take Calm Amy #0003 onto the crew"]')!.click();
        expect(s.cafe.acceptCrew).toHaveBeenCalledWith('w-amy');
        await settle(s);
        expect(s.live()).toBe('Calm Amy #0003 joined the crew.');
    });

    it("hangs a new name on the player's save and puts it up; empty is the theme's default", async () => {
        const s = await setup(MINE);
        const field = s.root.querySelector<HTMLInputElement>('app-restaurant-sign-field input')!;
        field.value = 'Volt Diner';
        field.dispatchEvent(new Event('input'));
        s.detect();
        s.button('Hang the sign')!.click();
        await settle(s);
        await settle(s);
        expect(s.records.renameCafe).toHaveBeenCalledWith('Volt Diner');
        expect(s.cafe.setSettings).toHaveBeenLastCalledWith({ ...MINE.settings, name: 'Volt Diner' });
        field.value = '';
        field.dispatchEvent(new Event('input'));
        s.detect();
        s.button('Hang the sign')!.click();
        await settle(s);
        await settle(s);
        expect(s.cafe.setSettings).toHaveBeenLastCalledWith({ ...MINE.settings, name: "Spinda's Café" });
    });

    it('says a press that could not be sent did not go through', async () => {
        const s = await setup(BEAS);
        s.cafe.failSends();
        s.button('Order Steak')!.click();
        await settle(s);
        expect(s.live()).toBe("That didn't go through. Try again.");
    });

    it('says the café is gone when the state goes', async () => {
        const s = await setup(BEAS);
        s.cafe.set(null);
        s.detect();
        expect(s.root.textContent).toContain("The café isn't here any more.");
    });
});
