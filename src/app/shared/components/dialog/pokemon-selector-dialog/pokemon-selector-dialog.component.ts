// dialog-pokemon-selector.component.ts
import type { OnInit, OnDestroy, AfterViewInit } from '@angular/core';
import {
    ChangeDetectionStrategy,
    Component,
    ChangeDetectorRef,
    inject,
    viewChild,
} from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective, LibOptionComponent, LibSelectComponent } from '@singularity/ngx-ui';
import { BehaviorSubject, Subject } from 'rxjs';
import type { PokemonVariant } from '../../../lib/dungeon/dungeon-player/pokemon-sprite-manager';
import { variantTraits } from '../../../lib/dungeon/dungeon-player/sprite-variant';
import { AppEvents, EventBus } from '../../../events';
import type { PokemonLoaderService } from '../../../lib/dungeon/dungeon-player/pokemon-loader.service';
import { DungeonLoaderService } from '../../../lib/dungeon/dungeon-renderer/dungeon-loader.service';
import type { PortraitVariant } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import type { CdkDragEnd } from '@angular/cdk/drag-drop';
import { CdkDrag, CdkDragHandle } from '@angular/cdk/drag-drop';
import { AssetService } from '../../../../core/services/asset.service';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { AutoScrollOverflowDirective } from '../../../directives/auto-scroll-overflow.directive';
import { PmdScrollShellComponent } from '../../scrollbar/pmd-scroll-shell.component';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../pmd-dialog-frame/pmd-dialog-scroll.directive';

export interface DialogPokemonSelectorData {
    currentPokemonId: string;
    allPokemonList: { id: string; name: string }[];
    loader: PokemonLoaderService;
    scene: Phaser.Scene;
    currentMapName: string; // NEW
}

interface PokemonDisplay {
    id: string;
    name: string;
    variants: PokemonVariant[];
    currentVariant: string;
    animations: string[];
    isLoading: boolean;

    portraits?: {
        variantId: string; // which variant we're showing portraits for
        variant?: PortraitVariant | null;
        traits: string[]; // display order
        selectedTrait?: string | null; // currently highlighted
    };
}

/** The eight facings the live preview can play an animation in. */
export const PREVIEW_DIRECTIONS = [
    { value: 'down', label: 'Down' },
    { value: 'down-right', label: 'Down-Right' },
    { value: 'right', label: 'Right' },
    { value: 'up-right', label: 'Up-Right' },
    { value: 'up', label: 'Up' },
    { value: 'up-left', label: 'Up-Left' },
    { value: 'left', label: 'Left' },
    { value: 'down-left', label: 'Down-Left' },
] as const;

type PreviewDirection = (typeof PREVIEW_DIRECTIONS)[number]['value'];

/**
 * The `?debug` Pokémon picker (F-key in a dungeon): swap the leader's
 * species, coat and dungeon tileset, and play any animation or particle on
 * the live sprite.
 *
 * A WINDOW rather than a modal panel: it opens unscaled (`scaled: false`,
 * real px) at the full viewport, and the header drags it while the corner
 * grip resizes it, with both persisted. The retro chrome is still the one
 * frame (`app-pmd-dialog-frame`), filling that window; see the styles for
 * the two places the frame's own sizing is overridden to let it.
 */
