import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadService, LibToolTipDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { AudioSettingsService } from '../../../../core/services/audio-settings/audio-settings.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS, eventToken, unshiftedToken } from '../../../../shared/config/input-bindings.config';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import { HudDockItemDirective } from '../../../../shared/components/overlays/hud-dock/hud-dock-item.directive';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';
import { acceptsTypedText } from '../../../../shared/lib/input/typed-text';

const MUTE_ACTION = INPUT_ACTIONS.AUDIO_MUTE;

/**
 * The quick mute (owner, 2026-12-06): `INPUT_ACTIONS.AUDIO_MUTE` (Ctrl+M, or
 * Cmd+M on a Mac, by default; remappable in Change controls) turns every
 * sound in the game off or back on, from anywhere, dialogs included.
 * Mounted once in the game shell, beside the report shortcut, because it
 * outlives every scene.
 *
 * While the game is muted, the HUD dock carries a small speaker button that
 * says so, and pressing it turns sound back on: the pointer's and the
 * finger's way back, since neither has the key. A finger mutes with the
 * Master slider in Settings, as before. It docks OUT of the dock's row
 * (`dockSide="float"`, `HudDockSide`): in the row it took room, and the
 * dungeon frame, the hub clock and the rest moved each time the game was
 * muted (owner 2026-12-09).
 *
 * The mute reaches every open tab of the game: the other tabs hear the
 * stored setting change (`AudioSettingsService.start`) and show or drop
 * their speaker with it. Only the tab that was pressed says it out loud.
 *
 * Each toggle is said once in a polite status line (WCAG 4.1.3); the dock
 * button appearing or going is the sighted player's answer.
 *
 * The switch itself is `AudioSettingsService.muted`; this only reads input.
 */
@Component({
    selector: 'app-mute-shortcut',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibToolTipDirective, HudDockItemDirective, HudIconComponent, LibGameButtonDirective],
    host: { '(document:keydown)': 'keydown($event)' },
    template: `
        <p class="sr-only" role="status" aria-live="polite" data-testid="mute-status">{{ status() }}</p>
        @if (settings.muted()) {
            <ng-template appHudDockItem [dockOrder]="40" dockSide="float">
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="mute-indicator"
                    data-testid="hud-dock-unmute"
                    [attr.aria-label]="unmuteLabel()"
                    [libTooltip]="unmuteLabel()" libTooltipPassEscape
                    (click)="unmute()">
                    <app-hud-icon name="muted" />
                    {{ t('story.settings.audio.mute.indicator') }}
                </button>
            </ng-template>
        }
    `,
    styles: [
        `
            /* A canvas sibling: its one length is magnified off
               --ui-magnification (ui-scale.config.ts). The status line is
               visually hidden, and the dock button is drawn in the dock,
               whose font it inherits, so it sizes in em. */
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            .mute-indicator {
                display: inline-flex;
                align-items: center;
                gap: 0.4em;
                min-height: 24px;
            }

            @media (hover: none) and (pointer: coarse) {
                .mute-indicator {
                    min-height: 44px;
                }
            }
        `,
    ],
})
export class MuteShortcutComponent {
    protected readonly settings = inject(AudioSettingsService);
    private readonly bindings = inject(InputBindingsService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly trans = inject(TranslationService);
    private held = false;

    /** The mute's routes, as the Controls screen has them (remaps included). */
    private readonly binding = computed(() => this.bindings.bindings()[MUTE_ACTION]);

    /** What the status line last said. */
    protected readonly status = signal('');

    /** The dock button's name: what it shows, then what it does and its key. */
    protected readonly unmuteLabel = computed(() => {
        const key = this.binding().keys[0];
        return key
            ? this.t('story.settings.audio.mute.unmuteKey', { key: keyName(key, (k, p) => this.t(k, p)) })
            : this.t('story.settings.audio.mute.unmute');
    });

    constructor() {
        effect(() => {
            this.gamepad.registerAction(MUTE_ACTION, { gamepad: { buttons: [...this.binding().buttons] } });
        });
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed())
            .subscribe(event => {
                if (event.action !== MUTE_ACTION) return;
                if (event.type === 'up') {
                    this.held = false;
                    return;
                }
                if (this.held) return;
                this.held = true;
                this.toggle();
            });
        inject(DestroyRef).onDestroy(() => this.gamepad.unregisterAction(MUTE_ACTION));
    }

    protected keydown(event: KeyboardEvent): void {
        if (event.repeat || event.isComposing || event.defaultPrevented) return;
        // A bare key remapped here stays a letter in a text field; a
        // Ctrl or Cmd chord (the default) types nothing, so it mutes there too.
        if (!(event.ctrlKey || event.metaKey) && acceptsTypedText(event.target)) return;
        const keys = this.binding().keys;
        const bare = unshiftedToken(event);
        if (!keys.includes(eventToken(event)) && !(bare !== null && keys.includes(bare))) return;
        event.preventDefault();
        this.toggle();
    }

    protected unmute(): void {
        if (!this.settings.muted()) return;
        this.settings.setMuted(false);
        this.status.set(this.t('story.settings.audio.mute.on'));
    }

    private toggle(): void {
        const muted = this.settings.toggleMuted();
        this.status.set(this.t(muted ? 'story.settings.audio.mute.off' : 'story.settings.audio.mute.on'));
    }

    protected t(key: string, params?: object): string {
        return this.trans.instant(key, params) as string;
    }
}
