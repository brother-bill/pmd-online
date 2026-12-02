import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { Subject } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { ExpeditionBoardDialogComponent } from './expedition-board-dialog.component';
import type { ExpeditionRow } from './expedition-board-dialog.component';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { RescueService } from '../../../services/rescue.service';
import type { PmdRunState } from '../../../../../core/services/database/database.service';

const state = { id: 'run', dungeonId: 'tiny-woods', floorNumber: 2, belly: 80,
    status: 'awaiting-rescue', rescueJobId: 42 } as PmdRunState;
const translate = (key: string, params?: { name?: string; time?: string; item?: string }) =>
    key === 'story.rescue.claimed-by' ? `Claimed by ${params?.name}` :
        key === 'story.rescue.time-left' ? `${params?.time} left` :
            params?.item ? `${key}(${params.item})` : params?.time ? `${key}(${params.time})` : params?.name ? `${key}(${params.name})` : key;

describe('live expedition rescue summary', () => {
    function render(job: ExpeditionRow['rescueJob'], row: Partial<ExpeditionRow> = {}) {
        const closed = new Subject<void>();
        const close = vi.fn();
        const confirm = vi.fn().mockResolvedValue(true);
        const cancel = vi.fn().mockResolvedValue(null);
        TestBed.configureTestingModule({ imports: [ExpeditionBoardDialogComponent], providers: [
            { provide: DIALOG_DATA, useValue: { rows: [{ state, rescueStatus: 'waiting', rescueJob: job, ...row }] } },
            { provide: DialogRef, useValue: { close, closed } },
            { provide: DialogService, useValue: { confirm } },
            { provide: RescueService, useValue: { cancel } },
            { provide: TranslationService, useValue: { instant: translate } },
            { provide: ServerClock, useValue: { now: () => new Date() } },
        ] });
        const fixture = TestBed.createComponent(ExpeditionBoardDialogComponent);
        fixture.detectChanges();
        TestBed.tick();
        return { fixture, el: fixture.nativeElement as HTMLElement, closed, close, confirm, cancel };
    }
    afterEach(() => vi.useRealTimers());

    it('renders a private pseudonym and deadline as ordinary text, then stops its clock on close/destroy', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
        vi.setSystemTime(new Date('2026-10-14T12:00:00Z'));
        const h = render({ status: 'claimed', claimedByName: 'Badge', claimExpiresAt: '2026-10-14T12:01:00Z' });
        expect(h.el.textContent).toContain('Claimed by Badge');
        expect(h.el.textContent).toContain('0h 1m left');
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
        expect(h.el.textContent).toContain('story.rescue.claimed');
        expect(h.el.textContent).toContain('story.rescue.time-unavailable');
        expect(interval.mock.calls.some(call => call[1] === 1000)).toBe(false);
        h.fixture.destroy();
        interval.mockRestore();
    });
    it('awaits the server, keeping the dialog and frozen run for retry when unavailable', async () => {
        const h = render({ status: 'claimed', claimedByName: 'Badge' });
        h.el.querySelector<HTMLButtonElement>('.actions button:not(.resume)')!.click();
        await h.fixture.whenStable();
        expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({ defaultTo: 'cancel' }));
        expect(h.cancel).toHaveBeenCalledWith(42);
        expect(h.close).not.toHaveBeenCalled();
        h.cancel.mockResolvedValue({ status: 'cancelled' });
        h.el.querySelector<HTMLButtonElement>('.actions button:not(.resume)')!.click();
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
    it('names the rescuer and the offer that went to them, and Give up says to accept instead', async () => {
        const h = render({ status: 'rescued', claimedByName: 'Badge', claimExpiresAt: null },
            { rescueStatus: 'rescued', state: { ...state, rescueRewardItem: 'joy_seed' } });
        expect(h.el.textContent).toContain('story.expeditions.rescued-by(Badge)');
        expect(h.el.textContent).toContain('story.expeditions.offer-given(Joy Seed)');
        h.el.querySelector<HTMLButtonElement>('.actions button:not(.resume)')!.click();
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
        h.el.querySelector<HTMLButtonElement>('.actions button:not(.resume)')!.click();
        await h.fixture.whenStable();
        h.fixture.detectChanges();
        expect(h.el.querySelector('[role="status"]')?.textContent).toBe('story.expeditions.already-rescued');
        expect(h.close).not.toHaveBeenCalled();
        h.fixture.destroy();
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
            const giveUp = document.querySelector<HTMLButtonElement>('app-expedition-board-dialog .actions button:not(.resume)')!;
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
