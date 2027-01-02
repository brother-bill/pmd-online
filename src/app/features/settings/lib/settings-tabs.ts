/*
 * Settings' tabs (owner 2026-12-06, Discord pass dec7: "organize the
 * settings menu options into tabs (Video, Audio, etc.); easier to navigate
 * than scrolling one long list"). No Angular in here, so the order, the
 * labels and the breakpoint are testable on their own.
 */

/** One Settings tab, in the order the strip shows them. */
export const SETTINGS_TABS = ['account', 'video', 'audio', 'interface', 'controls', 'story', 'help'] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number];

/**
 * Each tab's name. The five that name a section the dialog already had
 * reuse that section's heading, so the tab and the heading under it can
 * never disagree. Literal keys, for `i18n-keys.spec.ts`.
 */
export const SETTINGS_TAB_LABEL_KEYS: Readonly<Record<SettingsTab, string>> = {
    account: 'story.settings.account.title',
    video: 'story.settings.video.title',
    audio: 'story.settings.audio.title',
    interface: 'story.settings.interface.title',
    controls: 'story.settings.controls.title',
    story: 'story.settings.storyNames.title',
    help: 'story.settings.tabs.help',
};

export function isSettingsTab(value: unknown): value is SettingsTab {
    return typeof value === 'string' && (SETTINGS_TABS as readonly string[]).includes(value);
}

/** Rail beside the panel, or a strip over it. */
export type SettingsLayout = 'wide' | 'narrow';

/**
 * The rail needs the dialog's width (the frame asks for 560 px and a phone
 * held upright caps it near 360) and enough height for the tabs stacked,
 * which a phone held sideways (~390 px tall) does not have. Below either,
 * the tabs are one sideways-scrolling strip over the panel.
 *
 * `frameWidth` is the frame's own `clientWidth`; `viewportHeight` the
 * window's `innerHeight`, both CSS px.
 */
export function settingsLayoutFor(frameWidth: number, viewportHeight: number): SettingsLayout {
    return frameWidth >= 480 && viewportHeight >= 520 ? 'wide' : 'narrow';
}
