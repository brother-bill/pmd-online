import {
    ChangeDetectionStrategy,
    Component,
    DOCUMENT,
    DestroyRef,
    type ElementRef,
    afterRenderEffect,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGameScrollStripComponent, LibGamepadService } from '@singularity/ngx-ui';
import { ColosseumRenownService } from '../services/colosseum-renown.service';
import { ColosseumRunService, type ColosseumOwnChoice } from '../services/colosseum-run.service';
import { ColosseumHudStore, type ColosseumPanel } from '../services/colosseum-hud.store';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { HANDBOOK } from '../../../core/services/handbook/handbook';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { TouchDeckYieldService } from '../../../core/services/touch-device/touch-deck-yield.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { COLOSSEUM_ACTIONS, INPUT_ACTIONS, type InputAction } from '../../../shared/config/input-bindings.config';
import { acceptsTypedText } from '../../../shared/lib/input/typed-text';
import { BALANCE } from '../../../shared/config/balance.config';
import { FINAL_BOUT } from '../lib/colosseum-opponents';
import type { ArmyMember } from '../lib/colosseum-army';
import { ownOffer } from '../lib/colosseum-own';
import type { ArmyRecruitChoice, ArmySettled } from '../lib/colosseum-army-receipt';
import type { ColosseumFighterSpec, ColosseumSide } from '../lib/colosseum-types';
import { keyName, padButtonName } from '../../../shared/lib/controls-labels/controls-labels';
import { ColosseumHopPanelComponent } from './colosseum-hop-panel.component';
import { ColosseumItemPanelComponent } from './colosseum-item-panel.component';
import { ColosseumKitPanelComponent } from './colosseum-kit-panel.component';
import { ColosseumLogPanelComponent } from './colosseum-log-panel.component';
import { ColosseumPhasePanelComponent } from './colosseum-phase-panel.component';
import { ColosseumViewToggleComponent } from './colosseum-view-toggle.component';
import { ColosseumChampionComponent } from './champion/colosseum-champion.component';
import { championView } from './champion/colosseum-champion.model';
import { ColosseumArmyPickerComponent } from './army-picker/colosseum-army-picker.component';
import { PmdBandSheetDirective } from '../../../shared/directives/band-sheet.directive';
import { MovePreviewComponent } from '../../../shared/components/move-details/move-preview.component';
import type { ArmyPickerCard, ArmyPickerOwn, ArmyPickerView } from './army-picker/colosseum-army-picker.model';
import { openOwnPokemon } from './dialog/own-pokemon-dialog/own-pokemon-dialog.component';
import { RenownDialogComponent } from './dialog/renown-dialog/renown-dialog.component';
import { colosseumT, renownGainWords, sideName, tugShare } from './colosseum-hud.model';
import { listenForAnyPress } from './colosseum-any-press';

/** The picker's card id for a starter or recruit offer, a defeated foe, and one of the player's own. */
const OFFER_ID = 'o';
const DEFEATED_ID = 'f:';
const OWN_ID = 'own:';
/** The HUD's name on the touch deck's holds (`TouchDeckYieldService`). */
const PAD_HOLDER = 'colosseum-hud';

/**
 * Marowak's Colosseum overlay (doc 64 v2): DOM over the arena, in DESIGN
 * space (inside `.overlay-wrapper`: raw 1920×1080 px, font sizes times
 * `--ui-font-scale`).
 *
 * - **Top bar**: the venue and the bout (a Daily Card's day before it), the hearts (an icon AND the words,
 *   §1.4 R8), the purse, carried Poké, and the Kit (K / Y) and Log (L / X)
 *   buttons and How to play (the manual, `JournalService`), which are
 *   always there, and Leave.
 *   While a bout plays, Pause (P / START, or Escape with nothing to close),
 *   which takes focus as the bout starts when nothing else has it.
 * - **Paused** (owner 2026-10-27): a card over the field while the bout
 *   waits, with Resume. The log, the kit and the hop-in all still work.
 * - **Right column**: between bouts the run's current step
 *   (`ColosseumPhasePanelComponent`), after one the result; over either,
 *   the kit or the log when opened. The camera keeps the fight left of it
 *   (`ColosseumScene.view`).
 * - **The army picker** (`ColosseumArmyPickerComponent`), centered in the
 *   column's place, for the starter before bout 1 (1 of the starter offers,
 *   §1.2 R1) and the new Pokémon after every bout: your army, the offers
 *   (and after a win the foes just beaten), and the next opponent (§1.3).
 *   Neither pick is skippable: the army grows by one a bout.
 *   While the pick has a seat for one, Bring your own opens the player's
 *   roster (`OwnPokemonDialogComponent`, doc 64 §15.4), and the one chosen
 *   joins the offers, already picked and with the focus on it.
 * - **Renown** (doc 64 §17.4, switched off until its launch): the result and
 *   the Champion screen say what a win earned and the look it opened, and the
 *   start step's Renown button opens `RenownDialogComponent`.
 * - **The Champion screen** (`ColosseumChampionComponent`), in the result's
 *   place when the Final is won: the team and the payout, over the foot of
 *   the arena, or in the band under an upright phone's canvas.
 * - **Scoreboard** (bottom, while a bout plays): per side, fighters standing
 *   of the total, a total-HP bar with its percentage, and the knock-outs it
 *   has scored; between them the turn, a tug-of-war of the two sides' HP
 *   shares, and the speed (1× until the player picks one, which this device
 *   remembers: `ColosseumSpeedService`).
 * - **The hold on the winners** (owner 2026-12-22): after the last blow the
 *   scoreboard stays a moment before the result. Any key, pad button or tap
 *   skips it, and does nothing else (`listenForAnyPress`).
 * - **Hop-in** (above the scoreboard, while the bout waits on it).
 * - **Move previews**: every list of a Pokémon's moves (the picker's cards,
 *   the scouting report, the hop-in's order) shows what a move does when it
 *   is pointed at, focused or tapped, in the one `app-move-preview` card,
 *   drawn over the whole overlay beside the list it came from.
 * - **Seeds and orbs** (doc 64 §4.3 S5): the top bar's Items button (U or
 *   the pad's LB, both named on it) asks for the item panel at the next
 *   turn boundary, and pressed again before then calls it off. The panel
 *   takes the hop-in's place above the scoreboard while the bout waits.
 *
 * **On a phone held upright** (`upright`, doc 64 polish, finding 1) the right
 * column, the hop-in, the item panel, the picker and the Champion screen are sheets in the band
 * under the canvas (`colosseum-sheet.scss`), outside this overlay's box: the
 * input claim and the focus go with them (`sheets`). One is up at a time: the
 * kit or the log is in front of the others until it closes, and the hop-in or
 * the item panel, which the bout waits on, closes them as it opens. Nothing of
 * the overlay is left over the picture (#7634's follow-up: 20px buttons in the
 * strip): the top bar is a row of its own between the deck's L / START / R and
 * the sheets, its buttons first and its readouts after them in the scroll, and
 * a playing bout's scoreboard is a sheet too, with the pause card under it. It
 * steps aside for a panel or a prompt, which have the room it stood in.
 *
 * Input is the lib's (owner 2026-10-26: one focus fix for every screen):
 * every control is a lib button or range, the overlay claims the pad and the
 * arrow keys from `DialogService` while it is up (so the d-pad walks it, A
 * presses, B closes a panel or answers a hop-in prompt), and the focus ring,
 * hover and selected states are the global ones in `styles.scss`. This
 * component styles layout only.
 */
