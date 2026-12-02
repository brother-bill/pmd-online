import { describe, expect, it, vi } from 'vitest';
import type { DialogService } from '../../../core/services/dialog/dialog.service';
import { openCosmeticsPreview } from './open-cosmetics-preview';
import { CosmeticsPreviewDialogComponent } from '../ui/dialog/cosmetics-preview-dialog/cosmetics-preview-dialog.component';

/** The hub's Cosmetics preview button opens the page through here. */
describe('openCosmeticsPreview', () => {
    const dialogs = () => ({ open: vi.fn() });

    it('refuses a player: nothing opens', async () => {
        const d = dialogs();
        await expect(openCosmeticsPreview(d as unknown as DialogService, { canUseDevTools: () => false })).resolves.toBe(false);
        expect(d.open).not.toHaveBeenCalled();
    });

    it('opens the dialog behind the gate', async () => {
        const d = dialogs();
        await expect(openCosmeticsPreview(d as unknown as DialogService, { canUseDevTools: () => true })).resolves.toBe(true);
        expect(d.open).toHaveBeenCalledWith(CosmeticsPreviewDialogComponent);
    });

    it('re-asks after the chunk lands: a gate that shut meanwhile opens nothing', async () => {
        const d = dialogs();
        const answers = [true, false];
        await expect(
            openCosmeticsPreview(d as unknown as DialogService, { canUseDevTools: () => answers.shift() ?? false }),
        ).resolves.toBe(false);
        expect(d.open).not.toHaveBeenCalled();
    });
});