@Component({
    selector: 'app-dialog-pokemon-selector',
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: true,
    imports: [
        AsyncPipe,
        CdkDrag,
        CdkDragHandle,
        LibGameButtonDirective,
        LibSelectComponent,
        LibOptionComponent,
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
        PmdScrollShellComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        AutoScrollOverflowDirective,
    ],
    template: `
        <div
            class="pokemon-selector-dialog"
            cdkDrag
            [cdkDragBoundary]="'body'"
            [cdkDragRootElement]="'.cdk-overlay-pane'"
            [cdkDragFreeDragPosition]="savedPos"
            (cdkDragEnded)="onDragEnd($event)">
            <!-- scroll="child": the details pane is the one scroller. The
                 species list beside it windows its rows instead (a cursor
                 list), which is doc 29 §8's chooser/transcript split. -->
            <app-pmd-dialog-frame label="Pokemon Selector" scroll="child" size="full">
                <div class="dialog-header" pmdDialogHeader cdkDragHandle>
                    <h2 class="title">Pokemon Selector</h2>
                    <div class="header-actions">
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="window-btn"
                            (click)="toggleMaximize()"
                            [attr.aria-label]="maximized ? 'Restore window size' : 'Maximize'"
                            [title]="maximized ? 'Restore' : 'Maximize'">
                            {{ maximized ? '❐' : '⛶' }}
                        </button>
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="window-btn"
                            (click)="close()"
                            aria-label="Close">
                            ✕
                        </button>
                    </div>
                </div>

                <details class="panel dungeon-details">
                    <summary>
                        <h4>Dungeon: {{ selectedMapName }}</h4>
                    </summary>

                    <div class="dungeon-picker">
                        <!-- Narrows the map list below; a plain text field,
                             which the lib rules leave native. -->
                        <input
                            #mapSearch
                            class="dungeon-search"
                            type="text"
                            aria-label="Search maps"
                            placeholder="Search maps..."
                            [value]="mapQuery"
                            (input)="onMapQuery(mapSearch.value)" />

                        <lib-select
                            class="dungeon-select"
                            aria-label="Dungeon map"
                            placeholder="Pick a map"
                            [value]="selectedMapName"
                            (valueChange)="onMapChosen($event)">
                            @for (m of filteredMaps; track m) {
                                <lib-option [value]="m">{{ m }}</lib-option>
                            }
                        </lib-select>

                        <div class="status" role="status">
                            @switch (mapCheck.state) {
                                @case ('checking') {
                                    <span class="checking">Checking…</span>
                                }
                                @case ('ok') {
                                    <span class="ok">✓ available</span>
                                }
                                @case ('missing') {
                                    <span class="missing">✗ missing</span>
                                }
                            }
                        </div>
                    </div>
                </details>

                @if ((loading$ | async) === false) {
                    <div class="dialog-content">
                        <div class="pokemon-grid">
                            <div class="pokemon-list">
                                <h3>Available Pokemon</h3>
                                <!-- The chooser half is a cursor list (doc 29 §7a):
                                     one control a row, so a window and a rail rather
                                     than a scrollbar. The details pane beside it is
                                     PROSE and keeps scrolling — §8's rule, and the
                                     reason this dialog ends up with one of each. -->
                                <ul
                                    class="panel pokemon-items"
                                    [appPmdCursorList]="availablePokemon"
                                    pageSize="auto"
                                    #list="appPmdCursorList"
                                    ariaLabel="Available Pokemon">
                                    @for (slot of list.window(); track slot.item.id) {
                                        <li [appPmdCursorRow]="slot">
                                            <button
                                                type="button"
                                                libGameBtn
                                                variant="secondary"
                                                class="pokemon-item"
                                                [attr.aria-pressed]="selectedPokemon?.id === slot.item.id"
                                                [attr.aria-current]="slot.active ? 'true' : null"
                                                [attr.tabindex]="slot.active ? 0 : -1"
                                                (focus)="list.pointTo(slot.index)"
                                                (click)="selectPokemon(slot.item)">
                                                <span class="pokemon-id" appAutoScrollLine>#{{ slot.item.id }}</span>
                                                <span class="pokemon-name" appAutoScrollLine>{{ slot.item.name }}</span>
                                                @if (slot.item.isLoading) {
                                                    <span class="mini-spinner" aria-label="Loading…"></span>
                                                }
                                            </button>
                                        </li>
                                    }
                                </ul>
                                <app-pmd-cursor-rail [list]="list" />
                            </div>

                            <app-pmd-scroll-shell>
                                <div class="pokemon-details" appPmdDialogScroll>
                                    @if (selectedPokemon; as pokemon) {
                                        <div class="details-header">
                                            <h3>{{ pokemon.name }} Details</h3>
                                            <button
                                                type="button"
                                                libGameBtn
                                                class="apply-btn"
                                                (click)="applySelection()"
                                                [disabled]="pokemon.isLoading">
                                                Apply to Game
                                            </button>
                                        </div>

                                        @if (pokemon.variants.length > 0) {
                                            <div class="panel">
                                                <h4>Variants</h4>
                                                <div class="variant-buttons">
                                                    @for (variant of pokemon.variants; track variant.id) {
                                                        <button
                                                            type="button"
                                                            libGameBtn
                                                            variant="secondary"
                                                            class="variant-btn"
                                                            [attr.aria-pressed]="pokemon.currentVariant === variant.id"
                                                            (click)="selectVariant(variant.id)"
                                                            [disabled]="pokemon.isLoading">
                                                            {{ getVariantLabel(variant) }}
                                                        </button>
                                                    }
                                                </div>
                                            </div>
                                        }

                                        <div class="panel">
                                            <h4>Animations</h4>
                                            <div class="animation-grid">
                                                @for (anim of pokemon.animations; track anim) {
                                                    <button
                                                        type="button"
                                                        libGameBtn
                                                        variant="secondary"
                                                        class="animation-btn"
                                                        (click)="playAnimation(anim)"
                                                        [disabled]="pokemon.isLoading">
                                                        {{ anim }}
                                                    </button>
                                                }
                                            </div>
                                            <h4>Particles</h4>
                                            <div class="particle-grid">
                                                @for (p of allParticles; track p.key) {
                                                    <div class="particle-item">
                                                        <span class="particle-name">{{ p.key }}</span>
                                                        <div class="particle-actions">
                                                            <button
                                                                type="button"
                                                                libGameBtn
                                                                variant="secondary"
                                                                class="mini-btn"
                                                                (click)="playParticleOnce(p.key)">
                                                                Once
                                                            </button>
                                                            <button
                                                                type="button"
                                                                libGameBtn
                                                                variant="secondary"
                                                                class="mini-btn"
                                                                (click)="playParticleTimed(p.key, 2000)">
                                                                2s
                                                            </button>
                                                            <button
                                                                type="button"
                                                                libGameBtn
                                                                variant="secondary"
                                                                class="mini-btn"
                                                                (click)="playParticleTo(p.key)">
                                                                To(3)
                                                            </button>
                                                        </div>
                                                    </div>
                                                }
                                            </div>
                                        </div>

                                        <div class="panel">
                                            <h4>Live Preview</h4>
                                            <div class="preview-info">
                                                <p>
                                                    The selected animation will play on your character in the game.
                                                </p>
                                                <div class="preview-controls">
                                                    <lib-select
                                                        class="direction-select"
                                                        aria-label="Facing"
                                                        [value]="currentDirection"
                                                        (valueChange)="onDirectionChosen($event)">
                                                        @for (d of directions; track d.value) {
                                                            <lib-option [value]="d.value">{{ d.label }}</lib-option>
                                                        }
                                                    </lib-select>
                                                </div>
                                            </div>
                                        </div>

                                        @if (pokemon.portraits; as portraits) {
                                            @if (portraits.traits.length) {
                                                <div class="panel">
                                                    <h4>Portraits</h4>

                                                    <div class="portrait-grid">
                                                        @for (trait of portraits.traits; track trait) {
                                                            <button
                                                                type="button"
                                                                libGameBtn
                                                                variant="card"
                                                                class="portrait-btn"
                                                                [attr.aria-pressed]="portraits.selectedTrait === trait"
                                                                (click)="selectPortraitTrait(trait)"
                                                                [disabled]="pokemon.isLoading"
                                                                [title]="trait">
                                                                <img
                                                                    [src]="portraitImgUrl(pokemon, trait)!"
                                                                    [alt]="trait"
                                                                    width="40"
                                                                    height="40"
                                                                    loading="lazy" />
                                                                <span class="trait-label" appAutoScrollLine>{{ trait }}</span>
                                                            </button>
                                                        }
                                                    </div>

                                                    <!-- Which variant the portraits come from (useful when fallback kicked in) -->
                                                    <div class="portrait-variant-hint">
                                                        <small>From variant: {{ portraits.variantId }}</small>
                                                    </div>
                                                </div>
                                            }
                                        }
                                    }
                                </div>
                            </app-pmd-scroll-shell>
                        </div>
                    </div>
                }

                @if (loading$ | async) {
                    <div class="loading-overlay">
                        <div class="spinner"></div>
                        <p>Loading Pokemon data...</p>
                    </div>
                }
            </app-pmd-dialog-frame>
        </div>
    `,
    styles: [
        `
            /* Colours are tokens throughout (styles.scss): the frame's navy
               and white text, --hud-panel-* for the inset wells and rules,
               --pmd-gold for headings, the status accents for the map check.
               Focus, hover and selected are the lib's (libGameBtn with
               aria-pressed, the global gold ring), never restyled here. */

            /* An unscaled pane (scaled: false), so no zoom to undo: the
               frame's viewport-relative caps (its head and foot, in dvh)
               must read the real viewport. */
            :host {
                display: block;
                --ui-dialog-zoom-inv: 1;
            }

            /* Screen-space dialog (scaled:false — no --ui-magnification, so no
               zoom-inv compensation). Defaults to all the room a dialog
               gets (--pmd-dialog-room-w/h: the viewport inside the overlay
               gutter and safe area) for maximum working space; the resize
               grip + header drag make it a
               window, and the applied size persists (see ngAfterViewInit).
               container-type lets the layout below restack against the
               dialog's own width — so shrinking the window (or a phone
               screen) reflows the same way. */
            .pokemon-selector-dialog {
                width: var(--pmd-dialog-room-w, 100vw);
                height: var(--pmd-dialog-room-h, 100dvh);
                max-width: var(--pmd-dialog-room-w, 100vw);
                max-height: var(--pmd-dialog-room-h, 100dvh);
                min-width: 320px;
                min-height: 280px;
                display: flex;
                resize: both; /* shows the bottom-right grip */
                /* resize needs overflow ≠ visible, but the root must never
                   be a second scroller on top of the inner lists — the flex
                   children manage their own overflow */
                overflow: hidden;
                flex-direction: column;
                container-type: inline-size;
            }

            /* The frame fills the window instead of sizing itself. Its caps
               (96dvw x 92dvh) are lifted because the window IS the cap here,
               and the height is important because the frame holds an inline
               height while its content settles (FrameHeightSmoother): that
               hold would otherwise pin it where it was when the grip resizes
               the window around it. */
            app-pmd-dialog-frame.size-full {
                flex: 1;
                width: 100%;
                height: 100% !important;
                max-width: none;
                max-height: none;
            }

            .dialog-header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 12px;
                padding: 4px 4px 8px;
                border-bottom: var(--hud-panel-border);
                cursor: move;
            }

            .dialog-header .title {
                margin: 0;
                font-size: 20px;
                font-weight: normal;
            }

            .header-actions {
                display: flex;
                gap: 4px;
            }

            .window-btn {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 36px;
                height: 36px;
                padding: 6px;
                font-size: 18px;
            }

            /* The inset well every section sits in. */
            .panel {
                background: var(--hud-panel-bg);
                border-radius: 6px;
                padding: 12px;
            }

            h3,
            h4 {
                color: var(--pmd-gold);
                font-weight: normal;
            }

            .dungeon-details {
                margin-top: 8px;
            }

            .dungeon-details > summary {
                cursor: pointer;
                list-style-position: inside;
            }

            .dungeon-details > summary h4 {
                display: inline;
                margin: 0;
                font-size: 14px;
            }

            .dungeon-details[open] > summary {
                margin-bottom: 8px;
            }

            .dungeon-picker {
                display: grid;
                grid-template-columns: 1fr auto;
                gap: 8px 12px;
                align-items: center;
            }

            .dungeon-search,
            .dungeon-select,
            .direction-select {
                box-sizing: border-box;
                background: var(--hud-panel-bg);
                border: var(--hud-panel-border);
                border-radius: 4px;
                color: inherit;
                font: inherit;
            }

            .dungeon-search {
                grid-column: 1 / -1;
                padding: 6px 10px;
            }

            .dungeon-select {
                grid-column: 1 / 2;
            }

            .direction-select {
                width: 200px;
                max-width: 100%;
            }

            .status {
                grid-column: 2 / 3;
                display: flex;
                gap: 8px;
            }

            .status .checking {
                color: var(--pmd-info);
            }

            .status .ok {
                color: var(--pmd-ok);
            }

            .status .missing {
                color: var(--pmd-warn);
            }

            /* Narrow window/phone: the two-column grid stacks — list on top
               (capped) and details below, both independently scrollable.
               Doubled selectors out-specify the base rules declared later in
               this stylesheet (same-specificity source order would lose). */
            @container (max-width: 720px) {
                .dialog-content .pokemon-grid {
                    grid-template-columns: 1fr;
                    grid-template-rows: minmax(120px, 30%) 1fr;
                }

                .pokemon-details .details-header {
                    flex-wrap: wrap;
                }
            }

            .dialog-content {
                flex: 1;
                min-height: 0;
                overflow: hidden;
                padding-top: 12px;
            }

            .pokemon-grid {
                display: grid;
                grid-template-columns: 250px 1fr;
                gap: 20px;
                height: 100%;
            }

            /* The items list below owns the rows; this column must not be
               a scroller itself or the two stack into double scrollbars. */
            .pokemon-list {
                display: flex;
                flex-direction: column;
                height: 100%;
                min-height: 0;
                overflow: hidden;
            }

            .pokemon-list h3 {
                margin: 0 0 12px 0;
                font-size: 16px;
            }

            /* No scroller: the cursor list host-binds overflow: hidden plus
               flex: 1 1 0 and renders exactly the rows that fit
               (pageSize="auto"). The box it measures is .pokemon-list's
               height: 100%, which is definite and does not come from these
               rows — the one thing the measurement needs (doc 29 §3.6). */
            .pokemon-items {
                list-style: none;
                margin: 0;
                padding: 8px;
            }

            /* Uniform by arithmetic (doc 29 §6.1): 14 x 1 + 16 padding + 2
               border = 32, plus the 4px margin gives a 36px stride. Nothing
               wraps — one taller row desynchronises the measured window from
               what it measured. */
            .pokemon-item {
                display: flex;
                align-items: center;
                width: 100%;
                box-sizing: border-box;
                min-height: 32px;
                padding: 8px 12px;
                margin-bottom: 4px;
                text-align: left;
            }

            /* One line each, panned rather than ellipsed
               (appAutoScrollLine owns their overflow): the species name is
               the whole row, and the rows are windowed so neither may wrap
               to a second line. */
            .pokemon-id,
            .pokemon-name {
                white-space: nowrap;
                line-height: 1;
            }

            .pokemon-id {
                opacity: 0.75;
                font-size: 12px;
                margin-right: 12px;
                font-family: monospace;
            }

            .pokemon-name {
                font-size: 14px;
            }

            /* The one scroller (marked appPmdDialogScroll; its bar is the
               shell's). */
            .pokemon-details {
                display: flex;
                flex-direction: column;
                gap: 16px;
                min-height: 0;
                overflow-y: auto;
            }

            .details-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
            }

            .pokemon-details h3 {
                margin: 0;
                font-size: 18px;
            }

            .pokemon-details h4 {
                margin: 0 0 8px 0;
                font-size: 14px;
            }

            .apply-btn {
                padding: 10px 24px;
                font-size: 14px;
            }

            .variant-buttons {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
            }

            .variant-btn {
                padding: 6px 12px;
                font-size: 12px;
            }

            .animation-grid {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(100px, 1fr));
                gap: 8px;
                margin-bottom: 12px;
            }

            .animation-btn {
                padding: 8px;
                font-size: 12px;
            }

            .particle-grid {
                display: grid;
                grid-template-columns: 1fr;
                gap: 6px;
            }

            .particle-item {
                display: grid;
                grid-template-columns: 1fr auto;
                align-items: center;
                gap: 8px;
                border: var(--hud-panel-border);
                border-radius: 6px;
                padding: 6px 8px;
            }

            .particle-name {
                font-size: 12px;
            }

            .particle-actions {
                display: flex;
                gap: 6px;
            }

            .mini-btn {
                padding: 6px 8px;
                font-size: max(var(--ui-text-floor, 0px), 11px);
            }

            .preview-info {
                font-size: 13px;
            }

            .preview-info p {
                margin: 0 0 12px 0;
                opacity: 0.75;
            }

            .preview-controls {
                display: flex;
                gap: 12px;
                align-items: center;
            }

            .portrait-grid {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
                gap: 8px;
            }

            .portrait-btn {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 6px;
                padding: 8px;
            }

            .portrait-btn img {
                image-rendering: pixelated;
                width: 40px;
                height: 40px;
            }

            /* A variant's name under its portrait: one line inside a 72px
               box, panned rather than ellipsed (appAutoScrollLine, which
               owns the overflow) — the trait name is what the button means,
               and "shiny_fem…" and "shiny_fema…" are the same button. */
            .trait-label {
                font-size: max(var(--ui-text-floor, 0px), 11px);
                opacity: 0.75;
                max-width: 72px;
                white-space: nowrap;
            }

            .portrait-variant-hint {
                margin-top: 8px;
                opacity: 0.75;
            }

            /* Both spinners: a gold arc, no track. */
            .mini-spinner,
            .spinner {
                border-style: solid;
                border-color: transparent;
                border-top-color: var(--pmd-gold);
                border-radius: 50%;
                display: inline-block;
            }

            .mini-spinner {
                margin-left: 8px;
                width: 12px;
                height: 12px;
                border-width: 2px;
                animation: spin 0.8s linear infinite;
            }

            .loading-overlay {
                position: absolute;
                inset: 0;
                background: var(--hud-panel-bg);
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
            }

            .spinner {
                width: 48px;
                height: 48px;
                border-width: 4px;
                animation: spin 1s linear infinite;
            }

            @keyframes spin {
                to {
                    transform: rotate(360deg);
                }
            }
        `,
    ],
})
export class DialogPokemonSelectorComponent implements OnInit, OnDestroy, AfterViewInit {
    data = inject<DialogPokemonSelectorData>(DIALOG_DATA);
    private dungeons = inject(DungeonLoaderService);

