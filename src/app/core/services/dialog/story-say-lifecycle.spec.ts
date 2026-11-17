import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { DialogService } from './dialog.service';
import { StorySayService } from '../../../features/story/services/story-say.service';

describe('StorySayService visit ownership', () => {
    afterEach(() => { TestBed.resetTestingModule(); vi.useRealTimers(); });
    it('does not let an old batch schedule closing a replacement dialog', async () => {
        vi.useFakeTimers();
        const finish: (() => void)[] = [];
        const refs: { close: ReturnType<typeof vi.fn> }[] = [];
        TestBed.configureTestingModule({ providers: [{ provide: DialogService, useValue: {
            open: () => {
                const closed = new Subject<void>();
                const batch = new Promise<Record<string, string>>(resolve => finish.push(() => resolve({})));
                const ref = {
                    closed,
                    componentInstance: { idle: () => true, batch: () => batch },
                    close: vi.fn(() => closed.next()),
                };
                refs.push(ref);
                return ref;
            },
        } }] });
        const service = TestBed.inject(StorySayService);
        const old = service.say(['old scene']);
        service.close();
        const next = service.say(['next scene']);
        finish[0]();
        await old;
        await vi.runOnlyPendingTimersAsync();
        expect(refs[1].close).not.toHaveBeenCalled();
        finish[1]();
        await next;
        await vi.runOnlyPendingTimersAsync();
        expect(refs[1].close).toHaveBeenCalledTimes(1);
    });
});
