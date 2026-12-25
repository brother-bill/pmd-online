import type { DialogService } from '../../../core/services/dialog/dialog.service';
import type { DebugToolsService } from './debug-tools.service';

/**
 * Open the furnished rooms (Dev tools → Previews), or refuse. As the model
 * viewer's: the gate is asked here and again by the dialog, the dialog is a
 * dynamic import, and its three.js stage a second one.
 *
 * Resolves whether it opened.
 */
export async function openPackRoom(dialogs: DialogService, tools: Pick<DebugToolsService, 'canUseDevTools'>): Promise<boolean> {
    if (!tools.canUseDevTools()) return false;
    const { PackRoomDialogComponent } = await import('../../home/ui/dialog/pack-room-dialog/pack-room-dialog.component');
    if (!tools.canUseDevTools()) return false;
    dialogs.open(PackRoomDialogComponent, {
        closePredicate: (_result, _config, instance) => !(instance instanceof PackRoomDialogComponent) || instance.mayClose(),
    });
    return true;
}

/** Open the pack as Sudowoodo's Wares would sell it (Dev tools → Previews → Rooms), or refuse, by the same gate. */
export async function openWaresPreview(dialogs: DialogService, tools: Pick<DebugToolsService, 'canUseDevTools'>): Promise<boolean> {
    if (!tools.canUseDevTools()) return false;
    const { WARES_SHOP_DIALOG, WaresShopDialogComponent } = await import('../../town/ui/dialog/wares-shop-dialog/wares-shop-dialog.component');
    if (!tools.canUseDevTools()) return false;
    dialogs.open(WaresShopDialogComponent, WARES_SHOP_DIALOG);
    return true;
}
