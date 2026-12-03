import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { HomeEditorStore } from '../../../services/home-editor.store';
import type { CatalogueRow } from '../../../services/home-editor.store';
import type { FurnitureSetProgress } from '../../../lib/furniture-sets';
import { furnitureSetOf } from '../../../lib/furniture-sets';
import { flowerEditorThumb } from '../../../lib/flower-strip';
import type { FlowerEditorThumb } from '../../../lib/flower-strip';
import { getFurnitureDef } from '../../../../../shared/config/furniture-registry';
import { AssetService } from '../../../../../core/services/asset.service';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import type { PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';

/** The Bag drawer's tabs (#4474 part 3), in the strip's order: Furniture, Sets, Wall & floor. */
export type BagTab = 'palette' | 'sets' | 'swatches';

/**
 * The decorate editor's Bag drawer (#4474 part 3): the room's line, the
 * shared tab strip (Furniture, Sets, Wall & floor) and the one list each
 * tab shows, a cursor list of rows that are real buttons.
 *
 * A VIEW of the editor, not a second editor. `HomeEditorComponent` owns the
 * input (keys, pad, the roving cursor through `list`), which tab is showing
 * and what a row's "yes" does; this draws the Bag and reports a press on a
 * row or a tab. What it owns is the rows' words and pictures: their
 * accessible names, the set lines, the art fallbacks.
 *
 * Its own component because the editor's one style sheet outgrew the 12 kB
 * component-style ceiling (angular.json, #2086): the rows, their pictures
 * and the finger's sizes the phone sheets give them are styled here, the
 * panel around them in the editor. Which copies are phone sheets is
 * `_finger-sheet.scss`'s, which both components use, so the host carries
 * the editor's `docked` and `bandSheet` as classes.
 */
@Component({
    selector: 'app-home-editor-bag',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        class: 'bag',
        role: 'group',
        '[attr.aria-label]': "t('story.home.editor.action.bag')",
        '[class.docked]': 'docked()',
        '[class.band-sheet]': 'bandSheet()',
    },
    imports: [
        PmdTabStripComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        AutoScrollOverflowDirective,
    ],
    template: `
        <!-- The Bag's header: the room and its slots. -->
        <p class="status">
            {{ roomName() }} ·
            {{ t('story.home.editor.slots', slotParams()) }}
        </p>
        <!-- The shared strip, so LB/RB (Q/E) switch the Bag's tabs
             exactly as they switch tabs in every dialog, with the
             same device-following cue beside it. owner="overlay"
             because this is not a CDK pane. -->
        <app-pmd-tab-strip
            #strip="pmdTabStrip"
            class="tabs"
            [owner]="docked() ? 'surface' : 'overlay'"
            [tabs]="tabs()"
            [selected]="activeTab()"
            [ariaLabel]="t('story.home.editor.action.bag')"
            (selectedChange)="tabChange.emit($event)" />
        @switch (activeTab()) { @case ('palette') {
        <!-- A list of BUTTONS, not a listbox: role="option" may not
             own an interactive descendant, and the row has to stay a
             real button so Enter/Space/click are the browser's. The
             roving tabindex is what makes it one tab stop. -->
        <div
            class="pane"
            role="tabpanel"
            [id]="strip.panelId('palette')"
            [attr.aria-labelledby]="strip.tabId('palette')">
        <!-- Docked, the rows 3D draws nothing for are left out
             (#4720), and one plain line says so, only when an owned
             piece was. -->
        @if (paletteLeftOut()) {
        <p class="palette-note">{{ t('story.home.editor.2d-only') }}</p>
        }
        <ul
            class="rows"
            [appPmdCursorList]="paletteRows()"
            pageSize="auto"
            arrowsOut="pass"
            #list="appPmdCursorList"
            [ariaLabel]="t('story.home.editor.tab.palette')">
            @for (slot of list.window(); track slot.item.furnitureId) {
            @let row = slot.item;
            <li
                class="row"
                [appPmdCursorRow]="slot"
                [class.selected]="row.furnitureId === store.heldFurnitureId()"
                [class.highlight]="slot.active">
                <button
                    type="button"
                    class="row-button"
                    [attr.tabindex]="slot.active ? 0 : -1"
                    [attr.aria-current]="slot.active ? 'true' : null"
                    [attr.aria-pressed]="row.furnitureId === store.heldFurnitureId()"
                    [attr.aria-label]="rowLabel(row)"
                    (focus)="list.pointTo(slot.index)"
                    (click)="take.emit(row.furnitureId)">
                    @if (!isArtPending(row)) {
                    <!-- An animated row's PNG is the whole strip —
                         up to ten frames side by side (doc 30 §3.2).
                         The span clips it to its own height, which
                         IS frame 0, because every strip's frames are
                         square. Still an <img>, so a 404 falls back
                         to the placeholder like every other row. -->
                    @if (flowerThumb(row.furnitureId); as flower) {
                    <!-- A flower bed on its stage strips (v2): the
                         bloom frame of the base strip, and the same
                         frame of the white petals strip multiplied by
                         the colour the stock blooms, as the garden
                         draws it. -->
                    <span class="thumb flower">
                        <img
                            alt=""
                            [src]="propUrl(flower.base)"
                            (error)="onBrokenAsset(row.furnitureId)" />
                        <span
                            class="petals"
                            aria-hidden="true"
                            [style.background-image]="cssUrl(flower.petals)"
                            [style.mask-image]="cssUrl(flower.petals)"
                            [style.background-color]="tint(flower.tint)"></span>
                    </span>
                    } @else {
                    <span class="thumb" [class.strip]="row.def.animated">
                        <img
                            alt=""
                            [src]="propUrl(row.def.baseTexture)"
                            (error)="onBrokenAsset(row.furnitureId)" />
                    </span>
                    }
                    } @else {
                    <!-- No art yet: a tinted SWATCH, never a broken
                         image and never the bare word "art" (doc 22
                         §8 — the placeholder is a first-class state,
                         and the owner read "Wooden Chair … art" as a
                         rendering bug, playtest 2026-09-15). The
                         swatch carries the piece's tint; the badge on
                         the meta line below carries the WORDS, so the
                         state is never colour alone (1.4.1). -->
                    <span
                        class="thumb placeholder"
                        aria-hidden="true"
                        [style.background]="tint(row.def.tint)"></span>
                    }
                    <span class="row-text">
                        <span class="row-name" appAutoScrollLine>{{ t(row.def.nameKey) }}</span>
                        <!-- One line box for every count of badges, so
                             the rows stay pixel-uniform — which is
                             what pageSize="auto" measures one stride
                             for (doc 29 §3.6). -->
                        <span class="row-meta">
                            <span class="row-layer">{{ layerLabel(row.def.layer) }}</span>
                            <span class="row-count">×{{ row.owned }}</span>
                            @if (isArtPending(row)) {
                            <span class="row-pending">
                                {{ t('story.home.editor.art-pending') }}
                            </span>
                            }
                            <!-- Which row is selected was carried by a
                                 blue tint alone (1.4.1). The word is
                                 the state. -->
                            @if (row.furnitureId === store.heldFurnitureId()) {
                            <span class="row-held">
                                {{ t('story.home.editor.in-hand') }}
                            </span>
                            }
                            <!-- The set the piece belongs to, in
                                 words (#4820 part 5): the rows are
                                 grouped by set, and this is what
                                 says where one group ends. Last, so
                                 a long set name pans rather than
                                 pushing the in-hand badge off. -->
                            @if (rowSetName(row); as setName) {
                            <span class="row-set" appAutoScrollLine>{{ setName }}</span>
                            }
                        </span>
                    </span>
                </button>
            </li>
            } @empty {
            <!-- With everything owned left out, the note above is
                 the whole story: "No furniture yet" would be false. -->
            @if (!paletteLeftOut()) {
            <li class="row empty">{{ t('story.home.editor.palette-empty') }}</li>
            }
            }
        </ul>
        <app-pmd-cursor-rail [list]="list" />
        </div>
        } @case ('swatches') {
        <div
            class="pane"
            role="tabpanel"
            [id]="strip.panelId('swatches')"
            [attr.aria-labelledby]="strip.tabId('swatches')">
        <ul
            class="rows"
            [appPmdCursorList]="store.swatches()"
            pageSize="auto"
            arrowsOut="pass"
            #list="appPmdCursorList"
            [ariaLabel]="t('story.home.editor.tab.swatches')">
            @for (slot of list.window(); track slot.item.swatchId) { @let row = slot.item;
            <li class="row" [appPmdCursorRow]="slot" [class.highlight]="slot.active">
                <button
                    type="button"
                    class="row-button"
                    [attr.tabindex]="slot.active ? 0 : -1"
                    [attr.aria-current]="slot.active ? 'true' : null"
                    [attr.aria-label]="swatchLabel(row.def.themeKey, row.def.section)"
                    (focus)="list.pointTo(slot.index)"
                    (click)="swatch.emit(row.swatchId)">
                    <span class="row-text">
                        <span class="row-name" appAutoScrollLine>{{ t(row.def.themeKey) }}</span>
                        <span class="row-meta">
                            <span class="row-layer">
                                {{ sectionLabel(row.def.section) }}
                            </span>
                        </span>
                    </span>
                </button>
            </li>
            } @empty {
            <li class="row empty">{{ t('story.home.editor.swatches-empty') }}</li>
            }
        </ul>
        <app-pmd-cursor-rail [list]="list" />
        </div>
        } @case ('sets') {
        <!-- The room's furniture sets (doc 58 §4.2.1): how far along
             each one is and what it still lacks, which is the
             shopping and crafting list. One row per set, in table
             order; a row's "yes" picks up the first missing piece
             the player owns. Complete is said in words, never by
             the tint alone (1.4.1). -->
        <div
            class="pane"
            role="tabpanel"
            [id]="strip.panelId('sets')"
            [attr.aria-labelledby]="strip.tabId('sets')">
        <ul
            class="rows"
            [appPmdCursorList]="store.sets()"
            pageSize="auto"
            arrowsOut="pass"
            #list="appPmdCursorList"
            [ariaLabel]="t('story.home.editor.tab.sets')">
            @for (slot of list.window(); track slot.item.set.id) { @let row = slot.item;
            <li
                class="row"
                [appPmdCursorRow]="slot"
                [class.highlight]="slot.active"
                [class.complete]="row.complete">
                <button
                    type="button"
                    class="row-button"
                    [attr.tabindex]="slot.active ? 0 : -1"
                    [attr.aria-current]="slot.active ? 'true' : null"
                    [attr.aria-label]="setRowLabel(row)"
                    (focus)="list.pointTo(slot.index)"
                    (click)="takeFromSet.emit(row.set.id)">
                    <span class="row-text">
                        <span class="row-name" appAutoScrollLine>{{ t(row.set.nameKey) }}</span>
                        <span class="row-meta">
                            <span class="row-count">{{ setProgress(row) }}</span>
                            <span class="row-set-detail" appAutoScrollLine>{{ setDetail(row) }}</span>
                        </span>
                    </span>
                    <!-- What "yes" will do, on the cursor row only:
                         the piece that will land in hand, named
                         before the press. One row at a time, so the
                         pane stays a list rather than a wall of
                         buttons (owner, 2026-10-07). -->
                    @if (slot.active && setAction(row); as action) {
                    <span class="row-action" aria-hidden="true" appAutoScrollLine>{{ action }}</span>
                    }
                </button>
            </li>
            }
        </ul>
        <app-pmd-cursor-rail [list]="list" />
        </div>
        } }
    `,
    styles: `
            @use '../finger-sheet' as finger;

            /* The drawer: the room's line, the strip and the list, in the
               frame's body. A flex column with a definite share of it, so
               the list below still measures a real box (doc 29 §3.6). */
            :host {
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                min-height: 0;
            }

            .status {
                margin: 2px 0;
                color: var(--pmd-gold-bright);
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            /* The strip's own custom property: its default 12px label is
               sized for a dialog, and this header is capped and shares its
               budget with the title and the room line. The same size the
               hand-rolled tabs it replaced had.

               Its target size is stated the way menu-overlay.component.scss
               states the game menu's, and for the same reason: this is
               DESIGN space, where a box renders at its design height times
               --ui-scale, so 24 CSS px (2.5.8) is 24 divided by that scale —
               24.5, because the division snaps to a layout unit and an exact
               24 lands a third of a device pixel under on a 390px phone. The
               strip's default (24 x the font scale) is 72 design px here,
               and on a desktop that cost the palette a whole row. The old
               hand-rolled tabs were the other failure: 10 CSS px tall on a
               portrait phone.

               No margin under it, and 2px less over it: on that phone the
               list is a couple of px from its second row either way
               (scripts/probe-home-editor.cjs reports the parts). The tab
               borders already separate the strip from the list. */
            .tabs {
                display: block;
                margin-bottom: 0;
                --pmd-tab-font-size: calc(9px * var(--ui-font-scale, 1));
                --pmd-tab-min-height: calc(24.5px / var(--ui-scale, 1));
            }

            /* The list's box, and it has to be DEFINITE: pageSize="auto"
               measures what the container gave the list, and a box derived
               from the list's own rows is circular and settles on one row
               (doc 29 §3.6).

               It takes the space the frame body has LEFT rather than a fixed
               share of the design box, which is what it used to ask for
               (--ui-box-h * 0.42). That share is not what is available: the
               frame is capped, the header and footer are capped above and
               below it, and on a portrait phone 0.42 of the box was larger
               than the whole panel — the list was handed a zero box, declined
               the measurement, and rendered its six fallback rows into
               nothing. The chain that makes flex: 1 1 0 definite here is
               the panel's own used height (top + bottom, above) → the frame's
               .frame-body { flex: 1; min-height: 0 } → this. */
            .pane {
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                min-height: 0;
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                /* No scroller and no flex of its own: the directive
                   host-binds overflow: hidden plus flex: 1 1 0 and renders
                   exactly the rows that fit. */
            }

            .row {
                margin-bottom: 2px;
            }

            /* Why the docked palette is shorter than the 2D one (#4720).
               Its own height, so the list below keeps a definite box. */
            .palette-note {
                margin: 2px 0;
                flex: 0 0 auto;
                color: rgba(255, 255, 255, 0.85);
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .row.empty {
                padding: 6px;
                font-size: calc(9px * var(--ui-font-scale, 1));
                color: rgba(255, 255, 255, 0.75);
            }

            /* Two lines — the name, then the badges — rather than six spans
               competing for one. At --ui-font-scale 3 a row is ~30px of text
               in a panel whose whole width used to be 300px, so "Bookshelf"
               plus "Floor" plus "×2" plus "in hand" on one line either
               wrapped (breaking the uniform stride pageSize="auto" needs)
               or overflowed sideways. Every row draws both lines whatever
               badges it has, so the stride is one number. */
            .row-button {
                display: flex;
                align-items: center;
                gap: 6px;
                width: 100%;
                box-sizing: border-box;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(10px * var(--ui-font-scale, 1));
                padding: 3px 6px;
                cursor: pointer;
                text-align: left;
                /* Not an accident of the content: a uniform row is the one
                   thing pageSize="auto" asks of a consumer (doc 29 §3.6).
                   In em off the row's OWN font size, not in design px: this
                   box exists to hold two lines of magnified text, so it has
                   to track them. (Design space authors geometry in raw px —
                   the exception is a length whose whole job is to fit text,
                   and em is how ui-scale.config.ts says to write one.) */
                min-height: 2.4em;
            }

            .row-text {
                display: flex;
                flex-direction: column;
                gap: 1px;
                flex: 1 1 auto;
                /* A flex item's min-width is auto — its content — so a long
                   piece name would push the row wider than the pane instead
                   of ellipsing inside it. */
                min-width: 0;
            }

            .row-meta {
                display: flex;
                align-items: baseline;
                gap: 6px;
                min-width: 0;
                overflow: hidden;
            }

            /* The visible focus indicator (2.4.7/2.4.11) is the one in
               styles.scss — this palette is an app-pmd-dialog-frame, which
               that rule scopes to, so it is covered outside a CDK dialog too.
               The copy that used to live here drew at outline-offset: 1px and
               the palette's own scroll region clipped it. */

            /* The SAME indicator, drawn from the highlight index rather than
               from :focus-visible. A pad press moves the highlight with
               element.focus(), and programmatic focus after a BUTTON event is
               not keyboard modality — Chromium and WebKit both decline to
               match :focus-visible for it, so the d-pad used to move a
               selection nobody could see (the ticket #232 class of bug).
               Selection is state here, so it is drawn from state. */
            .row.highlight .row-button {
                outline: 2px solid var(--pmd-gold-bright, #ffd54f);
                outline-offset: 1px;
            }

            .row.selected .row-button {
                background: rgba(128, 216, 255, 0.18);
                border-color: rgba(128, 216, 255, 0.6);
            }

            .thumb {
                /* Sized off the row's font, for the reason .row-button's
                   min-height is: a 20px swatch beside 30px text reads as a
                   mistake, and this panel's proportions are its text's. */
                width: 1.8em;
                height: 1.8em;
                flex: 0 0 auto;
                image-rendering: pixelated;
                object-fit: contain;
            }

            .thumb img {
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
                object-fit: contain;
            }

            /* An animated strip: show frame 0 and nothing else. The image is
               scaled by HEIGHT (one frame tall) and the box clips the rest of
               the strip off to the right. */
            .thumb.strip {
                overflow: hidden;
            }

            .thumb.strip img {
                width: auto;
                max-width: none;
                height: 100%;
            }

            /* A flower bed: the strip is five square frames, so the image is
               scaled by height and shifted three frames left to show the
               bloom. The petals layer is the same frame of the petals
               strip, multiplied by the bed colour and masked to its own
               pixels. */
            .thumb.flower {
                position: relative;
                overflow: hidden;
            }

            .thumb.flower img {
                width: auto;
                max-width: none;
                height: 100%;
                margin-left: -300%;
            }

            .thumb.flower .petals {
                position: absolute;
                inset: 0;
                background-size: 500% 100%;
                background-position: 75% 0;
                background-blend-mode: multiply;
                mask-size: 500% 100%;
                mask-position: 75% 0;
                mask-repeat: no-repeat;
                image-rendering: pixelated;
            }

            /* A colour SWATCH, with no text in it. The word that used to be
               here ("ART") was the only thing a player saw for a piece with
               no picture yet — "Wooden Chair just says art on it". The state
               is spelled out on the meta line instead, where it reads as a
               sentence and where a screen reader gets it too. The dashed edge
               is what says "not final", the way the plot's placeholder box
               does. */
            .thumb.placeholder {
                border: 1px dashed rgba(255, 255, 255, 0.55);
                border-radius: 2px;
            }

            /* One line, and NOT ellipsed: a furniture name is the only thing
               that tells a player which piece a row is, and "Ornate Wooden
               Bookcas…" is a row you cannot identify. appAutoScrollLine
               pans it and owns this element's overflow; the single line
               stays, because doc 29 §3.6 wants ONE row stride. */
            .row-name {
                flex: 1 1 auto;
                min-width: 0;
                line-height: 1.15;
                white-space: nowrap;
            }

            .row-layer,
            .row-count,
            .row-pending,
            .row-held {
                flex: 0 0 auto;
                font-size: calc(8px * var(--ui-font-scale, 1));
                line-height: 1.25;
                white-space: nowrap;
            }

            .row-layer,
            .row-count {
                color: rgba(255, 255, 255, 0.7);
            }

            .row-held {
                color: var(--pmd-info);
                border: 1px solid rgba(128, 216, 255, 0.6);
                border-radius: 3px;
                padding: 0 3px;
            }

            /* The piece's set, in words. It takes what is left of the line
               and pans (appAutoScrollLine), like a set's detail line on the
               Sets tab, so the row keeps its one stride. */
            .row-set {
                flex: 1 1 auto;
                min-width: 0;
                font-size: calc(8px * var(--ui-font-scale, 1));
                line-height: 1.25;
                white-space: nowrap;
                color: rgba(255, 255, 255, 0.7);
            }

            /* "no art yet", in words. A badge rather than a tint, because a
               state carried by colour alone is 1.4.1 — and because the tint
               IS the piece's own colour here, so there is no spare one. */
            /* A set's "missing: …" or "complete — …" line. The one meta
               item allowed to be long, so it takes the rest of the line and
               pans (appAutoScrollLine) rather than wrapping the row. */
            .row-set-detail {
                flex: 1 1 auto;
                min-width: 0;
                font-size: calc(8px * var(--ui-font-scale, 1));
                line-height: 1.25;
                white-space: nowrap;
                color: rgba(255, 255, 255, 0.7);
            }

            .row.complete .row-set-detail {
                color: #8fe08f;
            }

            /* The cursor row's "Place …": a badge like "in hand", one line,
               beside the text so the row stride does not change. Panned by
               appAutoScrollLine, never ellipsed: the piece's name is the
               point of it. */
            .row-action {
                flex: 0 1 auto;
                min-width: 0;
                max-width: 45%;
                white-space: nowrap;
                font-size: calc(8px * var(--ui-font-scale, 1));
                line-height: 1.25;
                color: var(--pmd-info);
                border: 1px solid rgba(128, 216, 255, 0.6);
                border-radius: 3px;
                padding: 0 3px;
            }

            .row-pending {
                color: #f0c987;
                border: 1px dashed rgba(240, 201, 135, 0.6);
                border-radius: 3px;
                padding: 0 3px;
            }

            /* The phone sheets' finger's targets for the Bag (_finger-sheet.scss
               names the sheets): 64 px tiles with 48 px pictures, 14 px names,
               44 px tabs and page chevrons, no text under 12 px. The list
               still pages (doc 29: a retro list has no scrollbar), and its
               rail's chevrons and the d-pad turn its pages. In the band sheet
               the editor's frame sets --ui-scale to 1, so each is real px. */
            @include finger.sheets(':host(.band-sheet)') {
                .row {
                    margin-bottom: calc(4px / var(--ui-scale, 1));
                }
                .row-button {
                    min-height: calc(64px / var(--ui-scale, 1));
                    gap: calc(10px / var(--ui-scale, 1));
                    padding: calc(6px / var(--ui-scale, 1)) calc(10px / var(--ui-scale, 1));
                    font-size: calc(14px / var(--ui-scale, 1));
                }
                .thumb {
                    width: calc(48px / var(--ui-scale, 1));
                    height: calc(48px / var(--ui-scale, 1));
                }
                :is(.row-layer, .row-count, .row-pending, .row-held, .row-set, .row-set-detail, .row-action),
                :is(.status, .palette-note, .row.empty) {
                    font-size: calc(12px / var(--ui-scale, 1));
                }
                .tabs {
                    --pmd-tab-font-size: calc(14px / var(--ui-scale, 1));
                    --pmd-tab-min-height: calc(44px / var(--ui-scale, 1));
                }
                /* The list's page chevrons: the rail's own floor. */
                app-pmd-cursor-rail {
                    --ui-target-min: calc(44px / var(--ui-scale, 1));
                }
            }

            /* About 844x300 (Safari on its side with its tab bar): a 64 px
               tile left the side sheets' list a sliver under their head, too
               short for one row. There the tiles are 44 px (2.5.5's floor)
               with 32 px pictures, and the room's count line ("Main Room, 0
               of 20 spaces used") is kept for a reader only: the room's name
               is the pressed room button above it. */
            @media (orientation: landscape) and (max-height: 340px) and (min-width: 601px) {
                :host(.docked) .row-button,
                :host(:not(.docked)) .row-button {
                    min-height: calc(44px / var(--ui-scale, 1));
                    padding-block: calc(2px / var(--ui-scale, 1));
                }
                :host(.docked) .thumb,
                :host(:not(.docked)) .thumb {
                    width: calc(32px / var(--ui-scale, 1));
                    height: calc(32px / var(--ui-scale, 1));
                }
                :host(.docked) .status,
                :host(:not(.docked)) .status {
                    position: absolute;
                    width: 1px;
                    height: 1px;
                    margin: 0;
                    overflow: hidden;
                    clip-path: inset(50%);
                    white-space: nowrap;
                }
            }
    `,
})
export class HomeEditorBagComponent {
    protected readonly store = inject(HomeEditorStore);
    private readonly trans = inject(TranslationService);
    private readonly assets = inject(AssetService);

