import type { DialogService } from '../../../core/services/dialog/dialog.service';
import type { DebugToolsService } from './debug-tools.service';

/**
 * Open the cosmetics preview (Dev tools → Pokémon), or refuse.
 *
 * The gate is asked here and again by the dialog, which renders a locked
 * notice and boots nothing for a player who reaches it some other way. The
 * dialog is a dynamic import: its Phaser stage and the species list stay out
 * of the boot closure (`scripts/boot-js.mjs`), and nothing of it is fetched
 * until a developer opens it.
 *
 * Resolves whether it opened.
 */
export async function openCosmeticsPreview(
    dialogs: DialogService,
    tools: Pick<DebugToolsService, 'canUseDevTools'>,
): Promise<boolean> {
    if (!tools.canUseDevTools()) return false;
    const { CosmeticsPreviewDialogComponent } = await import(
        '../ui/dialog/cosmetics-preview-dialog/cosmetics-preview-dialog.component'
    );
    // The chunk took a moment: an admin who signed out meanwhile is a player.
    if (!tools.canUseDevTools()) return false;
    dialogs.open(CosmeticsPreviewDialogComponent);
    return true;
}
