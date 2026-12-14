import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { enText } from '../../../../../../testing/en-pack';
import { SeededAttemptsService, type SeededBoardAnswer } from '../../../services/seeded-attempts.service';
import { SeededBoardDialogComponent, type SeededBoardData } from './seeded-board-dialog.component';

/**
 * The friends board (doc 87 §5.2, §7 Q7; SR-5) against the real en.json:
 * the rows in board order, the caller's own row in words, a guest's and an
 * unreachable board's lines, and the two boards switched by button.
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

async function render(data: SeededBoardData, answers: SeededBoardAnswer[]) {
    const board = vi.fn(async () => answers.shift() ?? { kind: 'unavailable' as const });
    const sendPendingEnds = vi.fn(async () => undefined);
    TestBed.configureTestingModule({
        imports: [SeededBoardDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close: vi.fn(), config: {} } },
            { provide: TranslationService, useValue: enTranslation() },
            { provide: ServerClock, useValue: { gameDay: () => '2026-12-15', gameWeek: () => '2026-W51' } },
            { provide: SeededAttemptsService, useValue: { board, sendPendingEnds } },
        ],
    });
    const fixture = TestBed.createComponent(SeededBoardDialogComponent);
    const host = fixture.nativeElement as HTMLElement;
    const settle = async () => {
        await vi.waitFor(() => expect(board).toHaveBeenCalled());
        await fixture.whenStable();
        fixture.detectChanges();
    };
    fixture.detectChanges();
    await settle();
    const byId = <T extends HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`);
    return { fixture, host, byId, board, sendPendingEnds, settle };
}

afterEach(() => TestBed.resetTestingModule());

describe('SeededBoardDialogComponent', () => {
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

        const guest = await render({ mode: 'weekly' }, [{ kind: 'signed-out' }]);
        expect(guest.board).toHaveBeenCalledWith('weekly', '2026-W51');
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
