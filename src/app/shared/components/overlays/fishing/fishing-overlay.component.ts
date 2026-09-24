import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    type ElementRef,
    HostListener,
    effect,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { UI_SFX_VOLUME } from '../../../config/ui-sfx.config';
import { FISHING_RODS } from '../../../config/fishing.config';
import { FISHING_ACTIONS, INPUT_ACTIONS } from '../../../config/input-bindings.config';
import { ConfirmGrace } from '../../../lib/input/confirm-grace';
import { activeGamepad } from '../../../lib/input/gamepad-poll';
import { getPMDSpriteInfo } from '../../../lib/pokemon-data';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { AssetService } from '../../../../core/services/asset.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import {
    FishingService,
    type CatchDestination,
    type FishingCatchView,
} from '../../../../core/services/fishing/fishing.service';

/** Splash droplet slots — indexed so each gets its own CSS vector. */
const DROPLETS = [0, 1, 2, 3, 4, 5] as const;

/**
 * The pond vignette's coordinates, in DESIGN px (doc 27 §4.5).
 *
 * The tackle `<svg>` deliberately carries NO `viewBox`, so one user unit is
 * one CSS px of the stage box and these numbers live in the same coordinate
 * space as the CSS-positioned bobber. A viewBox would rescale the rod
 * whenever the stage's box stopped being exactly 520x230 — which it does on
 * a portrait phone, where the stage is shortened to fit the canvas — and the
 * line would then end somewhere the bobber is not.
 */
/** Rod butt (the pivot every bend rotates about) and its unbent tip. */
const ROD_PIVOT = { x: 512, y: 236 };
const ROD_TIP = { x: 452, y: 26 };
/** The bobber's column. Its row is the waterline, which is measured. */
const BOBBER_X = 196;
/** The stage at full size, and the band the waterline is allowed to sit in. */
const STAGE_MAX_H = 230;
const WATERLINE_MIN = 40;
const WATERLINE_MAX = 80;
/** Waterline as a share of the stage's height, before the clamp. */
const WATERLINE_RATIO = 0.36;
/** The bobber floats this far below the waterline. */
const BOBBER_DEPTH = 12;

/**
 * The cast → bite → strike → reel minigame view (doc 27 §3).
 *
 * ## The scene is drawn, not placed
 *
 * T3 shipped this as two primitives and a wall of text because the CDN has
 * no bobber, rod or splash art (doc 27 §4.4) — and it still has none. So the
 * pond is *authored*: a layered CSS sky/bank/water vignette, an inline SVG
 * rod whose bend is the live tension value, an SVG line that sags when slack
 * and straightens when the fish pulls, CSS ripple rings and splash droplets,
 * and a fish silhouette that only exists once something is actually on the
 * hook. The only binary assets involved are ones the app already ships: the
 * catch card wears the caught species' CDN **portrait**
 * (`PortraitLoaderService`, the table-dialog pattern) or the berry's
 * `item/<texture>.png`.
 *
 * ## Nothing here touches the machine
 *
 * Every visual is a function of `FishingService.phase()` and
 * `snapshot()` — the same two readings the old text UI used. The state
 * machine's transitions, timings and probabilities are untouched, and no
 * phase was added: `fishing-machine.spec.ts` is the fence and it did not
 * move.
 *
 * ## Colour is never the state (WCAG 1.4.1) and motion is never required
 *
 * Every phase carries a glyph AND a word in `.phase-line`; the tension
 * gauge's danger band is a diagonal HATCH, not a red region, and the pull
 * warning is a live-region sentence. Every looping animation multiplies its
 * travel by `--ui-motion-shift`, which the app sets to 0 under
 * `prefers-reduced-motion` — at 0 the scene is a still painting that still
 * reads: the bobber sits, the rod still bends with tension (a state, not a
 * decoration), the rings pulse in opacity only, and the catch card fades in
 * without travelling.
 *
 * ## Design space
 *
 * This is a child of `.overlay-wrapper` (base-ui-overlay.component.html), so
 * every length is a raw 1920x1080 design px and only FONT sizes multiply by
 * `--ui-font-scale`. No `vh`/`vw` anywhere — the box is measured with
 * `--ui-box-w`. See shared/config/ui-scale.config.ts.
 */
