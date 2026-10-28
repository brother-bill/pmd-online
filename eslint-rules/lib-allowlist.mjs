/**
 * Existing violations of the shared-lib rules, per file, COUNTED.
 * Generated on 2026-10-26 when the rules landed (lint over the whole app);
 * it only shrinks. The same day's move to ngx-ui's `libGameBtn` took it from
 * 376 raw-control sites in 53 files to the counts below.
 *
 * A file at or under its count passes; over it, every violation is reported;
 * under it, the rule reports once until the count is lowered (or the entry
 * deleted at 0), so a fix can never leave headroom for a new hand-rolled
 * control. A template's key is its virtual path (`<file>.ts/<n>_inline-template…html`).
 * Never add an entry for new code: use the lib.
 */
export const LIB_ALLOWLIST = {
    'pmd/no-raw-interactive': {
        'src/app/features/fishing-3d/lakeside-view.component.ts': {
            count: 1,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/features/home-3d/home-3d-view.component.ts': {
            count: 1,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/features/wiki/wiki-comments/wiki-comments.component.html': {
            count: 4,
            reason: 'Public wiki reader (also embedded in the Journal): native links/buttons with its own page styling; migrate to libGameBtn.',
        },
        'src/app/features/wiki/wiki-discussion/wiki-discussion.component.html': {
            count: 2,
            reason: 'Public wiki reader (also embedded in the Journal): native links/buttons with its own page styling; migrate to libGameBtn.',
        },
        'src/app/features/wiki/wiki.component.html': {
            count: 5,
            reason: 'Public wiki reader (also embedded in the Journal): native links/buttons with its own page styling; migrate to libGameBtn.',
        },
        'src/app/shared/components/dialog/audio-settings-dialog/audio-settings-dialog.component.ts': {
            count: 6,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/shared/components/dialog/audio-settings-dialog/minecraft-link-row.component.ts': {
            count: 1,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/shared/components/dialog/casino-dialog/daily-dig.component.ts': {
            count: 1,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/shared/components/dialog/dialog-dungeon-generator/dialog-dungeon-generator.component.html': {
            count: 7,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/shared/components/dialog/expedition-results-dialog/expedition-results-dialog.component.ts': {
            count: 1,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/shared/components/dialog/journal-dialog/journal-dialog.component.ts': {
            count: 1,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/shared/components/dialog/pokemon-selector-dialog/pokemon-selector-dialog.component.ts': {
            count: 9,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/shared/components/dialog/sign-in-dialog/sign-in-dialog.component.ts': {
            count: 1,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/shared/components/dialog/spar-lobby/spar-betting.component.ts': {
            count: 1,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/shared/components/dialog/storage-dialog/storage-dialog.component.ts': {
            count: 1,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/shared/components/dialog/story-text-dialog/story-text-dialog.component.ts': {
            count: 3,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/shared/components/dialog/table-dialog/board-grid.component.ts': {
            count: 1,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/shared/components/dialog/team-log-dialog/team-log-dialog.component.ts': {
            count: 2,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/shared/components/dialog/trade-dialog/trade-dialog.component.ts': {
            count: 2,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/shared/components/dialog/trade-post-dialog/trade-post-dialog.component.ts': {
            count: 1,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/shared/components/overlays/chat/chat-widget.component.ts': {
            count: 4,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/shared/components/overlays/debug-menu/debug-asset-gallery.component.ts': {
            count: 7,
            reason: 'Debug-only tooling (F3 menu / story dev); migrate when next touched.',
        },
        'src/app/shared/components/overlays/debug-menu/debug-asset-map.component.ts': {
            count: 6,
            reason: 'Debug-only tooling (F3 menu / story dev); migrate when next touched.',
        },
        'src/app/shared/components/overlays/debug-menu/debug-menu.component.ts': {
            count: 28,
            reason: 'Debug-only tooling (F3 menu / story dev); migrate when next touched.',
        },
        'src/app/shared/components/overlays/debug-menu/debug-zone-browser.component.ts': {
            count: 6,
            reason: 'Debug-only tooling (F3 menu / story dev); migrate when next touched.',
        },
        'src/app/shared/components/overlays/dungeon-hud-overlay/dungeon-ground-menu.component.ts': {
            count: 24,
            reason: 'Ground/Tab menus with their own .selected cursor (pmd-menu-panel.scss); migrate onto app-pmd-row-menu.',
        },
        'src/app/shared/components/overlays/dungeon-hud-overlay/dungeon-move-wheel.component.ts': {
            count: 1,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/shared/components/overlays/dungeon-hud-overlay/party-sidebar.component.ts': {
            count: 1,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/shared/components/overlays/emote-wheel/emote-wheel.component.ts': {
            count: 3,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/shared/components/overlays/full-view/full-view.component.ts': {
            count: 1,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/shared/components/overlays/home-editor/home-editor.component.ts': {
            count: 5,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/shared/components/overlays/hub-menu/hub-menu.component.ts': {
            count: 1,
            reason: 'Rows are libGameBtn (2026-10-28); left is the aria-hidden pointer backdrop\'s (click) close, which Escape / B mirror. Goes with the ground menu\'s backdrop.',
        },
        'src/app/shared/components/overlays/restaurant/day-card/restaurant-day-badge.component.ts': {
            count: 1,
            reason: 'Café overlays with custom-styled controls; migrate to libGameBtn (card/primary) when the café is next touched.',
        },
        'src/app/shared/components/overlays/restaurant/planning/restaurant-planning.component.ts': {
            count: 6,
            reason: 'Café overlays with custom-styled controls; migrate to libGameBtn (card/primary) when the café is next touched.',
        },
        'src/app/shared/components/overlays/rhythm/rhythm-overlay.component.ts': {
            count: 1,
            reason: 'Rhythm overlay controls with custom styling; migrate to libGameBtn.',
        },
        'src/app/shared/components/overlays/touch-controls/touch-controls.component.ts': {
            count: 5,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/shared/components/overlays/world-map/world-map-overlay.component.ts': {
            count: 1,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/shared/components/restaurant-lobby/restaurant-lobby-dialog.component.ts': {
            count: 5,
            reason: 'Café overlays with custom-styled controls; migrate to libGameBtn (card/primary) when the café is next touched.',
        },
    },
    'pmd/no-component-interaction-styles': {
        'src/app/features/fishing-3d/lakeside-view.component.ts': {
            count: 3,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/features/home-3d/home-3d-view.component.ts': {
            count: 2,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/features/wiki/wiki-comments/wiki-comments.component.scss': {
            count: 1,
            reason: 'Public wiki reader (also embedded in the Journal): native links/buttons with its own page styling; migrate to libGameBtn.',
        },
        'src/app/features/wiki/wiki-discussion/wiki-discussion.component.scss': {
            count: 3,
            reason: 'Public wiki reader (also embedded in the Journal): native links/buttons with its own page styling; migrate to libGameBtn.',
        },
        'src/app/features/wiki/wiki.component.scss': {
            count: 2,
            reason: 'Public wiki reader (also embedded in the Journal): native links/buttons with its own page styling; migrate to libGameBtn.',
        },
        'src/app/shared/components/dialog/dialog-dungeon-generator/dialog-dungeon-generator.component.scss': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/dungeon-select-dialog/dungeon-select-dialog.component.ts': {
            count: 4,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/home-residents-dialog/home-residents-dialog.component.ts': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component.ts': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/map-browser-dialog/map-browser-dialog.component.ts': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/partner-select-dialog/partner-select-dialog.component.ts': {
            count: 2,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/pokemon-selector-dialog/pokemon-selector-dialog.component.ts': {
            count: 8,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/rescue-reward-dialog/rescue-reward-dialog.component.ts': {
            count: 2,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/storage-dialog/storage-dialog.component.ts': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/storage-dialog/travelling-pokemon-pane.component.ts': {
            count: 2,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/story-dev-dialog/story-dev-dialog.component.scss': {
            count: 1,
            reason: 'Debug-only tooling (F3 menu / story dev); migrate when next touched.',
        },
        'src/app/shared/components/dialog/team-management-dialog/team-management-dialog.component.ts': {
            count: 2,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/trade-dialog/trade-dialog.component.ts': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/trade-post-dialog/trade-post-dialog.component.ts': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/wardrobe-dialog/wardrobe-dialog.component.ts': {
            count: 2,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/world-roster/world-roster-dialog.component.ts': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/overlays/chat/chat-keyboard.component.ts': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/overlays/debug-menu/debug-asset-gallery.component.ts': {
            count: 1,
            reason: 'Debug-only tooling (F3 menu / story dev); migrate when next touched.',
        },
        'src/app/shared/components/overlays/debug-menu/debug-menu.component.ts': {
            count: 2,
            reason: 'Debug-only tooling (F3 menu / story dev); migrate when next touched.',
        },
        'src/app/shared/components/overlays/debug-menu/debug-zone-browser.component.ts': {
            count: 1,
            reason: 'Debug-only tooling (F3 menu / story dev); migrate when next touched.',
        },
        'src/app/shared/components/overlays/dungeon-hud-overlay/dungeon-ground-menu.component.ts': {
            count: 2,
            reason: 'Ground/Tab menus with their own .selected cursor (pmd-menu-panel.scss); migrate onto app-pmd-row-menu.',
        },
        'src/app/shared/components/overlays/home-editor/home-editor.component.ts': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/overlays/pmd-menu-panel.scss': {
            count: 1,
            reason: 'Ground/Tab menus with their own .selected cursor (pmd-menu-panel.scss); migrate onto app-pmd-row-menu.',
        },
        'src/app/shared/components/overlays/restaurant/planning/restaurant-planning.component.ts': {
            count: 1,
            reason: 'Café overlays with custom-styled controls; migrate to libGameBtn (card/primary) when the café is next touched.',
        },
        'src/app/shared/components/restaurant-lobby/restaurant-lobby-dialog.component.ts': {
            count: 1,
            reason: 'Café overlays with custom-styled controls; migrate to libGameBtn (card/primary) when the café is next touched.',
        },
    },
};

/** `{ [path]: count }` for one rule, the shape the rule's option takes. */
export function allowance(rule) {
    return Object.fromEntries(Object.entries(LIB_ALLOWLIST[rule] ?? {}).map(([path, e]) => [path, e.count]));
}
