import type { DialogService } from '../../../core/services/dialog/dialog.service';
import type { DebugToolsService } from './debug-tools.service';

/**
 * Open Dev tools → Music → Music page (owner R19), or refuse.
 *
 * The gate is asked here and again after the chunk lands. The dialog is a
 * dynamic import: it carries the owner's whole listening pass
 * (`music-vibes.data.json`) and the usage index over every scene table,
 * which no player needs (`music-page-chunk.spec.ts`).
 *
 * Resolves whether it opened.
 */
export async function openMusicPage(
    dialogs: DialogService,
    tools: Pick<DebugToolsService, 'canUseDevTools'>,
): Promise<boolean> {
    if (!tools.canUseDevTools()) return false;
    const { MusicPageDialogComponent } = await import('../ui/dialog/music-page-dialog/music-page-dialog.component');
    // The chunk took a moment: an admin who signed out meanwhile is a player.
    if (!tools.canUseDevTools()) return false;
    dialogs.open(MusicPageDialogComponent);
    return true;
}
