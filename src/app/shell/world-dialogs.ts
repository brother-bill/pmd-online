/**
 * The dialogs only a scene opens by key: the town's counters and boards, and
 * the credits roll at the end of Pecharunt's story.
 *
 * `app.config.ts` used to provide them, and an import there is on the
 * start-up path, so the title screen waited for the shop, the storage, the
 * bulletin board and the credits' name list (~360 KB on 2026-12-23,
 * `scripts/boot-js.mjs`). Importing this module registers them instead, and
 * the scene chunks import it (`world-scenes.ts` statically, the regions and
 * the dungeon through `withDialogs` in `game-scenes.ts`). A scene cannot run
 * before its chunk is in, so the dialogs are there before anything can open
 * one: `openDialog` stays synchronous and nothing is fetched at a counter.
 *
 * A dialog the menus, the HUD or any other start-up code opens is not for
 * this list: it keeps its `provideXDialog()` in `app.config.ts`.
 * `world-dialogs.spec.ts` holds both halves.
 */
import { registerDialog } from '../core/services/dialog/dialog-key';
import { CreditsRollDialogComponent } from '../features/story/ui/dialog/credits-roll-dialog/credits-roll-dialog.component';
import { DisplayNameDialogComponent } from '../features/settings/ui/dialog/display-name-dialog/display-name-dialog.component';
import { BulletinBoardDialogComponent } from '../features/town/ui/dialog/bulletin-board-dialog/bulletin-board-dialog.component';
import { CraftingDialogComponent } from '../features/town/ui/dialog/crafting-dialog/crafting-dialog.component';
import { FriendAreasDialogComponent } from '../features/town/ui/dialog/friend-areas-dialog/friend-areas-dialog.component';
import { GuildRollDialogComponent } from '../features/town/ui/dialog/guild-roll-dialog/guild-roll-dialog.component';
import { KecleonShopDialogComponent } from '../features/town/ui/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component';
import { StorageDialogComponent } from '../features/town/ui/dialog/storage-dialog/storage-dialog.component';
import { TableDialogComponent } from '../features/town/ui/dialog/table-dialog/table-dialog.component';
import { WaresMenuDialogComponent } from '../features/town/ui/dialog/wares-shop-dialog/wares-menu-dialog.component';

registerDialog(StorageDialogComponent);
registerDialog(TableDialogComponent);
registerDialog(CraftingDialogComponent);
registerDialog(FriendAreasDialogComponent);
registerDialog(KecleonShopDialogComponent);
registerDialog(WaresMenuDialogComponent);
registerDialog(BulletinBoardDialogComponent);
registerDialog(CreditsRollDialogComponent);
registerDialog(GuildRollDialogComponent);
// Settings opens it too, with the component itself; the key is the square's.
registerDialog(DisplayNameDialogComponent);
