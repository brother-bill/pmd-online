import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, computed, effect, inject, signal } from '@angular/core';
import { Overlay } from '@angular/cdk/overlay';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { RestaurantPlanningService } from '../../../../../core/services/restaurant/restaurant-planning.service';
import { INPUT_ACTIONS } from '../../../../config/input-bindings.config';
import { acceptsTypedText } from '../../../../lib/input/typed-text';
import { FullViewPanels } from '../../full-view/full-view-panels';
import { RestaurantPlanningComponent } from './restaurant-planning.component';

/** The pad's "open the planner", namespaced — the home editor's Y, read from the bindings. */
const PAD_OPEN = 'pmdPlanningOpen';

/**
 * The planning phase's dock (doc 45 §13.3, R11): the one button that brings
 * the planning panel back after a chef closed it to walk the room — and the
 * thing that opens it by itself, once, when a planning phase begins.
 *
 * Design space (mounted in `.overlay-wrapper` beside the café HUD), so raw
 * 1920×1080 px and `--ui-font-scale` on the font only. The key is the home
 * editor's "open the editor" binding (F / Y by default): it is the same
 * interaction model (§15.2), a remap reaches both, and neither Y nor F is a
 * kitchen verb (E / A interact, Space / X work).
 *
 * Inside the 3D café's full view (`FullViewPanels` is provided there) the
 * planner opens as a docked panel over the kitchen instead of a CDK dialog
 * stacked on the surface, and "is something else up" means a panel or a
 * CDK prompt — never the surface's own modal hold, which is up the whole
 * time and would otherwise keep F and Y dead.
 */
@Component({
    selector: 'app-restaurant-planning-dock',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (planning.active() && !open()) {
            <button type="button" class="pmd-button dock" (click)="openPanel()">
                <span class="glyph">{{ glyph() }}</span>
                {{ t('story.restaurant.planning.dock', { day: day() }) }}
                @if (!planning.isHost() && planning.ready()) {
                    <span aria-hidden="true">✔</span>
                }
            </button>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: none;
            }
            .dock {
                position: absolute;
                right: 16px;
                bottom: 16px;
                pointer-events: auto;
                font-size: calc(22px * var(--ui-font-scale, 1));
                line-height: 1.2;
                padding: 10px 18px;
            }
            .glyph {
                color: var(--pmd-gold);
                margin-right: 6px;
            }
        `,
    ],
})
export class RestaurantPlanningDockComponent {
    protected readonly planning = inject(RestaurantPlanningService);
    private readonly dialogs = inject(DialogService);
    private readonly overlay = inject(Overlay);
    private readonly trans = inject(TranslationService);
    private readonly bindings = inject(InputBindingsService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly panels = inject(FullViewPanels, { optional: true });

    private ref: { close(): void } | null = null;
    private openedFor: string | null = null;
    protected readonly open = signal(false);

    protected readonly day = computed(() => this.planning.state()?.run?.day ?? 1);
    protected readonly glyph = computed(() => {
        this.bindings.bindings();
        this.inputDevice.device();
        return this.inputDevice.binding(INPUT_ACTIONS.HOME_EDITOR);
    });

    constructor() {
        // A planning phase begins: the panel opens once, for everyone. Closing
        // it is the chef's choice to walk; the dock brings it back.
        effect(() => {
            const key = this.planning.phaseKey();
            if (!key || key === this.openedFor) return;
            this.openedFor = key;
            queueMicrotask(() => this.openPanel());
        });

        const register = () =>
            this.gamepad.registerAction(PAD_OPEN, {
                gamepad: { buttons: [...this.bindings.buttonsFor(INPUT_ACTIONS.HOME_EDITOR)] },
            });
        register();
        effect(() => {
            this.bindings.bindings();
            register();
        });
        const destroyRef = inject(DestroyRef);
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                if (event.type !== 'down' || event.action !== PAD_OPEN) return;
                if (event.device === LibGamepadInputDevice.KEYBOARD) return;
                if (this.somethingElseUp()) return;
                this.openPanel();
            });
        destroyRef.onDestroy(() => {
            this.gamepad.unregisterAction(PAD_OPEN);
            this.ref?.close();
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    @HostListener('document:keydown', ['$event'])
    onKeydown(event: KeyboardEvent): void {
        if (!this.planning.active() || this.ref || event.repeat) return;
        if (this.somethingElseUp() || acceptsTypedText(event.target)) return;
        if (this.bindings.actionFor(event, [INPUT_ACTIONS.HOME_EDITOR]) !== INPUT_ACTIONS.HOME_EDITOR) return;
        event.preventDefault();
        this.openPanel();
    }

    /** A dialog, or a panel over the full view, is up: the hotkeys stand down. */
    private somethingElseUp(): boolean {
        if (!this.panels) return this.dialogs.hasOpenDialogs();
        return this.panels.stack().length > 0 || this.dialogs.hasOpenPanes();
    }

    protected openPanel(): void {
        if (this.ref || !this.planning.active()) return;
        if (this.panels) {
            // The same docked, backdrop-free planner, as a panel over the
            // 3D kitchen: the room stays in view and a chef can walk it.
            const panel = this.panels.open(RestaurantPlanningComponent, {
                modal: false,
                ariaLabel: this.t('story.restaurant.planning.title'),
            });
            this.ref = panel;
            this.open.set(true);
            panel.closed.subscribe(() => {
                this.ref = null;
                this.open.set(false);
            });
            return;
        }
        // Docked on the right with no backdrop: the room stays in view, and
        // a tap on it reaches the layout editor's layer.
        const ref = this.dialogs.open(RestaurantPlanningComponent, {
            hasBackdrop: false,
            positionStrategy: this.overlay.position().global().right('12px').top('12px'),
            ariaLabel: this.t('story.restaurant.planning.title'),
        });
        this.ref = ref;
        this.open.set(true);
        ref.closed.subscribe(() => {
            this.ref = null;
            this.open.set(false);
        });
    }
}
