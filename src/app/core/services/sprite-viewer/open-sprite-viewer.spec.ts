import { describe, expect, it, vi } from 'vitest';
import type { DialogService } from '../dialog/dialog.service';
import { openSpriteViewer } from './open-sprite-viewer';
import { SpriteViewerDialogComponent } from '../../../shared/components/dialog/sprite-viewer-dialog/sprite-viewer-dialog.component';

/**
 * The F3 button and the Settings row both open the viewer through here, so
 * this is where a closed gate stops it before any dialog (or chunk) exists.
 */
describe('openSpriteViewer', () => {
    const dialogs = () => ({ open: vi.fn() });

    it('refuses a player: nothing opens', async () => {
        const d = dialogs();
        await expect(openSpriteViewer(d as unknown as DialogService, { canUseSpriteViewer: () => false })).resolves.toBe(false);
        expect(d.open).not.toHaveBeenCalled();
    });

    it('opens the dialog behind the gate', async () => {
        const d = dialogs();
        await expect(openSpriteViewer(d as unknown as DialogService, { canUseSpriteViewer: () => true })).resolves.toBe(true);
        expect(d.open).toHaveBeenCalledWith(SpriteViewerDialogComponent);
    });

    it('re-asks after the chunk lands: a gate that shut meanwhile opens nothing', async () => {
        const d = dialogs();
        const answers = [true, false];
        await expect(
            openSpriteViewer(d as unknown as DialogService, { canUseSpriteViewer: () => answers.shift() ?? false }),
        ).resolves.toBe(false);
        expect(d.open).not.toHaveBeenCalled();
    });
});
