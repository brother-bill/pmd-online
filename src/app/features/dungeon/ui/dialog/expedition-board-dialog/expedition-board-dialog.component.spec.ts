import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { Subject } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { esInstant } from '../../../../../../testing/es-pack';
import { enInstant } from '../../../../../../testing/en-pack';
import { ExpeditionBoardDialogComponent } from './expedition-board-dialog.component';
import type { ExpeditionRow } from './expedition-board-dialog.component';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { RescueService } from '../../../services/rescue.service';
import type { PmdRunState } from '../../../../../core/services/database/database.service';

const state = { id: 'run', dungeonId: 'tiny-woods', floorNumber: 2, belly: 80,
    status: 'awaiting-rescue', rescueJobId: 42 } as PmdRunState;
const translate = (key: string, params?: { name?: string; time?: string; item?: string; count?: string }) =>
    params?.count ? `${key}(${[params.name, params.count].filter(Boolean).join(',')})` :
    key === 'story.rescue.waiting-set-out' ? `Waiting for ${params?.name} to set out` :
        key === 'story.rescue.time-left' ? `${params?.time} left` :
            params?.item ? `${key}(${params.item})` : params?.time ? `${key}(${params.time})` : params?.name ? `${key}(${params.name})` : key;

describe('live expedition rescue summary', () => {
    function render(job: ExpeditionRow['rescueJob'], row: Partial<ExpeditionRow> = {}, instant: typeof esInstant = translate) {
        const closed = new Subject<void>();
        const close = vi.fn();
        const confirm = vi.fn().mockResolvedValue(true);
        const cancel = vi.fn().mockResolvedValue(null);
        const release = vi.fn().mockResolvedValue({ kind: 'unavailable' });
        const listMine = vi.fn().mockResolvedValue([]);
        TestBed.configureTestingModule({ imports: [ExpeditionBoardDialogComponent], providers: [
            { provide: DIALOG_DATA, useValue: { rows: [{ state, rescueStatus: 'waiting', rescueJob: job, ...row }] } },
            { provide: DialogRef, useValue: { close, closed } },
            { provide: DialogService, useValue: { confirm } },
            { provide: RescueService, useValue: { cancel, release, listMine } },
            { provide: TranslationService, useValue: { instant } },
            { provide: ServerClock, useValue: { now: () => new Date() } },
        ] });
        const fixture = TestBed.createComponent(ExpeditionBoardDialogComponent);
        fixture.detectChanges();
        TestBed.tick();
        return { fixture, el: fixture.nativeElement as HTMLElement, closed, close, confirm, cancel, release, listMine };
    }
    afterEach(() => vi.useRealTimers());

    it('renders a private pseudonym and deadline as ordinary text, then stops its clock on close/destroy', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
        vi.setSystemTime(new Date('2026-10-14T12:00:00Z'));
        const h = render({ status: 'claimed', claimedByName: 'Badge', claimExpiresAt: '2026-10-14T12:01:00Z' });
        expect(h.el.textContent).toContain('Waiting for Badge to set out · 1m left');
        expect(h.el.querySelector('[role="status"], [aria-live]')).toBeNull();
        await vi.advanceTimersByTimeAsync(60_000);
        h.fixture.detectChanges();
        expect(h.el.textContent).toContain('story.rescue.revalidate');
        const now = (h.fixture.componentInstance as unknown as { now: { set(value: number): void } }).now;
        const writes = vi.spyOn(now, 'set');
        h.closed.next();
        h.fixture.detectChanges();
        h.fixture.destroy();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(writes).not.toHaveBeenCalled();
    });
    it('runs no interval without a live server deadline', () => {
        const interval = vi.spyOn(globalThis, 'setInterval');
        const h = render({ status: 'claimed', claimedByName: null, claimExpiresAt: null });
        expect(h.el.textContent).toContain('story.rescue.waiting-set-out-unnamed');
        expect(h.el.textContent).toContain('story.rescue.time-unavailable');
        expect(interval.mock.calls.some(call => call[1] === 1000)).toBe(false);
        h.fixture.destroy();
        interval.mockRestore();
    });
    it('awaits the server, keeping the dialog and frozen run for retry when unavailable', async () => {
        const h = render({ status: 'claimed', claimedByName: 'Badge' });
        h.el.querySelector<HTMLButtonElement>('.actions button.withdraw')!.click();
        await h.fixture.whenStable();
        expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({ defaultTo: 'cancel' }));
        expect(h.cancel).toHaveBeenCalledWith(42);
        expect(h.close).not.toHaveBeenCalled();
        h.cancel.mockResolvedValue({ status: 'cancelled' });
        h.el.querySelector<HTMLButtonElement>('.actions button.withdraw')!.click();
        await h.fixture.whenStable();
        expect(h.close).toHaveBeenCalledExactlyOnceWith({ action: 'abandon', state });
        h.fixture.destroy();
    });
    // Owner 2026-12-02: the open SOS says what it offers and how long it has.
    it('shows the offer and the time the SOS has left on the board', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-02T00:00:00Z'));
        const h = render({ status: 'open', claimedByName: null, claimExpiresAt: null, createdAt: '2026-12-01T00:00:00Z' },
            { state: { ...state, rescueRewardItem: 'joy_seed' } });
        expect(h.el.textContent).toContain('story.expeditions.offer(Joy Seed)');
        expect(h.el.textContent).toContain('story.expeditions.sos-left(24h 0m)');
        h.fixture.destroy();
    });
    it('names the offer in Spanish: on the row, once given, and in the withdraw question', async () => {
        const offering = { state: { ...state, rescueRewardItem: 'oran_berry' } };
        const h = render({ status: 'open', claimedByName: null, claimExpiresAt: null }, offering, esInstant);
        expect(h.el.textContent).toContain('Ofreces Baya Aranja a quien te rescate');
        h.el.querySelector<HTMLButtonElement>('.actions button.withdraw')!.click();
        await h.fixture.whenStable();
        const { body } = h.confirm.mock.calls[0][0] as { body: string };
        expect(body).toContain('Tu oferta, Baya Aranja, vuelve al almacén.');
        h.fixture.destroy();
        TestBed.resetTestingModule();
        const given = render({ status: 'rescued', claimedByName: 'Badge', claimExpiresAt: null },
            { rescueStatus: 'rescued', ...offering }, esInstant);
        expect(given.el.textContent).toContain('Baya Aranja fue para quien te rescató');
        given.fixture.destroy();
    });
    it('names the rescuer and the offer that went to them, and Give up says to accept instead', async () => {
        const h = render({ status: 'rescued', claimedByName: 'Badge', claimExpiresAt: null },
            { rescueStatus: 'rescued', state: { ...state, rescueRewardItem: 'joy_seed' } });
        expect(h.el.textContent).toContain('story.expeditions.rescued-by(Badge)');
        expect(h.el.textContent).toContain('story.expeditions.offer-given(Joy Seed)');
        h.el.querySelector<HTMLButtonElement>('.actions button.withdraw')!.click();
        await h.fixture.whenStable();
        h.fixture.detectChanges();
        expect(h.cancel).not.toHaveBeenCalled();
        expect(h.close).not.toHaveBeenCalled();
        expect(h.el.querySelector('[role="status"]')?.textContent).toBe('story.expeditions.already-rescued');
        h.fixture.destroy();
    });
    it('says a withdrawal that found the SOS already rescued, not "try again"', async () => {
        const h = render({ status: 'open', claimedByName: null });
        h.cancel.mockResolvedValue({ status: 'rescued' });
        h.el.querySelector<HTMLButtonElement>('.actions button.withdraw')!.click();
        await h.fixture.whenStable();
        h.fixture.detectChanges();
        expect(h.el.querySelector('[role="status"]')?.textContent).toBe('story.expeditions.already-rescued');
        expect(h.close).not.toHaveBeenCalled();
        h.fixture.destroy();
    });

    // Parent #5694: the poster sees set-out, and may release the claimer
    // without the collapse penalty once the server's releasableAt passes.
    it('says the rescuer is on the way once they set out', () => {
        const h = render({ status: 'claimed', claimedByName: 'Badge', claimExpiresAt: '2099-01-01T00:00:00Z', startedAt: '2026-10-14T12:00:00Z' });
        expect(h.el.textContent).toContain('story.rescue.on-the-way(Badge)');
        expect(h.el.textContent).not.toContain('set out');
        h.fixture.destroy();
    });
    it('offers Release only on a claimed SOS, locked until releasableAt and saying when it opens', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
        vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
        const h = render({ status: 'claimed', claimedByName: 'Badge', claimExpiresAt: '2026-12-08T17:30:00Z',
            startedAt: '2026-12-08T11:30:00Z', releasableAt: '2026-12-08T12:30:00Z' });
        const release = h.el.querySelector<HTMLButtonElement>('button.release')!;
        expect(release.disabled).toBe(true);
        expect(release.getAttribute('aria-label')).toBe('story.rescue.release-name(Badge)');
        const hint = h.el.querySelector(`#${release.getAttribute('aria-describedby')}`);
        expect(hint?.textContent).toBe('story.rescue.release-locked(30m)');
        await vi.advanceTimersByTimeAsync(30 * 60_000);
        h.fixture.detectChanges();
        expect(release.disabled).toBe(false);
        expect(release.hasAttribute('aria-describedby')).toBe(false);
        h.fixture.destroy();
        TestBed.resetTestingModule();
        const open = render({ status: 'open', claimedByName: null, claimExpiresAt: null });
        expect(open.el.querySelector('button.release')).toBeNull();
        open.fixture.destroy();
    });
    it('releases after a confirm that names the difference from Withdraw, and keeps the run parked', async () => {
        const h = render({ status: 'claimed', claimedByName: 'Badge', claimExpiresAt: null, releasableAt: null });
        h.release.mockResolvedValue({ kind: 'released', job: { id: 42, status: 'open', claimedByName: null, claimExpiresAt: null, createdAt: '2026-12-08T00:00:00Z' } });
        h.el.querySelector<HTMLButtonElement>('button.release')!.click();
        await h.fixture.whenStable();
        h.fixture.detectChanges();
        expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({
            title: 'story.rescue.release-title(Badge)', body: 'story.rescue.release-body', defaultTo: 'cancel' }));
        expect(h.release).toHaveBeenCalledExactlyOnceWith(42);
        expect(h.cancel).not.toHaveBeenCalled();
        expect(h.close).not.toHaveBeenCalled();
        expect(h.el.querySelector('[role="status"]')?.textContent).toBe('story.rescue.released');
        // Back on the board: no claimer, so no Release.
        expect(h.el.querySelector('button.release')).toBeNull();
        h.fixture.destroy();
    });
    it('reads release-too-soon as nothing changed, and rereads when Release opens', async () => {
        const h = render({ status: 'claimed', claimedByName: 'Badge', claimExpiresAt: null, startedAt: '2099-01-01T00:00:00Z', releasableAt: null });
        h.release.mockResolvedValue({ kind: 'too-soon' });
        h.listMine.mockResolvedValue([{ id: 42, status: 'claimed', claimedByName: 'Badge', releasableAt: '2099-01-01T01:00:00Z', createdAt: '2026-12-08T00:00:00Z' }]);
        h.el.querySelector<HTMLButtonElement>('button.release')!.click();
        await h.fixture.whenStable();
        h.fixture.detectChanges();
        expect(h.el.querySelector('[role="status"]')?.textContent).toBe('story.rescue.release-too-soon');
        expect(h.el.querySelector<HTMLButtonElement>('button.release')!.disabled).toBe(true);
        expect(h.el.textContent).toContain('story.rescue.release-locked');
        h.fixture.destroy();
    });
    // Player report 2026-12-29: "i was rescued but cant resume". The board
    // said "Choose Accept & return" over a Resume that stayed disabled.
    it.each(['release', 'withdraw'] as const)('a %s that finds the team rescued turns the row into Accept & return', async press => {
        const h = render({ status: 'claimed', claimedByName: 'Badge', claimExpiresAt: null, releasableAt: null },
            { state: { ...state, rescueRewardItem: 'joy_seed' } });
        const rescued = { id: 42, status: 'rescued', claimedByName: null, claimExpiresAt: null };
        h.release.mockResolvedValue({ kind: 'released', job: rescued });
        h.cancel.mockResolvedValue(rescued);
        // Only the player's own list names the rescuer
        h.listMine.mockResolvedValue([{ ...rescued, claimedByName: 'Bree' }]);
        const resume = h.el.querySelector<HTMLButtonElement>('button.resume')!;
        expect(resume.disabled).toBe(true);
        h.el.querySelector<HTMLButtonElement>(`button.${press}`)!.click();
        await h.fixture.whenStable();
        h.fixture.detectChanges();
        expect(h.el.querySelector('[role="status"]')?.textContent).toBe('story.expeditions.already-rescued');
        expect(resume.disabled).toBe(false);
        expect(resume.textContent.trim()).toBe('story.expeditions.accept');
        expect(h.el.textContent).toContain('story.expeditions.rescued-by(Bree)');
        expect(h.el.textContent).toContain('story.expeditions.offer-given(Joy Seed)');
        expect(h.el.textContent).not.toContain('story.expeditions.awaiting');
        resume.click();
        expect(h.close).toHaveBeenCalledExactlyOnceWith(
            { action: 'resume', state: expect.objectContaining({ id: 'run' }), rescuedBy: 'Bree' });
        h.fixture.destroy();
    });
    it('a rescue that lands while the board stands open turns the row into Accept & return, and it stops asking', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
        const h = render({ status: 'open', claimedByName: null, claimExpiresAt: null });
        const listed = (status: string, claimedByName: string | null) => [{ id: 42, status, claimedByName, claimExpiresAt: null }];
        const next = async () => {
            await vi.advanceTimersByTimeAsync(BALANCE.expeditionBoardRereadMs);
            h.fixture.detectChanges();
        };
        const resume = h.el.querySelector<HTMLButtonElement>('button.resume')!;
        // No answer, then somebody takes it, then the board drops it: still waiting
        await next();
        h.listMine.mockResolvedValue(listed('claimed', 'Bree'));
        await next();
        expect(h.el.textContent).toContain('Waiting for Bree to set out');
        h.listMine.mockResolvedValue(listed('expired', null));
        await next();
        expect(resume.disabled).toBe(true);
        expect(h.el.querySelector('[role="status"]')).toBeNull();
        h.listMine.mockResolvedValue(listed('rescued', 'Bree'));
        await next();
        expect(h.el.querySelector('[role="status"]')?.textContent).toBe('story.expeditions.already-rescued');
        expect(resume.disabled).toBe(false);
        expect(h.listMine).toHaveBeenCalledTimes(4);
        await next();
        expect(h.listMine).toHaveBeenCalledTimes(4);
        resume.click();
        expect(h.close).toHaveBeenCalledExactlyOnceWith({ action: 'resume', state, rescuedBy: 'Bree' });
        h.fixture.destroy();
    });
    it.each([
        ['a plain parked run', { state: { ...state, status: 'active', rescueJobId: null } as PmdRunState, rescueStatus: undefined }],
        ['an SOS that went out as a code', { state: { ...state, rescueJobId: null } }],
    ])('asks the guild nothing about %s', async (_, row) => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
        const h = render(undefined, row);
        await vi.advanceTimersByTimeAsync(3 * BALANCE.expeditionBoardRereadMs);
        expect(h.listMine).not.toHaveBeenCalled();
        h.fixture.destroy();
    });
    it('is Accept & return with no name when the list cannot be read again', async () => {
        const h = render({ status: 'open', claimedByName: null });
        h.cancel.mockResolvedValue({ id: 42, status: 'rescued', claimedByName: null, claimExpiresAt: null });
        h.el.querySelector<HTMLButtonElement>('button.withdraw')!.click();
        await h.fixture.whenStable();
        h.fixture.detectChanges();
        h.el.querySelector<HTMLButtonElement>('button.resume')!.click();
        expect(h.close).toHaveBeenCalledExactlyOnceWith({ action: 'resume', state, rescuedBy: null });
        h.fixture.destroy();
    });
    it('releases nothing when the poster keeps waiting, and says so when the guild is unreachable', async () => {
        const h = render({ status: 'claimed', claimedByName: null, claimExpiresAt: null });
        h.confirm.mockResolvedValueOnce(false);
        h.el.querySelector<HTMLButtonElement>('button.release')!.click();
        await h.fixture.whenStable();
        expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'story.rescue.release-title-unnamed' }));
        expect(h.release).not.toHaveBeenCalled();
        h.el.querySelector<HTMLButtonElement>('button.release')!.click();
        await h.fixture.whenStable();
        h.fixture.detectChanges();
        expect(h.el.querySelector('[role="status"]')?.textContent).toBe('story.rescue.release-unavailable');
        expect(h.el.querySelector('button.release')).not.toBeNull();
        h.fixture.destroy();
    });
    it("offers no Release on a rescue the player claimed rather than posted", () => {
        const h = render({ status: 'claimed', claimedByName: 'Badge', claimExpiresAt: null }, { mayWithdraw: false });
        expect(h.el.querySelector('button.release')).toBeNull();
        h.fixture.destroy();
    });
});

