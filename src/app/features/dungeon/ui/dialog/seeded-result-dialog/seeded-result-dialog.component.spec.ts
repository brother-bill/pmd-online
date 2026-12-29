import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { enInstant, enText } from '../../../../../../testing/en-pack';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SeededResultDialogComponent, type SeededResultData } from './seeded-result-dialog.component';
import { SeededBoardDialogComponent } from '../seeded-board-dialog/seeded-board-dialog.component';
import type { SeededResult } from '../../../../../shared/lib/records/seeded-records';

/**
 * The seeded runs' result screen (doc 87 §4.4, SR-3), against the real
 * en.json: the deepest floor, turns, time, how it ended, and the line Copy
 * result hands over.
 */
const RESULT: SeededResult = {
    key: '2026-12-11',
    floor: 47,
    turns: 2210,
    elapsedMs: (38 * 60 + 12) * 1000,
    end: 'fainted',
    team: ['Pikachu', 'Togepi', 'Mudkip'],
    at: '2026-12-11T20:00:00.000Z',
};

function render(data: SeededResultData) {
    const close = vi.fn();
    const open = vi.fn();
    TestBed.configureTestingModule({
        imports: [SeededResultDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close, config: {} } },
            { provide: TranslationService, useValue: enTranslation() },
            { provide: DialogService, useValue: { open } },
        ],
    });
    const fixture = TestBed.createComponent(SeededResultDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const byId = <T extends HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`)!;
    const fact = (key: string) => host.querySelector(`[data-fact="${key}"]`)!;
    return { close, open, host, byId, fact };
}

afterEach(() => TestBed.resetTestingModule());

describe('SeededResultDialogComponent', () => {
    it('states the deepest floor, the turns, the time and how the run ended, each with its label', () => {
        const { fact, byId, host } = render({ mode: 'daily', result: RESULT, best: null, presetId: null });
        expect(host.querySelector('h2')!.textContent!.trim()).toBe(enText('dungeon.seeded.name.daily'));
        expect(byId('seeded-result-run').textContent!.trim()).toBe(enInstant('dungeon.seeded.result.run_daily', { key: '2026-12-11' }));
        expect(byId('seeded-result-heading').textContent!.trim()).toBe(enText('dungeon.seeded.end.fainted_heading'));
        expect(fact('floor').querySelector('dt')!.textContent).toBe(enText('dungeon.seeded.result.label.floor'));
        expect(fact('floor').querySelector('dd')!.textContent).toBe('B47F');
        expect(fact('turns').querySelector('dd')!.textContent).toBe('2210');
        expect(fact('time').querySelector('dd')!.textContent).toBe('38:12');
        expect(fact('end').querySelector('dd')!.textContent).toBe(enText('dungeon.seeded.end.fainted'));
        // The daily's one attempt is said once it is spent.
        expect(byId('seeded-result-note').textContent!.trim()).toBe(enText('dungeon.seeded.result.note_daily'));
    });

    it('says once that a run cut short by new floors is not ranked and a fresh attempt is open, never that the day is spent (doc 87 §12)', () => {
        const cut: SeededResult = { ...RESULT, recording: { attemptKey: 'k', state: 'refused', code: 'seeded.attempt-restarted' } };
        const { byId } = render({ mode: 'daily', result: cut, best: null, presetId: null });
        expect(byId('seeded-result-recording').textContent!.trim()).toBe(
            'The floors changed while you played, so this run is not ranked. You have a fresh attempt.',
        );
        expect(byId('seeded-result-note')).toBeNull();
    });

    it('says a daily cleared on its 50th floor, the run\'s last (#6962)', () => {
        const cleared: SeededResult = { ...RESULT, floor: 50, end: 'cleared' };
        const { fact, byId } = render({ mode: 'daily', result: cleared, best: null, presetId: null });
        expect(byId('seeded-result-heading').textContent!.trim()).toBe(enText('dungeon.seeded.end.cleared_heading'));
        expect(fact('floor').querySelector('dt')!.textContent).toBe(enText('dungeon.seeded.result.label.floor'));
        expect(fact('floor').querySelector('dd')!.textContent).toBe('B50F');
        expect(fact('end').querySelector('dd')!.textContent).toBe(enText('dungeon.seeded.end.cleared'));
        expect(byId<HTMLTextAreaElement>('seeded-result-line').value).toBe('Daily Descent 2026-12-11 · B50F · 38:12 · Pikachu, Togepi, Mudkip');
    });

    it('shows the line to share in a labeled read-only box, and copies it', async () => {
        const writeText = vi.fn(() => Promise.resolve());
        vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
        const { byId, host, close } = render({ mode: 'daily', result: RESULT, best: null, presetId: null });
        const line = byId<HTMLTextAreaElement>('seeded-result-line');
        expect(line.readOnly).toBe(true);
        expect(line.value).toBe('Daily Descent 2026-12-11 · B47F · 38:12 · Pikachu, Togepi, Mudkip');
        expect(host.querySelector(`label[for="${line.id}"]`)?.textContent?.trim()).toBe(enText('dungeon.seeded.result.share_label'));
        const copy = byId('seeded-result-copy');
        expect(copy.hasAttribute('libgamebtn')).toBe(true);
        expect(copy.textContent?.trim()).toBe(enText('dungeon.seeded.result.copy'));
        copy.click();
        await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(line.value));
        vi.unstubAllGlobals();
        byId('seeded-result-close').click();
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('names the weekly\'s preset, and says when this run is the week\'s best', () => {
        const weekly: SeededResult = { ...RESULT, key: '2026-W50', end: 'cleared', floor: 99 };
        const best = render({ mode: 'weekly', result: weekly, best: weekly, presetId: 'kanto-starters' });
        expect(best.byId('seeded-result-run').textContent!.trim()).toBe(
            enInstant('dungeon.seeded.result.run_weekly', { key: '2026-W50', preset: enText('dungeon.seeded.preset.kanto-starters') }),
        );
        expect(best.byId('seeded-result-heading').textContent!.trim()).toBe(enText('dungeon.seeded.end.cleared_heading'));
        expect(best.byId('seeded-result-note').textContent!.trim()).toBe(enText('dungeon.seeded.result.note_best_new'));
        expect(best.byId<HTMLTextAreaElement>('seeded-result-line').value).toBe(
            'Weekly Trial 2026-W50 · B99F · 38:12 · Pikachu, Togepi, Mudkip',
        );
        TestBed.resetTestingModule();
        const earlier: SeededResult = { ...weekly, floor: 20, at: 'later' };
        const other = render({ mode: 'weekly', result: earlier, best: weekly, presetId: 'kanto-starters' });
        expect(other.byId('seeded-result-note').textContent!.trim()).toBe(
            enInstant('dungeon.seeded.result.note_best', { floor: 99, time: '38:12' }),
        );
    });

    it('pays out the rewarded attempt, and shows a practice what it would have paid (doc 87 §10.2)', () => {
        const weekly: SeededResult = { ...RESULT, key: '2026-W50', floor: 26 };
        const section = (result: SeededResult, mode: 'daily' | 'weekly' = 'weekly') => {
            const { host } = render({ mode, result, best: null, presetId: mode === 'weekly' ? 'kanto-starters' : null });
            const el = host.querySelector<HTMLElement>('[data-testid="seeded-result-reward"]');
            const shown = el && {
                kind: el.getAttribute('data-reward'),
                // The section goes by its heading's words.
                name: host.querySelector(`#${el.getAttribute('aria-labelledby')}`)!.textContent!.trim(),
                lines: [...el.querySelectorAll('li')].map(li => li.textContent!.trim()),
                icons: el.querySelectorAll('li lib-icon[aria-hidden="true"], li lib-icon svg').length,
            };
            TestBed.resetTestingModule();
            return shown;
        };
        const paid = section({
            ...weekly,
            rewarded: true,
            recording: { attemptKey: 'k', state: 'recorded', timeMs: 1, reward: { seal: 2, vaultPoke: 800, items: [], badges: ['trial-explorer'] } },
        })!;
        expect(paid).toMatchObject({ kind: 'paid', name: enText('dungeon.seeded.reward.heading_paid') });
        expect(paid.lines).toEqual(['Seal II', '800 Poké, in your vault wallet at the Trade Post', 'New badge: Trial Explorer']);
        expect(paid.icons).toBeGreaterThanOrEqual(3);
        const practice = section(weekly)!;
        expect(practice).toMatchObject({ kind: 'practice', name: enText('dungeon.seeded.reward.heading_practice') });
        expect(practice.lines[1]).toBe('800 Poké at the Trade Post');
        expect(section(RESULT, 'daily')).toBeNull();
    });

    it('says an unrecorded attempt is on no board, and offers no board to a guest', () => {
        const { byId, host } = render({ mode: 'daily', result: RESULT, best: null, presetId: null });
        expect(byId('seeded-result-recording').textContent!.trim()).toBe(enText('dungeon.seeded.record.unrecorded'));
        expect(host.querySelector('[data-testid="seeded-result-board"]')).toBeNull();
    });

    it('says whether a recorded daily can go on the public board, and nothing with no verdict (SR-8)', () => {
        const shown = (recording: SeededResult['recording']) => {
            const { byId } = render({ mode: 'daily', result: { ...RESULT, recording }, best: null, presetId: null });
            const line = byId('seeded-result-team')?.textContent?.trim() ?? null;
            TestBed.resetTestingModule();
            return line;
        };
        const recorded = { attemptKey: 'k', state: 'recorded' as const, timeMs: 1_000 };
        expect(shown({ ...recorded, team: 'held' })).toBe(enText('dungeon.seeded.team.held'));
        expect(shown({ ...recorded, team: 'unnamed' })).toBe(enText('dungeon.seeded.team.unnamed'));
        expect(shown(recorded)).toBeNull();
        expect(shown({ attemptKey: 'k', state: 'pending' })).toBeNull();
        expect(shown(undefined)).toBeNull();
    });

    it('says a recorded attempt\'s server time, and opens the friends board on its mode (SR-5)', () => {
        const recorded: SeededResult = {
            ...RESULT,
            recording: { attemptKey: '7d4c4a7e-9a0b-4c6d-8f7e-1a2b3c4d5e6f', state: 'recorded', timeMs: (38 * 60 + 40) * 1000 }, // gitleaks:allow (a test attemptKey uuid)
        };
        const { byId, open } = render({ mode: 'daily', result: recorded, best: null, presetId: null, board: true });
        expect(byId('seeded-result-recording').textContent!.trim()).toBe(
            enInstant('dungeon.seeded.record.recorded', { floor: 47, time: '38:40' }),
        );
        const board = byId('seeded-result-board');
        expect(board.hasAttribute('libgamebtn')).toBe(true);
        board.click();
        expect(open).toHaveBeenCalledWith(SeededBoardDialogComponent, { data: { mode: 'daily' } });
    });
});
