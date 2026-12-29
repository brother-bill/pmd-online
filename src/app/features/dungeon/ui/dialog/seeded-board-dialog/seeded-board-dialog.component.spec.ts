import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { enText } from '../../../../../../testing/en-pack';
import { SEEDED_REPORT_LIMITS } from '@singularity/pmd-contracts';
import {
    SeededAttemptsService,
    type SeededBoardAnswer,
    type SeededPublicBoardAnswer,
    type SeededReportOutcome,
} from '../../../services/seeded-attempts.service';
import { SEEDED_REPORT_NOTE_MAX, SeededBoardDialogComponent, type SeededBoardData } from './seeded-board-dialog.component';

/**
 * The friends board (doc 87 §5.2, §7 Q7; SR-5) against the real en.json:
 * the rows in board order, the caller's own row in words, a guest's and an
 * unreachable board's lines, and the two boards switched by button. Then the
 * public board (§5.3, SR-7): the review hold in words, the caller's own row
 * below the rows, a guest's view, and Report with each outcome; and the
 * daily's (§5.3.1, SR-8): held teams only, and the player's own verdict.
 */

const BOARD: SeededBoardAnswer = {
    kind: 'board',
    board: {
        mode: 'daily',
        key: '2026-12-15',
        rows: [
            { rank: 2, userId: 2, you: true, alias: 'Ash', aliasAvatar: 'pikachu', floor: 12, outcome: 'fainted', timeMs: 400_000 },
            { rank: 1, userId: 1, you: false, alias: 'Misty', aliasAvatar: 'staryu', floor: 47, outcome: 'gave-up', timeMs: 2_300_000 },
        ],
    },
};

const PUBLIC: SeededPublicBoardAnswer = {
    kind: 'board',
    board: {
        mode: 'weekly',
        key: '2026-W51',
        heldRows: 10,
        rows: [
            { rank: 2, entryId: 12, you: false, alias: 'Brock', aliasAvatar: 'onix', floor: 30, outcome: 'fainted', timeMs: 900_000, review: 'cleared' },
            { rank: 1, entryId: 11, you: false, alias: 'Misty', aliasAvatar: 'staryu', floor: 47, outcome: 'gave-up', timeMs: 2_300_000, review: 'pending' },
            { rank: 3, entryId: 13, you: false, alias: 'Gary', aliasAvatar: 'eevee', floor: 20, outcome: 'cleared', timeMs: 600_000, review: null },
        ],
        own: { rank: 61, entryId: 99, you: true, alias: 'Ash', aliasAvatar: 'pikachu', floor: 3, outcome: 'fainted', timeMs: 60_000, review: null },
    },
    ownTeam: null,
};

interface RenderOptions {
    signedIn?: boolean;
    publicAnswers?: SeededPublicBoardAnswer[];
    reports?: SeededReportOutcome[];
}

