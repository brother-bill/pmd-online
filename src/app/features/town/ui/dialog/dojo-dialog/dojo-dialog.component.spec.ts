import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { DojoDialogComponent } from './dojo-dialog.component';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { TownRecordsService } from '../../../../../core/services/town-ledger/town-records.service';
import { FakeMediaMatcher } from '../../../../../../testing/fake-media-matcher';
import { UI_SHORT_SCREEN_QUERY } from '../../../../../shared/config/ui-scale.config';
import { enText } from '../../../../../../testing/en-pack';

/** The real en.json, so a missing `story.dojo.*` key fails here. */
const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => String(params?.[name] ?? '')),
};

/**
 * The Marowak Dojo's Mazes tab on a short screen (hub UI audit 2026-11-06:
 * an 844x390 phone showed ONE ladder row under the intro, "Page 1 / 7").
 * There the two paragraphs and the Open mat sentence fold into an info tip
 * on one line with the toggle and the tickets; a tall screen keeps them as
 * prose. jsdom lays nothing out, so the three rows themselves were measured
 * in a browser (the PR's screenshots); this fences the structure and what a
 * screen reader still hears.
 *
 * Each test renders the whole dialog (frame, tab strip, the ladder's
 * cursor list, the info tip), and the timeout is set for that render, not
 * for the 5 s default. It costs 23-44 ms in a warm worker and ~190 ms as a
 * worker's first render of this tree (`ng test`, 2026-11-09). In bump gate run
 * 42545035233 it took 5454 ms in the suite's one worker, whose heap keeps
 * every module it loaded (`isolate: false`) and spent 1.2-1.7 s per
 * mark-compact past 2 GB, measured the same day. 20 s is that run's time
 * with room to spare. A render that is really stuck still fails here:
 * nothing in it waits on a timer longer than one macrotask.
 */
describe('DojoDialogComponent on a short screen', { timeout: 20_000 }, () => {
    let media: FakeMediaMatcher;

    beforeEach(async () => {
        media = new FakeMediaMatcher({ [UI_SHORT_SCREEN_QUERY]: true });
        await TestBed.configureTestingModule({
            imports: [DojoDialogComponent],
            providers: [
                media.provider(),
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: TranslationService, useValue: transStub },
                {
                    provide: DialogService,
                    useValue: { open: vi.fn(), drivesInput: () => false, inputPane: () => null },
                },
                {
                    provide: TownRecordsService,
                    useValue: {
                        dojo: async () => ({ tickets: 2, clears: {}, belts: [] }),
                        dojoTicketsRemainingToday: async () => 10,
                    },
                },
            ],
        }).compileComponents();
    });

    async function render(): Promise<{ el: HTMLElement; detect: () => void }> {
        const fixture = TestBed.createComponent(DojoDialogComponent);
        // Attached, so the info tip's description resolves by id.
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        onTestFinished(() => (fixture.nativeElement as HTMLElement).remove());
        fixture.detectChanges();
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
        return { el: fixture.nativeElement as HTMLElement, detect: () => fixture.detectChanges() };
    }

    it('puts the toggle, the tickets and an info tip on one line, and no prose over the ladder', async () => {
        const { el } = await render();
        expect(el.classList).toContain('short');
        const bar = el.querySelector('.mazes-bar')!;
        expect(bar.classList).toContain('compact');
        expect(bar.querySelector('.open-mat button[aria-pressed]')).not.toBeNull();
        expect(bar.querySelector('.tickets[role="status"]')!.textContent).toContain('2');
        expect(bar.querySelector('lib-info-tip')).not.toBeNull();
        expect(el.querySelector('.tab-panel > .lede')).toBeNull();
        expect(el.querySelector('.open-mat-note')).toBeNull();
        expect(el.querySelector('.pane .ladder')).not.toBeNull();
    });

    it('keeps every word for a screen reader: the tip is named, and its description is the prose', async () => {
        const { el, detect } = await render();
        const trigger = el.querySelector<HTMLButtonElement>('.lib-info-tip__trigger')!;
        expect(trigger.getAttribute('aria-label')).toBe(enText('story.dojo.mazes.about'));
        const description = () =>
            document.getElementById(trigger.getAttribute('aria-describedby')!)!.textContent!.replace(/\s+/g, ' ');
        // Spaced, never run together ("point.Level"), since it is read
        // from the closed bubble, where nothing is laid out.
        expect(description()).toContain(`${enText('story.dojo.mazes.lede')} ${enText('story.dojo.mazes.sync-lede')}`);
        expect(description()).toContain(enText('story.dojo.mazes.open-mat-off'));
        // The Open mat sentence follows the toggle.
        el.querySelector<HTMLButtonElement>('.open-mat button')!.click();
        detect();
        expect(description()).toContain(enText('story.dojo.mazes.open-mat-on'));
    });

    it('is the stacked prose again once the screen is tall', async () => {
        const { el, detect } = await render();
        media.set(UI_SHORT_SCREEN_QUERY, false);
        detect();
        expect(el.classList).not.toContain('short');
        expect(el.querySelectorAll('.tab-panel > .lede')).toHaveLength(2);
        expect(el.querySelector('.open-mat-note')!.textContent).toContain(enText('story.dojo.mazes.open-mat-off'));
        expect(el.querySelector('lib-info-tip')).toBeNull();
        expect(el.querySelector('.mazes-bar')!.classList).not.toContain('compact');
    });
});