@Component({
    selector: 'app-colosseum-hud',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        NgTemplateOutlet,
        LibGameButtonDirective,
        LibGameScrollStripComponent,
        ColosseumPhasePanelComponent,
        ColosseumKitPanelComponent,
        ColosseumLogPanelComponent,
        ColosseumHopPanelComponent,
        ColosseumItemPanelComponent,
        ColosseumArmyPickerComponent,
        ColosseumChampionComponent,
        MovePreviewComponent,
        PmdBandSheetDirective,
        // The 2D/3D view toggle (its own component, in the top bar).
        ColosseumViewToggleComponent,
    ],
    styleUrl: './colosseum-sheet.scss',
    host: {
        '(document:keydown)': 'onKeydown($event)',
    },
    template: `
        @if (store.active()) {
            <div #root class="hud lib-game-focus-strong" data-testid="colosseum-hud" [class.side-open]="columnOpen() && !upright()">
                <ng-template [appPmdBandSheet]="upright()">
                <!-- The move card keeps off it too: Pause and Hand back are here. -->
                <header #bar class="topbar strip" data-move-preview-avoid
                    [class.colosseum-bar]="upright()"
                    [class.pmd-band-sheet]="upright()"
                    [class.lib-game-focus-strong]="upright()"
                    [attr.data-screen-notice-avoid]="upright() ? '' : null"
                    [attr.data-hud-obstacle]="upright() ? '' : null">
                    <!-- One line that scrolls when it runs out of room (a phone), with
                         an arrow at each end to page it; no arrows when it fits. -->
                    <lib-game-scroll-strip
                        class="topbar-items"
                        data-testid="colosseum-topbar-strip"
                        [prevLabel]="t('scroll_strip.back')"
                        [nextLabel]="t('scroll_strip.on')">
                        <span class="venue">{{ t('story.colosseum.venue') }}</span>
                        @if (boutLabel(); as label) {
                            <span class="chip" data-testid="colosseum-bout">{{ label }}</span>
                        }
                        <span class="lib-game-scroll-strip__grow"></span>
                        @if (store.stage() === 'watching') {
                            <button type="button"
                                #pauseToggle
                                libGameBtn variant="secondary"
                                data-testid="colosseum-pause-toggle"
                                [attr.aria-pressed]="store.paused()"
                                (click)="togglePause()">
                                {{ t(store.paused() ? 'story.colosseum.pause.resume' : 'story.colosseum.pause.pause', { key: hotkeyName(pauseAction) }) }}
                            </button>
                        }
                        @if (store.stage() === 'watching' && store.control(); as c) {
                            @if (controlText(); as text) {
                                <span class="control" data-testid="colosseum-control-status" [attr.data-state]="controlState()">{{ text }}</span>
                            }
                            @if (c.open || c.pilot) {
                                <button type="button"
                                    libGameBtn variant="secondary"
                                    data-testid="colosseum-control-toggle"
                                    [attr.aria-pressed]="!!c.pilot"
                                    [disabled]="store.hop()?.phase === 'pick' && !c.pilot"
                                    (click)="toggleControl()">
                                    {{ t(c.pilot ? 'story.colosseum.control.release' : 'story.colosseum.control.take', { key: hotkeyName(controlAction) }) }}
                                </button>
                            }
                        }
                        @if (store.stage() === 'watching' && store.items(); as it) {
                            <button type="button"
                                libGameBtn variant="secondary"
                                data-testid="colosseum-items-toggle"
                                [attr.aria-pressed]="it.pending"
                                [attr.aria-disabled]="(!it.available && !it.pending) || null"
                                [disabled]="!!store.item() || store.hop() !== null"
                                [attr.aria-describedby]="'colosseum-items-status'"
                                (click)="toggleItem()">
                                {{ t('story.colosseum.items.button', { keys: itemKeys() }) }}
                            </button>
                            <span id="colosseum-items-status" class="control" data-testid="colosseum-items-status" [attr.data-state]="it.pending ? 'pending' : 'open'">{{ itemsText() }}</span>
                        }
                        <!-- The 2D/3D view toggle, beside the control toggle (absent where the device cannot draw 3D). -->
                        <app-colosseum-view-toggle />
                        @if (receipt(); as r) {
                            @if (!r.paid) {
                                <span class="hearts" data-testid="colosseum-hearts">
                                    <span class="heart-icons" aria-hidden="true">{{ heartIcons(r.run.hearts) }}</span>
                                    {{ t('story.colosseum.hearts', { n: r.run.hearts, max: rules.hearts }) }}
                                </span>
                                <span class="money" data-testid="colosseum-purse">
                                    {{ t('story.colosseum.purse', { amount: fmt(r.run.purse) }) }}
                                </span>
                            }
                        }
                        <span class="money carried" data-testid="colosseum-carried">
                            {{ t('story.colosseum.carried', { amount: fmt(run.money()) }) }}
                        </span>
                        <button type="button"
                            #kitToggle
                            libGameBtn variant="secondary"
                            data-testid="colosseum-kit-toggle"
                            aria-controls="colosseum-column"
                            [attr.aria-pressed]="store.panel() === 'kit'"
                            (click)="toggle('kit')">
                            {{ t('story.colosseum.kit.hotkey', { key: hotkeyName(kitAction) }) }}
                        </button>
                        <button type="button"
                            #logToggle
                            libGameBtn variant="secondary"
                            data-testid="colosseum-log-toggle"
                            aria-controls="colosseum-column"
                            [attr.aria-pressed]="store.panel() === 'log'"
                            (click)="toggle('log')">
                            {{ t('story.colosseum.log.hotkey', { key: hotkeyName(logAction) }) }}
                        </button>
                        <button type="button"
                            #howTo
                            libGameBtn variant="secondary"
                            data-testid="colosseum-how-to"
                            aria-haspopup="dialog"
                            [attr.aria-expanded]="manualOpen()"
                            (click)="openHowTo()">
                            {{ t('story.colosseum.howTo') }}
                        </button>
                        @if (store.stage() !== 'watching') {
                            <button type="button" libGameBtn variant="secondary" data-testid="colosseum-leave" [disabled]="store.busy()" (click)="leave()">
                                {{ t('story.colosseum.leave') }}
                            </button>
                        }
                    </lib-game-scroll-strip>
                </header>
                </ng-template>

                @if (columnOpen()) {
                    <ng-template [appPmdBandSheet]="upright()">
                    <aside #column id="colosseum-column" class="column panel"
                        [class.colosseum-sheet]="upright()"
                        [class.pmd-band-sheet]="upright()"
                        [class.lib-game-focus-strong]="upright()"
                        [attr.data-screen-notice-avoid]="upright() ? '' : null"
                        [attr.data-hud-obstacle]="upright() ? '' : null"
                        [attr.data-panel]="store.panel() ?? store.stage()">
                        <!-- The step and the result stay mounted under an open
                             panel, so a stake, a pick and the focus survive it. -->
                        @if (store.stage() === 'settled' && !champion() && store.settled(); as s) {
                            <section class="result" [class.away]="store.panel() !== null" data-testid="colosseum-result" [attr.aria-label]="t('story.colosseum.result.label')">
                                <h2 class="result-title">{{ resultHeading(s) }}</h2>
                                <p data-testid="colosseum-result-line">{{ resultLine(s) }}</p>
                                @if (topDamage(); as top) {
                                    <p data-testid="colosseum-result-top-damage">{{ t('story.colosseum.result.topDamage', { species: top.label, amount: fmt(top.amount) }) }}</p>
                                }
                                @if (s.prize > 0) {
                                    <p data-testid="colosseum-result-prize">{{ t('story.colosseum.result.prize', { amount: fmt(s.prize) }) }}</p>
                                }
                                @if (renownWon(); as won) {
                                    <p data-testid="colosseum-result-renown">{{ won.gain }}</p>
                                    @if (won.opened) {
                                        <p data-testid="colosseum-result-look">{{ won.opened }}</p>
                                    }
                                }
                                @if (receipt(); as r) {
                                    <p data-testid="colosseum-result-purse">{{ r.paid ? endLine() : t('story.colosseum.purse', { amount: fmt(r.run.purse) }) }}</p>
                                }
                                <button type="button" #continue libGameBtn data-testid="colosseum-continue" (click)="continueOn()">
                                    {{ t('story.colosseum.continue') }}
                                </button>
                            </section>
                        } @else if (store.stage() === 'ready' && !picker()) {
                            <app-colosseum-phase-panel class="fill" [class.away]="store.panel() !== null" data-testid="colosseum-panel" [sheet]="upright()" [manualOpen]="manualOpen()" (howTo)="openHowTo($event)" (renownAsked)="openRenown($event)" />
                        }
                        @switch (store.panel()) {
                            @case ('kit') {
                                <app-colosseum-kit-panel
                                    class="fill"
                                    [matchup]="kitMatchup()"
                                    [side]="kitSide()"
                                    [hotkey]="hotkeyName(kitAction)"
                                    (closed)="toggle('kit')" />
                            }
                            @case ('log') {
                                <app-colosseum-log-panel class="fill" [hotkey]="hotkeyName(logAction)" (closed)="toggle('log')" />
                            }
                        }
                    </aside>
                    </ng-template>
                }

                @if (picker(); as p) {
                    <div class="picker-wrap" [class.away]="store.panel() !== null" data-testid="colosseum-picker" [attr.data-phase]="p.view.mode">
                        <app-colosseum-army-picker
                            [view]="p.view"
                            [army]="pickerArmy()"
                            [picks]="p.picks"
                            [own]="pickerOwn()"
                            [busy]="store.busy()"
                            [sheet]="pickerSheet()"
                            [away]="store.panel() !== null"
                            [refusal]="refusalText()"
                            (ownRequested)="openOwn()"
                            (chosen)="choose($event)" />
                        @if (!pickerSheet() && refusalText(); as refusal) {
                            <p class="refusal strip" data-testid="colosseum-refusal">{{ refusal }}</p>
                        }
                    </div>
                }

                @if (champion(); as c) {
                    <app-colosseum-champion [view]="c" [renown]="renownWon()" [sheet]="upright()" [away]="store.panel() !== null" (continued)="continueOn()" />
                }

                <ng-template #pauseCard>
                    @if (store.stage() === 'watching' && store.paused()) {
                        <section class="paused" [class.panel]="!upright()" data-testid="colosseum-paused" aria-labelledby="colosseum-paused-title">
                            <p id="colosseum-paused-title" class="paused-title">{{ t('story.colosseum.pause.title') }}</p>
                            <p class="paused-hint">{{ t('story.colosseum.pause.hint', { key: hotkeyName(pauseAction) }) }}</p>
                            <button type="button" #resume libGameBtn data-testid="colosseum-resume" (click)="setPaused(false)">
                                {{ t('story.colosseum.pause.resumeButton') }}
                            </button>
                        </section>
                    }
                </ng-template>
                @if (!upright()) {
                    <ng-container [ngTemplateOutlet]="pauseCard" />
                }

                @if (prompt(); as asking) {
                    <ng-template [appPmdBandSheet]="upright()">
                    <div #promptBox class="hop-wrap panel"
                        [class.colosseum-sheet]="upright()"
                        [class.pmd-band-sheet]="upright()"
                        [class.lib-game-focus-strong]="upright()"
                        [class.away]="upright() && store.panel() !== null"
                        [attr.data-screen-notice-avoid]="upright() ? '' : null"
                        [attr.data-hud-obstacle]="upright() ? '' : null">
                        @if (asking === 'hop') {
                            <app-colosseum-hop-panel [sheet]="upright()" />
                        } @else {
                            <app-colosseum-item-panel [sheet]="upright()" />
                        }
                    </div>
                    </ng-template>
                }

                @if (store.stage() === 'watching' && store.watch(); as w) {
                    <ng-template [appPmdBandSheet]="upright()">
                    <div #boutBox class="bout"
                        [class.panel]="upright()"
                        [class.colosseum-sheet]="upright()"
                        [class.pmd-band-sheet]="upright()"
                        [class.lib-game-focus-strong]="upright()"
                        [class.away]="upright() && (store.panel() !== null || prompt() !== null)"
                        [attr.data-screen-notice-avoid]="upright() ? '' : null"
                        [attr.data-hud-obstacle]="upright() ? '' : null">
                    <section class="scoreboard" [class.strip]="!upright()" data-testid="colosseum-scoreboard" [attr.aria-label]="w.title">
                        @for (side of store.screenSides(); track side; let first = $first) {
                            <div class="team" [class]="'team ' + side + (first ? ' west' : ' east')" [attr.data-testid]="'colosseum-team-' + side">
                                <div class="team-head">
                                    <span class="badge" [class]="'badge ' + side">{{ sideLabel(side) }}</span>
                                    <span class="standing" [attr.data-testid]="'colosseum-standing-' + side">
                                        {{ t('story.colosseum.strength.standing', { n: w[side].standing, total: w[side].total }) }}
                                    </span>
                                    <span class="kos">{{ t('story.colosseum.strength.kos', { n: kos(side) }) }}</span>
                                </div>
                                <div class="hp" role="img" [attr.aria-label]="hpLabel(side)">
                                    <span class="hpbar"><span class="fill" [style.width.%]="share(w[side].hp, w[side].maxHp)"></span></span>
                                    <span class="pct">{{ t('story.colosseum.strength.hp', { pct: round(share(w[side].hp, w[side].maxHp)) }) }}</span>
                                </div>
                            </div>
                            @if (first) {
                                <div class="centre">
                                    <div class="centre-head">
                                        <span class="title">{{ w.title }}</span>
                                        <span class="turn" data-testid="colosseum-turn">{{ t('story.colosseum.turn', { n: w.turn, limit: w.turnLimit }) }}</span>
                                    </div>
                                    <div class="tug" [class]="'tug west-' + store.west()" role="img" [attr.aria-label]="tugLabel()">
                                        <span class="tug-west" [class]="'tug-west ' + store.west()" [style.width.%]="tugWest() * 100"></span>
                                        <span class="tug-mid" aria-hidden="true"></span>
                                    </div>
                                    <div class="centre-foot">
                                        <span class="speeds" role="group" [attr.aria-label]="t('story.colosseum.speed.label')">
                                            @for (s of speeds; track s) {
                                                <button type="button"
                                                    libGameBtn variant="secondary"
                                                    class="speed"
                                                    [attr.aria-pressed]="w.speed === s"
                                                    [attr.data-testid]="'colosseum-speed-' + s"
                                                    (click)="setSpeed(s)">
                                                    {{ t('story.colosseum.speed.x', { n: s }) }}
                                                </button>
                                            }
                                        </span>
                                    </div>
                                </div>
                            }
                        }
                    </section>
                    @if (upright()) {
                        <ng-container [ngTemplateOutlet]="pauseCard" />
                    }
                    </div>
                    </ng-template>
                }
                <p class="sr-only" aria-live="polite">{{ announce() }}</p>
                <!-- What a move does, beside whichever move list it was asked from.
                     A sheet with moves in it mounts its own: one card at a time. -->
                @if (!upright()) {
                    <app-move-preview />
                }
            </div>
        }
    `,
    styles: [
        `
            :host {
                position: absolute;
                inset: 0;
                pointer-events: none;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: #fff;
            }
            .hud {
                position: absolute;
                inset: 0;
                --col-w: 640px;
                --edge: 16px;
            }
            .panel {
                pointer-events: auto;
                box-sizing: border-box;
                background: rgba(16, 24, 48, 0.97);
                border: 6px solid #f8f8f8;
                border-image: var(--pmd-menu-border);
                border-radius: 8px;
                text-shadow: var(--hud-text-shadow, 1px 1px 0 rgba(0, 0, 0, 0.85));
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
            }
            .strip {
                pointer-events: auto;
                box-sizing: border-box;
                /* Near-opaque: the stands run on under the bars, and a
                   see-through bar shows half a crowd member through it. */
                background: rgba(22, 19, 14, 0.96);
                border: var(--hud-panel-border, 2px solid rgba(255, 255, 255, 0.28));
                border-radius: 6px;
                text-shadow: var(--hud-text-shadow, 1px 1px 0 rgba(0, 0, 0, 0.85));
                -webkit-font-smoothing: none;
            }
            /* One line, never wrapped and never squeezed: the items keep
               their size, and when they outgrow the bar (every phone, and a
               bout's full set on a desktop too) the strip scrolls sideways
               with its paging arrows at the ends (owner 2026-11-06). Its
               padding plus the bar's is the 16px / 12px inset the bar had. */
            .topbar {
                position: absolute;
                top: 8px;
                left: var(--edge);
                right: var(--edge);
                height: 60px;
                display: flex;
                align-items: stretch;
                padding: 0 4px 0 8px;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1;
                white-space: nowrap;
            }
            .topbar-items {
                flex: 1 1 auto;
                --lib-game-scroll-strip-gap: 18px;
                --lib-game-scroll-strip-padding: 8px;
                --lib-game-scroll-strip-arrow-gap: 0px;
                --lib-game-scroll-strip-arrow-width: 72px;
            }
            .topbar .lib-game-btn {
                line-height: 1;
                padding: 8px 14px;
            }
            /* The row under the deck's L / START / R (colosseum-sheet.scss):
               about four buttons wide, so the buttons come first and what
               only reads (the bout, the hearts, the money, the venue) after
               them. None of it takes focus, so the Tab order is unchanged. */
            .topbar.colosseum-bar .topbar-items {
                --lib-game-scroll-strip-gap: 8px;
                --lib-game-scroll-strip-padding: 4px;
                --lib-game-scroll-strip-arrow-width: 44px;
            }
            .topbar.colosseum-bar .lib-game-btn {
                padding: 8px 10px;
            }
            .topbar.colosseum-bar .lib-game-scroll-strip__grow {
                display: none;
            }
            .topbar.colosseum-bar :is(.chip, .hearts, .money) {
                order: 1;
            }
            .topbar.colosseum-bar .venue {
                order: 2;
            }
            .venue {
                color: var(--pmd-gold, #f8d030);
            }
            .chip {
                padding: 6px 12px;
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 6px;
            }
            .money.carried {
                color: var(--pmd-gold, #f8d030);
            }
            .heart-icons {
                color: #ff6b5e;
                margin-right: 6px;
                letter-spacing: 2px;
            }
            /* The starter and the recruit: centered under the top bar, in the
               column's place (the picker draws its own panel). The box is the
               cap, and the picker scrolls its own cards inside it, so Confirm
               and a refusal are always on screen. */
            .picker-wrap {
                position: absolute;
                top: 80px;
                /* On a tablet held sideways the deck's L and stick stay up, so
                   the box stands right of them (touch-deck-band.ts), as far as
                   three cards still have room for their names. On a phone they
                   are held aside (padAside), and the box starts at the edge. */
                left: max(var(--edge), min(calc(var(--pmd-touch-bar-left, 0px) / var(--ui-scale, 1)), calc(100% - var(--edge) - 1000px)));
                right: var(--edge);
                max-width: 1760px;
                margin-inline: auto;
                max-height: calc(100% - 92px);
                display: flex;
                flex-direction: column;
                align-items: stretch;
                gap: 8px;
                pointer-events: auto;
            }
            .picker-wrap.away {
                display: none;
            }
            .picker-wrap .refusal {
                flex: none;
                margin: 0;
                padding: 8px 12px;
                color: var(--pmd-warn, #ffb347);
            }
            .control {
                color: #c9d4e8;
            }
            .control[data-state='pilot'] {
                color: var(--pmd-gold, #f8d030);
            }
            .control[data-state='pending'] {
                color: var(--pmd-info, #9fd3ff);
            }
            /* As tall as what it holds, up to the full column: the stake
               controls sit right under the side cards instead of a screen
               of empty navy below them (owner 2026-10-26), and a long body
               (a 30v30 scout, the log) still scrolls inside the cap. */
            .column {
                position: absolute;
                top: 80px;
                right: var(--edge);
                max-height: calc(100% - 92px);
                width: var(--col-w);
                padding: 16px 14px 14px 18px;
                display: flex;
                flex-direction: column;
                min-height: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1)));
                line-height: 1.25;
            }
            /* The sheet is the band's height: Continue stands at its foot, where
               the steps' own buttons are. */
            .column.colosseum-sheet .result {
                flex: 1 1 auto;
                align-items: stretch;
            }
            .column.colosseum-sheet .result .lib-game-btn {
                margin-top: auto;
            }
            .column .away {
                display: none;
            }
            .column .fill {
                flex: 1 1 auto;
                min-height: 0;
            }
            .column .lib-game-btn {
                line-height: 1.15;
                padding: 8px 14px;
            }
            .result {
                display: flex;
                flex-direction: column;
                gap: 14px;
                align-items: flex-start;
            }
            .result p {
                margin: 0;
            }
            .result-title {
                margin: 0;
                font-weight: normal;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 0.8;
                color: var(--pmd-gold, #f8d030);
            }
            .scoreboard {
                position: absolute;
                bottom: 12px;
                left: var(--edge);
                right: var(--edge);
                height: 120px;
                box-sizing: border-box;
                display: grid;
                grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr) minmax(0, 1fr);
                align-items: center;
                gap: 22px;
                padding: 0 18px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.1;
            }
            /* The bout's sheet: as tall as the scoreboard and the pause card,
               so the stick and the face buttons under it stay whole. A phone
               without that much room (its deck starts higher) gives it the
               band, as every other sheet has. */
            .bout.colosseum-sheet.pmd-band-sheet {
                bottom: auto;
                max-height: calc(100% - var(--colosseum-sheet-top));
                overflow-y: auto;
                padding-bottom: 8px;
            }
            @media (max-height: 799px) {
                .bout.colosseum-sheet.pmd-band-sheet {
                    bottom: 0;
                }
            }
            /* The two sides next to each other, and what is between them
               under both, the width of the sheet. */
            .colosseum-sheet .scoreboard {
                position: static;
                height: auto;
                padding: 0;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                align-items: start;
                gap: 12px 16px;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }
            .colosseum-sheet .centre {
                grid-column: 1 / -1;
                grid-row: 2;
            }
            .colosseum-sheet .team-head {
                flex-wrap: wrap;
                gap: 4px 8px;
            }
            .colosseum-sheet .standing {
                order: 1;
                flex: 1 0 100%;
            }
            .colosseum-sheet .speeds .lib-game-btn {
                min-width: 48px;
            }
            .side-open .scoreboard,
            .side-open .hop-wrap {
                right: calc(var(--col-w) + 2 * var(--edge));
            }
            .team {
                display: flex;
                flex-direction: column;
                gap: 8px;
                min-width: 0;
            }
            .team-head {
                display: flex;
                align-items: center;
                gap: 10px;
                white-space: nowrap;
            }
            /* An open panel leaves too little room for a long name ("きみの軍団")
               beside the head count: the count goes under it, and three rows
               still fit the bar. */
            .side-open .team {
                gap: 2px;
                line-height: 1;
            }
            .side-open .team-head {
                flex-wrap: wrap;
                gap: 2px 10px;
            }
            .side-open .badge {
                padding-block: 1px;
            }
            .team.east .team-head,
            .team.east .hp {
                flex-direction: row-reverse;
            }
            .badge {
                padding: 3px 9px;
                border-radius: 4px;
            }
            .badge.red {
                background: #b8322a;
            }
            .badge.blue {
                background: #2d5fc4;
            }
            .standing {
                flex: 1;
            }
            .team.east .standing {
                text-align: right;
            }
            .kos {
                color: #c9d4e8;
            }
            .hp {
                display: flex;
                align-items: center;
                gap: 10px;
            }
            .hpbar {
                flex: 1;
                display: block;
                height: 16px;
                background: #222;
                border: 2px solid #000;
                border-radius: 3px;
                overflow: hidden;
            }
            .team.red .fill {
                display: block;
                height: 100%;
                background: #ff6b5e;
            }
            .team.blue .fill {
                display: block;
                height: 100%;
                background: #6fa3ff;
                margin-left: auto;
            }
            .pct {
                min-width: 5.2em;
                text-align: center;
            }
            .centre {
                display: flex;
                flex-direction: column;
                gap: 6px;
                min-width: 0;
            }
            .centre-head,
            .centre-foot {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                white-space: nowrap;
            }
            .centre-foot {
                justify-content: center;
            }
            .centre-head .title {
                color: var(--pmd-gold, #f8d030);
            }
            .tug {
                position: relative;
                height: 8px;
                background: #6fa3ff;
                border: 2px solid #000;
                border-radius: 3px;
                overflow: hidden;
            }
            .tug-west {
                position: absolute;
                left: 0;
                top: 0;
                bottom: 0;
                background: #ff6b5e;
            }
            .tug.west-blue {
                background: #ff6b5e;
            }
            .tug-west.blue {
                background: #6fa3ff;
            }
            .tug-mid {
                position: absolute;
                left: 50%;
                top: 0;
                bottom: 0;
                width: 2px;
                margin-left: -1px;
                background: #fff;
            }
            .speeds {
                display: flex;
                gap: 6px;
            }
            .speeds .lib-game-btn {
                line-height: 1;
                padding: var(--lib-game-ring-clearance) 10px;
            }
            /* Over the field under the top bar, centred on what the camera
               keeps clear (left of an open panel), so the frozen fight
               still shows round it. */
            .paused {
                position: absolute;
                top: 84px;
                left: 50%;
                transform: translateX(-50%);
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 10px;
                padding: 14px 28px 16px;
                text-align: center;
            }
            /* Under the scoreboard in its sheet: the words, and Resume beside them. */
            .colosseum-sheet .paused {
                position: static;
                transform: none;
                display: grid;
                grid-template-columns: minmax(0, 1fr) auto;
                gap: 6px 12px;
                margin-top: 12px;
                padding: 12px 0 0;
                border-top: 1px solid rgba(255, 255, 255, 0.35);
                text-align: left;
            }
            .colosseum-sheet .paused-hint {
                grid-row: 2;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
            }
            .colosseum-sheet .paused .lib-game-btn {
                grid-column: 2;
                grid-row: 1 / span 2;
                align-self: center;
            }
            .side-open .paused {
                left: calc((100% - var(--col-w) - var(--edge)) / 2);
            }
            .paused p {
                margin: 0;
            }
            .paused-title {
                font-size: calc(24px * var(--ui-font-scale, 1));
                line-height: 1;
                letter-spacing: 0.12em;
                color: var(--pmd-gold, #f8d030);
            }
            .paused-hint {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
                color: #c9d4e8;
            }
            .paused .lib-game-btn {
                line-height: 1.15;
                padding: 8px 18px;
            }
            .hop-wrap {
                position: absolute;
                left: var(--edge);
                right: var(--edge);
                bottom: 144px;
                max-height: 360px;
                padding: 12px 18px;
                display: flex;
                flex-direction: column;
                min-height: 0;
            }
            .hop-wrap app-colosseum-hop-panel,
            .hop-wrap app-colosseum-item-panel {
                flex: 1 1 auto;
                min-height: 0;
            }
            .hop-wrap .lib-game-btn {
                line-height: 1.15;
                padding: var(--lib-game-ring-clearance) 12px;
            }
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
            }
        `,
    ],
})
export class ColosseumHudComponent {
    protected readonly store = inject(ColosseumHudStore);
    protected readonly run = inject(ColosseumRunService);
    private readonly renown = inject(ColosseumRenownService);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly bindings = inject(InputBindingsService);
    private readonly device = inject(InputDeviceService);
    private readonly journal = inject(HANDBOOK);
    private readonly deckYield = inject(TouchDeckYieldService);
    private readonly touchDevice = inject(TouchDeviceService);
    private readonly phoneSideways = this.touchDevice.isPhoneSideways;
    private readonly documentRef = inject(DOCUMENT);
    protected readonly t = colosseumT(this.trans);

