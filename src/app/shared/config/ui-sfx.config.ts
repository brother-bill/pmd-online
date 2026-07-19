/**
 * THE canonical UI blip volumes. Menus, dialogs, and the story text
 * crawl all mix at these levels — a new component must reference this
 * table, never restate the number (0.33 used to be pasted across six
 * files, drifting was only a typo away).
 */
export const UI_SFX_VOLUME = {
    /** Selection/navigation blip (menuSelect) in menus and dialog roving nav. */
    menuNav: 0.33,
    /** Per-character text-crawl speak blip. */
    textSpeak: 0.17,
    /** Choice-pick confirmation blip. */
    textConfirm: 0.25,
} as const;
