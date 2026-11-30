import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { ScreenNoticeService } from './screen-notice.service';

describe('ScreenNoticeService', () => {
    let service: ScreenNoticeService;

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({});
        service = TestBed.inject(ScreenNoticeService);
    });

    afterEach(() => vi.useRealTimers());

    const show = (text = 'Auto lowered the video quality.') => service.show({ text, dismissLabel: 'OK' });

    it('shows one notice and takes it down after its time', () => {
        show();
        expect(service.current()?.text).toBe('Auto lowered the video quality.');
        vi.advanceTimersByTime(BALANCE.screenNotice.showMs - 1);
        expect(service.shown()).toBe(true);
        vi.advanceTimersByTime(1);
        expect(service.current()).toBeNull();
    });

    it('is one at a time: a new notice replaces the one up, and the old handle no longer reaches it', () => {
        const first = show('first');
        show('second');
        expect(service.current()?.text).toBe('second');
        first.dismiss();
        expect(service.current()?.text).toBe('second');
        service.dismiss();
        expect(service.current()).toBeNull();
    });

    it('holds its count while the pointer, focus or a dialog is on it, and restarts it in full once all have gone (WCAG 2.2.1)', () => {
        show();
        vi.advanceTimersByTime(BALANCE.screenNotice.showMs - 100);
        service.hold('pointer', true);
        service.hold('dialog', true);
        vi.advanceTimersByTime(BALANCE.screenNotice.showMs * 3);
        expect(service.shown()).toBe(true);
        service.hold('pointer', false);
        vi.advanceTimersByTime(BALANCE.screenNotice.showMs * 3);
        expect(service.shown(), 'still under a dialog').toBe(true);
        service.hold('dialog', false);
        vi.advanceTimersByTime(BALANCE.screenNotice.showMs - 1);
        expect(service.shown(), 'the full time again').toBe(true);
        vi.advanceTimersByTime(1);
        expect(service.shown()).toBe(false);
    });

    it('takes its own duration, and a handle dismisses its own notice', () => {
        const ref = service.show({ text: 'x', dismissLabel: 'OK', durationMs: 500 });
        vi.advanceTimersByTime(499);
        expect(service.shown()).toBe(true);
        ref.dismiss();
        expect(service.shown()).toBe(false);
    });
});