    /** The docked (3D) copy's Bag: the strip's owner is the surface, and the phone sheets read it. */
    readonly docked = input(false);
    /** The 2D copy held upright, its panel the band sheet under the canvas (`HomeEditorComponent.bandSheet`). */
    readonly bandSheet = input(false);
    /** The strip's tabs: no Wall & floor on a friend plot. */
    readonly tabs = input.required<readonly PmdTab<BagTab>[]>();
    /** The tab showing. The editor's, because its keys and pad switch it too. */
    readonly activeTab = input.required<BagTab>();
    /** The Furniture tab's rows, as the editor's cursor and "yes" count them (`HomeEditorComponent.paletteRows`). */
    readonly paletteRows = input.required<readonly CatalogueRow[]>();
    /** The room's name, for the Bag's header line. */
    readonly roomName = input.required<string>();
    /** The room's slots, used and total, for the same line. */
    readonly slotParams = input.required<Record<string, string>>();

    /** A tab chosen on the strip (a tap, LB/RB, Q/E). */
    readonly tabChange = output<BagTab>();
    /** A Furniture row pressed: take that piece. */
    readonly take = output<string>();
    /** A Wall & floor row pressed: apply that swatch. */
    readonly swatch = output<string>();
    /** A Sets row pressed: take the set's first missing piece. */
    readonly takeFromSet = output<string>();

