import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    HostListener,
    computed,
    inject,
    signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGamepadService, LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { HomeEditorStore } from '../../../../core/services/home/home-editor.store';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { AssetService } from '../../../../core/services/asset.service';
import { PmdDialogFrameComponent } from '../../dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { HomeResidentsDialogComponent } from '../../dialog/home-residents-dialog/home-residents-dialog.component';

/**
 * Gamepad actions, overlay-prefixed so they never collide with the hub menu
 * or the dungeon ground menu (the `PAD_ACTIONS` pattern, doc 22 §5.5).
 */
const PAD_ACTIONS = {
    UP: 'homeEditorUp',
    DOWN: 'homeEditorDown',
    LEFT: 'homeEditorLeft',
    RIGHT: 'homeEditorRight',
    PLACE: 'homeEditorPlace',
    PICK_UP: 'homeEditorPickUp',
    ROTATE: 'homeEditorRotate',
    PALETTE: 'homeEditorPalette',
    DONE: 'homeEditorDone',
} as const;

type Pane = 'cursor' | 'palette' | 'swatches';

/**
 * The home placement editor's Angular half (design doc 22 §5.4/§5.5).
 *
 * The CURSOR lives in the Phaser scene, over the real room with the real
 * sprites and the real depth sorting; this is the PALETTE, docked in screen
 * space, plus every input binding. Both are views of `HomeEditorStore`.
 *
 * Accessibility is structural here, not decorative: the palette is a listbox
 * with roving focus, validity is announced as words in a live region as well
 * as tinted on the cursor, and every operation has a keyboard, a pad and a
 * touch route — no drag-only anything (WCAG 2.5.7).
 */