// #6130 part 1: each row shows what its run carries.
describe('expedition held items', () => {
    function render(inventory: PmdRunState['inventory'], instant: typeof esInstant = translate, poke: Partial<PmdRunState> = {}) {
        TestBed.configureTestingModule({ imports: [ExpeditionBoardDialogComponent], providers: [
            { provide: DIALOG_DATA, useValue: { rows: [{ state: { ...state, status: 'active', rescueJobId: undefined, inventory, ...poke } }] } },
            { provide: DialogRef, useValue: { close: vi.fn(), closed: new Subject<void>() } },
            { provide: DialogService, useValue: { confirm: vi.fn() } },
            { provide: RescueService, useValue: { cancel: vi.fn(), release: vi.fn(), listMine: vi.fn() } },
            { provide: TranslationService, useValue: { instant } },
            { provide: ServerClock, useValue: { now: () => new Date() } },
        ] });
        const fixture = TestBed.createComponent(ExpeditionBoardDialogComponent);
        fixture.detectChanges();
        return { fixture, el: fixture.nativeElement as HTMLElement };
    }
    const items = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.row .held [role="listitem"]')];

    it('groups stacks by item, adding their counts, and draws each with its icon', () => {
        const h = render([
            { itemKey: 'oran_berry', count: 2 }, { itemKey: 'apple_red', count: 1 },
            { itemKey: 'oran_berry', count: 3, sticky: true },
        ]);
        const list = h.el.querySelector('.row .held')!;
        expect(list.getAttribute('role')).toBe('list');
        expect(items(h.el)).toHaveLength(2);
        const [oran, apple] = items(h.el);
        expect(oran.querySelector('app-item-icon')).not.toBeNull();
        expect(oran.querySelector('.held-count')!.textContent!.trim()).toBe('story.expeditions.held-count(5)');
        expect(apple.querySelector('.held-count')!.textContent!.trim()).toBe('story.expeditions.held-count(1)');
        // The icon art is decoration: never a broken image, never a name of its own.
        for (const img of h.el.querySelectorAll('.held img')) expect(img.getAttribute('alt')).toBe('');
        h.fixture.destroy();
    });

    it('names the strip for the run and reads each item as its name and count, hiding the visible count', () => {
        const h = render([{ itemKey: 'oran_berry', count: 2 }, { itemKey: 'oran_berry', count: 1 }]);
        expect(h.el.querySelector('.row .held')!.getAttribute('aria-label')).toBe(`story.expeditions.held(${h.el.querySelector('.name')!.firstChild!.textContent!.trim()})`);
        const [oran] = items(h.el);
        expect(oran.querySelector('.sr-only')!.textContent).toBe('story.expeditions.held-item(Oran Berry,3)');
        expect(oran.querySelector('.held-count')!.getAttribute('aria-hidden')).toBe('true');
        h.fixture.destroy();
    });

    // Owner 2026-12-24: a run that holds Poké says how much; 2026-12-27: among its items, as the coin and the amount.
    it.each([
        [{ money: 900 }, 'Holding 900 Poké', '900'],
        [{ money: 1030, walletAtCollapse: 200 }, 'Holding 1230 Poké', '1,230'],
    ])('shows the Poké a run holds before its items: %o', (poke, line, amount) => {
        const h = render([{ itemKey: 'oran_berry', count: 2 }], enInstant, poke);
        const [coin, oran] = items(h.el);
        expect(coin.querySelector('app-item-icon')).not.toBeNull();
        expect(coin.querySelector('.sr-only')!.textContent).toBe(line);
        expect(coin.querySelector('.held-count')!.textContent).toBe(amount);
        expect(oran.querySelector('.sr-only')!.textContent).toBe('Oran Berry ×2');
        h.fixture.destroy();
    });

    it('shows the Poké of a run with an empty bag, and none for a run that holds none', () => {
        expect(items(render([], enInstant, { money: 5 }).el)).toHaveLength(1);
        TestBed.resetTestingModule();
        expect(render([], enInstant, { money: 0, walletAtCollapse: 0 }).el.querySelector('.held')).toBeNull();
    });

    it('says the amount in words when the coin has no picture', () => {
        const h = render([], enInstant, { money: 900 });
        items(h.el)[0].querySelector('img')!.dispatchEvent(new Event('error'));
        h.fixture.detectChanges();
        expect(items(h.el)[0].textContent!.trim()).toBe('Holding 900 Poké');
        h.fixture.destroy();
    });

    it('reads each carried item by its Spanish name', () => {
        const h = render([{ itemKey: 'oran_berry', count: 2 }], esInstant);
        expect(items(h.el)[0].querySelector('.sr-only')!.textContent).toBe('Baya Aranja ×2');
        h.fixture.destroy();
    });

    it('shows no strip and no text for an empty bag', () => {
        const h = render([]);
        expect(h.el.querySelector('.held')).toBeNull();
        expect(h.el.textContent).not.toContain('story.expeditions.held');
        h.fixture.destroy();
    });

    it('draws the "?" glyph for an item with no icon, and for one whose icon failed to load', () => {
        const h = render([{ itemKey: 'not_a_real_item', count: 4 }, { itemKey: 'oran_berry', count: 1 }]);
        const [unknown, oran] = items(h.el);
        expect(unknown.querySelector('app-item-icon')).toBeNull();
        expect(unknown.querySelector('.glyph')!.getAttribute('aria-hidden')).toBe('true');
        expect(unknown.querySelector('.sr-only')!.textContent).toBe('story.expeditions.held-item(not_a_real_item,4)');
        oran.querySelector('img')!.dispatchEvent(new Event('error'));
        h.fixture.detectChanges();
        expect(items(h.el)[1].querySelector('app-item-icon')).toBeNull();
        expect(items(h.el)[1].querySelector('.glyph')).not.toBeNull();
        expect(h.el.querySelector('.held img')).toBeNull();
        h.fixture.destroy();
    });
});