    /**
     * The list of the tab showing. It owns the cursor, the window and the
     * page counter; the editor drives it, because the editor owns the
     * input (doc 29 §7b).
     */
    readonly list = viewChild(PmdCursorListDirective);

    /** Rows whose CDN image 404s fall back to the labelled placeholder. */
    private readonly brokenAssets = signal<ReadonlySet<string>>(new Set());

    /** Did the docked palette leave an owned row out? Then its one line says why. */
    protected readonly paletteLeftOut = computed(() => this.paletteRows().length < this.store.catalogue().length);

    protected propUrl(baseTexture: string): string {
        return this.assets.getAssetUrl(`objects/${baseTexture}.png`);
    }

    /**
     * The debug-asset-map catalogue's broken-asset flagging (doc 22 §5.4):
     * a row whose CDN image 404s falls back to the labelled placeholder
     * rather than rendering a browser's broken-image glyph.
     */
    protected onBrokenAsset(furnitureId: string): void {
        this.brokenAssets.update(set => new Set([...set, furnitureId]));
    }

    protected isBroken(furnitureId: string): boolean {
        return this.brokenAssets().has(furnitureId);
    }

    /**
     * Does this row still have no picture? Either the registry never gave it
     * one (doc 22 §8's labelled placeholder) or the CDN 404'd the one it
     * named. The player does not care which; both draw the swatch and both
     * say "no art yet" in words.
     */
    protected isArtPending(row: CatalogueRow): boolean {
        return !row.def.baseTexture || this.isBroken(row.furnitureId);
    }

