import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, afterRenderEffect, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { LibGameButtonDirective, LibGameCountComponent, LibGamepadButton, LibGamepadService, LibToolTipDirective } from '@singularity/ngx-ui';
import { IssueReportInputService } from '../../../../core/services/report-shortcut/issue-report-input.service';
import { TouchDeckYieldService } from '../../../../core/services/touch-device/touch-deck-yield.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { TranslationService } from '@singularity/ngx-utils';
import {
    canvasTouchesClaimed,
    setVirtualButton as setPadButton,
    setVirtualPadEnabled,
    setVirtualStick as setPadStick,
} from '../../../../shared/lib/input/virtual-pad';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';
import { UprightLayoutService } from '../../../../core/services/touch-device/upright-layout.service';
import { PICTURE_LOG_ID, PictureLogService } from '../../../../core/services/touch-device/picture-log.service';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import { HudDockService } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { HubMenuService } from '../../../../core/services/town-menu/hub-menu.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { StoryTapAdvanceService } from '../../../../core/services/dialog/story-tap-advance.service';
import { TownFaceHoldService } from '../../../../core/services/input/town-face-hold.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { CoveredControls, DeckRect, TouchDeckControls } from './touch-deck-band';
import { SidewaysTrialService } from '../../services/sideways-trial/sideways-trial.service';
import {
    START_ROOM_VAR,
    THUMB_ROOM_VAR,
    barBand,
    coveredControls,
    dockRoom,
    endBand,
    publishBarBand,
    publishDockRoom,
    publishEndBand,
    publishStoryInsets,
    storyBandInsets,
    thumbRoom,
} from './touch-deck-band';

/**
 * On-screen touch controls that impersonate a standard-mapping gamepad, so
 * every existing input consumer works unchanged. Each press/stick move is
 * written to BOTH input worlds (doc 10):
 *  - virtual-pad.ts → polled by Phaser gameplay via activeGamepad()
 *  - LibGamepadService.setVirtual* → event stream for menus/dialogs/HUD
 *
 * The stick additionally synthesizes d-pad steps (with hysteresis) into
 * the UI world only, so flicking it scrolls menus — hardware sticks don't
 * do that, but on touch there's no separate d-pad to fall back to. They are
 * taps on a touch pace of their own, not a held d-pad (`syncMenuDpad`).
 *
 * On a dungeon floor the stick is NOTCHED (owner, dec7 review 2026-12-06):
 * its base shows the eight tile directions, and what gameplay reads snaps to
 * the nearest one (`snapStickToNotch`), the knob riding that notch. A café
 * chef on a shift walks in the same eight, so it is notched there too
 * (`TouchDeckService.eightDirections`, owner 2026-12-25). In town it stays a
 * plain analog stick, because the walker does go any way it points.
 *
 * Settings, Controls can put a D-PAD in the stick's place (player request
 * #7600, `UiSettingsService.touchPad`): the same box, fixed, that a plain tap
 * steps. Gameplay reads the same left stick at full tilt in one of the eight
 * directions (`dpadNotch`), so every scene the stick drives the D-pad drives
 * by the same rules; the UI world gets a HELD d-pad button, so a menu
 * repeats at a real pad's pace instead of the stick's slower one. A diagonal
 * is a touch between two arrows, or a finger on each of two neighboring arms
 * (`dpadFingers`), as two buttons are on a real pad; a menu steps one way.
 *
 * Settings, Controls also sets how big the stick and the face buttons are
 * (`UiSettingsService.touchButtonSize`; the sizes themselves are
 * phaser-game.component.scss's, since an upright floor's picture takes what
 * they leave) and can swap their sides (`touchSidesSwapped`). L, R, START and !
 * keep their size, which is a finger's at every choice, and their places: L is
 * the left shoulder whatever stands under it.
 *
 * Layout is pure CSS: portrait = an opaque deck in normal flow below the
 * canvas (phaser-game.component.scss gives it the remaining height);
 * landscape = translucent fixed overlays in the canvas corners.
 * Mount it only on touch devices (TouchDeviceService).
 *
 * While it is mounted it measures its own controls and publishes the band a
 * bottom-docked panel may use without covering any of them
 * (`touch-deck-band.ts`): the story box sits there, in the empty middle of
 * the portrait deck and between the landscape corners, and on its side the
 * dungeon's slim row keeps between the corners above START (`barBand`).
 *
 * A story box's backdrop lies over the whole deck, transparent, so the deck
 * looks live under it. While lines are read that is fine: a tap anywhere
 * reads on. At a QUESTION a page tap does nothing, so A, B and the stick were
 * dead with the cursor sitting on a reply, and only a touch on the reply's
 * own words went on: "Snubbull question freeze the game" (player report,
 * 2026-12-22). A yes/no prompt (`DialogService.confirm`) was the same. So
 * while a question is up the deck takes a finger on its face buttons and
 * stick back from the backdrop (`underQuestion`).
 *
 * On a floor of a phone held upright the row has the log's button too, in
 * its middle (`PictureLogService`).
 *
 * Magnification (ui-scale.config.ts, the overlay's siblings): the LABELS
 * read `--ui-magnification`, so the player's text size reaches them as it
 * reaches every other surface. The controls themselves do not: a button, the
 * stick and their gaps are sized for a thumb, a physical length like the
 * safe-area insets they sit inside, so they stay real px and viewport
 * clamps. Each label's authored size is today's phone size over the phone's
 * ~1.25 magnification, and it still fits its button at the 2x setting
 * there.
 */
