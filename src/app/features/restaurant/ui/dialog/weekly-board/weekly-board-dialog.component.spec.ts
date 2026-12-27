import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant, enText } from '../../../../../../testing/en-pack';
import { settle as settleReads } from '../../../../../../testing/fakes/settle';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { emptyRestaurantRecord, type PmdRestaurantRecord } from '../../../lib/economy/restaurant-records';
import { CafeWeeklyService, type CafeWeeklyBoardAnswer } from '../../../services/cafe-weekly.service';
import { RestaurantRecordsService } from '../../../services/restaurant-records.service';
import { RestaurantRecordsBoardComponent } from '../../records/restaurant-records-board.component';
import { recordsBoardOf } from '../../records/restaurant-records-board.model';
import { WeeklyBoardDialogComponent } from './weekly-board-dialog.component';

/** The Weekly Shift's friends board (doc 45 §20.3), against the real en.json. */

const WEEK = '2026-W53';
const BOARD: CafeWeeklyBoardAnswer = {
    kind: 'board',
    board: {
        key: WEEK,
        rows: [
            { rank: 1, userId: 1, you: false, alias: 'Misty', aliasAvatar: 'Staryu', takings: 700, served: 14 },
            { rank: 1, userId: 2, you: false, alias: 'Brock', aliasAvatar: 'Onix', takings: 700, served: 13 },
            { rank: 3, userId: 3, you: true, alias: 'Ash', aliasAvatar: 'Pikachu', takings: 640, served: 12 },
        ],
    },
};
const EMPTY: CafeWeeklyBoardAnswer = { kind: 'board', board: { key: WEEK, rows: [] } };
const PLAYED: PmdRestaurantRecord = { ...emptyRestaurantRecord(), weekly: { week: WEEK, takings: 640, served: 12, paid: true } };

async function render(answers: CafeWeeklyBoardAnswer[], record = PLAYED) {
    const order: string[] = [];
    const board = vi.fn(async (week: string) => {
        order.push(week);
        return answers.shift()!;
    });
    const sendBest = vi.fn(async () => void order.push('send'));
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [WeeklyBoardDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close, config: {} } },
            { provide: TranslationService, useValue: { instant: enInstant } },
            { provide: ServerClock, useValue: { gameWeek: () => WEEK } },
            { provide: RestaurantRecordsService, useValue: { record: signal(record) } },
            { provide: CafeWeeklyService, useValue: { board, sendBest } },
        ],
    });
    const fixture = TestBed.createComponent(WeeklyBoardDialogComponent);
    const root: HTMLElement = fixture.nativeElement;
    document.body.append(root);
    fixture.detectChanges();
    const text = (selector: string) => root.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const loading = text('.state');
    const settle = () => settleReads(fixture);
    await settle();
    const button = (name: string) => root.querySelector<HTMLButtonElement>(`button.${name}`);
    return { root, text, loading, settle, button, board, order, close };
}

describe('WeeklyBoardDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('says it is loading, sends a waiting best first, then lists rank, name, takings and served', async () => {
        const { root, text, loading, order } = await render([BOARD]);
        expect(loading).toBe(enText('story.restaurant.weekly.board.loading'));
        expect(order).toEqual(['send', WEEK]);
        expect(text('.state')).toBe('');
        const rows = [...root.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(cell => cell.textContent!.trim()));
        expect(rows).toEqual([
            ['1', 'Misty', '700', '14'],
            ['1', 'Brock', '700', '13'],
            ['3', 'Ash (you)', '640', '12'],
        ]);
        expect([...root.querySelectorAll('tr.you')]).toHaveLength(1);
        // The row says the save's best, so the line over the table does not say it again.
        expect(text('.best')).toBeNull();
    });

    it('keeps the save\'s best above a board whose own row is another one', async () => {
        const better = { ...PLAYED, weekly: { ...PLAYED.weekly!, takings: 900, served: 15 } };
        const { text } = await render([BOARD], better);
        expect(text('.best')).toBe('Your best this week: 900 takings, 15 served.');
    });

    it('has a line for an empty board, and one of its own for last week’s', async () => {
        const { root, text, button, settle, board } = await render([EMPTY, EMPTY]);
        expect(root.querySelector('table')).toBeNull();
        expect(text('.state')).toBe(enText('story.restaurant.weekly.board.empty'));
        expect(text('.best')).toContain('640');

        button('last-week')!.click();
        await settle();
        expect(board).toHaveBeenLastCalledWith('2026-W52');
        expect(button('last-week')!.getAttribute('aria-pressed')).toBe('true');
        expect(button('this-week')!.getAttribute('aria-pressed')).toBe('false');
        expect(text('.state')).toBe(enText('story.restaurant.weekly.board.emptyLast'));
        // The save's line is about this week.
        expect(text('.best')).toBeNull();
    });

    it('tells a guest to sign in, and still shows their own best', async () => {
        const { text, button } = await render([{ kind: 'signed-out' }]);
        expect(text('.state')).toBe(enText('story.restaurant.weekly.board.signedOut'));
        expect(text('.best')).toBe('Your best this week: 640 takings, 12 served.');
        expect(button('retry')).toBeNull();
    });

    it('offers Try again with no answer, and keeps focus in the dialog when that button goes', async () => {
        const { root, text, button, settle } = await render([{ kind: 'unavailable' }, BOARD], emptyRestaurantRecord());
        expect(text('.state')).toBe(enText('story.restaurant.weekly.board.unavailable'));
        expect(text('.best')).toBe(enText('story.restaurant.weekly.noBest'));
        button('retry')!.focus();
        button('retry')!.click();
        await settle();
        expect(button('retry')).toBeNull();
        expect(document.activeElement).toBe(button('this-week'));
        expect(root.querySelector('table')).not.toBeNull();
    });

    it('drops the answer to a week the player has switched away from', async () => {
        const { root, button, settle, board } = await render([EMPTY]);
        let late!: (answer: CafeWeeklyBoardAnswer) => void;
        board.mockImplementationOnce(() => new Promise(resolve => (late = resolve)));
        button('last-week')!.click();
        await vi.waitFor(() => expect(late).toBeDefined());
        board.mockResolvedValueOnce(EMPTY);
        button('this-week')!.click();
        await settle();
        late(BOARD);
        await settle();
        expect(root.querySelector('table')).toBeNull();
    });

    it('closes with its button', async () => {
        const { button, close } = await render([EMPTY]);
        button('close')!.click();
        expect(close).toHaveBeenCalled();
    });

    it('opens from the records board', () => {
        const open = vi.fn();
        TestBed.configureTestingModule({
            imports: [RestaurantRecordsBoardComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: recordsBoardOf(PLAYED, WEEK) },
                { provide: DialogRef, useValue: { close: vi.fn(), config: {} } },
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: RestaurantRecordsService, useValue: { cafeName: signal<string | null>(null) } },
                { provide: DialogService, useValue: { open } },
            ],
        });
        const fixture = TestBed.createComponent(RestaurantRecordsBoardComponent);
        fixture.detectChanges();
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.board')!.click();
        expect(open).toHaveBeenCalledWith(WeeklyBoardDialogComponent);
    });
});
