import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { HubWorldScene } from './hub-world.scene';
import { DISPLAY_NAME_DIALOG } from '../../../../core/dialogs/display-name.dialog';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';

/**
 * The square's name prompts, on the scene: the team's first (its one-time
 * naming, or a name other players are not shown), then the display name's,
 * one dialog a visit and each unfit name once each time the game is started.
 */
function square(options: { team?: 'first' | 'unfit' | null; display?: string | null; busy?: boolean } = {}) {
    const closed = new Subject<void>();
    const open = vi.fn((..._args: unknown[]) => ({ closed }));
    const openDialog = vi.fn((..._args: unknown[]) => ({ closed }));
    const scene = Object.assign(Object.create(HubWorldScene.prototype), {
        scene: { isActive: () => true },
        cutsceneActive: false,
        dialogBusy: false,
        dialogService: { hasOpenDialogs: () => options.busy === true, open, openDialog },
        teamNames: { promptDue: async () => options.team ?? null, current: async () => 'Team Example' },
        aliases: { unfitName: () => options.display ?? null, alias: () => ({ name: 'Brave Charizard #4821', avatar: 'Charizard' }) },
        askedDisplayName: null,
        crashReports: fakeCrashReports(),
    }) as { maybeAskTeamName(): Promise<void>; dialogBusy: boolean };
    return { scene, open, openDialog, closed, visit: () => scene.maybeAskTeamName() };
}

describe('the square asks for a new name', () => {
    it('asks nothing when every name is fine', async () => {
        const h = square();
        await h.visit();
        expect(h.open).not.toHaveBeenCalled();
        expect(h.openDialog).not.toHaveBeenCalled();
    });

    it.each(['first', 'unfit'] as const)('asks for the team name (%s), and leaves the display name for the next visit', async team => {
        const h = square({ team, display: 'Example' });
        await h.visit();
        expect(h.open).toHaveBeenCalledOnce();
        expect(h.open.mock.calls[0][1]).toEqual({ data: { mode: team, current: 'Team Example' } });
        expect(h.openDialog).not.toHaveBeenCalled();
        expect(h.scene.dialogBusy).toBe(true);
        h.closed.next();
        expect(h.scene.dialogBusy).toBe(false);
    });

    it('asks for the display name once, naming it and what others see', async () => {
        const h = square({ display: 'Example' });
        await h.visit();
        expect(h.openDialog).toHaveBeenCalledExactlyOnceWith(
            DISPLAY_NAME_DIALOG,
            { data: { current: 'Brave Charizard #4821', unfit: 'Example' } },
            { prompt: true },
        );
        h.closed.next();
        await h.visit();
        expect(h.openDialog).toHaveBeenCalledOnce();
    });

    it('waits while another dialog is open, and asks on a later visit', async () => {
        const h = square({ display: 'Example', busy: true });
        await h.visit();
        expect(h.openDialog).not.toHaveBeenCalled();
    });
});
