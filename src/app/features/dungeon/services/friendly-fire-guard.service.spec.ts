import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type {
    FriendlyFireWarningAnswer,
    FriendlyFireWarningData,
} from '../ui/dialog/friendly-fire-dialog/friendly-fire-dialog.component';
import { DungeonRunService } from './dungeon-run.service';
import { FRIENDLY_FIRE_SNOOZE_KEY, FriendlyFireGuardService } from './friendly-fire-guard.service';

/**
 * The friendly-fire prompt asks once per dungeon run, and never with the
 * setting off (owner request 2026-12-09: Earthquake asked every time).
 * Its "Don't ask again for 24 hours" box keeps it away for a day on this
 * device, across runs (owner 2026-12-10). The casters' side (wheel, cards,
 * ground menu) is in their own specs; the dialog's is in its own.
 */
const DAY = 24 * 60 * 60 * 1000;
const T = Date.UTC(2026, 11, 10, 9, 11);

function setup(answer: FriendlyFireWarningAnswer = { go: true, snooze: false }) {
    TestBed.resetTestingModule();
    let runId = 'run-1';
    // undefined: the dialog closed with no answer.
    let next: FriendlyFireWarningAnswer | undefined = answer;
    const open = vi.fn(
        (_component: unknown, _config: { data: FriendlyFireWarningData; role?: string; disableClose?: boolean }) => ({
            closed: of(next),
        }),
    );
    TestBed.configureTestingModule({
        providers: [
            { provide: DialogService, useValue: { open } },
            { provide: DungeonRunService, useValue: { runInstanceId: () => runId } },
        ],
    });
    const guard = TestBed.inject(FriendlyFireGuardService);
    const settings = TestBed.inject(UiSettingsService);
    return {
        guard,
        settings,
        open,
        nextRun: (id: string) => {
            runId = id;
        },
        answerNext: (a: FriendlyFireWarningAnswer | undefined) => {
            next = a;
        },
    };
}

describe('FriendlyFireGuardService', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(T);
    });
    afterEach(() => {
        vi.useRealTimers();
        localStorage.removeItem('pmd:ui-settings');
    });

    it('never asks when nobody is in the blast', async () => {
        const { guard, open } = setup();
        expect(guard.shouldAsk(0)).toBe(false);
        await expect(guard.confirm('Earthquake', 0)).resolves.toBe(true);
        expect(open).not.toHaveBeenCalled();
    });

    it('asks the first time with the move and the count, then stops for the rest of the run', async () => {
        const { guard, open } = setup({ go: true, snooze: false });
        expect(guard.shouldAsk(2)).toBe(true);
        await expect(guard.confirm('Earthquake', 2)).resolves.toBe(true);
        expect(open).toHaveBeenCalledOnce();
        const config = open.mock.calls[0][1];
        expect(config.data).toEqual({ move: 'Earthquake', alliesInBlast: 2 });
        // A question only its buttons answer, as the confirm it replaced.
        expect(config.role).toBe('alertdialog');
        expect(config.disableClose).toBe(true);

        expect(guard.shouldAsk(1)).toBe(false);
        await expect(guard.confirm('Surf', 1)).resolves.toBe(true);
        expect(open).toHaveBeenCalledOnce();
    });

    it('a No answers only that cast: the next one asks again', async () => {
        const { guard, open } = setup({ go: false, snooze: false });
        await expect(guard.confirm('Earthquake', 1)).resolves.toBe(false);
        expect(guard.shouldAsk(1)).toBe(true);
        await guard.confirm('Earthquake', 1);
        expect(open).toHaveBeenCalledTimes(2);
    });

    it('a dialog closed with no answer is a No', async () => {
        const { guard, answerNext } = setup();
        answerNext(undefined);
        await expect(guard.confirm('Earthquake', 1)).resolves.toBe(false);
        expect(guard.shouldAsk(1)).toBe(true);
    });

    it('asks again in the next run', async () => {
        const { guard, open, nextRun } = setup({ go: true, snooze: false });
        await guard.confirm('Earthquake', 1);
        nextRun('run-2');
        expect(guard.shouldAsk(1)).toBe(true);
        await guard.confirm('Earthquake', 1);
        expect(open).toHaveBeenCalledTimes(2);
    });

    it('remembers nothing without a run id, so it keeps asking', async () => {
        const { guard, open, nextRun } = setup({ go: true, snooze: false });
        nextRun('');
        await guard.confirm('Earthquake', 1);
        expect(guard.shouldAsk(1)).toBe(true);
        expect(open).toHaveBeenCalledOnce();
    });

    it('with "Warn before moves that hit my team" off, never asks', async () => {
        const { guard, settings, open } = setup({ go: false, snooze: false });
        settings.setWarnFriendlyFire(false);
        expect(guard.shouldAsk(3)).toBe(false);
        await expect(guard.confirm('Earthquake', 3)).resolves.toBe(true);
        expect(open).not.toHaveBeenCalled();
        settings.setWarnFriendlyFire(true);
        expect(guard.shouldAsk(3)).toBe(true);
    });

    describe('"Don\'t ask again for 24 hours" (owner 2026-12-10)', () => {
        it('snoozes for a day, the same length as the carried-Poké warning', () => {
            expect(BALANCE.friendlyFireSnoozeMs).toBe(DAY);
            expect(BALANCE.friendlyFireSnoozeMs).toBe(BALANCE.dungeonMoneyWarnSnoozeMs);
        });

        it('a ticked Yes stays quiet across runs until exactly 24 hours have passed', async () => {
            const { guard, open, nextRun } = setup({ go: true, snooze: true });
            await expect(guard.confirm('Earthquake', 1)).resolves.toBe(true);
            expect(localStorage.getItem(FRIENDLY_FIRE_SNOOZE_KEY)).toBe(String(T + DAY));

            nextRun('run-2');
            expect(guard.shouldAsk(1)).toBe(false);
            await expect(guard.confirm('Earthquake', 1)).resolves.toBe(true);
            vi.setSystemTime(T + DAY - 1);
            nextRun('run-3');
            expect(guard.shouldAsk(1)).toBe(false);
            expect(open).toHaveBeenCalledOnce();

            vi.setSystemTime(T + DAY);
            expect(guard.shouldAsk(1)).toBe(true);
        });

        it('is honored with Cancel too: that cast is called off, and the next one casts without asking', async () => {
            const { guard, open, answerNext } = setup({ go: false, snooze: true });
            await expect(guard.confirm('Earthquake', 1)).resolves.toBe(false);
            answerNext({ go: false, snooze: false });
            expect(guard.shouldAsk(1)).toBe(false);
            await expect(guard.confirm('Earthquake', 1)).resolves.toBe(true);
            expect(open).toHaveBeenCalledOnce();
        });

        it('left unticked, stamps nothing', async () => {
            const { guard } = setup({ go: true, snooze: false });
            await guard.confirm('Earthquake', 1);
            expect(localStorage.getItem(FRIENDLY_FIRE_SNOOZE_KEY)).toBeNull();
        });

        it('a stamp further off than a day (a clock set back) does not silence it for good', () => {
            const { guard } = setup();
            localStorage.setItem(FRIENDLY_FIRE_SNOOZE_KEY, String(T + 3 * DAY));
            expect(guard.shouldAsk(1)).toBe(true);
        });

        it('the setting still wins once the snooze runs out', async () => {
            const { guard, settings } = setup({ go: true, snooze: true });
            await guard.confirm('Earthquake', 1);
            settings.setWarnFriendlyFire(false);
            vi.setSystemTime(T + 2 * DAY);
            expect(guard.shouldAsk(1)).toBe(false);
        });
    });
});