    protected readonly speeds = [1, 2, 3] as const;
    protected readonly kitAction = INPUT_ACTIONS.COLOSSEUM_KIT;
    protected readonly logAction = INPUT_ACTIONS.COLOSSEUM_LOG;
    protected readonly controlAction = INPUT_ACTIONS.COLOSSEUM_CONTROL;
    protected readonly pauseAction = INPUT_ACTIONS.COLOSSEUM_PAUSE;
    protected readonly itemAction = INPUT_ACTIONS.COLOSSEUM_ITEM;
    protected readonly receipt = this.run.receipt;
    protected readonly rules = BALANCE.colosseum;

    private readonly root = viewChild<ElementRef<HTMLElement>>('root');
    private readonly continueButton = viewChild<ElementRef<HTMLElement>>('continue');
    private readonly kitToggle = viewChild<ElementRef<HTMLElement>>('kitToggle');
    private readonly logToggle = viewChild<ElementRef<HTMLElement>>('logToggle');
    private readonly pauseToggle = viewChild<ElementRef<HTMLElement>>('pauseToggle');
    private readonly resumeButton = viewChild<ElementRef<HTMLElement>>('resume');
    private readonly howToButton = viewChild<ElementRef<HTMLElement>>('howTo');
    private readonly armyPicker = viewChild(ColosseumArmyPickerComponent);
    private readonly column = viewChild<ElementRef<HTMLElement>>('column');
    private readonly promptBox = viewChild<ElementRef<HTMLElement>>('promptBox');
    private readonly bar = viewChild<ElementRef<HTMLElement>>('bar');
    private readonly boutBox = viewChild<ElementRef<HTMLElement>>('boutBox');

