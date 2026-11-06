import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { LibGameButtonDirective, LibIconComponent, type LibIconName } from '@singularity/ngx-ui';

let nextToolsId = 0;

/** One camera button: the command it sends, its icon, its name, and the key it stands for. */
export interface View3dCameraTool {
    readonly command: string;
    readonly icon: LibIconName;
    /** The accessible name; the visible label too when `labelled`. */
    readonly name: string;
    /** `aria-keyshortcuts`, or null with no key bound. */
    readonly shortcut?: string | null;
    /** Show the name beside the icon (Recenter); otherwise the icon alone, named by `aria-label`. */
    readonly labelled?: boolean;
}

/**
 * The 3D views' camera buttons (owner 2026-11-04: they drew as the
 * browser's own buttons, in a serif face, in both the camp and the house):
 * ONE strip for both, `Camp3dViewComponent` and `Home3dViewComponent`, so
 * the two cannot drift again.
 *
 * - **Look**: the HUD's panel family (doc 69, `_dungeon-hud-chrome.scss`):
 *   the dark blue gradient, a soft hairline frame, rounded, gold icons, the
 *   game font. No glyphs or emoji: ngx-ui's `lib-icon` (Material Symbols).
 * - **Controls**: `libGameBtn`, so focus, hover and pressed are ngx-ui's
 *   (the gold inset ring on `:focus`, for the pad too); this file only sets
 *   the button's resting tokens. A solid fill, because the stage under it may
 *   be light grass or papered wall.
 * - **Names**: an icon-only button is named by `aria-label` and titled with
 *   the same words; a labelled one by its visible text (2.5.3). The host is a
 *   named `group`, and each button says its key in `aria-keyshortcuts`.
 *
 * - **Compact** (`collapsible`, the camp on a touch device, owner
 *   2026-11-06: the strip took a quarter of a phone's screen): a toggle
 *   leads the buttons and folds them away, leaving only itself. It is a
 *   disclosure button (`aria-expanded`, `aria-controls`), named by
 *   `toggleLabel`, and keeps focus as it folds, so nothing is lost. The
 *   host owns `collapsed` (two-way), so the fold can outlive the view.
 *
 * Sizing is in `em` off the host's font size, which the view sets (screen
 * space: `--ui-magnification`; the editor's zoomed full view: its own), and
 * `--view3d-tool-min` is the tap-target floor in real px (2.5.8), 44px by
 * default. A compact strip is given a smaller one by its view (never under
 * 2.5.8's 24px).
 */
@Component({
    selector: 'app-view-3d-camera-tools',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibIconComponent],
    host: { role: 'group', '[attr.aria-label]': 'label()', '[class.compact]': 'collapsible()' },
    template: `
        @if (collapsible()) {
            <button
                type="button"
                libGameBtn variant="secondary" class="tool toggle"
                [attr.aria-label]="toggleLabel()"
                [attr.title]="toggleLabel()"
                [attr.aria-expanded]="!collapsed()"
                [attr.aria-controls]="toolsId"
                (click)="collapsed.set(!collapsed())">
                <lib-icon [name]="collapsed() ? '3d_rotation' : 'chevron_left'" />
            </button>
        }
        <div class="tools" [id]="toolsId" [hidden]="collapsible() && collapsed()">
        @for (tool of tools(); track tool.command) {
            <button
                type="button"
                libGameBtn variant="secondary" class="tool"
                [class.labelled]="tool.labelled"
                [attr.data-command]="tool.command"
                [attr.aria-label]="tool.labelled ? null : tool.name"
                [attr.title]="tool.name"
                [attr.aria-keyshortcuts]="tool.shortcut || null"
                (click)="pressed.emit(tool.command)">
                <lib-icon [name]="tool.icon" />
                @if (tool.labelled) {
                    <span class="label">{{ tool.name }}</span>
                }
            </button>
        }
        </div>
    `,
    styles: [`
        :host {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 0.3em;
            padding: 0.3em;
            box-sizing: border-box;
            background: #0b1633;
            background: linear-gradient(175deg, var(--dhud-panel-top, #18306b) 0%, var(--dhud-panel-bg, #0b1633) 70%);
            border: 1px solid var(--dhud-frame-soft, rgba(140, 176, 255, 0.45));
            border-radius: 0.45em;
            box-shadow: 0 0.12em 0.4em rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.08);
            color: #fff;
            font-family: var(--ui-font-family, 'Pokemon-MD', sans-serif);
            line-height: 1.2;
        }
        /* Compact: the frame hugs its buttons. */
        :host(.compact) { gap: 0.2em; padding: 0.2em; }
        /* The buttons sit in the host's own row; the wrapper only folds them. */
        .tools { display: contents; }
        .tools[hidden] { display: none; }
        /* The button's resting look, as tokens: its states stay the lib's. */
        .tool {
            --lib-game-btn-bg: #142a5c;
            --lib-game-btn-bg-hover: #23418a;
            --lib-game-btn-bg-active: #2c4f9e;
            --lib-game-btn-border-color: var(--dhud-frame-soft, rgba(140, 176, 255, 0.45));
            --lib-game-btn-border-color-hover: var(--pmd-gold, #ffd76a);
            --lib-game-btn-border-width: 1px;
            --lib-game-btn-radius: 0.3em;
            --lib-game-btn-color: #fff;
            --lib-game-btn-font-family: inherit;
            --lib-game-btn-font-size: inherit;
            --lib-game-btn-line-height: 1.2;
            --lib-game-btn-padding: 0.2em 0.35em;
            --lib-game-btn-display: inline-flex;
            --lib-game-btn-gap: 0.3em;
            box-sizing: border-box;
            min-width: max(var(--view3d-tool-min, 44px), 1.6em);
            min-height: max(var(--view3d-tool-min, 44px), 1.6em);
        }
        .tool.labelled { padding-inline: 0.5em 0.65em; }
        .tool lib-icon { font-size: 1.2em; color: var(--pmd-gold, #ffd76a); }
        .label { white-space: nowrap; }
    `],
})
export class View3dCameraToolsComponent {
    /** The group's name ("Camera"). */
    readonly label = input.required<string>();
    readonly tools = input.required<readonly View3dCameraTool[]>();
    /** Lead with a toggle that folds the buttons away (the compact strip). */
    readonly collapsible = input(false);
    /** The toggle's name ("Camera buttons"); its state is `aria-expanded`. */
    readonly toggleLabel = input('');
    /** Folded to the toggle alone; only read while `collapsible`. */
    readonly collapsed = model(false);
    /** The folded region's id, for the toggle's `aria-controls`. */
    protected readonly toolsId = `view3d-tools-${nextToolsId++}`;
    /** A button's command, once per press. */
    readonly pressed = output<string>();
}
