import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { LibGameButtonDirective, LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../../core/services/dialog/dialog.service';
import {
    InputDeviceService,
    padGlyph,
} from '../../../../core/services/input/input-device.service';
import type {
    RhythmLobby,
    RhythmLobbyMember,
    RhythmParticipantRow,
    RhythmRoomRun,
    RhythmRowStatus,
} from '../../../../core/services/rhythm/rhythm-session.service';
import {
    RhythmService,
    type RhythmPhase,
    type RhythmSyncStatus,
} from '../../../../core/services/rhythm/rhythm.service';
import { BALANCE } from '../../../config/balance.config';
import {
    LANE_GLYPH,
    RHYTHM,
    RHYTHM_LANES,
    gradeKey,
    laneNameKey,
    type RhythmLane,
} from '../../../config/rhythm.config';
import { prefersReducedMotion } from '../../../lib/motion/reduced-motion';
import { comboMultiplier } from '../../../lib/minigames/rhythm/rhythm-scoring';
import { laneForKey } from '../../../lib/minigames/rhythm/rhythm-input';
import { lobbyAllReady } from '../../../lib/minigames/rhythm/rhythm-sync';
import { AutoScrollOverflowDirective } from '../../../directives/auto-scroll-overflow.directive';
import type { RhythmResult } from '../../../lib/minigames/rhythm/rhythm-scoring';

import {
    RhythmLobbyPanelComponent,
    lobbyMemberChanges,
    lobbyMode,
    lobbyOffer,
    orderLobbyMembers,
    type RhythmLobbyAction,
    type RhythmLobbyMode,
    type RhythmLobbyView,
} from './rhythm-lobby-panel.component';
import { RhythmPartyPanelComponent, type PartyRowView } from './rhythm-party-panel.component';
import { RhythmPeerLanesComponent } from './rhythm-peer-lanes.component';
import { RhythmResultTallyComponent } from './rhythm-result-tally.component';
import {
    RhythmStandingsComponent,
    ownPlacing,
    placedKey,
    rankStandings,
    standingState,
    type RhythmStandingView,
} from './rhythm-standings.component';

/** One judgement, frozen for the pop animation. A new `id` restarts it. */
interface JudgementFlash {
    id: number;
    text: string;
    kind: 'hit' | 'miss';
    judgement: string;
    /** `early` / `late` key, or '' when the hit was dead on (or a miss). */
    timing: string;
}

/** `story.rhythm.party.status.<status>`, spelled out so each key is a literal. */
const ROW_STATUS_KEY: Readonly<Record<RhythmRowStatus, string>> = {
    ready: 'story.rhythm.party.status.ready',
    playing: 'story.rhythm.party.status.playing',
    finished: 'story.rhythm.party.status.finished',
    failed: 'story.rhythm.party.status.failed',
    left: 'story.rhythm.party.status.left',
};

/**
 * `RhythmSyncStatus` coarsened to what a player is TOLD: no drift, no run id.
 * Everything downstream keys off this string, so a drift reading that changes
 * every frame changes nothing on screen and says nothing in the live region.
 */
export type RhythmSyncNotice =
    | 'off'
    | 'discovering'
    | 'clock'
    | 'loading'
    | 'synced'
    | 'alone'
    | 'blocked'
    | 'stalled'
    | 'refused-chart'
    | 'refused-full'
    | 'refused-clock'
    | 'refused-late'
    | 'failed'
    | 'settled'
    | 'lobby-started';

export function syncNotice(status: RhythmSyncStatus): RhythmSyncNotice {
    switch (status.kind) {
        case 'synced':
            return status.role === 'alone' ? 'alone' : 'synced';
        case 'refused':
            if (status.reason === 'clock') return 'refused-clock';
            if (status.reason === 'too-late') return 'refused-late';
            // No seat: the lobby panel offers Dance alone, and a solo run says why.
            if (status.reason === 'full') return 'refused-full';
            // chart, fingerprint, rules, duration: the same song is not the
            // same CHART here, and the player cannot tell those apart anyway.
            return 'refused-chart';
        case 'settled':
            return 'settled';
        default:
            return status.kind;
    }
}

/**
 * The board's order: our own row first, then everybody else by peer id.
 *
 * Never by score, and never by name: a row that moves while it is being
 * read is a row nobody can read, and a name can arrive (from presence) after
 * the row does. The peer id is the one thing about a row that never changes,
 * so the order it gives is the same on every frame of the run.
 */
export function orderPartyRows(rows: readonly RhythmParticipantRow[]): RhythmParticipantRow[] {
    return [...rows].sort((a, b) => {
        if (a.self !== b.self) return a.self ? -1 : 1;
        return a.peerId < b.peerId ? -1 : a.peerId > b.peerId ? 1 : 0;
    });
}

/**
 * Where a dancer came in, as `m:ss` — or null for anybody who was there from
 * the top (a count-in join reports 0, and a sub-second one is the same thing).
 */
export function lateJoinTime(joinPositionMs: number): string | null {
    const seconds = Math.floor(joinPositionMs / 1000);
    if (seconds < 1) return null;
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The standings' status words: the board's for a final row, "Still dancing" before it. */
const STANDING_STATUS_KEY: Readonly<Record<RhythmStandingView['state'], string>> = {
    dancing: 'story.rhythm.standings.dancing',
    finished: 'story.rhythm.party.status.finished',
    failed: 'story.rhythm.party.status.failed',
    left: 'story.rhythm.party.status.left',
};

/** A row that will not score any more because its dancer walked or dropped. */
function rowGone(status: RhythmRowStatus): boolean {
    return status === 'left' || status === 'failed';
}

/**
 * The note highway (doc 26 §10.5) — DOM over the club scene, the same shape as
 * lake presentation: the rules live in `RhythmService` / `RhythmMachine`,
 * and this component only forwards input and draws.
 *
 * ## Why DOM and not the canvas
 *
 * Because the highway is the part a player has to READ, and the browser is
 * better at text than Phaser is: real focus, real `role`s, a real live region,
 * and font sizes that follow the app's `--ui-font-scale` instead of being
 * baked into a texture. The club — spotlights, dancers, the star — is canvas,
 * where it belongs.
 *
 * ## The third pass (owner playtest 2026-09-20): "it doesn't match"
 *
 * "Is the rhythm game using the phaser canvas or is it an angular dialog?
 * because it looks odd and doesn't match the rest of the UI / games." The
 * architecture was never the problem — fishing is the same DOM overlay and
 * fits in fine. The problem was that this overlay wore chrome of its own
 * invention instead of the app's, and one line of that was doing most of the
 * damage: **it never declared a font-family**, so every word on it rendered in
 * the browser's default serif while the menu three inches away rendered in
 * Pokemon-MD. What it wears now, and where each piece comes from:
 *
 * - **The game font, pixelated.** `var(--font-family-base)` +
 *   `image-rendering: pixelated` + `-webkit-font-smoothing: none`, the same
 *   three lines every HUD panel and `pmd-menu-panel.scss` carry.
 * - **The in-play surfaces are HUD panels**, not bespoke ones: the topbar,
 *   the highway, the two towers and the legend are all
 *   `var(--hud-panel-bg)` + `var(--hud-panel-border)` + a 4px radius +
 *   `var(--hud-text-shadow)`, which is exactly what `dungeon-status-panel`,
 *   `dungeon-floor-banner`, `party-sidebar` and the fishing panel are. The
 *   0.8-black token is also *more* opaque than the purple wash it replaces,
 *   so the notes read better over a room full of spotlights, not worse.
 * - **The results panel is a DIALOG**, because that is what it is: the
 *   `PmdDialogFrame` chrome — `rgba(16, 24, 48, 0.97)` fill, the
 *   `--pmd-menu-border` 9-slice over a `#f8f8f8` fallback, an 8px radius,
 *   `14px 18px` of padding — copied value for value. Every one of those
 *   lengths is multiplied by `--ui-font-scale` here: the frame is SCREEN
 *   space (`zoom: --ui-magnification`) and this is DESIGN space, so a raw
 *   6px border would have drawn at a third of the dialog's weight. Font
 *   sizes were already multiplied for the same reason; chrome is not
 *   special, it was just never stated.
 * - **Gold is the accent**, `var(--pmd-gold)`, because it is the app's —
 *   the progress fill, the count-in ring and the payout all use it instead
 *   of a cyan-to-pink gradient that appears nowhere else in the game.
 *
 * One real bug fell out of the audit: the old results panel said
 * `border: 3px solid var(--pmd-menu-border, #6a5acd)`. `--pmd-menu-border` is
 * a border-IMAGE value (`url(…) 8`), and substituting it into the `border`
 * shorthand invalidates the whole declaration at computed-value time, so the
 * panel had a border only until the CDN asset finished loading and none
 * afterwards. Same trap the home editor's d-pad documents. The correct idiom
 * is the frame's: a `border` shorthand with a real fallback colour, and
 * `border-image` on its own line.
 *
 * ## Fitting the box, which is not always 1920x1080
 *
 * `--ui-box-w/h` is the design box, and it is sized to the CONTAINER rather
 * than pinned (`ui-scale.config.ts`). On a 16:9 screen it is 1920x1080 and
 * every length below lands on its authored value. On a portrait phone the
 * canvas is a **390x180 strip** with the touch deck under it, so the box is
 * ~900x415 — and the old fixed `640px` highway plus a fixed `996px` stage
 * drew a third of the game outside the canvas, where `base-ui-overlay`'s
 * `overflow: hidden` ate it. Measured 2026-09-20: the hit line, both
 * receptors rows and the whole results panel were simply not on screen.
 *
 * So every structural length is `min()`/`clamp()`ed against the box, and the
 * hit line is a FRACTION of the highway (0.206, the 132/640 the feel was
 * tuned at) rather than a constant, which keeps `notePercent`'s 79% landing
 * on it at any height. The two display numerals additionally cap at a
 * fraction of the box height — body text never does, because it is already
 * at the legibility floor and shrinking it is the one thing the floor exists
 * to prevent.
 *
 * ## The accessibility argument (WCAG 2.2 AA)
 *
 * - **1.4.1 Use of Colour.** A lane is identified by its fixed position, by
 *   the glyph drawn on its receptor AND on every note in it, and by its
 *   accessible name. Colour is a fourth, decorative channel; removing it
 *   entirely would lose nothing a player needs. The same rule holds for
 *   everything the second pass added: the combo tier carries a number
 *   (`×1.5`), not just a hue, and every tally row is labelled.
 * - **2.3.1 Three Flashes.** Nothing here blinks. The receptor's acknowledge
 *   is a 90ms fade on an element a fraction of a percent of the screen —
 *   nowhere near the "large area" a general flash needs — and the combo tier
 *   and the hit line breathe on ~1.2s cycles, under one flash a second.
 * - **2.3.3 Animation from Interactions (AAA, honoured anyway).** The notes
 *   themselves cannot stop moving — that IS the game — but every decorative
 *   motion (the receptor pulse, the judgement pop, the combo breath, the
 *   club's spotlight sweep and its RGB floor) goes still under
 *   `prefers-reduced-motion`.
 * - **4.1.3 Status Messages.** The live region announces the phase changes
 *   and the final result, NOT every judgement. At ~2.2 notes a second a
 *   per-note announcement would be a denial-of-service on a screen reader,
 *   and it would bury the one message that matters. The per-note readout is
 *   `aria-hidden` and visual.
 * - **2.1.2 No Keyboard Trap.** Escape always leaves, in every phase.
 * - **2.5.8 Target Size.** The receptors are the touch path (below), and
 *   they are `56px` design-space minimum — 24 real px at the magnification
 *   floor, which is where a phone sits. So is the Leave control (below).
 *
 * ## Leaving, which a phone could not do at all (owner, 2026-09-21)
 *
 * *"On mobile, I couldn't leave the rhythm game until it was over. I was
 * locked into it when I could leave on keyboard with escape or something."*
 * Exactly right, and the hint in the corner had been PROMISING a way out
 * (`Ⓑ to step off the floor`) that no code ever read. Three affordances now
 * reach one `RhythmService.quit()` — never a second exit, because a second
 * exit is a second payout rule:
 *
 * - **Escape**, which always worked, and now guards `event.repeat` so a held
 *   key cannot settle the run and dismiss its results in one gesture.
 * - **START / SELECT on a pad**, polled with the lanes in the gameplay input
 *   world (`quitHeldOnPad`). NOT Ⓑ, which the hint used to name and which
 *   every other screen in the app uses for back — in THIS game every face
 *   button is a lane and Ⓑ is the right one, so quitting on it would eject a
 *   player for playing an arrow. That argument, and the club's own precedent
 *   for it, are written out in `rhythm-input.ts`.
 * - **The Leave button in the topbar**, which is what the owner was actually
 *   missing: a phone's virtual pad is off in a corner (portrait: off the
 *   canvas entirely), so the only honest answer is a control on the game.
 *   It sits in the topbar rather than near the floor of the highway because
 *   the bottom of the highway is where the four lanes are tapped, and a quit
 *   button within a thumb of the receptors is a quit button you hit by
 *   accident at ~2.2 notes a second.
 *
 * ## The results panel takes the pad (owner playtest 2026-09-22)
 *
 * "How you danced" is a MENU — two buttons, Again and Leave — and it was the
 * one menu in the game a controller could not touch. `rhythm-input.ts` says
 * "`LibGamepadService` still owns the results panel's buttons, which are a
 * menu", and that was the assumption rather than the arrangement: the bridge
 * that turns a pad button into DOM focus is `DialogService`'s, and it drives
 * the top CDK pane or a panel that has said `claimInput`. This overlay is
 * neither — it is mounted inline by `base-ui-overlay.component.html` — so the
 * d-pad walked nothing, Ⓐ activated nothing and Ⓑ did nothing at all, and the
 * only way off the dance floor was a mouse.
 *
 * So while the panel is up it CLAIMS the input, exactly as the register's row
 * menu does (`PmdRowMenuComponent`), and gets the whole bridge for free: the
 * d-pad and the arrow keys rove between the two buttons, Ⓐ and Enter activate
 * the focused one, and Ⓑ leaves. Three notes on the edges of that:
 *
 * - **Again takes focus when the panel appears.** Something has to, or the
 *   first press of the walk is spent choosing where the walk starts, and Again
 *   is what a player who just danced is most likely to want.
 * - **Ⓑ is `close()`, not `quit()`.** By the time the panel exists the run has
 *   settled and been paid, and `quit()` on a settled run is deliberately inert
 *   (its double-fire guard — see `RhythmService.quit`). Ⓑ is the Leave button,
 *   so it does what the Leave button does.
 * - **The claim follows the ELEMENT, not the phase.** It is made when the
 *   panel renders and released when it goes, which covers the two ways it goes
 *   that are not a button press: Escape, and the club tearing itself down
 *   mid-panel (`abandon()`).
 *
 * Ⓑ costing nothing in the game itself is what makes this safe: every face
 * button is a lane WHILE A SONG IS RUNNING (`rhythm-input.ts`), and by the
 * results the loop has stopped polling them.
 *
 * ## Touch: the receptors ARE the buttons
 *
 * The virtual pad's face diamond already reaches the lanes — it writes a
 * synthetic `Gamepad` that `laneStateFromPad` reads like hardware — but on a
 * landscape phone that diamond is a ghost-faint cluster in the corner, and in
 * portrait it is below the canvas entirely. Asking a player to hit ▲ by
 * pressing a `Y` an inch away from it is not a rhythm game. So each receptor
 * takes `pointerdown` directly and plays its own lane. That is a fourth input
 * path alongside keyboard, pad and the deck — none of which changed — and it
 * is deliberately `pointerdown` rather than `click`, because a rhythm press
 * is judged on the frame it happens.
 *
 * ## Dancing with the party (doc 26 §10.6)
 *
 * In a party the run is shared (`RhythmSessionService`), and this overlay
 * only PRESENTS that: the session's rows and `RhythmService.syncStatus`, no
 * state of its own beyond what it has already announced. Nothing here pays,
 * persists or sends. Four pieces:
 *
 * - **The joining panel.** Finding the party's run, the clock and the track
 *   can take seconds, so a party start is a panel saying which step it is on,
 *   with Leave on it. A solo start keeps its one-line notice: it is a chart
 *   fetch, and a panel that flashes up for a beat is worse than none. When
 *   the browser refuses the music the panel grows a real "Start the music"
 *   button (any key still works too) and focuses it, because that is the one
 *   thing left to do.
 * - **The board.** A compact list of who is dancing: our row first and
 *   marked "You", everybody else in peer-id order (`orderPartyRows`), each
 *   with a status word, score, combo and — for anybody who came in after the
 *   top — where they came in, which is what makes a smaller score next to a
 *   bigger one make sense. It never reorders on a score, and a row that left
 *   keeps its place. On a wide box it is a column in the gutter beside the
 *   combo tower; on a narrow one it is a strip across the top of the stage
 *   that takes its height from the highway (the hit line is a percentage of
 *   the highway for exactly this reason), never from the receptors, the
 *   topbar's Leave or the results.
 * - **Music trouble.** A stalled or refused song mid-run puts a note over
 *   the upper lanes — judging is paused anyway — and a refused one gets the
 *   same "Start the music" button. That one is NOT focused: mid-song focus
 *   belongs to the player, and any key or a receptor tap retries.
 * - **The live region** says what changed, not what is: the joining step,
 *   music stalling and recovering, losing the room, an incompatible chart, a
 *   dancer arriving or leaving mid-song (several at once is one line). A
 *   score or a combo is never announced — the board is not a live region —
 *   and a dancer joining never moves focus.
 *
 * The lobby (doc 26 §10.6, ticket 7) is a fifth piece:
 * `RhythmLobbyPanelComponent`, in the `choose` and `lobby` phases, inside a
 * `.panel` wrapper that carries the claim. The overlay keeps the state and the
 * live region (`announceLobby`), plus a second, small polite region outside
 * the active block for the floor notice (`announceFloor`).
 *
 * The results' standings are a sixth: `RhythmStandingsComponent`, under the
 * payout of a shared run's results. The overlay builds its rows
 * (`standingRows`) and says the final placing once, in `announcePhase`.
 * Again reads `RhythmService.floorCompany`: with others on the floor it
 * reopens the lobby, and alone it restarts the song.
 *
 * The pad: the joining, error and lobby panels CLAIM it the way the results
 * panel does (below), with `guardConfirm` because they appear under the press
 * that started the run. The in-song "Start the music" is not claimed — mid-song
 * every face button is a lane and Ⓑ is a lane too — and a pad press is not a
 * gesture a browser accepts for audio anyway.
 */
@Component({
    selector: 'app-rhythm-overlay',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(document:keydown)': 'onKeyDown($event)',
    },
    imports: [LibGameButtonDirective, 
        AutoScrollOverflowDirective,
        RhythmLobbyPanelComponent,
        RhythmPartyPanelComponent,
        RhythmPeerLanesComponent,
        RhythmResultTallyComponent,
        RhythmStandingsComponent,
    ],
    template: `
        @if (rhythm.active()) {
            <div
                class="rhythm"
                [class.reduced]="reducedMotion"
                role="group"
                [attr.aria-label]="t('story.rhythm.ui.title')"
            >
                <!-- Announced: phase changes and the result. Never per-note. -->
                <p class="sr-only" role="status" aria-live="polite">{{ announcement() }}</p>

                @if (rhythm.phase() === 'loading') {
                    @if (rhythm.syncStatus().kind === 'off') {
                        <!-- A solo run's chart fetch: a beat long, and Escape
                             leaves it. No panel to flash up and away. -->
                        <p class="notice">{{ t('story.rhythm.ui.loading') }}</p>
                    } @else {
                        <!-- Entering the party's run can take seconds (finding
                             it, the clock, the track), so it says which, and
                             it has a way out that needs no keyboard. -->
                        <div class="panel joining" #claimPanel>
                            <p class="notice flat">{{ t(loadingKey()) }}</p>
                            <div class="controls">
                                @if (rhythm.syncStatus().kind === 'blocked') {
                                    <!-- The browser refused the music: only a
                                         local gesture may start it, and this
                                         button (or any key) is one. -->
                                    <button
                                        type="button"
                                        libGameBtn class="action"
                                        #claimFocus
                                        (click)="rhythm.retryAudio()"
                                    >
                                        {{ t('story.rhythm.sync.startMusic') }}
                                    </button>
                                }
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="action"
                                    (click)="rhythm.close()"
                                >
                                    {{ t('story.rhythm.ui.leave') }}
                                </button>
                            </div>
                        </div>
                        <!-- The dance party (see "Dancing with the party"
                             in the class doc), here or in the stage and
                             never both: the two phases never overlap. -->
                        @if (partyRows().length > 0) {
                            <app-rhythm-party-panel
                                placement="joining"
                                [rows]="partyRows()"
                                [note]="partyNote()"
                            />
                        }
                    }
                }

                @if (lobbyView(); as view) {
                    <!-- The star's choices and the lobby (doc 26 §10.6). The
                         wrapper wears the dialog chrome and is the claim's
                         element (guardConfirm: it opens under the press that
                         asked for it); the rest is the lobby panel's. -->
                    <div class="panel" #claimPanel>
                        <app-rhythm-lobby-panel [view]="view" (act)="lobbyAct($event)" />
                    </div>
                }

                @if (rhythm.phase() === 'error') {
                    <div class="panel" #claimPanel>
                        <h2 class="title">{{ t('story.rhythm.ui.title') }}</h2>
                        <p class="notice flat">{{ rhythm.message() || t('story.rhythm.ui.chartFailed') }}</p>
                        <div class="controls">
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action"
                                #claimFocus
                                (click)="rhythm.close()"
                            >
                                {{ t('story.rhythm.ui.leave') }}
                            </button>
                        </div>
                    </div>
                }

                @if (rhythm.running()) {
                    <!-- No aria-hidden on the header itself any more: the
                         Leave control lives in it, and a focusable button
                         inside an aria-hidden subtree is a control screen
                         readers cannot name but a keyboard can still reach.
                         The three decorative readouts carry their own. -->
                    <header class="topbar">
                        <p class="song" appAutoScrollLine aria-hidden="true">{{ songName() }}</p>
                        <div
                            class="progress"
                            aria-hidden="true"
                            [attr.title]="t('story.rhythm.ui.songProgress')"
                        >
                            <div class="progress-fill" [style.width.%]="progressPct()"></div>
                        </div>
                        <div class="topbar-end">
                            <p class="clock" appAutoScrollLine aria-hidden="true">
                                {{ t('story.rhythm.ui.timeLeft', { sec: secondsLeft() }) }}
                            </p>
                            <!-- The way out that needs no keyboard and no pad
                                 (2.1.1 / 2.5.8) — see the class doc. A real
                                 button, so Enter and Space work for free, and
                                 a click rather than a pointerdown because
                                 unlike a lane this is not judged on a frame. -->
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action leave"
                                (click)="leaveRun()"
                            >
                                {{ t('story.rhythm.ui.leave') }}
                            </button>
                        </div>
                    </header>

                    <div class="stage">
                        @if (showPartyInRun()) {
                            <!-- The board and the others' preview lanes:
                                 side by side in one strip on a narrow box,
                                 one gutter each on a wide one. -->
                            <div class="stage-top">
                                <app-rhythm-party-panel
                                    placement="stage"
                                    [rows]="partyRows()"
                                    [note]="partyNote()"
                                />
                                <app-rhythm-peer-lanes
                                    [rows]="boardRows()"
                                    [hits]="rhythm.peerHits()"
                                    [notes]="rhythm.chart()?.notes ?? []"
                                    [songMs]="rhythm.songMs()"
                                    [reduced]="reducedMotion"
                                    [partyMate]="rhythm.isPartyMate"
                                />
                            </div>
                        }
                        <div class="stage-row">
                            <aside
                                class="side combo-tower"
                                [attr.data-tier]="comboTier()"
                                aria-hidden="true"
                            >
                                <p class="combo-num">{{ snapshot()?.combo ?? 0 }}</p>
                                <p class="side-label">{{ t('story.rhythm.ui.comboWord') }}</p>
                                <p class="mult">
                                    {{ t('story.rhythm.ui.multiplier', { mult: multiplier() }) }}
                                </p>
                            </aside>

                            <div class="highway">
                                <!-- The receptors come FIRST so a note paints over
                                     them: the ring is a frame the note lands in,
                                     and a note washed out at the one moment it is
                                     being judged is the opposite of the point.
                                     They are also the touch path — see the class
                                     doc — which is why they are real buttons with
                                     real names rather than decoration. -->
                                <!-- No role or label of its own: the four
                                     buttons inside carry their own names, and a
                                     second group named "The Stadium" inside the
                                     one already named that says nothing. -->
                                <div class="receptors">
                                    @for (lane of lanes; track lane) {
                                        <button
                                            type="button"
                                            class="receptor"
                                            [attr.data-lane]="lane"
                                            [class.lit]="isLit(lane)"
                                            [attr.aria-label]="t(laneName(lane))"
                                            (pointerdown)="tap($event, lane)"
                                            (keydown.enter)="tap($event, lane)"
                                            (keydown.space)="tap($event, lane)"
                                        >
                                            <span aria-hidden="true">{{ glyph(lane) }}</span>
                                        </button>
                                    }
                                </div>
                                <!-- One line across all four lanes: "now" is a
                                     single horizontal, not four borders. -->
                                <div class="hitline" aria-hidden="true"></div>

                                @for (lane of lanes; track lane) {
                                    <div class="lane" [attr.data-lane]="lane" aria-hidden="true">
                                        @for (note of notesIn(lane); track note.index) {
                                            <span
                                                class="note"
                                                [style.top.%]="notePercent(note.progress)"
                                                [style.transform]="noteTransform(note.progress)"
                                                [style.opacity]="0.6 + 0.4 * note.strength"
                                                >{{ glyph(lane) }}</span
                                            >
                                        }
                                    </div>
                                }

                                @for (flash of judgement(); track flash.id) {
                                    <p
                                        class="judgement"
                                        [attr.data-judgement]="flash.judgement"
                                        aria-hidden="true"
                                    >
                                        <span class="judgement-word">{{ flash.text }}</span>
                                        @if (flash.timing) {
                                            <span class="timing">{{ t(flash.timing) }}</span>
                                        }
                                    </p>
                                }

                                @if (rhythm.phase() === 'leadIn' && !musicTrouble()) {
                                    <div class="countdown" aria-hidden="true">
                                        <span class="countdown-num">{{ countdown() }}</span>
                                        <span class="countdown-word">{{
                                            t('story.rhythm.ui.getReady')
                                        }}</span>
                                    </div>
                                }

                                <!-- The shared music stopped (stalled) or was never
                                     allowed to start (blocked). Judging is paused
                                     either way, so covering the upper lanes costs
                                     nothing; the receptors stay clear, and tapping
                                     one is itself a gesture that retries. Not
                                     focused when it appears: mid-song a keyboard
                                     player's focus is theirs, and any key retries. -->
                                @if (musicTrouble(); as trouble) {
                                    <div class="sync-overlay" [attr.data-trouble]="trouble">
                                        <p class="sync-text">
                                            {{
                                                t(
                                                    trouble === 'blocked'
                                                        ? 'story.rhythm.ui.tapToPlay'
                                                        : 'story.rhythm.sync.stalled'
                                                )
                                            }}
                                        </p>
                                        @if (trouble === 'blocked') {
                                            <button
                                                type="button"
                                                libGameBtn class="action"
                                                (click)="rhythm.retryAudio()"
                                            >
                                                {{ t('story.rhythm.sync.startMusic') }}
                                            </button>
                                        }
                                    </div>
                                }
                            </div>

                            <aside class="side scorebox" aria-hidden="true">
                                <p class="score-num">{{ snapshot()?.score ?? 0 }}</p>
                                <p class="side-label">{{ t('story.rhythm.ui.finalScore') }}</p>
                                <p class="mult">{{ hitCount() }}/{{ accountable() }}</p>
                            </aside>
                        </div>
                    </div>

                    <!-- The lane legend: the glyph-to-name mapping, drawn
                         where a player can check it without leaving the song. -->
                    <ul class="legend" aria-hidden="true">
                        @for (lane of lanes; track lane) {
                            <li [attr.data-lane]="lane">
                                <span class="legend-glyph">{{ glyph(lane) }}</span>
                                {{ t(laneName(lane)) }}
                            </li>
                        }
                    </ul>

                    <p class="hint" aria-hidden="true">
                        {{
                            t('story.rhythm.ui.hint', {
                                keys: inputDevice.choose(
                                    t('story.rhythm.ui.keys'),
                                    t('story.rhythm.ui.pad'),
                                    t('story.rhythm.ui.touch')
                                ),
                                leave: inputDevice.choose(
                                    'Esc',
                                    padGlyph(PAD.START),
                                    t('story.rhythm.ui.leave')
                                )
                            })
                        }}
                    </p>
                }

                @if (rhythm.phase() === 'results' && result(); as run) {
                    <!-- #claimPanel is what claims the pad and the arrow
                         keys while this is up (see the class doc): the claim
                         is scoped to an ELEMENT, and this is the element. -->
                    <div class="panel results" #claimPanel>
                        <h2 class="title">{{ t('story.rhythm.ui.results') }}</h2>

                        @if (resultNote(); as note) {
                            <p class="notice flat result-note">{{ t(note) }}</p>
                        }

                        <div class="verdict">
                            <p class="grade" [attr.data-grade]="run.grade">
                                <span class="grade-letter">{{ t(grade(run.grade)) }}</span>
                                <span class="grade-label">{{ t('story.rhythm.ui.rank') }}</span>
                            </p>
                            <div class="accuracy-box">
                                <p class="accuracy">
                                    {{ t('story.rhythm.ui.accuracy', { pct: pct(run.accuracy) }) }}
                                </p>
                                <div class="bar">
                                    <div
                                        class="bar-fill"
                                        [style.width.%]="pct(run.accuracy)"
                                    ></div>
                                </div>
                                <p class="notes-hit">
                                    {{ t('story.rhythm.ui.notesHit') }}
                                    {{ run.tally.perfect + run.tally.great + run.tally.good }}/{{
                                        run.noteCount
                                    }}
                                </p>
                            </div>
                        </div>

                        <app-rhythm-result-tally [run]="run" />

                        @if (run.fullCombo) {
                            <p class="full-combo">{{ t('story.rhythm.ui.fullCombo') }}</p>
                        }

                        <p class="payout">
                            <span class="payout-label">{{ t('story.rhythm.ui.payoutLabel') }}</span>
                            <span class="payout-value">{{
                                t('story.rhythm.ui.payout', { money: run.money })
                            }}</span>
                        </p>

                        <!-- A shared run's standings, live until every final
                             row is in. Nothing in it takes focus. -->
                        @if (standings().length > 0) {
                            <app-rhythm-standings [rows]="standings()" />
                        }

                        <div class="controls">
                            <!-- The walk's starting point, focused as the
                                 panel renders — a pad or a keyboard lands on
                                 Again and reaches Leave in one press. -->
                            <button
                                type="button"
                                libGameBtn class="action"
                                #claimFocus
                                (click)="again()"
                            >
                                {{ t('story.rhythm.ui.again') }}
                            </button>
                            <button type="button" libGameBtn variant="secondary" class="action" (click)="rhythm.close()">
                                {{ t('story.rhythm.ui.leave') }}
                            </button>
                        </div>
                    </div>
                }
            </div>
        }
        <!-- A lobby somebody else opened, said while we are on the floor:
             the canvas nameplate that shows it is invisible to a screen
             reader. Outside the block above, so it exists before it speaks. -->
        <p class="sr-only floor-notice" role="status" aria-live="polite">{{ floorNotice() }}</p>
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: none;
            }
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip-path: inset(50%);
                white-space: nowrap;
            }

            /* Design space: .overlay-wrapper's transform already applies
               --ui-scale, so a raw px value IS the scaled one, and anything
               copied from a SCREEN-space surface (the dialog frame's chrome
               below) multiplies by --ui-font-scale to reach the same weight.
               Never vh/vw in here — measure --ui-box-w/h instead. */
            .rhythm {
                /* --rh-bw/--rh-bh are the design box (--ui-box-w/h, the pair
                   ui-scale.config.ts publishes), spelled once here because
                   almost every length below fits itself against them. */
                --rh-bw: var(--ui-box-w, 1920px);
                --rh-bh: var(--ui-box-h, 1080px);
                /* Structure, all fitted to the design box: on 16:9 these are
                   exactly the authored 616x640 stage the feel was tuned at,
                   and on a portrait phone's ~900x415 box they shrink instead
                   of drawing outside the canvas. */
                --rh-highway-w: min(616px, calc(var(--rh-bw) * 0.52));
                /* 250px is what the chrome around it measures (36 padding +
                   68 topbar — 56 for the Leave control's 2.5.8 target plus its
                   padding — + 57 legend + 40 hint + three 10px gaps), so the
                   highway takes the rest and the column never overflows the
                   box. Above ~890px of box the 640px authored height wins. */
                --rh-highway-h: clamp(150px, calc(var(--rh-bh) - 250px), 640px);
                --rh-side-w: clamp(104px, calc(var(--rh-bw) * 0.09), 172px);
                /* The hit line as a FRACTION of the highway (132/640), so
                   notePercent()'s 79% keeps landing on it at any height. A
                   percentage rather than a fraction of --rh-highway-h since
                   the dance party's strip (below) can take height from the
                   highway: every use is an offset inside .highway, whose
                   ACTUAL height this then follows. */
                --rh-hit-from-bottom: 20.6%;
                --rh-receptor-h: clamp(56px, calc(var(--rh-highway-h) * 0.104), 66px);
                /* The results ring, a var so the portrait strip can shrink it. */
                --rh-ring: clamp(84px, calc(var(--rh-bh) * 0.126), 136px);

                /* The one panel language, from styles.scss. */
                --rh-panel-bg: var(--hud-panel-bg, rgba(0, 0, 0, 0.8));
                --rh-panel-border: var(--hud-panel-border, 2px solid rgba(255, 255, 255, 0.28));
                --rh-radius: 4px;
                /* #dfe4f2 on this panel over the worst case behind it (a
                   white spotlight) is 9.4:1 — 1.4.3 with room to spare. */
                --rh-ink-dim: #dfe4f2;

                position: absolute;
                inset: 0;
                /* The design box as a query container — the home editor's
                   idiom (its pmd-editor-box): inside the overlay's transform
                   only a container query can ask how wide the box is. The
                   dance party reads it to choose a side column or a strip. */
                container: rh-box / inline-size;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: flex-start;
                gap: 10px;
                padding: 18px 16px;
                /* The game's own type, which is the whole of why this used to
                   read as somebody else's UI: with no font-family declared it
                   rendered in the browser's default serif. */
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: #fff;
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
                text-shadow: var(--hud-text-shadow, 1px 1px 0 rgba(0, 0, 0, 0.85));
                /* Lighter than the first pass on purpose: every surface
                   carries its own panel now, so the room stays visible. */
                background: radial-gradient(
                    ellipse at 50% 46%,
                    rgba(0, 0, 0, 0.24) 0%,
                    rgba(0, 0, 0, 0.72) 78%
                );
            }

            /* ---------------------------------------------------- top bar */
            .topbar {
                display: grid;
                /* minmax(0, …), not a bare 1fr: an "auto" minimum would let
                   the song title's or the Leave control's min-content push
                   the bar wider than its own box on a narrow phone. */
                grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
                align-items: center;
                gap: 20px;
                width: min(1420px, 100%);
                margin: 0;
                padding: 6px 14px;
                background: var(--rh-panel-bg);
                border: var(--rh-panel-border);
                border-radius: var(--rh-radius);
            }
            .song {
                margin: 0;
                color: var(--pmd-gold, #ffd76a);
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 0.95;
                text-align: left;
                /* One line, always: a two-line title pushes the progress bar
                   out of the middle of a three-column grid, and the bar being
                   centred is what makes it readable at a glance. Not
                   ellipsed, though — a long song title pans instead
                   (appAutoScrollLine, which owns the overflow). */
                white-space: nowrap;
            }
            /* The right-hand 1fr cell, holding the clock AND the Leave
               control. Inside the cell rather than a fourth grid column on
               purpose: the columns are 1fr auto 1fr, and that symmetry is
               what keeps the progress bar in the middle of the bar. */
            .topbar-end {
                display: flex;
                align-items: center;
                justify-content: flex-end;
                gap: 10px;
                min-width: 0;
            }
            .clock {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 0.95;
                text-align: right;
                font-variant-numeric: tabular-nums;
                /* The clock yields, the button never does: on a portrait
                   phone's ~900px design box this cell is ~334px and the two
                   together only just fit. Yielding must not mean losing the
                   digits, so it pans (appAutoScrollLine, which owns the
                   overflow) instead of ellipsing. */
                min-width: 0;
                white-space: nowrap;
            }
            /* The in-play way out. The shared "action" class below gives it
               the results panel's 2.5.8 target (56 design px square, 24 real
               px at the magnification floor) and the app's button chrome;
               this adds only what the topbar needs. */
            .leave {
                flex: 0 0 auto;
                white-space: nowrap;
                /* :host is pointer-events: none — every control on this
                   overlay opts itself back in, the receptors included. */
                pointer-events: auto;
                touch-action: manipulation;
            }
            .progress {
                width: min(340px, calc(var(--rh-bw) * 0.24));
                height: calc(8px * var(--ui-font-scale, 1));
                border: var(--rh-panel-border);
                border-radius: 2px;
                background: rgba(255, 255, 255, 0.15);
                overflow: hidden;
            }
            .progress-fill {
                height: 100%;
                /* Gold, the app's accent, rather than a gradient that appears
                   nowhere else. 8.6:1 against the track it sits in (1.4.11). */
                background: var(--pmd-gold, #ffd76a);
                /* No transition: the width IS the clock, and easing it would
                   make the bar lie about where the song is. */
            }

            /* ------------------------------------------------- the columns */
            /* The stage is the highway's height and holds two things: the
               dance party's strip (narrow boxes only, and only in a party)
               and the row of towers + highway, which takes whatever height
               the strip leaves. With no strip the row IS the stage, so a solo
               run lays out exactly as it did. */
            .stage {
                position: relative;
                display: flex;
                flex-direction: column;
                gap: 6px;
                height: var(--rh-highway-h);
                max-width: 100%;
            }
            /* The party's strip on a narrow box: the board and the
               others' preview lanes side by side, so a party costs the
               highway ONE strip's height, capped here (the highway keeps
               the larger share; past this the board scrolls). Width 0 +
               min-width 100% keeps a long row of names from widening the
               stage. On a wide box each child is a gutter column of its
               own, so the row is no box at all and costs nothing. */
            .stage-top {
                flex: 0 1 auto;
                display: flex;
                gap: 6px;
                width: 0;
                min-width: 100%;
                min-height: 0;
                max-height: 42%;
            }
            @container rh-box (min-width: 1560px) {
                .stage-top {
                    display: contents;
                }
            }
            .stage-row {
                flex: 1 1 auto;
                min-height: 0;
                display: flex;
                align-items: stretch;
                justify-content: center;
                gap: 18px;
            }
            .side {
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                width: var(--rh-side-w);
                padding: 12px 8px;
                background: var(--rh-panel-bg);
                border: var(--rh-panel-border);
                border-radius: var(--rh-radius);
                text-align: center;
            }
            .side p {
                margin: 0;
            }
            .side-label {
                color: var(--rh-ink-dim);
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1;
                letter-spacing: 0.04em;
            }
            /* The two display numerals, and the only text on the overlay that
               caps against the box: body text is already at the legibility
               floor, but a 138 design-px numeral in a 415-tall box is most of
               a phone's highway. */
            .combo-num,
            .score-num {
                font-size: min(
                    calc(46px * var(--ui-font-scale, 1)),
                    calc(var(--rh-bh) * 0.128)
                );
                /* The game font's box is 0.625 of its em (UI_FONT_LINE_HEIGHT),
                   so line-height 1 is half a line of dead space under every
                   number on this panel — doc 26 §10.5. */
                line-height: 0.8;
                font-variant-numeric: tabular-nums;
            }
            .score-num {
                font-size: min(
                    calc(34px * var(--ui-font-scale, 1)),
                    calc(var(--rh-bh) * 0.095)
                );
            }
            .mult {
                margin-top: 6px;
                padding: 2px 8px;
                border-radius: 2px;
                border: 2px solid currentColor;
                color: var(--rh-ink-dim);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.1;
                font-variant-numeric: tabular-nums;
            }
            /* The tier is carried by the NUMBER next to it (×1.25, ×1.5 …);
               the colour and the swell are the decoration on top. One
               property per rung, read by the tower's border and its numeral
               — tier 0 falls back to the shared HUD border colour. */
            .combo-tower[data-tier='1'] {
                --rh-tier: #7fe0ff;
            }
            .combo-tower[data-tier='2'] {
                --rh-tier: #9dffb0;
            }
            .combo-tower[data-tier='3'] {
                --rh-tier: var(--pmd-gold, #ffd76a);
            }
            .combo-tower[data-tier='4'] {
                --rh-tier: #ff9de2;
            }
            .combo-tower {
                border-color: var(--rh-tier, rgba(255, 255, 255, 0.28));
            }
            .combo-num {
                color: var(--rh-tier, #fff);
            }
            /* One breath per 1.2s — under a flash a second, and an opacity
               swell rather than an on/off blink (2.3.1). */
            .combo-tower[data-tier='3'] .combo-num,
            .combo-tower[data-tier='4'] .combo-num {
                animation: combo-breath 1200ms ease-in-out infinite;
            }
            @keyframes combo-breath {
                0%,
                100% {
                    text-shadow: var(--hud-text-shadow, 1px 1px 0 rgba(0, 0, 0, 0.85));
                }
                50% {
                    text-shadow:
                        var(--hud-text-shadow, 1px 1px 0 rgba(0, 0, 0, 0.85)),
                        0 0 22px currentColor;
                }
            }

            /* ------------------------------------------------- the highway */
            .highway {
                position: relative;
                display: flex;
                gap: 8px;
                width: var(--rh-highway-w);
                /* The row's height (stretched), which is --rh-highway-h less
                   the party strip when there is one. */
                padding: 8px;
                box-sizing: border-box;
                /* The one surface that takes a second coat over the shared
                   token, and the one place where function beats matching: a
                   HUD panel is a label you glance at, this is a thing you
                   READ AT SPEED over six moving spotlights. The token is
                   still underneath it — the extra layer only deepens it to
                   ~0.9, it does not invent a different colour. */
                background:
                    linear-gradient(180deg, rgba(0, 0, 0, 0.35) 0%, rgba(0, 0, 0, 0.62) 100%),
                    var(--rh-panel-bg);
                border: var(--rh-panel-border);
                border-radius: var(--rh-radius);
                overflow: hidden;
            }
            .lane {
                position: relative;
                flex: 1 1 0;
                border-radius: 2px;
                /* The wash is the one piece of decoration the highway keeps:
                   it says which way the notes fall. */
                background: linear-gradient(
                    180deg,
                    rgba(255, 255, 255, 0.02) 0%,
                    rgba(255, 255, 255, 0.06) 70%,
                    rgba(255, 255, 255, 0.12) 100%
                );
                box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14);
            }
            .hitline {
                position: absolute;
                left: 8px;
                right: 8px;
                bottom: var(--rh-hit-from-bottom);
                height: 4px;
                background: #fff;
                box-shadow: 0 0 14px rgba(255, 255, 255, 0.65);
                pointer-events: none;
            }
            .receptors {
                position: absolute;
                left: 8px;
                right: 8px;
                bottom: calc(var(--rh-hit-from-bottom) - var(--rh-receptor-h) / 2);
                display: flex;
                gap: 8px;
            }
            .receptor {
                flex: 1 1 0;
                /* 56 design px is 24 real px at the magnification floor,
                   which is 2.5.8's minimum on the device that needs it. */
                min-width: 56px;
                min-height: 56px;
                height: var(--rh-receptor-h);
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 0;
                border: 3px solid currentColor;
                border-radius: var(--rh-radius);
                /* Transparent, not filled: the note paints over the ring and
                   must stay readable at the moment it is judged. */
                background: rgba(0, 0, 0, 0.45);
                font: inherit;
                font-size: calc(30px * var(--ui-font-scale, 1));
                line-height: 0.7;
                opacity: 0.55;
                transition: opacity 90ms linear;
                /* The touch path. Nothing else in the overlay takes a
                   pointer while a song is running. */
                pointer-events: auto;
                touch-action: manipulation;
                cursor: pointer;
            }
            .receptor.lit {
                opacity: 1;
                background: rgba(255, 255, 255, 0.16);
                box-shadow: 0 0 18px currentColor;
            }
            .note {
                position: absolute;
                left: 50%;
                width: 84%;
                display: block;
                padding: 4px 0;
                border-radius: var(--rh-radius);
                background: rgba(0, 0, 0, 0.86);
                border: 3px solid currentColor;
                text-align: center;
                font-size: calc(30px * var(--ui-font-scale, 1));
                line-height: 1.05;
                will-change: top, transform;
            }
            /* Colour is the FOURTH channel — position, glyph and name come
               first. Deleting these four declarations loses nothing a player
               needs. One property per lane, set on whatever carries the
               data-lane and read by the note, the receptor and the legend
               glyph inside it. */
            [data-lane='left'] {
                --rh-lane: #7fe0ff;
            }
            [data-lane='down'] {
                --rh-lane: var(--pmd-gold, #ffd76a);
            }
            [data-lane='up'] {
                --rh-lane: #ff9de2;
            }
            [data-lane='right'] {
                --rh-lane: #9dffb0;
            }
            .note,
            .receptor,
            .legend-glyph {
                color: var(--rh-lane, #fff);
            }

            /* --------------------------------------------- the judgement */
            .judgement {
                position: absolute;
                left: 0;
                right: 0;
                bottom: calc(var(--rh-hit-from-bottom) + var(--rh-receptor-h));
                margin: 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 2px;
                color: #fff;
                text-shadow:
                    2px 2px 0 #000,
                    0 0 18px rgba(0, 0, 0, 0.9);
                pointer-events: none;
                animation: judge-pop 480ms ease-out forwards;
            }
            .judgement-word {
                font-size: calc(26px * var(--ui-font-scale, 1));
                line-height: 0.9;
            }
            .timing {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.1;
                color: var(--rh-ink-dim);
                letter-spacing: 0.08em;
            }
            /* Size and colour both track how good it was — and the WORD is
               already the information, so neither is load-bearing. */
            .judgement[data-judgement='perfect'] .judgement-word {
                color: #ffe9a8;
                font-size: calc(31px * var(--ui-font-scale, 1));
            }
            .judgement[data-judgement='great'] .judgement-word {
                color: #9dffb0;
            }
            .judgement[data-judgement='good'] .judgement-word {
                color: #7fe0ff;
            }
            .judgement[data-judgement='miss'] .judgement-word {
                color: #ff8f8f;
            }
            @keyframes judge-pop {
                0% {
                    transform: translateY(10px) scale(0.82);
                    opacity: 0;
                }
                22% {
                    transform: translateY(0) scale(1.08);
                    opacity: 1;
                }
                55% {
                    transform: translateY(0) scale(1);
                    opacity: 1;
                }
                100% {
                    transform: translateY(-14px) scale(1);
                    opacity: 0;
                }
            }

            /* ---------------------------------------------- the count-in */
            .countdown {
                position: absolute;
                inset: 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 8px;
                background: rgba(0, 0, 0, 0.55);
                pointer-events: none;
            }
            .countdown-num {
                width: clamp(84px, calc(var(--rh-bh) * 0.14), 150px);
                height: clamp(84px, calc(var(--rh-bh) * 0.14), 150px);
                display: flex;
                align-items: center;
                justify-content: center;
                border: 5px solid var(--pmd-gold, #ffd76a);
                border-radius: 50%;
                color: var(--pmd-gold, #ffd76a);
                font-size: min(
                    calc(54px * var(--ui-font-scale, 1)),
                    calc(var(--rh-bh) * 0.15)
                );
                line-height: 0.7;
                font-variant-numeric: tabular-nums;
            }
            .countdown-word {
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            /* ------------------------------------------------ the footer */
            .legend {
                display: flex;
                flex-wrap: wrap;
                justify-content: center;
                gap: 4px 20px;
                margin: 0;
                padding: 5px 14px;
                max-width: 100%;
                list-style: none;
                background: var(--rh-panel-bg);
                border: var(--rh-panel-border);
                border-radius: var(--rh-radius);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
            .legend-glyph {
                margin-right: 6px;
            }
            .hint {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.2;
                text-align: center;
                opacity: 0.85;
            }
            .notice {
                margin: 0;
                padding: 8px 14px;
                background: var(--rh-panel-bg);
                border: var(--rh-panel-border);
                border-radius: var(--rh-radius);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }
            /* Inside a panel the chrome is already there. */
            .notice.flat {
                padding: 0 0 10px;
                background: none;
                border: 0;
            }
            .result-note {
                color: var(--pmd-warn);
            }

            /* --------------------------------------------- music trouble */
            /* Over the upper lanes, never the receptors: those stay tappable
               (a tap is the gesture a blocked start waits for). */
            .sync-overlay {
                position: absolute;
                left: 8px;
                right: 8px;
                top: 10%;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 10px;
                padding: 10px 12px;
                background: var(--rh-panel-bg);
                border: var(--rh-panel-border);
                border-radius: var(--rh-radius);
                text-align: center;
                pointer-events: none;
            }
            .sync-text {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }
            .sync-overlay .action {
                pointer-events: auto;
                touch-action: manipulation;
            }

            /* The dance party's styles are RhythmPartyPanelComponent's, and
               the preview lanes' are RhythmPeerLanesComponent's. */

            /* ------------------------------------------------ the panels */
            /* PmdDialogFrame's chrome, value for value — see the class doc
               for why every length is multiplied by --ui-font-scale, and why
               border-image gets its own declaration. */
            .panel {
                pointer-events: auto;
                box-sizing: border-box;
                margin-top: min(34px, calc(var(--rh-bh) * 0.03));
                /* Each length caps against the box for the same reason the
                   display numerals do: 42+42px of padding inside a 415px
                   portrait box is a quarter of the panel spent on air. On
                   16:9 the first term always wins, so desktop is the dialog
                   frame's exact 14/18/6/8 x the font scale. */
                padding: min(calc(14px * var(--ui-font-scale, 1)), calc(var(--rh-bh) * 0.039))
                    min(calc(18px * var(--ui-font-scale, 1)), calc(var(--rh-bw) * 0.028));
                width: min(660px, calc(var(--rh-bw) * 0.92));
                max-height: calc(var(--rh-bh) - 60px);
                overflow-y: auto;
                overscroll-behavior: contain;
                touch-action: pan-y;
                border: min(calc(6px * var(--ui-font-scale, 1)), calc(var(--rh-bh) * 0.017))
                    solid #f8f8f8;
                border-image: var(--pmd-menu-border);
                border-radius: min(
                    calc(8px * var(--ui-font-scale, 1)),
                    calc(var(--rh-bh) * 0.023)
                );
                background: var(--pmd-dialog-frame-bg, rgba(16, 24, 48, 0.97));
                text-align: center;
            }
            .title {
                margin: 0 0 10px;
                font-size: calc(18px * var(--ui-font-scale, 1));
                font-weight: normal;
                /* The dialog heading's own line box (UI_FONT_LINE_HEIGHT). */
                line-height: 0.625;
            }
            .verdict {
                display: flex;
                align-items: center;
                gap: 18px;
                margin-bottom: 12px;
            }
            .grade {
                flex: 0 0 auto;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 0;
                width: var(--rh-ring);
                height: var(--rh-ring);
                margin: 0;
                border: 5px solid var(--pmd-gold, #ffd76a);
                border-radius: 50%;
                color: var(--pmd-gold, #ffd76a);
                background: rgba(255, 215, 106, 0.08);
            }
            .grade-letter {
                font-size: min(
                    calc(44px * var(--ui-font-scale, 1)),
                    calc(var(--rh-bh) * 0.082)
                );
                /* 0.625 is the font's own box, so a 132px declaration draws
                   an 82px letter; at line-height 1 the dead space under it
                   pushed "Rank" out of the ring (doc 26 §10.5). */
                line-height: 0.62;
            }
            .grade-label {
                color: var(--rh-ink-dim);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1;
                letter-spacing: 0.1em;
            }
            /* A D is not gold. The LETTER is the grade; this is trim. */
            .grade[data-grade='c'],
            .grade[data-grade='d'] {
                border-color: #b5bdd4;
                color: #dfe4f2;
                background: rgba(223, 228, 242, 0.06);
            }
            .accuracy-box {
                flex: 1 1 auto;
                min-width: 0;
                text-align: left;
            }
            .accuracy {
                margin: 0 0 6px;
                font-size: calc(15px * var(--ui-font-scale, 1));
                line-height: 1;
            }
            .bar {
                height: calc(8px * var(--ui-font-scale, 1));
                border: var(--rh-panel-border);
                border-radius: 2px;
                background: rgba(255, 255, 255, 0.15);
                overflow: hidden;
            }
            .bar-fill {
                height: 100%;
                background: var(--pmd-gold, #ffd76a);
            }
            .notes-hit {
                margin: 6px 0 0;
                color: var(--rh-ink-dim);
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
            /* The tally's styles are RhythmResultTallyComponent's. */
            .full-combo {
                margin: 0 0 10px;
                padding: 5px 0;
                border-radius: 2px;
                background: rgba(255, 157, 226, 0.16);
                color: #ff9de2;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
            .payout {
                display: flex;
                align-items: baseline;
                justify-content: space-between;
                gap: 16px;
                margin: 0;
                padding: 8px 12px;
                border: 2px solid var(--pmd-gold, #ffd76a);
                border-radius: 2px;
                background: rgba(255, 215, 106, 0.1);
            }
            .payout-label {
                color: var(--rh-ink-dim);
                font-size: calc(11px * var(--ui-font-scale, 1));
                letter-spacing: 0.08em;
            }
            .payout-value {
                color: var(--pmd-gold, #ffd76a);
                font-size: calc(17px * var(--ui-font-scale, 1));
                line-height: 1.1;
            }
            .controls {
                display: flex;
                gap: 12px;
                justify-content: center;
                margin-top: 12px;
            }
            /* Fishing's idiom: 56 design px is a 24px target at the floor. */
            .action {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
                padding: 8px 16px;
                min-width: 56px;
                min-height: 56px;
            }

            /* ------------------------------------------ the portrait strip */
            /* The one device-class branch, and it is the same query
               phaser-game.component.scss and touch-controls already use:
               under it the canvas is NOT the screen, it is a ~390x180 strip
               pinned to the top with the control deck below, so the design
               box is ~900x415 and every design px is worth 0.43 real ones.
               A media query on the real viewport is the only thing that can
               see that: --ui-box-h cannot distinguish "short box" from
               "small screen", and the two want opposite answers.

               What it buys: the highway roughly doubles, because the legend
               and the hint together are 107 design px of a 415px box. Losing
               them costs nothing a player needs — 1.4.1 is carried by the
               lane's POSITION, by the glyph on its receptor and on every
               note in it, and by the receptor's accessible name; the legend
               is a convenience that repeats all three. The hint is keyboard
               instructions on a device with no keyboard, and the lanes it
               would describe are directly tappable. */
            @media (hover: none) and (pointer: coarse) and (orientation: portrait) {
                .rhythm {
                    --rh-highway-h: clamp(150px, calc(var(--rh-bh) - 120px), 640px);
                    --rh-ring: 64px;
                    padding: 10px 8px;
                    gap: 6px;
                }
                .legend,
                .hint,
                .notes-hit {
                    display: none;
                }

                /* …and the results panel has to fit the same strip. Every
                   line here removes HEIGHT: a 6-row tally becomes two rows
                   of three (RhythmResultTallyComponent's half of this
                   query), the ring loses 20px, and "Notes hit 0/98" goes
                   because the tally under it says the same thing row by
                   row. Nothing is cut: probed on a 390x844 phone, the
                   panel's content and its box both measure 375 design px
                   against a 392px cap, so it never scrolls. */
                .panel {
                    margin-top: 6px;
                    max-height: calc(var(--rh-bh) - 24px);
                }
                .title {
                    margin-bottom: 4px;
                }
                .verdict {
                    gap: 12px;
                    margin-bottom: 8px;
                }
                .payout {
                    padding: 4px 8px;
                }
                .payout-value {
                    font-size: calc(15px * var(--ui-font-scale, 1));
                }
                .grade-label {
                    font-size: calc(8px * var(--ui-font-scale, 1));
                }
                .full-combo {
                    margin-bottom: 6px;
                }
                .controls {
                    margin-top: 8px;
                }
            }

            /* -------------------------------------------- reduced motion */
            /* Decorative motion only — the notes never stop, that IS the
               game. Everything that pulses, pops or glows goes still. */
            .rhythm.reduced .note,
            .rhythm.reduced .receptor,
            .rhythm.reduced .hitline,
            .rhythm.reduced .combo-num {
                text-shadow: none;
                box-shadow: none;
            }
            .rhythm.reduced .combo-num {
                animation: none;
            }
            .rhythm.reduced .judgement {
                animation: none;
                opacity: 1;
            }
            .rhythm.reduced .receptor {
                transition: none;
            }
            @media (prefers-reduced-motion: reduce) {
                .combo-num,
                .judgement {
                    animation: none !important;
                }
                .receptor {
                    transition: none;
                }
            }
        `,
    ],
})
export class RhythmOverlayComponent {
    protected readonly rhythm = inject(RhythmService);
    protected readonly inputDevice = inject(InputDeviceService);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);

    /**
     * The menu-shaped panel on screen, if any — joining, error or results;
     * the phases that render them never overlap. The claim's element.
     */
    private readonly claimPanel = viewChild<ElementRef<HTMLElement>>('claimPanel');
    /** Where the walk starts when that panel (or its Start-the-music button) appears. */
    private readonly claimFocus = viewChild<ElementRef<HTMLButtonElement>>('claimFocus');
    /** Releases the panel's hold on the pad and the arrow keys. */
    private releaseClaim: (() => void) | null = null;
    /** The element the live claim was made for, so it is made exactly once. */
    private claimedPanel: HTMLElement | null = null;
    /** The control last given focus, so it is given focus exactly once. */
    private focusedTarget: HTMLElement | null = null;

    protected readonly lanes = RHYTHM_LANES;
    protected readonly reducedMotion = prefersReducedMotion();
    /** For the hint's pad glyph — the table is `padGlyph`'s, not ours. */
    protected readonly PAD = LibGamepadButton;
    protected readonly padGlyph = padGlyph;

    protected readonly snapshot = this.rhythm.snapshot;
    protected readonly result = this.rhythm.result;

    /** Lanes lit this frame, so the receptor answers a press. */
    private readonly litLanes = signal<ReadonlySet<RhythmLane>>(new Set());
    private readonly litTimers = new Map<RhythmLane, ReturnType<typeof setTimeout>>();

    /**
     * The judgement currently popping, as a one-element list.
     *
     * A LIST because `@for`'s `track` is what restarts the CSS animation: a
     * new `id` destroys the old element and builds a new one, so two perfects
     * in a row each get their own pop instead of the second one landing on an
     * element whose animation has already finished.
     */
    private readonly _judgement = signal<JudgementFlash[]>([]);
    protected readonly judgement = this._judgement.asReadonly();
    private flashId = 0;

    /**
     * What the live region says. Phase changes and the result only — see the
     * 4.1.3 note in the class comment for why this is not the judgement.
     */
    private readonly _announcement = signal('');
    protected readonly announcement = this._announcement.asReadonly();

    /** How far through the song, 0..100. */
    protected readonly progressPct = computed(() => {
        const duration = this.rhythm.chart()?.durationMs ?? 0;
        if (duration <= 0) return 0;
        return Math.max(0, Math.min(100, (this.rhythm.songMs() / duration) * 100));
    });

    /** Whole seconds of song left — the answer to "how long is this?". */
    protected readonly secondsLeft = computed(() => {
        const duration = this.rhythm.chart()?.durationMs ?? 0;
        return Math.max(0, Math.ceil((duration - Math.max(0, this.rhythm.songMs())) / 1000));
    });

    /** The multiplier the combo is currently earning, e.g. `1.5`. */
    protected readonly multiplier = computed(() =>
        comboMultiplier(this.snapshot()?.combo ?? 0, RHYTHM),
    );

    /**
     * Which rung of the combo ladder is live, 0..n. Drives the tower's trim
     * — the multiplier printed under it is the part that carries the meaning.
     */
    protected readonly comboTier = computed(() => {
        const combo = this.snapshot()?.combo ?? 0;
        let tier = 0;
        RHYTHM.comboLadder.forEach((rung, index) => {
            if (combo >= rung.at && rung.at > 0) tier = index;
        });
        return tier;
    });

    protected readonly hitCount = computed(() => {
        const tally = this.snapshot()?.tally;
        return tally ? tally.perfect + tally.great + tally.good : 0;
    });

    protected readonly accountable = computed(() => this.snapshot()?.accountable ?? 0);

    /** Where the run stands with the party, as the player is told it. */
    protected readonly notice = computed(() => syncNotice(this.rhythm.syncStatus()));

    /** The joining panel's line: which step of entering the party's run this is. */
    protected readonly loadingKey = computed(() => {
        switch (this.notice()) {
            case 'blocked':
                return 'story.rhythm.ui.tapToPlay';
            case 'discovering':
                return 'story.rhythm.sync.discovering';
            case 'clock':
                return 'story.rhythm.sync.clock';
            case 'loading':
                return 'story.rhythm.sync.loading';
            default:
                return 'story.rhythm.ui.loading';
        }
    });

    /** Shared music that stopped (`stalled`) or was refused (`blocked`) mid-run. */
    protected readonly musicTrouble = computed<'blocked' | 'stalled' | null>(() => {
        const notice = this.notice();
        return notice === 'blocked' || notice === 'stalled' ? notice : null;
    });

    /** What the party board says for as long as the run lasts, not just once. */
    protected readonly partyNote = computed(() => {
        switch (this.notice()) {
            case 'refused-chart':
                return 'story.rhythm.sync.incompatible';
            case 'refused-full':
                return 'story.rhythm.lobby.fullSolo';
            case 'refused-clock':
                return 'story.rhythm.sync.clockRefused';
            case 'alone':
                return 'story.rhythm.sync.alone';
            default:
                return null;
        }
    });

    /** Why these results are not the usual ones — a give-up, or a run already paid. */
    protected readonly resultNote = computed(() => {
        const notice = this.notice();
        if (notice === 'failed') return 'story.rhythm.sync.failed';
        if (notice === 'settled') return 'story.rhythm.sync.settled';
        return null;
    });

    /**
     * The board's rows, in board order. Only the run we are IN: after we
     * leave one, the session keeps its rows (for the results guard), and the
     * next start's joining panel must not show the last run's dancers.
     */
    protected readonly boardRows = computed(() => {
        const run = this.rhythm.activeRun();
        if (!run || run.role === 'left') return [];
        return orderPartyRows(this.rhythm.participants());
    });

    protected readonly partyRows = computed(() => this.boardRows().map(row => this.rowView(row)));

    /** In the stage: a shared run's dancers, or a note on why this one is not shared. */
    protected readonly showPartyInRun = computed(
        () => this.partyRows().length > 0 || this.partyNote() !== null,
    );

    /**
     * The dancers of the shared run these results are from, or none: a solo
     * result, a run we are no longer looking at, or nobody but us. The
     * session drops our own row when we walk out or drop, so that row is
     * rebuilt here from our own machine — the same source it always had.
     */
    private readonly standingRows = computed<readonly RhythmParticipantRow[]>(() => {
        if (this.rhythm.phase() !== 'results') return [];
        const runId = this.rhythm.resultRunId();
        const run = this.rhythm.activeRun();
        const result = this.result();
        if (runId === null || !result || run?.runId !== runId) return [];
        const rows = this.rhythm.participants();
        if (!rows.some(row => !row.self)) return [];
        if (rows.some(row => row.self)) return rows;
        const snapshot = this.snapshot();
        const own: RhythmParticipantRow = {
            peerId: '',
            self: true,
            name: null,
            status: this.notice() === 'failed' ? 'failed' : 'left',
            score: result.score,
            combo: snapshot?.combo ?? 0,
            maxCombo: result.maxCombo,
            judged: snapshot?.judged ?? 0,
            accountable: snapshot?.accountable ?? result.noteCount,
            joinPositionMs: run.joinPositionMs ?? 0,
        };
        return [own, ...rows];
    });

    /** The results' standings, best first — see `RhythmStandingsComponent`. */
    protected readonly standings = computed(() =>
        rankStandings(this.standingRows()).map(({ row, rank }) => this.standingView(row, rank)),
    );

    /**
     * "You placed 2nd of 4.", once every dancer's final row is in, else null.
     * A string, so a score changing under it never re-runs its effect.
     */
    private readonly placing = computed(() => {
        const placing = ownPlacing(this.standingRows());
        return placing ? this.t(placedKey(placing.rank), { rank: placing.rank, count: placing.of }) : null;
    });

    /** What the lobby panel is showing (`lobbyMode`), or null for no panel. */
    private readonly lobbyModeNow = computed(() =>
        lobbyMode(this.rhythm.phase(), this.notice(), this.rhythm.lobby()),
    );

    /** Every member of our open lobby is ready, two or more: its all-ready start is coming. */
    private readonly lobbyAllReady = computed(() => {
        const lobby = this.rhythm.lobby();
        return this.lobbyModeNow() === 'open' && lobby !== null && lobbyAllReady(lobby.members);
    });

    /**
     * The all-ready countdown's clock: when `lobbyAllReady` turned true and
     * the last tick, both `performance.now()`. The countdown is drawn from
     * these; the live region says "Starting in 3" once and never ticks.
     */
    private readonly allReadySince = signal<number | null>(null);
    private readonly countdownNow = signal(0);
    private countdownTimer: ReturnType<typeof setInterval> | null = null;

    private readonly lobbyCountdown = computed(() => {
        const since = this.allReadySince();
        if (since === null) return null;
        const left = BALANCE.stadiumSync.lobbyAllReadyDelayMs - (this.countdownNow() - since);
        return Math.max(1, Math.ceil(left / 1000));
    });

    /** The lobby panel's view: the star's choices, or the lobby we are in (or were turned away from). */
    protected readonly lobbyView = computed<RhythmLobbyView | null>(() => {
        const mode = this.lobbyModeNow();
        if (mode === null) return null;
        const lobby = this.rhythm.lobby();
        const room = this.rhythm.roomRun();
        const members = orderLobbyMembers(lobby?.members ?? []).map(member => ({
            peerId: member.peerId,
            self: member.self,
            host: member.host,
            ready: member.ready,
            name: member.self ? this.t('story.rhythm.party.you') : this.memberName(member.name),
        }));
        const self = lobby?.members.find(member => member.self) ?? null;
        return {
            mode,
            offer: lobbyOffer(room),
            hostName: this.lobbyHostName(lobby, room),
            members: mode === 'open' ? members : [],
            capacity: lobby?.capacity ?? room?.capacity ?? BALANCE.stadiumSync.maxDancers,
            ready: self?.ready ?? false,
            host: self?.host ?? false,
            countdown: mode === 'open' ? this.lobbyCountdown() : null,
        };
    });

    /** The floor's polite line about a lobby somebody else opened — see the template. */
    private readonly _floorNotice = signal('');
    protected readonly floorNotice = this._floorNotice.asReadonly();

    constructor() {
        // The results panel's claim on the pad and the arrow keys, tied to the
        // PANEL rather than to the phase that renders it: a query signal is
        // already the answer to "is it on screen", and driving the claim off
        // it means the element a press is scoped to is the element that
        // exists. The identity check is what keeps a re-render from releasing
        // and re-taking the claim — and from stealing focus back off Leave
        // every time the panel's own change detection runs.
        effect(() => {
            const panel = this.claimPanel()?.nativeElement ?? null;
            if (panel !== this.claimedPanel) {
                this.releaseClaim?.();
                this.releaseClaim = null;
                this.claimedPanel = panel;
                if (panel) {
                    this.releaseClaim = this.dialogs.claimInput({
                        element: panel,
                        // Ⓑ is the Leave button, and Leave off a running song
                        // is `close()` — see the class doc for why it is not
                        // `quit()`. None of these panels exists mid-song.
                        cancel: () => this.rhythm.close(),
                        // The joining and error panels arrive under whatever
                        // started the run — an Ⓐ still held from the club's
                        // prompt must not press Leave on them.
                        guardConfirm: !panel.classList.contains('results'),
                    });
                }
            }
            // A control is focused when it APPEARS, never again: a re-render,
            // a score update or a dancer joining must not pull focus back.
            const target = this.claimFocus()?.nativeElement ?? null;
            if (target === this.focusedTarget) return;
            this.focusedTarget = target;
            target?.focus();
        });
        // A run does not outlive the club (`abandon()`), but the overlay can
        // be torn down with the panel up — a claim nobody releases is a claim
        // that eats every B press in the app afterwards.
        inject(DestroyRef).onDestroy(() => this.releaseClaim?.());

        // Phase changes and sync changes in ONE effect, because they often
        // land in the same frame (a refused join starts a solo count-in; a
        // give-up IS the results) and two writers to one live region would
        // let the second silently erase the first. `notice` is a coarse
        // string, so this never runs for a drift reading or a score.
        effect(() => {
            const phase = this.rhythm.phase();
            const run = this.rhythm.result();
            const notice = this.notice();
            const placing = this.placing();
            untracked(() => this.announcePhase(phase, run, notice, placing));
        });

        // The lobby's own lines: opened or joined, members arriving, readying
        // and leaving, "Starting in 3", the song going without us, a refusal.
        // Never focus, and never the countdown's ticks.
        effect(() => {
            const mode = this.lobbyModeNow();
            const lobby = this.rhythm.lobby();
            untracked(() => this.announceLobby(mode, lobby));
        });

        // The countdown's clock runs only while everybody is ready.
        effect(() => {
            const allReady = this.lobbyAllReady();
            untracked(() => this.followCountdown(allReady));
        });
        inject(DestroyRef).onDestroy(() => this.stopCountdown());

        // A lobby somebody else opened, said once while we are on the floor.
        effect(() => {
            const room = this.rhythm.roomRun();
            const onFloor = !this.rhythm.active();
            untracked(() => this.announceFloor(room, onFloor));
        });

        // Dancers arriving and leaving, mid-song only. Reads the rows (which
        // change with every score) but SAYS something only when a row appears
        // or goes — see `announcePeers`.
        effect(() => {
            const rows = this.boardRows();
            const runId = this.rhythm.activeRun()?.runId ?? null;
            const live = this.rhythm.running();
            untracked(() => this.announcePeers(rows, runId, live));
        });

        // One effect for BOTH answers to a judgement: the receptor flash (a
        // pad press never reaches this component — the service polls it
        // inside its own frame loop) and the judgement pop. The identity
        // check is what keeps this from doing work 60 times a second for
        // nothing: `last` is only replaced when something happened.
        effect(() => {
            const last = this.rhythm.snapshot()?.last ?? null;
            if (last === this.lastSeen) return;
            this.lastSeen = last;
            if (!last || last.kind === 'stray') return;
            if (last.kind !== 'miss') this.light(last.lane);
            this._judgement.set([
                {
                    id: ++this.flashId,
                    text: this.rhythm.message(),
                    kind: last.kind,
                    judgement: last.judgement ?? 'miss',
                    timing: this.timingKey(last.judgement, last.deltaMs),
                },
            ]);
        });
    }

    /** The event both answers above have already been given. */
    private lastSeen: unknown = null;

    /** What `announcePhase` last saw, so it speaks of changes only. */
    private lastPhase: RhythmPhase | null = null;
    private lastResult: RhythmResult | null = null;
    private lastNotice: RhythmSyncNotice = 'off';
    /** The music stalled or was refused since we last said it was fine. */
    private musicWasTroubled = false;
    /** The result whose final placing has been said — once each. */
    private placedFor: RhythmResult | null = null;

    /** What `announceLobby` last saw: the mode, the lobby, its members, its all-ready. */
    private lobbyModeSeen: RhythmLobbyMode | null = null;
    private lobbyRunSeen: string | null = null;
    private readonly lobbyMembersSeen = new Map<string, RhythmLobbyMember>();
    private lobbyAllReadySeen = false;
    /** When we joined somebody's lobby (`performance.now()`), for `lobbyArrivalQuietMs`. */
    private lobbyJoinedAt = Number.NEGATIVE_INFINITY;
    /** The advertised lobby the floor notice has spoken of. */
    private floorLobbySeen: string | null = null;

    /** The run `peerStatus` describes, and each peer's last-seen status in it. */
    private peerRunId: string | null = null;
    private readonly peerStatus = new Map<string, RhythmRowStatus>();

    private announcePhase(
        phase: RhythmPhase,
        run: RhythmResult | null,
        notice: RhythmSyncNotice,
        placing: string | null,
    ): void {
        const phaseChanged = phase !== this.lastPhase || run !== this.lastResult;
        const noticeChanged = notice !== this.lastNotice;
        this.lastPhase = phase;
        this.lastResult = run;
        this.lastNotice = notice;
        if (phase === 'idle') {
            this.musicWasTroubled = false;
            this.placedFor = null;
            this._announcement.set('');
            this._judgement.set([]);
            return;
        }

        const parts: string[] = [];
        // The lobby panel's lines are `announceLobby`'s, refusals included.
        if (noticeChanged && phase !== 'lobby' && phase !== 'choose') {
            const key = this.noticeLine(notice, phaseChanged);
            if (key) parts.push(this.t(key));
        }
        if (phaseChanged) {
            if (phase === 'leadIn') parts.push(this.t('story.rhythm.ui.getReady'));
            else if (phase === 'playing') parts.push(this.t('story.rhythm.ui.go'));
            else if (phase === 'error') {
                parts.push(this.rhythm.message() || this.t('story.rhythm.ui.chartFailed'));
            } else if (phase === 'results' && run) {
                parts.push(
                    this.t('story.rhythm.ui.summary', {
                        grade: this.t(gradeKey(run.grade)),
                        pct: this.pct(run.accuracy),
                        money: run.money,
                    }),
                );
            }
        }
        // The final placing, once: with the summary when everybody was
        // already done, or on its own when the last dancer's row comes in.
        // Never the standings' every update — those are not announced at all.
        if (phase === 'results' && run && placing && this.placedFor !== run) {
            this.placedFor = run;
            parts.push(placing);
        }
        if (parts.length > 0) this._announcement.set(parts.join(' '));
    }

    /**
     * The live-region line for a sync change, or null for one not worth
     * saying. Deliberately quiet about the steps a join goes through on its
     * way to "Go!" (the clock, the load) — those are a second or two each,
     * and the joining panel shows them to anybody looking.
     */
    private noticeLine(notice: RhythmSyncNotice, phaseChanged: boolean): string | null {
        switch (notice) {
            case 'discovering':
                return 'story.rhythm.sync.discovering';
            case 'blocked':
                this.musicWasTroubled = true;
                return 'story.rhythm.ui.tapToPlay';
            case 'stalled':
                this.musicWasTroubled = true;
                return 'story.rhythm.sync.stalled';
            case 'synced':
                if (!this.musicWasTroubled) return null;
                this.musicWasTroubled = false;
                // A start that was refused and then allowed is not a recovery
                // to a player who never heard the song: "Go!" says it.
                return phaseChanged ? null : 'story.rhythm.sync.recovered';
            case 'alone':
                return 'story.rhythm.sync.alone';
            case 'refused-chart':
                return 'story.rhythm.sync.incompatible';
            case 'refused-full':
                return 'story.rhythm.lobby.fullSolo';
            case 'refused-clock':
                return 'story.rhythm.sync.clockRefused';
            case 'failed':
                this.musicWasTroubled = false;
                return 'story.rhythm.sync.failed';
            case 'settled':
                return 'story.rhythm.sync.settled';
            default:
                return null;
        }
    }

    /**
     * "Pichu joined the dance." / "Pichu left the dance." — politely, and
     * only for changes DURING the song. The dancers already there when we
     * arrive, or who arrive while we are still joining, are on the board,
     * which is where somebody looking for them will look; announcing each
     * would be a burst of chatter on top of "Get ready". Several changes in
     * one update are one line, never one each.
     */
    private announcePeers(
        rows: readonly RhythmParticipantRow[],
        runId: string | null,
        live: boolean,
    ): void {
        if (runId !== this.peerRunId) {
            this.peerRunId = runId;
            this.peerStatus.clear();
            for (const row of rows) if (!row.self) this.peerStatus.set(row.peerId, row.status);
            return;
        }
        const joined: string[] = [];
        const left: string[] = [];
        for (const row of rows) {
            if (row.self) continue;
            const before = this.peerStatus.get(row.peerId);
            this.peerStatus.set(row.peerId, row.status);
            if (!live) continue;
            if (before === undefined) {
                if (!rowGone(row.status)) joined.push(this.peerName(row));
            } else if (!rowGone(before) && rowGone(row.status)) {
                left.push(this.peerName(row));
            }
        }
        const parts: string[] = [];
        if (joined.length === 1) parts.push(this.t('story.rhythm.party.joined', { name: joined[0] }));
        if (joined.length > 1) parts.push(this.t('story.rhythm.party.joinedMany', { count: joined.length }));
        if (left.length === 1) parts.push(this.t('story.rhythm.party.left', { name: left[0] }));
        if (left.length > 1) parts.push(this.t('story.rhythm.party.leftMany', { count: left.length }));
        if (parts.length > 0) this._announcement.set(parts.join(' '));
    }

    private peerName(row: RhythmParticipantRow): string {
        return this.memberName(row.name);
    }

    /** A dancer's party name, or the stand-in for one presence has not named. */
    private memberName(name: string | null): string {
        return name?.trim() || this.t('story.rhythm.party.unnamed');
    }

    /** The lobby's host: its row when we have one, else the room's word for who advertises it. */
    private lobbyHostName(lobby: RhythmLobby | null, room: RhythmRoomRun | null): string {
        const host = lobby?.members.find(member => member.host);
        if (host) return host.self ? this.t('story.rhythm.party.you') : this.memberName(host.name);
        return this.memberName(room?.hostName ?? null);
    }

    /**
     * The lobby's lines in the ONE live region (4.1.3), politely:
     *
     * - "You opened a dance lobby." / "You joined Pichu's lobby." once per lobby;
     * - "Pichu joined / is ready / left the lobby." — several at once is one
     *   count per kind, like `announcePeers`. The members already in a lobby
     *   we join answer us over the first `lobbyArrivalQuietMs`; they are
     *   listed, not announced as arrivals (a departure always is);
     * - "Starting in 3." once, when everybody is ready — never per second;
     * - "The song started without you.", "That lobby is full…", "The lobby
     *   closed." when the panel changes to say so.
     *
     * Never a focus move: these are other people's doings.
     */
    private announceLobby(mode: RhythmLobbyMode | null, lobby: RhythmLobby | null): void {
        const before = this.lobbyModeSeen;
        this.lobbyModeSeen = mode;
        const parts: string[] = [];
        if (mode === 'open' && lobby) {
            const self = lobby.members.find(member => member.self);
            if (lobby.runId !== this.lobbyRunSeen) {
                this.lobbyRunSeen = lobby.runId;
                this.rememberMembers(lobby);
                const host = self?.host ?? false;
                this.lobbyJoinedAt = host ? Number.NEGATIVE_INFINITY : performance.now();
                parts.push(
                    host
                        ? this.t('story.rhythm.lobby.opened')
                        : this.t('story.rhythm.lobby.joined', { name: this.lobbyHostName(lobby, this.rhythm.roomRun()) }),
                );
            } else {
                const change = lobbyMemberChanges(this.lobbyMembersSeen, lobby.members);
                this.rememberMembers(lobby);
                if (performance.now() - this.lobbyJoinedAt >= BALANCE.stadiumSync.lobbyArrivalQuietMs) {
                    this.memberLine(parts, change.joined, 'story.rhythm.lobby.memberJoined', 'story.rhythm.lobby.memberJoinedMany');
                    this.memberLine(parts, change.ready, 'story.rhythm.lobby.memberReady', 'story.rhythm.lobby.memberReadyMany');
                }
                this.memberLine(parts, change.left, 'story.rhythm.lobby.memberLeft', 'story.rhythm.lobby.memberLeftMany');
            }
            const allReady = lobbyAllReady(lobby.members);
            if (allReady && !this.lobbyAllReadySeen) {
                const sec = Math.ceil(BALANCE.stadiumSync.lobbyAllReadyDelayMs / 1000);
                parts.push(this.t('story.rhythm.lobby.startingIn', { sec }));
            }
            this.lobbyAllReadySeen = allReady;
        } else {
            this.lobbyRunSeen = null;
            this.lobbyAllReadySeen = false;
            if (mode !== before) {
                const key = lobbyModeLine(mode, before);
                if (key) parts.push(this.t(key));
            }
        }
        if (parts.length > 0) this._announcement.set(parts.join(' '));
    }

    private rememberMembers(lobby: RhythmLobby): void {
        this.lobbyMembersSeen.clear();
        for (const member of lobby.members) if (!member.self) this.lobbyMembersSeen.set(member.peerId, member);
    }

    /** One line for one member, a count for several, nothing for none. */
    private memberLine(parts: string[], members: readonly RhythmLobbyMember[], one: string, many: string): void {
        if (members.length === 1) parts.push(this.t(one, { name: this.memberName(members[0].name) }));
        else if (members.length > 1) parts.push(this.t(many, { count: members.length }));
    }

    private followCountdown(allReady: boolean): void {
        if (allReady === (this.allReadySince() !== null)) return;
        this.stopCountdown();
        if (!allReady) return;
        const now = performance.now();
        this.countdownNow.set(now);
        this.allReadySince.set(now);
        this.countdownTimer = setInterval(
            () => this.countdownNow.set(performance.now()),
            BALANCE.stadiumSync.lobbyCountdownTickMs,
        );
    }

    private stopCountdown(): void {
        if (this.countdownTimer !== null) clearInterval(this.countdownTimer);
        this.countdownTimer = null;
        this.allReadySince.set(null);
    }

    /**
     * "Pichu opened a dance lobby — talk to the star to join.", once per
     * lobby, while we are on the floor: a lobby that opened while our panel
     * was up is said when we step back off it, unless it is the one we were in.
     */
    private announceFloor(room: RhythmRoomRun | null, onFloor: boolean): void {
        if (room?.phase !== 'lobby') {
            this.floorLobbySeen = null;
            if (this._floorNotice() !== '') this._floorNotice.set('');
            return;
        }
        if (room.runId === this.floorLobbySeen) return;
        if (!onFloor) {
            if (this.rhythm.lobby()?.runId === room.runId) this.floorLobbySeen = room.runId;
            return;
        }
        this.floorLobbySeen = room.runId;
        this._floorNotice.set(this.t('story.rhythm.lobby.floorNotice', { name: this.memberName(room.hostName) }));
    }

    /** A press on the lobby panel. Every way in and out is `RhythmService`'s own. */
    protected lobbyAct(action: RhythmLobbyAction): void {
        const chartId = this.rhythm.chartId();
        switch (action) {
            case 'open':
            case 'join-lobby':
                void this.rhythm.openLobby(chartId);
                return;
            case 'join-song':
                // The late join: `start()` finds the room's song and joins it.
                void this.rhythm.start(chartId);
                return;
            case 'alone':
                void this.rhythm.danceAlone(chartId);
                return;
            case 'ready':
                this.rhythm.setReady(!(this.lobbyView()?.ready ?? false));
                return;
            case 'start':
                this.rhythm.startLobby();
                return;
            case 'leave':
                this.rhythm.close();
                return;
        }
    }

    private standingView(row: RhythmParticipantRow, rank: number): RhythmStandingView {
        const state = standingState(row.status);
        const time = lateJoinTime(row.joinPositionMs);
        return {
            peerId: row.peerId,
            self: row.self,
            state,
            rank,
            name: row.self ? this.t('story.rhythm.party.you') : this.peerName(row),
            statusText: this.t(STANDING_STATUS_KEY[state]),
            score: row.score,
            notes: `${row.judged}/${row.accountable}`,
            maxCombo: row.maxCombo,
            cameIn: time ? this.t('story.rhythm.standings.cameIn', { time }) : null,
        };
    }

    private rowView(row: RhythmParticipantRow): PartyRowView {
        const name = row.self ? this.t('story.rhythm.party.you') : this.peerName(row);
        const statusText = this.t(ROW_STATUS_KEY[row.status]);
        const time = lateJoinTime(row.joinPositionMs);
        const params = { name, status: statusText, score: row.score, combo: row.combo, time: time ?? '' };
        return {
            peerId: row.peerId,
            self: row.self,
            status: row.status,
            name,
            statusText,
            stats: this.t(time ? 'story.rhythm.party.statsLate' : 'story.rhythm.party.stats', params),
            summary: this.t(time ? 'story.rhythm.party.rowLate' : 'story.rhythm.party.row', params),
        };
    }

    /**
     * EARLY or LATE — the one thing a player can act on.
     *
     * Deliberately silent on a `perfect`: telling somebody who nailed it that
     * they were 4ms early is noise, and the readout is most useful when it is
     * rare enough to notice.
     */
    private timingKey(judgement: string | undefined, deltaMs: number | undefined): string {
        if (deltaMs === undefined || judgement === undefined) return '';
        if (judgement === 'perfect') return '';
        return deltaMs < 0 ? 'story.rhythm.ui.early' : 'story.rhythm.ui.late';
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params);
    }

    /**
     * The song's name. A chart may carry an i18n key (`titleKey`) or only the
     * untranslated name the generator wrote — song titles are proper nouns
     * and mostly are not translated, so `title` is a legitimate answer rather
     * than a missing key.
     */
    protected songName(): string {
        const chart = this.rhythm.chart();
        if (!chart) return '';
        return chart.titleKey ? this.t(chart.titleKey) : chart.title;
    }

    protected glyph(lane: RhythmLane): string {
        return LANE_GLYPH[lane];
    }

    protected laneName(lane: RhythmLane): string {
        return laneNameKey(lane);
    }

    protected grade(value: Parameters<typeof gradeKey>[0]): string {
        return gradeKey(value);
    }

    protected notesIn(lane: RhythmLane) {
        return this.rhythm.notes().filter(note => note.lane === lane);
    }

    /**
     * Note progress → position down the lane. The receptor's centre sits
     * 20.6% of the highway above its floor (`--rh-hit-from-bottom`), so "1"
     * is ~79% of the way down and a late note keeps falling into the strip
     * below. Both numbers are the same ratio stated twice — one in CSS, one
     * here — so a shorter highway on a phone keeps the notes on the line.
     */
    protected notePercent(progress: number): number {
        return Math.min(98, progress * 79);
    }

    /**
     * A note grows as it falls. The last 150ms is what decides the judgement,
     * so it is the part that has to change fastest — a note that looks the
     * same at the top of the lane and at the line gives a player nothing to
     * time against but position.
     */
    protected noteTransform(progress: number): string {
        const scale = 0.78 + 0.28 * Math.max(0, Math.min(1, progress));
        return `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
    }

    protected isLit(lane: RhythmLane): boolean {
        return this.litLanes().has(lane);
    }

    protected pct(value: number): number {
        return Math.round(value * 1000) / 10;
    }

    /** Seconds left in the count-in, as a whole number the player can read. */
    protected countdown(): number {
        return Math.max(0, Math.ceil(-this.rhythm.songMs() / 1000));
    }

    /**
     * The results' Again. With anybody else still in the club it reopens the
     * lobby on the same chart (`openLobby` joins theirs if they opened one
     * first) rather than starting a song they are not in; alone, the same
     * song at once, as it always was.
     */
    protected async again(): Promise<void> {
        const chartId = this.rhythm.chart()?.id;
        if (this.rhythm.floorCompany() > 0) await this.rhythm.openLobby(chartId);
        else await this.rhythm.start(chartId);
    }

    /**
     * A receptor played by pointer (the touch path) or by Enter/Space on a
     * focused one. `pointerdown`, not `click`: a rhythm press is judged on
     * the frame it happens, and `click` waits for the release.
     */
    protected tap(event: Event, lane: RhythmLane): void {
        if (!this.rhythm.running()) return;
        // A held Enter must not machine-gun the lane, same guard the keyboard
        // path uses.
        if (event instanceof KeyboardEvent && event.repeat) return;
        event.preventDefault();
        this.rhythm.press(lane);
        this.light(lane);
    }

    /**
     * The on-screen way out, and the one a phone has: the same
     * `RhythmService.quit()` Escape and the pad's START reach, with no payout
     * of its own (doc 26 §10.5b).
     *
     * Gated on `running()` so the press that ends a song can never also
     * dismiss the results it produced — a tap that lands in the frame the last
     * note retires finds the run already over and does nothing. The button is
     * only rendered while the song is running; this is the guard for the frame
     * between the phase changing and Angular taking it off screen.
     */
    protected leaveRun(): void {
        if (!this.rhythm.running()) return;
        void this.rhythm.quit();
    }

    protected onKeyDown(event: KeyboardEvent): void {
        if (!this.rhythm.active()) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            // A HELD Escape must not settle the run and then dismiss the
            // results in the same gesture — the repeats are the same press.
            if (event.repeat) return;
            // Mid-song this leaves and pays (`quit`); on the results panel, the
            // loading notice or the error notice there is nothing to settle and
            // it simply closes. 2.1.2 either way: Escape always leaves.
            if (this.rhythm.running()) void this.rhythm.quit();
            else this.rhythm.close();
            return;
        }
        // A refused start waits for a gesture, and a key press is one —
        // except the keys that are already doing something else: Tab and a
        // bare modifier walk or wait, and Enter/Space on a button is that
        // button's own press (Start the music retries; Leave must not start
        // the music on its way out).
        if (this.rhythm.syncStatus().kind === 'blocked' && !event.repeat) {
            if (!retriesAudio(event)) return;
            this.rhythm.retryAudio();
            return;
        }
        if (!this.rhythm.running()) return;
        // Auto-repeat must not machine-gun a held arrow into every note that
        // scrolls under it — the pad path gets the same guard from
        // `risingEdges`.
        if (event.repeat) return;
        const lane = laneForKey(event.code, event.key);
        if (!lane) return;
        // The arrows scroll the page and Phaser's own capture is scoped, so
        // this is the overlay's job while it is up.
        event.preventDefault();
        this.rhythm.press(lane);
        this.light(lane);
    }

    /** Flash a receptor for one beat-ish, so a press is visibly acknowledged. */
    private light(lane: RhythmLane): void {
        const next = new Set(this.litLanes());
        next.add(lane);
        this.litLanes.set(next);
        clearTimeout(this.litTimers.get(lane));
        this.litTimers.set(
            lane,
            setTimeout(() => {
                const cleared = new Set(this.litLanes());
                cleared.delete(lane);
                this.litLanes.set(cleared);
            }, 90),
        );
    }
}

/** The live-region line for the lobby panel changing to `mode`, or null. */
function lobbyModeLine(mode: RhythmLobbyMode | null, before: RhythmLobbyMode | null): string | null {
    switch (mode) {
        case 'started':
            return before === 'open' ? 'story.rhythm.lobby.startedWithoutYou' : 'story.rhythm.lobby.started';
        case 'full':
            return 'story.rhythm.lobby.full';
        case 'incompatible':
            return 'story.rhythm.lobby.incompatible';
        case 'closed':
            return 'story.rhythm.lobby.closed';
        default:
            return null;
    }
}

/** Keys that are not "any key" for a blocked start — see `onKeyDown`. */
function retriesAudio(event: KeyboardEvent): boolean {
    if (['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return false;
    const onButton = event.target instanceof HTMLButtonElement;
    return !(onButton && (event.key === 'Enter' || event.key === ' '));
}