    /** The manual (the wiki's Colosseum section) is open over the arena. */
    protected readonly manualOpen = signal(false);

    protected readonly columnOpen = computed(() => {
        const stage = this.store.stage();
        return this.store.panel() !== null || (stage === 'ready' && !this.picker()) || (stage === 'settled' && !this.champion());
    });

    /** The Champion screen, once the Final is won; null keeps the result box (a lost or drawn Final, and every other bout). */
    protected readonly champion = computed(() => {
        const run = this.receipt()?.run;
        return this.store.champion() && run ? championView(run, !!this.store.settled()?.bet) : null;
    });
    private readonly championScreen = viewChild(ColosseumChampionComponent);

    /**
     * On a phone held sideways the whole on-screen pad lies over this HUD (doc
     * 64 polish, finding 2), so it steps aside while the HUD has anything up:
     * every step has buttons of its own, and the placement's grid is walked
     * by tapping a fighter, then a tile. Past loading it always has: a run's panel or
     * the picker, the placement menu, the bout's scoreboard and prompts, the
     * result. The short walks onto the sand between them count too, so the
     * pad does not blink back for a second under a thumb. While loading only
     * the Kit or the Log can be open.
     */
    private readonly padAside = computed(
        () => this.phoneSideways() && this.store.active() && (this.store.stage() !== 'loading' || this.store.panel() !== null),
    );

