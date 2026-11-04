import type { DialogService } from '../dialog/dialog.service';

/** Which tab the story browser opens on. */
export type StoryDevTab = 'overview' | 'story' | 'script' | 'dialogs' | 'flags' | 'coverage';

/** What the story browser is opened with: a tab, and a line to show (a refusal from the last action). */
export interface StoryDevPanelData {
    tab?: StoryDevTab;
    status?: string;
}

/**
 * Open Settings → Developer → Story browser. The dialog is a lazy chunk:
 * it carries the whole overview (every station table, persona and quest),
 * which no player needs.
 */
export async function openStoryDevPanel(dialogs: DialogService, data: StoryDevPanelData = {}): Promise<void> {
    const { StoryDevDialogComponent } = await import(
        '../../../shared/components/dialog/story-dev-dialog/story-dev-dialog.component'
    );
    dialogs.open<InstanceType<typeof StoryDevDialogComponent>, StoryDevPanelData>(StoryDevDialogComponent, { data });
}
