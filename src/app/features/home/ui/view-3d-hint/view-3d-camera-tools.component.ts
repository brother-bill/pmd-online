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
 * - **Look**: the HUD's panel family, `.pmd-hud-panel` in styles.scss (the
 *   dark blue gradient, a soft hairline frame, rounded, the game font), which
 *   Whiscash Pond's bar wears too; gold icons. No glyphs or emoji: ngx-ui's
 *   `lib-icon` (Material Symbols).
 * - **Controls**: `libGameBtn`, so focus, hover and pressed are ngx-ui's
 *   (the gold inset ring on `:focus`, for the pad too); `.pmd-hud-btn` in
 *   styles.scss sets only the button's resting tokens, a solid fill, because
 *   the stage under it may be light grass or papered wall. This file sizes it.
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
 * Sizing is in `em` off the host's font size, which the view sets: one
 * size off `--ui-magnification`, the same on screen walking and in the
 * editor's zoomed full view, which restates it through the zoom's inverse
 * (owner 2026-11-20: it went tiny in the editor), and
 * `--view3d-tool-min` is the tap-target floor in real px (2.5.8), 44px by
 * default. A compact strip is given a smaller one by its view (never under
 * 2.5.8's 24px).
 */
@Component({
    selector: 'app-view-3d-camera-tools',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibIconComponent],
    host: { class: 'pmd-hud-panel', role: 'group', '[attr.aria-label]': 'label()', '[class.compact]': 'collapsible()' },
    template: `
        @if (collapsible()) {
            <button
                type="button"
                libGameBtn variant="secondary" class="tool toggle pmd-hud-btn"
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
                libGameBtn variant="secondary" class="tool pmd-hud-btn"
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
        /* The panel's look is .pmd-hud-panel (styles.scss); this is its layout. */
        :host {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 0.3em;
            padding: 0.3em;
            box-sizing: border-box;
        }
        /* Compact: the frame hugs its buttons. */
        :host(.compact) { gap: 0.2em; padding: 0.2em; }
        /* The buttons sit in the host's own row; the wrapper only folds them. */
        .tools { display: contents; }
        .tools[hidden] { display: none; }
        /* The button's resting look is .pmd-hud-btn (styles.scss); its
           states stay the lib's. This is its size. */
        .tool {
            --lib-game-btn-padding: 0.2em 0.35em;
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
