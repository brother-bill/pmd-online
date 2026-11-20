import type { DialogService } from '../../../core/services/dialog/dialog.service';
import type { ModelViewerDialogData } from '../lib/model-viewer/model-viewer';
import type { DebugToolsService } from './debug-tools.service';

/**
 * Open the model viewer (Dev tools → Home and garden), or refuse.
 *
 * The gate is asked here and again by the dialog itself, which renders a
 * locked notice and builds no stage for anyone who reaches it some other
 * way. The dialog is a dynamic import, and the three.js stage behind it is
 * a second one the dialog makes only when a row is chosen
 * (`model-viewer-chunk.spec.ts`).
 *
 * Resolves whether it opened.
 */
export async function openModelViewer(
    dialogs: DialogService,
    tools: Pick<DebugToolsService, 'canUseDevTools'>,
    data: ModelViewerDialogData = {},
): Promise<boolean> {
    if (!tools.canUseDevTools()) return false;
    const { ModelViewerDialogComponent } = await import(
        '../ui/dialog/model-viewer-dialog/model-viewer-dialog.component'
    );
    // The chunk took a moment: an admin who signed out meanwhile is a player.
    if (!tools.canUseDevTools()) return false;
    dialogs.open<unknown, ModelViewerDialogData>(ModelViewerDialogComponent, { data });
    return true;
}