@Component({
    selector: 'app-fishing-overlay',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (fishing.pondActive()) {
            <div class="fishing" role="group" [attr.aria-label]="t('story.fishing.ui.title')">
                <!-- The vignette is decorative: every word in it (species,
                     size, shiny, rarity, outcome) is also pushed to the log's
                     live region by the service, so announcing it twice would
                     only interrupt the transcript. -->
                <div
                    #stageEl
                    class="pond-stage"
                    aria-hidden="true"
                    [attr.data-phase]="fishing.phase()"
                    [style.--pond-waterline]="waterline() + 'px'">
                    <div class="sky"></div>
                    <svg class="bank" viewBox="0 0 520 60" preserveAspectRatio="none">
                        <path
                            class="bank-fill"
                            d="M0 60 L0 34 Q 60 22 128 30 Q 210 40 292 26 Q 380 12 448 24 Q 492 31 520 26 L520 60 Z" />
                    </svg>
                    <svg class="reeds" viewBox="0 0 520 74">
                        <g class="reed-group">
                            <path d="M22 74 Q 14 44 26 18" />
                            <path d="M34 74 Q 32 48 44 30" />
                            <path d="M46 74 Q 50 40 40 8" />
                            <path d="M484 74 Q 494 42 482 14" />
                            <path d="M496 74 Q 498 46 508 26" />
                        </g>
                        <g class="reed-heads">
                            <ellipse cx="26" cy="16" rx="3.5" ry="9" />
                            <ellipse cx="40" cy="7" rx="3.5" ry="9" />
                            <ellipse cx="482" cy="12" rx="3.5" ry="9" />
                        </g>
                    </svg>

                    <div class="water">
                        <div class="shimmer band-a"></div>
                        <div class="shimmer band-b"></div>
                        <div class="lily lily-a"></div>
                        <div class="lily lily-b"></div>

                        <!-- The fish exists from the bite onward: before that
                             there is nothing on the hook to draw. -->
                        @if (fishOnHook()) {
                            <div class="fish-shadow" [class.darting]="pulling()"></div>
                        }

                        <div class="ripples" [class.burst]="splashing()">
                            <span class="ring r1"></span>
                            <span class="ring r2"></span>
                            <span class="ring r3"></span>
                        </div>
                    </div>

                    <!-- Rod + line. The bend IS the tension reading, which is
                         why it is an attribute transform computed here rather
                         than a CSS animation: it has to be exact at 0 motion. -->
                    <svg class="tackle">
                        <g class="rod" [attr.transform]="rodTransform()">
                            <path class="rod-shaft" d="M514 238 C 500 176 478 94 452 26" />
                            <path class="rod-grip" d="M514 238 C 508 216 504 202 498 184" />
                            <circle class="rod-eye" cx="486" cy="140" r="3.2" />
                            <circle class="rod-eye" cx="468" cy="84" r="2.8" />
                        </g>
                        <path class="line" [class.taut]="pulling()" [attr.d]="linePath()" />
                    </svg>

                    <div
                        class="bobber"
                        [class.bobbing]="fishing.phase() === 'wait'"
                        [class.sunk]="fishing.phase() === 'bite' || fishing.phase() === 'reel'"
                        [style.left.px]="bobberX"
                        [style.top.px]="bobberY()">
                        <span class="bobber-top"></span>
                        <span class="bobber-belt"></span>
                        <span class="bobber-base"></span>
                        <span class="bobber-gloss"></span>
                    </div>

                    @if (splashing()) {
                        <div class="splash" [style.left.px]="bobberX" [style.top.px]="bobberY()">
                            @for (drop of droplets; track drop) {
                                <span class="drop" [attr.data-drop]="drop"></span>
                            }
                        </div>
                    }

                    @if (fishing.phase() === 'bite') {
                        <div class="exclaim" [style.left.px]="bobberX" [style.top.px]="exclaimY()">
                            <span class="exclaim-mark">!</span>
                        </div>
                    }

                    @if (isResult()) {
                        <!-- A BANNER across the foot of the vignette, not a
                             panel over it: the splash and the settling rings
                             are the payoff and a box on top of them hides it. -->
                        <div class="catch-card" [class.is-shiny]="fishing.lastCatch()?.shiny">
                            @if (fishing.lastCatch(); as caught) {
                                <div class="catch-art" [attr.data-junk]="caught.junkKind ?? null">
                                    @if (artUrl(); as url) {
                                        <img class="catch-img" [src]="url" alt="" />
                                    } @else {
                                        <span class="catch-fallback">{{ fallbackGlyph(caught) }}</span>
                                    }
                                    @if (caught.shiny) {
                                        <span class="sparkle s1"></span>
                                        <span class="sparkle s2"></span>
                                        <span class="sparkle s3"></span>
                                    }
                                </div>
                                <div class="catch-meta">
                                    <p class="catch-head">
                                        <span class="phase-glyph">{{ phaseGlyph() }}</span>{{ phaseText() }}
                                    </p>
                                    <p class="catch-name">
                                        {{ caught.label }}
                                        @if (caught.sizeCm) {
                                            <span class="catch-size">{{
                                                t('story.fishing.ui.sizeCm', { n: caught.sizeCm })
                                            }}</span>
                                        }
                                    </p>
                                    @if (caught.landedIn) {
                                        <p class="catch-where" [attr.data-where]="caught.landedIn">
                                            {{ t(landedInKeys[caught.landedIn]) }}
                                        </p>
                                    }
                                    <p class="catch-tags">
                                        @if (caught.tier) {
                                            <span class="tag tier">{{ tierLabel(caught.tier) }}</span>
                                        }
                                        @if (caught.shiny) {
                                            <span class="tag shiny">
                                                ✦ {{ t('story.fishing.ui.shinyBadge') }}
                                            </span>
                                        }
                                    </p>
                                </div>
                            } @else {
                                <p class="catch-head lone">
                                    <span class="phase-glyph">{{ phaseGlyph() }}</span>{{ phaseText() }}
                                </p>
                            }
                        </div>
                    }

                    @if (debug) {
                        <span class="debug-label">
                            {{ fishing.phase() }} · t {{ pct(fishing.snapshot()?.tension) }}% · p
                            {{ pct(fishing.snapshot()?.progress) }}%
                        </span>
                    }
                </div>

                <div class="panel">
                    <div class="panel-head">
                        <h2 class="mode-label">{{ t('story.fishing.ui.active') }}</h2>
                        @if (rodName(); as rod) {
                            <span class="rod-chip">{{ t('story.fishing.ui.currentRod') }} · {{ rod }}</span>
                        }
                    </div>
                    <p class="phase-line" role="status">
                        <span class="phase-glyph">{{ phaseGlyph() }}</span>{{ phaseText() }}
                    </p>

                    @if (fishing.phase() === 'reel' && !fishing.simpleReel()) {
                        <div class="bars">
                            <div class="gauge">
                                <p class="gauge-head">
                                    <span class="gauge-name">{{ t('story.fishing.ui.progress') }}</span>
                                    <span class="gauge-value">{{ pct(fishing.snapshot()?.progress) }}%</span>
                                </p>
                                <div
                                    class="bar"
                                    role="progressbar"
                                    [attr.aria-label]="t('story.fishing.ui.progress')"
                                    [attr.aria-valuenow]="pct(fishing.snapshot()?.progress)"
                                    aria-valuemin="0"
                                    aria-valuemax="100"
                                >
                                    <div class="fill progress" [style.width.%]="pct(fishing.snapshot()?.progress)">
                                        <span class="sheen"></span>
                                    </div>
                                    <span class="ticks" aria-hidden="true"></span>
                                </div>
                            </div>
                            <div class="gauge" [class.strain]="pulling()">
                                <p class="gauge-head">
                                    <span class="gauge-name">{{ t('story.fishing.ui.tension') }}</span>
                                    <span class="gauge-value">{{ pct(fishing.snapshot()?.tension) }}%</span>
                                </p>
                                <div
                                    class="bar"
                                    role="progressbar"
                                    [attr.aria-label]="t('story.fishing.ui.tension')"
                                    [attr.aria-valuenow]="pct(fishing.snapshot()?.tension)"
                                    aria-valuemin="0"
                                    aria-valuemax="100"
                                >
                                    <!-- A HATCH, not a red zone: the break
                                         band has to survive a colour-blind
                                         player and a 0-saturation screenshot. -->
                                    <span class="danger" aria-hidden="true"></span>
                                    <div class="fill tension" [style.width.%]="pct(fishing.snapshot()?.tension)"></div>
                                    <span class="ticks" aria-hidden="true"></span>
                                </div>
                            </div>
                            @if (fishing.snapshot()?.pulling) {
                                <p class="pull-warning" role="status">
                                    <span class="pull-glyph">▲</span>{{ t('story.fishing.ui.release') }}
                                </p>
                            }
                        </div>
                    }

                    <div
                        #logEl
                        class="log"
                        role="log"
                        aria-live="polite"
                        [attr.aria-label]="t('story.fishing.ui.log')">
                        @for (msg of fishing.messages(); track $index) {
                            <p class="msg" [attr.aria-label]="msg">{{ msg }}</p>
                        }
                    </div>

                    <!-- The result's two buttons are a MENU, and #controlsEl is
                         what claims the pad and the arrows for it while
                         #castAgainButton exists — see the class doc. -->
                    <div class="controls" #controlsEl>
                        @if (isResult()) {
                            <button
                                #castAgainButton
                                type="button"
                                class="pmd-button action"
                                (click)="castAgain()">
                                {{ t('story.fishing.ui.castAgain') }}
                            </button>
                        } @else {
                            <button
                                type="button"
                                class="pmd-button pmd-button--primary action hold-button"
                                [class.urgent]="fishing.phase() === 'bite'"
                                (pointerdown)="onHoldStart($event)"
                                (pointerup)="onHoldEnd()"
                                (pointercancel)="onHoldEnd()"
                                (keydown.enter)="fishing.press()"
                                (keyup.enter)="fishing.release()"
                            >
                                {{ holdLabel() }}
                            </button>
                        }
                        <button type="button" class="pmd-button action" (click)="fishing.leave()">
                            {{ t('story.fishing.ui.leave') }}
                        </button>
                    </div>
                    <p class="hint">{{ hint() }}</p>
                </div>
            </div>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: none;
            }
            .fishing {
                position: absolute;
                inset: 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: flex-end;
                /* Design space: .overlay-wrapper's transform already applies
                   --ui-scale, so a raw px value IS the scaled one. */
                padding-bottom: 24px;
            }

            /* ─── The pond vignette ─────────────────────────────────────
               520x200 design px, sitting ON the panel: one border runs
               round both, so the scene and its read-outs read as a single
               window rather than two floating boxes. */
            .pond-stage {
                position: relative;
                width: min(520px, calc(var(--ui-box-w, 1920px) * 0.92));
                /* 230 design px of pond where there is room, and whatever is
                   left over the panel where there is not. The column is the
                   design box's full height, so letting ONE item shrink is
                   what keeps the stack inside it — a fixed height put the
                   stage's top clean off a portrait phone's ~180 real-px
                   canvas (2026-09-20 phone shot), and no arithmetic on
                   --ui-box-h can do this, because the panel's own height is
                   its text. Shrinking costs WATER, the layer with the least
                   in it: sky, bank and bobber are stated in px from the top
                   and do not move. */
                flex: 0 1 230px;
                min-height: 0;
                max-height: 230px;
                overflow: hidden;
                /* The stage is a sibling of .panel, not a child: without
                   these it drew its catch card in the browser's default
                   serif at the browser's default black. */
                color: #fff;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                text-shadow: var(--hud-text-shadow);
                border: var(--hud-panel-border);
                border-bottom: none;
                border-radius: 8px 8px 0 0;
                box-shadow: inset 0 0 24px rgba(4, 16, 32, 0.55);
                background: linear-gradient(#10314d 0%, #1b4c6b 38%, #164055 39%, #0c2334 100%);
            }
            .sky {
                position: absolute;
                inset: 0 0 auto 0;
                height: calc(var(--pond-waterline, 80px) + 4px);
                background:
                    radial-gradient(160px 70px at 22% 104%, rgba(255, 236, 178, 0.35), transparent 72%),
                    linear-gradient(#1c4f74 0%, #3f87a0 62%, #7cc0c6 100%);
            }
            .bank {
                position: absolute;
                top: calc(var(--pond-waterline, 80px) * 0.35);
                left: 0;
                width: 100%;
                height: calc(var(--pond-waterline, 80px) * 0.7 + 4px);
            }
            .bank-fill {
                fill: #1d5138;
                stroke: #45a06a;
                stroke-width: 2;
            }
            .reeds {
                position: absolute;
                top: calc(var(--pond-waterline, 80px) * 0.2);
                left: 0;
                width: 100%;
                height: calc(var(--pond-waterline, 80px) * 0.85);
            }
            .reed-group path {
                fill: none;
                stroke: #2f7d52;
                stroke-width: 3;
                stroke-linecap: round;
                transform-origin: bottom center;
                animation: reed-sway 5.5s ease-in-out infinite alternate;
            }
            .reed-heads ellipse {
                fill: #6b4a2a;
            }

            .water {
                position: absolute;
                inset: var(--pond-waterline, 80px) 0 0 0;
                overflow: hidden;
                background:
                    linear-gradient(rgba(122, 214, 255, 0.22), transparent 26%),
                    linear-gradient(#1d5c7c 0%, #12405c 55%, #081c2c 100%);
                border-top: 2px solid rgba(178, 236, 255, 0.5);
            }
            .shimmer {
                position: absolute;
                left: -60px;
                right: -60px;
                height: 3px;
                background: linear-gradient(90deg, transparent, rgba(198, 240, 255, 0.55), transparent);
                animation: drift 9s linear infinite;
            }
            .band-a {
                top: 16px;
                opacity: 0.6;
            }
            .band-b {
                top: 44px;
                animation-duration: 13s;
                animation-direction: reverse;
                opacity: 0.4;
            }
            .lily {
                position: absolute;
                width: 34px;
                height: 20px;
                border-radius: 50%;
                background: radial-gradient(circle at 34% 30%, #3f8c58, #1f5334 70%);
                box-shadow: 0 2px 0 rgba(0, 0, 0, 0.35);
                clip-path: polygon(0 0, 44% 0, 50% 46%, 56% 0, 100% 0, 100% 100%, 0 100%);
                animation: lily-float 7s ease-in-out infinite alternate;
            }
            .lily-a {
                left: 58px;
                top: 20px;
            }
            .lily-b {
                left: 396px;
                top: 40px;
                width: 27px;
                height: 16px;
                animation-duration: 9s;
            }

            .fish-shadow {
                position: absolute;
                left: 150px;
                top: 26px;
                width: 62px;
                height: 20px;
                border-radius: 50% 42% 50% 42%;
                background: radial-gradient(circle at 70% 50%, rgba(3, 20, 32, 0.85), rgba(3, 20, 32, 0.1));
                filter: blur(1px);
                animation: swim 3.4s ease-in-out infinite alternate;
            }
            .fish-shadow.darting {
                animation-duration: 0.9s;
            }

            .ripples {
                position: absolute;
                left: 196px;
                top: 10px;
                /* The bobber's own row, measured from the water's top edge. */
                width: 0;
                height: 0;
            }
            .ring {
                position: absolute;
                left: -46px;
                top: -12px;
                width: 92px;
                height: 24px;
                border: 2px solid rgba(190, 238, 255, 0.75);
                border-radius: 50%;
                opacity: 0;
                animation: ring 3s ease-out infinite;
            }
            .r2 {
                animation-delay: 1s;
            }
            .r3 {
                animation-delay: 2s;
            }
            /* A bite throws the rings out fast and hard. */
            .ripples.burst .ring {
                animation-duration: 0.9s;
                border-color: rgba(255, 244, 214, 0.9);
            }

            /* ─── Rod, line, bobber ───────────────────────────────────── */
            .tackle {
                position: absolute;
                inset: 0;
                width: 100%;
                height: 100%;
                overflow: visible;
            }
            .rod-shaft {
                fill: none;
                stroke: #8a5a30;
                stroke-width: 5;
                stroke-linecap: round;
            }
            .rod-grip {
                fill: none;
                stroke: #4a3220;
                stroke-width: 9;
                stroke-linecap: round;
            }
            .rod-eye {
                fill: none;
                stroke: #d8cba6;
                stroke-width: 1.4;
            }
            .line {
                fill: none;
                stroke: rgba(236, 248, 255, 0.85);
                stroke-width: 1.4;
            }
            .line.taut {
                stroke: #fff6d8;
                stroke-width: 2.2;
                filter: drop-shadow(0 0 4px rgba(255, 214, 120, 0.9));
            }

            .bobber {
                position: absolute;
                width: 18px;
                height: 26px;
                margin: -13px 0 0 -9px;
                filter: drop-shadow(0 3px 2px rgba(0, 0, 0, 0.45));
                /* Cast: the rig drops in once, when the overlay mounts. */
                animation: cast-in 520ms cubic-bezier(0.22, 0.9, 0.3, 1.1) 1;
            }
            .bobber span {
                position: absolute;
                left: 0;
                right: 0;
                display: block;
            }
            .bobber-top {
                top: 0;
                height: 12px;
                border-radius: 9px 9px 2px 2px;
                background: linear-gradient(#ff7a6e, #d8352f);
            }
            .bobber-belt {
                top: 11px;
                height: 3px;
                background: #20242c;
            }
            .bobber-base {
                top: 14px;
                height: 12px;
                border-radius: 2px 2px 9px 9px;
                background: linear-gradient(#fdfdfd, #b9c4cc);
            }
            .bobber-gloss {
                top: 3px;
                left: 3px;
                width: 4px;
                height: 6px;
                border-radius: 50%;
                background: rgba(255, 255, 255, 0.85);
            }
            .bobber.bobbing {
                animation:
                    cast-in 520ms cubic-bezier(0.22, 0.9, 0.3, 1.1) 1,
                    bob 1.9s ease-in-out infinite;
            }
            .bobber.sunk {
                animation: sink 320ms ease-out forwards;
            }

            .splash {
                position: absolute;
                width: 0;
                height: 0;
            }
            .drop {
                position: absolute;
                width: 5px;
                height: 5px;
                margin: -3px 0 0 -3px;
                border-radius: 50%;
                background: #d8f4ff;
                opacity: 0;
                animation: droplet 620ms ease-out 1;
            }
            .drop[data-drop='0'] { --dx: -36px; --dy: -24px; }
            .drop[data-drop='1'] { --dx: -20px; --dy: -40px; }
            .drop[data-drop='2'] { --dx: -6px; --dy: -46px; }
            .drop[data-drop='3'] { --dx: 8px; --dy: -44px; }
            .drop[data-drop='4'] { --dx: 22px; --dy: -36px; }
            .drop[data-drop='5'] { --dx: 36px; --dy: -20px; }

            .exclaim {
                position: absolute;
                width: 34px;
                height: 34px;
                margin: -17px 0 0 -17px;
                border-radius: 50%;
                background: radial-gradient(circle at 40% 34%, #fff8d8, #ffcf4a 62%, #e39a12);
                border: 2px solid #3a2a08;
                display: flex;
                align-items: center;
                justify-content: center;
                box-shadow: 0 0 18px rgba(255, 210, 90, 0.75);
                animation: pop 320ms cubic-bezier(0.2, 1.4, 0.4, 1) 1;
            }
            .exclaim-mark {
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1;
                color: #3a2a08;
                font-weight: 700;
                text-shadow: none;
            }

            /* ─── The catch card ──────────────────────────────────────── */
            .catch-card {
                position: absolute;
                left: 0;
                right: 0;
                bottom: 0;
                display: flex;
                align-items: center;
                gap: 10px;
                padding: 6px 12px;
                border-top: 2px solid var(--pmd-menu-border, #e8d7a0);
                background: linear-gradient(rgba(10, 22, 38, 0.72), rgba(6, 14, 26, 0.93));
                animation: card-in 340ms ease-out 1;
            }
            .catch-card.is-shiny {
                border-top-color: #ffe27a;
                box-shadow: 0 -4px 20px rgba(255, 226, 122, 0.35);
            }
            .catch-head {
                margin: 0;
                font-size: calc(9px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }
            .catch-head.lone {
                flex: 1;
                text-align: center;
                font-size: calc(11px * var(--ui-font-scale, 1));
            }
            .catch-art {
                position: relative;
                flex: 0 0 auto;
                width: 44px;
                height: 44px;
                display: flex;
                align-items: center;
                justify-content: center;
                border: 1px solid rgba(255, 255, 255, 0.28);
                border-radius: 6px;
                background: radial-gradient(circle at 50% 40%, rgba(122, 200, 255, 0.28), rgba(6, 18, 30, 0.9));
            }
            .catch-img {
                width: 38px;
                height: 38px;
                image-rendering: pixelated;
                object-fit: contain;
            }
            .catch-fallback {
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1;
            }
            .sparkle {
                position: absolute;
                width: 6px;
                height: 6px;
                background: #fff3b0;
                clip-path: polygon(50% 0, 60% 40%, 100% 50%, 60% 60%, 50% 100%, 40% 60%, 0 50%, 40% 40%);
                opacity: 0;
                animation: sparkle 1.6s ease-in-out infinite;
            }
            .s1 { left: 4px; top: 6px; }
            .s2 { right: 6px; top: 16px; animation-delay: 0.5s; }
            .s3 { left: 20px; bottom: 6px; animation-delay: 1s; }
            .catch-meta {
                min-width: 0;
            }
            .catch-name {
                margin: 1px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #fff;
            }
            .catch-size {
                margin-left: 8px;
                font-size: calc(8px * var(--ui-font-scale, 1));
                color: #bcd6e6;
            }
            /* Where an item catch went, written only after the save has it. */
            .catch-where {
                margin: 2px 0 0;
                font-size: calc(8px * var(--ui-font-scale, 1));
                color: #ffe9a8;
            }
            .catch-tags {
                margin: 3px 0 0;
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
            }
            .tag {
                display: inline-block;
                padding: 1px 6px;
                border: 1px solid rgba(255, 255, 255, 0.45);
                border-radius: 8px;
                font-size: calc(7px * var(--ui-font-scale, 1));
                color: #dbe8f2;
            }
            .tag.shiny {
                border-color: #ffe27a;
                color: #ffe27a;
            }

            .debug-label {
                position: absolute;
                top: 2px;
                right: 4px;
                font-size: calc(8px * var(--ui-font-scale, 1));
                color: #ffd54f;
                background: rgba(0, 0, 0, 0.6);
                padding: 1px 4px;
            }

            /* ─── The read-out panel ──────────────────────────────────── */
            .panel {
                pointer-events: auto;
                /* Never the item that gives way — see .pond-stage's flex. */
                flex: 0 0 auto;
                /* --ui-box-w is the design box in DESIGN px (the container
                   size ÷ --ui-scale), which is what "92% of the screen"
                   means in here. Raw vw would measure the real viewport and
                   then be scaled by the wrapper on top of that. */
                width: min(520px, calc(var(--ui-box-w, 1920px) * 0.92));
                /* The HUD token is translucent and this panel sits over a
                   painted map: a hedge behind the log cost real contrast in
                   the 2026-09-20 shots. The token still supplies the tint —
                   the plate under it supplies the 4.5:1. */
                background: linear-gradient(rgba(9, 17, 29, 0.94), rgba(5, 11, 20, 0.97)),
                    var(--hud-panel-bg);
                border: var(--hud-panel-border);
                border-radius: 0 0 8px 8px;
                padding: 10px 14px 12px;
                color: white;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                text-shadow: var(--hud-text-shadow);
            }
            .panel-head {
                display: flex;
                align-items: baseline;
                justify-content: space-between;
                gap: 8px;
                margin-bottom: 4px;
            }
            .mode-label {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            .rod-chip {
                font-size: calc(9px * var(--ui-font-scale, 1));
                padding: 1px 7px;
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 9px;
                opacity: 0.9;
                white-space: nowrap;
            }
            .phase-line {
                margin: 0 0 6px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }
            .phase-glyph {
                display: inline-block;
                min-width: 16px;
                margin-right: 4px;
                text-align: center;
            }

            .bars {
                margin-bottom: 6px;
            }
            .gauge + .gauge {
                margin-top: 5px;
            }
            .gauge-head {
                display: flex;
                justify-content: space-between;
                gap: 8px;
                margin: 0 0 2px;
                font-size: calc(9px * var(--ui-font-scale, 1));
                opacity: 0.85;
            }
            .bar {
                position: relative;
                height: 12px;
                /* Opaque: a 10%-white track over a painted map reads as the
                   map, and the fill's own edge stops being findable. */
                background: #0a1a26;
                border: 1px solid rgba(255, 255, 255, 0.45);
                border-radius: 3px;
                overflow: hidden;
            }
            .fill {
                position: relative;
                height: 100%;
            }
            .fill.progress {
                background: linear-gradient(#a9e8ff, #34a9dd);
                overflow: hidden;
            }
            .fill.tension {
                background: linear-gradient(#ffb199, #e0453c);
            }
            .sheen {
                position: absolute;
                top: 0;
                bottom: 0;
                width: 28px;
                background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.7), transparent);
                animation: sheen 1.6s linear infinite;
            }
            .ticks {
                position: absolute;
                inset: 0;
                pointer-events: none;
                background: repeating-linear-gradient(
                    90deg,
                    rgba(0, 0, 0, 0.38) 0 1px,
                    transparent 1px 10%
                );
            }
            /* The break band, as a hatch. Never a colour region alone. */
            .danger {
                position: absolute;
                left: 75%;
                right: 0;
                top: 0;
                bottom: 0;
                background: repeating-linear-gradient(
                    45deg,
                    rgba(255, 255, 255, 0.45) 0 2px,
                    transparent 2px 5px
                );
                border-left: 1px solid rgba(255, 255, 255, 0.75);
            }
            .gauge.strain .bar {
                border-color: #ffd86a;
                box-shadow: 0 0 8px rgba(255, 216, 106, 0.8);
            }
            .gauge.strain .fill.tension {
                /* A LAYER over the gradient, not a replacement for it: the
                   single-value override erased the red and left the strained
                   bar reading as an empty track (2026-09-20 shot 3). */
                background-image:
                    repeating-linear-gradient(45deg, rgba(0, 0, 0, 0.34) 0 3px, transparent 3px 7px),
                    linear-gradient(#ffb199, #e0453c);
            }
            .pull-warning {
                margin: 4px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #ffd86a;
            }
            .pull-glyph {
                display: inline-block;
                margin-right: 4px;
                animation: nudge 0.5s ease-in-out infinite alternate;
            }

            .log {
                /* One short transcript on a phone, four lines on a desktop.
                   The reel's two gauges are ~90 design px of panel, and on a
                   portrait canvas (box-h ~415) that was the difference
                   between a pond and a sliver. */
                max-height: clamp(46px, calc(var(--ui-box-h, 1080px) * 0.08), 76px);
                overflow-y: auto;
                margin: 6px 0;
                padding: 4px 6px;
                border-radius: 4px;
                background: rgba(0, 0, 0, 0.3);
                box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12);
            }
            .msg {
                margin: 0;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.4;
                opacity: 0.72;
            }
            .msg:last-child {
                opacity: 1;
                color: #fff;
            }

            .controls {
                display: flex;
                gap: 8px;
                flex-wrap: wrap;
            }
            .action {
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 6px 12px;
                /* A 44 real-px touch target at any size: font-scale times
                   the wrapper's scale is the magnification, never under 1. */
                min-width: max(56px, calc(44px * var(--ui-font-scale, 1)));
                min-height: max(56px, calc(44px * var(--ui-font-scale, 1)));
            }
            .hold-button {
                touch-action: none;
                user-select: none;
            }
            .hold-button.urgent {
                box-shadow: 0 0 0 2px #ffd86a, 0 0 14px rgba(255, 216, 106, 0.7);
            }
            .hint {
                margin: 6px 0 0;
                font-size: calc(9px * var(--ui-font-scale, 1));
                opacity: 0.75;
            }

            /* ─── Motion ───────────────────────────────────────────────
               Every keyframe below states an OFFSET multiplied by
               --ui-motion-shift, which styles.scss sets to 0 under
               prefers-reduced-motion. At 0 each animation collapses to its
               resting transform and only opacity moves, so the scene is a
               still painting that still reads. */
            @keyframes bob {
                0%,
                100% {
                    transform: translateY(0) rotate(0deg);
                }
                50% {
                    transform: translateY(calc(5px * var(--ui-motion-shift, 1)))
                        rotate(calc(-4deg * var(--ui-motion-shift, 1)));
                }
            }
            @keyframes sink {
                from {
                    transform: translateY(0);
                }
                to {
                    transform: translateY(calc(9px * var(--ui-motion-shift, 1)));
                }
            }
            @keyframes cast-in {
                from {
                    transform: translate(calc(150px * var(--ui-motion-shift, 1)),
                        calc(-90px * var(--ui-motion-shift, 1)));
                    opacity: 0;
                }
                to {
                    transform: translate(0, 0);
                    opacity: 1;
                }
            }
            @keyframes ring {
                0% {
                    transform: scale(calc(1 - 0.75 * var(--ui-motion-shift, 1)));
                    opacity: 0;
                }
                25% {
                    opacity: 0.7;
                }
                100% {
                    transform: scale(1);
                    opacity: 0;
                }
            }
            @keyframes droplet {
                0% {
                    transform: translate(0, 0) scale(1);
                    opacity: 0.95;
                }
                100% {
                    transform: translate(calc(var(--dx, 0px) * var(--ui-motion-shift, 1)),
                        calc(var(--dy, 0px) * var(--ui-motion-shift, 1))) scale(0.4);
                    opacity: 0;
                }
            }
            @keyframes pop {
                from {
                    transform: scale(calc(1 - 0.55 * var(--ui-motion-shift, 1)));
                    opacity: 0;
                }
                to {
                    transform: scale(1);
                    opacity: 1;
                }
            }
            @keyframes card-in {
                from {
                    transform: translateX(-50%) translateY(calc(14px * var(--ui-motion-shift, 1)));
                    opacity: 0;
                }
                to {
                    transform: translateX(-50%) translateY(0);
                    opacity: 1;
                }
            }
            @keyframes drift {
                from {
                    transform: translateX(0);
                }
                to {
                    transform: translateX(calc(-120px * var(--ui-motion-shift, 1)));
                }
            }
            @keyframes swim {
                from {
                    transform: translateX(calc(-26px * var(--ui-motion-shift, 1)));
                }
                to {
                    transform: translateX(calc(26px * var(--ui-motion-shift, 1)));
                }
            }
            @keyframes lily-float {
                from {
                    transform: translate(0, 0);
                }
                to {
                    transform: translate(calc(6px * var(--ui-motion-shift, 1)),
                        calc(-3px * var(--ui-motion-shift, 1)));
                }
            }
            @keyframes reed-sway {
                from {
                    transform: rotate(calc(-2.5deg * var(--ui-motion-shift, 1)));
                }
                to {
                    transform: rotate(calc(2.5deg * var(--ui-motion-shift, 1)));
                }
            }
            @keyframes sheen {
                from {
                    transform: translateX(calc(-40px * var(--ui-motion-shift, 1)));
                }
                to {
                    transform: translateX(calc(240px * var(--ui-motion-shift, 1)));
                }
            }
            @keyframes nudge {
                from {
                    transform: translateY(0);
                }
                to {
                    transform: translateY(calc(-3px * var(--ui-motion-shift, 1)));
                }
            }
            @keyframes sparkle {
                0%,
                100% {
                    opacity: 0;
                    transform: scale(calc(1 - 0.4 * var(--ui-motion-shift, 1)));
                }
                40% {
                    opacity: 1;
                    transform: scale(1);
                }
            }
        `,
    ],
})
export class FishingOverlayComponent {
    protected readonly inputDevice = inject(InputDeviceService);
    protected readonly fishing = inject(FishingService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly dialogService = inject(DialogService);
    private readonly bindings = inject(InputBindingsService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly trans = inject(TranslationService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly assets = inject(AssetService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly debug =
        typeof window !== 'undefined' && window.location.search.includes('debug');

    protected readonly droplets = DROPLETS;
    /** Spelled out whole so validate:story-keys can see every one. */
    protected readonly landedInKeys: Record<CatchDestination, string> = {
        bag: 'story.fishing.ui.landedIn.bag',
        storage: 'story.fishing.ui.landedIn.storage',
        held: 'story.fishing.ui.landedIn.held',
    };
    protected readonly bobberX = BOBBER_X;

    /** Resolved CDN art for the current catch card (portrait or item). */
    private readonly art = signal<string | null>(null);
    private readonly logEl = viewChild<ElementRef<HTMLElement>>('logEl');
    private readonly stageEl = viewChild<ElementRef<HTMLElement>>('stageEl');
    private readonly controlsEl = viewChild<ElementRef<HTMLElement>>('controlsEl');
    private readonly castAgainButton = viewChild<ElementRef<HTMLButtonElement>>('castAgainButton');
    /** The result panel's hold on the pad — see `claimResultInput`. */
    private releaseClaim: (() => void) | null = null;
    private claimedButton: HTMLButtonElement | null = null;
    /**
     * The stage's height in DESIGN px. `offsetHeight` is the right reading
     * here precisely because it ignores the ancestor `transform` that design
     * space is scaled by — it answers in the same units the rest of this
     * component authors in.
     */
    private readonly stageHeight = signal(STAGE_MAX_H);

    private lastPhase = 'idle';

    constructor() {
        // The player's buttons, not ours: a remap re-runs the registration,
        // which `registerAction` overwrites by name (the home editor's rule).
        effect(() => {
            this.bindings.bindings();
            for (const action of FISHING_ACTIONS) {
                this.gamepad.registerAction(action, {
                    gamepad: { buttons: [...this.bindings.buttonsFor(action)] },
                });
            }
        });
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(event => {
                if (!this.fishing.pondActive() || this.dialogService.hasOpenDialogs()) return;
                if (event.action === INPUT_ACTIONS.FISHING_STRIKE) {
                    // While the result panel holds the claim, Ⓐ is the
                    // dialog bridge's "activate the focused button" — the
                    // line is in, and there is nothing to strike.
                    if (this.releaseClaim) return;
                    if (event.type === 'down') this.fishing.press();
                    else this.fishing.release();
                } else if (event.action === INPUT_ACTIONS.FISHING_LEAVE && event.type === 'down') {
                    void this.fishing.leave();
                }
            });
        this.claimResultInput();
        // Phase-edge feedback: SFX on bite/land/lose, pad rumble on the bite.
        // A Lakeside 3D cast plays its own (features/fishing-3d).
        effect(() => {
            const phase = this.fishing.pondActive() ? this.fishing.phase() : 'idle';
            if (phase === this.lastPhase) return;
            this.lastPhase = phase;
            if (phase === 'bite') {
                this.playSfx('menuConfirm', UI_SFX_VOLUME.textConfirm);
                this.rumble();
            } else if (phase === 'landed') {
                this.playSfx('menuConfirm', UI_SFX_VOLUME.textConfirm);
            } else if (phase === 'missed' || phase === 'escaped') {
                this.playSfx('menuCancel', UI_SFX_VOLUME.menuNav);
            }
        });
        // The pond composes itself to the height it actually got. The stage
        // shrinks on a short canvas (see its flex rule), and a waterline
        // fixed at 80 design px then left a portrait phone with 34 px of
        // water under a full-size sky. One measured number moves the
        // horizon, the bank, the reeds and the bobber together.
        effect(onCleanup => {
            const host = this.stageEl()?.nativeElement;
            if (!host) return;
            const read = () => this.stageHeight.set(host.offsetHeight || STAGE_MAX_H);
            read();
            if (typeof ResizeObserver === 'undefined') return;
            const observer = new ResizeObserver(read);
            observer.observe(host);
            onCleanup(() => observer.disconnect());
        });
        // The transcript follows its own tail. The log KEEPS its scrollbar
        // (doc 29 §8 fences it as a transcript, not a chooser) — but a
        // scrollbar parked at the top is a log whose newest line, which is
        // the one naming the fish you just landed, is off screen. The
        // 2026-09-20 shots caught exactly that: "Landed a Horsea!" was two
        // lines below the fold.
        effect(() => {
            const count = this.fishing.messages().length;
            const host = this.logEl()?.nativeElement;
            if (!host || count === 0) return;
            // After the new row is laid out, not during this pass.
            requestAnimationFrame(() => {
                host.scrollTop = host.scrollHeight;
            });
        });
        // The catch card's art. A miss resolves to null and the card falls
        // back to its drawn glyph — nothing here can leave a stale portrait.
        effect(() => {
            const caught = this.fishing.lastCatch();
            this.art.set(null);
            if (caught) void this.resolveArt(caught);
        });
        this.destroyRef.onDestroy(() => {
            // A claim nobody releases eats every B press in the app after it.
            this.releaseClaim?.();
            for (const action of FISHING_ACTIONS) this.gamepad.unregisterAction(action);
        });
    }

    /**
     * The result panel takes the pad (owner 2026-09-23: "Cast again" could
     * not be reached from a controller).
     *
     * Landed / missed / escaped is a MENU — Cast again and Leave — but this
     * overlay is mounted inline on the canvas overlay, not in a CDK pane, so
     * the one bridge from a pad button to DOM focus (`DialogService`) had
     * nothing to drive: the d-pad walked nothing, and Ⓐ went to
     * `fishing.press()`, which is a no-op once the line is in. So while the
     * Cast again button exists this CLAIMS the input, exactly as the
     * Stadium's results panel does: Cast again takes focus, the d-pad and
     * the arrow keys rove between the two buttons, Ⓐ / Enter / Space
     * activate the focused one, and Ⓑ leaves.
     *
     * Two things differ from the Stadium, both because this panel appears
     * in the middle of play on the button that was playing:
     *
     * - **The claim is guarded** (`guardConfirm`). Reeling IS holding Ⓐ, the
     *   pad re-emits "down" for as long as it is held, and the fish lands
     *   under the thumb — an unguarded claim cast again on the next repeat.
     *   Ⓐ has to be let go and pressed afresh, and not in the first
     *   `BALANCE.confirmGraceMs`.
     * - **The claim follows the BUTTON, not the phase** — the same identity
     *   rule as the Stadium, so a re-render neither re-takes the claim nor
     *   steals focus back off Leave.
     *
     * While the line is out nothing here is claimed and the pad is exactly
     * what it was: Ⓐ strikes and reels, Ⓑ leaves.
     */
    private claimResultInput(): void {
        effect(() => {
            const button = this.castAgainButton()?.nativeElement ?? null;
            if (button === this.claimedButton) return;
            this.releaseClaim?.();
            this.releaseClaim = null;
            this.claimedButton = button;
            const panel = this.controlsEl()?.nativeElement;
            if (!button || !panel) return;
            this.releaseClaim = this.dialogService.claimInput({
                element: panel,
                cancel: () => void this.fishing.leave(),
                guardConfirm: true,
            });
            button.focus();
        });
    }

    @HostListener('document:keydown', ['$event'])
    onKeydown(event: KeyboardEvent): void {
        if (!this.fishing.pondActive() || this.dialogService.hasOpenDialogs()) return;
        if (event.repeat) return;
        const action = this.bindings.actionFor(event, FISHING_ACTIONS);
        if (action === INPUT_ACTIONS.FISHING_STRIKE) {
            // A focused button's own activation keys are the button's.
            if (this.activatesFocusedButton(event)) return;
            event.preventDefault();
            this.fishing.press();
        } else if (action === INPUT_ACTIONS.FISHING_LEAVE) {
            event.preventDefault();
            void this.fishing.leave();
        }
    }

    @HostListener('document:keyup', ['$event'])
    onKeyup(event: KeyboardEvent): void {
        if (!this.fishing.pondActive() || this.dialogService.hasOpenDialogs()) return;
        if (this.bindings.actionFor(event, FISHING_ACTIONS) !== INPUT_ACTIONS.FISHING_STRIKE) return;
        if (this.activatesFocusedButton(event)) return;
        event.preventDefault();
        this.fishing.release();
    }

    /** Space/Enter on Leave or Cast again: let the browser click it. */
    private activatesFocusedButton(event: KeyboardEvent): boolean {
        return (
            ConfirmGrace.activates(event.key) &&
            event.target instanceof Element &&
            event.target.closest('button:not(.hold-button)') !== null
        );
    }

    /**
     * The controls line, in the glyphs the player's bindings actually have
     * (`input-bindings.config.ts`) — and a word on touch, where a glyph for a
     * key nobody has would be a lie. The result panel's confirm is the dialog
     * bridge's (Ⓐ / Enter), which is not remappable.
     */
    protected hint(): string {
        const leave =
            this.inputDevice.binding(INPUT_ACTIONS.FISHING_LEAVE) || this.t('story.fishing.ui.leave');
        if (this.isResult()) {
            const again =
                this.inputDevice.shortcut(['enter'], [LibGamepadButton.A]) ||
                this.t('story.fishing.ui.castAgain');
            return this.t('story.fishing.ui.resultHint', { again, leave });
        }
        const strike =
            this.inputDevice.binding(INPUT_ACTIONS.FISHING_STRIKE) || this.t('story.fishing.ui.strike');
        return this.t('story.fishing.ui.hint', { strike, leave });
    }

    protected onHoldStart(event: PointerEvent): void {
        (event.target as HTMLElement).setPointerCapture(event.pointerId);
        this.fishing.press();
    }

    protected onHoldEnd(): void {
        this.fishing.release();
    }

    protected castAgain(): void {
        this.fishing.end();
        void this.fishing.start();
    }

    protected isResult(): boolean {
        const phase = this.fishing.phase();
        return phase === 'landed' || phase === 'missed' || phase === 'escaped';
    }

    /** The water is thrown: a bite, a landing, or a snapped line. */
    protected splashing(): boolean {
        const phase = this.fishing.phase();
        return phase === 'bite' || phase === 'landed' || phase === 'escaped';
    }

    /** Something is on the hook from the bite until the line clears. */
    protected fishOnHook(): boolean {
        const phase = this.fishing.phase();
        return phase === 'bite' || phase === 'reel';
    }

    protected pulling(): boolean {
        return this.fishing.snapshot()?.pulling === true;
    }

    protected artUrl(): string | null {
        return this.art();
    }

    /** Where the water starts, in design px down the stage. */
    protected waterline(): number {
        return Math.round(
            Math.min(WATERLINE_MAX, Math.max(WATERLINE_MIN, this.stageHeight() * WATERLINE_RATIO)),
        );
    }

    protected bobberY(): number {
        return this.waterline() + BOBBER_DEPTH;
    }

    /**
     * The "!" sits over the bobber, but never half off the top of a stage
     * that a portrait phone has shortened — 18 px is its own radius.
     */
    protected exclaimY(): number {
        return Math.max(18, this.bobberY() - 46);
    }

    // ─── The drawn tackle ───

    /**
     * The rod's bend, as an SVG rotation about its butt. Tension — not time
     * — is the input, so this is exact under reduced motion instead of being
     * an animation that would have to be suppressed.
     */
    private rodAngleDeg(): number {
        const tension = this.fishing.snapshot()?.tension ?? 0;
        const strain = this.pulling() ? 1.35 : 1;
        return -7 * Math.min(1, tension) * strain;
    }

    protected rodTransform(): string {
        return `rotate(${this.rodAngleDeg().toFixed(2)} ${ROD_PIVOT.x} ${ROD_PIVOT.y})`;
    }

    /**
     * Rod tip → bobber. The line SAGS on a slack line and pulls straight as
     * tension rises, which is the reel's whole story told without a colour.
     */
    protected linePath(): string {
        const tension = Math.min(1, this.fishing.snapshot()?.tension ?? 0);
        const tip = rotatePoint(ROD_TIP, ROD_PIVOT, this.rodAngleDeg());
        const bobberY = this.bobberY();
        const sag = 30 * (1 - tension);
        const midX = (tip.x + BOBBER_X) / 2;
        const midY = (tip.y + bobberY) / 2 + sag;
        return `M${tip.x.toFixed(1)} ${tip.y.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${BOBBER_X} ${bobberY}`;
    }

    // ─── Labels ───

    protected phaseText(): string {
        switch (this.fishing.phase()) {
            case 'starting':
                return this.t('story.fishing.ui.phase.starting');
            case 'wait':
                return this.t('story.fishing.ui.phase.wait');
            case 'bite':
                return this.t('story.fishing.ui.phase.bite');
            case 'reel':
                return this.t('story.fishing.ui.phase.reel');
            case 'landed':
                return this.t('story.fishing.ui.phase.landed');
            case 'missed':
                return this.t('story.fishing.ui.phase.missed');
            case 'escaped':
                return this.t('story.fishing.ui.phase.escaped');
            default:
                return '';
        }
    }

    /**
     * A SHAPE per phase, beside the word. 1.4.1: the scene's colour and its
     * motion are both decoration — the phase is legible from the glyph and
     * the sentence alone.
     */
    protected phaseGlyph(): string {
        switch (this.fishing.phase()) {
            case 'starting':
                return '·';
            case 'wait':
                return '~';
            case 'bite':
                return '!';
            case 'reel':
                return '↑';
            case 'landed':
                return '★';
            case 'missed':
                return '…';
            case 'escaped':
                return '✕';
            default:
                return '';
        }
    }

    protected holdLabel(): string {
        return this.fishing.phase() === 'reel'
            ? this.t('story.fishing.ui.holdReel')
            : this.t('story.fishing.ui.strike');
    }

    protected rodName(): string {
        const rod = this.fishing.rod?.();
        const def = FISHING_RODS.find(r => r.id === rod);
        return def ? this.t(def.nameKey) : '';
    }

    protected tierLabel(tier: string): string {
        return this.t(`story.fishing.ui.tier.${tier}`);
    }

    /** No CDN art for pearls, crates or lost line — draw a glyph instead. */
    protected fallbackGlyph(caught: FishingCatchView): string {
        switch (caught.junkKind) {
            case 'money':
                return '◍';
            case 'furniture':
                return '▤';
            case 'lines':
                return '∿';
            default:
                return '?';
        }
    }

    protected pct(fraction: number | undefined): number {
        return Math.round((fraction ?? 0) * 100);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    // ─── Art ───

    /**
     * Portraits for a Pokémon, `item/<texture>.png` for a berry — the
     * table-dialog resolution, reused rather than re-derived. A shiny asks
     * for portrait variant `0001` and the loader falls back to `0000` when a
     * species has no shiny set, so this never leaves the card blank.
     */
    private async resolveArt(caught: FishingCatchView): Promise<void> {
        try {
            if (caught.kind === 'junk') {
                if (caught.itemTexture) {
                    this.art.set(this.assets.getAssetUrl(`item/${caught.itemTexture}.png`));
                }
                return;
            }
            if (!caught.species) return;
            const id = getPMDSpriteInfo(caught.species).spriteId;
            const { variant } = await this.portraits.getTraitsForVariant(
                id,
                caught.shiny ? '0001' : undefined,
            );
            if (!variant || variant.traits.length === 0) return;
            const trait =
                variant.traits.find(t => t.toLowerCase() === 'normal') ?? variant.traits[0];
            // Still the same catch? A fast "cast again" can land between the
            // two awaits, and a stale portrait on a new card is a lie.
            if (this.fishing.lastCatch() !== caught) return;
            this.art.set(this.portraits.buildImageUrl(id, variant, trait));
        } catch {
            /* no portrait — the card keeps its drawn frame and its label */
        }
    }

    private playSfx(key: string, volume: number): void {
        try {
            this.soundFx.play(key, { volume });
        } catch {
            /* sound not loaded — ignore */
        }
    }

    /** Pad rumble on the bite, where the hardware supports it. */
    private rumble(): void {
        try {
            const pad = activeGamepad();
            const actuator = (
                pad as (Gamepad & { vibrationActuator?: { playEffect?: (type: string, params: object) => Promise<unknown> } }) | null
            )?.vibrationActuator;
            void actuator?.playEffect?.('dual-rumble', {
                duration: 200,
                strongMagnitude: 0.6,
                weakMagnitude: 0.4,
            });
        } catch {
            /* no haptics — ignore */
        }
    }
}

/** Rotate `point` about `pivot` by `deg` (SVG's sense: positive = clockwise). */
function rotatePoint(
    point: { x: number; y: number },
    pivot: { x: number; y: number },
    deg: number,
): { x: number; y: number } {
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dx = point.x - pivot.x;
    const dy = point.y - pivot.y;
    return {
        x: pivot.x + dx * cos - dy * sin,
        y: pivot.y + dx * sin + dy * cos,
    };
}