async function render(data: SeededBoardData, answers: SeededBoardAnswer[], options: RenderOptions = {}) {
    const board = vi.fn(async () => answers.shift() ?? { kind: 'unavailable' as const });
    const publicAnswers = options.publicAnswers ?? [];
    const publicBoard = vi.fn(async () => publicAnswers.shift() ?? { kind: 'unavailable' as const });
    const reports = options.reports ?? [];
    const reportEntry = vi.fn(async (_entryId: number, _note: string) => reports.shift() ?? ('unavailable' as const));
    const reportOffered = () => options.signedIn ?? true;
    const sendPendingEnds = vi.fn(async () => undefined);
    TestBed.configureTestingModule({
        imports: [SeededBoardDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close: vi.fn(), config: {} } },
            { provide: TranslationService, useValue: enTranslation() },
            { provide: ServerClock, useValue: { gameDay: () => '2026-12-15', gameWeek: () => '2026-W51' } },
            { provide: SeededAttemptsService, useValue: { board, publicBoard, reportEntry, reportOffered, sendPendingEnds } },
        ],
    });
    const fixture = TestBed.createComponent(SeededBoardDialogComponent);
    const host = fixture.nativeElement as HTMLElement;
    const settle = async () => {
        await vi.waitFor(() => expect(board.mock.calls.length + publicBoard.mock.calls.length).toBeGreaterThan(0));
        await fixture.whenStable();
        fixture.detectChanges();
    };
    fixture.detectChanges();
    await settle();
    const byId = <T extends HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`);
    return { fixture, host, byId, board, publicBoard, reportEntry, sendPendingEnds, settle };
}

afterEach(() => TestBed.resetTestingModule());

describe('SeededBoardDialogComponent', () => {
    it('puts the new-floors icon beside the title on both boards, each run with its own words, and none otherwise (doc 87 §12)', async () => {
        const again = <T extends SeededBoardAnswer | SeededPublicBoardAnswer>(answer: T): T =>
            answer.kind === 'board' ? { ...answer, board: { ...answer.board, restartedAt: '2026-12-15T15:00:00.000Z' } } : answer;
        const { host, byId, settle } = await render({ mode: 'weekly' }, [again(BOARD), again(BOARD), BOARD], { publicAnswers: [again(PUBLIC)] });
        const tip = () => byId('seeded-board-new-floors');
        const trigger = () => tip()!.querySelector<HTMLButtonElement>('button')!;
        const says = () => document.getElementById(trigger().getAttribute('aria-describedby')!)!.textContent!.trim();
        const press = async (id: string) => {
            byId<HTMLButtonElement>(id)!.click();
            await settle();
        };
        expect(tip()!.parentElement!.querySelector('h2')).not.toBeNull();
        expect(trigger().getAttribute('aria-label')).toBe('About: Weekly Trial');
        expect(says()).toBe(enText('dungeon.seeded.new_floors.weekly'));
        await press('seeded-board-public');
        expect(says()).toBe(enText('dungeon.seeded.new_floors.weekly'));
        await press('seeded-board-friends');
        await press('seeded-board-daily');
        expect(tip()).toBeNull();
        expect(host.querySelectorAll('h2')).toHaveLength(1);
    });

    it('sends owed ends, then lists the board deepest first, the caller\'s row marked in words', async () => {
        const { host, byId, board, sendPendingEnds } = await render({ mode: 'daily' }, [BOARD]);
        expect(sendPendingEnds).toHaveBeenCalled();
        expect(board).toHaveBeenCalledWith('daily', '2026-12-15');
        expect(byId('seeded-board-run')!.textContent!.trim()).toBe('Daily Descent, seed of 2026-12-15');
        const rows = [...host.querySelectorAll('tbody tr')];
        expect(rows.map(tr => tr.querySelector('th')!.textContent!.trim())).toEqual(['Misty', 'Ash (you)']);
        expect(rows[1].hasAttribute('data-board-you')).toBe(true);
        expect([...rows[0].querySelectorAll('td')].map(td => td.textContent!.trim())).toEqual([
            '1',
            'B47F',
            '38:20',
            enText('dungeon.seeded.end.gave_up'),
        ]);
        expect(byId('seeded-board-daily')!.getAttribute('aria-pressed')).toBe('true');
        expect(byId('seeded-board-weekly')!.getAttribute('aria-pressed')).toBe('false');
    });

    it('says when nobody has finished, and tells a guest an account is needed', async () => {
        const empty = await render({ mode: 'daily' }, [{ kind: 'board', board: { mode: 'daily', key: '2026-12-15', rows: [] } }]);
        expect(empty.byId('seeded-board-state')!.textContent!.trim()).toBe(enText('dungeon.seeded.board.empty'));
        expect(empty.byId('seeded-board-table')).toBeNull();
        TestBed.resetTestingModule();

        // A guest opens on Everyone; the friends board says it needs an account.
        const guest = await render({ mode: 'daily' }, [{ kind: 'signed-out' }], { signedIn: false });
        expect(guest.publicBoard).toHaveBeenCalledWith('daily', '2026-12-15');
        guest.byId('seeded-board-friends')!.click();
        await guest.settle();
        expect(guest.board).toHaveBeenCalledWith('daily', '2026-12-15');
        expect(guest.byId('seeded-board-state')!.textContent!.trim()).toBe(enText('dungeon.seeded.board.signed_out'));
        expect(guest.byId('seeded-board-retry')).toBeNull();
    });

    it('offers Try again when the board cannot be reached, and switches boards by button', async () => {
        const { byId, board, settle } = await render({ mode: 'daily' }, [{ kind: 'unavailable' }, BOARD]);
        expect(byId('seeded-board-state')!.textContent!.trim()).toBe(enText('dungeon.seeded.board.unavailable'));
        byId('seeded-board-retry')!.click();
        await settle();
        expect(board).toHaveBeenCalledTimes(2);
        expect(byId('seeded-board-table')).not.toBeNull();

        byId('seeded-board-weekly')!.click();
        await settle();
        expect(board).toHaveBeenLastCalledWith('weekly', '2026-W51');
        expect(byId('seeded-board-weekly')!.getAttribute('aria-pressed')).toBe('true');
        expect(byId('seeded-board-run')!.textContent!.trim()).toBe('Weekly Trial, week 2026-W51');
    });
});

describe('SeededBoardDialogComponent: the seals (doc 87 §10.5)', () => {
    const weeklyRow = { userId: 1, you: false, alias: 'Misty', aliasAvatar: 'staryu', outcome: 'fainted' as const, timeMs: 1000 };
    const weekly = (seals: (number | undefined)[]): SeededBoardAnswer => ({
        kind: 'board',
        board: {
            mode: 'weekly',
            key: '2026-W51',
            rows: seals.map((seal, i) => ({ ...weeklyRow, rank: i + 1, userId: i + 1, floor: 90 - i, ...(seal === undefined ? {} : { seal }) })),
        },
    });

    it('says each weekly row\'s seal in words beside a decorative icon, under its own column', async () => {
        const { host, byId } = await render({ mode: 'weekly' }, [weekly([4, 0])]);
        expect(byId('seeded-board-about')!.textContent!.trim()).toBe(enText('dungeon.seeded.board.about_weekly'));
        const heads = [...host.querySelectorAll('thead th')].map(th => th.textContent!.trim());
        const at = heads.indexOf(enText('dungeon.seeded.board.col.seal'));
        expect(at).toBe(heads.length - 1);
        const cells = [...host.querySelectorAll('tbody tr')].map(tr => tr.children[at]);
        expect(cells.map(cell => cell.textContent!.trim())).toEqual(['Seal IV', 'No seal']);
        for (const cell of cells) expect(cell.querySelector('lib-icon')).not.toBeNull();
    });

    it('has no such column on the daily, or for a week from before the reward', async () => {
        const daily = await render({ mode: 'daily' }, [BOARD]);
        expect(daily.host.querySelectorAll('thead th')).toHaveLength(5);
        expect(daily.byId('seeded-board-about')!.textContent!.trim()).toBe(enText('dungeon.seeded.board.about'));
        TestBed.resetTestingModule();
        const before = await render({ mode: 'weekly' }, [weekly([undefined])]);
        expect(before.host.querySelectorAll('thead th')).toHaveLength(5);
    });

    it('is on the public board too, the own row\'s heading still spanning the table', async () => {
        if (PUBLIC.kind !== 'board') throw new Error('unreachable');
        const sealed: SeededPublicBoardAnswer = {
            ...PUBLIC,
            board: { ...PUBLIC.board, rows: PUBLIC.board.rows.map(row => ({ ...row, seal: 3 })), own: { ...PUBLIC.board.own!, seal: 0 } },
        };
        const { host, byId } = await render({ mode: 'weekly' }, [], { signedIn: false, publicAnswers: [sealed] });
        const heads = host.querySelectorAll('thead th').length;
        expect(byId('seeded-board-own')!.querySelector('.own-heading')!.getAttribute('colspan')).toBe(String(heads));
        expect([...host.querySelectorAll('[data-testid="seeded-board-seal"]')].map(el => el.textContent!.trim())).toEqual([
            'Seal III', 'Seal III', 'Seal III', 'No seal',
        ]);
    });
});

describe('SeededBoardDialogComponent: the public weekly board (doc 87 §5.3, SR-7)', () => {
    /** The public table's body rows (the own row's group excluded), each cell's words. */
    const bodyRows = (host: HTMLElement) =>
        [...host.querySelectorAll('[data-testid="seeded-board-public-table"] tbody:not(.own) tr')].map(tr =>
            [...tr.querySelectorAll('th, td')].map(cell => cell.textContent!.trim()),
        );

    it('offers Friends / Everyone, and reads the public board on Everyone', async () => {
        const { host, byId, board, publicBoard, settle } = await render({ mode: 'weekly' }, [BOARD], { publicAnswers: [PUBLIC] });
        expect(board).toHaveBeenCalledWith('weekly', '2026-W51');
        expect(byId('seeded-board-friends')!.getAttribute('aria-pressed')).toBe('true');
        expect(byId('seeded-board-public')!.getAttribute('aria-pressed')).toBe('false');

        byId('seeded-board-public')!.click();
        await settle();
        expect(publicBoard).toHaveBeenCalledWith('weekly', '2026-W51');
        expect(byId('seeded-board-public')!.getAttribute('aria-pressed')).toBe('true');
        expect(host.querySelector('h2')!.textContent!.trim()).toBe(enText('dungeon.seeded.board.public.title'));
        expect(byId('seeded-board-about')!.textContent!.trim()).toBe(enText('dungeon.seeded.board.public.about'));
        expect(byId('seeded-board-hold')!.textContent!.trim()).toBe(
            'The top 10 results say “Pending review” until a moderator has checked them.',
        );
        expect(byId('seeded-board-table')).toBeNull();
        // Board order, and the hold in words: pending, reviewed, or nothing.
        expect(bodyRows(host)).toEqual([
            ['1', 'Misty', 'B47F', '38:20', enText('dungeon.seeded.end.gave_up'), 'Pending review', 'Report'],
            ['2', 'Brock', 'B30F', '15:00', enText('dungeon.seeded.end.fainted'), 'Reviewed', 'Report'],
            ['3', 'Gary', 'B20F', '10:00', enText('dungeon.seeded.end.cleared'), '', 'Report'],
        ]);
        expect(host.querySelector('[data-review="pending"]')!.textContent!.trim()).toBe('Pending review');

        // The daily keeps the choice, and Friends is one press away.
        byId('seeded-board-daily')!.click();
        await settle();
        expect(publicBoard).toHaveBeenLastCalledWith('daily', '2026-12-15');
        byId('seeded-board-friends')!.click();
        await settle();
        expect(board).toHaveBeenLastCalledWith('daily', '2026-12-15');
        expect(byId('seeded-board-public-table')).toBeNull();
    });

    it('shows the caller\'s own row after the rows, in its own group and without Report', async () => {
        const { host, byId } = await render({ mode: 'weekly' }, [], { signedIn: false, publicAnswers: [PUBLIC] });
        const own = byId('seeded-board-own')!;
        expect(own.querySelector('th[scope="rowgroup"]')!.textContent!.trim()).toBe(enText('dungeon.seeded.board.public.own'));
        const ownRow = own.querySelector('tr[data-board-you]')!;
        expect(ownRow.querySelector('th[scope="row"]')!.textContent!.trim()).toBe('Ash (you)');
        expect(ownRow.querySelector('button')).toBeNull();
        expect(host.querySelectorAll('tbody tr[data-entry]')).toHaveLength(4);
    });

    it('lets a guest read the public board, opening on it, with no Report', async () => {
        const { host, byId, board, publicBoard, settle } = await render({ mode: 'weekly' }, [{ kind: 'signed-out' }], {
            signedIn: false,
            publicAnswers: [PUBLIC],
        });
        expect(publicBoard).toHaveBeenCalledWith('weekly', '2026-W51');
        expect(board).not.toHaveBeenCalled();
        expect(byId('seeded-board-public')!.getAttribute('aria-pressed')).toBe('true');
        expect(byId('seeded-board-public-table')).not.toBeNull();
        expect(host.querySelector('.report-toggle')).toBeNull();
        expect(bodyRows(host)[0]).toHaveLength(6);

        // The friends board still tells a guest it needs an account.
        byId('seeded-board-friends')!.click();
        await settle();
        expect(byId('seeded-board-state')!.textContent!.trim()).toBe(enText('dungeon.seeded.board.signed_out'));
    });

    it('says an empty or unreachable public board in words', async () => {
        const { byId, publicBoard, settle } = await render({ mode: 'weekly' }, [], {
            signedIn: false,
            publicAnswers: [{ kind: 'unavailable' }, { kind: 'board', board: { mode: 'weekly', key: '2026-W51', heldRows: 10, rows: [], own: null }, ownTeam: null }],
        });
        expect(byId('seeded-board-state')!.textContent!.trim()).toBe(enText('dungeon.seeded.board.unavailable'));
        byId('seeded-board-retry')!.click();
        await settle();
        expect(publicBoard).toHaveBeenCalledTimes(2);
        expect(byId('seeded-board-state')!.textContent!.trim()).toBe(enText('dungeon.seeded.board.public.empty'));
        expect(byId('seeded-board-public-table')).toBeNull();
    });

    async function openReport(reports: SeededReportOutcome[]) {
        const view = await render({ mode: 'weekly' }, [BOARD], { publicAnswers: [PUBLIC], reports });
        view.byId('seeded-board-public')!.click();
        await view.settle();
        const button = view.byId<HTMLButtonElement>('seeded-board-report-11')!;
        expect(button.getAttribute('aria-label')).toBe("Report Misty's result");
        expect(button.getAttribute('aria-expanded')).toBe('false');
        button.click();
        await view.fixture.whenStable();
        view.fixture.detectChanges();
        expect(button.getAttribute('aria-expanded')).toBe('true');
        const form = view.byId('seeded-board-report-form')!;
        expect(button.getAttribute('aria-controls')).toBe(form.id);
        return { ...view, button, form };
    }

    const send = async (view: Awaited<ReturnType<typeof openReport>>) => {
        view.byId('seeded-board-report-send')!.click();
        await vi.waitFor(() => expect(view.reportEntry).toHaveBeenCalled());
        await view.fixture.whenStable();
        view.fixture.detectChanges();
    };

    it('files a report with its note, then says so and marks the row Reported', async () => {
        const view = await openReport(['sent']);
        const { form, byId, button, reportEntry, fixture } = view;
        expect(form.querySelector('h3')!.textContent!.trim()).toBe("Report Misty's result");
        const note = byId<HTMLTextAreaElement>('seeded-board-report-note')!;
        expect(document.activeElement).toBe(note);
        expect(note.getAttribute('maxlength')).toBe(String(SEEDED_REPORT_LIMITS.noteMaxChars));
        note.value = 'Floor 47 in 38 minutes?';
        note.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(form.querySelector('.report-count')!.textContent!.trim()).toBe('23 / 500 characters');

        await send(view);
        expect(reportEntry).toHaveBeenCalledWith(11, 'Floor 47 in 38 minutes?');
        expect(byId('seeded-board-report-status')!.textContent!.trim()).toBe(
            "Thanks. Your report about Misty's result reached a moderator.",
        );
        expect(byId('seeded-board-report-form')).toBeNull();
        expect(button.textContent!.trim()).toBe('Reported');
        expect(button.getAttribute('aria-disabled')).toBe('true');
        expect(button.getAttribute('aria-expanded')).toBeNull();
        expect(button.getAttribute('aria-label')).toBe("Reported: you reported Misty's result");
        expect(document.activeElement).toBe(button);

        // Reported does nothing for the rest of the dialog.
        button.click();
        fixture.detectChanges();
        expect(byId('seeded-board-report-form')).toBeNull();
        // Other rows can still be reported.
        expect(byId('seeded-board-report-12')!.getAttribute('aria-disabled')).toBeNull();
    });

    it('Cancel shuts the form and sends nothing', async () => {
        const view = await openReport([]);
        view.byId('seeded-board-report-cancel')!.click();
        await view.fixture.whenStable();
        view.fixture.detectChanges();
        expect(view.byId('seeded-board-report-form')).toBeNull();
        expect(view.reportEntry).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(view.button);
        expect(view.button.getAttribute('aria-expanded')).toBe('false');
    });

    it.each([
        ['entry-unknown', 'That result is no longer on the board.', false, false],
        ['self-report', "That is your own result, so it can't be reported.", false, false],
        ['already-reported', "You already reported Misty's result.", false, true],
        ['report-limit', 'You have sent as many board reports as you can today. Please try again tomorrow.', true, false],
        ['rate-limited', 'Too many reports at once. Please try again in a moment.', true, false],
        ['signed-out', 'Sign in to report a result.', true, false],
        ['offline', 'Could not reach the server. Check your connection and try again.', true, false],
        ['unavailable', 'Could not send the report just now. Please try again.', true, false],
    ] as const)('says %s in its own words', async (outcome, line, formStays, reported) => {
        const view = await openReport([outcome]);
        await send(view);
        expect(view.byId('seeded-board-report-status')!.textContent!.trim()).toBe(line);
        expect(view.byId('seeded-board-report-form') !== null).toBe(formStays);
        expect(view.button.getAttribute('aria-disabled')).toBe(reported ? 'true' : null);
    });

    it('bounds the note to the route\'s own limit', () => {
        expect(SEEDED_REPORT_NOTE_MAX).toBe(SEEDED_REPORT_LIMITS.noteMaxChars);
    });
});

describe('SeededBoardDialogComponent: the public daily board (doc 87 §5.3.1, SR-8)', () => {
    type PublicBoard = Extract<SeededPublicBoardAnswer, { kind: 'board' }>;
    type PublicRow = PublicBoard['board']['rows'][number];

    const row = (rank: number, entryId: number, alias: string, you = false): PublicRow => ({
        rank, entryId, you, alias, aliasAvatar: 'pikachu', floor: Math.max(1, 50 - rank), outcome: 'fainted', timeMs: 60_000, review: null,
    });
    const daily = (rows: PublicRow[], ownTeam: PublicBoard['ownTeam'], own: PublicRow | null = null): PublicBoard => ({
        kind: 'board',
        board: { mode: 'daily', key: '2026-12-15', heldRows: 10, rows, own },
        ownTeam,
    });
    const names = (host: HTMLElement) => [...host.querySelectorAll('tbody tr[data-entry] th')].map(cell => cell.textContent!.trim());

    /** The dialog on Everyone's daily board, one answer a read. */
    async function openDaily(...publicAnswers: SeededPublicBoardAnswer[]) {
        const view = await render({ mode: 'daily' }, [BOARD, BOARD], { publicAnswers });
        view.byId('seeded-board-public')!.click();
        await view.settle();
        return view;
    }

    it('says it lists checked teams only, and that the player\'s own is on it', async () => {
        const { host, byId, publicBoard } = await openDaily(
            daily([row(1, 4, 'Misty'), row(2, 5, 'Brock')], { verdict: 'held', listed: true }, row(61, 9, 'Ash', true)),
        );
        expect(publicBoard).toHaveBeenCalledWith('daily', '2026-12-15');
        expect(byId('seeded-board-run')!.textContent!.trim()).toBe('Daily Descent, seed of 2026-12-15');
        expect(byId('seeded-board-about')!.textContent!.trim()).toBe(enText('dungeon.seeded.board.public.about_daily'));
        expect(byId('seeded-board-team')!.textContent!.trim()).toBe(enText('dungeon.seeded.team.listed'));
        expect(names(host)).toEqual(['Misty', 'Brock', 'Ash (you)']);
        expect(byId('seeded-board-own')!.querySelector('th[scope="rowgroup"]')!.textContent!.trim()).toBe(
            enText('dungeon.seeded.board.public.own_daily'),
        );
    });

    it('drops a row whose team is no longer held on the next read, and tells its own player', async () => {
        const { host, byId, settle } = await openDaily(
            daily([row(1, 9, 'Ash', true), row(2, 4, 'Misty')], { verdict: 'held', listed: true }),
            daily([row(1, 4, 'Misty')], { verdict: 'held', listed: false }),
        );
        expect(names(host)).toEqual(['Ash (you)', 'Misty']);
        byId('seeded-board-friends')!.click();
        await settle();
        expect(byId('seeded-board-team')).toBeNull();
        byId('seeded-board-public')!.click();
        await settle();
        expect(names(host)).toEqual(['Misty']);
        expect(host.querySelector('tr[data-entry="4"] td')!.textContent!.trim()).toBe('1');
        expect(byId('seeded-board-team')!.textContent!.trim()).toBe(enText('dungeon.seeded.team.unlisted'));
    });

    it('says why the player\'s own result is not on it, on an empty board too', async () => {
        const { byId } = await openDaily(daily([], { verdict: 'out-of-sync', listed: false }));
        expect(byId('seeded-board-state')!.textContent!.trim()).toBe(enText('dungeon.seeded.board.public.empty_daily'));
        expect(byId('seeded-board-team')!.textContent!.trim()).toBe(enText('dungeon.seeded.team.out_of_sync'));
    });

    it('says nothing about a team when there is no verdict to tell', async () => {
        const { byId } = await openDaily(daily([row(1, 4, 'Misty')], null));
        expect(byId('seeded-board-public-table')).not.toBeNull();
        expect(byId('seeded-board-team')).toBeNull();
    });
});