    /** A flower bed's stage-strip thumb (`flowerEditorThumb`), or null for any other row. */
    protected flowerThumb(furnitureId: string): FlowerEditorThumb | null {
        return flowerEditorThumb(furnitureId);
    }

    protected cssUrl(sheet: string): string {
        return `url("${this.propUrl(sheet)}")`;
    }

    protected tint(value: number): string {
        return `#${value.toString(16).padStart(6, '0')}`;
    }

    protected layerLabel(layer: string): string {
        return this.t(`story.home.layer.${layer}`);
    }

    protected sectionLabel(section: string): string {
        return this.t(`story.home.editor.section.${section}`);
    }

    /**
     * Accessible name carries the piece AND its layer, not the image (1.1.1)
     * — and, for a row with no art yet, the same words the badge shows. An
     * `aria-label` REPLACES the row's inner text for a screen reader, so a
     * state that lives only in the badge would be a state only sighted
     * players get. The piece's set comes last, in the same words the meta
     * line shows, so the name still leads (#4820 part 5).
     */
    protected rowLabel(row: CatalogueRow): string {
        const label = this.t('story.home.editor.row-label', {
            item: this.t(row.def.nameKey),
            layer: this.layerLabel(row.def.layer),
            count: String(row.owned),
        });
        // The art badge's comma predates the set; it stays where it was.
        const named = this.isArtPending(row) ? `${label}, ${this.t('story.home.editor.art-pending')}` : label;
        const setName = this.rowSetName(row);
        return setName ? `${named}${this.t('story.home.editor.sets.separator')}${setName}` : named;
    }