@Component({
    selector: 'app-touch-controls',
    standalone: true,
    imports: [LibToolTipDirective, LibGameButtonDirective, LibGameCountComponent, HudIconComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <!-- touchstart preventDefault: Safari ignores pointerdown's
             preventDefault for compatibility mouse events — without this,
             every tap ALSO fires mousedown/click ~300ms later, stealing
             focus to these buttons (breaking the dialog A-confirm) and
             double-firing on DOM menus. Chrome honors pointerdown alone. -->
        <div
            #deck
            class="deck"
            [class.swapped]="swapped()"
            [class.bigger]="bigger()"
            [attr.data-screen-notice-avoid]="portraitDeck() ? '' : null"
            [attr.data-hud-obstacle]="portraitDeck() ? '' : null"
            [class.end-yielded]="deckYield.endYielded()"
            [class.start-yielded]="deckYield.startYielded()"
            [class.stick-yielded]="deckYield.stickYielded()"
            (contextmenu)="$event.preventDefault()"
            (touchstart)="$event.preventDefault()">
            <!-- As wide and as tall as the safe area's insets: the one box
                 whose size changes when the phone is turned end for end
                 (the notch swaps sides, the window keeps its size). -->
            <span #insetProbe class="inset-probe" aria-hidden="true"></span>
            <div class="top-row" [class.with-log]="log.offered()">
            <button
                type="button"
                data-screen-notice-avoid
                data-hud-obstacle
                class="pill shoulder-l"
                [class.covered]="covered().shoulders"
                [attr.aria-label]="aria.l"
                [class.pressed]="held().has(BTN.LT)"
                [class.captioned]="wheelCaptions()"
                (pointerdown)="press($event, BTN.LT)"
                (pointerup)="release($event, BTN.LT)"
                (pointercancel)="release($event, BTN.LT)"
                (lostpointercapture)="release($event, BTN.LT)"
            >
                L
                <!-- On a floor each shoulder opens its own wheel (#6105):
                     L the moves, R the quick items. The names say so; this
                     is the sighted half, as Y's caption is. -->
                @if (wheelCaptions()) {
                    <span class="pill-caption" aria-hidden="true">{{ captions.l }}</span>
                }
            </button>
            <!-- Select left, Start right, as on a real controller (owner
                 2026-11-06): ! is the pad's SELECT (the issue report,
                 input-bindings.config.ts). DOM order is the visual order
                 in portrait, so Tab walks L, !, START, R. -->
            <button
                type="button"
                data-screen-notice-avoid
                data-hud-obstacle
                class="pill report"
                [class.covered]="covered().foot"
                [attr.aria-label]="reportLabel()"
                [libTooltip]="reportLabel()" libTooltipPassEscape
                (touchstart)="$event.stopPropagation()"
                (click)="reports.open()"
            ><span aria-hidden="true">!</span></button>
            <!-- The dungeon's log, in the middle of the row on a floor of a
                 phone held upright (owner 2026-12-27): the one button that
                 opens it and puts it away, so while the log is open it stands
                 over the panel, in the same place. A click, not a pad press:
                 no button of a pad is its own. -->
            @if (log.offered()) {
            <button
                type="button"
                libGameBtn variant="secondary"
                data-screen-notice-avoid
                data-hud-obstacle
                class="pill log"
                [class.open]="log.open()"
                [attr.aria-label]="logLabel()"
                [attr.aria-expanded]="log.open()"
                [attr.aria-controls]="log.open() ? logId : null"
                [attr.aria-disabled]="log.live() ? null : 'true'"
                (touchstart)="$event.stopPropagation()"
                (mousedown)="$event.preventDefault()"
                (click)="log.toggle()"
            >
                <app-hud-icon [name]="log.open() ? 'chevron-down' : 'log'" />
                <lib-game-count class="start-badge" [count]="log.unread()" />
            </button>
            }
            <button
                type="button"
                data-screen-notice-avoid
                data-hud-obstacle
                class="pill start"
                [class.covered]="covered().foot"
                [attr.aria-label]="startLabel()"
                [class.pressed]="held().has(BTN.START)"
                (pointerdown)="press($event, BTN.START)"
                (pointerup)="release($event, BTN.START)"
                (pointercancel)="release($event, BTN.START)"
                (lostpointercapture)="release($event, BTN.START)"
            >
                START
                <!-- Friend requests waiting (owner 2026-12-02): START opens
                     the town menu, whose Friends row they are on. The label
                     says the count in words; the badge is decorative. -->
                <lib-game-count class="start-badge" [count]="hubMenu.friendRequests()" />
            </button>
            <button
                type="button"
                data-screen-notice-avoid
                data-hud-obstacle
                class="pill shoulder-r"
                [class.covered]="covered().shoulders"
                [attr.aria-label]="aria.r"
                [class.pressed]="held().has(BTN.RT)"
                [class.captioned]="wheelCaptions()"
                (pointerdown)="press($event, BTN.RT)"
                (pointerup)="release($event, BTN.RT)"
                (pointercancel)="release($event, BTN.RT)"
                (lostpointercapture)="release($event, BTN.RT)"
            >
                R
                @if (wheelCaptions()) {
                    <span class="pill-caption" aria-hidden="true">{{ captions.r }}</span>
                }
            </button>
            </div>

            <div class="main-row">
            <!-- Floating stick (owner playtest 2026-10-21): a touch anywhere
                 in this zone plants the base under the finger, so a swipe
                 from wherever the thumb lands is the direction, not a tap
                 on an exact spot. Pointer handling lives on window (see
                 onPointerDown) because in landscape the zone also claims
                 the bare canvas around the resting base. A picture of the
                 stick, not a slider: it is a pointer surface, and walking
                 has its own keyboard and pad routes. -->
            <div #stickZone class="stick-zone">
                <div
                    #stickBase
                    class="stick-base"
                    data-screen-notice-avoid
                    data-hud-obstacle
                    role="img"
                    [attr.aria-label]="aria.move"
                    [class.planted]="planted() !== null"
                    [class.covered]="covered().stick"
                    [class.dpad]="dpad()"
                    [style.left.px]="planted()?.left ?? null"
                    [style.top.px]="planted()?.top ?? null"
                >
                    @if (dpad()) {
                    <!-- Settings, Touch controls: D-pad. The cross alone, no
                         disc behind it (owner 2026-12-23). It is drawn
                         twice, a dark line under a light one, so its edge
                         holds over any scene (1.4.11). A held arm fills and
                         its arrow grows; between two arms, both do. -->
                    <svg class="cross" viewBox="0 0 90 90" aria-hidden="true">
                        <path class="cross-halo" [attr.d]="crossPath" />
                        <path class="cross-body" [attr.d]="crossPath" />
                        @for (arm of dpadArms; track arm) {
                            <g class="arm" [class.on]="armHeld(arm)" [attr.transform]="'rotate(' + arm * 45 + ' 45 45)'">
                                <rect class="arm-fill" x="32" y="5" width="26" height="26" rx="4" />
                                <path class="arrow" d="M45 10 L53 22 L37 22 Z" />
                            </g>
                        }
                    </svg>
                    } @else {
                    <!-- The eight tile directions, on a floor only: the
                         knob snaps to them, and the one it is on lights. -->
                    @if (notched()) {
                        @for (notch of notches; track notch) {
                            <span
                                class="notch"
                                aria-hidden="true"
                                [class.on]="activeNotch() === notch"
                                [style.transform]="'rotate(' + notch * 45 + 'deg)'"
                            ></span>
                        }
                    }
                    <div
                        class="stick-knob"
                        [class.engaged]="stickEngaged()"
                        [style.transform]="'translate(' + knob().x + 'px,' + knob().y + 'px)'"
                    ></div>
                    }
                </div>
            </div>

            <div
                #diamond
                class="diamond"
                [class.covered]="covered().faces"
                [class.xbox]="xboxFaces()"
                data-screen-notice-avoid
                data-hud-obstacle
            >
                @for (btn of faceButtons(); track btn.index) {
                    <button
                        type="button"
                        class="face"
                        [class]="'face face-' + btn.key"
                        [style.grid-area]="btn.key"
                        [attr.aria-label]="btn.aria"
                        [class.pressed]="held().has(btn.index)"
                        [class.captioned]="btn.key === 'y' && yHoldsToTurn()"
                        (pointerdown)="press($event, btn.index)"
                        (pointerup)="release($event, btn.index)"
                        (pointercancel)="release($event, btn.index)"
                        (lostpointercapture)="release($event, btn.index)"
                    >
                        {{ btn.label }}
                        <!-- On a floor, Y says what it does: HOLD it to turn
                             in place (a tap only turns to the next foe, and
                             with none in sight seemed to do nothing). Its
                             name already says so; this is the sighted half. -->
                        @if (btn.key === 'y' && yHoldsToTurn()) {
                            <span class="face-caption" aria-hidden="true">{{ yCaption() }}</span>
                        }
                    </button>
                }
            </div>
            </div>
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
                touch-action: none;
                user-select: none;
                -webkit-user-select: none;
                -webkit-touch-callout: none;
            }

            .deck {
                height: 100%;
            }

            .inset-probe {
                position: fixed;
                top: 0;
                left: 0;
                width: calc(1px + env(safe-area-inset-left, 0px));
                height: calc(1px + env(safe-area-inset-top, 0px) + env(safe-area-inset-bottom, 0px));
                visibility: hidden;
                pointer-events: none;
            }

            button,
            .stick-zone,
            .stick-base {
                touch-action: none;
            }

            /* The containing block the base rests in and is planted in */
            .stick-zone {
                position: relative;
            }

            button {
                display: flex;
                align-items: center;
                justify-content: center;
                border: 2px solid rgba(255, 255, 255, 0.35);
                background: rgba(20, 20, 28, 0.75);
                color: rgba(255, 255, 255, 0.85);
                font-weight: 700;
                padding: 0;
            }

            button:active {
                background: rgba(90, 90, 110, 0.85);
                border-color: rgba(255, 255, 255, 0.7);
            }

            /* 44px: the touch-target floor, in both orientations */
            .pill {
                border-radius: 999px;
                height: 44px;
                min-width: 72px;
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
                letter-spacing: 0.08em;
            }

            .report, .log { min-width: 44px; }

            /* Its icon alone, no word (owner 2026-12-27). */
            .log { --hud-icon-size: 22px; }

            /* L and R on a floor: the letter over its wheel's word. Both are
               held to the pill's own 44px, which does not magnify, so the
               pair still fits at the 2x text size. */
            .pill.captioned {
                flex-direction: column;
                gap: 0.1em;
                font-size: min(max(12px, calc(12px * var(--ui-magnification, 3))), 20px);
                line-height: 1;
            }

            .pill-caption {
                font-size: 0.65em;
                font-weight: 600;
                letter-spacing: 0.02em;
                white-space: nowrap;
            }

            .face {
                border-radius: 50%;
                width: var(--face-size, 60px);
                height: var(--face-size, 60px);
                font-size: max(16px, calc(16px * var(--ui-magnification, 3)));
            }

            /* The caption stacks under the letter. Both are held to the
               button's own size, which is a thumb's and does not magnify,
               so the pair still fits at the 2x text size. */
            .face.captioned {
                flex-direction: column;
                gap: 0.1em;
                font-size: min(max(16px, calc(16px * var(--ui-magnification, 3))), calc(var(--face-size, 60px) * 0.4));
                line-height: 1;
            }

            .face-caption {
                max-width: 86%;
                font-size: min(max(8px, calc(8px * var(--ui-magnification, 3))), calc(var(--face-size, 60px) * 0.17));
                font-weight: 600;
                line-height: 1.05;
                text-align: center;
                overflow-wrap: anywhere;
            }

            .face-a { border-color: rgba(110, 220, 130, 0.6); }
            .face-b { border-color: rgba(235, 110, 110, 0.6); }
            .face-x { border-color: rgba(110, 160, 235, 0.6); }
            .face-y { border-color: rgba(235, 210, 110, 0.6); }

            /*
             * The face diamond follows Settings, Touch buttons layout
             * (UiSettingsService.touchFaceLayout). Nintendo, the default:
             * X top, Y left, A right, B bottom. Xbox: Y top, X left,
             * B right, A bottom. Only the places move; every button keeps
             * its letter, pad index and name, and the outer box is three
             * face sizes square either way, so the band math is unchanged.
             */
            .diamond {
                display: grid;
                grid-template-areas:
                    '. x .'
                    'y . a'
                    '. b .';
                gap: 2px;
            }

            .diamond.xbox {
                grid-template-areas:
                    '. y .'
                    'x . b'
                    '. a .';
            }

            .stick-base {
                position: absolute;
                width: var(--stick-size, 140px);
                height: var(--stick-size, 140px);
                border-radius: 50%;
                border: 2px solid rgba(255, 255, 255, 0.3);
                background: radial-gradient(
                    circle,
                    rgba(40, 40, 52, 0.7) 0%,
                    rgba(20, 20, 28, 0.75) 100%
                );
            }

            .stick-knob {
                position: absolute;
                inset: 0;
                margin: auto;
                width: 42%;
                height: 42%;
                border-radius: 50%;
                background: rgba(180, 180, 200, 0.8);
                border: 2px solid var(--pmd-control-edge);
                pointer-events: none;
            }

            .stick-knob.engaged {
                background: rgba(220, 220, 240, 0.95);
            }

            /* A notch: a spoke from the center to the rim, rotated into
               place, its tick drawn at the rim end. The lit one is the
               direction a step will take; bigger as well as brighter, so
               it never rests on color alone. */
            .notch {
                position: absolute;
                left: 50%;
                top: 0;
                width: 6px;
                height: 50%;
                margin-left: -3px;
                transform-origin: 50% 100%;
                pointer-events: none;
            }

            .notch::before {
                content: '';
                display: block;
                width: 4px;
                height: 13%;
                margin: 3px auto 0;
                border-radius: 2px;
                background: rgba(255, 255, 255, 0.45);
            }

            .notch.on::before {
                width: 6px;
                height: 19%;
                background: rgba(255, 255, 255, 0.95);
            }

            /* Planted under a finger: it no longer takes touches itself, so
               a base that overhangs L or a face button never blocks them */
            .stick-base.planted {
                pointer-events: none;
            }

            /* The D-pad (Settings, Touch controls), in the stick's own box:
               the cross is all that is drawn, and the box, square corners
               included, is still what a thumb touches. Two classes, so it
               outranks the landscape look of .stick-base below. */
            .stick-base.dpad {
                border-color: transparent;
                border-radius: 0;
                background: none;
                box-shadow: none;
            }

            .cross {
                position: absolute;
                inset: 0;
                width: 100%;
                height: 100%;
                pointer-events: none;
            }

            .cross path { stroke-linejoin: round; }

            .cross-halo {
                fill: none;
                stroke: rgba(0, 0, 0, 0.9);
                stroke-width: 5;
            }

            .cross-body {
                fill: rgba(58, 58, 74, 0.85);
                stroke: rgba(255, 255, 255, 0.92);
                stroke-width: 1.5;
            }

            .arm-fill { fill: transparent; }

            .arrow {
                fill: #fff;
                transform-origin: 45px 18px;
            }

            .arm.on .arm-fill { fill: #fff; }

            .arm.on .arrow {
                fill: #16161c;
                transform: scale(1.3);
            }

            /* ── Portrait: opaque deck below the canvas ─────────────────── */
            @media (orientation: portrait) {
                .deck {
                    display: flex;
                    flex-direction: column;
                    padding: 10px 16px calc(32px + env(safe-area-inset-bottom));
                    background: #16161c;
                }

                /* Two independent rows so a narrow phone never couples the
                   shoulder row's width to the stick+diamond row's width
                   (a shared grid min-content overflowed at 412px) */
                /* The band --pmd-touch-shoulder-h reserves. The chat log
                   docks under the canvas with position: fixed and would
                   otherwise land on these four buttons — read that token's
                   comment before changing this height. */
                .top-row {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    min-height: var(--pmd-touch-shoulder-h, 64px);
                }

                .start { min-width: 72px; position: relative; }

                .pill.log {
                    position: relative;
                    width: 44px;
                    padding: 0;
                    border-radius: 999px;
                    /* The deck's face, which its other pills have as plain buttons. */
                    font-family: Arial, sans-serif;
                }

                /* Over the panel it opened (the HUD dock's layer), in the
                   game's yellow: the way back (owner 2026-12-27). */
                .pill.log.open {
                    z-index: var(--pmd-z-touch-deck);
                    border-color: var(--pmd-gold);
                    background: var(--pmd-gold);
                    color: #16161c;
                }

                /* START's word grows with the text size and five buttons share
                   a 328px row on the narrowest phone: past 18px it stops. */
                .with-log .start {
                    font-size: min(max(12px, calc(12px * var(--ui-magnification, 3))), 18px);
                    letter-spacing: 0.04em;
                }

                /* Over START's top right corner, clear of its label. */
                .start-badge {
                    position: absolute;
                    top: -0.6em;
                    right: -0.6em;
                    pointer-events: none;
                }

                /* Clusters anchor to the bottom of the deck, where thumbs rest.
                   --pmd-touch-dock-reserve is the HUD dock's band under the
                   shoulder row: 0 while the deck has the whole screen under
                   the canvas, and set by phaser-game.component.scss when a
                   scene shrinks the deck to its controls (the portrait fill),
                   so the dock never lands on the face buttons. */
                .main-row {
                    flex: 1;
                    min-height: 0;
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-end;
                    padding-top: calc(12px + var(--pmd-touch-dock-reserve, 0px));
                }

                /* The whole left of the stick row is the stick's zone; the
                   base rests in its bottom-left corner */
                .stick-zone {
                    --stick-size: var(--pmd-touch-stick, 110px);
                    flex: 1 1 auto;
                    align-self: stretch;
                    min-width: var(--stick-size);
                    min-height: var(--stick-size);
                    margin-right: 12px;
                }

                .stick-base:not(.planted) {
                    left: 0;
                    bottom: 0;
                }
                .diamond { --face-size: var(--pmd-touch-face, 48px); }

                /* Bigger buttons take half of each side's padding. */
                .bigger .main-row { margin-inline: -8px; }
                .bigger .stick-zone { margin-right: 8px; }

                /* Settings, Swap sides */
                .swapped .main-row { flex-direction: row-reverse; }

                .swapped .stick-zone {
                    margin-right: 0;
                    margin-left: 12px;
                }

                .swapped.bigger .stick-zone { margin-left: 8px; }

                .swapped .stick-base:not(.planted) {
                    left: auto;
                    right: 0;
                }
            }

            /* ── Landscape: translucent overlays over the canvas ────────── */
            @media (orientation: landscape) {
                .deck {
                    position: fixed;
                    inset: 0;
                    pointer-events: none;
                    z-index: var(--pmd-z-touch-deck);
                }

                /* rows only exist for portrait flow — flatten them here so
                   every control positions against the viewport */
                .top-row,
                .main-row {
                    display: contents;
                }

                /*
                 * The canvas fills the whole landscape screen, so these sit
                 * over live game. Every control is drawn ONE way (hub audit
                 * 2026-11-06: at opacity 0.22 L, START, the stick and the
                 * diamond were nearly invisible while ! was solid): the same
                 * see-through fill, so the scene still shows through, and a
                 * PAIRED outline, a light ring with a dark halo outside it.
                 * No scene can sink both: where the light ring falls under
                 * 3:1 against what is behind it (a bright scene), the dark
                 * halo is past 3:1, and the other way round
                 * (touch-controls.component.spec.ts sweeps it, WCAG 1.4.11).
                 * No element opacity anywhere, since that would thin the
                 * outline with the fill. Held down, the fill goes solid.
                 */
                button,
                .stick-base {
                    pointer-events: auto;
                    background: rgba(20, 20, 28, 0.45);
                    border-color: rgba(255, 255, 255, 0.92);
                    box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.9);
                    color: #fff;
                    text-shadow: 0 1px 2px #000;
                }

                /* The face colours, solid. B and X are lighter than the
                   portrait deck's: a ring has to be light enough that its
                   own 3:1 band meets the halo's (relative luminance past
                   ~0.45), or a mid-dark scene sinks both. */
                .face-a { border-color: rgb(110, 220, 130); }
                .face-b { border-color: rgb(255, 150, 150); }
                .face-x { border-color: rgb(140, 185, 255); }
                .face-y { border-color: rgb(235, 210, 110); }

                button:active,
                button.pressed,
                .stick-base.planted {
                    background: rgb(60, 60, 78);
                    border-color: #fff;
                }

                /* One 24px edge gap + hardware inset per side; every fixed
                   control derives from these (change the gap in ONE place) */
                .stick-zone,
                .diamond,
                .shoulder-l,
                .shoulder-r {
                    position: fixed;
                    --edge-l: calc(24px + env(safe-area-inset-left));
                    --edge-r: calc(24px + env(safe-area-inset-right));
                    --edge-b: calc(24px + env(safe-area-inset-bottom));
                    --stick-size: var(--pmd-touch-stick, 110px);
                    --face-size: var(--pmd-touch-face, 48px);
                    /* The diamond's own box: three faces and two 2px gaps.
                       It is the taller of the two clusters at every height. */
                    --diamond-size: calc(3 * var(--face-size) + 4px);
                    /* The cluster L stands over, and R's */
                    --under-l: var(--stick-size);
                    --under-r: var(--diamond-size);
                }

                .swapped :is(.shoulder-l, .shoulder-r) {
                    --under-l: var(--diamond-size);
                    --under-r: var(--stick-size);
                }

                /* The bottom-left of the screen, short of the ! pill left of
                   the centred START (its left edge is 50vw - 94px; 8px
                   clear). The zone itself takes no touches here — it sits over
                   live game and any DOM UI drawn on it — so onPointerDown
                   claims a touch in this box only when it lands on the bare
                   canvas (or on the resting base). L sits inside it and
                   keeps its own touches. */
                .stick-zone {
                    left: 0;
                    bottom: 0;
                    width: min(40vw, calc(50vw - 102px));
                    height: 70vh;
                    pointer-events: none;
                }

                .stick-base:not(.planted) {
                    left: var(--edge-l);
                    /* Its center is never under 66px from the foot: the
                       D-pad's touch box is 132px tall at the least (dpadBox),
                       and the smallest pad would have it run off the screen. */
                    bottom: max(var(--edge-b), 66px - var(--stick-size) / 2);
                }

                .diamond {
                    right: var(--edge-r);
                    bottom: var(--edge-b);
                }

                /* Settings, Swap sides. The zone is a little narrower there:
                   START reaches further right of the middle than ! does left. */
                .swapped .stick-zone {
                    left: auto;
                    right: 0;
                    width: min(40vw, calc(50vw - 122px));
                }

                .swapped .stick-base:not(.planted) {
                    left: auto;
                    right: var(--edge-r);
                }

                .swapped .diamond {
                    right: auto;
                    left: var(--edge-l);
                }

                .shoulder-l {
                    left: var(--edge-l);
                    bottom: calc(var(--edge-b) + var(--under-l) + 18px);
                }

                .shoulder-r {
                    right: var(--edge-r);
                    bottom: calc(var(--edge-b) + var(--under-r) + 18px);
                }

                /* A phone on its side is short of height, not of thumbs: the
                   clusters stand half the gap from the foot (the home bar's
                   own inset still under them). L and R stand level with each
                   other, as on a real pad (owner 2026-12-22: each stood on
                   its own cluster, 38px apart), 12px over the diamond, each
                   centered over its thumb's cluster. L's place leaves the
                   screen's edge free, so the dungeon's party column runs
                   down past it. */
                @media (max-height: 500px) {
                    .stick-zone,
                    .diamond,
                    .shoulder-l,
                    .shoulder-r {
                        --edge-b: calc(12px + env(safe-area-inset-bottom));
                    }

                    .shoulder-l,
                    .shoulder-r {
                        bottom: calc(var(--edge-b) + var(--diamond-size) + 12px);
                    }

                    .shoulder-l {
                        left: calc(var(--edge-l) + var(--under-l) / 2);
                        transform: translateX(-50%);
                    }

                    .shoulder-r {
                        right: calc(var(--edge-r) + var(--under-r) / 2);
                        transform: translateX(50%);
                    }
                }

                /* Select left, Start right: ! ends 8px short of START's
                   left edge (START is 84px wide, centred) */
                .report {
                    position: fixed;
                    right: calc(50% + 50px);
                    bottom: calc(8px + env(safe-area-inset-bottom));
                }

                .start {
                    position: fixed;
                    left: 50%;
                    transform: translateX(-50%);
                    bottom: calc(8px + env(safe-area-inset-bottom));
                    min-width: 84px;
                    font-size: max(10px, calc(10px * var(--ui-magnification, 3)));
                }

                /* A floor of a phone on its side: !, the log's button and
                   START, as in the upright row (owner 2026-12-27). */
                .with-log .log {
                    position: fixed;
                    left: 50%;
                    transform: translateX(-50%);
                    bottom: calc(8px + env(safe-area-inset-bottom));
                    width: 44px;
                    padding: 0;
                    border-radius: 999px;
                }

                .with-log .log.open {
                    border-color: var(--pmd-gold);
                    background: var(--pmd-gold);
                    color: #16161c;
                    text-shadow: none;
                }

                .with-log .report {
                    right: calc(50% + 30px);
                }

                .with-log .start {
                    left: calc(50% + 30px);
                    transform: none;
                }

                /* A sheet docked to the right edge holds R and the diamond
                   (with the sides swapped, R and the stick) aside while it is up (TouchDeckYieldService: the 2D
                   decorate browser's side sheet, 2026-11-30), so they never
                   paint over its tiles or take its taps. Hidden, not faded:
                   out of the touch, the tab order and the reading. */
                .deck.end-yielded .shoulder-r,
                .deck.end-yielded:not(.swapped) .diamond,
                .deck.end-yielded.swapped .stick-base {
                    visibility: hidden;
                }

                /* The same for the pair at the middle of the foot, under
                   the Colosseum's picker and scoreboard. */
                .deck.start-yielded :is(.start, .report) {
                    visibility: hidden;
                }

                /* And for the left side, under the Colosseum's scoreboard
                   and prompts. A stick held aside on either side stops
                   claiming the canvas (stickAside). */
                .deck.stick-yielded .shoulder-l,
                .deck.stick-yielded:not(.swapped) .stick-base,
                .deck.stick-yielded.swapped .diamond {
                    visibility: hidden;
                }

            }

            /* Whatever the chat drawn over the deck reaches on a floor
               (coveredControls): the open log upright, the composer on its side. */
            .covered {
                visibility: hidden;
            }
        `,
    ],
})
export class TouchControlsComponent {
    protected readonly reports = inject(IssueReportInputService);
    /** Who holds R and the face buttons, START and !, or the stick and L aside (landscape only). */
    protected readonly deckYield = inject(TouchDeckYieldService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly trans = inject(TranslationService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly BTN = LibGamepadButton;
    protected readonly hubMenu = inject(HubMenuService);
    /** START's name, with the town menu's waiting friend requests in words. */
    protected readonly startLabel = computed(() => {
        const count = this.hubMenu.friendRequests();
        if (count === 0) return this.aria.start;
        return String(this.trans.instant(
            count === 1 ? 'touch_controls.start_friends.one' : 'touch_controls.start_friends.other',
            { count },
        ));
    });
    /** The upright floor's log, which the row has the button of. */
    protected readonly log = inject(PictureLogService);
    protected readonly logId = PICTURE_LOG_ID;
    /** The log button's name, with the unread lines in words. */
    protected logLabel(): string {
        const unread = this.log.unread();
        return String(this.trans.instant(unread > 0 ? 'dungeon.hud.log.fold_unread' : 'dungeon.hud.log.fold', { unread }));
    }
    protected reportLabel(): string { return this.trans.instant('story.issueReport.open'); }

    protected readonly aria = {
        move: this.trans.instant('touch_controls.move'),
        l: this.trans.instant('touch_controls.l'),
        r: this.trans.instant('touch_controls.r'),
        start: this.trans.instant('touch_controls.start'),
    };

    private readonly uiSettings = inject(UiSettingsService);
    /** Settings, Touch buttons layout: Xbox places instead of Nintendo's. */
    protected readonly xboxFaces = computed(() => this.uiSettings.touchFaceLayout() === 'xbox');

    /** Settings, Touch controls: a fixed D-pad in the stick's place. */
    protected readonly dpad = computed(() => this.uiSettings.touchPad() === 'dpad');
    /** Settings, Swap sides: the stick on the right, the face buttons on the left. */
    protected readonly swapped = this.uiSettings.touchSidesSwapped;
    /** Settings, Touch button size, over the usual one. */
    protected readonly bigger = computed(() => this.uiSettings.touchButtonSize() > 100);
    /** The D-pad's arms, as notches: up, right, down, left. */
    protected readonly dpadArms = [0, 2, 4, 6] as const;
    /** The cross, in the drawing's 90x90 box: arms a third of it wide. */
    protected readonly crossPath = 'M30 3 H60 V30 H87 V60 H60 V87 H30 V60 H3 V30 H30 Z';
    /** An arm is held on its own direction and on the diagonal either side of it. */
    protected armHeld(arm: number): boolean {
        const notch = this.activeNotch();
        return notch !== null && [0, 1, 7].includes((notch - arm + 8) % 8);
    }

    /**
     * The four face buttons. Each is placed by its own grid area (its key),
     * so the layout lives in the stylesheet: Nintendo by default (X top,
     * Y left, A right, B bottom), Xbox when the setting says so (Y top,
     * X left, B right, A bottom). A button's letter, pad index and name
     * never change, so every prompt naming a letter stays true.
     */
    private readonly faces = {
        a: { index: LibGamepadButton.A, key: 'a', label: 'A', aria: this.trans.instant('touch_controls.a') },
        b: { index: LibGamepadButton.B, key: 'b', label: 'B', aria: this.trans.instant('touch_controls.b') },
        x: { index: LibGamepadButton.X, key: 'x', label: 'X', aria: this.trans.instant('touch_controls.x') },
        y: { index: LibGamepadButton.Y, key: 'y', label: 'Y', aria: this.trans.instant('touch_controls.y') },
    } as const;

    /** The buttons in the layout's reading order (top, left, right, bottom), which is the Tab order. */
    protected readonly faceButtons = computed(() => {
        const f = this.faces;
        return this.xboxFaces() ? [f.y, f.x, f.b, f.a] : [f.x, f.y, f.a, f.b];
    });

    private readonly dungeon = inject(DungeonTurnStore);
    private readonly dialogs = inject(DialogService);
    private readonly storyTaps = inject(StoryTapAdvanceService);
    private readonly townFaceHold = inject(TownFaceHoldService);

    /** L's and R's words, on a floor only, where L holds the move wheel and R the item wheel. */
    protected readonly captions = {
        l: this.trans.instant('touch_controls.l_caption'),
        r: this.trans.instant('touch_controls.r_caption'),
    };
    protected readonly wheelCaptions = computed(() => this.dungeon.dungeonActive());
    /**
     * Y is face in place (`FACE_IN_PLACE_BUTTON`) while the player walks a
     * floor: hold it and the stick turns the leader without a step. A tap
     * turns to the next foe in sight and lets go, so with none in sight it
     * seemed to do nothing ("Y in a dungeon only looks around", player
     * report 2026-12-05, #5850). The button says HOLD while that is what it
     * does, and nowhere else: in the ground menu, the move wheel, HUD focus,
     * a cutscene or a dialog, Y means something else.
     *
     * A town map turns its walker the same way (`face-in-place.ts`, wiki
     * comments 2026-12-09) wherever Y is not the map's own (the camp's Y
     * opens the editor), so there it says so too, while the town menu, a
     * scripted scene and a dialog are not up.
     */
    protected readonly yHoldsToTurn = computed(() => {
        if (this.dialogs.hasOpenDialogs()) return false;
        if (this.dungeon.dungeonActive()) {
            return (
                !this.dungeon.groundMenuOpen() &&
                !this.dungeon.moveWheelOpen() &&
                !this.dungeon.hudFocusActive() &&
                !this.dungeon.cutsceneActive()
            );
        }
        return this.townFaceHold.padHolds() && !this.hubMenu.open() && !this.hubMenu.cutscene();
    });
    protected yCaption(): string {
        return this.trans.instant('touch_controls.y_hold_turn');
    }

    /** Where the player walks in eight directions, the stick is notched to them: a dungeon floor, a café shift. */
    protected readonly notched = computed(() => this.dungeon.dungeonActive() || this.deckState.eightDirections());
    /** The notches, 0 = up, clockwise. */
    protected readonly notches = [0, 1, 2, 3, 4, 5, 6, 7] as const;
    /** The notch the stick sits on, or null at rest or in town. */
    protected readonly activeNotch = signal<number | null>(null);

    /** Knob offset in px from the base center. */
    protected readonly knob = signal({ x: 0, y: 0 });
    protected readonly stickEngaged = signal(false);
    /** Where the base is planted (its top-left in the zone), or null at rest. */
    protected readonly planted = signal<{ left: number; top: number } | null>(null);

    private readonly stickZone = viewChild.required<ElementRef<HTMLElement>>('stickZone');
    private readonly stickBase = viewChild.required<ElementRef<HTMLElement>>('stickBase');
    private readonly deck = viewChild.required<ElementRef<HTMLElement>>('deck');
    private readonly insetProbe = viewChild.required<ElementRef<HTMLElement>>('insetProbe');
    private readonly diamond = viewChild.required<ElementRef<HTMLElement>>('diamond');

    private readonly documentRef = inject(DOCUMENT);
    private readonly hudDock = inject(HudDockService);
    private readonly deckState = inject(TouchDeckService);
    private readonly upright = inject(UprightLayoutService);
    private readonly sidewaysTrial = inject(SidewaysTrialService);
    private readonly hostElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    /** The controls as last measured; null before the first layout. */
    private readonly controls = signal<TouchDeckControls | null>(null);
    /**
     * Held upright, the deck is an opaque band under the canvas, and the
     * screen notice stays off all of it; on its side it is translucent
     * corners over the canvas, and only its controls are kept clear.
     */
    protected readonly portraitDeck = computed(() => this.controls()?.orientation === 'portrait');
    /** The left edge's controls are hidden (`.stick-yielded`, landscape only), and their band is free. */
    private readonly leftAside = computed(() => this.deckYield.stickYielded() && !this.portraitDeck());
    /** The stick is hidden with the edge it stands at, so it claims no touch. */
    private readonly stickAside = computed(() =>
        this.swapped() ? this.deckYield.endYielded() && !this.portraitDeck() : this.leftAside(),
    );
    /**
     * What a surface drawn over the deck reaches. Hidden like a held part, but
     * the bands stay as published: what covers it stands over the HUD too,
     * which need not move about underneath.
     */
    protected readonly covered = computed(
        (): CoveredControls => coveredControls(this.controls(), this.deckYield.covers()),
        { equal: (a, b) => a.shoulders === b.shoulders && a.stick === b.stick && a.faces === b.faces && a.foot === b.foot },
    );
    private readonly stickHidden = computed(() => this.stickAside() || this.covered().stick);

    private stickPointer: number | null = null;
    /** The planted base's center and radius in client px, fixed for the drag. */
    private stickCenter = { x: 0, y: 0, radius: 1 };
    /** Touch identifiers that began on the canvas inside the zone (see onTouch). */
    private readonly stickTouches = new Set<number>();
    /** The fingers on the D-pad, oldest press first, each with the direction it presses. */
    private readonly dpadFingers = new Map<number, { x: number; y: number; notch: number | null }>();
    /** The arm whose d-pad button the on-screen D-pad holds down in the UI world. */
    private heldArm: number | null = null;
    /** The arm left pressed when one of two fingers let go: no menu step of its own (see updateDpad). */
    private spentArm: number | null = null;
    /** The D-pad press gameplay has not had a frame to read yet: its pending frame. */
    private unreadPress: number | null = null;
    /** Where a finger taken from a question's backdrop went down, until its touchstart is seen (see onTouch). */
    private questionDown: { x: number; y: number } | null = null;
    private menuDpad: number | null = null;
    /** The menu d-pad's pending first repeat, then the repeat itself (see syncMenuDpad). */
    private menuRepeat: ReturnType<typeof setTimeout> | null = null;
    private readonly heldButtons = new Set<number>();
    /** The pointer that pressed each held button last. */
    private readonly buttonPointers = new Map<number, number>();
    /** Pointers that came down and whose touchstart has not been heard yet. */
    private readonly landed = new Map<number, LandedFinger>();
    /** The fingers on the glass: each touch pointer's Touch identifier (see settleTouches). */
    private readonly glass = new Map<number, number>();
    /**
     * The buttons held down, for the pressed look. It follows what the
     * virtual pad holds rather than `:active` alone, which a touch whose
     * touchstart the deck cancels is not guaranteed to set.
     */
    protected readonly held = signal<ReadonlySet<number>>(new Set());

    constructor() {
        setVirtualPadEnabled(true);
        // Capture phase on window: the first listener to see the event, so a
        // touch the stick claims never reaches Phaser or a three.js canvas
        // underneath (they listen on the canvas and on window, bubbling).
        const options = { capture: true, passive: false } as const;
        const pointer: [string, (event: PointerEvent) => void][] = [
            ['pointerdown', this.onPointerDown],
            ['pointermove', this.onPointerMove],
            ['pointerup', this.onPointerEnd],
            ['pointercancel', this.onPointerEnd],
        ];
        for (const [type, listener] of pointer) window.addEventListener(type, listener as EventListener, options);
        const touch = ['touchstart', 'touchmove', 'touchend', 'touchcancel'];
        for (const type of touch) window.addEventListener(type, this.onTouch as EventListener, options);
        this.documentRef.addEventListener('visibilitychange', this.onVisibility);
        this.watchLayout();
        // Swapped under a thumb (Settings picked with another finger), or held
        // aside under one: let go, so neither control leaves its direction held.
        effect(() => {
            this.dpad();
            this.swapped();
            this.stickHidden();
            untracked(() => {
                this.letGoDpad();
                if (this.stickPointer !== null) this.letGoStick();
            });
        });
        this.destroyRef.onDestroy(() => {
            for (const [type, listener] of pointer) window.removeEventListener(type, listener as EventListener, options);
            for (const type of touch) window.removeEventListener(type, this.onTouch as EventListener, options);
            this.documentRef.removeEventListener('visibilitychange', this.onVisibility);
            this.letGoAll();
            this.updateStick(0, 0); // also ends a running menu repeat
            setVirtualPadEnabled(false);
        });
    }

    /**
     * Measure the controls whenever the deck's layout can have moved: its
     * own size (the canvas strip above it changing aspect, a rotation), the
     * safe area's insets (the notch swapping sides) and the window's.
     *
     * The deck also MOVES without changing size: on a tall phone it stands at
     * the screen's foot, under a picture that takes the rest. A window that
     * grew by 96px, with the deck measured before it had moved, left the
     * chat's room 96px short and no line of the log in it (2026-12-27). So
     * what places it is watched too: the picture over it, the box both stand
     * in, and the upright plan.
     *
     * The band follows from those and the HUD dock's rect, and goes onto
     * `:root` for the story box's wrapper (styles.scss).
     */
    private watchLayout(): void {
        const root = this.documentRef.documentElement;
        // The dock moving (a chat line arriving) re-publishes through here.
        effect(() => this.publishBand());
        afterNextRender(() => {
            const view = this.documentRef.defaultView;
            const measure = (): void => this.measureControls();
            const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
            observer?.observe(this.deck().nativeElement);
            observer?.observe(this.diamond().nativeElement);
            observer?.observe(this.insetProbe().nativeElement);
            const around = this.hostElement.parentElement;
            const picture = around?.querySelector('#game-container');
            if (around) observer?.observe(around);
            if (picture) observer?.observe(picture);
            view?.addEventListener('resize', measure);
            measure();
            this.destroyRef.onDestroy(() => {
                observer?.disconnect();
                view?.removeEventListener('resize', measure);
            });
        });
        afterRenderEffect(() => {
            this.upright.plan();
            this.sidewaysTrial.buttonsAt();
            // Swapped, each control moves and none changes its size.
            this.swapped();
            this.uiSettings.touchButtonSize();
            untracked(() => this.measureControls());
        });
        this.destroyRef.onDestroy(() => {
            publishDockRoom(root, null, THUMB_ROOM_VAR);
            publishStoryInsets(root, null);
            publishDockRoom(root, null);
            publishDockRoom(root, null, START_ROOM_VAR);
            publishEndBand(root, null);
            publishBarBand(root, null);
        });
    }

    private measureControls(): void {
        const deck = this.deck().nativeElement;
        const rect = (el: Element | null): DeckRect | null => {
            const r = el?.getBoundingClientRect();
            return r && r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
        };
        // A planted base is wherever the finger landed; the band is laid out
        // around where it rests, so a drag keeps the last resting rect.
        const stick = this.planted() ? (this.controls()?.stick ?? null) : rect(this.stickBase().nativeElement);
        const root = this.documentRef.documentElement;
        const viewport = { width: root.clientWidth, height: root.clientHeight };
        this.controls.set({
            // The stylesheet's (orientation: portrait): height >= width.
            orientation: viewport.height >= viewport.width ? 'portrait' : 'landscape',
            viewport,
            shoulderL: rect(deck.querySelector('.shoulder-l')),
            report: rect(deck.querySelector('.report')),
            start: rect(deck.querySelector('.start')),
            shoulderR: rect(deck.querySelector('.shoulder-r')),
            stick,
            faces: rect(this.diamond().nativeElement),
        });
        // At once, not on the effect's next run: a rotation with a story
        // box open would otherwise lay the box out against the old
        // orientation's band for a frame or more, and the frame's height
        // easing then holds that wrong height before settling.
        this.publishBand();
    }

    private publishBand(): void {
        const drawn = this.controls();
        // Held aside, L and what stands under it leave their side to what holds them.
        const deck = drawn && this.leftAside() ? { ...drawn, shoulderL: null, [this.swapped() ? 'faces' : 'stick']: null } : drawn;
        const dock = this.hudDock.bounds();
        const lane = this.hudDock.startBounds();
        const root = this.documentRef.documentElement;
        // The start lane holds the floor's log along the top-left on a
        // screen on its side, so the story box keeps under it as it does
        // under the end row.
        publishStoryInsets(root, deck ? storyBandInsets(deck, [dock, lane]) : null);
        // Only the dock's (and the lane's) TOP edge and width are read, so
        // the chat panel growing to this cap cannot feed back into it.
        publishDockRoom(root, deck ? dockRoom(deck, dock) : null);
        publishDockRoom(root, deck ? dockRoom(deck, lane) : null, START_ROOM_VAR);
        publishDockRoom(root, deck ? thumbRoom(deck) : null, THUMB_ROOM_VAR);
        publishEndBand(root, deck ? endBand(deck) : null);
        // The dungeon's slim row keeps between the corners, above START
        // (doc 69 §7): its own sides, not the story box's evened ones.
        publishBarBand(root, deck ? barBand(deck) : null);
    }

    protected press(event: PointerEvent, button: number): void {
        // preventDefault also suppresses the synthetic mouse/click events a
        // touch would otherwise generate (no double-firing on DOM menus)
        event.preventDefault();
        capturePointer(event);
        const before = this.buttonPointers.get(button);
        const landed = this.landed.get(event.pointerId);
        if (landed && before !== undefined) landed.heldBefore = { button, by: before };
        this.buttonPointers.set(button, event.pointerId);
        this.setButton(button, true);
    }

    protected release(event: PointerEvent, button: number): void {
        // A late end of an earlier finger is not the one pressing it now.
        const by = this.buttonPointers.get(button);
        if (by !== undefined && by !== event.pointerId) return;
        this.buttonPointers.delete(button);
        this.setButton(button, false);
    }

    /**
     * A touch the stick claims plants the base centered under it, so the
     * knob starts at rest and only the swipe that follows is a direction.
     * One stick finger at a time (the D-pad takes several); every other
     * finger is left alone, so the face and shoulder buttons keep working
     * mid-drag.
     */
    private readonly onPointerDown = (event: PointerEvent): void => {
        if (event.button > 0) return;
        const landed: LandedFinger = { x: event.clientX, y: event.clientY, pen: event.pointerType === 'pen' };
        if (landed.pen || event.pointerType === 'touch') this.landed.set(event.pointerId, landed);
        const under = this.underQuestion(event);
        const face = under ? this.faceAt(under) : null;
        if (face !== null) {
            event.preventDefault();
            event.stopPropagation();
            this.questionDown = { x: event.clientX, y: event.clientY };
            this.tapUiButton(face);
            return;
        }
        if (!this.claims(under ?? event.target, event.clientX, event.clientY)) return;
        if (this.stickPointer !== null) {
            landed.wantsStick = true;
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (under) this.questionDown = { x: event.clientX, y: event.clientY };
        if (this.dpad()) {
            landed.armBefore = this.heldArm;
            this.holdForAFrame();
            this.trackDpad(event);
            return;
        }
        this.plantStick(event.pointerId, event.clientX, event.clientY);
    };

    private plantStick(pointerId: number, x: number, y: number): void {
        const zone = this.stickZone().nativeElement.getBoundingClientRect();
        const size = this.stickBase().nativeElement.offsetWidth;
        const radius = Math.max(1, size / 2);
        this.stickPointer = pointerId;
        this.stickCenter = { x, y, radius };
        this.planted.set({ left: x - zone.left - radius, top: y - zone.top - radius });
        this.stickEngaged.set(true);
        this.knob.set({ x: 0, y: 0 });
        this.updateStick(0, 0);
    }

    private readonly onPointerMove = (event: PointerEvent): void => {
        const onDpad = this.dpadFingers.has(event.pointerId);
        if (!onDpad && event.pointerId !== this.stickPointer) return;
        event.preventDefault();
        event.stopPropagation();
        if (onDpad) this.trackDpad(event);
        else this.trackStick(event.clientX, event.clientY);
    };

    private readonly onPointerEnd = (event: PointerEvent): void => {
        this.landed.delete(event.pointerId);
        this.glass.delete(event.pointerId);
        if (this.dpadFingers.delete(event.pointerId)) {
            event.stopPropagation();
            this.updateDpad('lift');
            return;
        }
        if (event.pointerId !== this.stickPointer) return;
        event.stopPropagation();
        this.letGoStick();
    };

    /** Every finger off the deck at once: the stick, the D-pad and the buttons. */
    private letGoAll(): void {
        for (const button of [...this.heldButtons]) this.setButton(button, false);
        this.letGoDpad();
        if (this.stickPointer !== null) this.letGoStick();
        this.buttonPointers.clear();
        this.stickTouches.clear();
        this.landed.clear();
        this.glass.clear();
    }

    /**
     * Let go of what a finger no longer on the glass still holds: one whose
     * end the page never heard (an app switch or a rotation under it). Kept,
     * it would own the stick for good, or leave Y down, which turns the
     * walker and takes no step.
     *
     * `event.touches` says which fingers are down, and it alone is asked:
     * `isPrimary` is the browser's own opinion, and one that called a second
     * finger primary would drop the stick at every tap of A. A pointer and a
     * touch share no id, so each pointerdown is matched by place to the
     * touchstart that follows it. In a touchstart `changedTouches` are all
     * new, so an older finger is down only if it is listed beside them (an
     * identifier may be used again). A mouse has no touch and a pen is only
     * matched out of the way: neither is ever let go here.
     */
    private settleTouches(event: TouchEvent): void {
        if (!event.touches) return;
        const down = new Set(Array.from(event.touches, touch => touch.identifier));
        const starting = event.type === 'touchstart';
        const fresh: [number, LandedFinger][] = [];
        if (starting) {
            for (const touch of Array.from(event.changedTouches)) {
                down.delete(touch.identifier);
                const finger = this.takeLanded(touch);
                if (finger) fresh.push(finger);
            }
            for (const id of this.stickTouches) if (!down.has(id)) this.stickTouches.delete(id);
        }
        const gone = [...this.glass].filter(([, id]) => !down.has(id)).map(([pointerId]) => pointerId);
        // No older finger down: one that landed and never had a touchstart is gone too.
        if (starting && down.size === 0) {
            gone.push(...[...this.landed].filter(([, finger]) => !finger.pen).map(([pointerId]) => pointerId));
            this.landed.clear();
        }
        for (const [pointerId, finger] of fresh) {
            if (!finger.pen) this.glass.set(pointerId, finger.touch!);
        }
        for (const pointerId of gone) this.letGoPointer(pointerId, fresh);
        // The stick was a lost finger's when this one landed on it: it is this one's now.
        const next = this.stickPointer === null ? fresh.find(([, finger]) => finger.wantsStick) : undefined;
        if (!next) return;
        event.preventDefault();
        this.plantStick(next[0], next[1].x, next[1].y);
    }

    /** The landed pointer `touch` is the touchstart of: the nearest, which is the same spot. */
    private takeLanded(touch: Touch): [number, LandedFinger] | null {
        const away = ({ x, y }: LandedFinger) => Math.hypot(touch.clientX - x, touch.clientY - y);
        const nearest = [...this.landed].sort(([, a], [, b]) => away(a) - away(b))[0];
        if (!nearest) return null;
        this.landed.delete(nearest[0]);
        nearest[1].touch = touch.identifier;
        return nearest;
    }

    /**
     * Everything one pointer holds. `fresh` are the fingers that have just
     * come down: one pressing the very button or arm this pointer held gets
     * a press of its own, not the tail of the old one.
     */
    private letGoPointer(pointerId: number, fresh: readonly [number, LandedFinger][]): void {
        this.glass.delete(pointerId);
        if (pointerId === this.stickPointer) this.letGoStick();
        for (const [button, by] of [...this.buttonPointers]) {
            if (by !== pointerId) continue;
            this.buttonPointers.delete(button);
            this.setButton(button, false);
        }
        for (const [presser, { heldBefore }] of fresh) {
            if (heldBefore?.by === pointerId) this.pressAgain(heldBefore.button, presser);
        }
        if (!this.dpadFingers.delete(pointerId)) return;
        const pressing = fresh.find(([finger]) => this.dpadFingers.has(finger));
        this.updateDpad(pressing ? 'press' : 'lift');
        const arm = this.heldArm;
        if (pressing && arm !== null && pressing[1].armBefore === arm) {
            this.gamepad.setVirtualButton(ARM_BUTTONS[arm], false);
            this.gamepad.setVirtualButton(ARM_BUTTONS[arm], true);
        }
    }

    /** Up for a whole frame and down again, so gameplay, which polls once a frame, sees a new press. */
    private pressAgain(button: number, pointerId: number): void {
        this.setButton(button, false);
        requestAnimationFrame(() => requestAnimationFrame(() => {
            if (this.buttonPointers.get(button) === pointerId) this.setButton(button, true);
        }));
    }

    /** A hidden page hears no finger lift. */
    private readonly onVisibility = (): void => {
        if (this.documentRef.hidden) this.letGoAll();
    };

    private letGoStick(): void {
        this.stickPointer = null;
        this.stickEngaged.set(false);
        this.planted.set(null);
        this.knob.set({ x: 0, y: 0 });
        this.updateStick(0, 0);
    }

    /** Every finger off the D-pad at once: the setting changed under them, or the deck is going. */
    private letGoDpad(): void {
        if (this.dpadFingers.size === 0 && this.unreadPress === null) return;
        this.dropUnread();
        this.dpadFingers.clear();
        this.updateDpad('lift');
    }

    /**
     * Phaser reads touch events, not pointer events, so the pointerdown the
     * stick swallowed does not stop it: these are the same finger's touch
     * events, held back from the canvas for as long as it is the stick's.
     * Only a canvas start can need it — the portrait zone is DOM no game
     * listens on, and the deck already stops its compatibility mouse events.
     *
     * A finger taken back from a question's backdrop is stopped the way
     * the deck stops its own: without that, its mouse events and click would
     * land on the backdrop, or on whatever the reply it picked put there, and
     * a drag on the stick would be the browser's to scroll with.
     */
    private readonly onTouch = (event: TouchEvent): void => {
        const touches = Array.from(event.changedTouches ?? []);
        this.settleTouches(event);
        if (event.type === 'touchstart') {
            const down = this.questionDown;
            this.questionDown = null;
            if (down && touches.some(touch => Math.hypot(touch.clientX - down.x, touch.clientY - down.y) <= 1)) {
                event.preventDefault();
            }
            for (const touch of touches) {
                if (touch.target instanceof HTMLCanvasElement && this.claims(touch.target, touch.clientX, touch.clientY)) {
                    this.stickTouches.add(touch.identifier);
                }
            }
        }
        const owned = touches.length > 0 && touches.every(touch => this.stickTouches.has(touch.identifier));
        if (event.type === 'touchend' || event.type === 'touchcancel') {
            for (const touch of touches) this.stickTouches.delete(touch.identifier);
        }
        if (owned) event.stopPropagation();
    };

    /**
     * The zone's claim: anything inside the zone element (the portrait
     * deck's left, or the resting base in landscape), or the bare game
     * canvas inside the zone's box. A DOM control drawn over the canvas
     * there — a dialog, a HUD button, L — is the target instead, and keeps
     * its touch; so does the canvas while a scene claims its own taps
     * (`claimCanvasTouches`: tap to start, the home editor, the chop board).
     *
     * The D-pad stays put, so it claims its own box and nothing else: the
     * rest of the zone is the game's to tap.
     *
     * Held aside (`TouchDeckYieldService.holdStick`) or covered, either claims nothing:
     * a control nobody can see must not take the tap.
     */
    private claims(target: EventTarget | null, x: number, y: number): boolean {
        if (this.stickHidden()) return false;
        // A dialog's own picture (a room walked into) covers the deck: the taps on it are its own.
        if (target instanceof HTMLCanvasElement && target.closest('.cdk-overlay-container')) return false;
        const zone = this.stickZone().nativeElement;
        if (this.dpad()) {
            // The touch box of a small pad reaches past the zone: onto the canvas, and upright onto the deck's own padding.
            const bare = target instanceof HTMLCanvasElement || target === this.deck().nativeElement;
            if (!bare && !(target instanceof Node && zone.contains(target))) return false;
            const pad = this.dpadBox();
            return Math.max(Math.abs(x - pad.x), Math.abs(y - pad.y)) <= pad.radius;
        }
        if (target instanceof Node && zone.contains(target)) return true;
        if (!(target instanceof HTMLCanvasElement) || canvasTouchesClaimed()) return false;
        const box = zone.getBoundingClientRect();
        return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    }

    /**
     * The D-pad's touch box in client px: its center, and half its side. It
     * is the drawn pad, or three `BALANCE.touchDpad.armMinPx` arms where the
     * drawn one is smaller (a phone on its side draws 110px), so an arm is
     * never under the 44px touch-target floor.
     */
    private dpadBox(): { x: number; y: number; radius: number } {
        const box = this.stickBase().nativeElement.getBoundingClientRect();
        return {
            x: box.left + box.width / 2,
            y: box.top + box.height / 2,
            radius: Math.max(box.width, 3 * BALANCE.touchDpad.armMinPx) / 2,
        };
    }

    /**
     * Gameplay polls the pad once a frame, so on a slow phone a quick tap
     * could go down and up between two reads and take no step. The press
     * stays on the pad until a whole frame has had it, as a tapped key does
     * (`key-tap-latch.ts`); a tap longer than that is let go at once.
     */
    private holdForAFrame(): void {
        this.dropUnread();
        this.unreadPress = requestAnimationFrame(() => {
            this.unreadPress = requestAnimationFrame(() => {
                this.unreadPress = null;
                this.setPadNotch();
            });
        });
    }

    private dropUnread(): void {
        if (this.unreadPress !== null) cancelAnimationFrame(this.unreadPress);
        this.unreadPress = null;
    }

    private setPadNotch(): void {
        const notch = this.activeNotch();
        const [x, y] = notch === null ? [0, 0] : NOTCH_VECTORS[notch];
        setPadStick(x, y);
    }

    private trackDpad(event: PointerEvent): void {
        const pad = this.dpadBox();
        const x = (event.clientX - pad.x) / pad.radius;
        const y = (event.clientY - pad.y) / pad.radius;
        const finger = this.dpadFingers.get(event.pointerId);
        this.dpadFingers.set(event.pointerId, { x, y, notch: dpadNotch(x, y, finger?.notch) });
        this.updateDpad(finger ? 'move' : 'press');
    }

    /**
     * Point the D-pad where its fingers press: full tilt that way for
     * gameplay and the wheels, and one arm held as a real pad's d-pad button
     * for menus, which ngx-ui repeats (250 / 250). Gameplay first, so a menu
     * that skips the analog while the on-screen stick is over
     * (`virtualStickDeflected`) sees it, and the arm before the UI's analog,
     * so the emote wheel, which steps on the one and aims with the other,
     * ends where the thumb points.
     *
     * A diagonal is one step in a menu however it is pressed and let go: the
     * second finger adds none, and when the first lifts, the arm still down
     * is `spentArm`, silent until its finger turns or a new one lands.
     */
    private updateDpad(change: 'press' | 'move' | 'lift'): void {
        const fingers = [...this.dpadFingers.values()];
        const notch = dpadChord(fingers.map(finger => finger.notch));
        this.activeNotch.set(notch);
        if (change !== 'lift' || this.unreadPress === null) this.setPadNotch();

        if (change === 'press') this.spentArm = null;
        const { x, y } = fingers.at(-1) ?? { x: 0, y: 0 };
        let arm = notch === null ? null : dpadArm(notch, x, y, this.heldArm ?? this.spentArm);
        if (change === 'lift' && arm !== this.heldArm) this.spentArm = arm;
        if (arm !== this.spentArm) this.spentArm = null;
        else if (arm !== null) arm = null;
        if (arm !== this.heldArm) {
            if (this.heldArm !== null) this.gamepad.setVirtualButton(ARM_BUTTONS[this.heldArm], false);
            this.heldArm = arm;
            if (arm !== null) this.gamepad.setVirtualButton(ARM_BUTTONS[arm], true);
        }
        const [vx, vy] = notch === null ? [0, 0] : NOTCH_VECTORS[notch];
        this.gamepad.setVirtualStick(vx, vy);
    }

    /**
     * The deck element a press is on when a question's backdrop took it, or
     * null: a story box's replies, or a yes/no prompt. Only what the player
     * sees through that backdrop counts: a full view or a panel over the deck
     * is found first, and keeps the press.
     */
    private underQuestion(event: PointerEvent): Element | null {
        const backdrop = (el: EventTarget | null): boolean =>
            el instanceof Element && el.classList.contains('cdk-overlay-backdrop');
        if (!backdrop(event.target)) return null;
        if (!this.storyTaps.asking() && !this.dialogs.promptWaiting()) return null;
        const under = this.documentRef.elementsFromPoint(event.clientX, event.clientY).find(el => !backdrop(el));
        if (!under) return null;
        // The D-pad's touch box reaches past what is drawn, onto the canvas (`claims` holds it to the box).
        const onPad = this.dpad() && under instanceof HTMLCanvasElement;
        return onPad || this.deck().nativeElement.contains(under) ? under : null;
    }

    /** The pad index of the face button `el` is in, or null. */
    private faceAt(el: Element): number | null {
        const at = Array.from(this.diamond().nativeElement.children).findIndex(button => button.contains(el));
        return this.faceButtons()[at]?.index ?? null;
    }

    private trackStick(clientX: number, clientY: number): void {
        const { x: cx, y: cy, radius } = this.stickCenter;
        let x = (clientX - cx) / radius;
        let y = (clientY - cy) / radius;
        const magnitude = Math.hypot(x, y);
        if (magnitude > 1) {
            x /= magnitude;
            y /= magnitude;
        }
        // Full-radius travel: the knob's CENTER rides out to the base's rim
        // (knob overhangs the rim by its own radius at full tilt), instead of
        // stopping short where its edge met the rim — bigger visual throw
        const [ax, ay] = applyStickDeadZone(x, y);
        if (!this.notched()) {
            this.knob.set({ x: x * radius, y: y * radius });
            this.updateStick(ax, ay);
            return;
        }
        // Notched: past the engage point the knob rides the notch at the
        // finger's distance, and gameplay reads that notch at full tilt.
        const notch = stickNotch(ax, ay);
        this.activeNotch.set(notch);
        if (notch === null) {
            this.knob.set({ x: x * radius, y: y * radius });
        } else {
            const [nx, ny] = NOTCH_VECTORS[notch];
            const reach = Math.hypot(x, y) * radius;
            this.knob.set({ x: nx * reach, y: ny * reach });
        }
        this.updateStick(ax, ay, snapStickToNotch(ax, ay));
    }

    /** Every button goes to both input worlds — gameplay polls, UI subscribes. */
    private setButton(button: number, pressed: boolean): void {
        if (pressed) this.heldButtons.add(button);
        else this.heldButtons.delete(button);
        this.held.set(new Set(this.heldButtons));
        setPadButton(button, pressed);
        this.gamepad.setVirtualButton(button, pressed);
    }

    /**
     * `gameplay` is what Phaser reads: the stick itself, or on a floor its
     * notch (`snapStickToNotch`). The UI world keeps the raw stick, so a
     * move-wheel flick and the menu d-pad read the thumb, not the notch.
     */
    private updateStick(x: number, y: number, gameplay: readonly [number, number] = [x, y]): void {
        if (x === 0 && y === 0) this.activeNotch.set(null);
        // First: ngx-ui presses no stick direction while this one is off center (touch-menu-stick.ts).
        setPadStick(gameplay[0], gameplay[1]); // gameplay movement (analog in town, notched on a floor)
        this.gamepad.setVirtualStick(x, y); // move-wheel spoke flicks
        this.syncMenuDpad(x, y); // menu navigation
    }

    /**
     * Dominant-axis 4-way d-pad synthesis with hysteresis (press at 0.5,
     * release at 0.35 so the boundary doesn't chatter). UI world only —
     * gameplay already reads the analog axes, feeding it d-pad presses too
     * would be redundant.
     *
     * Each step is a TAP of the virtual d-pad (press and release at once),
     * never a held button: a held one ran ngx-ui's hold repeat (250ms, then
     * every 250ms, the right pace for a real pad's d-pad), and a thumb
     * resting on a stick with no edge to feel ran whole lists past the row
     * it wanted (player reports 2026-12-05, #5850). So a push is one step,
     * and only a push HELD past `BALANCE.touchMenuRepeat.delayMs` steps
     * again, every `intervalMs`, until the thumb eases back or turns.
     */
    private syncMenuDpad(x: number, y: number): void {
        const PRESS = 0.5;
        const RELEASE = 0.35;
        const magnitude = Math.hypot(x, y);

        let next = this.menuDpad;
        if (magnitude < RELEASE) {
            next = null;
        } else if (magnitude >= PRESS) {
            next =
                Math.abs(x) >= Math.abs(y)
                    ? x > 0
                        ? LibGamepadButton.DPAD_RIGHT
                        : LibGamepadButton.DPAD_LEFT
                    : y > 0
                      ? LibGamepadButton.DPAD_DOWN
                      : LibGamepadButton.DPAD_UP;
        }

        if (next === this.menuDpad) return;
        this.stopMenuRepeat();
        this.menuDpad = next;
        if (next === null) return;
        this.tapUiButton(next);
        const { delayMs, intervalMs } = BALANCE.touchMenuRepeat;
        this.menuRepeat = setTimeout(() => {
            this.tapUiButton(next);
            this.menuRepeat = setInterval(() => this.tapUiButton(next), intervalMs);
        }, delayMs);
    }

    /**
     * Press and let go at once, in the UI world only. An answer to a
     * question is one too: held, the pad's repeat would read on past the
     * reply, and gameplay would find the button down once the box closed.
     */
    private tapUiButton(button: number): void {
        this.gamepad.setVirtualButton(button, true);
        this.gamepad.setVirtualButton(button, false);
    }

    private stopMenuRepeat(): void {
        if (this.menuRepeat === null) return;
        // One handle: clearTimeout and clearInterval share the id space.
        clearTimeout(this.menuRepeat);
        clearInterval(this.menuRepeat);
        this.menuRepeat = null;
    }
}

/** A pointer that has come down, until its touchstart says which touch it is. */
interface LandedFinger {
    readonly x: number;
    readonly y: number;
    readonly pen: boolean;
    touch?: number;
    /** It landed on the stick while another finger had it. */
    wantsStick?: boolean;
    /** It pressed a button another pointer was already holding. */
    heldBefore?: { readonly button: number; readonly by: number };
    /** The D-pad arm held before it pressed the D-pad. */
    armBefore?: number | null;
}

/** Fraction of the radius a finger can wander from where it landed and still read as no input. */
export const STICK_DEAD_ZONE = 0.15;

/**
 * Radial dead zone, rescaled so the output still runs 0 → 1 past it: a
 * tap, or a thumb settling after it lands, never moves the player, and the
 * first step past the edge is a small one rather than a jump to 15%.
 */
export function applyStickDeadZone(x: number, y: number): [number, number] {
    const magnitude = Math.hypot(x, y);
    if (magnitude <= STICK_DEAD_ZONE) return [0, 0];
    const scale = Math.min(1, (magnitude - STICK_DEAD_ZONE) / (1 - STICK_DEAD_ZONE)) / magnitude;
    return [x * scale, y * scale];
}

/** Each notch's unit vector (screen y down), 0 = up, clockwise. */
export const NOTCH_VECTORS: readonly (readonly [number, number])[] = Array.from({ length: 8 }, (_, i) => {
    const angle = (i * Math.PI) / 4;
    const round = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v);
    return [round(Math.sin(angle)), round(-Math.cos(angle))] as const;
});

/**
 * The notch a dead-zoned stick sits on: the nearest of the eight 45° arcs,
 * or null below `BALANCE.touchStickNotchEngage`, where no step is taken yet.
 */
export function stickNotch(x: number, y: number): number | null {
    if (Math.hypot(x, y) < BALANCE.touchStickNotchEngage) return null;
    // atan2 with up = 0 and clockwise positive, so notch 0 is up.
    const angle = Math.atan2(x, -y);
    return ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
}

/**
 * The touch stick on a dungeon floor (owner, dec7 review 2026-12-06: "the
 * joystick slips left/right instead of diagonal"): the notch's unit vector,
 * or [0, 0] short of one. Gameplay reads a stick per axis
 * (`padDirection`: each axis past 0.3 is a step that way), so a thumb part
 * way out at 30° from the horizontal took a sideways step; every arc is an
 * equal 45° here, and a diagonal notch is past the threshold on both axes.
 */
export function snapStickToNotch(x: number, y: number): [number, number] {
    const notch = stickNotch(x, y);
    if (notch === null) return [0, 0];
    const [nx, ny] = NOTCH_VECTORS[notch];
    return [nx, ny];
}

/** Each arm's d-pad button, by its notch. */
const ARM_BUTTONS: Readonly<Record<number, number>> = {
    0: LibGamepadButton.DPAD_UP,
    2: LibGamepadButton.DPAD_RIGHT,
    4: LibGamepadButton.DPAD_DOWN,
    6: LibGamepadButton.DPAD_LEFT,
};

/**
 * The direction a finger on the D-pad presses, as a notch (0 = up,
 * clockwise), or null on the very center. `x` and `y` run -1..1 across the
 * touch box. An arm is a third of the box wide, the four corners are the
 * diagonals, and nearer the center a diagonal starts sooner (`dpadCell`), so
 * a tap between two arrows is one. A finger that slid off the pad keeps
 * pressing the edge it left by. `held` is the direction already pressed: it
 * keeps the finger until it is `BALANCE.touchDpad.holdSlack` into the next
 * one, so a thumb resting on a line does not flicker between two.
 */
export function dpadNotch(x: number, y: number, held: number | null = null): number | null {
    if (Math.hypot(x, y) < BALANCE.touchDpad.center) return null;
    const reach = Math.max(1, Math.abs(x), Math.abs(y));
    const [px, py] = [x / reach, y / reach];
    const notch = dpadCell(px, py);
    if (held === null || held === notch) return notch;
    const [hx, hy] = NOTCH_VECTORS[held].map(v => Math.sign(v) * (2 / 3));
    const away = Math.hypot(hx - px, hy - py);
    const pull = Math.min(1, BALANCE.touchDpad.holdSlack / away);
    return dpadCell(px + (hx - px) * pull, py + (hy - py) * pull) === held ? held : notch;
}

/**
 * Off an arm's line by more than half as far as along it, or by more than
 * the arm's own half width, is the diagonal. By the arm's width alone, a tap
 * right between two arrows landed in the middle and went to one of them
 * (owner 2026-12-23: "diagonals must be easy").
 */
function dpadCell(x: number, y: number): number {
    const [ax, ay] = [Math.abs(x), Math.abs(y)];
    const diagonal = Math.min(ax, ay) > Math.min(1 / 3, Math.max(ax, ay) / 2);
    return notchOf(diagonal || ax >= ay ? Math.sign(x) : 0, diagonal || ay > ax ? Math.sign(y) : 0);
}

function notchOf(col: number, row: number): number {
    return NOTCH_VECTORS.findIndex(([x, y]) => Math.sign(x) === col && Math.sign(y) === row);
}

/**
 * The direction several fingers press together, oldest press first: each
 * adds its arm, as buttons do, so up and right is the diagonal between them.
 * Two opposite arms cannot both be down on a real pad; the newer one wins.
 */
export function dpadChord(notches: readonly (number | null)[]): number | null {
    let [col, row] = [0, 0];
    for (const notch of notches) {
        if (notch === null) continue;
        const [x, y] = NOTCH_VECTORS[notch];
        col = Math.sign(x) || col;
        row = Math.sign(y) || row;
    }
    return col === 0 && row === 0 ? null : notchOf(col, row);
}

/**
 * The one arm a menu steps by. On a diagonal that is the arm already held,
 * when the diagonal is beside it (sliding from down to down-right is still
 * down, not a step right), or else the one the finger is further along.
 */
export function dpadArm(notch: number, x: number, y: number, held: number | null): number {
    if (notch % 2 === 0) return notch;
    const beside = [notch - 1, (notch + 1) % 8];
    if (held !== null && beside.includes(held)) return held;
    const [vertical, horizontal] = beside[0] % 4 === 0 ? beside : [beside[1], beside[0]];
    return Math.abs(x) >= Math.abs(y) ? horizontal : vertical;
}

/**
 * setPointerCapture throws NotFoundError when the pointer is already gone
 * (ultra-short taps, synthetic/e2e events). Capture is an enhancement —
 * losing it only means a drag that leaves the element stops tracking.
 */
function capturePointer(event: PointerEvent): void {
    try {
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
        /* keep the press */
    }
}
