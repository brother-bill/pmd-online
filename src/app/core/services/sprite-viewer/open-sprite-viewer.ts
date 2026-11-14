import type { DialogService } from '../dialog/dialog.service';
import type { DebugToolsService } from '../debug-tools/debug-tools.service';

/**
 * Open the sprite viewer (F3 menu, Settings → Developer), or refuse.
 *
 * The gate is asked here and again by the dialog itself, which renders a
 * locked notice and boots nothing for a player who reaches it some other way.
 * The dialog is a dynamic import: its species list and the Phaser stage
 * behind it stay out of the boot closure (`scripts/boot-js.mjs`).
 *
 * Resolves whether it opened.
 */
export async function openSpriteViewer(
    dialogs: DialogService,
    tools: Pick<DebugToolsService, 'canUseSpriteViewer'>,
): Promise<boolean> {
    if (!tools.canUseSpriteViewer()) return false;
    const { SpriteViewerDialogComponent } = await import(
        '../../../shared/components/dialog/sprite-viewer-dialog/sprite-viewer-dialog.component'
    );
    // The chunk took a moment: an admin who signed out meanwhile is a player.
    if (!tools.canUseSpriteViewer()) return false;
    dialogs.open(SpriteViewerDialogComponent);
    return true;
}