    private dialogRef = inject(DialogRef);
    private cdr = inject(ChangeDetectorRef);
    private portraits = inject(PortraitLoaderService);
    private assetService = inject(AssetService);
    loading$ = new BehaviorSubject(true);
    availablePokemon: PokemonDisplay[] = [];
    selectedPokemon: PokemonDisplay | null = null;
    readonly directions = PREVIEW_DIRECTIONS;
    currentDirection: PreviewDirection = 'down';
    currentAnimation = 'Walk';
    mapQuery = '';
    filteredMaps: string[] = [];
    readonly drag = viewChild(CdkDrag);
    savedPos = JSON.parse(localStorage.getItem('pokeDialogPos') ?? '{"x":0,"y":0}');
    /** null = never resized → full-screen default (maximized). */
    savedSize: { w: number; h: number } | null = JSON.parse(
        localStorage.getItem('pokeDialogSize') ?? 'null',
    );
    maximized = !this.savedSize;

    private destroy$ = new Subject<void>();
    private previewSprite?: Phaser.GameObjects.Sprite;
    private previewShadow?: Phaser.GameObjects.Sprite;
    availableMaps = [
        'AmpPlains',
        'AppleWoods',
        'BarrenValley',
        'BeachCave',
        'BrineCave',
        'BuriedRelic1',
        'BuriedRelic2',
        'BuriedRelic3',
        'ChasmCave1',
        'ChasmCave2',
        'ConcealedRuins',
        'CraggyCoast',
        'CrystalCave1',
        'CrystalCave2',
        'CrystalCrossing',
        'DarkCrater',
        'DarkHill1',
        'DarkHill2',
        'DarkIceMountain',
        'DarkIceMountainPeak',
        'DarkWasteland',
        'DarknightRelic',
        'DeepBoulderQuarry',
        'DeepDarkCrater',
        'DeepDuskForest1',
        'DeepDuskForest2',
        'DeepLimestoneCavern',
        'DeepSealedRuin',
        'DesertRegion',
        'DrenchedBluff',
        'DuskForest1',
        'DuskForest2',
        'ElectricMaze',
        'FarAmpPlains',
        'FinalMaze2',
        'FoggyForest',
        'ForestPath',
        'FrostyForest',
        'FutureTemporalSpire',
        'FutureTemporalTower',
        'GoldenChamber',
        'GrassMaze',
        'GreatCanyon',
        'HiddenHighland',
        'HiddenLand',
        'HowlingForest1',
        'HowlingForest2',
        'IceAegisCave',
        'IceMaze',
        'IcicleForest',
        'JoyousTower',
        'LapisCave',
        'LightningField',
        'LimestoneCavern',
        'LowerBrineCave',
        'LushPrairie',
        'MagmaCavern2',
        'MagmaCavern3',
        'MeteorCave',
        'MiracleSea',
        'MoonlitCourtyard',
        'MtBlaze',
        'MtBristle',
        'MtFaraway2',
        'MtFaraway4',
        'MtFreeze',
        'MtHorn',
        'MtSteel1',
        'MtSteel2',
        'MtThunder',
        'MtThunderPeak',
        'MtTravail',
        'MurkyCave',
        'MurkyForest',
        'MysteryJungle1',
        'MysteryJungle2',
        'MystifyingForest',
        'NorthernDesert1',
        'NorthernDesert2',
        'NorthernRange1',
        'NorthernRange2',
        'NorthwindField',
        'PitfallValley1',
        'PoisonMaze',
        'PurityForest2',
        'PurityForest4',
        'PurityForest6',
        'PurityForest7',
        'QuicksandCave',
        'QuicksandPit',
        'QuicksandUnused',
        'RescueTeamMaze',
        'RockAegisCave',
        'RockMaze',
        'RockPathRB',
        'RockPathTDS',
        'SealedRuin',
        'SidePath',
        'SilentChasm',
        'SkyPeak4thPass',
        'SkyPeak7thPass',
        'SkyPeakSummitPass',
        'SkyTower',
        'SnowPath',
        'SolarCave1',
        'SouthernCavern1',
        'SouthernCavern2',
        'SouthernJungle',
        'SpacialCliffs',
        'SpacialRift1',
        'SpacialRift2',
        'SteamCave',
        'SteelAegisCave',
        'StormySea1',
        'StormySea2',
        'SurroundedSea',
        'TemporalSpire',
        'TemporalTower',
        'TemporalUnused',
        'TestDungeon',
        'TheNightmare',
        'ThunderwaveCave',
        'TinyMeadow',
        'TinyWoods',
        'TreeshroudForest1',
        'TreeshroudForest2',
        'UnusedBrineCave',
        'UnusedSteamCave',
        'UnusedWaterfallPond',
        'UproarForest',
        'VastIceMountain',
        'VastIceMountainPeak',
        'WaterMaze',
        'WaterfallCave',
        'WaterfallPond',
        'WesternCave1',
        'WesternCave2',
        'WishCave1',
        'WishCave2',
        'WorldAbyss2',
        'WyvernHill',
        'ZeroIsleEast3',
        'ZeroIsleEast4',
        'ZeroIsleSouth1',
        'ZeroIsleSouth2',
    ];
    mapCheck: { state: 'idle' | 'checking' | 'ok' | 'missing'; msg?: string } = { state: 'idle' };
    selectedMapName: string;
    private ro?: ResizeObserver;
    allParticles: { key: string; dirs: string[] }[] = [];