// #6130 part 2: the frame's X is the board's one Close. The opener passes
// `disableClose` (hub-world.scene.ts), so the X closes on purpose and nothing
// else closes by accident.
describe('expedition board close', () => {
    const closeX = () => document.querySelector<HTMLButtonElement>('app-expedition-board-dialog [data-pmd-frame-close]');

    describe('with a DialogRef opened with disableClose', () => {
        function render(cancel: () => Promise<unknown>) {
            const close = vi.fn();
            TestBed.configureTestingModule({ imports: [ExpeditionBoardDialogComponent], providers: [
                { provide: DIALOG_DATA, useValue: { rows: [{ state, rescueStatus: 'waiting', rescueJob: { status: 'open' } }] } },
                { provide: DialogRef, useValue: { close, closed: new Subject<void>(), disableClose: true, config: { disableClose: true } } },
                { provide: DialogService, useValue: { confirm: vi.fn().mockResolvedValue(true) } },
                { provide: RescueService, useValue: { cancel: vi.fn(cancel), release: vi.fn(), listMine: vi.fn() } },
                { provide: TranslationService, useValue: { instant: translate } },
                { provide: ServerClock, useValue: { now: () => new Date() } },
            ] });
            const fixture = TestBed.createComponent(ExpeditionBoardDialogComponent);
            fixture.detectChanges();
            const el = fixture.nativeElement as HTMLElement;
            return { fixture, el, close, x: () => el.querySelector<HTMLButtonElement>('[data-pmd-frame-close]') };
        }

        it('has no Later button and no footer action: the X is the way out', () => {
            const h = render(() => new Promise(() => undefined));
            expect(h.el.querySelector('button.later')).toBeNull();
            expect(h.el.querySelector('[pmdDialogFooter]')).toBeNull();
            expect([...h.el.querySelectorAll('button')].map(button => button.textContent!.trim())).not.toContain('story.expeditions.later');
            // A pad stop too, since B closes nothing here.
            expect(h.x()).not.toBeNull();
            expect(h.x()!.hasAttribute('data-pmd-frame-close-walk')).toBe(true);
            h.fixture.destroy();
        });

        it('hides the X while a withdrawal is in flight, so closing cannot race rescue.cancel()', async () => {
            let answer!: (job: unknown) => void;
            const h = render(() => new Promise(resolve => { answer = resolve; }));
            h.el.querySelector<HTMLButtonElement>('button.withdraw')!.click();
            await h.fixture.whenStable();
            h.fixture.detectChanges();
            expect(TestBed.inject(RescueService).cancel).toHaveBeenCalledOnce();
            expect(h.x()).toBeNull();
            // The server refuses: busy ends, the board stays, and the X is back.
            answer(null);
            await h.fixture.whenStable();
            h.fixture.detectChanges();
            expect(h.el.querySelector('[role="status"]')?.textContent).toBe('story.rescue.withdraw-unavailable');
            expect(h.x()).not.toBeNull();
            expect(h.close).not.toHaveBeenCalled();
            h.fixture.destroy();
        });
    });

    describe('opened through DialogService as the hub opens it', () => {
        afterEach(() => TestBed.inject(DialogService).closeAll());

        async function open() {
            TestBed.configureTestingModule({ providers: [
                { provide: TranslationService, useValue: { instant: translate } },
                { provide: ServerClock, useValue: { now: () => new Date() } },
                { provide: RescueService, useValue: { cancel: vi.fn(), release: vi.fn(), listMine: vi.fn() } },
            ] });
            const ref = TestBed.inject(DialogService).open(ExpeditionBoardDialogComponent, {
                data: { rows: [{ state: { ...state, status: 'active', rescueJobId: undefined } }] },
                disableClose: true,
            });
            const result = vi.fn();
            ref.closed.subscribe(result);
            TestBed.tick();
            await new Promise(resolve => setTimeout(resolve, 0));
            TestBed.tick();
            return result;
        }

        it('closes with undefined on a press of the X, which keeps every run parked', async () => {
            const result = await open();
            closeX()!.click();
            expect(result).toHaveBeenCalledExactlyOnceWith(undefined);
        });

        it('does not close on Escape', async () => {
            const result = await open();
            // keyCode too: the CDK's dialog reads keyCode, not key.
            const escape = new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true });
            document.querySelector('app-expedition-board-dialog button.resume')!.dispatchEvent(escape);
            TestBed.tick();
            expect(result).not.toHaveBeenCalled();
            expect(closeX()).not.toBeNull();
        });
    });
});