    /** The kit goes on the army (Red) in the next bout, or the one playing. */
    protected readonly kitMatchup = computed(() => this.run.nextMatchup());
    protected readonly kitSide = computed<ColosseumSide | null>(() => (this.kitMatchup() ? 'red' : null));

    // ─── The army picker (the starter, and the new Pokémon after each bout) ─

    /** The picker's screen and its cards, while the run waits on its starter or a recruit. */
    protected readonly picker = computed<{ view: ArmyPickerView; picks: number } | null>(() => {
        if (this.store.stage() !== 'ready' || this.run.book() !== 'open' || this.run.refusal() === 'corrupt') return null;
        const r = this.receipt();
        const phase = this.run.phase();
        if (!r || (phase !== 'starter' && phase !== 'recruit')) return null;
        const bout = r.run.bout;
        const opponent = this.opponentCards();
        if (phase === 'starter') {
            const cards = this.run.starterOffer().map((o, i) => this.memberCard(`${OFFER_ID}${i}`, o, bout));
            return { view: { mode: 'starter', offers: cards, ...(opponent ? { opponent } : {}) }, picks: 1 };
        }
        const { offers, defeated } = this.run.recruitOffer();
        const cards = [
            ...offers.map((o, i) => this.memberCard(`${OFFER_ID}${i}`, o, bout)),
            ...defeated.map(o => this.memberCard(`${DEFEATED_ID}${o.species}`, o, bout)),
        ];
        return { view: { mode: 'recruit', offers: cards, ...(opponent ? { opponent } : {}) }, picks: 1 };
    });

    /**
     * A phone held upright, where the canvas is a strip too short to hold a
     * panel: each one is drawn in the band under it instead (doc 64 polish,
     * finding 1).
     */
    protected readonly upright = this.touchDevice.isPortraitTouch;

    protected readonly pickerSheet = computed(() => this.upright() && this.picker() !== null);

    /** What the bout waits on, when it waits: the hop-in, or a seed or an orb. */
    protected readonly prompt = computed<'hop' | 'item' | null>(() => {
        if (this.store.stage() !== 'watching') return null;
        return this.store.hop() ? 'hop' : this.store.item() ? 'item' : null;
    });

    /** The sheets out of this overlay's box, the one in front first; none off a phone held upright. */
    private sheets(): HTMLElement[] {
        if (!this.upright()) return [];
        return [this.column(), this.promptBox(), this.armyPicker()?.panel(), this.boutBox(), this.championScreen()?.element()].flatMap(box => (box ? [box.nativeElement] : []));
    }

    /** Is this element the HUD's: in the overlay, or in a sheet under it? */
    private holds(el: HTMLElement): boolean {
        return [this.root(), this.bar()].some(box => box?.nativeElement.contains(el)) || this.sheets().some(sheet => sheet.contains(el));
    }

    /** The army as it stands, one card a Pokémon, at the next bout's level. */
    protected readonly pickerArmy = computed<readonly ArmyPickerCard[]>(() => {
        const r = this.receipt();
        if (!r) return [];
        return r.run.army.map(s => this.memberCard(`army:${s.species}`, s, r.run.bout));
    });

    // ─── Bring your own (doc 64 §15.4) ─────────────────────────────────────

    /** The pick on screen, while it has a seat for one of the player's own: what was read or chosen for another pick is not for this one. */
    private readonly ownPick = computed(() => {
        const r = this.receipt();
        return r && this.picker() && this.run.ownSeat() ? `${r.id}:${r.rev}` : '';
    });
    private readonly ownCount = signal<{ pick: string; count: number } | null>(null);
    private readonly ownCard = signal<{ pick: string; card: ArmyPickerCard } | null>(null);

    protected readonly pickerOwn = computed<ArmyPickerOwn | null>(() => {
        const pick = this.ownPick();
        if (!pick) return null;
        const count = this.ownCount();
        const own = this.ownCard();
        return { count: count?.pick === pick ? count.count : null, card: own?.pick === pick ? own.card : null };
    });

    /**
     * Read who can come at this pick, for the count on the button. A roster
     * that cannot be read leaves the count off; the dialog is what says so.
     */
    private async readOwn(pick: string): Promise<readonly ColosseumOwnChoice[] | null> {
        try {
            const choices = await this.run.ownChoices();
            if (pick === this.ownPick()) this.ownCount.set({ pick, count: choices.filter(c => c.refusal === null).length });
            return choices;
        } catch {
            return null;
        }
    }