    constructor() {
        this.selectedMapName = this.data.currentMapName;
        // A drag position saved on a large screen can shove the whole window
        // off a small one. CDK centers the pane, so the drag position is an
        // offset FROM CENTER — the dialog stays fully on-screen only within
        // ±(viewport − effective size)/2 on each axis.
        const effW = Math.min(this.savedSize?.w ?? Infinity, window.innerWidth);
        const effH = Math.min(this.savedSize?.h ?? Infinity, window.innerHeight);
        const maxX = Math.max((window.innerWidth - effW) / 2, 0);
        const maxY = Math.max((window.innerHeight - effH) / 2, 0);
        this.savedPos = this.maximized
            ? { x: 0, y: 0 }
            : {
                  x: Math.min(Math.max(this.savedPos.x, -maxX), maxX),
                  y: Math.min(Math.max(this.savedPos.y, -maxY), maxY),
              };
    }

    ngAfterViewInit() {
        const el = document.querySelector('.pokemon-selector-dialog') as HTMLElement;
        if (!el) return;

        // Restore last size, clamped to the CURRENT viewport — a 1280×720
        // saved on desktop must not overflow a phone. Un-resized (or maximized
        // last time) → keep the full-screen CSS default.
        if (this.savedSize) this.applySize(el, this.savedSize.w, this.savedSize.h);

        if (typeof ResizeObserver === 'undefined') return; // jsdom
        this.ro = new ResizeObserver(entries => {
            const r = entries[0].contentRect;
            if (r.width === 0 || r.height === 0) return;
            // Within a few px of the viewport = maximized; persist that as
            // "no explicit size" so the next open is full-screen again
            const fullW = window.innerWidth - r.width < 8;
            const fullH = window.innerHeight - r.height < 8;
            this.maximized = fullW && fullH;
            if (this.maximized) {
                localStorage.removeItem('pokeDialogSize');
                this.savedSize = null;
            } else {
                this.savedSize = { w: Math.round(r.width), h: Math.round(r.height) };
                localStorage.setItem('pokeDialogSize', JSON.stringify(this.savedSize));
            }
            this.cdr.markForCheck();
        });
        this.ro.observe(el);
    }

