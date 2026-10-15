import { ElementRef } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { afterRenderEffect, ChangeDetectionStrategy, Component, DestroyRef, HostListener, inject, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { TutorialSkipControlsService } from '../../../../core/services/tutorial-skip/tutorial-skip-controls.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { Scenes } from '../../../enums/scenes';

const PAD = { menu: 'tutorialSkipMenu', select: 'tutorialSkipSelect', back: 'tutorialSkipBack' } as const;

/** Beach has no world HUD. This is its skip-only menu, never a world-menu gate. */
@Component({
    selector: 'app-tutorial-skip',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (controls.eligible() && !dialogs.hasOpenDialogs()) {
            @if (controls.menuOpen()) {
                <section class="tutorial-menu" [attr.aria-label]="t('story.tutorial.skip.menu')">
                    <h2>{{ t('story.tutorial.skip.menu') }}</h2>
                    <button #skip type="button" class="pmd-button" [disabled]="controls.busy()"
                        (click)="request()">{{ t('story.tutorial.skip.label') }}</button>
                    <button type="button" class="pmd-button" [disabled]="controls.busy()"
                        (click)="controls.closeMenu()">{{ t('story.tutorial.skip.cancel') }}</button>
                    <p>{{ t('story.tutorial.skip.padHint') }}</p>
                </section>
            }
            @if (controls.failed() && !controls.menuOpen()) {
                <p class="tutorial-skip-failure" role="status">{{ t('story.tutorial.skip.recoveryFailed') }}</p>
            }
            <button #launcher type="button" class="pmd-button tutorial-skip-launcher"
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
        .tutorial-skip-launcher { position: absolute; right: var(--skip-right);
            bottom: var(--skip-bottom); max-width: calc(100% - 24px); }
        .tutorial-menu { position: absolute; right: var(--skip-right); bottom: calc(var(--skip-bottom) + 64px); padding: 12px;
            max-width: calc(100% - 24px); max-height: calc(100% - var(--skip-bottom) - 80px); overflow: auto;
            background: var(--hud-panel-bg); color: var(--pmd-button-text); border: var(--hud-panel-border); }
        .tutorial-menu h2, .tutorial-menu p { margin: 0 0 8px; line-height: 1.2; }
        .tutorial-menu button { display: block; margin: 8px 0; }
        .tutorial-skip-failure { position: absolute; right: var(--skip-right); bottom: calc(var(--skip-bottom) + 64px); max-width: min(320px, calc(100% - 24px)); padding: 8px; line-height: 1.2; background: var(--hud-panel-bg); color: var(--pmd-button-text); border: var(--hud-panel-border); }
        button:focus-visible { outline: 2px solid var(--pmd-gold); outline-offset: 3px; }
    `,
})
export class TutorialSkipComponent {
    protected readonly controls = inject(TutorialSkipControlsService);
    protected readonly dialogs = inject(DialogService);
    private readonly document = inject(DOCUMENT);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly trans = inject(TranslationService);
    private readonly pad = inject(LibGamepadService);
    private readonly scene = toSignal(inject(SceneService).getSceneChanges());
    private readonly skip = viewChild<ElementRef<HTMLButtonElement>>('skip');
    private readonly launcher = viewChild<ElementRef<HTMLButtonElement>>('launcher');

    constructor() {
        const destroy = inject(DestroyRef);
        afterRenderEffect(() => {
            if (!this.controls.menuOpen()) return;
            const button = this.skip()?.nativeElement;
            untracked(() => button?.focus());
        });
        this.pad.registerAction(PAD.menu, { gamepad: { buttons: [LibGamepadButton.START] } });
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

    protected t(key: string): string { return String(this.trans.instant(key)); }
    protected request(): void { void this.controls.request(); }

    private ownsBeachInput(): boolean {
        return this.scene()?.scene.key === Scenes.BeachIntro && this.controls.eligible() &&
            !this.controls.busy() && !this.dialogs.hasOpenDialogs();
    }

    @HostListener('document:keydown', ['$event'])
    onKey(event: KeyboardEvent): void {
        if (!this.ownsBeachInput() || event.defaultPrevented || event.repeat) return;
        if (event.key === 'Tab' && !this.controls.menuOpen()) {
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
