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
    /**
     * Pressable but refused (`aria-disabled`, never `disabled`): it stays in
     * the focus order and a press still reaches the host, which says why
     * (Decorate where it cannot open, `describedBy`).
     */
    readonly refused?: boolean;
    /** The id of the line that says why it is refused, for `aria-describedby`. */
    readonly describedBy?: string | null;
}

/**
 * The compact touch panel's numbers (owner 2026-11-23: "Make icon buttons
 * smaller, the icons themselves are a good size, but too much padding in
 * the box"), CSS px. The glyph keeps its size (1.2em of the view's one
 * magnified font, about 19 px on a phone); the box around it is 28 px,
 * over 2.5.8's 24 px floor, so there is about 4 px of padding a side where
 * there were 7 (the 32 px touch strip) and 13 (the 44 px one).
 */
export const VIEW_3D_TOUCH_PANEL = {
    /** One button's box, each way: the tap target. */
    toolPx: 28,
    /** Between two buttons, each way. */
    gapPx: 4,
    /** The frame's padding inside its 1 px hairline. */
    padPx: 3,
    /** The frame's hairline (`.pmd-hud-panel`). */
    borderPx: 1,
    /**
     * Two columns, so the panel is a narrow column down the left edge: the
     * walker, the prompt over what it faces and the chat bubbles are in the
     * middle of the canvas, the touch dock top right or under the strip.
     */
    columns: 2,
} as const;

/** The compact panel's outer box for `count` buttons at the floor size, in CSS px. */
export function view3dTouchPanelSize(count: number): { readonly w: number; readonly h: number } {
    const { toolPx, gapPx, padPx, borderPx, columns } = VIEW_3D_TOUCH_PANEL;
    const cols = Math.min(columns, Math.max(1, count));
    const rows = Math.max(1, Math.ceil(count / columns));
    const frame = 2 * (padPx + borderPx);
    return { w: cols * toolPx + (cols - 1) * gapPx + frame, h: rows * toolPx + (rows - 1) * gapPx + frame };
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
 * - **Touch panel** (`panel`, the camp walked on a touch device, owner
 *   2026-11-23): every button an icon, named by `aria-label` (Recenter's
 *   words too), in a two-column grid of 28 px boxes with the glyph at its
 *   usual size (`VIEW_3D_TOUCH_PANEL`). The host may add its own buttons to
 *   the list (the camp adds Decorate and "2D view"); a refused one is
 *   `aria-disabled` and described by its reason. No key text is drawn: the
 *   key is the button's `aria-keyshortcuts` and its title.
 *
 * - **Compact** (`collapsible`, the lake on a touch device, owner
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
    host: {
        class: 'pmd-hud-panel',
        role: 'group',
        '[attr.aria-label]': 'label()',
        '[class.compact]': 'collapsible()',
        '[class.touch-panel]': 'panel()',
        '[style.--view3d-panel-tool]': "panel() ? sizes.toolPx + 'px' : null",
        '[style.--view3d-panel-gap]': "panel() ? sizes.gapPx + 'px' : null",
        '[style.--view3d-panel-pad]': "panel() ? sizes.padPx + 'px' : null",
        '[style.--view3d-panel-columns]': 'panel() ? sizes.columns : null',
    },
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
                [class.labelled]="tool.labelled && !panel()"
                [attr.data-command]="tool.command"
                [attr.aria-label]="tool.labelled && !panel() ? null : tool.name"
                [attr.title]="tool.name"
                [attr.aria-keyshortcuts]="tool.shortcut || null"
                [attr.aria-disabled]="tool.refused ? 'true' : null"
                [attr.aria-describedby]="tool.refused ? (tool.describedBy || null) : null"
                (click)="pressed.emit(tool.command)">
                <lib-icon [name]="tool.icon" />
                @if (tool.labelled && !panel()) {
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
        /* The touch panel: a two-column grid of small square boxes, the
           glyph at its usual size, little padding (VIEW_3D_TOUCH_PANEL). */
        :host(.touch-panel) {
            display: grid;
            grid-template-columns: repeat(var(--view3d-panel-columns, 2), max-content);
            gap: var(--view3d-panel-gap, 4px);
            padding: var(--view3d-panel-pad, 3px);
        }
        :host(.touch-panel) .tool {
            --lib-game-btn-padding: 0.1em;
            min-width: max(var(--view3d-panel-tool, 28px), 1.5em);
            min-height: max(var(--view3d-panel-tool, 28px), 1.5em);
        }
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
    /** The compact touch panel: icons alone, a two-column grid of small boxes. */
    readonly panel = input(false);
    protected readonly sizes = VIEW_3D_TOUCH_PANEL;
    /** Folded to the toggle alone; only read while `collapsible`. */
    readonly collapsed = model(false);
    /** The folded region's id, for the toggle's `aria-controls`. */
    protected readonly toolsId = `view3d-tools-${nextToolsId++}`;
    /** A button's command, once per press. */
    readonly pressed = output<string>();
}