    toggleMaximize() {
        const el = document.querySelector('.pokemon-selector-dialog') as HTMLElement;
        if (!el) return;
        if (this.maximized) {
            // Restore to a comfortable window (or the last non-max size)
            const w = this.savedSize?.w ?? Math.round(window.innerWidth * 0.8);
            const h = this.savedSize?.h ?? Math.round(window.innerHeight * 0.8);
            this.applySize(el, w, h);
        } else {
            el.style.width = '';
            el.style.height = '';
            this.drag()?.setFreeDragPosition({ x: 0, y: 0 });
            localStorage.setItem('pokeDialogPos', '{"x":0,"y":0}');
        }
        // the ResizeObserver updates `maximized` + persistence from the result
    }

    private applySize(el: HTMLElement, w: number, h: number) {
        el.style.width = Math.min(w, window.innerWidth) + 'px';
        el.style.height = Math.min(h, window.innerHeight) + 'px';
    }

    onDragEnd(ev: CdkDragEnd) {
        const pos = ev.source.getFreeDragPosition();
        localStorage.setItem('pokeDialogPos', JSON.stringify(pos));
    }

    private async loadPortraitsForSelected(): Promise<void> {
        if (!this.selectedPokemon) return;
        const { id, currentVariant } = this.selectedPokemon;

        // Resolve to manifest’s real key + variant (e.g. "0000/0001")
        const { variantId, variant } = await this.portraits.getTraitsForVariant(id, currentVariant);

        console.info(variantId, variant);
        // If we already have portraits for the same resolved variant (or same path), do nothing
        const already =
            this.selectedPokemon.portraits &&
            this.selectedPokemon.portraits.variantId === variantId &&
            this.selectedPokemon.portraits.variant?.path === variant?.path;

        if (already) {
            this.cdr.markForCheck();
            return;
        }

        const traits = variant?.traits ?? [];
        this.selectedPokemon.portraits = {
            variantId,
            variant,
            traits,
            selectedTrait: traits[0] ?? null,
        };

        // Warm once per (pokemon, variant.path). Internally no-ops if already warmed.
        if (variant) await this.portraits.ensureVariantImages(id, variant);

        this.cdr.markForCheck();
    }