    /** The player's roster over the picker. The one chosen joins the offers; only Confirm takes it. */
    protected openOwn(): void {
        const pick = this.ownPick();
        const bout = this.receipt()?.run.bout;
        if (!pick || bout === undefined || this.store.busy()) return;
        openOwnPokemon(this.dialogs).closed.subscribe(entry => {
            if (!entry || pick !== this.ownPick()) return;
            this.ownCard.set({ pick, card: this.memberCard(`${OWN_ID}${entry.id}`, ownOffer(entry), bout) });
        });
    }

    /** Confirm on the player's own. When the run will not take it any more, its card goes too. */
    private async takeOwn(rosterId: string): Promise<void> {
        const pick = this.ownPick();
        if ((await this.store.run(a => a.own(rosterId))) !== false) return;
        const choices = await this.readOwn(pick);
        if (choices && !choices.some(c => c.entry.id === rosterId && c.refusal === null)) this.ownCard.set(null);
    }

    /** The next opponent, one card a species (its first fighter speaks for its coat). */
    private readonly opponentCards = computed<readonly ArmyPickerCard[] | null>(() => {
        const opponent = this.run.nextOpponent();
        if (!opponent) return null;
        const bySpecies = new Map<string, { fighter: ColosseumFighterSpec; count: number }>();
        for (const f of opponent.fighters) {
            const seen = bySpecies.get(f.species);
            if (seen) seen.count++;
            else bySpecies.set(f.species, { fighter: f, count: 1 });
        }
        return [...bySpecies.values()].map(({ fighter, count }) => ({
            id: `foe:${fighter.species}`,
            fighter,
            count,
            source: 'opponent' as const,
        }));
    });

    /** A member, or the member an offer would join as: one of the player's own with its own moves and face. */
    private memberCard(id: string, { species, shiny, from, own }: ArmyMember, bout: number): ArmyPickerCard {
        return { id, fighter: this.run.armyFighter(species, bout, !!shiny, own), source: from, ...(own ? { own } : {}) };
    }

    protected async choose(cards: readonly ArmyPickerCard[]): Promise<void> {
        const card = cards[0];
        const mode = this.picker()?.view.mode;
        if (!mode || !card) return;
        if (card.id.startsWith(OWN_ID)) {
            await this.takeOwn(card.id.slice(OWN_ID.length));
            return;
        }
        if (mode === 'starter') {
            await this.store.run(a => a.starter(Number(card.id.slice(OFFER_ID.length))));
            return;
        }
        const choice: ArmyRecruitChoice = card.id.startsWith(DEFEATED_ID)
            ? { kind: 'defeated', species: card.id.slice(DEFEATED_ID.length) }
            : { kind: 'offer', index: Number(card.id.slice(OFFER_ID.length)) };
        await this.store.run(a => a.recruit(choice));
    }

    protected readonly refusalText = computed(() => {
        const reason = this.run.refusal();
        return reason ? this.t(`story.colosseum.refusal.${reason}`) : '';
    });

    /** The west (screen-left) side's share of the tug, so the bar fills from its end. */
    protected readonly tugWest = computed(() => (this.store.west() === 'red' ? this.tug() : 1 - this.tug()));
    protected readonly tug = computed(() => {
        const w = this.store.watch();
        return w ? tugShare(w.red, w.blue) : 0.5;
    });

    /**
     * The run's bout just fought, from its first turn until Continue. The
     * settle moves the run on to the next bout, or ends and pays it, while
     * the arena still holds on the winners and then shows the result.
     */
    private readonly foughtBout = computed(() => {
        if (this.store.stage() === 'settled') return this.store.settled()?.bout;
        if (this.store.stage() !== 'watching' || this.store.watch()?.exhibition !== false) return undefined;
        const r = this.receipt();
        return (r?.boutRecord ?? r?.last)?.bout;
    });

    protected readonly boutLabel = computed(() => {
        const r = this.receipt();
        const fought = this.foughtBout();
        if (!r || (r.paid && fought === undefined)) return null;
        const bout = Math.min(fought ?? r.run.bout, FINAL_BOUT);
        const label = bout >= FINAL_BOUT
            ? this.t('story.colosseum.title.finale')
            : this.t('story.colosseum.bout.of', { n: bout + 1, total: FINAL_BOUT + 1 });
        // A Daily Card is named with its own day, which a run open over the rollover keeps.
        return r.daily ? this.t('story.colosseum.daily.bout', { day: r.daily.dayKey, bout: label }) : label;
    });

    protected readonly announce = computed(() => {
        const s = this.store.settled();
        if (this.champion()) return this.withRenown(this.endLine());
        if (this.store.stage() === 'settled' && s) return this.withRenown(this.resultHeading(s));
        // Between bouts, why the last press did nothing.
        if (this.store.stage() === 'ready' && this.refusalText()) return this.refusalText();
        const hop = this.store.hop();
        const item = this.store.item();
        if (item) return this.t('story.colosseum.items.title');
        if (hop?.phase === 'pick') return this.t('story.colosseum.hop.pickTitle');
        if (hop?.phase === 'order') return this.t('story.colosseum.hop.title', { name: hop.pilot.label });
        if (this.store.stage() === 'watching' && this.store.paused()) return this.t('story.colosseum.pause.title');
        return this.controlText();
    });

    /** The control strip's state: under control, a request waiting, or neither (the button says it all). */
    protected readonly controlState = computed(() => {
        const c = this.store.control();
        if (c?.pending) return 'pending';
        return c?.pilot ? 'pilot' : 'none';
    });

    /** What the control strip says of a request or a pilot; nothing while the AI has the side. */
    protected controlText(): string {
        const c = this.store.control();
        if (!c) return '';
        const key = this.hotkeyName(this.controlAction);
        if (c.pending === 'take') return this.t('story.colosseum.control.taking', { key });
        if (c.pending === 'release') return this.t('story.colosseum.control.releasing', { name: c.pilot?.label ?? '', key });
        return c.pilot ? this.t('story.colosseum.control.pilot', { name: c.pilot.label }) : '';
    }

    protected toggleControl(): void {
        this.store.act()?.hopToggle();
    }

    /** The item key, named for the keyboard AND the pad ("U / LB"), so the prompt reads right on either. */
    protected itemKeys(): string {
        const t = (key: string, params?: object) => this.t(key, params as Record<string, string | number>);
        const key = this.bindings.keysFor(this.itemAction)[0];
        const button = this.bindings.buttonsFor(this.itemAction)[0];
        const pad = button === undefined ? '' : padButtonName(button, t, this.device.padFamily());
        return [key ? keyName(key, t) : '', pad].filter(Boolean).join(' / ');
    }

    /** What the item strip says: a use asked for, how many are left this bout, or none. */
    protected itemsText(): string {
        const it = this.store.items();
        if (!it) return '';
        if (it.pending) return this.t('story.colosseum.items.pending');
        if (!it.available) return this.t(it.used >= it.cap ? 'story.colosseum.items.capped' : 'story.colosseum.items.empty');
        return this.t('story.colosseum.items.left', { n: it.cap - it.used });
    }

    protected toggleItem(): void {
        this.store.act()?.itemToggle();
    }

    /** Where focus was when a panel opened, to hand it back when it closes. */
    private returnFocus: HTMLElement | null = null;

