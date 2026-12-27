import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { DojoDialogComponent } from './dojo-dialog.component';
import { DojoPrizeService } from '../../../services/dojo-prize.service';
import { getDojoPrize } from '../../../../../shared/config/dojo/dojo.config';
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

/**
 * The Spar tab: this save's spar record and the one line that says where
 * sparring starts (Play Together's Spar tab). It used to be one dead line,
 * "The mats are empty.", while sparring shipped elsewhere.
 */
describe('DojoDialogComponent Spar tab', { timeout: 20_000 }, () => {
    async function renderSpar(dojo: Record<string, unknown>): Promise<HTMLElement> {
        const media = new FakeMediaMatcher({ [UI_SHORT_SCREEN_QUERY]: false });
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
                        dojo: async () => dojo,
                        dojoTicketsRemainingToday: async () => 10,
                    },
                },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(DojoDialogComponent);
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        onTestFinished(() => (fixture.nativeElement as HTMLElement).remove());
        fixture.detectChanges();
        await new Promise(resolve => setTimeout(resolve, 0));
        const el = fixture.nativeElement as HTMLElement;
        const sparTab = [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(tab =>
            tab.textContent!.includes(enText('story.dojo.tab.spar')),
        )!;
        sparTab.click();
        fixture.detectChanges();
        return el;
    }

    /** Each tally's label → its count, as a screen reader pairs them. */
    function tallies(el: HTMLElement): Record<string, string> {
        return Object.fromEntries(
            [...el.querySelectorAll('.spar-record .tally')].map(row => [
                row.querySelector('dt')!.textContent!.trim(),
                row.querySelector('dd')!.textContent!.trim(),
            ]),
        );
    }

    it('shows the record and where sparring starts, never the old dead line', async () => {
        const el = await renderSpar({
            tickets: 2,
            clears: {},
            belts: [],
            spar: { wins: 3, losses: 1, draws: 2 },
        });
        const panel = el.querySelector('[role="tabpanel"]')!;
        expect(panel.textContent).toContain(enText('story.dojo.spar.start'));
        expect(panel.textContent).toContain(enText('story.dojo.spar.claimed'));
        expect(panel.textContent).not.toContain('The mats are empty.');
        expect(tallies(el)).toEqual({
            [enText('story.dojo.spar.wins')]: '3',
            [enText('story.dojo.spar.losses')]: '1',
            [enText('story.dojo.spar.draws')]: '2',
        });
        // The list is named by its heading.
        const list = el.querySelector('.spar-record')!;
        expect(document.getElementById(list.getAttribute('aria-labelledby')!)!.textContent).toContain(
            enText('story.dojo.spar.record'),
        );
        expect(el.querySelector('.lede.empty')).toBeNull();
    });

    it('reads an old save with no spar record as no games, and says so', async () => {
        const el = await renderSpar({ tickets: 0, clears: {}, belts: [] });
        expect(Object.values(tallies(el))).toEqual(['0', '0', '0']);
        expect(el.querySelector('.lede.empty')!.textContent).toContain(enText('story.dojo.spar.empty'));
    });
});

/**
 * Belts and Prizes are two tabs: Belts is a page with nothing to press, and
 * Prizes is the wall the tickets are spent at (its own spec has the wall).
 */
describe('DojoDialogComponent Belts and Prizes tabs', { timeout: 20_000 }, () => {
    async function render() {
        const record = { tickets: 14, clears: {}, belts: [] };
        const reconcile = vi.fn(async () => record);
        const buy = vi.fn(async (id: string) => ({
            ok: true, prize: getDojoPrize(id), record: { ...record, tickets: 2, prizes: [id] }, delivery: 'bag',
        }));
        await TestBed.configureTestingModule({
            imports: [DojoDialogComponent],
            providers: [
                new FakeMediaMatcher({ [UI_SHORT_SCREEN_QUERY]: false }).provider(),
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: TranslationService, useValue: transStub },
                { provide: DialogService, useValue: { open: vi.fn(), drivesInput: () => false, inputPane: () => null } },
                { provide: TownRecordsService, useValue: { dojo: async () => record, dojoTicketsRemainingToday: async () => 10 } },
                { provide: DojoPrizeService, useValue: { reconcile, buy } },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(DojoDialogComponent);
        const el = fixture.nativeElement as HTMLElement;
        document.body.appendChild(el);
        onTestFinished(() => el.remove());
        const settle = async (): Promise<void> => {
            fixture.detectChanges();
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        };
        await settle();
        const tabs = [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
        const open = async (name: string): Promise<HTMLElement> => {
            tabs.find(tab => tab.textContent!.trim() === name)!.click();
            await settle();
            return el.querySelector<HTMLElement>('[role="tabpanel"]')!;
        };
        return { el, tabs, open, settle, reconcile };
    }

    it('names four tabs, and Belts keeps the first-clear prizes with nothing to press', async () => {
        const { tabs, open, reconcile } = await render();
        expect(tabs.map(tab => tab.textContent!.trim())).toEqual(['Mazes', 'Spar', 'Belts', 'Prizes']);
        const belts = await open('Belts');
        expect(belts.textContent).toContain(enText('story.dojo.belts.prizes'));
        expect(belts.querySelector('button')).toBeNull();
        expect(reconcile).not.toHaveBeenCalled();
    });

    it('opens the wall on Prizes, and a purchase there is on the Mazes tab too', async () => {
        const { el, open, settle, reconcile } = await render();
        const prizes = await open('Prizes');
        expect(reconcile).toHaveBeenCalledTimes(1);
        expect(prizes.querySelector('.balance')!.textContent).toContain('Dojo tickets: 14');
        expect(el.querySelector('app-pmd-dialog-frame')!.classList).toContain('scroll-none');

        [...prizes.querySelectorAll<HTMLElement>('li.row')]
            .find(row => row.textContent!.includes('Training Dummy'))!
            .querySelector('button')!.click();
        await settle();

        const mazes = await open('Mazes');
        expect(mazes.querySelector('.tickets')!.textContent).toContain('Tickets: 2 ');
    });
});