    async verifyMap() {
        if (!this.selectedMapName) {
            this.mapCheck = { state: 'idle' };
            return;
        }
        this.mapCheck = { state: 'checking' };
        const ok = await this.dungeons.exists(this.selectedMapName);
        this.mapCheck = ok
            ? { state: 'ok' }
            : { state: 'missing', msg: 'No atlas in tilesets folder' };
        this.cdr.markForCheck();
    }

    ngOnInit() {
        void this.initializePokemonList();
        // after pokemon UI init, fetch particles manifest via a quick HEAD+fetch or expose a ParticleLoaderService in the dialog
        void fetch(this.assetService.getAssetUrl('particle/manifest.json'))
            .then(r => r.json())
            .then((m: unknown) => {
                this.allParticles = ((m as { particles?: unknown[] }).particles ?? []).map(
                    (p: unknown) => ({
                        key: (p as { key: string }).key,
                        dirs: (p as { row_directions?: string[] }).row_directions ?? ['down'],
                    }),
                );
                this.cdr.markForCheck();
            });
        this.filteredMaps = [...this.availableMaps];
    }

    playParticle(key: string) {
        EventBus.emit(AppEvents.PLAY_PARTICLE, {
            key,
            direction: this.currentDirection,
        });
    }

    onMapQuery(query: string) {
        this.mapQuery = query;
        this.filterMaps();
    }