describe('expedition withdrawal uses the real confirmation keyboard and focus lifecycle', () => {
    afterEach(() => TestBed.inject(DialogService).closeAll());
    it('defaults to keep waiting, restores focus on cancel, and only closes after confirmed withdrawal', async () => {
        // jsdom has no layout; the dialog's focus walk needs visible controls.
        const offset = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
        const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
        Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 1 });
        let now = 50_000;
        const date = vi.spyOn(Date, 'now').mockImplementation(() => now);
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return this.parentElement; } });
        try {
            TestBed.configureTestingModule({ providers: [
                { provide: TranslationService, useValue: { instant: translate } },
            { provide: ServerClock, useValue: { now: () => new Date() } },
                { provide: RescueService, useValue: { cancel: vi.fn().mockResolvedValue({ status: 'cancelled' }) } },
            ] });
            const dialogs = TestBed.inject(DialogService);
            const ref = dialogs.open(ExpeditionBoardDialogComponent, { data: { rows: [{ state, rescueStatus: 'waiting', rescueJob: { status: 'claimed', claimedByName: 'Badge' } }] } });
            const result = vi.fn();
            ref.closed.subscribe(result);
            const flush = async () => { TestBed.tick(); await new Promise(resolve => setTimeout(resolve, 0)); TestBed.tick(); };
            await flush();
            const giveUp = document.querySelector<HTMLButtonElement>('app-expedition-board-dialog .actions button.withdraw')!;
            giveUp.focus();
            giveUp.click();
            await flush();
            const cancel = document.querySelector<HTMLButtonElement>('app-confirm-dialog button[cdkFocusInitial]')!;
            expect(cancel.textContent).toContain('story.rescue.keep-waiting');
            // The focused cancel is operable through the same arrow-key walk as every PMD prompt.
            expect(document.activeElement).toBe(cancel);
            cancel.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
            const confirm = document.querySelector<HTMLButtonElement>('app-confirm-dialog button')!;
            expect(document.activeElement).toBe(confirm);
            confirm.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
            expect(document.activeElement).toBe(cancel);
            now += BALANCE.confirmGraceMs + 1;
            const cancelKey = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
            cancel.dispatchEvent(cancelKey);
            expect(cancelKey.defaultPrevented).toBe(false);
            // jsdom dispatches keys but has no browser default button activation.
            cancel.click();
            cancel.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
            await flush();
            expect(document.activeElement).toBe(giveUp);
            expect(result).not.toHaveBeenCalled();
            expect(TestBed.inject(RescueService).cancel).not.toHaveBeenCalled();
            giveUp.click();
            await flush();
            now += BALANCE.confirmGraceMs + 1;
            const accept = document.querySelector<HTMLButtonElement>('app-confirm-dialog button')!;
            accept.focus();
            const acceptKey = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
            accept.dispatchEvent(acceptKey);
            expect(acceptKey.defaultPrevented).toBe(false);
            accept.click();
            accept.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
            await flush();
            expect(result).toHaveBeenCalledWith({ action: 'abandon', state });
        } finally {
            if (offset) Object.defineProperty(HTMLElement.prototype, 'offsetParent', offset);
            if (width) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', width);
            date.mockRestore();
        }
    });

});
