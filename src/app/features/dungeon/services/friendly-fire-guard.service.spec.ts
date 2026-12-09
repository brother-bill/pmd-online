import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { enTranslation } from '../../../../testing/fakes/translation';
import { DungeonRunService } from './dungeon-run.service';
import { FriendlyFireGuardService } from './friendly-fire-guard.service';

/**
 * The friendly-fire prompt asks once per dungeon run, and never with the
 * setting off (owner request 2026-12-09: Earthquake asked every time).
 * The casters' side (wheel, cards, ground menu) is in their own specs.
 */
function setup(answer = true) {
    TestBed.resetTestingModule();
    let runId = 'run-1';
    const confirm = vi.fn(async (_data: { body: string; note?: string }) => answer);
    TestBed.configureTestingModule({
        providers: [
            { provide: DialogService, useValue: { confirm } },
            { provide: DungeonRunService, useValue: { runInstanceId: () => runId } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const guard = TestBed.inject(FriendlyFireGuardService);
    const settings = TestBed.inject(UiSettingsService);
    return {
        guard,
        settings,
        confirm,
        nextRun: (id: string) => { runId = id; },
    };
}

describe('FriendlyFireGuardService', () => {
    afterEach(() => localStorage.removeItem('pmd:ui-settings'));

    it('never asks when nobody is in the blast', async () => {
        const { guard, confirm } = setup();
        expect(guard.shouldAsk(0)).toBe(false);
        await expect(guard.confirm('Earthquake', 0)).resolves.toBe(true);
        expect(confirm).not.toHaveBeenCalled();
    });

    it('asks the first time, says it will not ask again, then stops for the rest of the run', async () => {
        const { guard, confirm } = setup(true);
        expect(guard.shouldAsk(2)).toBe(true);
        await expect(guard.confirm('Earthquake', 2)).resolves.toBe(true);
        expect(confirm).toHaveBeenCalledOnce();
        expect(confirm.mock.calls[0][0].body).toMatch(/2 teammates would be caught/);
        expect(confirm.mock.calls[0][0].note).toMatch(/won't be asked again this run/);

        expect(guard.shouldAsk(1)).toBe(false);
        await expect(guard.confirm('Surf', 1)).resolves.toBe(true);
        expect(confirm).toHaveBeenCalledOnce();
    });

    it('a No answers only that cast: the next one asks again', async () => {
        const { guard, confirm } = setup(false);
        await expect(guard.confirm('Earthquake', 1)).resolves.toBe(false);
        expect(guard.shouldAsk(1)).toBe(true);
        await guard.confirm('Earthquake', 1);
        expect(confirm).toHaveBeenCalledTimes(2);
    });

    it('asks again in the next run', async () => {
        const { guard, confirm, nextRun } = setup(true);
        await guard.confirm('Earthquake', 1);
        nextRun('run-2');
        expect(guard.shouldAsk(1)).toBe(true);
        await guard.confirm('Earthquake', 1);
        expect(confirm).toHaveBeenCalledTimes(2);
    });

    it('remembers nothing without a run id, so it keeps asking', async () => {
        const { guard, confirm, nextRun } = setup(true);
        nextRun('');
        await guard.confirm('Earthquake', 1);
        expect(guard.shouldAsk(1)).toBe(true);
        expect(confirm).toHaveBeenCalledOnce();
    });

    it('with "Warn before moves that hit my team" off, never asks', async () => {
        const { guard, settings, confirm } = setup(false);
        settings.setWarnFriendlyFire(false);
        expect(guard.shouldAsk(3)).toBe(false);
        await expect(guard.confirm('Earthquake', 3)).resolves.toBe(true);
        expect(confirm).not.toHaveBeenCalled();
        settings.setWarnFriendlyFire(true);
        expect(guard.shouldAsk(3)).toBe(true);
    });
});
