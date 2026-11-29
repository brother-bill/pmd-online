import { describe, expect, it, vi } from 'vitest';
import type { DialogService } from '../../../core/services/dialog/dialog.service';
import { openMusicPage } from './open-music-page';
import { MusicPageDialogComponent } from '../ui/dialog/music-page-dialog/music-page-dialog.component';

/** The hub's Music button and the asset map's Music tab open the page through here. */
describe('openMusicPage', () => {
    const dialogs = () => ({ open: vi.fn() });

    it('refuses a player: nothing opens', async () => {
        const d = dialogs();
        await expect(openMusicPage(d as unknown as DialogService, { canUseDevTools: () => false })).resolves.toBe(false);
        expect(d.open).not.toHaveBeenCalled();
    });

    it('opens the dialog behind the gate', async () => {
        const d = dialogs();
        await expect(openMusicPage(d as unknown as DialogService, { canUseDevTools: () => true })).resolves.toBe(true);
        expect(d.open).toHaveBeenCalledWith(MusicPageDialogComponent);
    });

    it('re-asks after the chunk lands: a gate that shut meanwhile opens nothing', async () => {
        const d = dialogs();
        const answers = [true, false];
        await expect(openMusicPage(d as unknown as DialogService, { canUseDevTools: () => answers.shift() ?? false })).resolves.toBe(false);
        expect(d.open).not.toHaveBeenCalled();
    });
});