    /** The map list's pick; `lib-select` emits its option's value untyped. */
    onMapChosen(value: unknown) {
        if (typeof value !== 'string' || value === this.selectedMapName) return;
        this.selectedMapName = value;
        void this.verifyMap();
    }

    onDirectionChosen(value: unknown) {
        const direction = PREVIEW_DIRECTIONS.find(d => d.value === value)?.value;
        if (!direction || direction === this.currentDirection) return;
        this.currentDirection = direction;
        this.updatePreviewDirection();
    }

    filterMaps() {
        const q = this.mapQuery.toLowerCase();
        this.filteredMaps = this.availableMaps.filter(m => m.toLowerCase().includes(q));
        this.cdr.markForCheck(); // OnPush
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
        this.cleanupPreview();
        this.ro?.disconnect();
    }

    private async initializePokemonList() {
        this.loading$.next(true);

        for (const p of this.data.allPokemonList) {
            const loaded = this.data.loader.getLoadedPokemon(p.id);
            const display: PokemonDisplay = {
                id: p.id,
                name: p.name,
                variants: loaded?.manager?.getAvailableVariants() ?? [],
                currentVariant: loaded?.manager?.getCurrentVariant()?.id ?? '0000',
                animations: loaded?.manager?.getAnimationNames() ?? [],
                isLoading: false,
            };
            this.availablePokemon.push(display);
        }

        // preselect current
        this.selectedPokemon =
            this.availablePokemon.find(x => x.id === this.data.currentPokemonId) ?? null;

        this.loading$.next(false);
        this.cdr.markForCheck();
    }

