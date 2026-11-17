import type { DialogService } from '../../../core/services/dialog/dialog.service';
import type { StoryDevPanelData } from './story-dev-panel-data';

/**
 * Open Dev tools → Story → Story browser. The dialog is a lazy chunk:
 * it carries the whole overview (every station table, persona and quest),
 * which no player needs.
 */
export async function openStoryDevPanel(dialogs: DialogService, data: StoryDevPanelData = {}): Promise<void> {
    const { StoryDevDialogComponent } = await import(
        '../ui/dialog/story-dev-dialog/story-dev-dialog.component'
    );
    dialogs.open<InstanceType<typeof StoryDevDialogComponent>, StoryDevPanelData>(StoryDevDialogComponent, { data });
}
