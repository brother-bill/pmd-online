import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { acceptsTypedText } from '../../../../shared/lib/input/typed-text';
import {
    MAP_PREVIEW_GROUP_LABEL_KEYS,
    MAP_PREVIEW_STEP_GROUPS,
    mapPreviewStep,
} from '../../../../shared/config/maps/map-preview-registry';
import type { MapPreviewGroup } from '../../../../shared/config/maps/map-preview-registry';
import { DebugToolsService } from '../../services/debug-tools.service';
import { MapPreviewService } from '../../services/map-preview.service';
import { MapBrowserDialogComponent } from '../dialog/map-browser-dialog/map-browser-dialog.component';

/** The pad buttons the banner answers to: the stick clicks, which no town scene uses. */
export const MAP_PREVIEW_PAD_BUTTONS = { browse: LibGamepadButton.L3, back: LibGamepadButton.R3 } as const;

/**
 * The keys that step to the previous and next map of the group on screen.
 * The brackets because nothing in town binds them: comma and full stop turn
 * the camp's camera, the letters are the walker's and the menus', and
 * PageUp/PageDown page a dialog's list.
 */
export const MAP_PREVIEW_STEP_KEYS = { previous: '[', next: ']' } as const;

const PAD = { BROWSE: 'mapPreviewBrowse', BACK: 'mapPreviewReturn' } as const;

