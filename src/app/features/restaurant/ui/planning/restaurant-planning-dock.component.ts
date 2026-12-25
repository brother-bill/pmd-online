import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { MediaMatcher } from '@angular/cdk/layout';
import { Overlay } from '@angular/cdk/overlay';
import type { GlobalPositionStrategy } from '@angular/cdk/overlay';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { RestaurantPlanningService } from '../../services/restaurant-planning.service';
import { UI_PHONE_MAX_SHORT_SIDE_PX } from '../../../../shared/config/ui-scale.config';
import { trackMediaQuery } from '../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { acceptsTypedText } from '../../../../shared/lib/input/typed-text';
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
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-restaurant-planning-dock',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(document:keydown)': 'onKeydown($event)',
    },
    template: `
        @if (planning.active() && !open()) {
            <button type="button" libGameBtn variant="secondary" class="dock" (click)="openPanel()">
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

    /** A phone held upright: the edit strip lies along the bottom, where a wide one would hide the whole room's top. */
    private readonly upright = trackMediaQuery(
        inject(MediaMatcher),
        inject(DestroyRef),
        `(max-width: ${UI_PHONE_MAX_SHORT_SIDE_PX}px) and (orientation: portrait)`,
    );
    private ref: DialogRef<unknown, RestaurantPlanningComponent> | null = null;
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

        // The phone was turned with the panel up.
        effect(() => {
            this.upright();
            untracked(() => this.ref?.overlayRef?.updatePositionStrategy(this.place()));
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

    onKeydown(event: KeyboardEvent): void {
        if (!this.planning.active() || this.ref || event.repeat) return;
        if (this.somethingElseUp() || acceptsTypedText(event.target)) return;
        if (this.bindings.actionFor(event, [INPUT_ACTIONS.HOME_EDITOR]) !== INPUT_ACTIONS.HOME_EDITOR) return;
        event.preventDefault();
        this.openPanel();
    }

    /** A dialog is up: the hotkeys stand down. */
    private somethingElseUp(): boolean {
        return this.dialogs.hasOpenDialogs();
    }

    /** Where the panel stands: the top right, or for a phone held upright the bottom, under the room it edits. */
    private place(): GlobalPositionStrategy {
        const at = this.overlay.position().global().right('0');
        return this.upright() ? at.bottom('0') : at.top('0');
    }

    protected openPanel(): void {
        if (this.ref || !this.planning.active()) return;
        // Docked on the right with no backdrop: the room stays in view, and
        // a tap on it reaches the layout editor's layer. No offset of its
        // own: the dialog wrapper's gutter (styles.scss) already holds it
        // 16px and the safe area off the top and right edges.
        const ref = this.dialogs.open(RestaurantPlanningComponent, {
            hasBackdrop: false,
            positionStrategy: this.place(),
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