    constructor() {
        const destroyRef = inject(DestroyRef);

        // The pad and the arrow keys walk this overlay while it is up: one
        // claim for the whole surface, the lib's own seam (`full-view`).
        let releaseClaim: (() => void) | null = null;
        // The result appears under whatever the player was pressing, so its
        // Continue asks for a fresh press (`guardConfirm`): a key held through
        // the hold does not run on into it. So does a starting bout, whose
        // Pause takes focus under the press that started it, and a pick made,
        // whose Confirm takes it under the press that picked. Each is its own
        // claim. Not taken again under an open dialog, which would lose the
        // pad to it.
        let guarded: 'watching' | 'settled' | 'picked' | null = null;
        afterRenderEffect(() => {
            const el = this.root()?.nativeElement ?? null;
            const stage = this.store.stage();
            const guard = stage === 'watching' || stage === 'settled' ? stage : this.armyPicker()?.canConfirm() ? 'picked' : null;
            if (releaseClaim && (!el || (guard !== guarded && !this.dialogs.hasOpenDialogs()))) {
                releaseClaim();
                releaseClaim = null;
            }
            if (el && !releaseClaim) {
                // A phone turned moves the top bar in or out of the overlay
                // under the same claim.
                const box = () => untracked(() => (this.upright() ? this.bar()?.nativeElement : null) ?? el);
                releaseClaim = this.dialogs.claimInput({
                    get element() {
                        return box();
                    },
                    // The top bar, then the sheet under it.
                    also: () => untracked(() => this.sheets()[0] ?? null),
                    cancel: () => this.cancel(),
                    guardConfirm: guard !== null,
                });
                guarded = guard;
            }
        });

        // The hold on the winners: the next press skips it.
        effect(onCleanup => {
            if (!this.store.holding()) return;
            onCleanup(
                listenForAnyPress(this.documentRef, this.gamepad, {
                    listening: () => !this.dialogs.hasOpenDialogs(),
                    onPress: () => this.store.act()?.skipHold(),
                }),
            );
        });

        const holdPad = (held: boolean): void => {
            this.deckYield.holdEnd(PAD_HOLDER, held);
            this.deckYield.holdStart(PAD_HOLDER, held);
            this.deckYield.holdStick(PAD_HOLDER, held);
        };
        effect(() => {
            const held = this.padAside();
            untracked(() => holdPad(held));
        });
        destroyRef.onDestroy(() => holdPad(false));

        // The two panels on the pad, for as long as the overlay is up.
        let registered = false;
        effect(() => {
            const active = this.store.active();
            untracked(() => {
                if (active && !registered) {
                    for (const action of COLOSSEUM_ACTIONS) {
                        this.gamepad.registerAction(action, { gamepad: { buttons: [...this.bindings.buttonsFor(action)] } });
                    }
                    registered = true;
                } else if (!active && registered) {
                    for (const action of COLOSSEUM_ACTIONS) this.gamepad.unregisterAction(action);
                    registered = false;
                }
            });
        });
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                if (event.type !== 'down' || !this.store.active() || this.dialogs.hasOpenDialogs()) return;
                // On the order panel the pad's Y is the dungeon's face-in-place
                // (the panel turns the pilot with it); the kit is K or the button.
                if (event.action === INPUT_ACTIONS.COLOSSEUM_KIT && this.store.hop()?.phase !== 'order') this.toggle('kit');
                else if (event.action === INPUT_ACTIONS.COLOSSEUM_LOG) this.toggle('log');
                else if (event.action === INPUT_ACTIONS.COLOSSEUM_CONTROL) this.toggleControl();
                else if (event.action === INPUT_ACTIONS.COLOSSEUM_ITEM) this.toggleItem();
                else if (event.action === INPUT_ACTIONS.COLOSSEUM_PAUSE) this.togglePause();
            });

        // The result's Continue takes focus when it appears.
        let lastSettled: ArmySettled | null = null;
        afterRenderEffect(() => {
            const s = this.store.settled();
            const el = this.continueButton()?.nativeElement;
            if (!el || s === lastSettled) return;
            lastSettled = s;
            el.focus({ preventScroll: true });
        });

        // The hop-in and the item panel hold the bout until they are
        // answered. In the band they would be behind an open Kit or Log, with
        // nothing to say why the fight stopped, so they close it.
        let lastPrompt: 'hop' | 'item' | null = null;
        effect(() => {
            const prompt = this.prompt();
            if (prompt === lastPrompt) return;
            lastPrompt = prompt;
            untracked(() => {
                if (prompt && this.upright()) this.store.togglePanel(null);
            });
        });

        const closeButton = (panel: ColosseumPanel): HTMLElement | null =>
            this.column()?.nativeElement.querySelector<HTMLElement>(`[data-testid="colosseum-${panel}-close"]`) ?? null;

        // A phone turned draws the column anew in the other place, which
        // drops the focus. The run's steps and the prompts take it back
        // themselves; the result and an open Kit or Log are the HUD's.
        let lastColumn: HTMLElement | null = null;
        let lastUpright = false;
        afterRenderEffect(() => {
            const column = this.column()?.nativeElement ?? null;
            const upright = this.upright();
            if (column === lastColumn) return;
            const turned = !!column && !!lastColumn && upright !== lastUpright;
            lastColumn = column;
            lastUpright = upright;
            const active = this.documentRef.activeElement;
            if (!turned || (active && active !== this.documentRef.body)) return;
            const panel = untracked(this.store.panel);
            (panel ? closeButton(panel) : this.continueButton()?.nativeElement)?.focus({ preventScroll: true });
        });

        // A panel opening takes focus to its Close; closing hands it back.
        let lastPanel: ColosseumPanel | null = null;
        afterRenderEffect(() => {
            const panel = this.store.panel();
            const column = this.column()?.nativeElement;
            if (panel === lastPanel || !this.root() || (panel && !column)) return;
            const was = lastPanel;
            lastPanel = panel;
            if (panel) {
                closeButton(panel)?.focus({ preventScroll: true });
            } else if (was) {
                // A prompt that closed the panel has the focus already.
                if (untracked(this.prompt) && this.sheets().some(sheet => sheet.contains(this.documentRef.activeElement))) return;
                const back = this.returnFocus?.isConnected ? this.returnFocus : (was === 'kit' ? this.kitToggle() : this.logToggle())?.nativeElement;
                back?.focus({ preventScroll: true });
                this.returnFocus = null;
            }
        });

        // Focus that is on nothing goes to the Pause button.
        const pauseIfUnfocused = (): void => {
            const active = this.documentRef.activeElement;
            if (active && active !== this.documentRef.body && active.isConnected) return;
            this.pauseToggle()?.nativeElement.focus({ preventScroll: true });
        };

        // A bout starting takes the button that started it away with its
        // panel, so the keyboard would be left on nothing. Whatever still has
        // focus (an open panel, a dialog) keeps it.
        let lastWatching = false;
        afterRenderEffect(() => {
            const watching = this.store.active() && this.store.stage() === 'watching';
            if (watching === lastWatching) return;
            lastWatching = watching;
            if (watching && !untracked(this.dialogs.hasOpenDialogs)) pauseIfUnfocused();
        });

        // A phone turned while a bout plays draws the top bar, the speeds and
        // the pause card anew in the other place, which drops their focus.
        let lastTurn = untracked(this.upright);
        afterRenderEffect(() => {
            const upright = this.upright();
            if (upright === lastTurn) return;
            lastTurn = upright;
            untracked(() => {
                if (!this.store.active() || this.store.stage() !== 'watching') return;
                if (this.store.panel() !== null || this.prompt() !== null || this.dialogs.hasOpenDialogs()) return;
                const active = this.documentRef.activeElement;
                if (active && active !== this.documentRef.body && active.isConnected) return;
                (this.resumeButton() ?? this.pauseToggle())?.nativeElement.focus({ preventScroll: true });
            });
        });

        // Pausing puts focus on Resume, unless the player is in a panel or
        // the hop-in (they paused to use it); resuming from Resume hands it
        // to the Pause button, so the keyboard is never left on nothing.
        let lastPaused = false;
        afterRenderEffect(() => {
            const paused = this.store.paused() && this.store.stage() === 'watching';
            if (paused === lastPaused) return;
            lastPaused = paused;
            if (paused) {
                const busy = this.store.panel() !== null || this.store.hop() !== null || this.store.item() !== null || this.manualOpen();
                if (!busy) this.resumeButton()?.nativeElement.focus({ preventScroll: true });
            } else {
                pauseIfUnfocused();
            }
        });

        // How many of the player's own can come, read as each pick with a seat for one opens.
        effect(() => {
            const pick = this.ownPick();
            if (pick) untracked(() => void this.readOwn(pick));
        });

        // A new starter pick or recruit puts focus on its first offer (keyboard and pad
        // players land on what the picker is asking for). A phone turned with
        // the picker up draws it anew in the other place, which drops the
        // focus: it goes back to Confirm once the pick is made, or the first offer.
        // One just brought from the roster arrives picked and takes the focus from
        // the button that asked for it; one taken away leaves it to the first offer.
        let lastOwn: ArmyPickerCard | null = null;
        let lastPick = '';
        let lastPanelEl: HTMLElement | null = null;
        afterRenderEffect(() => {
            const p = this.picker();
            const box = this.armyPicker()?.panel()?.nativeElement ?? null;
            const key = p && box ? `${p.view.mode}:${this.receipt()?.rev ?? -1}` : '';
            const fresh = key !== lastPick;
            const moved = box !== lastPanelEl;
            const own = this.pickerOwn()?.card ?? null;
            const ownChanged = own !== lastOwn;
            const brought = ownChanged && own !== null;
            lastPick = key;
            lastPanelEl = box;
            lastOwn = own;
            if (!box || !(fresh || moved || ownChanged)) return;
            const active = box.ownerDocument.activeElement;
            if (!fresh && !brought && active && active !== box.ownerDocument.body) return;
            const offer = '[data-testid^="army-picker-offer-"]';
            const picker = untracked(this.armyPicker);
            if (!brought && picker && untracked(picker.canConfirm)) {
                picker.focusConfirm();
                return;
            }
            const target = (brought ? box.querySelector<HTMLElement>(`${offer}[aria-pressed="true"]`) : null) ?? box.querySelector<HTMLElement>(offer);
            // The sheet scrolls in its own box, so bringing the card into view
            // moves nothing else; so do the offers once one is brought.
            target?.focus({ preventScroll: !this.pickerSheet() && !brought });
        });

        destroyRef.onDestroy(() => {
            releaseClaim?.();
            if (registered) for (const action of COLOSSEUM_ACTIONS) this.gamepad.unregisterAction(action);
        });
    }

    /** "K", or the pad's "Y" when the pad is in use. */
    protected hotkeyName(action: InputAction): string {
        const t = (key: string, params?: object) => this.t(key, params as Record<string, string | number>);
        if (this.device.device() === 'gamepad') {
            const button = this.bindings.buttonsFor(action)[0];
            return button === undefined ? '' : padButtonName(button, t, this.device.padFamily());
        }
        const key = this.bindings.keysFor(action)[0];
        return key ? keyName(key, t) : '';
    }

    protected toggle(panel: ColosseumPanel): void {
        if (this.store.panel() === null) {
            const active = this.root()?.nativeElement.ownerDocument.activeElement as HTMLElement | null;
            this.returnFocus = active && this.holds(active) ? active : null;
        }
        this.store.togglePanel(panel);
    }

    /** B on the pad, Escape on the keyboard: close a panel, answer the hop-in, or resume. */
    private cancel(): boolean {
        const panel = this.store.panel();
        if (panel) {
            this.toggle(panel);
            return true;
        }
        const item = this.store.item();
        if (item) {
            if (item.phase === 'target') this.store.act()?.itemTarget('back');
            else this.store.act()?.itemPick(null);
            return true;
        }
        const hop = this.store.hop();
        if (hop?.phase === 'pick') {
            this.store.act()?.hopPick(null);
            return true;
        }
        if (hop?.phase === 'order') {
            this.store.act()?.hopOrder('release');
            return true;
        }
        if (this.store.paused()) {
            this.setPaused(false);
            return true;
        }
        return false;
    }

    protected onKeydown(event: KeyboardEvent): void {
        if (!this.store.active() || event.defaultPrevented || event.repeat) return;
        if (this.dialogs.hasOpenDialogs() && !this.holds(event.target as HTMLElement)) return;
        if (event.key === 'Escape') {
            // Ahead of the scene's own Escape (leave), which listens on the
            // window. With nothing to close while a bout plays, it pauses.
            if (this.cancel() || this.togglePause()) {
                event.preventDefault();
                event.stopPropagation();
            }
            return;
        }
        if (event.ctrlKey || event.metaKey || event.altKey || acceptsTypedText(event.target as HTMLElement | null)) return;
        const action = this.bindings.actionFor(event, COLOSSEUM_ACTIONS);
        if (!action) return;
        event.preventDefault();
        if (action === INPUT_ACTIONS.COLOSSEUM_CONTROL) this.toggleControl();
        else if (action === INPUT_ACTIONS.COLOSSEUM_ITEM) this.toggleItem();
        else if (action === INPUT_ACTIONS.COLOSSEUM_PAUSE) this.togglePause();
        else this.toggle(action === INPUT_ACTIONS.COLOSSEUM_KIT ? 'kit' : 'log');
    }

    protected fmt(n: number): string {
        return Math.round(n).toLocaleString('en-US');
    }

    /** One filled heart a heart left, then the spent ones hollow (the words beside them carry the count). */
    protected heartIcons(hearts: number): string {
        const max = this.rules.hearts;
        const n = Math.max(0, Math.min(max, hearts));
        return '♥'.repeat(n) + '♡'.repeat(max - n);
    }

    protected round(n: number): number {
        return Math.round(n);
    }

    protected sideLabel(side: ColosseumSide): string {
        return sideName(this.t, side, this.store.backed());
    }

    protected resultHeading(s: ArmySettled): string {
        return this.t(`story.colosseum.result.heading.${s.outcome}`);
    }

    protected resultLine(s: ArmySettled): string {
        return this.t(`story.colosseum.result.${s.outcome}`, { hearts: this.receipt()?.run.hearts ?? 0, max: this.rules.hearts });
    }

    /** Who did the most damage, after bouts 1 to 5 (the Final has its own ending). */
    protected readonly topDamage = computed(() => {
        const s = this.store.settled();
        return s && s.bout < FINAL_BOUT ? this.store.topDamage() : null;
    });

    /** What the bout just settled did for the player's Renown; null for one that earned none, and while Renown is switched off. */
    protected readonly renownWon = computed(() => {
        const gain = this.renown.gain();
        return gain && renownGainWords(this.t, gain);
    });

    /** The live region's words for a result, with the Renown it earned after them. */
    private withRenown(result: string): string {
        const won = this.renownWon();
        const lines = won ? [won.gain, won.opened].flatMap(line => (line ? [this.t('story.colosseum.renown.said', { line })] : [])) : [];
        return [result, ...lines].join(' ');
    }

    /** How the run ended and what it paid (set once it has). */
    protected endLine(): string {
        const run = this.receipt()?.run;
        return run?.endReason ? this.t(`story.colosseum.end.${run.endReason}`, { amount: this.fmt(run.payout ?? 0) }) : '';
    }

    protected share(hp: number, max: number): number {
        return max > 0 ? Math.max(0, Math.min(100, (hp / max) * 100)) : 0;
    }

    /** Knock-outs a side has scored: the other side's fallen. */
    protected kos(side: ColosseumSide): number {
        const w = this.store.watch();
        if (!w) return 0;
        const other = side === 'red' ? w.blue : w.red;
        return Math.max(0, other.total - other.standing);
    }

    protected hpLabel(side: ColosseumSide): string {
        const w = this.store.watch();
        const s = w?.[side];
        return this.t('story.colosseum.hp', { side: this.sideLabel(side), pct: s ? Math.round(this.share(s.hp, s.maxHp)) : 0 });
    }

    protected tugLabel(): string {
        const red = Math.round(this.tug() * 100);
        return this.t('story.colosseum.strength.tug', { first: this.sideLabel('red'), firstPct: red, second: this.sideLabel('blue'), secondPct: 100 - red });
    }

    protected continueOn(): void {
        this.store.act()?.continueAfterSettle();
    }

    protected setSpeed(speed: 1 | 2 | 3): void {
        this.store.act()?.setSpeed(speed);
    }

    /** Pause the bout playing, or resume it. False when no bout is playing. */
    protected togglePause(): boolean {
        if (this.store.stage() !== 'watching') return false;
        this.setPaused(!this.store.paused());
        return true;
    }

    protected setPaused(paused: boolean): void {
        this.store.act()?.setPaused(paused);
    }

    /**
     * How to play: the wiki's Colosseum section in the Journal dialog, over
     * the arena. The dialog opens after the HUD's input claim, so the pad,
     * the arrows and B are its until it closes (`DialogService.claimOnTop`);
     * a bout playing waits meanwhile, as it does for a hidden tab, and stays
     * paused for the player to resume. Focus comes back to the button that
     * asked: the top bar's, or Marowak's How does this work? on the start
     * step (`returnTo`).
     */
    protected async openHowTo(returnTo?: HTMLElement): Promise<void> {
        if (this.manualOpen()) return;
        this.manualOpen.set(true);
        if (this.store.stage() === 'watching' && !this.store.paused()) this.setPaused(true);
        try {
            await this.journal.openJournal('colosseum');
        } catch {
            // A chunk that failed to load is the connection banner's to report.
        } finally {
            this.manualOpen.set(false);
            const button = returnTo?.isConnected ? returnTo : this.howToButton()?.nativeElement;
            if (button?.isConnected && !this.dialogs.hasOpenDialogs()) button.focus({ preventScroll: true });
        }
    }

    /**
     * Renown (doc 64 §17.4), over the arena as How to play is: it takes the
     * pad and the keys from the HUD's claim until it closes. Focus comes back
     * to the button that asked, or to the one drawn anew where the phone was
     * turned meanwhile.
     */
    protected openRenown(button: HTMLElement): void {
        this.dialogs.open(RenownDialogComponent).closed.subscribe(() => {
            const back = button.isConnected ? button : this.column()?.nativeElement.querySelector<HTMLElement>('[data-testid="colosseum-renown-open"]');
            if (back && !this.dialogs.hasOpenDialogs()) back.focus({ preventScroll: true });
        });
    }

    protected leave(): void {
        this.store.act()?.leave();
    }
}