    async selectPokemon(pokemon: PokemonDisplay) {
        this.selectedPokemon = pokemon;

        // If not loaded yet, lazy-load now
        const already = this.data.loader.getLoadedPokemon(pokemon.id)?.manager;
        if (!already) {
            pokemon.isLoading = true;
            this.cdr.markForCheck();

            // Deliberately UNNARROWED, unlike every other load site: this
            // dialog is the animation browser — it lists
            // `getAnimationNames()` and previews them, so a set that left
            // any out would be a list with holes in it. The player opened
            // it to look at all thirty-five.
            const mgr = await this.data.loader.loadPokemon(
                this.data.scene,
                pokemon.id,
                pokemon.name,
            );

            pokemon.isLoading = false;

            if (mgr) {
                pokemon.variants = mgr.getAvailableVariants();
                pokemon.currentVariant = mgr.getCurrentVariant()?.id ?? '0000';
                pokemon.animations = mgr.getAnimationNames();
            }
            this.cdr.markForCheck();
        } else {
            // refresh display from existing manager
            pokemon.variants = already.getAvailableVariants();
            pokemon.currentVariant = already.getCurrentVariant()?.id ?? '0000';
            pokemon.animations = already.getAnimationNames();
            this.cdr.markForCheck();
        }
        await this.loadPortraitsForSelected();
    }

    selectPortraitTrait(trait: string) {
        if (!this.selectedPokemon?.portraits) return;
        this.selectedPokemon.portraits.selectedTrait = trait;
        this.cdr.markForCheck();
    }

    // Build portrait image URL
    portraitImgUrl(p: PokemonDisplay, trait: string): string | null {
        const info = p.portraits;
        if (!info?.variant) return null;
        return this.portraits.buildImageUrl(p.id, info.variant, trait);
    }

    async selectVariant(variantId: string) {
        if (!this.selectedPokemon) return;
        const mgr = this.data.loader.getLoadedPokemon(this.selectedPokemon.id)?.manager;
        if (!mgr) return;

        this.selectedPokemon.isLoading = true;
        this.cdr.markForCheck();

        await mgr.switchVariant(variantId);
        this.selectedPokemon.currentVariant = variantId;
        this.selectedPokemon.animations = mgr.getAnimationNames();

        await this.loadPortraitsForSelected();

        this.selectedPokemon.isLoading = false;
        this.cdr.markForCheck();
    }

    playAnimation(animName: string) {
        this.currentAnimation = animName;

        // Send event to play animation on the actual player
        EventBus.emit(AppEvents.PLAY_ANIMATION, {
            animationName: animName,
            direction: this.currentDirection,
        });
    }

    updatePreviewDirection() {
        // Update direction and replay current animation
        if (this.currentAnimation !== 'Walk') {
            this.playAnimation(this.currentAnimation);
        }
    }

    private cleanupPreview() {
        // No longer needed as we're using the actual player
    }

    /** Read off the variant's name, as every coat decision is (`variantTraits`). */
    getVariantLabel(variant: PokemonVariant): string {
        const traits = variantTraits(variant);
        if (!traits.shiny && !traits.mega && !traits.female && !traits.otherForm) return 'Base';
        return (variant.name || variant.id)
            .replace(/_/g, ' ')
            .replace(/\bShiny\b/i, '✨ Shiny')
            .replace(/\bFemale\b/i, '♀');
    }

    applySelection() {
        if (this.selectedPokemon) {
            EventBus.emit(AppEvents.POKEMON_CHANGED, {
                pokemonId: this.selectedPokemon.id,
                variantId: this.selectedPokemon.currentVariant,
                // portraitTrait: this.selectedPokemon.portraits?.selectedTrait ?? null,
                // portraitVariantId: this.selectedPokemon.portraits?.variantId ?? null,
            });
        }
        if (
            this.selectedMapName &&
            this.selectedMapName !== this.data.currentMapName &&
            this.mapCheck.state !== 'missing'
        ) {
            EventBus.emit(AppEvents.DUNGEON_CHANGED, {
                mapName: this.selectedMapName,
            });
        }
        // this.close();
    }

    close() {
        this.dialogRef.close();
    }

    playParticleOnce(key: string) {
        EventBus.emit(AppEvents.PLAY_PARTICLE, {
            key,
            mode: 'once',
            direction: this.currentDirection,
        });
    }

    playParticleTimed(key: string, ms: number) {
        EventBus.emit(AppEvents.PLAY_PARTICLE, {
            key,
            mode: 'for',
            durationMs: ms,
            direction: this.currentDirection,
        });
    }

    playParticleTo(key: string) {
        EventBus.emit(AppEvents.PLAY_PARTICLE, {
            key,
            mode: 'to',
            distanceTiles: 3,
            direction: this.currentDirection,
        });
    }
}
