import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { LibGameButtonDirective, LibGameGlyphComponent, LibGamepadButton } from '@singularity/ngx-ui';
import { TitleVideoService } from '../../../../core/services/title-video/title-video.service';

/**
 * The intro film's "Skip ▸" (doc 40 §3), a beat into the film.
 *
 * Owner 2026-11-23: the old hint was pinned to the LAYER's corner, so on a
 * window wider than the film it stood half in the black bar and half on the
 * picture. It now stands in a frame laid over the picture itself
 * (`TitleVideoService.picture`, the same `filmRect` the video is sized to),
 * so it is inside the picture at every window size, by construction.
 *
 * A real ngx-ui button: the game focus ring when it has focus, Enter and
 * Space press it (a native `<button>`), a tap or click on it skips, and its
 * glyph names the key or pad button that skips without it (Enter with a
 * keyboard, Ⓐ with a pad, nothing on touch, where the button is the thing to
 * press). Skipping does not NEED the button: IntroScene still takes Enter,
 * Space, Escape, Ⓐ, START or a tap anywhere, and the button's own press and
 * that key land on the same one-shot.
 *
 * Mounted in `phaser-game.component.html` inside the intro layer's host,
 * one step above the film (`--pmd-z-intro-skip`). Screen space, a canvas
 * sibling: one font size off `--ui-magnification` on the host, `em` for the
 * rest, and a 44px floor for a finger.
 */
@Component({
    selector: 'app-intro-skip',
    standalone: true,
    imports: [LibGameButtonDirective, LibGameGlyphComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (video.skip(); as skip) {
            @if (video.picture(); as picture) {
                <div
                    class="frame"
                    data-intro-picture
                    [style.left.px]="picture.x"
                    [style.top.px]="picture.y"
                    [style.width.px]="picture.width"
                    [style.height.px]="picture.height">
                    <button
                        type="button"
                        libGameBtn
                        variant="secondary"
                        class="skip"
                        data-intro-skip
                        aria-keyshortcuts="Enter Space Escape"
                        [attr.aria-label]="skip.label"
                        [class.leaving]="skip.leavingMs !== null"
                        [style.transition-duration.ms]="skip.leavingMs ?? 0"
                        (click)="video.requestSkip()">
                        <lib-game-glyph decorative [keys]="glyphKeys" [buttons]="glyphButtons" />
                        <span>{{ skip.text }}</span>
                    </button>
                </div>
            }
        }
    `,
    styles: [
        `
            :host {
                position: absolute;
                inset: 0;
                z-index: var(--pmd-z-intro-skip);
                pointer-events: none;
                font-size: max(14px, calc(10px * var(--ui-magnification, 3)));
            }

            .frame {
                position: absolute;
                pointer-events: none;
            }

            /* The picture's bottom-right corner, inset by a share of the
               picture, so the button keeps the same place in the film at
               every size. */
            .skip {
                position: absolute;
                right: 2.5%;
                bottom: 5%;
                max-width: 95%;
                box-sizing: border-box;
                display: inline-flex;
                align-items: center;
                gap: 0.4em;
                /* Out here nothing sets the game face (the HUD sets it inside
                   the overlay), so the button would fall back to serif. */
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: 1em;
                line-height: 1.2;
                /* A dark plate under the button's own translucent fill: the
                   film's brightness is not ours to assume, and 4.5:1 has to
                   hold over every frame of it (the old hint's plate). */
                background-color: rgb(0 0 0 / 70%);
                pointer-events: auto;
                transition-property: opacity;
                transition-timing-function: linear;
                /* A finger's target (WCAG 2.5.5), on every pointer. */
                min-width: 44px;
                min-height: 44px;
            }

            .skip.leaving {
                opacity: 0;
            }
        `,
    ],
})
export class IntroSkipComponent {
    protected readonly video = inject(TitleVideoService);
    protected readonly glyphKeys: readonly string[] = ['Enter'];
    protected readonly glyphButtons: readonly number[] = [LibGamepadButton.A];
}
