// dialog-pokemon-selector.component.ts
import {
    ChangeDetectionStrategy,
    Component,
    Inject,
    OnInit,
    OnDestroy,
    ChangeDetectorRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { BehaviorSubject, Subject, takeUntil } from 'rxjs';
import {
    PokemonSpriteManager,
    PokemonVariant,
} from '../../../lib/dungeon/dungeon-player/pokemon-sprite-manager';
import { AppEvents, EventBus } from '../../../events';
import { PokemonLoaderService } from '../../../lib/dungeon/dungeon-player/pokemon-loader.service';

export interface DialogPokemonSelectorData {
    currentPokemonId: string;
    allPokemonList: Array<{ id: string; name: string }>;
    loader: PokemonLoaderService;
    scene: Phaser.Scene; // keep this so the loader can target your Phaser scene
}

interface PokemonDisplay {
    id: string;
    name: string;
    variants: PokemonVariant[];
    currentVariant: string;
    animations: string[];
    isLoading: boolean;
}

@Component({
    selector: 'app-dialog-pokemon-selector',
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: true,
    imports: [CommonModule, FormsModule],
    template: `
        <div class="pokemon-selector-dialog">
            <div class="dialog-header">
                <h2>Pokemon Selector</h2>
                <button class="close-btn" (click)="close()">✕</button>
            </div>

            <div class="dialog-content" *ngIf="(loading$ | async) === false">
                <div class="pokemon-grid">
                    <div class="pokemon-list">
                        <h3>Available Pokemon</h3>
                        <div class="pokemon-items">
                            <button
                                *ngFor="let pokemon of availablePokemon"
                                class="pokemon-item"
                                [class.selected]="
                                    selectedPokemon?.id === pokemon.id
                                "
                                (click)="selectPokemon(pokemon)">
                                <!-- inside .pokemon-item button -->
                                <span class="pokemon-id"
                                    >#{{ pokemon.id }}</span
                                >
                                <span class="pokemon-name">{{
                                    pokemon.name
                                }}</span>
                                <span
                                    *ngIf="pokemon.isLoading"
                                    class="mini-spinner"
                                    aria-label="Loading…"></span>
                            </button>
                        </div>
                    </div>

                    <div class="pokemon-details" *ngIf="selectedPokemon">
                        <h3>{{ selectedPokemon.name }} Details</h3>

                        <div
                            class="variants-section"
                            *ngIf="selectedPokemon.variants.length > 0">
                            <h4>Variants</h4>
                            <div class="variant-buttons">
                                <button
                                    *ngFor="
                                        let variant of selectedPokemon.variants
                                    "
                                    class="variant-btn"
                                    [class.active]="
                                        selectedPokemon.currentVariant ===
                                        variant.id
                                    "
                                    (click)="selectVariant(variant.id)"
                                    [disabled]="selectedPokemon.isLoading">
                                    {{ getVariantLabel(variant) }}
                                </button>
                            </div>
                        </div>

                        <div class="animations-section">
                            <h4>Animations</h4>
                            <div class="animation-grid">
                                <button
                                    *ngFor="
                                        let anim of selectedPokemon.animations
                                    "
                                    class="animation-btn"
                                    (click)="playAnimation(anim)"
                                    [disabled]="selectedPokemon.isLoading">
                                    {{ anim }}
                                </button>
                            </div>
                        </div>

                        <div class="animation-preview">
                            <h4>Live Preview</h4>
                            <div class="preview-info">
                                <p>
                                    The selected animation will play on your
                                    character in the game.
                                </p>
                                <div class="preview-controls">
                                    <select
                                        [(ngModel)]="currentDirection"
                                        (change)="updatePreviewDirection()">
                                        <option value="down">Down</option>
                                        <option value="down-right">
                                            Down-Right
                                        </option>
                                        <option value="right">Right</option>
                                        <option value="up-right">
                                            Up-Right
                                        </option>
                                        <option value="up">Up</option>
                                        <option value="up-left">Up-Left</option>
                                        <option value="left">Left</option>
                                        <option value="down-left">
                                            Down-Left
                                        </option>
                                    </select>
                                </div>
                            </div>
                        </div>

                        <div class="action-buttons">
                            <button
                                class="apply-btn"
                                (click)="applySelection()"
                                [disabled]="selectedPokemon.isLoading">
                                Apply to Game
                            </button>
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
            :host {
                position: absolute;
                top: 0;
                left: 0;
            }
            .pokemon-selector-dialog {
                background: #2a2438;
                border-radius: 8px;
                color: #ffffff;
                width: 900px;
                max-width: 90vw;
                height: 600px;
                max-height: 80vh;
                display: flex;
                flex-direction: column;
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
                padding: 0;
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

            .pokemon-list {
                display: flex;
                flex-direction: column;
                height: 100%;
                overflow: auto;
            }

            .pokemon-list h3 {
                margin: 0 0 12px 0;
                font-size: 16px;
                color: #b8b0c8;
            }

            .pokemon-items {
                flex: 1;
                overflow-y: auto;
                background: #1e1829;
                border-radius: 6px;
                padding: 8px;
            }

            .pokemon-item {
                display: flex;
                align-items: center;
                padding: 8px 12px;
                margin-bottom: 4px;
                background: #2a2438;
                border-radius: 4px;
                cursor: pointer;
                transition: all 0.2s;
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
export class DialogPokemonSelectorComponent implements OnInit, OnDestroy {
    loading$ = new BehaviorSubject(true);
    availablePokemon: PokemonDisplay[] = [];
    selectedPokemon: PokemonDisplay | null = null;
    currentDirection = 'down';
    currentAnimation = 'Walk';
    isAnimating = false;

    private destroy$ = new Subject<void>();
    private previewSprite?: Phaser.GameObjects.Sprite;
    private previewShadow?: Phaser.GameObjects.Sprite;

    constructor(
        private dialogRef: DialogRef,
        private cdr: ChangeDetectorRef,
        @Inject(DIALOG_DATA) public data: DialogPokemonSelectorData,
    ) {}

    ngOnInit() {
        this.initializePokemonList();
    }

    ngOnDestroy() {
        this.destroy$.next();
        this.destroy$.complete();
        this.cleanupPreview();
    }

    private async initializePokemonList() {
        this.loading$.next(true);

        for (const p of this.data.allPokemonList) {
            const loaded = this.data.loader.getLoadedPokemon(p.id);
            const display: PokemonDisplay = {
                id: p.id,
                name: p.name,
                variants: loaded?.manager?.getAvailableVariants() ?? [],
                currentVariant:
                    loaded?.manager?.getCurrentVariant()?.id ?? '0000',
                animations: loaded?.manager?.getAnimationNames() ?? [],
                isLoading: false,
            };
            this.availablePokemon.push(display);
        }

        // preselect current
        this.selectedPokemon =
            this.availablePokemon.find(
                x => x.id === this.data.currentPokemonId,
            ) ?? null;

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
    }

    async selectVariant(variantId: string) {
        if (!this.selectedPokemon) return;
        const mgr = this.data.loader.getLoadedPokemon(
            this.selectedPokemon.id,
        )?.manager;
        if (!mgr) return;

        this.selectedPokemon.isLoading = true;
        this.cdr.markForCheck();

        await mgr.switchVariant(variantId);
        this.selectedPokemon.currentVariant = variantId;
        this.selectedPokemon.animations = mgr.getAnimationNames();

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

    getVariantLabel(variant: PokemonVariant): string {
        const labels: string[] = [];
        if (variant.id === '0000') labels.push('Base');
        if (variant.isShiny) labels.push('✨ Shiny');
        if (variant.isFemale) labels.push('♀');
        if (variant.isMega) labels.push('Mega');
        if (variant.isGigantamax) labels.push('Gmax');
        if (variant.isAltcolor) labels.push('Alt');
        return labels.join(' ') || variant.name || variant.id;
    }

    applySelection() {
        if (!this.selectedPokemon) return;

        EventBus.emit(AppEvents.POKEMON_CHANGED, {
            pokemonId: this.selectedPokemon.id,
            variantId: this.selectedPokemon.currentVariant,
        });

        // this.close();
    }

    close() {
        this.dialogRef.close();
    }
}
