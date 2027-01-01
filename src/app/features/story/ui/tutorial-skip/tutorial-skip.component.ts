import { ElementRef } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, DestroyRef, inject, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TutorialSkipState } from '../../services/tutorial-skip-controls.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { injectText } from '../../../../core/services/i18n/inject-text';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { Scenes } from '../../../../shared/enums/scenes';

const PAD = { menu: 'tutorialSkipMenu', select: 'tutorialSkipSelect', back: 'tutorialSkipBack' } as const;

/**
 * Beach has no world HUD. This is its skip-only menu, never a world-menu gate.
 *
 * It draws on the beach cold open alone. A tutorial floor offers its skip in
 * the dungeon HUD's toolbar beside Face, its ground menu and its story box
 * (R70, owner 2026-11-28: this launcher floated bottom-right over the bar,
 * nearly invisible over a bright floor), and says a failed skip there too.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-tutorial-skip',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(document:keydown)': 'onKey($event)',
    },
    template: `
        @if (onBeach() && controls.eligible() && !dialogs.hasOpenDialogs()) {
            @if (controls.menuOpen()) {
                <section class="tutorial-menu" [attr.aria-label]="t('story.tutorial.skip.menu')">
                    <h2>{{ t('story.tutorial.skip.menu') }}</h2>
                    <button #skip type="button" libGameBtn variant="secondary" [disabled]="controls.busy()"
                        (click)="request()">{{ t('story.tutorial.skip.label') }}</button>
                    <button type="button" libGameBtn variant="secondary" [disabled]="controls.busy()"
                        (click)="controls.closeMenu()">{{ t('story.tutorial.skip.cancel') }}</button>
                    @if (menuHint(); as hint) {
                        <p>{{ hint }}</p>
                    }
                </section>
            }
            @if (controls.failed() && !controls.menuOpen()) {
                <p class="tutorial-skip-failure" role="status">{{ t('story.tutorial.skip.recoveryFailed') }}</p>
            }
            <button #launcher type="button" libGameBtn variant="secondary" class="tutorial-skip-launcher pmd-hud-btn"
                [disabled]="controls.busy()" (click)="request()">
                {{ t(controls.busy() ? 'story.tutorial.skip.busy' : 'story.tutorial.skip.label') }}
            </button>
        }
    `,
    styles: `
        :host {
            position: absolute; inset: 0; pointer-events: none;
            /* Chat docks in screen pixels outside the scaled overlay. Reserve
               its 44px target or magnified glyph row, plus margin/gap, then
               convert that clearance back to this overlay's design pixels.
               Touch Chat docks above the canvas/deck, so this bottom lane also
               leaves the shoulder controls alone in portrait and landscape. */
            --skip-bottom: calc((max(44px, calc(24px * var(--ui-magnification, 3))) + 28px + env(safe-area-inset-bottom)) / var(--ui-scale, 1));
            --skip-right: calc((12px + env(safe-area-inset-right)) / var(--ui-scale, 1));
        }
        button, .tutorial-menu { pointer-events: auto; }
        /* The HUD family's solid resting look (styles.scss .pmd-hud-btn), the
           toolbar's font: a bare secondary button was a 10% white wash,
           unreadable over the bright sand (R70). */
        .tutorial-skip-launcher { position: absolute; right: var(--skip-right);
            bottom: var(--skip-bottom); max-width: calc(100% - 24px); min-height: 44px; padding: 4px 12px;
            font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
            font-size: calc(14px * var(--ui-font-scale, 1)); line-height: 1.2; }
        .tutorial-menu { position: absolute; right: var(--skip-right); bottom: calc(var(--skip-bottom) + 64px); padding: 12px;
            max-width: calc(100% - 24px); max-height: calc(100% - var(--skip-bottom) - 80px); overflow: auto;
            background: var(--pmd-panel-bg); color: var(--pmd-button-text); border: var(--hud-panel-border); }
        .tutorial-menu h2, .tutorial-menu p { margin: 0 0 8px; line-height: 1.2; }
        .tutorial-menu button { display: block; margin: 8px 0; }
        .tutorial-skip-failure { position: absolute; right: var(--skip-right); bottom: calc(var(--skip-bottom) + 64px); max-width: min(320px, calc(100% - 24px)); padding: 8px; line-height: 1.2; background: var(--pmd-panel-bg); color: var(--pmd-button-text); border: var(--hud-panel-border); }
    `,
})
export class TutorialSkipComponent {
    protected readonly t = injectText();
    protected readonly controls = inject(TutorialSkipState);
    protected readonly dialogs = inject(DialogService);
    private readonly document = inject(DOCUMENT);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly pad = inject(LibGamepadService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly scene = inject(SceneService).currentScene;
    /** The one scene with no world HUD to carry the skip. */
    protected readonly onBeach = computed(() => this.scene()?.scene.key === Scenes.BeachIntro);
    private readonly skip = viewChild<ElementRef<HTMLButtonElement>>('skip');
    private readonly launcher = viewChild<ElementRef<HTMLButtonElement>>('launcher');

    constructor() {
        const destroy = inject(DestroyRef);
        afterRenderEffect(() => {
            if (!this.controls.menuOpen()) return;
            const button = this.skip()?.nativeElement;
            untracked(() => button?.focus());
        });
        // No repeat: held, START would open and shut the menu in turn.
        this.pad.registerAction(PAD.menu, { gamepad: { buttons: [LibGamepadButton.START] }, repeat: false });
        this.pad.registerAction(PAD.select, { gamepad: { buttons: [LibGamepadButton.A] } });
        this.pad.registerAction(PAD.back, { gamepad: { buttons: [LibGamepadButton.B] } });
        this.pad.buttonEvents().pipe(takeUntilDestroyed(destroy)).subscribe(event => {
            if (event.type !== 'down' || !this.ownsBeachInput()) return;
            if (event.action === PAD.menu) this.toggleMenu();
            else if (this.controls.menuOpen() && event.action === PAD.back) this.controls.closeMenu();
            else if (this.controls.menuOpen() && event.action === PAD.select) {
                const active = this.document.activeElement;
                if (active instanceof HTMLButtonElement && this.host.nativeElement.contains(active)) active.click();
            }
        });
        destroy.onDestroy(() => {
            for (const action of Object.values(PAD)) this.pad.unregisterAction(action);
        });
    }

    /**
     * The menu's shortcut line for the device the player last USED
     * (`InputDeviceService`, never a pad's mere presence): START/A/B on a pad,
     * Esc/Enter on a keyboard, nothing on touch, where the buttons are
     * the whole story. Read at render so a language switch re-reads it.
     */
    protected menuHint(): string {
        return this.inputDevice.choose(this.t('story.tutorial.skip.keyHint'), this.t('story.tutorial.skip.padHint'));
    }
    protected request(): void { void this.controls.request(); }

    private ownsBeachInput(): boolean {
        return this.onBeach() && this.controls.eligible() &&
            !this.controls.busy() && !this.dialogs.hasOpenDialogs();
    }

    onKey(event: KeyboardEvent): void {
        if (!this.ownsBeachInput() || event.defaultPrevented || event.repeat) return;
        // Escape is the game's menu key, as in town and in a dungeon; Tab
        // is the browser's and moves focus (owner 2026-12-01).
        if (event.key === 'Escape' && !this.controls.menuOpen()) {
            event.preventDefault();
            this.controls.openMenu();
        } else if (event.key === 'Escape' && this.controls.menuOpen()) {
            event.preventDefault();
            this.controls.closeMenu();
            this.launcher()?.nativeElement.focus();
        }
    }

    private toggleMenu(): void {
        if (this.controls.menuOpen()) this.controls.closeMenu();
        else this.controls.openMenu();
    }
}