@Component({
    selector: 'app-home-editor',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <!-- Standing in the house with the editor closed: the two verbs a
             touch device cannot press F or G for (doc 22 §5.5) -->
        @if (store.insideHouse() && !store.open()) {
        <div class="house-dock">
            <button type="button" class="pmd-button dock-button" (click)="openEditor()">
                {{ t('story.home.editor.action.decorate') }}
            </button>
            <button type="button" class="pmd-button dock-button" (click)="openResidents()">
                {{ t('story.home.residents.title') }}
            </button>
        </div>
        }
        @if (store.open()) {
        <div class="editor-root">
            <!-- Every result is spoken, not only drawn (WCAG 4.1.3) -->
            <div class="sr-only" role="status" aria-live="polite">{{ announcement() }}</div>

            <app-pmd-dialog-frame
                class="palette-frame"
                role="region"
                [attr.aria-label]="t('story.home.editor.title')"
                scroll="child">
                <div pmdDialogHeader>
                    <h2 class="title">{{ t('story.home.editor.title') }}</h2>
                    <p class="status">
                        {{ roomName() }} ·
                        {{ t('story.home.editor.slots', slotParams()) }}
                    </p>
                    <div class="tabs" role="tablist">
                        @for (pane of panes; track pane) {
                        <button
                            type="button"
                            role="tab"
                            class="tab"
                            [class.active]="pane === activePane()"
                            [attr.aria-selected]="pane === activePane()"
                            (click)="activePane.set(pane)">
                            {{ tabLabel(pane) }}
                        </button>
                        }
                    </div>
                </div>

                @switch (activePane()) { @case ('palette') {
                <ul
                    class="rows"
                    role="listbox"
                    [attr.aria-label]="t('story.home.editor.tab.palette')">
                    @for (row of store.catalogue(); track row.furnitureId) {
                    <li
                        class="row"
                        role="option"
                        [attr.aria-selected]="row.furnitureId === store.heldFurnitureId()"
                        [class.selected]="row.furnitureId === store.heldFurnitureId()">
                        <button
                            type="button"
                            class="row-button"
                            [attr.aria-label]="rowLabel(row.def.nameKey, row.def.layer, row.owned)"
                            (click)="store.select(row.furnitureId)">
                            @if (row.def.baseTexture && !isBroken(row.furnitureId)) {
                            <img
                                class="thumb"
                                alt=""
                                [src]="propUrl(row.def.baseTexture)"
                                (error)="onBrokenAsset(row.furnitureId)" />
                            } @else {
                            <!-- No art yet: a labelled swatch, never a broken
                                 image (doc 22 §8 — the placeholder is a
                                 first-class state) -->
                            <span class="thumb placeholder" [style.background]="tint(row.def.tint)">
                                {{ t('story.home.editor.art-pending-short') }}
                            </span>
                            }
                            <span class="row-name">{{ t(row.def.nameKey) }}</span>
                            <span class="row-layer">{{ layerLabel(row.def.layer) }}</span>
                            <span class="row-count">×{{ row.owned }}</span>
                        </button>
                    </li>
                    } @empty {
                    <li class="row empty">{{ t('story.home.editor.palette-empty') }}</li>
                    }
                </ul>
                } @case ('swatches') {
                <ul
                    class="rows"
                    role="listbox"
                    [attr.aria-label]="t('story.home.editor.tab.swatches')">
                    @for (row of store.swatches(); track row.swatchId) {
                    <li class="row" role="option" [attr.aria-selected]="false">
                        <button
                            type="button"
                            class="row-button"
                            [attr.aria-label]="swatchLabel(row.def.themeName, row.def.section)"
                            (click)="applySwatch(row.swatchId)">
                            <span class="row-name">{{ row.def.themeName }}</span>
                            <span class="row-layer">
                                {{ sectionLabel(row.def.section) }}
                            </span>
                        </button>
                    </li>
                    } @empty {
                    <li class="row empty">{{ t('story.home.editor.swatches-empty') }}</li>
                    }
                </ul>
                } @default {
                <div class="rows cursor-pane">
                    <p class="held">
                        {{ heldName() }}
                    </p>
                    <!-- "fits" / "blocked, because…" as TEXT, so validity is
                         never carried by the cursor's colour alone (1.4.1) -->
                    <p class="validity" [class.bad]="!validOk()">{{ validityText() }}</p>
                    <p class="cursor-pos">
                        {{ t('story.home.editor.cursor-at', cursorParams()) }}
                    </p>
                    <p class="hint">{{ t(hintKey()) }}</p>
                </div>
                } }

                <div class="footer" pmdDialogFooter>
                    <!-- Touch action bar: every pad face button has a visible
                         twin, so no operation is pad- or drag-only (2.5.7) -->
                    <div class="actions" [class.touch]="isTouch()">
                        <button type="button" class="pmd-button action" (click)="rotate()">
                            {{ t('story.home.editor.action.rotate') }}
                        </button>
                        <button type="button" class="pmd-button action" (click)="confirm()">
                            {{ t('story.home.editor.action.place') }}
                        </button>
                        <button type="button" class="pmd-button action" (click)="pickUp()">
                            {{ t('story.home.editor.action.pick-up') }}
                        </button>
                        <button
                            type="button"
                            class="pmd-button action"
                            [disabled]="!store.canUndo()"
                            (click)="undo()">
                            {{ t('story.home.editor.action.undo') }}
                        </button>
                        <button type="button" class="pmd-button action done" (click)="done()">
                            {{ t('story.home.editor.action.done') }}
                        </button>
                    </div>
                    @if (store.rooms().length > 1) {
                    <div class="rooms" role="group" [attr.aria-label]="t('story.home.editor.rooms')">
                        @for (room of store.rooms(); track room.id; let i = $index) {
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-pressed]="i === store.activeRoomIndex()"
                            [class.active]="i === store.activeRoomIndex()"
                            (click)="store.selectRoom(i)">
                            {{ roomLabel(room.id) }}
                        </button>
                        }
                    </div>
                    }
                </div>
            </app-pmd-dialog-frame>

            @if (isTouch()) {
            <!-- Tap-to-move d-pad: the touch twin of the arrow keys, so the
                 cursor is reachable without dragging anything -->
            <div class="touch-dpad" role="group" [attr.aria-label]="t('story.home.editor.move')">
                <button type="button" class="pad up" (click)="store.moveCursor(0, -1)">▲</button>
                <button type="button" class="pad left" (click)="store.moveCursor(-1, 0)">◀</button>
                <button type="button" class="pad right" (click)="store.moveCursor(1, 0)">▶</button>
                <button type="button" class="pad down" (click)="store.moveCursor(0, 1)">▼</button>
            </div>
            }
        </div>
        }
    `,
    styles: [
        `
            .editor-root {
                position: absolute;
                inset: 0;
                pointer-events: none;
                z-index: 40;
            }

            .house-dock {
                position: absolute;
                right: calc(16px * var(--ui-scale, 1));
                bottom: calc(16px * var(--ui-scale, 1));
                display: flex;
                gap: calc(6px * var(--ui-scale, 1));
                z-index: 40;
            }

            .dock-button {
                font-size: calc(11px * var(--ui-font-scale, 1) * var(--ui-scale, 1));
                padding: calc(6px * var(--ui-scale, 1)) calc(14px * var(--ui-scale, 1));
                min-height: calc(28px * var(--ui-scale, 1));
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip-path: inset(50%);
                white-space: nowrap;
            }

            /* Docked to one edge in SCREEN space (the move-wheel pattern) so
               the room stays visible while decorating it. */
            .palette-frame {
                position: absolute;
                top: calc(16px * var(--ui-scale, 1));
                right: calc(16px * var(--ui-scale, 1));
                width: calc(300px * var(--ui-scale, 1));
                max-height: calc(80dvh);
                pointer-events: auto;
            }

            .title {
                margin: 0;
                font-size: calc(15px * var(--ui-font-scale, 1) * var(--ui-scale, 1));
            }

            .status {
                margin: 2px 0 6px;
                color: var(--pmd-gold-bright);
                font-size: calc(10px * var(--ui-font-scale, 1) * var(--ui-scale, 1));
            }

            .tabs {
                display: flex;
                gap: 3px;
                margin-bottom: 6px;
            }

            .tab {
                flex: 1;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: 4px 4px 0 0;
                color: inherit;
                font: inherit;
                font-size: calc(9px * var(--ui-font-scale, 1) * var(--ui-scale, 1));
                padding: 3px;
                cursor: pointer;
            }

            .tab.active {
                background: rgba(255, 255, 255, 0.25);
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                flex: 1;
                min-height: 0;
                max-height: calc(42dvh);
                overflow-y: auto;
            }

            .row {
                margin-bottom: 2px;
            }

            .row.empty {
                padding: 6px;
                font-size: calc(9px * var(--ui-font-scale, 1) * var(--ui-scale, 1));
                color: rgba(255, 255, 255, 0.75);
            }

            .row-button {
                display: flex;
                align-items: center;
                gap: 6px;
                width: 100%;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(10px * var(--ui-font-scale, 1) * var(--ui-scale, 1));
                padding: 3px 6px;
                cursor: pointer;
                text-align: left;
            }

            /* A visible focus indicator, not a tint (2.4.7/2.4.11) */
            .row-button:focus-visible {
                outline: 2px solid var(--pmd-gold-bright, #ffd54f);
                outline-offset: 1px;
            }

            .row.selected .row-button {
                background: rgba(128, 216, 255, 0.18);
                border-color: rgba(128, 216, 255, 0.6);
            }

            .thumb {
                width: calc(20px * var(--ui-scale, 1));
                height: calc(20px * var(--ui-scale, 1));
                flex: 0 0 auto;
                image-rendering: pixelated;
                object-fit: contain;
            }

            .thumb.placeholder {
                display: flex;
                align-items: center;
                justify-content: center;
                border: 1px solid rgba(255, 255, 255, 0.4);
                border-radius: 2px;
                font-size: calc(6px * var(--ui-font-scale, 1) * var(--ui-scale, 1));
                color: #10121c;
            }

            .row-name {
                flex: 1;
            }

            .row-layer,
            .row-count {
                color: rgba(255, 255, 255, 0.7);
                font-size: calc(8px * var(--ui-font-scale, 1) * var(--ui-scale, 1));
            }

            .cursor-pane p {
                margin: 3px 0;
                font-size: calc(10px * var(--ui-font-scale, 1) * var(--ui-scale, 1));
            }

            .validity {
                color: #8fe08f;
            }

            .validity.bad {
                color: #ff9a8f;
            }

            .hint,
            .cursor-pos {
                color: rgba(255, 255, 255, 0.7);
                font-size: calc(9px * var(--ui-font-scale, 1) * var(--ui-scale, 1));
            }

            .footer {
                display: flex;
                flex-direction: column;
                gap: 4px;
                margin-top: 6px;
            }

            .actions,
            .rooms {
                display: flex;
                flex-wrap: wrap;
                gap: 3px;
            }

            .action {
                flex: 1 1 auto;
                font-size: calc(9px * var(--ui-font-scale, 1) * var(--ui-scale, 1));
                padding: 3px 8px;
            }

            .actions.touch .action {
                /* 24×24 CSS px minimum target (WCAG 2.5.8) */
                min-width: calc(44px * var(--ui-scale, 1));
                min-height: calc(28px * var(--ui-scale, 1));
            }

            .action.active {
                background: rgba(128, 216, 255, 0.25);
            }

            .touch-dpad {
                position: absolute;
                left: calc(20px * var(--ui-scale, 1));
                bottom: calc(20px * var(--ui-scale, 1));
                display: grid;
                grid-template-areas: '. up .' 'left . right' '. down .';
                gap: calc(4px * var(--ui-scale, 1));
                pointer-events: auto;
            }

            .touch-dpad .pad {
                width: calc(40px * var(--ui-scale, 1));
                height: calc(40px * var(--ui-scale, 1));
                background: rgba(20, 24, 40, 0.75);
                border: 1px solid var(--pmd-menu-border, rgba(255, 255, 255, 0.4));
                border-radius: 6px;
                color: #fff;
                font-size: calc(14px * var(--ui-scale, 1));
            }

            .pad.up {
                grid-area: up;
            }
            .pad.down {
                grid-area: down;
            }
            .pad.left {
                grid-area: left;
            }
            .pad.right {
                grid-area: right;
            }
        `,
    ],
})
export class HomeEditorComponent {
    protected readonly store = inject(HomeEditorStore);
    private readonly gamepad = inject(LibGamepadService);
    private readonly dialogService = inject(DialogService);
    private readonly trans = inject(TranslationService);
    private readonly assets = inject(AssetService);
    private readonly touch = inject(TouchDeviceService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly panes: Pane[] = ['cursor', 'palette', 'swatches'];
    protected readonly activePane = signal<Pane>('palette');
    protected readonly isTouch = this.touch.isTouchDevice;

    /** Rows whose CDN image 404s fall back to the labelled placeholder. */
    private readonly brokenAssets = signal<ReadonlySet<string>>(new Set());

    protected readonly announcement = computed(() => {
        const next = this.store.announcement();
        return next ? this.t(next.key, next.params) : '';
    });

    protected readonly validOk = computed(() => this.store.validity()?.ok !== false);

    protected readonly validityText = computed(() => {
        const key = this.store.validityKey();
        return key ? this.t(key) : this.t('story.home.editor.pick-something');
    });

    protected readonly heldName = computed(() => {
        const def = this.store.heldDef();
        return def
            ? this.t('story.home.editor.holding', { item: this.t(def.nameKey) })
            : this.t('story.home.editor.empty-hands');
    });

    protected readonly hintKey = computed(() =>
        this.isTouch()
            ? 'story.home.editor.hint.touch'
            : 'story.home.editor.hint.keyboard',
    );

    protected readonly roomName = computed(() => {
        const room = this.store.room();
        return room ? this.roomLabel(room.id) : '';
    });

    protected readonly slotParams = computed(() => ({
        used: String(this.store.slotsUsed()),
        total: String(this.store.slotsTotal()),
    }));

    protected readonly cursorParams = computed(() => {
        const cursor = this.store.cursor();
        return { x: String(cursor.x + 1), y: String(cursor.y + 1) };
    });

    constructor() {
        this.registerPadActions();
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(event => {
                if (event.type !== 'down') return;
                // A confirm dialog on top owns the pad while it is up
                if (this.dialogService.hasOpenDialogs()) return;
                if (!this.store.open()) {
                    // Y opens the editor from inside the house — the same
                    // button that cycles the panes once it is open
                    if (event.action === PAD_ACTIONS.PALETTE && this.store.insideHouse()) {
                        this.openEditor();
                    }
                    return;
                }
                switch (event.action) {
                    case PAD_ACTIONS.UP:
                        this.store.moveCursor(0, -1);
                        break;
                    case PAD_ACTIONS.DOWN:
                        this.store.moveCursor(0, 1);
                        break;
                    case PAD_ACTIONS.LEFT:
                        this.store.moveCursor(-1, 0);
                        break;
                    case PAD_ACTIONS.RIGHT:
                        this.store.moveCursor(1, 0);
                        break;
                    case PAD_ACTIONS.PLACE:
                        this.confirm();
                        break;
                    case PAD_ACTIONS.PICK_UP:
                        this.pickUp();
                        break;
                    case PAD_ACTIONS.ROTATE:
                        this.rotate();
                        break;
                    case PAD_ACTIONS.PALETTE:
                        this.cyclePane();
                        break;
                    case PAD_ACTIONS.DONE:
                        this.done();
                        break;
                }
            });

        this.destroyRef.onDestroy(() => {
            for (const action of Object.values(PAD_ACTIONS)) {
                this.gamepad.unregisterAction(action);
            }
        });
    }

    private registerPadActions(): void {
        const bind = (action: string, button: number) =>
            this.gamepad.registerAction(action, { gamepad: { buttons: [button] } });
        bind(PAD_ACTIONS.UP, LibGamepadButton.DPAD_UP);
        bind(PAD_ACTIONS.DOWN, LibGamepadButton.DPAD_DOWN);
        bind(PAD_ACTIONS.LEFT, LibGamepadButton.DPAD_LEFT);
        bind(PAD_ACTIONS.RIGHT, LibGamepadButton.DPAD_RIGHT);
        bind(PAD_ACTIONS.PLACE, LibGamepadButton.A);
        bind(PAD_ACTIONS.PICK_UP, LibGamepadButton.B);
        bind(PAD_ACTIONS.ROTATE, LibGamepadButton.X);
        bind(PAD_ACTIONS.PALETTE, LibGamepadButton.Y);
        bind(PAD_ACTIONS.DONE, LibGamepadButton.START);
    }

    /**
     * Keyboard (doc 22 §5.5): arrows move, R rotates, Enter places or picks
     * up, Backspace undoes, Tab cycles the panes, Esc is done. Typing in a
     * field is not a thing this overlay has, so the bindings are unguarded
     * apart from an open dialog.
     */
    @HostListener('document:keydown', ['$event'])
    onKeydown(event: KeyboardEvent): void {
        if (!this.store.open() || this.dialogService.hasOpenDialogs()) return;
        switch (event.key) {
            case 'ArrowUp':
                this.store.moveCursor(0, -1);
                break;
            case 'ArrowDown':
                this.store.moveCursor(0, 1);
                break;
            case 'ArrowLeft':
                this.store.moveCursor(-1, 0);
                break;
            case 'ArrowRight':
                this.store.moveCursor(1, 0);
                break;
            case 'r':
            case 'R':
                this.rotate();
                break;
            case 'Enter':
                this.confirm();
                break;
            case 'Backspace':
                this.undo();
                break;
            case 'Tab':
                this.cyclePane();
                break;
            case 'Escape':
                this.done();
                break;
            default:
                return;
        }
        event.preventDefault();
    }

    // ─── operations (one route each for keyboard, pad and touch) ───

    protected rotate(): void {
        this.store.rotate();
    }

    protected confirm(): void {
        void this.store.confirm();
    }

    protected pickUp(): void {
        void this.store.pickUp();
    }

    protected undo(): void {
        void this.store.undo();
    }

    protected done(): void {
        this.store.close();
    }

    protected openEditor(): void {
        void this.store.openEditor();
    }

    protected openResidents(): void {
        if (this.dialogService.hasOpenDialogs()) return;
        this.dialogService.open(HomeResidentsDialogComponent, {
            backdropClass: 'cdk-overlay-transparent-backdrop',
        });
    }

    protected applySwatch(swatchId: string): void {
        void this.store.applySwatch(swatchId);
    }

    private cyclePane(): void {
        const index = this.panes.indexOf(this.activePane());
        this.activePane.set(this.panes[(index + 1) % this.panes.length]);
    }

    // ─── presentation helpers ───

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

    protected tint(value: number): string {
        return `#${value.toString(16).padStart(6, '0')}`;
    }

    protected tabLabel(pane: Pane): string {
        return this.t(`story.home.editor.tab.${pane}`);
    }

    protected layerLabel(layer: string): string {
        return this.t(`story.home.layer.${layer}`);
    }

    protected sectionLabel(section: string): string {
        return this.t(`story.home.editor.section.${section}`);
    }

    protected roomLabel(roomId: string): string {
        return this.t(`story.home.room.${roomId}`);
    }

    /** Accessible name carries the piece AND its layer, not the image (1.1.1). */
    protected rowLabel(nameKey: string, layer: string, owned: number): string {
        return this.t('story.home.editor.row-label', {
            item: this.t(nameKey),
            layer: this.layerLabel(layer),
            count: String(owned),
        });
    }

    protected swatchLabel(themeName: string, section: string): string {
        return this.t('story.home.editor.swatch-label', {
            item: themeName,
            section: this.sectionLabel(section),
        });
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
