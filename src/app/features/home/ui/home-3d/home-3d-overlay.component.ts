import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, untracked } from '@angular/core';
import { LibGameButtonDirective, LibIconComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { Home3dOverlayService } from '../../services/home-3d-overlay.service';
import { Home3dWalkService } from '../../services/home-3d-walk.service';
import { HomePieceToolbarService } from '../../services/home-piece-toolbar.service';
import { HomeEditorStore } from '../../services/home-editor.store';
import { VIEW_3D_DEADLINE_TIMER, VIEW_3D_MOUNT_DEADLINE_MS, View3dMountDeadline, type View3dFailure } from '../../services/view-3d-fallback';
import { View3dChunkFailedComponent } from '../view-3d-hint/view-3d-chunk-failed.component';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { Home3dViewComponent } from '../../view-3d/home/home-3d-view.component';
import { Camp3dViewComponent } from '../../view-3d/camp/camp-3d-view.component';
import { FullViewComponent } from '../../../../shared/components/overlays/full-view/full-view.component';
import { DONE_ICON, HomeEditorComponent, keyShortcuts } from '../home-editor/home-editor.component';
import { HomePieceToolbarComponent } from '../home-editor/piece-toolbar/home-piece-toolbar.component';

/**
 * The home in 3D, full view (ticket #1583) — the 3D half of the home
 * editor's 2D/3D toggle. The same chrome as the pond's lake and the 3D café
 * (`FullViewComponent`: the pane's zoom, the modal gate that stands the
 * walker and the 2D editor down, the pad claim, the focus trap and its
 * return, Escape), opened through `Home3dOverlayService`.
 *
 * Step 3 edits here. The editor itself is DOCKED inside the surface, as the
 * café's planner is: no scrim, the room live beside it, and inside the
 * focus trap, which would otherwise make it unreachable. It is the same
 * `HomeEditorComponent` over the same `HomeEditorStore`, so every verb,
 * key and button is the 2D editor's; the 2D copy under the surface stands
 * down while this one is up. The surface's claim is `selfDriven`: the
 * docked editor reads its own d-pad, A and B, as it does over the canvas.
 *
 * Done is the surface's primary action (owner playtest 2026-11-21: "the
 * done button should be bigger when decorating"): a large filled
 * `libGameBtn` at the bar's right end, at least 48 real px tall, its words
 * with the key that leaves the editor in front of them. The bar is outside
 * the room, and the piece toolbar is clamped inside the room, so the two
 * can never overlap. It closes the editor (`HomeEditorStore.close`), as the
 * 2D editor's Done does, and the editor's close takes this surface down.
 * On a phone (either sheet) there is no bar (owner 2026-12-01: "completely
 * remove the header in 3d view"): Done is the docked editor's, the filled
 * button of its header row, which is the sheet's head and its folded bar.
 *
 * Where a sheet cannot hold its head, its tabs and two tiles at the finger
 * sizes (`VIEW_3D_SHEET_FULL_QUERY`), the open Bag is full screen, and a
 * piece taken folds it to that header row over the room until the hands are
 * empty again (`HomeEditorComponent`).
 *
 * "2D view" and the toggle's own binding (J / L3 by default) write the
 * preference back to 2D and take the surface down. That button is the ONE
 * view toggle on the surface (owner 2026-11-20: it was on the bar AND in the
 * docked editor), and since 2026-11-21 ("the 2D view button should be
 * moved/tinier") a small icon button with a tooltip among the docked
 * editor's secondary controls (its header row, beside the Bag and Controls),
 * away from Done. Escape and the pad's B step
 * out one layer a press first (#4474): the piece's toolbar closes, then
 * the piece in hand goes back, then a shut Bag opens. Past those, they and
 * the lost-context alert
 * only take it down: they store nothing, so the next room visit and the
 * next editor still open in the view the player last CHOSE (doc 56
 * section 4). Every route out lands in the 2D editor, still open; the
 * toggle keeps the piece in hand.
 *
 * Which view it mounts follows the editor's room (doc 77 §2.1, A5, owner
 * 2026-11-20; `Home3dOverlayService.dockedView`). A house room is the room
 * view (`Home3dViewComponent`). The Yard is drawn over its 3D camp: the
 * camp view (`Camp3dViewComponent`) in editor mode, handed the room
 * scene's yard camp (`Home3dOverlayService.yardCamp`). A room switch swaps
 * the one for the other, so one WebGL context is up at a time (doc 58
 * §1.7): the old view frees its context as it goes, and the overlay's
 * loading line covers the new one's build. A yard with no camp under it (a
 * non-camp ground, a plot view entered without one) has no 3D editor
 * surface: the flat 3D yard is gone, so the surface goes down and the 2D
 * editor shows the Yard, storing nothing.
 *
 * Each view is behind its own `@defer`, the only import of
 * `features/home/view-3d/home` here and one of the two of
 * `features/home/view-3d/camp`, so three.js and the camp are fetched when
 * a player first needs them and never before.
 *
 * Any failure falls back by itself (owner 2026-11-19), for either view: a
 * chunk that does not download (`@error`), a view that cannot draw
 * (`lostContext`), or one not ready within `HOME_3D_WALK.mountDeadlineMs`
 * (`VIEW_3D_MOUNT_DEADLINE_MS`, armed again for each view a swap mounts)
 * takes the surface down
 * onto the 2D editor, still open, and is the room's failure
 * (`Home3dWalkService.fail`): one notice, and neither the editor nor walk
 * mode asks for 3D again this session until the player toggles.
 *
 * The docked palette covers the room's right-hand side while its Bag is
 * open; this surface owns both, so it publishes that inset
 * (`--home3d-dock-inset` on `.room`) and the view frames the room in the
 * rest. A shut Bag (#4474 part 3) leaves the header row alone at the room's
 * bottom right, and the inset is 0: the room frames at full width.
 */
@Component({
    selector: 'app-home-3d-overlay',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [FullViewComponent, Home3dViewComponent, Camp3dViewComponent, HomeEditorComponent,
        View3dChunkFailedComponent, HomePieceToolbarComponent, LibGameButtonDirective, LibIconComponent],
    host: {
        '(document:keydown)': 'onDocumentKeydown($event)',
    },
    template: `
        <app-full-view
            class="home3d"
            labelledBy="home3d-title"
            describedBy="home3d-intro"
            [selfDriven]="true"
            (dismiss)="back()">
            <div class="bar">
                <div class="bar-info">
                    <h2 id="home3d-title" class="title">{{ t('story.home.view3d.title') }}</h2>
                    <!-- The surface's DESCRIPTION, read as it opens — and
                         off screen since 2026-10-07: a sighted player has the
                         room in front of them, and this line was the bar's
                         second row on a phone. -->
                    <p id="home3d-intro" hidden>{{ t('story.home.view3d.intro') }}</p>
                </div>
                <!-- Done, the primary action (owner playtest 2026-11-21):
                     large, filled, at the bar's right end. Out here, above
                     the room, so the piece toolbar (clamped in the room)
                     can never cover it. Named "Done"; the key in front of
                     it is a hint, said by aria-keyshortcuts. No "2D view"
                     here: that is the docked editor's small icon button. -->
                <button type="button" libGameBtn class="done"
                    [disabled]="editor.saving()"
                    [attr.aria-keyshortcuts]="doneShortcut()"
                    (click)="done()">
                    @if (doneGlyph(); as glyph) {
                        <span class="glyph" aria-hidden="true">{{ glyph }}</span>
                    }
                    <lib-icon class="done-icon" [name]="doneIcon" />
                    {{ t('story.home.editor.action.done') }}
                </button>
            </div>
            <div class="room" [class.bag-open]="editor.bagOpen()" [attr.data-view]="home3d.dockedView()">
                <!-- One view at a time, for the editor's room (doc 77 A5):
                     the Yard over its 3D camp, a house room in the room
                     view. Each is its own dynamic import site, so three.js
                     and the camp are fetched only when they are drawn. -->
                @switch (home3d.dockedView()) {
                    @case ('camp') {
                        @if (home3d.yardCamp(); as camp) {
                            @defer (on immediate) {
                                <app-camp-3d-view [editorSource]="camp" (ready)="deadline.disarm()" (lostContext)="failed('context-lost')" />
                            } @loading (minimum 200ms) {
                                <p class="room-status" role="status">{{ t('story.home.view3d.loading') }}</p>
                            } @error {
                                <app-view-3d-chunk-failed (failed)="failed('chunk')" />
                            }
                        }
                    }
                    @case ('room') {
                        @defer (on immediate) {
                            <app-home-3d-view (leave)="dismiss()" (ready)="deadline.disarm()" (lostContext)="failed('context-lost')" />
                        } @loading (minimum 200ms) {
                            <p class="room-status" role="status">{{ t('story.home.view3d.loading') }}</p>
                        } @error {
                            <app-view-3d-chunk-failed (failed)="failed('chunk')" />
                        }
                    }
                    @default {
                        <!-- A yard with no camp: the surface is on its way
                             down to the 2D editor. -->
                        <p class="room-status" role="status">{{ t('story.home.view3d.loading') }}</p>
                    }
                }
                <!-- The piece toolbar (#4474), over the framed room at the
                     anchor the view publishes. Here, not in the view: the
                     3D chunk has no room for it under its gzip budget. -->
                <app-home-piece-toolbar (left)="focusRoom()" />
                <!-- The editor, docked over the room with no scrim (the
                     café planner's way), so the room stays live beside it. -->
                <div class="editor-dock"><app-home-editor [docked]="true" /></div>
            </div>
        </app-full-view>
    `,
    styles: [
        `
            /* Position, zoom and stacking are the full-view chrome's. */
            :host {
                display: contents;
            }
            .bar {
                flex: 0 0 auto;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px 8px;
                padding: 4px 8px;
                background: var(--pmd-panel-bg);
                /* A colour, not --pmd-menu-border (a border-IMAGE value).
                   White at 0.5 over --pmd-panel-bg is 5.2:1 (WCAG 1.4.11). */
                border-bottom: 1px solid rgba(255, 255, 255, 0.5);
            }
            .bar-info {
                flex: 1 1 auto;
                display: flex;
                align-items: baseline;
                flex-wrap: wrap;
                gap: 2px 10px;
                min-width: 0;
            }
            .title {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
            /* Done: the bar's title size on screen (14px x
               --ui-magnification, never under the HUD floor), restated
               through this surface's zoom so the zoom does not shrink or
               square it, and every other length em off it. The floor is 48
               REAL px tall (the ticket's phone target, over 2.5.8's 24 and
               the 44 a coarse pointer gets anyway), through the zoom's
               inverse. A solid fill, the default primary variant: the one
               filled button on the surface. The game font with an explicit
               line box (screen-space text re-rounds normal). */
            .done {
                flex: 0 0 auto;
                margin-inline-start: auto;
                font-size: calc(max(var(--pmd-hud-text-floor, 12px), calc(14px * var(--ui-magnification, 3))) * var(--ui-dialog-zoom-inv, 0.3333));
                --lib-game-btn-font-family: var(--ui-font-family, 'Pokemon-MD', sans-serif);
                --lib-game-btn-font-size: inherit;
                --lib-game-btn-line-height: 1.25;
                --lib-game-btn-gap: 0.4em;
                --lib-game-btn-padding: 0.3em 1em;
                --lib-game-btn-min-height: calc(48px * var(--ui-dialog-zoom-inv, 0.3333));
                min-height: calc(48px * var(--ui-dialog-zoom-inv, 0.3333));
                min-width: calc(112px * var(--ui-dialog-zoom-inv, 0.3333));
                justify-content: center;
            }
            /* The key that leaves the editor, as a keycap in front of the
               words (the editor's Controls button draws its key the same way). */
            .done .glyph {
                margin-inline-end: 0.3em;
                padding: 0 0.3em;
                border-radius: 0.2em;
                box-shadow: 0 0 0 max(1px, 0.06em) currentColor;
            }
            /* The editor's Done glyph, a line of the button's text tall. */
            .done-icon {
                font-size: 1.4em;
                vertical-align: middle;
            }
            /* The docked palette's footprint, PUBLISHED for the view: how
               much of the room's right-hand side it covers, so the room is
               framed in what is left (doc 56 section 4) without the view
               ever reading the editor's layout. It restates the docked
               palette's geometry (home-editor.component.ts, .palette-frame:
               min(560px, box width - 32px) wide, 16px from the right) in
               the room's own px: the docked editor is a design-space island
               zoomed by 1 / --ui-design-font-scale, whose box is the room,
               so 100cqw (the room's width, resolved inside the view's
               stage) times that scale is its box width. Plus a 16px gap
               beside the palette. home-3d-overlay.component.spec.ts pins
               the numbers against the editor's rule. */
            .room {
                position: relative;
                flex: 1 1 auto;
                min-height: 0;
                display: flex;
                flex-direction: column;
                container-type: inline-size;
                --home3d-dock-inset: 0px;
            }
            /* The Bag open: the palette's footprint. Shut, the header row
               alone floats at the bottom right and the inset stays 0. */
            .room.bag-open {
                --home3d-dock-inset: calc(
                    (min(560px, 100cqw * var(--ui-design-font-scale, 3) - 32px) + 32px) / var(--ui-design-font-scale, 3)
                );
            }
            .room > app-home-3d-view,
            .room > app-camp-3d-view {
                flex: 1 1 auto;
                min-height: 0;
            }
            .editor-dock {
                position: absolute;
                inset: 0;
                pointer-events: none;
            }
            /* The piece toolbar's box, the one it is clamped in: the room
               less the docked palette's inset. Clicks pass through to the
               room; the bar itself takes them. Over the canvas and its
               chips. Done is not in this box (it is on the surface's bar,
               above the room), so no clamp can put the bar over it. */
            .room > app-home-piece-toolbar {
                position: absolute;
                inset: 0 var(--home3d-dock-inset, 0px) 0 0;
                z-index: 3;
                pointer-events: none;
            }
            /* A phone has room below the scene, not beside it: the docked
               editor is a BOTTOM SHEET there (owner 2026-11-30, an iPhone 13
               Pro held upright: the browser "should take up the bottom half
               of the screen"). Half the SCREEN's height, full width, under
               the room rather than over it, so the 3D view keeps the top half
               and frames the room in it (its canvas is that box: nothing it
               draws, the edited spot included, is under the sheet). The
               screen's height inside this zoomed surface is 100dvh times the
               zoom's inverse. The home indicator is never under it: the full
               view keeps its content inside the safe area. The sheet's rows, tabs and buttons take a finger's size
               (home-editor/_finger-sheet.scss, THE PHONE SHEETS). Shut, the Bag is
               the sheet's peek: the header row alone over the room's bottom
               edge, its Bag button the way back up (aria-expanded).
               VIEW_3D_PHONE_MAX_WIDTH_PX is this number (view-3d-phone.spec.ts). */
            @media (max-width: 600px) {
                .room.bag-open { --home3d-dock-inset: 0px; }
                .room.bag-open .editor-dock {
                    position: relative;
                    inset: auto;
                    flex: 0 0 calc(50dvh * var(--ui-dialog-zoom-inv, 1));
                    min-height: 0;
                    --home3d-editor-gutter: 0px;
                    --home3d-editor-width: 100%;
                }
                /* The palette is below the room here: the bar stays above it
                   (the sheet's height, restated). */
                .room.bag-open > app-home-piece-toolbar {
                    bottom: calc(50dvh * var(--ui-dialog-zoom-inv, 1));
                }
                /* The Bag shut takes no room below the scene: the header row
                   floats over the room's bottom edge, full width. */
                .room:not(.bag-open) .editor-dock {
                    --home3d-editor-gutter: 8px;
                    --home3d-editor-width: calc(100% - 16px);
                }
            }
            /* A phone on its side (the landscape pass, owner 2026-11-30, an
               iPhone 13 Pro: "Landscape view is even more unusable"): the
               docked editor is a SIDE sheet, the right 40% of the surface
               and its full height, and the room keeps the left 60% at full
               height too. 40%, not 40cqw: a container unit inside this
               zoomed surface is the container's UNZOOMED size in WebKit (the
               same bug as the editor's --ui-box-h, home-editor.component.ts),
               and a percentage means the room's width in both engines, in
               every box that reads the inset. VIEW_3D_PHONE_SIDE_QUERY is
               this query (view-3d-phone.spec.ts). The Bag shut, the sheet is
               its peek at the room's bottom right, as on a desktop. */
            @media (orientation: landscape) and (max-height: 500px) and (min-width: 601px) {
                .room.bag-open { --home3d-dock-inset: 40%; }
                .room .editor-dock {
                    --home3d-editor-gutter: 0px;
                }
                .room.bag-open .editor-dock {
                    --home3d-editor-width: 40%;
                }
                .room:not(.bag-open) .editor-dock {
                    --home3d-editor-gutter: 8px;
                }
            }
            /* Either phone sheet: no bar (owner 2026-12-01: "completely
               remove the header in 3d view where we have the done button
               and 'Your home in 3d'"). It was 58 px of a 390x844 screen held
               upright and the top 56 px of the side sheet. Done is the
               docked editor's, first after "2D view" in its header row, so
               it is in the sheet and in the folded bar alike, and keyboard
               and pad reach it in the sheet's order. The title still names
               the surface (aria-labelledby reads a node that is not drawn).
               The same two queries as the sheets (view-3d-phone.spec.ts). */
            @media (max-width: 600px), (orientation: landscape) and (max-height: 500px) and (min-width: 601px) {
                .bar { display: none; }
            }
            /* FULL SCREEN where a sheet has no room to be of use
               (VIEW_3D_SHEET_FULL_QUERY: a sheet under VIEW_3D_SHEET_NEED_PX
               for the head, the tabs and two tiles, or any phone on its
               side; owner 2026-12-01, "we just
               need this dialog to appear full screen instead"): the open Bag
               is the whole room box, which is the whole surface inside the
               safe area now that the bar is gone, with no gutters. Over the
               view's camera row (its z-index 3) and the piece toolbar. The
               room is framed at full width behind it, so a folded Bag (a
               piece taken) shows it whole. view-3d-phone.spec.ts holds this
               query to the constant. */
            @media (max-width: 600px) and (max-height: 723px), (orientation: landscape) and (max-height: 430px) and (min-width: 601px) {
                .room.bag-open { --home3d-dock-inset: 0px; }
                .room.bag-open .editor-dock {
                    position: absolute;
                    inset: 0;
                    z-index: 5;
                    --home3d-editor-gutter: 0px;
                    --home3d-editor-width: 100%;
                }
                .room.bag-open > app-home-piece-toolbar {
                    bottom: 0;
                }
            }
            .room-status {
                margin: 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
        `,
    ],
})
export class Home3dOverlayComponent {
    protected readonly home3d = inject(Home3dOverlayService);
    private readonly bindings = inject(InputBindingsService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly trans = inject(TranslationService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly walk = inject(Home3dWalkService);
    private readonly toolbar = inject(HomePieceToolbarService);
    protected readonly editor = inject(HomeEditorStore);
    private readonly injector = inject(Injector);
    private destroyed = false;
    /** The editor's Done glyph (the 2D header's). */
    protected readonly doneIcon = DONE_ICON;
    /** A view that never says it is ready (a chunk that hangs) is a failure too. */
    protected readonly deadline = new View3dMountDeadline(
        inject(VIEW_3D_MOUNT_DEADLINE_MS), () => void this.failed('timeout'), inject(VIEW_3D_DEADLINE_TIMER));

    constructor() {
        const detach = this.home3d.attach();
        this.deadline.arm();
        inject(DestroyRef).onDestroy(() => {
            this.destroyed = true;
            this.deadline.disarm();
            detach();
        });
        // A room switch mounts the other view, which has its own deadline to
        // meet. A yard with no camp has no view to wait for: the surface goes.
        let mounted = untracked(this.home3d.dockedView);
        effect(() => {
            const view = this.home3d.dockedView();
            untracked(() => {
                if (view === 'none') {
                    this.deadline.disarm();
                    this.leaveYardWithoutCamp();
                } else if (view !== mounted) {
                    this.deadline.arm();
                }
                mounted = view;
            });
        });
    }

    /**
     * The editor is on a yard with no camp under it (doc 77 A5): the 3D
     * editor has no surface for it, so back to the 2D editor, which shows the
     * yard, storing nothing. Decided after the next render, once every effect
     * the room switch dirtied has run: the room scene attaches the yard's
     * camp from an effect of its own (`PlotScene.syncYardCamp`), so a yard
     * whose camp lands in the same pass is never closed on.
     */
    private leaveYardWithoutCamp(): void {
        afterNextRender(() => {
            if (this.destroyed || this.home3d.dockedView() !== 'none') return;
            void this.home3d.close();
        }, { injector: this.injector });
    }

    /** The room's 3D failed here: hold it off for the session, say so once, and land in the 2D editor. Nothing is stored. */
    protected failed(reason: View3dFailure): Promise<void> {
        this.deadline.disarm();
        this.walk.fail(reason);
        return this.home3d.close();
    }

    /**
     * The keys that press Done: its own binding (none ships, it is
     * remappable), else the editor's open-and-close key (F), which leaves
     * the editor from here as Done does.
     */
    private readonly doneKeys = computed(() => {
        this.bindings.bindings();
        const own = this.bindings.keysFor(INPUT_ACTIONS.HOME_DONE);
        return own.length > 0 ? own : this.bindings.keysFor(INPUT_ACTIONS.HOME_EDITOR);
    });
    /**
     * Done's keycap: the key on a keyboard, Done's own pad button on a pad
     * (none ships: B from the open Bag leads to the 2D editor instead), and
     * nothing on touch, where the button is the way.
     */
    protected readonly doneGlyph = computed(() =>
        this.inputDevice.shortcut(this.doneKeys(), this.bindings.buttonsFor(INPUT_ACTIONS.HOME_DONE)),
    );
    /** `aria-keyshortcuts` for Done, or null with no key. */
    protected readonly doneShortcut = computed(() => keyShortcuts(this.doneKeys()));

    /** Done: the editor closes (everything saved as it went), and the surface goes with it. */
    protected done(): void {
        if (this.editor.saving()) return;
        this.editor.close();
    }

    /** The piece toolbar went while it held focus: the room's canvas takes it back. */
    protected focusRoom(): void {
        this.host.nativeElement.querySelector<HTMLElement>('.room canvas')?.focus();
    }

    /** Back to the 2D room, remembered for next time. The view wakes Phaser on its way out. */
    protected to2d(): Promise<void> {
        this.walk.chose();
        return this.home3d.show2d();
    }

    /**
     * The surface's Escape: one layer a press, as the docked editor's B
     * (#4474). The piece's bar closes, then the piece in hand goes back,
     * then a shut Bag opens (the docked editor moves focus into it), and
     * only then does the surface go down (`dismiss`).
     */
    protected back(): Promise<void> {
        if (this.toolbar.backOut()) return Promise.resolve();
        if (this.editor.open() && !this.editor.bagOpen()) {
            this.editor.openBag();
            return Promise.resolve();
        }
        return this.dismiss();
    }

    /** The view's leave, its lost-context alert, or back past every layer: down to the 2D editor for now, nothing stored. */
    protected dismiss(): Promise<void> {
        return this.home3d.close();
    }

    /**
     * The toggle's key, mirrored: the same binding that switched to 3D
     * switches back. Only for a key aimed at the surface (or at nothing), as
     * the chrome's Escape is — a prompt raised over it keeps its own keys.
     */
    protected onDocumentKeydown(event: KeyboardEvent): void {
        if (event.defaultPrevented || event.repeat || event.isComposing) return;
        const target = event.target as Node | null;
        const doc = this.host.nativeElement.ownerDocument;
        if (target && target !== doc.body && target !== doc.documentElement && !this.host.nativeElement.contains(target)) {
            return;
        }
        if (this.bindings.actionFor(event, [INPUT_ACTIONS.HOME_VIEW_3D]) === null) return;
        event.preventDefault();
        void this.to2d();
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
