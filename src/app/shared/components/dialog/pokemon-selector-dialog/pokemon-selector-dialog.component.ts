// dialog-pokemon-selector.component.ts
import type { OnInit, OnDestroy, AfterViewInit } from '@angular/core';
import {
    ChangeDetectionStrategy,
    Component,
    ChangeDetectorRef,
    inject,
    viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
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

@Component({
    selector: 'app-dialog-pokemon-selector',
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: true,
    imports: [
        CommonModule,
        FormsModule,
        CdkDrag,
        CdkDragHandle,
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
            <div class="dialog-header" cdkDragHandle>
                <h2>Pokemon Selector</h2>
                <div class="header-actions">
                    <button type="button"
                        class="close-btn"
                        (click)="toggleMaximize()"
                        [attr.aria-label]="maximized ? 'Restore window size' : 'Maximize'"
                        [title]="maximized ? 'Restore' : 'Maximize'">
                        {{ maximized ? '❐' : '⛶' }}
                    </button>
                    <button type="button" class="close-btn" (click)="close()" aria-label="Close">✕</button>
                </div>
            </div>
            <details class="variants-section dungeon-details">
                <summary>
                    <h4>Dungeon: {{ selectedMapName }}</h4>
                </summary>

                <div class="dungeon-picker">
                    <!-- optional search -->
                    <input
                        class="dungeon-search"
                        type="text"
                        [(ngModel)]="mapQuery"
                        (input)="filterMaps()"
                        placeholder="Search maps..." />

                    <!-- full list, scrollable -->
                    <select
                        class="dungeon-select"
                        [(ngModel)]="selectedMapName"
                        (change)="verifyMap()"
                        size="8">
                        <option *ngFor="let m of filteredMaps" [value]="m">
                            {{ m }}
                        </option>
                    </select>

                    <div class="status">
                        <span *ngIf="mapCheck.state === 'checking'">Checking…</span>
                        <span *ngIf="mapCheck.state === 'ok'">✓ available</span>
                        <span *ngIf="mapCheck.state === 'missing'">✗ missing</span>
                    </div>
                </div>
            </details>

            <div class="dialog-content" *ngIf="(loading$ | async) === false">
                <div class="pokemon-grid">
                    <div class="pokemon-list">
                        <h3>Available Pokemon</h3>
                        <!-- The chooser half is a cursor list (doc 29 §7a):
                             one control a row, so a window and a rail rather
                             than a scrollbar. The details pane beside it is
                             PROSE and keeps scrolling — §8's rule, and the
                             reason this dialog ends up with one of each. -->
                        <ul
                            class="pokemon-items"
                            [appPmdCursorList]="availablePokemon"
                            pageSize="auto"
                            #list="appPmdCursorList"
                            ariaLabel="Available Pokemon">
                            @for (slot of list.window(); track slot.item.id) {
                            <li [appPmdCursorRow]="slot">
                                <button type="button"
                                    class="pokemon-item"
                                    [class.selected]="selectedPokemon?.id === slot.item.id"
                                    [attr.aria-current]="slot.active ? 'true' : null"
                                    [attr.tabindex]="slot.active ? 0 : -1"
                                    (focus)="list.pointTo(slot.index)"
                                    (click)="selectPokemon(slot.item)">
                                    <span class="pokemon-id" appAutoScrollLine>#{{ slot.item.id }}</span>
                                    <span class="pokemon-name" appAutoScrollLine>{{ slot.item.name }}</span>
                                    <span
                                        *ngIf="slot.item.isLoading"
                                        class="mini-spinner"
                                        aria-label="Loading…"></span>
                                </button>
                            </li>
                            }
                        </ul>
                        <app-pmd-cursor-rail [list]="list" />
                    </div>

                    <div class="pokemon-details" *ngIf="selectedPokemon">
                        <div class="details-header">
                            <h3>{{ selectedPokemon.name }} Details</h3>
                            <button type="button"
                                class="apply-btn"
                                (click)="applySelection()"
                                [disabled]="selectedPokemon.isLoading">
                                Apply to Game
                            </button>
                        </div>

                        <div class="variants-section" *ngIf="selectedPokemon.variants.length > 0">
                            <h4>Variants</h4>
                            <div class="variant-buttons">
                                <button type="button"
                                    *ngFor="let variant of selectedPokemon.variants"
                                    class="variant-btn"
                                    [class.active]="selectedPokemon.currentVariant === variant.id"
                                    (click)="selectVariant(variant.id)"
                                    [disabled]="selectedPokemon.isLoading">
                                    {{ getVariantLabel(variant) }}
                                </button>
                            </div>
                        </div>

                        <div class="animations-section">
                            <h4>Animations</h4>
                            <div class="animation-grid">
                                <button type="button"
                                    *ngFor="let anim of selectedPokemon.animations"
                                    class="animation-btn"
                                    (click)="playAnimation(anim)"
                                    [disabled]="selectedPokemon.isLoading">
                                    {{ anim }}
                                </button>
                            </div>
                            <h4>Particles</h4>
                            <div class="particle-grid">
                                <div class="particle-item" *ngFor="let p of allParticles">
                                    <span class="particle-name">{{ p.key }}</span>
                                    <div class="particle-actions">
                                        <button type="button" class="mini-btn" (click)="playParticleOnce(p.key)">
                                            Once
                                        </button>
                                        <button type="button"
                                            class="mini-btn"
                                            (click)="playParticleTimed(p.key, 2000)">
                                            2s
                                        </button>
                                        <button type="button" class="mini-btn" (click)="playParticleTo(p.key)">
                                            To(3)
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="animation-preview">
                            <h4>Live Preview</h4>
                            <div class="preview-info">
                                <p>
                                    The selected animation will play on your character in the game.
                                </p>
                                <div class="preview-controls">
                                    <select
                                        [(ngModel)]="currentDirection"
                                        (change)="updatePreviewDirection()">
                                        <option value="down">Down</option>
                                        <option value="down-right">Down-Right</option>
                                        <option value="right">Right</option>
                                        <option value="up-right">Up-Right</option>
                                        <option value="up">Up</option>
                                        <option value="up-left">Up-Left</option>
                                        <option value="left">Left</option>
                                        <option value="down-left">Down-Left</option>
                                    </select>
                                </div>
                            </div>
                        </div>

                        <div
                            class="portraits-section"
                            *ngIf="selectedPokemon && selectedPokemon.portraits?.traits?.length">
                            <h4>Portraits</h4>

                            <div class="portrait-grid">
                                <button type="button"
                                    *ngFor="let trait of selectedPokemon.portraits!.traits"
                                    class="portrait-btn"
                                    [class.active]="
                                        selectedPokemon.portraits!.selectedTrait === trait
                                    "
                                    (click)="selectPortraitTrait(trait)"
                                    [disabled]="selectedPokemon.isLoading"
                                    [title]="trait">
                                    <img
                                        [src]="portraitImgUrl(selectedPokemon, trait)!"
                                        [alt]="trait"
                                        width="40"
                                        height="40"
                                        loading="lazy" />
                                    <span class="trait-label" appAutoScrollLine>{{ trait }}</span>
                                </button>
                            </div>

                            <!-- Optional: show which variant portraits are coming from (useful when fallback kicked in) -->
                            <div class="portrait-variant-hint" *ngIf="selectedPokemon.portraits">
                                <small
                                    >From variant: {{ selectedPokemon.portraits.variantId }}</small
                                >
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div class="loading-overlay" *ngIf="loading$ | async">
                <div class="spinner"></div>
                <p>Loading Pokemon data...</p>
            </div>
        </div>
    `,
    styles: [
        `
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
                background: #1e1829;
                border: 1px solid #463956;
                border-radius: 6px;
                padding: 6px 8px;
            }
            .particle-name {
                color: #fff;
                font-size: 12px;
            }
            .particle-actions {
                display: flex;
                gap: 6px;
            }
            .mini-btn {
                padding: 6px 8px;
                background: #2a2438;
                border: 1px solid #463956;
                border-radius: 4px;
                color: #fff;
                font-size: 11px;
                cursor: pointer;
            }
            .mini-btn:hover {
                background: #3a3448;
                border-color: #5e4d7a;
            }

            .portraits-section {
                background: #1e1829;
                border-radius: 6px;
                padding: 12px;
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
                background: #2a2438;
                border: 1px solid #463956;
                border-radius: 6px;
                color: #fff;
                cursor: pointer;
                transition: all 0.15s ease;
            }

            .portrait-btn:hover:not(:disabled) {
                background: #3a3448;
                border-color: #5e4d7a;
                transform: translateY(-1px);
            }

            .portrait-btn.active {
                background: #5e4d7a;
                border-color: #9b7dd4;
            }

            .portrait-btn:disabled {
                opacity: 0.6;
                cursor: not-allowed;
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
                font-size: 11px;
                color: #b8b0c8;
                max-width: 72px;
                white-space: nowrap;
            }

            .portrait-variant-hint {
                margin-top: 8px;
                color: #8a7d9a;
            }

            .dungeon-picker {
                display: grid;
                grid-template-columns: 1fr auto;
                grid-template-rows: auto 1fr auto;
                gap: 8px 12px;
                align-items: start;
            }

            .dungeon-search {
                grid-column: 1 / 2;
                grid-row: 1;
                padding: 6px 10px;
                background: #2a2438;
                border: 1px solid #463956;
                border-radius: 4px;
                color: #fff;
            }

            .dungeon-select {
                grid-column: 1 / 2;
                grid-row: 2;
                width: 100%;
                background: #1e1829;
                border: 1px solid #463956;
                border-radius: 6px;
                color: #fff;
            }

            .status {
                grid-column: 2 / 3;
                grid-row: 2;
                display: flex;
                align-items: flex-start;
                padding-top: 6px;
                gap: 8px;
                color: #b8b0c8;
            }

            /* Screen-space dialog (scaled:false — no --ui-magnification, so no
               zoom-inv compensation). Defaults to the FULL viewport for
               maximum working space; the resize grip + header drag make it a
               window, and the applied size persists (see ngAfterViewInit).
               container-type lets the layout below restack against the
               dialog's own width — so shrinking the window (or a phone
               screen) reflows the same way. */
            .pokemon-selector-dialog {
                background: #2a2438;
                border-radius: 8px;
                color: #ffffff;
                width: 100vw;
                height: 100dvh;
                max-width: 100vw;
                max-height: 100dvh;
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

            .header-actions {
                display: flex;
                gap: 4px;
            }

            .dungeon-details > summary {
                cursor: pointer;
                list-style-position: inside;
            }

            .dungeon-details > summary h4 {
                display: inline;
                margin: 0;
                font-size: 14px;
                color: #b8b0c8;
            }

            .dungeon-details[open] > summary {
                margin-bottom: 8px;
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

                .pokemon-selector-dialog .dialog-content {
                    padding: 10px;
                }

                .pokemon-details .details-header {
                    flex-wrap: wrap;
                }
            }

            .dialog-header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                padding: 16px 20px;
                border-bottom: 1px solid #463956;
            }

            .dialog-header h2 {
                margin: 0;
                font-size: 20px;
                color: #ffffff;
            }

            .close-btn {
                background: none;
                border: none;
                color: #ffffff;
                font-size: 24px;
                cursor: pointer;
                padding: 6px;
                width: 32px;
                height: 32px;
                display: flex;
                align-items: center;
                justify-content: center;
                border-radius: 4px;
                transition: background-color 0.2s;
            }

            .close-btn:hover {
                background-color: rgba(255, 255, 255, 0.1);
            }

            .mini-spinner {
                margin-left: 8px;
                width: 12px;
                height: 12px;
                border: 2px solid #463956;
                border-top-color: #9b7dd4;
                border-radius: 50%;
                display: inline-block;
                animation: spin 0.8s linear infinite;
            }
            @keyframes spin {
                to {
                    transform: rotate(360deg);
                }
            }

            .dialog-content {
                flex: 1;
                overflow: hidden;
                padding: 20px;
            }

            .pokemon-grid {
                display: grid;
                grid-template-columns: 250px 1fr;
                gap: 20px;
                height: 100%;
            }

            /* The items list below owns the scroll; this column must not be
               a scroller itself or the two stack into double scrollbars. */
            .pokemon-list {
                display: flex;
                flex-direction: column;
                height: 100%;
                overflow: hidden;
            }

            .pokemon-list h3 {
                margin: 0 0 12px 0;
                font-size: 16px;
                color: #b8b0c8;
            }

            /* No scroller: the cursor list host-binds overflow: hidden plus
               flex: 1 1 0 and renders exactly the rows that fit
               (pageSize="auto"). The box it measures is .pokemon-list's
               height: 100%, which is definite and does not come from these
               rows — the one thing the measurement needs (doc 29 §3.6). */
            .pokemon-items {
                list-style: none;
                margin: 0;
                background: #1e1829;
                border-radius: 6px;
                padding: 8px;
            }

            /* Uniform by arithmetic (doc 29 §6.1): 14 x 1 + 16 padding = 30,
               plus the 4px margin gives a 34px stride. Nothing wraps — one
               taller row desynchronises the measured window from what it
               measured. */
            .pokemon-item {
                display: flex;
                align-items: center;
                width: 100%;
                box-sizing: border-box;
                min-height: 30px;
                padding: 8px 12px;
                margin-bottom: 4px;
                background: #2a2438;
                border: 0;
                border-radius: 4px;
                cursor: pointer;
                text-align: left;
                transition: all 0.2s;
            }

            .pokemon-item.pmd-cursor-active,
            li.pmd-cursor-active .pokemon-item {
                background: #4a4060;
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

            .pokemon-item:hover {
                background: #3a3448;
                transform: translateX(4px);
            }

            .pokemon-item.selected {
                background: #5e4d7a;
                border-left: 3px solid #9b7dd4;
            }

            .pokemon-id {
                color: #8a7d9a;
                font-size: 12px;
                margin-right: 12px;
                font-family: monospace;
            }

            .pokemon-name {
                color: #ffffff;
                font-size: 14px;
            }

            .pokemon-details {
                display: flex;
                flex-direction: column;
                gap: 16px;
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
                color: #ffffff;
            }

            .pokemon-details h4 {
                margin: 0 0 8px 0;
                font-size: 14px;
                color: #b8b0c8;
            }

            .variants-section,
            .animations-section {
                background: #1e1829;
                border-radius: 6px;
                padding: 12px;
            }

            .variant-buttons {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
            }

            .variant-btn {
                padding: 6px 12px;
                background: #2a2438;
                border: 1px solid #463956;
                border-radius: 4px;
                color: #ffffff;
                font-size: 12px;
                cursor: pointer;
                transition: all 0.2s;
            }

            .variant-btn:hover:not(:disabled) {
                background: #3a3448;
                border-color: #5e4d7a;
            }

            .variant-btn.active {
                background: #5e4d7a;
                border-color: #9b7dd4;
            }

            .variant-btn:disabled {
                opacity: 0.5;
                cursor: not-allowed;
            }

            .animation-grid {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(100px, 1fr));
                gap: 8px;
            }

            .animation-btn {
                padding: 8px;
                background: #2a2438;
                border: 1px solid #463956;
                border-radius: 4px;
                color: #ffffff;
                font-size: 12px;
                cursor: pointer;
                transition: all 0.2s;
                text-align: center;
            }

            .animation-btn:hover:not(:disabled) {
                background: #3a3448;
                border-color: #5e4d7a;
                transform: translateY(-2px);
            }

            .animation-btn:disabled {
                opacity: 0.5;
                cursor: not-allowed;
            }

            .animation-preview {
                background: #1e1829;
                border-radius: 6px;
                padding: 12px;
            }

            .preview-info {
                color: #b8b0c8;
                font-size: 13px;
                margin-bottom: 12px;
            }

            .preview-info p {
                margin: 0 0 12px 0;
            }

            .preview-controls {
                display: flex;
                gap: 12px;
                align-items: center;
            }

            .preview-controls select {
                padding: 6px 12px;
                background: #2a2438;
                border: 1px solid #463956;
                border-radius: 4px;
                color: #ffffff;
                cursor: pointer;
            }

            .action-buttons {
                display: flex;
                justify-content: flex-end;
                gap: 12px;
                margin-top: auto;
            }

            .apply-btn {
                padding: 10px 24px;
                background: #5e4d7a;
                border: none;
                border-radius: 4px;
                color: #ffffff;
                font-size: 14px;
                font-weight: 500;
                cursor: pointer;
                transition: all 0.2s;
            }

            .apply-btn:hover:not(:disabled) {
                background: #6e5d8a;
                transform: translateY(-2px);
            }

            .apply-btn:disabled {
                opacity: 0.5;
                cursor: not-allowed;
            }

            .loading-overlay {
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                background: rgba(0, 0, 0, 0.8);
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                border-radius: 8px;
            }

            .spinner {
                width: 48px;
                height: 48px;
                border: 4px solid #463956;
                border-top-color: #9b7dd4;
                border-radius: 50%;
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
    currentDirection:
        | 'down'
        | 'down-right'
        | 'right'
        | 'up-right'
        | 'up'
        | 'up-left'
        | 'left'
        | 'down-left' = 'down';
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
    selectedMapName;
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
