import { NgTemplateOutlet } from '@angular/common';
import { booleanAttribute, ChangeDetectionStrategy, Component, computed, inject, input, model, output } from '@angular/core';
import { LibGameButtonDirective, LibGameScrollStripComponent, LibIconComponent, type LibIconName, LibToolTipDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { HudIconComponent, type HudIconName } from '../../../../shared/components/hud-icon/hud-icon.component';

let nextToolsId = 0;

/** One camera button: the command it sends, its icon, its name, and the key it stands for. */
export interface View3dCameraTool {
    readonly command: string;
    /** Null for one that only has a drawing (`drawn`), which is then shown in every row. */
    readonly icon: LibIconName | null;
    /** The furnishing screens' drawing of it, where the row is one of theirs (`drawn`). */
    readonly drawn?: HudIconName;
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
    /**
     * Why it is refused, in words: the toolbar draws it as an sr-only line
     * and describes the button by it, so a host needs no line of its own.
     */
    readonly reason?: string | null;
    /**
     * The name of the control this button is one half of ("Zoom"): on the
     * phone row, neighbors with the same name share one frame, a named
     * `group` (owner 2026-11-30: zoom in and out are one control there).
     */
    readonly group?: string | null;
}

/** The phone row's zoom pair's name, as a `group`'s accessible name ("Zoom"). */
export const VIEW_3D_ZOOM_GROUP_KEY = 'story.home.view3d.camera.zoom';

/** A run of the phone row: one button alone, or a named group of neighbors that share a frame. */
export interface View3dToolSegment {
    /** The group's name, or null for a button alone. */
    readonly group: string | null;
    readonly tools: readonly View3dCameraTool[];
}

/** The phone row's runs, in order: neighbors with the same `group` are one segment. */
export function view3dToolSegments(tools: readonly View3dCameraTool[]): readonly View3dToolSegment[] {
    const segments: { group: string | null; tools: View3dCameraTool[] }[] = [];
    for (const tool of tools) {
        const group = tool.group || null;
        const last = segments.at(-1);
        if (group !== null && last?.group === group) last.tools.push(tool);
        else segments.push({ group, tools: [tool] });
    }
    return segments;
}

/**
 * The phone row's numbers (owner 2026-11-30, an iPhone 13 Pro held upright:
 * the two-column panel "takes up too much height", Recenter's words "too
 * much space"), in real CSS px. ONE row that never wraps: every button an
 * icon in a 44 px box (2.5.5's finger, the HUD's touch floor), the glyph at
 * its usual 1.2em, and when the row is wider than the view it scrolls
 * sideways (ngx-ui's `lib-game-scroll-strip`) instead of growing a second
 * row. Zoom in and out are one segment: no gap inside it.
 */
export const VIEW_3D_PHONE_ROW = {
    /** One button's box, each way: the tap target. */
    toolPx: 44,
    /** Between two segments. */
    gapPx: 4,
    /** The frame's padding inside its 1 px hairline. */
    padPx: 3,
    /** The frame's hairline (`.pmd-hud-panel`). */
    borderPx: 1,
} as const;

/**
 * The phone row's outer box for `count` buttons in `segments` runs (zoom in
 * and out are one), at its natural width: what it takes when it fits, in
 * CSS px. Narrower than that, it is the view's width and scrolls. Its height
 * is one button and the frame, whatever the count.
 */
/** How many icons the phone row shows at once on a phone's screen, the rest a slide away (owner 2026-12-01). */
export const VIEW_3D_PHONE_CAROUSEL = 2;

/**
 * The phone row's outer width as a carousel (`VIEW_3D_PHONE_CAROUSEL` icons
 * between two 44 px arrows), in CSS px: what it takes on a phone's screen
 * when the row would be wider.
 */
export function view3dPhoneCarouselWidth(): number {
    const { toolPx, gapPx, padPx, borderPx } = VIEW_3D_PHONE_ROW;
    return VIEW_3D_PHONE_CAROUSEL * toolPx + (VIEW_3D_PHONE_CAROUSEL - 1) * gapPx + 2 * (toolPx + gapPx) + 2 * (padPx + borderPx);
}

export function view3dPhoneRowSize(count: number, segments: number = count): { readonly w: number; readonly h: number } {
    const { toolPx, gapPx, padPx, borderPx } = VIEW_3D_PHONE_ROW;
    const frame = 2 * (padPx + borderPx);
    const runs = Math.max(1, Math.min(segments, count));
    return { w: Math.max(1, count) * toolPx + (runs - 1) * gapPx + frame, h: toolPx + frame };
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
 * - **Phone row** (`panel`: a phone's camp and house, walking and
 *   decorating; owner 2026-11-23, then 2026-11-30): every button an icon,
 *   named by `aria-label` and titled with its words (Recenter's too), in ONE
 *   row of 44 px boxes that never wraps (`VIEW_3D_PHONE_ROW`). Zoom in and
 *   out share a frame, a named group (`View3dCameraTool.group`). Wider than
 *   the view, the row scrolls sideways: it is ngx-ui's `lib-game-scroll-strip`,
 *   so a swipe scrolls it, Tab or a pad's focus walk scrolls the focused
 *   button into view, and a paging arrow stands at each clipped end. The host
 *   may add its own buttons (Residents, Decorate); a refused one is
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
    imports: [HudIconComponent, LibToolTipDirective, NgTemplateOutlet, LibGameButtonDirective, LibGameScrollStripComponent, LibIconComponent],
    host: {
        class: 'pmd-hud-panel',
        role: 'group',
        '[attr.aria-label]': 'label()',
        '[class.compact]': 'collapsible()',
        '[class.touch-panel]': 'panel()',
        '[class.drawn]': 'drawn()',
        '[style.--view3d-row-tools]': 'panel() ? tools().length : null',
        '[style.--view3d-row-segments]': 'panel() ? segments().length : null',
    },
    template: `
        <ng-template #toolButton let-tool>
            <button
                type="button"
                libGameBtn variant="secondary" class="tool pmd-hud-btn"
                [class.labelled]="tool.labelled && !panel()"
                [attr.data-command]="tool.command"
                [attr.aria-label]="tool.labelled && !panel() ? null : tool.name"
                [libTooltip]="tool.name" libTooltipPassEscape
                [attr.aria-keyshortcuts]="tool.shortcut || null"
                [attr.aria-disabled]="tool.refused ? 'true' : null"
                [attr.aria-describedby]="tool.refused ? (tool.reason ? reasonId(tool) : (tool.describedBy || null)) : null"
                (click)="pressed.emit(tool.command)">
                @if (tool.drawn && (drawn() || !tool.icon)) {
                    <app-hud-icon [name]="tool.drawn" />
                } @else if (tool.icon) {
                    <lib-icon [name]="tool.icon" />
                }
                @if (tool.labelled && !panel()) {
                    <span class="label">{{ tool.name }}</span>
                }
            </button>
        </ng-template>
        @if (panel()) {
            <lib-game-scroll-strip class="row" [prevLabel]="scrollBackLabel()" [nextLabel]="scrollOnLabel()">
                @for (segment of segments(); track $index) {
                    @if (segment.group; as group) {
                        <div class="segment tool-group" role="group" [attr.aria-label]="group">
                            @for (tool of segment.tools; track tool.command) {
                                <ng-container *ngTemplateOutlet="toolButton; context: { $implicit: tool }" />
                            }
                        </div>
                    } @else {
                        <div class="segment">
                            <ng-container *ngTemplateOutlet="toolButton; context: { $implicit: segment.tools[0] }" />
                        </div>
                    }
                }
            </lib-game-scroll-strip>
        } @else {
            @if (collapsible()) {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="tool toggle pmd-hud-btn"
                    [attr.aria-label]="toggleLabel()"
                    [libTooltip]="toggleLabel()" libTooltipPassEscape
                    [attr.aria-expanded]="!collapsed()"
                    [attr.aria-controls]="toolsId"
                    (click)="collapsed.set(!collapsed())">
                    <lib-icon [name]="collapsed() ? '3d_rotation' : 'chevron_left'" />
                </button>
            }
            <div class="tools" [id]="toolsId" [hidden]="collapsible() && collapsed()">
            @for (tool of tools(); track tool.command) {
                <ng-container *ngTemplateOutlet="toolButton; context: { $implicit: tool }" />
            }
            </div>
        }
        @for (tool of tools(); track tool.command) {
            @if (tool.refused && tool.reason) {
                <span class="sr-only" [id]="reasonId(tool)">{{ tool.reason }}</span>
            }
        }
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
        /* The phone row (VIEW_3D_PHONE_ROW): one line of 44 px icon boxes
           that never wraps. Its natural width is the arithmetic of its
           buttons (view3dPhoneRowSize), capped at the box its view gives it;
           past that cap the strip scrolls. A width, not a fit-content: the
           strip's scroller takes its container's width, never its items'. */
        :host(.touch-panel) {
            --view3d-row-tool: calc(44 * var(--view3d-px, 1px));
            --view3d-row-gap: calc(4 * var(--view3d-px, 1px));
            --view3d-row-pad: calc(3 * var(--view3d-px, 1px));
            display: block;
            flex: 0 1 auto;
            min-width: 0;
            max-width: 100%;
            width: calc(var(--view3d-row-tools, 1) * var(--view3d-row-tool) + (var(--view3d-row-segments, 1) - 1) * var(--view3d-row-gap) + 2 * var(--view3d-row-pad) + 2px);
            padding: var(--view3d-row-pad);
        }
        .row {
            height: var(--view3d-row-tool);
            --lib-game-scroll-strip-gap: var(--view3d-row-gap);
            --lib-game-scroll-strip-arrow-gap: var(--view3d-row-gap);
            --lib-game-scroll-strip-arrow-width: calc(28 * var(--view3d-px, 1px));
        }
        /* A segment is what a scroll comes to rest on. */
        .segment { display: flex; scroll-snap-align: start; }
        /* Zoom in and out: one control, one frame, the hairline between them. */
        .tool-group .tool { --lib-game-btn-radius: 0; }
        .tool-group .tool:first-child { --lib-game-btn-radius: 0.3em 0 0 0.3em; }
        .tool-group .tool:last-child { --lib-game-btn-radius: 0 0.3em 0.3em 0; margin-inline-start: -1px; }
        :host(.touch-panel) .tool {
            --lib-game-btn-padding: 0;
            width: var(--view3d-row-tool);
            height: var(--view3d-row-tool);
            min-width: var(--view3d-row-tool);
            min-height: var(--view3d-row-tool);
            justify-content: center;
        }
        .tool lib-icon { font-size: 1.2em; color: var(--pmd-gold, #ffd76a); }
        .tool app-hud-icon { font-size: 1.2em; color: var(--pmd-gold, #ffd76a); }
        :host(.drawn) .tool :is(lib-icon, app-hud-icon) { color: inherit; }
        .label { white-space: nowrap; }
        /* A phone's screen (owner 2026-12-01, an iPhone 13 Pro: "showing 6
           icons horizontally blocks a lot of the top of the screen, maybe we
           should only allow 2 at a time with scrolling/arrows to slide
           between"): the row is a carousel TWO icons wide
           (VIEW_3D_PHONE_CAROUSEL), and the strip's paging arrows, a
           finger's 44 px each, slide it. A slide comes to rest on a segment
           (zoom in and out stay one), a swipe as well as an arrow; reduced
           motion pages without the slide (the strip's own rule). Tab and
           the pad's focus walk scroll the focused icon in (the strip), and
           its ring is the lib's inset one, never cut by the clip. A tablet
           or a desktop window keeps the whole row. The phone sheets'
           queries, either side of 500 px (view-3d-phone.service.ts). */
        @media (max-width: 600px), (orientation: landscape) and (max-height: 500px) {
            :host(.touch-panel) {
                --view3d-row-arrow: calc(44 * var(--view3d-px, 1px));
                max-width: min(100%, calc(2 * var(--view3d-row-tool) + 3 * var(--view3d-row-gap) + 2 * var(--view3d-row-arrow) + 2 * var(--view3d-row-pad) + 2px));
            }
            .row { --lib-game-scroll-strip-arrow-width: var(--view3d-row-arrow); }
            .row ::ng-deep .lib-game-scroll-strip__viewport { scroll-snap-type: x mandatory; }
            /* A segment's end is a resting place too: the strip's focus
               reveal brings an icon in by its end, and a snap to starts alone
               pulled the next one (Recenter) straight back out of view. */
            .segment > .tool:last-child { scroll-snap-align: end; }
        }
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
    /** The phone row: icons alone, one row of 44 px boxes that scrolls sideways when it does not fit. */
    readonly panel = input(false);
    private readonly trans = inject(TranslationService, { optional: true });
    /** The phone row's paging arrows' tooltips (the arrows are hidden from assistive tech: focus already scrolls the row). */
    readonly scrollBackLabel = input(this.word('scroll_strip.back', 'Scroll back'));
    readonly scrollOnLabel = input(this.word('scroll_strip.on', 'Scroll on'));
    /** The phone row's runs: zoom in and out as one. */
    protected readonly segments = computed(() => view3dToolSegments(this.tools()));
    /** Draw the icons of the home and the shop (the camp's row), white, not the gold ones of the lake's. */
    readonly drawn = input(false, { transform: booleanAttribute });
    /** Folded to the toggle alone; only read while `collapsible`. */
    readonly collapsed = model(false);
    /** The folded region's id, for the toggle's `aria-controls`. */
    protected readonly toolsId = `view3d-tools-${nextToolsId++}`;
    /** A button's command, once per press. */
    readonly pressed = output<string>();

    /** The id of a refused button's reason line. */
    protected reasonId(tool: View3dCameraTool): string {
        return `${this.toolsId}-${tool.command}-why`;
    }

    /** The pack's words for `key`, or the strip's own where no pack is loaded. */
    private word(key: string, fallback: string): string {
        const value = this.trans?.instant(key);
        return typeof value === 'string' && value !== key ? value : fallback;
    }
}
