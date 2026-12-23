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
        'src/app/features/fishing/view-3d/lakeside-view.component.ts': {
            count: 1,
            reason: 'The lake canvas\'s tabindex="0": the scene takes focus so the strike keys reach it and a screen reader lands on its name. Every button is libGameBtn.',
        },
        'src/app/features/home/view-3d/home/home-3d-view.component.ts': {
            count: 1,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/features/wiki/wiki.component.html': {
            count: 1,
            reason: 'Public wiki reader (also embedded in the Journal): native links/buttons with its own page styling; migrate to libGameBtn.',
        },
        'src/app/features/town/ui/dialog/casino-dialog/daily-dig.component.ts': {
            count: 1,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/features/dungeon/ui/dialog/dialog-dungeon-generator/dialog-dungeon-generator.component.html': {
            count: 7,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/features/dungeon/ui/dialog/expedition-results-dialog/expedition-results-dialog.component.ts': {
            count: 1,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/shared/components/dialog/sign-in-dialog/sign-in-dialog.component.ts': {
            count: 1,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/features/town/ui/dialog/storage-dialog/storage-dialog.component.ts': {
            count: 1,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/features/story/ui/dialog/story-text-dialog/story-text-dialog.component.ts': {
            count: 3,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/features/town/ui/dialog/table-dialog/board-grid.component.ts': {
            count: 1,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/features/story/ui/dialog/team-log-dialog/team-log-dialog.component.ts': {
            count: 1,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/features/multiplayer/ui/chat/chat-widget.component.ts': {
            count: 2,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/features/dev-tools/ui/debug-menu/debug-asset-gallery.component.ts': {
            count: 7,
            reason: 'Debug-only tooling (F3 menu / story dev); migrate when next touched.',
        },
        'src/app/features/dev-tools/ui/debug-menu/debug-zone-browser.component.ts': {
            count: 6,
            reason: 'Debug-only tooling (F3 menu / story dev); migrate when next touched.',
        },
        'src/app/features/dungeon/ui/hud/dungeon-ground-menu.component.ts': {
            count: 1,
            reason: 'Rows are lib-game-menu, the bag\'s libGameBtn (2026-11-01); left is the aria-hidden pointer backdrop\'s (click) close, which Escape / B mirror. Goes with the hub menu\'s backdrop.',
        },
        'src/app/features/multiplayer/ui/emote-wheel/emote-wheel.component.ts': {
            count: 3,
            reason: 'Hand-made controls ((click)/tabindex on a non-control, e.g. a backdrop or a key-capture panel) plus raw buttons; migrate to lib controls.',
        },
        'src/app/features/town/ui/hub-menu/hub-menu.component.ts': {
            count: 1,
            reason: 'Rows are libGameBtn (2026-10-28); left is the aria-hidden pointer backdrop\'s (click) close, which Escape / B mirror. Goes with the ground menu\'s backdrop.',
        },
        'src/app/features/dungeon/ui/touch-controls/touch-controls.component.ts': {
            count: 5,
            reason: 'Raw buttons with component styling (not the shared button class, so not mechanically migrated); move to libGameBtn / a cursor-list row.',
        },
        'src/app/features/restaurant/ui/restaurant-lobby/restaurant-lobby-dialog.component.ts': {
            count: 5,
            reason: 'Café overlays with custom-styled controls; migrate to libGameBtn (card/primary) when the café is next touched.',
        },
    },
    'pmd/no-component-interaction-styles': {
        'src/app/features/fishing/view-3d/lakeside-view.component.ts': {
            count: 1,
            reason: 'canvas.lake-canvas:focus only: the canvas takes focus (the strike keys, the scene\'s name for a screen reader) and the global game-focus-ring never draws on a canvas. The reel button\'s held look is ngx-ui\'s aria-pressed (2026-11-20).',
        },
        'src/app/features/home/view-3d/home/home-3d-view.component.ts': {
            count: 2,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/features/wiki/wiki.component.scss': {
            count: 2,
            reason: 'Public wiki reader (also embedded in the Journal): native links/buttons with its own page styling; migrate to libGameBtn.',
        },
        'src/app/features/dungeon/ui/dialog/dialog-dungeon-generator/dialog-dungeon-generator.component.scss': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/features/home/ui/dialog/home-residents-dialog/home-residents-dialog.component.ts': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/features/story/ui/dialog/partner-select-dialog/partner-select-dialog.component.ts': {
            count: 2,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/features/dungeon/ui/dialog/rescue-reward-dialog/rescue-reward-dialog.component.ts': {
            count: 2,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/features/dungeon/ui/dialog/team-management-dialog/travelling-pokemon-pane.component.ts': {
            count: 2,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/features/dev-tools/ui/dialog/story-dev-dialog/story-dev-dialog.component.scss': {
            count: 1,
            reason: 'Debug-only tooling (F3 menu / story dev); migrate when next touched.',
        },
        'src/app/features/dungeon/ui/dialog/team-management-dialog/team-management-dialog.component.ts': {
            count: 2,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/dialog/wardrobe-dialog/wardrobe-dialog.component.ts': {
            count: 2,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/features/multiplayer/ui/dialog/world-roster/world-roster-dialog.component.ts': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/features/multiplayer/ui/chat/chat-keyboard.component.ts': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/features/dev-tools/ui/debug-menu/debug-asset-gallery.component.ts': {
            count: 1,
            reason: 'Debug-only tooling (F3 menu / story dev); migrate when next touched.',
        },
        'src/app/features/dev-tools/ui/debug-menu/debug-zone-browser.component.ts': {
            count: 1,
            reason: 'Debug-only tooling (F3 menu / story dev); migrate when next touched.',
        },
        'src/app/features/home/ui/home-editor/bag/home-editor-bag.component.ts': {
            count: 1,
            reason: 'Component-scoped focus/hover/selected styling; move the state onto the lib control (libGameBtn + aria-pressed, cursor-list row) and delete the rule.',
        },
        'src/app/shared/components/overlays/pmd-menu-panel.scss': {
            count: 1,
            reason: 'The town Tab menu\'s rows and the ground menu\'s bag rows still draw their own .selected cursor; the ground menu\'s list pages moved onto lib-game-menu (2026-11-01). Goes when the hub menu does.',
        },
        'src/app/features/restaurant/ui/restaurant-lobby/restaurant-lobby-dialog.component.ts': {
            count: 1,
            reason: 'Café overlays with custom-styled controls; migrate to libGameBtn (card/primary) when the café is next touched.',
        },
    },
    'pmd/no-private-scale': {
        'src/app/features/colosseum/ui/colosseum-3d-host.component.ts': {
            count: 2,
            reason: 'Not in a dialog pane: a full-screen layer over the canvas, which sets the scale its content is authored for (2026-12-21, when the rule landed).',
        },
        'src/app/features/dev-tools/ui/debug-menu/debug-asset-gallery.component.ts': {
            count: 1,
            reason: 'Dev tools hub tab, outside any pane: undoes the shared parts\' pane arithmetic there.',
        },
        'src/app/features/home/ui/home-3d/home-3d-walk-host.component.ts': {
            count: 2,
            reason: 'Not in a dialog pane: a full-screen layer over the canvas, which sets the scale its content is authored for (2026-12-21, when the rule landed).',
        },
        'src/app/features/home/ui/home-editor/bag/home-editor-bag.component.ts': {
            count: 1,
            reason: 'The docked editor\'s bag sets its own target size inside the editor\'s zoom; read the token once the editor drops that zoom.',
        },
        'src/app/features/home/ui/home-editor/home-editor.component.ts': {
            count: 3,
            reason: 'The docked editor undoes the HUD\'s zoom over the canvas and re-applies the model by hand; goes when it becomes a full view.',
        },
        'src/app/features/town/ui/hub-menu/hub-menu.component.ts': {
            count: 2,
            reason: 'Not in a dialog pane: a full-screen layer over the canvas, which sets the scale its content is authored for (2026-12-21, when the rule landed).',
        },
        'src/app/features/town/ui/player-card/player-card.component.ts': {
            count: 1,
            reason: 'Not in a dialog pane: a full-screen layer over the canvas, which sets the scale its content is authored for (2026-12-21, when the rule landed).',
        },
        'src/app/features/wiki/ui/dialog/journal-dialog/journal-dialog.component.ts': {
            count: 1,
            reason: 'Embeds the public wiki reader, which is written for a page and not for a pane.',
        },
        'src/app/shared/components/menu/menu-overlay/menu-overlay.component.scss': {
            count: 1,
            reason: 'Not in a dialog pane: a full-screen layer over the canvas, which sets the scale its content is authored for (2026-12-21, when the rule landed).',
        },
        'src/app/shared/components/overlays/full-view/full-view.component.ts': {
            count: 1,
            reason: 'The full view IS a pane without the CDK: it applies the model\'s own magnification (ui-scale.config.spec.ts pins it).',
        },
        'src/app/shared/components/overlays/pmd-menu-panel.scss': {
            count: 2,
            reason: 'The phone band\'s sheet, not in a dialog pane: it sets the scale its content is authored for, and its 14px text floor (#7390), both on main before the rule.',
        },
        'src/app/shell/phaser-game/base-ui/base-ui-overlay.component.scss': {
            count: 1,
            reason: 'The HUD\'s design-space box, one of the model\'s two mount points (ui-scale.config.spec.ts pins it).',
        },
    },
};

/** `{ [path]: count }` for one rule, the shape the rule's option takes. */
export function allowance(rule) {
    return Object.fromEntries(Object.entries(LIB_ALLOWLIST[rule] ?? {}).map(([path, e]) => [path, e.count]));
}