/**
 * The developer map preview's banner (Dev tools → Maps → Map browser):
 * up for as long as a preview is, saying which map this is and that nothing
 * is saved, with the ways on.
 *
 * **The stepper** (owner playtest 2026-11-21: "should be easier to travel
 * to next/previous base camps … its annoying opening up the map browser and
 * finding my spot in the list repeatedly"): Previous and Next walk the
 * previewable maps of the group on screen, wrapping, with the map's name and
 * where it stands ("Base camps 7 of 31"); `[` and `]` do the same from the
 * keyboard. The category button folds out every group that has a map to
 * show, and picking one goes to the map last previewed there, or its first
 * (`MapPreviewService.switchGroup`). Maps opens the browser on this map;
 * Return to where you were ends the preview.
 *
 * Screen space, a sibling of the canvas like the rejoin banner. Tab reaches
 * every button; on a pad, L3 opens the browser (on this map, so the d-pad
 * steps from there) and R3 returns. The pad has no step pair of its own:
 * every shoulder, trigger and face button already means something on the
 * plot and in the 3D camp (`input-bindings.config.ts`).
 *
 * Magnified as the rejoin banner is: one font size off `--ui-magnification`
 * on the host, `em` for the rest, real px only for the 24px tap floor.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-map-preview-banner',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(document:keydown)': 'onKey($event)',
    },
    template: `
        @if (preview.active()) {
            <div class="banner" role="region" [attr.aria-label]="t('devTools.mapPreview.label')" data-testid="map-preview-banner">
                <div class="row stepper">
                    @if (previous(); as p) {
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="action"
                            data-testid="map-preview-previous"
                            aria-keyshortcuts="["
                            [attr.aria-label]="t('devTools.mapPreview.previousLabel', { name: p })"
                            (click)="step(-1)">
                            <span aria-hidden="true">‹ </span>{{ t('devTools.mapPreview.previous') }}
                            <kbd class="key" aria-hidden="true">[</kbd>
                        </button>
                    }
                    <span class="where" role="status" data-testid="map-preview-where">
                        <span class="name">{{ preview.entry()?.name ?? '…' }}</span>
                        @if (position(); as at) {
                            <span class="count" data-testid="map-preview-position">{{
                                t('devTools.mapPreview.position', { group: groupLabel(at.group), index: at.index + 1, count: at.count })
                            }}</span>
                        }
                    </span>
                    @if (next(); as n) {
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="action"
                            data-testid="map-preview-next"
                            aria-keyshortcuts="]"
                            [attr.aria-label]="t('devTools.mapPreview.nextLabel', { name: n })"
                            (click)="step(1)">
                            <kbd class="key" aria-hidden="true">]</kbd>
                            {{ t('devTools.mapPreview.next') }}<span aria-hidden="true"> ›</span>
                        </button>
                    }
                </div>
                <div class="row actions">
                    <span class="unsaved">{{ t('devTools.mapPreview.unsaved') }}</span>
                    <button
                        type="button"
                        libGameBtn
                        variant="secondary"
                        class="action"
                        data-testid="map-preview-category"
                        aria-controls="map-preview-categories"
                        [attr.aria-expanded]="categoriesOpen()"
                        (click)="categoriesOpen.set(!categoriesOpen())">
                        {{ t('devTools.mapPreview.category', { group: groupName() }) }}
                    </button>
                    <button type="button" libGameBtn variant="secondary" class="action" data-testid="map-preview-browse" (click)="browse()">
                        @if (padHints()) {<span class="glyph" aria-hidden="true">{{ browseGlyph() }}</span>}{{ t('devTools.mapPreview.browse') }}
                    </button>
                    <button type="button" libGameBtn variant="secondary" class="action" data-testid="map-preview-return" (click)="back()">
                        @if (padHints()) {<span class="glyph" aria-hidden="true">{{ backGlyph() }}</span>}{{ t('devTools.mapPreview.return') }}
                    </button>
                </div>
                <div
                    class="row categories"
                    id="map-preview-categories"
                    role="group"
                    data-testid="map-preview-categories"
                    [attr.aria-label]="t('devTools.mapPreview.categories')"
                    [hidden]="!categoriesOpen()">
                    @for (group of groups; track group) {
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="action"
                            [attr.data-testid]="'map-preview-category-' + group"
                            [attr.aria-pressed]="position()?.group === group"
                            (click)="switchGroup(group)">
                            {{ groupLabel(group) }}
                        </button>
                    }
                </div>
            </div>
        }
    `,
    styles: [
        `
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            .banner {
                position: fixed;
                /* Two banner rows below the rejoin banner's (1em). */
                top: 9em;
                left: 50%;
                transform: translateX(-50%);
                z-index: var(--pmd-z-banner);
                display: flex;
                flex-direction: column;
                align-items: stretch;
                gap: 0.45em;
                box-sizing: border-box;
                width: max-content;
                max-width: min(56em, calc(100vw - 16px));
                padding: 0.55em 0.9em;
                border: max(1px, 0.08em) solid rgba(255, 255, 255, 0.5);
                border-radius: 0.5em;
                background: var(--hud-panel-bg, rgba(12, 14, 24, 0.92));
                color: #fff;
                font-family: var(--font-family-base);
            }

            /* A narrow screen (a phone held upright, whose canvas is a strip
               at the top): the banner hugs the top edge rather than sitting
               nine rows down, past the strip. */
            @media (max-width: 640px) {
                .banner {
                    top: max(8px, env(safe-area-inset-top));
                }
            }

            .row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: center;
                gap: 0.6em;
            }

            .row[hidden] {
                display: none;
            }

            .where {
                flex: 1 1 12em;
                display: flex;
                flex-direction: column;
                align-items: center;
                min-width: 0;
                text-align: center;
                line-height: 1.2;
            }

            .name {
                font-size: 1.15em;
                overflow-wrap: anywhere;
            }

            .count {
                font-size: 0.9em;
                color: var(--pmd-gold);
            }

            .unsaved {
                font-size: 0.9em;
                line-height: 1.3;
                color: var(--pmd-info);
            }

            .action {
                flex: 0 0 auto;
                font-size: 1em;
                line-height: 1;
                min-height: 24px;
                white-space: nowrap;
            }

            .key {
                font: inherit;
                font-size: 0.8em;
                padding: 0 0.25em;
                border: max(1px, 0.06em) solid rgba(255, 255, 255, 0.5);
                border-radius: 0.2em;
                color: var(--pmd-gold);
            }

            .glyph {
                margin-right: 0.35em;
                color: var(--pmd-gold);
            }
        `,
    ],
})
export class MapPreviewBannerComponent {
    protected readonly preview = inject(MapPreviewService);
    private readonly dialogs = inject(DialogService);
    private readonly tools = inject(DebugToolsService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly translations = inject(TranslationService);

    protected readonly groups = MAP_PREVIEW_STEP_GROUPS;
    protected readonly categoriesOpen = signal(false);
    protected readonly position = this.preview.position;
    /** The group on screen, by name. */
    protected readonly groupName = computed(() => {
        const at = this.position();
        return at ? this.groupLabel(at.group) : '…';
    });

    protected readonly browseGlyph = computed(() => this.inputDevice.padGlyph(MAP_PREVIEW_PAD_BUTTONS.browse));
    protected readonly backGlyph = computed(() => this.inputDevice.padGlyph(MAP_PREVIEW_PAD_BUTTONS.back));

    /** The previous map's name, or null when the group holds only this one. */
    protected readonly previous = computed(() => this.neighbourName(-1));
    protected readonly next = computed(() => this.neighbourName(1));

    constructor() {
        this.gamepad.registerAction(PAD.BROWSE, { gamepad: { buttons: [MAP_PREVIEW_PAD_BUTTONS.browse] } });
        this.gamepad.registerAction(PAD.BACK, { gamepad: { buttons: [MAP_PREVIEW_PAD_BUTTONS.back] } });
        const destroyRef = inject(DestroyRef);
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                if (event.type !== 'down' || event.device === LibGamepadInputDevice.KEYBOARD) return;
                if (!this.preview.active() || this.dialogs.hasOpenDialogs()) return;
                if (event.action === PAD.BROWSE) this.browse();
                else if (event.action === PAD.BACK) void this.back();
            });
        destroyRef.onDestroy(() => {
            this.gamepad.unregisterAction(PAD.BROWSE);
            this.gamepad.unregisterAction(PAD.BACK);
        });
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    protected groupLabel(group: MapPreviewGroup): string {
        return this.t(MAP_PREVIEW_GROUP_LABEL_KEYS[group]);
    }

    protected padHints(): boolean {
        return this.inputDevice.device() === 'gamepad';
    }

    /**
     * `[` and `]` anywhere the game has the keys: not while a dialog or the
     * hub holds them, not in a text field (a chat line takes brackets), not
     * on auto-repeat (each press is a scene load) and not under a modifier.
     */
    protected onKey(event: KeyboardEvent): void {
        if (!this.preview.active() || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
        const delta = event.key === MAP_PREVIEW_STEP_KEYS.previous ? -1 : event.key === MAP_PREVIEW_STEP_KEYS.next ? 1 : 0;
        if (delta === 0) return;
        if (this.dialogs.hasOpenDialogs() || this.tools.hubOpen() || acceptsTypedText(event.target)) return;
        event.preventDefault();
        void this.step(delta);
    }

    protected async step(delta: -1 | 1): Promise<void> {
        await this.preview.step(delta);
    }

    protected async switchGroup(group: MapPreviewGroup): Promise<void> {
        this.categoriesOpen.set(false);
        await this.preview.switchGroup(group);
    }

    protected browse(): void {
        this.dialogs.open(MapBrowserDialogComponent);
    }

    protected async back(): Promise<void> {
        this.categoriesOpen.set(false);
        await this.preview.returnFromPreview();
    }

    private neighbourName(delta: -1 | 1): string | null {
        const id = this.preview.entry()?.id;
        return id === undefined ? null : (mapPreviewStep(id, delta)?.name ?? null);
    }
}