    /** "Woodland Cottage set", or null for a piece in no set (#4820 part 5). */
    protected rowSetName(row: CatalogueRow): string | null {
        const set = furnitureSetOf(row.furnitureId);
        return set ? this.t('story.home.editor.row-set', { set: this.t(set.nameKey) }) : null;
    }

    /** "3 / 4": distinct members placed, against what completes the set. */
    protected setProgress(row: FurnitureSetProgress): string {
        return this.t('story.home.editor.sets.progress', {
            placed: String(Math.min(row.placed.length, row.set.minPieces)),
            needed: String(row.set.minPieces),
        });
    }

    /** What the set still lacks, by name — or, once complete, what it gives the room. */
    protected setDetail(row: FurnitureSetProgress): string {
        if (row.complete) {
            return this.t('story.home.editor.sets.complete', { effect: this.t(row.set.effectKey) });
        }
        const names = row.missing.map(id => {
            const def = getFurnitureDef(id);
            return def ? this.t(def.nameKey) : id;
        });
        return this.t('story.home.editor.sets.missing', {
            items: names.join(this.t('story.home.editor.sets.separator')),
        });
    }

    /** "Place Honey Pot": what this row's "yes" puts in hand, or null when it would refuse. */
    protected setAction(row: FurnitureSetProgress): string | null {
        const id = this.store.takeableFrom(row);
        const def = id ? getFurnitureDef(id) : undefined;
        return def ? this.t('story.home.editor.sets.action', { item: this.t(def.nameKey) }) : null;
    }

    /**
     * The row's name, progress, detail and action in one. An aria-label
     * replaces the inner text, so the action is said on every row, which a
     * reader only hears on the focused one anyway.
     */
    protected setRowLabel(row: FurnitureSetProgress): string {
        const label = this.t('story.home.editor.sets.row-label', {
            set: this.t(row.set.nameKey),
            progress: this.setProgress(row),
            detail: this.setDetail(row),
        });
        const action = this.setAction(row);
        return action ? `${label}${this.t('story.home.editor.sets.separator')}${action}` : label;
    }

    protected swatchLabel(themeKey: string, section: string): string {
        return this.t('story.home.editor.swatch-label', {
            item: this.t(themeKey),
            section: this.sectionLabel(section),
        });
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
