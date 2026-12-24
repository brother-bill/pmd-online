import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGamepadService } from '@singularity/ngx-ui';
import { Colosseum3dViewService } from '../services/colosseum-3d-view.service';
import { ColosseumHudStore } from '../services/colosseum-hud.store';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { COLOSSEUM_VIEW_ACTIONS, INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { acceptsTypedText } from '../../../shared/lib/input/typed-text';
import { keyName, padButtonName } from '../../../shared/lib/controls-labels/controls-labels';

/**
 * The arena's 2D/3D toggle (prototype, 2026-10-27), in the HUD's top bar: a
 * lib button, pressed while the 3D view is on screen, and its binding (J on
 * the keyboard, L3 on the pad, remappable in Controls). The choice is
 * stored on this device by `Colosseum3dViewService`; the bout never knows.
 *
 * Absent where the device cannot draw 3D (no WebGL2, save-data): the arena
 * simply stays 2D.
 */
@Component({
    selector: 'app-colosseum-view-toggle',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    host: {
        '(document:keydown)': 'onKeydown($event)',
    },
    template: `
        @if (view.capable()) {
            <button type="button"
                libGameBtn variant="secondary"
                data-testid="colosseum-view-toggle"
                [attr.aria-pressed]="view.showing() === '3d'"
                [attr.aria-keyshortcuts]="ariaKey()"
                (click)="view.toggle()">
                {{ label() }}
            </button>
        }
    `,
    styles: [
        `
            :host {
                display: contents;
            }
            /* The top bar's own button metrics (colosseum-hud .topbar): one
               line, never shrunk, never wrapped. Focus and hover are the
               lib button's and the HUD's global ring. */
            .lib-game-btn {
                flex: none;
                line-height: 1;
                padding: 8px 14px;
                white-space: nowrap;
            }
        `,
    ],
})
export class ColosseumViewToggleComponent {
    protected readonly view = inject(Colosseum3dViewService);
    private readonly store = inject(ColosseumHudStore);
    private readonly trans = inject(TranslationService);
    private readonly bindings = inject(InputBindingsService);
    private readonly device = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly dialogs = inject(DialogService);
    private readonly action = INPUT_ACTIONS.COLOSSEUM_VIEW_3D;

    protected readonly label = computed(() => {
        this.device.device();
        return this.t('story.colosseum.view.to3d', { key: this.hotkeyName() });
    });

    protected readonly ariaKey = computed(() => {
        const key = this.bindings.keysFor(this.action)[0];
        return key ? key.toUpperCase() : null;
    });

    constructor() {
        const destroyRef = inject(DestroyRef);
        let registered = false;
        effect(() => {
            const live = this.store.active() && this.view.capable();
            untracked(() => {
                if (live && !registered) {
                    for (const action of COLOSSEUM_VIEW_ACTIONS) {
                        this.gamepad.registerAction(action, { gamepad: { buttons: [...this.bindings.buttonsFor(action)] } });
                    }
                    registered = true;
                } else if (!live && registered) {
                    for (const action of COLOSSEUM_VIEW_ACTIONS) this.gamepad.unregisterAction(action);
                    registered = false;
                }
            });
        });
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                if (event.type !== 'down' || event.action !== this.action) return;
                if (!this.store.active() || this.dialogs.hasOpenDialogs()) return;
                this.view.toggle();
            });
        destroyRef.onDestroy(() => {
            if (registered) for (const action of COLOSSEUM_VIEW_ACTIONS) this.gamepad.unregisterAction(action);
        });
    }

    protected onKeydown(event: KeyboardEvent): void {
        if (!this.store.active() || !this.view.capable() || event.defaultPrevented || event.repeat) return;
        if (event.ctrlKey || event.metaKey || event.altKey || acceptsTypedText(event.target as HTMLElement | null)) return;
        // The HUD's rule: a dialog over the arena keeps its keys, unless the key came from the HUD itself.
        const inHud = (event.target as Element | null)?.closest?.('[data-testid="colosseum-hud"], .colosseum-bar');
        if (this.dialogs.hasOpenDialogs() && !inHud) return;
        if (this.bindings.actionFor(event, COLOSSEUM_VIEW_ACTIONS) !== this.action) return;
        event.preventDefault();
        this.view.toggle();
    }

    /** "J", or the pad's "L3" while the pad is in use. */
    private hotkeyName(): string {
        const t = (key: string, params?: object) => this.t(key, params as Record<string, string | number>);
        if (this.device.device() === 'gamepad') {
            const button = this.bindings.buttonsFor(this.action)[0];
            return button === undefined ? '' : padButtonName(button, t, this.device.padFamily());
        }
        const key = this.bindings.keysFor(this.action)[0];
        return key ? keyName(key, t) : '';
    }

    private t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
