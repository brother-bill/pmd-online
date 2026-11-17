/** Which tab the story browser opens on. */
export type StoryDevTab = 'overview' | 'story' | 'script' | 'dialogs' | 'flags' | 'coverage';

/** What the story browser is opened with: a tab, and a line to show (a refusal from the last action). */
export interface StoryDevPanelData {
    tab?: StoryDevTab;
    status?: string;
}
