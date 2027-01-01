import type { TutorialSkipAction } from '../../../services/tutorial-skip-controls.service';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { ElementRef } from '@angular/core';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    afterRenderEffect,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
    viewChildren,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { hasModifierKey } from '@angular/cdk/keycodes';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { portraitCoatKey } from '../../../../../shared/lib/portraits/portrait-face';
import type { PortraitCoat } from '../../../../../shared/lib/portraits/portrait-face';
import { UI_SFX_VOLUME } from '../../../../../shared/config/ui-sfx.config';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { prefersReducedMotion } from '../../../../../shared/lib/motion/reduced-motion';
import { RankBadgeComponent } from '../../../../../shared/components/rank-badge/rank-badge.component';
import type { RankBadgeView } from '../../../../../shared/config/rank.config';
import type { StoryPortraitMode, StoryPortraitPlacement, StoryPortraitRoom } from './story-portrait-placement';
import { STORY_CHORUS, STORY_PORTRAIT, placeStoryChorus, placeStoryPortrait, storyChorusRowWidth } from './story-portrait-placement';
import { parseStoryMarkup } from './story-markup';
import { StoryVowPageComponent, VowPen } from './story-vow-page';
import { PhoneLayoutService } from '../../../../dungeon/services/phone-layout/phone-layout.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { SceneLoadingService } from '../../../../../core/services/scene/scene-loading.service';
import { StoryTapAdvanceService } from '../../../../../core/services/dialog/story-tap-advance.service';
import { injectText } from '../../../../../core/services/i18n/inject-text';

/**
 * A speaking character, drawn as a PMD portrait beside the text box.
 *
 * Every speaker gets the portrait frame. One with no face of its own (a
 * crowd saying a word together, a voice nobody can see yet) omits `dexNo`
 * and is drawn with the "?" face, the same one shown when a species' face
 * fails to load or does not exist (owner R6: "if it needs to be omitted, it
 * could just be a question mark portrait icon"). `StoryScript.voice` builds
 * those lines.
 */
export interface StorySpeaker {
    /**
     * National dex number (portrait id, e.g. Bidoof = 399). Absent for a
     * voice with no single face, which shows the "?" face.
     */
    dexNo?: number;
    /** Portrait trait/emotion (Normal, Angry, Happy, ...). Missing traits fall back. */
    emotion?: string;
    name?: string;
    /**
     * The coat they are drawn in (shiny, a fixed manifest variant), so the
     * face matches the body: a blue Psyduck speaks with the blue portrait.
     * Omit for the base coat. See `pickPortraitFace`.
     */
    variant?: PortraitCoat;
    /**
     * Who on stage says it, for talk staging (`talk-staging.ts`): the
     * species as the stage draws it, and the cast id the scene knows the
     * speaker by ('hero', 'partner', a `castLines` id). Neither is shown.
     */
    species?: string;
    who?: string;
}

/** Which face a speaker wears: a shiny after the plain coat is a new speaker. */
function faceKey(speaker: StorySpeaker): string {
    if (speaker.dexNo === undefined) return `voice:${speaker.name ?? ''}`;
    return `${speaker.dexNo}${portraitCoatKey(speaker.variant)}`;
}

/** The portrait id a speaker's face is looked up by, or null for a faceless voice. */
function portraitIdOf(speaker: StorySpeaker): string | null {
    // Never 0000: that is the Substitute doll's face, not "no face".
    if (speaker.dexNo === undefined || !(speaker.dexNo > 0)) return null;
    return String(speaker.dexNo).padStart(4, '0');
}

/** A chorus face's size before `layoutChorus` has written one: the `.chorus-face` rule's fallback. */
const STORY_CHORUS_DEFAULT_SIZE = 48;

/** One face of a chorus row: its image once resolved, or the "?" face when it has none. */
interface ChorusFace {
    url: string | null;
    missing: boolean;
}

/** One selectable option of an inline choice (doc 14 §4). */
export interface StoryChoiceOption {
    /** Recorded option key ('take', 'refuse', 'name', …). */
    key: string;
    /** Already-resolved display label. */
    label: string;
    /**
     * The label's language when it is not the game's (a player's own words
     * in a story they made, doc 90 §1.3): set as the button's `lang`, WCAG
     * 3.1.2. Absent for our own text, which is the page's language.
     */
    lang?: string;
}

/**
 * An inline dialog choice (doc 13 §8). Rendered after the prompt line
 * finishes typing; the pick lands in the dialog's close result as
 * `{ [id]: optionKey }`. Never branches the plot — later lines read it.
 */
export interface StoryPartyChoice {
    progress: () => { deadlineAt: number | null; voted: number; expected: number };
    result: Promise<string>;
    choose(option: string): void;
}

/**
 * A vow (doc 68 §3.4, #6487): a choice the box asks with the screen dimmed
 * and the prompt alone, and whose answer it then writes into a Team Log
 * page, letter by letter with the pen sound, before reading on
 * (`story-vow-page.ts`). The answer is the option this client records: its
 * own pick, or the party's verdict (`StoryPartyChoice.result`).
 */
export interface StoryVow {
    /** Who watches the page being written (the Partner): their face beside it. */
    watcher?: StorySpeaker;
}

export interface StoryChoice {
    id: string;
    options: StoryChoiceOption[];
    party?: StoryPartyChoice;
    /** Ask it as a vow (`StoryVow`). The close result is the same as any choice's. */
    vow?: StoryVow;
}

/** The Vow page on screen: its pen, and what it writes. */
interface VowPageState {
    pen: VowPen;
    text: string;
    lang: string | null;
    reduced: boolean;
}

/**
 * One dialogue box. Plain strings still work (no portrait). The text may
 * carry the box's inline markup (`story-markup.ts`): `[item]...[/item]` in
 * the special-item color, `[key]...[/key]` for a key term of the plot
 * (colored and underlined), `[buyer]...[/buyer]` for the buyer (its own
 * color, double underlined), and a newline for a line break.
 */
export interface StoryLine {
    text: string;
    speaker?: StorySpeaker;
    /**
     * Said by all of these at once, in unison (doc 71 §7: the town's Lamp
     * oath). The box draws every one of their faces in one row over the
     * line, each in its own coat as `speaker` would be, and types the line
     * ONCE: they say it together. The name tag and the screen reader's
     * speaker label both say "Everyone" (`story.box.chorus`). A chorus line
     * has no `speaker`; one that names both draws the chorus. Built with
     * `StoryScript.chorus` (`sceneChorus` for a scene's line table).
     */
    chorus?: readonly StorySpeaker[];
    /**
     * A rank badge drawn above the line — the rank-up ceremony (doc 04
     * §Badges), which is the one place this box shows a team's rank rather
     * than someone's face. Decorative: the line under it always names the
     * tier in words, so the badge would otherwise be announced twice.
     */
    badge?: RankBadgeView | null;
    /**
     * The speaker THINKS this line rather than saying it (Act 2 review,
     * 2026-11-29: the hero has a mind of their own before they answer).
     * The box draws it apart from speech by more than color: the words
     * slanted (upright in Japanese, where a slant reads badly) behind a
     * dotted rule, and the name tag and the screen reader's speaker label
     * both say "thinking" (`story.box.thinking`). The words carry their own
     * brackets in the pack, and run through the same inline markup as any
     * line (`story-markup.ts`). Built with `KeeperLine.thought` /
     * `SceneLine.thought`; doc 14 §4a.
     */
    thought?: boolean;
    /**
     * The speaker is cut off mid-line (doc 70 §14 item 14: Alakazam
     * Silenced mid-sentence). The text is already the unfinished line, and
     * it types to its end; there the typewriter stops for good and the box
     * stays open, but the speaker swaps in place to this one (the ▯▯▯
     * nameplate), the face grayed. The ▼ never shows the line as finished,
     * a press during the crawl brings the cut at once (the next reads on),
     * and the new name is announced as any speaker change is. Built with
     * `SceneLine.cutOff`.
     */
    cutOff?: StorySpeaker;
    /**
     * Whose voice the speaker speaks in (doc 71 §5, §15 item 6: the Loyal
     * Three, chained). `bound`: the chain's, the face drawn cold and dimmed
     * (a filter on the speaker's own portrait, never another portrait).
     * `free`: their own, the face in its own warm colors, warming from the
     * bound one when the voice changes, and the line typed slower
     * (`StoryTextDialogComponent.FREE_CHAR_MS`). The change is never color
     * alone (1.4.1): the pace carries it too, and the words say it. Only the
     * single speaker's face takes it, never a chorus's. Built with
     * `KeeperLine.voice`.
     */
    voice?: StoryVoice;
    /**
     * The line's language when it is not the game's: a player's own words in
     * a story they made (doc 90 §1.3), never translated. Set as the line's
     * `lang` (WCAG 3.1.2, Language of Parts), which a screen reader voices
     * by and the fallback-face line height keys on. Absent for our own
     * lines, which are the page's language.
     */
    lang?: string;
    /** Attach a choice: the line is the prompt, options render below it. */
    choice?: StoryChoice;
    /**
     * Called once as this line comes up in the box — presentation timed to
     * a sentence (the memory room's colour returning as the child agrees to
     * go home). Must not throw; it is never awaited.
     */
    onShow?: () => void;
}

/** A speaker's voice on a line (`StoryLine.voice`). */
export type StoryVoice = 'bound' | 'free';

/**
 * A Skip the box shows on every line, for a caller playing a run of scenes
 * (the square's reward scenes, doc 82 §8). Pressed — by click, by Enter or
 * Space on the focused button, or the pad's START — it calls `skip` and the
 * box closes, ending the batch it was reading; what plays next is the
 * caller's to decide.
 */
export interface StorySceneSkip {
    label: string;
    /** The pad's line beside the button, shown while a pad is in use. */
    padHint: string;
    skip(): void;
}

export interface StoryTextData {
    /** A Skip for the caller's run of scenes (`StorySceneSkip`). */
    sceneSkip?: StorySceneSkip;
    /**
     * Only the captured tutorial story owner may expose this action. The box
     * OFFERS it (the button, START's in-box menu) on its first line only —
     * once per scene, since the options menu carries it on every line.
     */
    tutorialSkip?: TutorialSkipAction;
    /**
     * This box continues a scene whose earlier box already offered the skip,
     * so it does not offer it again (`StorySayService` sets it per session).
     */
    tutorialSkipOffered?: boolean;
    /**
     * Dialogue boxes shown one at a time; advance with Space/Enter, the pad's
     * A, or a tap or click anywhere on the page that is not a control.
     */
    lines: (string | StoryLine)[];
    /**
     * Someone else owns this box's lifetime — `StorySayService`. The box
     * stops self-closing when it runs out of lines and waits for the next
     * batch instead, which is what keeps a cutscene's consecutive `say()`
     * calls inside ONE panel (see that service for why).
     */
    managed?: boolean;
}

/** Close result: every choice made, keyed by choice id (empty when none). */
export type StoryTextResult = Record<string, string>;

/** Requested emotions that SpriteCollab portraits name differently. */
/**
 * PMD-style scripted dialogue box (doc 03 §1 boss interactions, reusable
 * for story quests). Blocks until the last line is advanced. Speaker
 * portraits render top-right of the box, PMD-style.
 *
 * ## The face never leaves the screen
 *
 * The box is pinned to the bottom of the screen and the face floats 96px
 * above it, so a tall box (a long line, a choice list, a portrait phone, a
 * large UI scale) used to carry the face off the top edge (owner,
 * 2026-10-05). `story-portrait-placement.ts` owns the rule: above when it
 * fits, otherwise docked in a column inside the box, or stacked over the
 * text when the box is too narrow for a column. Three things keep that
 * decision from moving anything while a line types:
 *
 * - the line slot reserves the WHOLE line's height from its first frame
 *   (an invisible copy in the same grid cell), so the box no longer grows as
 *   the text crawls — the box's final height is known when the line starts;
 * - the rule is applied in an after-render hook, which writes the placement
 *   class straight onto the DOM before the frame is painted, so a line that
 *   docks is never seen undocked first. It measures the height the box is
 *   GOING to have, not the one `FrameHeightSmoother` is still easing from;
 * - once the face is inside, it stays inside until the speaker changes (or
 *   the viewport resizes), so one speaker's lines never move it back and
 *   forth.
 *
 * It re-runs on a line change, a choice appearing, the end of the entry
 * animation and a window resize — never per typed character.
 *
 * ## On a phone the box is compact
 *
 * On a 480x320 phone held sideways the two-line box and the face floating
 * over it covered 54% of the canvas (owner playtest 2026-10-07), and the
 * boss it was introducing had nowhere left to stand. So on a phone
 * (`PhoneLayoutService.phone`, `UI_PHONE_LAYOUT_QUERY`) the box is sized for
 * ONE line, with the face docked on the left from the first line at
 * `STORY_PORTRAIT.compactSize` and the name over the text beside it, and it
 * never grows past `UI_PHONE_STORY_BOX_FRACTION` of the screen's height. A
 * longer line grows the box up to that cap, and past it the frame's body
 * auto-scrolls (`appAutoScrollOverflow`) — the dwell, read, rewind loop the
 * owner asked for wherever text overflows. A line whose choices are showing
 * is the exception: the box may then take the room the deck leaves
 * (`--pmd-story-room-h`, the desktop box's cap), because options scrolled
 * out of view are not a choice (owner, R72). The boss scene's camera estimates
 * the same box (`estimateStoryBoxCovers`, compact).
 *
 * ## Beside the touch deck
 *
 * On a touch screen the bottom of the screen is the deck's: its stick and
 * face buttons under the canvas strip when held upright, its corners and
 * START over the canvas held sideways. The box used to sit right on them,
 * A included, the button that reads a line on (hub UI audit 2026-11-06). The
 * deck publishes the band it leaves free (`touch-deck-band.ts`), the
 * overlay wrapper pads to it (styles.scss), and the box caps its width and
 * height to what is left (`--pmd-story-room-h`). Upright that is the empty
 * middle of the deck, under the chat bar; sideways, the column between the
 * corners, above START. Without a deck nothing moves.
 *
 * ## Nothing here may blink
 *
 * A scripted scene is a sequence of small changes to ONE panel — the line
 * swaps, the emotion swaps, the speaker swaps — and every one of them used
 * to tear something down and build it back:
 *
 * - the portrait lived inside `@if (portraitUrl())`, so the framed 80px box
 *   vanished for as long as the next image took to resolve. Even a cache hit
 *   costs a microtask, i.e. a rendered frame, so *every* emotion swap
 *   flashed an empty corner where a face had been. The box is now painted
 *   whenever someone is speaking and only its CONTENT swaps, the swap takes
 *   the synchronous path when the bitmap is already decoded (it usually is —
 *   the previous line prefetched it), and an emotion change on the SAME
 *   speaker keeps the current face up until the new one is ready rather than
 *   blanking. A change of speaker does blank, because the alternative is
 *   putting the wrong face beside the line.
 * - a cutscene runs several `say()` batches with effects in between, and
 *   each batch was its own CDK dialog: close, one or more frames of nothing,
 *   reopen. `StorySayService` keeps a single box open across batches that
 *   follow each other immediately (`managed`), so consecutive lines never
 *   close and reopen the panel.
 *
 * ## Exactly as many tab stops as there are choices
 *
 * The frame used to carry `tabindex="0"`, which made the panel BORDER a tab
 * stop of its own — the reported "third tabbable element" next to a
 * two-option prompt, and a stop with no role and no name. The advance
 * affordance is a real `<button>` (the ▼) instead, so:
 *
 * - no choice on screen → one stop, the ▼, named and announced. It is also
 *   what the gamepad's A finds (`DialogService` clicks the single control in
 *   the pane) and what a screen reader can operate.
 * - a choice on screen → the ▼ is gone and the stops are the options,
 *   one each.
 *
 * The options are plain buttons in a named group, not the `role="listbox"` /
 * `role="option"` pair they used to claim. That claim was never true: a
 * listbox owns its arrow keys and parks `tabindex="-1"` on everything but
 * the active option, and this widget did neither — it relied (and still
 * relies) on `DialogService`'s roving walk, which is also what makes W/A/S/D
 * and the d-pad work here. Picking an option ADVANCES the story rather than
 * selecting a value, which is what a button is for anyway. The visible ▶
 * cursor follows real DOM focus, so the walk and the cursor cannot drift
 * apart the way they did while the cursor was a separate index.
 *
 * ## A tap anywhere reads on
 *
 * Not only a tap on the box (owner, 2026-10-22): the canvas, the letterbox
 * bars around it on a phone, the page margin on a desktop. The box's own
 * taps stay the frame's `(click)`; every other tap on the page comes through
 * `StoryTapAdvanceService`, which hands this box the ones that are not on a
 * control, and only while this box is the surface input is driving. Both end
 * in `advance()`, so the typewriter rule is one rule — the first tap finishes
 * the crawl, the next reads on — and an open choice still waits for a pick.
 * The touch deck is under the backdrop too, so while a choice is open the
 * deck takes its own face buttons and stick back (`TouchControlsComponent`):
 * A picks and the stick moves the cursor, as on a real pad.
 *
 * Off the box, the page is the CDK's backdrop, and a backdrop click used to
 * CLOSE a box opened dismissable (incidental flavour), unread lines and an
 * open choice with it. It reads on instead now (`takeBackdrop`); ESC still
 * closes such a box.
 */
@Component({
    selector: 'app-story-text-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, RankBadgeComponent, StoryVowPageComponent],
    host: {
        '[style.--story-portrait-gap.px]': 'portraitGap',
        '[class.vow-dim]': 'vowDim()',
        '(document:keydown.enter)': 'onKey($event)',
        '(document:keydown.space)': 'onKey($event)',
    },
    template: `
        <!--
            Keyboard advance lives ONLY on the document keydown host listeners.
            Template keydown bindings here would double-fire with it (the
            box is focused), force-completing every line the moment it
            starts typing — keyboard users never saw the crawl.
        -->
        <app-pmd-dialog-frame
            class="story-box"
            [class.compact]="compact()"
            [class.choosing]="choiceVisible()"
            [label]="t('story.box.label')"
            [closable]="false"
            phoneLayout="keep"
            aria-live="polite"
            (click)="advance()">
            <!-- The portrait's placement (above / docked / stacked) is a
                 class on this element, written by layoutPortrait() before
                 the frame is painted. -->
            <div #storyBody class="story-body">
                @if (chorus().length) {
                    <!-- A chorus (StoryLine.chorus): every face in one row
                         inside the box, the name tag "Everyone" under it.
                         aria-hidden for the reason the single face is: the
                         speaker label beside the line says who speaks. The
                         row's face size is written by layoutPortrait(). -->
                    <div class="chorus-frame" aria-hidden="true">
                        <div #chorusRow class="chorus-row">
                            @for (face of chorusFaces(); track $index) {
                                <div class="portrait chorus-face" [class.portrait-unknown]="face.missing">
                                    @if (face.url; as url) {
                                        <img class="portrait-image" [src]="url" [alt]="''" />
                                    } @else if (face.missing) {
                                        <span class="portrait-unknown-glyph">?</span>
                                    }
                                </div>
                            }
                        </div>
                        @if (speakerLabel(); as name) {
                            <span class="speaker-name">{{ name }}</span>
                        }
                    </div>
                } @else if (speaker() && !vowDim()) {
                    <!-- A vow's prompt sits alone (doc 68 §3.4): no face
                         while it is asked and written; the speaker label
                         beside the line still names the asker.
                         Painted for as long as someone is speaking, image or no
                         image: this box holding its place IS the fix for the
                         jarring swap. A speaker with no face (a crowd, an unseen
                         voice, a face that failed or does not exist) gets the
                         question-mark face in the same box. aria-hidden: the
                         face is decoration, and the name is announced by the
                         visually hidden label beside the line (speaker-sr).
                         A line cut off (StoryLine.cutOff) grays the face at
                         the cut; the name swaps with the speaker. A bound
                         voice (StoryLine.voice) draws it cold, a free one
                         warm again. -->
                    <div class="portrait-frame" aria-hidden="true">
                        <div
                            #portraitBox
                            class="portrait"
                            [class.portrait-unknown]="portraitMissing()"
                            [class.portrait-cut]="cut()"
                            [class.voice-bound]="voice() === 'bound'"
                            [class.voice-free]="voice() === 'free'">
                            @if (portraitUrl(); as url) {
                                <img class="portrait-image" [src]="url" [alt]="''" />
                            } @else if (portraitMissing()) {
                                <span class="portrait-unknown-glyph">?</span>
                            }
                        </div>
                        @if (speakerLabel(); as name) {
                            <span #speakerName class="speaker-name">{{ name }}</span>
                        }
                    </div>
                }
                <div class="story-text">
                    @if (speakerLabel(); as name) {
                        <!-- Who says the line, for a screen reader: the face and
                             its name tag above are aria-hidden. Outside the line
                             itself, so the typed text stays only the line. -->
                        <span class="sr-only speaker-sr">{{ t('story.box.speaker', { name }) }}</span>
                    }
                    @if (badge(); as rank) {
                        <!-- The rank-up ceremony's badge. Sits above the line rather
                             than inside it: the text types out, and a glyph that
                             appears one character at a time is not a badge. -->
                        <p class="line-badge">
                            <app-rank-badge [rank]="rank" [decorative]="true" />
                        </p>
                    }
                    <!-- A thought (StoryLine.thought) is drawn apart from
                         speech on the slot, so the typed line and its sizer
                         share the slant and the rule. -->
                    <div class="line-slot" [class.thought]="thought()" [attr.lang]="lineLang()">
                        <p class="story-line">
                            @for (part of parts(); track $index) {
                                @if (part.mark === 'item') {
                                    <span class="item-text">{{ part.text }}</span>
                                } @else if (part.mark === 'key') {
                                    <!-- A key term (story-markup.ts): a mark, so it is
                                         "highlighted" to assistive tech too, and drawn in
                                         its color AND underlined, never color alone. -->
                                    <mark class="key-term">{{ part.text }}</mark>
                                } @else if (part.mark === 'buyer') {
                                    <!-- The buyer (story-markup.ts): a mark as well, in a
                                         color of its own and double underlined, so it
                                         reads apart from a key term without color too. -->
                                    <mark class="buyer-term">{{ part.text }}</mark>
                                } @else {
                                    <span>{{ part.text }}</span>
                                }
                            }
                        </p>
                        <!-- The WHOLE line, invisible, in the same grid cell: the
                             slot is as tall as the finished line from its first
                             frame, so the box reaches its height once instead of
                             growing as the text types. The text is generated
                             content (an attribute, not a text node), so the box's
                             textContent and its live region still hold only what
                             has been typed. It holds the line without its markup
                             tags (story-markup.ts), newlines kept. -->
                        <p class="story-line story-line-sizer" aria-hidden="true" [attr.data-text]="fullText()" [attr.data-line]="lineSerial()"></p>
                    </div>
                    @if (vowPage(); as page) {
                        @if (page.pen.phase() !== 'done') {
                            <!-- The Vow page (story-vow-page.ts) in place of the
                                 options: the answer written into the Team Log.
                                 The box's own read-on control below is how a
                                 press reaches it. -->
                            <app-story-vow-page
                                [title]="t('story.square.log.title')"
                                [text]="page.text"
                                [lang]="page.lang"
                                [shown]="page.pen.shown()"
                                [leaving]="page.pen.phase() === 'leaving'"
                                [reduced]="page.reduced"
                                [slideMs]="vowSlideMs"
                                [watching]="!!vow()?.watcher"
                                [watcherUrl]="vowWatcherUrl()"
                                [watcherMissing]="vowWatcherMissing()" />
                        }
                    }
                    @if (choiceVisible()) {
                        <div class="choice-list" role="group" [attr.aria-label]="t('story.box.choices')">
                            @for (opt of currentChoice()!.options; track opt.key; let i = $index) {
                                <button
                                    #optionEl
                                    type="button"
                                    class="choice-option"
                                    [class.focused]="focusedOption() === i"
                                    [disabled]="partyPicked()"
                                    [attr.lang]="opt.lang ?? null"
                                    (focus)="focusedOption.set(i)"
                                    (click)="pickAt(i); $event.stopPropagation()">
                                    <span class="choice-cursor" aria-hidden="true">{{
                                        focusedOption() === i ? '▶' : ''
                                    }}</span>
                                    {{ opt.label }}
                                </button>
                            }
                        </div>
                        @if (currentChoice()?.party) {
                            <div class="party-status">
                                <p class="party-progress">{{ t('story.box.party-progress', partyProgress()) }}</p>
                                @if (partySeconds() !== null) {
                                    <p class="party-time">{{ t('story.box.party-time', { seconds: partySeconds()! }) }}</p>
                                }
                                @if (partyResult()) {
                                    <p class="party-result">{{ partyResult() }}</p>
                                } @else if (partyPicked()) {
                                    <p class="party-waiting">{{ t('story.box.party-waiting') }}</p>
                                }
                            </div>
                        }
                    } @else if (!idle()) {
                        <!-- data-prompt: this line is a question whose replies
                             replace this button once it has typed. The e2e
                             reader waits for them instead of pressing to
                             finish the crawl, because a press that lands
                             just after the crawl ends picks the first reply. -->
                        <button
                            #advanceHint
                            type="button"
                            class="advance-hint"
                            [class.ready]="advanceReady()"
                            data-pmd-hold-reads-on="story"
                            [attr.data-prompt]="currentChoice() && !vowPage() ? '' : null"
                            [attr.aria-label]="t('story.box.advance')"
                            (click)="advance(); $event.stopPropagation()">
                            <span aria-hidden="true">▼</span>
                        </button>
                    }
                </div>
            </div>
            @if (skipOffer() || sceneSkip) {
                <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus, @angular-eslint/template/click-events-have-key-events -- not a control: stops a click on its buttons from also advancing the story box -->
                <div class="tutorial-skip-actions" (click)="$event.stopPropagation()">
                    @if (sceneSkip) {
                        <button type="button" libGameBtn variant="secondary" data-scene-skip
                            (click)="skipScenes()">{{ sceneSkip.label }}</button>
                        @if (sceneSkipHint(); as hint) {
                            <span class="tutorial-pad-hint">{{ hint }}</span>
                        }
                    }
                    @if (skipOffer()) {
                        @if (tutorialSkip?.menuOpen()) {
                            <span>{{ t('story.tutorial.skip.menu') }}</span>
                            <button type="button" libGameBtn variant="secondary" data-tutorial-skip
                                [disabled]="tutorialSkip?.busy()" (click)="requestTutorialSkip()">{{ t('story.tutorial.skip.label') }}</button>
                            <button type="button" libGameBtn variant="secondary" data-tutorial-skip
                                [disabled]="tutorialSkip?.busy()" (click)="tutorialSkip?.closeMenu()">{{ t('story.tutorial.skip.cancel') }}</button>
                        } @else {
                            <button type="button" libGameBtn variant="secondary" data-tutorial-skip
                                [disabled]="tutorialSkip?.busy()" (click)="requestTutorialSkip()">{{ t('story.tutorial.skip.label') }}</button>
                        }
                        @if (tutorialSkipHint(); as hint) {
                            <span class="tutorial-pad-hint">{{ hint }}</span>
                        }
                    }
                </div>
            }
            <p class="party-announcement" aria-live="polite" aria-atomic="true">{{ partyAnnouncement() }}</p>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            .tutorial-skip-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 8px; }
            .tutorial-pad-hint { font-size: max(var(--ui-text-floor, 0px), 10px); line-height: 1.2; }

            .party-announcement {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip-path: inset(50%);
            }

            :host {
                display: block;
            }

            /* A vow is asked on a dimmed screen (doc 68 §3.4). A spread
               shadow from the panel covers everything around it, the canvas
               and the HUD alike, and takes no pointer events, so a tap off
               the box still reads on. The frame's own drop shadow is kept
               under it. Instant, so Reduce motion needs no case of its own. */
            :host(.vow-dim) .story-box {
                box-shadow:
                    0 0 0 200vmax rgba(0, 0, 0, 0.6),
                    0 6px 24px rgba(0, 0, 0, 0.5);
            }

            .story-box {
                /* FIXED width: the box must not grow/shrink per line length
                   (short lines jittered the frame). Always the full design
                   width, clamped to the visible viewport minus edge padding
                   (dvw × zoom-inv: zoom multiplies viewport units). */
                width: 640px;
                /* 32px breathing room per side — full-bleed boxes read as
                   touching the screen edges on phones — or the wrapper's
                   padding each side (styles.scss: the safe area, or while
                   the touch deck is showing in landscape its corners'
                   insets, --pmd-story-inset-*), less the dialog container's
                   6px ring clearance a side (zoomed with the pane), which
                   the box sits inside. The safe area counts on its own: with
                   the deck hidden (Settings → Controls, Auto) a notched
                   phone on its side still has its notch. */
                max-width: calc(
                    (100dvw - max(
                        64px,
                        max(env(safe-area-inset-left, 0px), var(--pmd-story-inset-left, 0px)) +
                            max(env(safe-area-inset-right, 0px), var(--pmd-story-inset-right, 0px)) +
                            12px * var(--ui-magnification, 1)
                    )) * var(--ui-dialog-zoom-inv, 0.3333)
                );
                /* Never taller than the room the wrapper leaves it: on a
                   portrait phone that is the band between the deck's
                   shoulder row and its stick and face buttons. The frame's
                   body scrolls what does not fit. */
                max-height: calc(var(--pmd-story-room-h, 100dvh) * var(--ui-dialog-zoom-inv, 0.3333));
                /* Slightly more see-through than the frame default: the
                   scene stays readable behind scripted dialogue */
                --pmd-dialog-frame-bg: rgba(16, 24, 48, 0.95);
                padding: 16px 20px 20px;
                --pmd-dialog-pad-x: 20px;
                font-size: calc(16px * var(--ui-font-scale, 1));
                cursor: pointer;
            }

            /* The body's one child. A flex column like the frame body it sits
               in, so the badge, the line and the choices lay out exactly as
               they did as the frame body's own children. Not positioned, on
               purpose: the floating portrait and the advance hint still
               anchor to the frame, outside the body's scroll clip. */
            .story-body,
            .story-text {
                display: flex;
                flex-direction: column;
            }

            /* Above the box (story-portrait-placement.ts, mode above): the
               placement this box always had. Kept in step with
               STORY_PORTRAIT.aboveOffset, which is what layoutPortrait()
               measures it against. */
            .portrait-frame {
                position: absolute;
                right: 8px;
                top: -96px;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 2px;
            }

            /* Docked: the face takes a column of its own on the right (the
               side it floats on) and the text wraps beside it. Sticky, so a
               box at its height cap that auto-scrolls its text keeps the
               face in view. The bottom margin keeps the name label clear of
               the advance hint in the corner. */
            .story-body.portrait-docked {
                flex-direction: row;
                align-items: flex-start;
                gap: var(--story-portrait-gap);
            }

            .story-body.portrait-docked .story-text {
                flex: 1 1 0;
                min-width: 0;
            }

            .story-body.portrait-docked .portrait-frame {
                order: 1;
                flex: none;
                position: sticky;
                top: 0;
                right: auto;
                margin-bottom: 8px;
            }

            /* Stacked: too narrow for a column, so the face (name under it,
               as above the box) sits over the text instead, on the right.
               Sticky for the same reason, across the full row and with the
               panel fill, so scrolled text passes under it. */
            .story-body.portrait-stacked {
                gap: 6px;
            }

            .story-body.portrait-stacked .portrait-frame {
                position: sticky;
                top: 0;
                right: auto;
                z-index: 1;
                align-self: stretch;
                align-items: flex-end;
                background: var(--pmd-story-box, rgba(16, 24, 48, 0.95));
            }

            /* Compact (a phone): one line, the face docked on the LEFT from
               the first line, the name on its own row over the text, and the
               box capped at 35% of the screen's height
               (UI_PHONE_STORY_BOX_FRACTION; ui-scale.config.spec pins the
               number), or at the room the touch deck leaves when that is
               less. The face column is no taller than the face, so the
               box is one line plus the name row. Left, not right: the
               advance hint owns the bottom-right corner, and a face there
               needs a margin under it that costs the box its one line. */
            .story-box.compact {
                padding: 6px 12px 10px;
                --pmd-dialog-pad-x: 12px;
                max-height: calc(min(35dvh, var(--pmd-story-room-h, 100dvh)) * var(--ui-dialog-zoom-inv, 0.3333));
            }

            /* While its options are up, a compact box may take the room the
               touch deck leaves (the desktop box's own cap), not the 35%:
               the options are what the line is for, and a choice must be
               seen without scrolling (owner, R72). Held sideways (844x390)
               35% of the screen cannot hold the name row, the prompt and
               two options, and the body scrolled them by 81px, before the
               party's vote lines under them. Every other line keeps the
               compact cap above. */
            .story-box.compact.choosing {
                max-height: calc(var(--pmd-story-room-h, 100dvh) * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .story-body.portrait-compact {
                display: grid;
                grid-template-columns: auto minmax(0, 1fr);
                align-items: start;
            }

            .story-body.portrait-compact .portrait-frame {
                display: contents;
            }

            .story-body.portrait-compact .portrait {
                grid-column: 1;
                grid-row: 1 / span 2;
                margin-right: var(--story-portrait-gap);
            }

            .story-body.portrait-compact .speaker-name {
                grid-column: 2;
                grid-row: 1;
                justify-self: start;
            }

            /* Clear of the advance hint at the bottom right. */
            .story-body.portrait-compact .story-text {
                grid-column: 2;
                grid-row: 2;
                padding-right: 16px;
            }

            /* The RESERVED box. Its size, border and fill belong to the frame
               and never to the image, so a portrait that is still decoding
               (or a species with no portrait at all) leaves a painted panel
               rather than a hole — and nothing below it moves when the image
               finally lands. Inside the box it may be drawn smaller; the
               size comes from the placement rule, never below 40px. */
            .portrait {
                flex: none;
                width: var(--story-portrait-size, 80px);
                height: var(--story-portrait-size, 80px);
                box-sizing: border-box;
                border: 3px solid #f8f8f8;
                border-radius: 6px;
                background: var(--pmd-story-box, rgba(16, 24, 48, 0.95));
                overflow: hidden;
            }

            /* The question-mark face: no art, the frame's own fill, and a "?"
               in the box's ink, sized off the box so a docked or compact
               face carries a glyph in proportion. Decorative (the frame is
               aria-hidden). */
            .portrait-unknown {
                display: grid;
                place-items: center;
            }

            .portrait-unknown-glyph {
                font-size: calc(var(--story-portrait-size, 80px) * 0.55);
                line-height: 1;
                color: #f8f8f8;
                opacity: 0.85;
                user-select: none;
            }

            .portrait-image {
                display: block;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
            }

            /* A chorus (StoryLine.chorus): the row of faces sits inside the
               box over the line, never above it, and wraps when the faces
               at their smallest still do not fit one row
               (story-portrait-placement.ts, STORY_CHORUS, which writes the
               face size). Real px: the pane is zoomed (ui-scale.config.ts,
               screen space). Sticky with the panel fill, as a stacked face
               is, so a scrolled line passes under it. */
            .chorus-frame {
                position: sticky;
                top: 0;
                z-index: 1;
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 2px;
                margin-bottom: 6px;
                background: var(--pmd-story-box, rgba(16, 24, 48, 0.95));
            }

            .chorus-row {
                display: flex;
                flex-wrap: wrap;
                gap: var(--story-chorus-gap, 4px);
            }

            .chorus-face {
                --story-portrait-size: var(--story-chorus-size, 48px);
                border-width: 2px;
            }

            .speaker-name {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                background: var(--pmd-story-box, rgba(16, 24, 48, 0.95));
                border: 2px solid #f8f8f8;
                border-radius: 4px;
                padding: 1px 6px;
                white-space: nowrap;
            }

            /* pre-line: a newline in the pack is a line break (Alakazam's
               haiku), on the typed line and its sizer alike, so the slot
               reserves the lines the text will type into. Runs of spaces
               still collapse, as they always did. */
            .story-line {
                margin: 0;
                line-height: 1.5;
                min-height: 1.5em;
                white-space: pre-line;
            }

            /* The typed line and its invisible whole stacked in ONE cell:
               the slot takes the taller, which is always the whole line. */
            .line-slot {
                display: grid;
            }

            .line-slot > .story-line {
                grid-area: 1 / 1;
                min-width: 0;
            }

            .story-line-sizer {
                visibility: hidden;
                pointer-events: none;
            }

            .story-line-sizer::before {
                content: attr(data-text);
            }

            /* A thought (StoryLine.thought): slanted behind a dotted rule,
               never color alone (1.4.1); the name tag says "thinking" too.
               Upright in Japanese, where a synthesized slant reads badly:
               the rule, the brackets the words carry and the tag remain. */
            .line-slot.thought {
                border-left: 0.2em dotted currentColor;
                padding-left: 0.5em;
            }

            .line-slot.thought > .story-line {
                font-style: italic;
            }

            .line-slot.thought:lang(ja) > .story-line {
                font-style: normal;
            }

            /* Twice the line's size: this is the ceremony, not a bullet. */
            .line-badge {
                margin: 0 0 0.2em;
                font-size: 2em;
                line-height: 1;
            }

            .item-text {
                color: var(--pmd-gold);
                text-shadow: 0 0 6px rgba(255, 200, 60, 0.55);
            }

            /* A key term of the plot (#5072 R32): its own color, AA on the
               box's panel (ui-colours.config.spec.ts), and an underline, so
               the mark is never color alone (1.4.1). Underlined rather than
               bold on purpose: the invisible sizer draws the line without
               its marks, and a bold run is wider, so it could wrap to a line
               the sizer never reserved. */
            .key-term {
                color: var(--pmd-key-term);
                background: none;
                text-decoration: underline;
                text-decoration-thickness: 0.08em;
                text-underline-offset: 0.18em;
            }

            /* The buyer, every time a plot line names it (owner 2026-11-29):
               one color for it alone, AA on the panel like the key term, and
               a DOUBLE underline, so it differs from a key term's single one
               for a player who cannot tell the two colors apart (1.4.1). Not
               bold, for the sizer's sake, as above. */
            .buyer-term {
                color: var(--pmd-buyer);
                background: none;
                text-decoration: underline double;
                text-decoration-thickness: 0.06em;
                text-underline-offset: 0.16em;
            }

            /* A real control, not decoration: it is the one tab stop while no
               choice is showing, so pad A, a screen reader and Tab all reach
               the same "read on" affordance. Padding is deliberately NOT
               declared — the pane's --lib-game-ring-clearance floor applies, which
               is what keeps the focus ring off the glyph. */
            .advance-hint {
                position: absolute;
                right: 6px;
                bottom: 0;
                /* A 44px target on screen (2.5.8, and the thumb on a
                   phone): the glyph alone was 25x33. The pane is zoomed, so
                   44 screen px is 44px times its inverse. The ▼ stands in the
                   middle, so the focus ring is drawn evenly around it (owner
                   2026-12-27: in the corner it looked misaligned). */
                min-width: calc(44px * var(--ui-dialog-zoom-inv, 0.3333));
                min-height: calc(44px * var(--ui-dialog-zoom-inv, 0.3333));
                box-sizing: border-box;
                display: flex;
                align-items: center;
                justify-content: center;
                background: none;
                border: none;
                color: inherit;
                font-family: inherit;
                font-size: inherit;
                line-height: 1;
                cursor: pointer;
                /* Dimmed while the line is still typing: the glyph then means
                   "skip the crawl" rather than "more to come". Not dimmer
                   than this — it is a real control now, and 1.4.11 measures
                   what a control is identified by. */
                opacity: 0.7;
            }

            /* A bound voice (StoryLine.voice, doc 71 §5): the chain's. The
               speaker's own face, drawn cold and dimmed: most of its color
               taken out and what is left turned blue. Not the only cue
               (1.4.1): a free line also types slower, and the words say it. */
            .portrait.voice-bound .portrait-image {
                filter: grayscale(0.6) sepia(0.4) hue-rotate(180deg) brightness(0.75);
            }

            /* A free voice: the face in its own warm colors, warming from the
               bound one as the chain snaps. At once under Reduce motion
               (--ui-motion-shift 0). Going back to bound is at once too: the
               chain re-forms, it does not fade in. */
            .portrait.voice-free .portrait-image {
                transition: filter calc(800ms * var(--ui-motion-shift, 1)) ease-out;
            }

            /* A speaker cut off mid-line (StoryLine.cutOff): the face goes
               gray and dim at the cut, as the color goes from the body on
               the stage. The ▯▯▯ name beside it is the cue that is not
               color (1.4.1). */
            .portrait.portrait-cut .portrait-image {
                filter: grayscale(1);
                opacity: 0.55;
            }

            .advance-hint.ready {
                opacity: 1;
                animation: bob 0.8s ease-in-out infinite;
            }

            .choice-list {
                display: flex;
                flex-direction: column;
                gap: 2px;
                margin-top: 10px;
                border-top: 2px solid rgba(248, 248, 248, 0.35);
                padding-top: 8px;
            }

            /* The party's vote readout under the choices ("0 of 1 have
               chosen", the seconds left, the wait, the result), tight under
               them (owner, R72). Its lines used to carry the browser's 1em
               margins above and below, which the column flex parent
               collapses none of: two or three lines put 64-96px under the
               choices and pushed the box past its height cap, scrolling the
               options out of view. They flow as one wrapping row now, so
               the count and the seconds share a line wherever the box is
               wide enough (a phone held sideways, a desktop) and stack where
               it is not. An explicit unitless line height, for screen-space
               text in a zoomed pane. */
            .party-status {
                display: flex;
                flex-wrap: wrap;
                column-gap: 1.5em;
                row-gap: 2px;
                margin-top: 4px;
            }

            .party-status > p {
                margin: 0;
                line-height: 1.25;
            }

            .choice-option {
                display: flex;
                align-items: center;
                gap: 6px;
                background: none;
                border: none;
                color: #d8d8d8;
                font-family: inherit;
                font-size: inherit;
                text-align: left;
                padding: 6px;
                cursor: pointer;
                border-radius: 4px;
            }

            .choice-option.focused {
                color: var(--pmd-gold);
            }

            /* No focus ring here: the one dialog selection indicator lives in
               styles.scss (.pmd-dialog-pane :focus). This copy drew at
               outline-offset: 1px, i.e. outside the border box, where the
               frame's scroll container clipped it away. */

            .choice-cursor {
                width: 1em;
                color: var(--pmd-gold);
            }

            @keyframes bob {
                0%,
                100% {
                    transform: translateY(0);
                }
                50% {
                    transform: translateY(3px);
                }
            }
        `,
    ],
})
export class StoryTextDialogComponent {
    protected readonly t = injectText();
    private readonly dialogRef = inject<DialogRef<StoryTextResult>>(DialogRef);
    private readonly data = inject<StoryTextData>(DIALOG_DATA);
    protected readonly tutorialSkip = this.data.tutorialSkip;
    protected readonly sceneSkip = this.data.sceneSkip;
    /** Still on the scene's first line, where the skip is offered. */
    private readonly onOfferLine = signal(!this.data.tutorialSkipOffered);
    /** An open in-box menu stays until it is answered, even past that line. */
    protected readonly skipOffer = computed(() => !!this.tutorialSkip?.eligible() &&
        (this.onOfferLine() || this.tutorialSkip.menuOpen()));
    private readonly portraits = inject(PortraitLoaderService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly documentRef = inject(DOCUMENT);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly inputDevice = inject(InputDeviceService);

    /** A phone: the compact box (see the class docblock). */
    protected readonly compact = inject(PhoneLayoutService).phone;

    /** The batch on screen. Replaced wholesale by `play()` (see `managed`). */
    private readonly lines = signal<(string | StoryLine)[]>(this.data.lines);
    private readonly index = signal(0);
    /**
     * Counts every line this box has shown, batches included: the sizer's
     * `data-line`. Two consecutive lines can match in text, speaker and every
     * DOM node (the guardian outro's three boxes of dots), and the typewriter
     * runs on the wall clock, so on a busy main thread the second can type
     * out in full between two frames. The serial is what tells them apart
     * for a reader that has to know a line was acknowledged (the e2e
     * suite's `lineState`).
     */
    protected readonly lineSerial = signal(0);
    protected readonly portraitUrl = signal<string | null>(null);
    /**
     * The speaker has no face to show: a faceless voice, or a species whose
     * face failed or does not exist. The box then draws the "?" face. False
     * while a face is still on its way (the box stays blank for that, as it
     * always has, so a slow face never flashes "?" first).
     */
    protected readonly portraitMissing = signal(false);
    /** Dex number + coat whose face is currently painted — "did the speaker change?". */
    private shownFace: string | null = null;
    /** A chorus line's faces, in its speakers' order (`StoryLine.chorus`). */
    protected readonly chorusFaces = signal<readonly ChorusFace[]>([]);

    /** Choices made so far — becomes the dialog's close result. */
    private picks: StoryTextResult = {};
    protected readonly focusedOption = signal(0);

    /**
     * Managed box that has read out its batch and is waiting for the next
     * one (or for `StorySayService` to close it). The panel stays exactly as
     * it is — the alternative, closing it, is the blink this exists to
     * remove — it just stops offering "read on".
     *
     * Public because it is also the owner's "may I hand you the next batch?"
     * test: a box still being read must not have its lines replaced under
     * the player (see `StorySayService.say`).
     */
    readonly idle = signal(false);

    /** Resolver for the batch currently being read. */
    private settleBatch: ((picks: StoryTextResult) => void) | null = null;
    private batchPromise = this.newBatch();

    /** Characters revealed so far by the typewriter (per line). */
    private readonly typed = signal(0);
    protected readonly partyResult = signal('');
    protected readonly partyPicked = signal(false);
    protected readonly partyProgress = signal({ voted: 0, expected: 0 });
    protected readonly partySeconds = signal<number | null>(null);
    protected readonly partyAnnouncement = signal('');
    private partyTimer?: ReturnType<typeof setInterval>;
    private partyGeneration = 0;

    /**
     * The Vow page on screen (`story-vow-page.ts`), from the pick until the
     * line after it shows. Its pen's phase is `done` once it has slid away,
     * which is how a managed box that went idle on the vow's line keeps the
     * options from coming back.
     */
    protected readonly vowPage = signal<VowPageState | null>(null);
    /** The watcher's face (`StoryVow.watcher`), loaded as the vow's line comes up. */
    protected readonly vowWatcherUrl = signal<string | null>(null);
    protected readonly vowWatcherMissing = signal(false);
    protected readonly vowSlideMs = BALANCE.vowPage.slideMs;

    private typeTimer?: ReturnType<typeof setInterval>;
    /** The crawl's pace: one character every this many ms. */
    static readonly CHAR_MS = 25;
    /**
     * A free voice's pace (`StoryLine.voice`, doc 71 §5): twice as slow,
     * the voice that is the speaker's own again taking its time.
     */
    static readonly FREE_CHAR_MS = 50;

    private readonly optionEls = viewChildren<ElementRef<HTMLButtonElement>>('optionEl');
    private readonly storyBody = viewChild.required<ElementRef<HTMLElement>>('storyBody');
    private readonly portraitBox = viewChild<ElementRef<HTMLElement>>('portraitBox');
    private readonly speakerName = viewChild<ElementRef<HTMLElement>>('speakerName');
    private readonly chorusRow = viewChild<ElementRef<HTMLElement>>('chorusRow');
    private readonly advanceHint = viewChild<ElementRef<HTMLButtonElement>>('advanceHint');

    protected readonly portraitGap = STORY_PORTRAIT.dockGap;
    /** Where the face is drawn right now (see `layoutPortrait`). */
    private portraitPlacement: StoryPortraitPlacement = {
        mode: 'above',
        size: STORY_PORTRAIT.size,
    };
    /** The speaker whose run of lines the placement belongs to. */
    private placementRun: string | null = null;

    private readonly currentLine = computed<StoryLine>(() => {
        const raw = this.lines()[this.index()] ?? '';
        return typeof raw === 'string' ? { text: raw } : raw;
    });

    /**
     * Who is speaking the line on screen. Public for `StorySayService`'s
     * `currentSpeaker()`: the boss scene's camera pans to the speaker when the
     * whole cast cannot be framed (boss-scene-camera.ts).
     */
    readonly speaker = computed(() => {
        const line = this.currentLine();
        if (line.chorus?.length) return null;
        // Cut off: from the cut on, the line is the other speaker's (▯▯▯).
        return (this.cut() ? line.cutOff : line.speaker) ?? null;
    });

    /**
     * The line was cut off and the cut has come (`StoryLine.cutOff`): it has
     * typed to its end, which is where the speaker is cut off.
     */
    protected readonly cut = computed(() => this.currentLine().cutOff !== undefined && this.typingDone());

    /** Everyone who says the line in unison (`StoryLine.chorus`); empty for any other line. */
    protected readonly chorus = computed<readonly StorySpeaker[]>(() => this.currentLine().chorus ?? []);

    /** The speaker's voice on this line (`StoryLine.voice`), or null for their plain one. */
    protected readonly voice = computed<StoryVoice | null>(() => this.currentLine().voice ?? null);

    /** The line is thought, not said (`StoryLine.thought`). */
    protected readonly thought = computed(() => this.currentLine().thought === true);

    /** The line's own language (`StoryLine.lang`), or null for the page's. */
    protected readonly lineLang = computed(() => this.currentLine().lang ?? null);

    /**
     * The speaker's name as the tag and the screen reader give it: the name,
     * or "<name>, thinking" on a thought. Null for a line nobody says.
     */
    protected readonly speakerLabel = computed(() => {
        const name = this.chorus().length ? this.t('story.box.chorus') : this.speaker()?.name;
        if (!name) return null;
        return this.thought() ? this.t('story.box.thinking', { name }) : name;
    });

    /** This line's rank badge, when it is a rank-up line (doc 04 §Badges). */
    protected readonly badge = computed(() => this.currentLine().badge ?? null);

    protected readonly currentChoice = computed(() => this.currentLine().choice ?? null);

    /** The current line's choice is a vow (`StoryVow`). */
    protected readonly vow = computed(() => this.currentChoice()?.vow ?? null);

    /**
     * The screen dims and the prompt sits alone (doc 68 §3.4) while a vow is
     * asked and its page written, until the page has slid away.
     */
    protected readonly vowDim = computed(() => this.vow() !== null && this.vowPage()?.pen.phase() !== 'done');

    /**
     * Options render only once the prompt line finishes typing (doc 14 §4),
     * and give way to the Vow page once a vow is answered.
     */
    protected readonly choiceVisible = computed(
        () => this.currentChoice() !== null && this.typingDone() && this.vowPage() === null,
    );

    /**
     * The ▼ means "more to come": the line typed, or the Vow page written.
     * Never on a line cut off (`StoryLine.cutOff`): it did not finish. A
     * press still reads on from the cut.
     */
    protected readonly advanceReady = computed(() => {
        const page = this.vowPage();
        return page ? page.pen.phase() === 'written' : this.typingDone() && !this.currentLine().cutOff;
    });

    /** The line's plain, item, key-term and buyer runs (`story-markup.ts`), tags taken out. */
    private readonly fullParts = computed(() => parseStoryMarkup(this.currentLine().text));

    /** The whole line with its markup tags taken out: the slot's sizer, and what the typewriter counts. */
    protected readonly fullText = computed(() =>
        this.fullParts()
            .map(p => p.text)
            .join(''),
    );

    private readonly totalChars = computed(() => this.fullText().length);

    protected readonly typingDone = computed(() => this.typed() >= this.totalChars());

    /** The typewriter's currently visible slice of each segment. */
    protected readonly parts = computed(() => {
        let budget = this.typed();
        return this.fullParts().map(p => {
            const take = Math.max(0, Math.min(p.text.length, budget));
            budget -= take;
            return { text: p.text.slice(0, take), mark: p.mark };
        });
    });

    /**
     * START's in-box menu is a pad affordance, so its line shows only while
     * a pad is the device the player last USED (`InputDeviceService`, never
     * the lib's connected flag: an idle controller beside the mouse put this
     * line under the ▼ for a mouse-and-keyboard player, owner 2026-11-01).
     * A keyboard reaches the Skip button itself with Tab, so it gets no line.
     */
    protected tutorialSkipHint(): string {
        return this.inputDevice.choose('', this.t('story.tutorial.skip.padHint'));
    }

    /** The scene Skip's pad line (START), only while a pad is in use. */
    protected sceneSkipHint(): string {
        return this.inputDevice.choose('', this.sceneSkip?.padHint ?? '');
    }

    /**
     * The scene Skip: tell the caller, then end the batch being read and
     * close, so its `say()` resolves at once and nothing more is read here.
     */
    protected skipScenes(): void {
        const skip = this.sceneSkip;
        if (!skip) return;
        skip.skip();
        this.settleBatch?.(this.picks);
        this.settleBatch = null;
        this.dialogRef.close(this.picks);
    }

    constructor() {
        if (this.sceneSkip) {
            const pad = inject(LibGamepadService);
            const host = this.host.nativeElement;
            const action = 'storySceneSkip';
            pad.registerAction(action, { gamepad: { buttons: [LibGamepadButton.START] } });
            const subscription = pad.buttonEvents().subscribe(event => {
                if (event.type !== 'down' || event.action !== action || !host.contains(this.documentRef.activeElement)) return;
                this.skipScenes();
            });
            inject(DestroyRef).onDestroy(() => { subscription.unsubscribe(); pad.unregisterAction(action); });
        }
        if (this.tutorialSkip) {
            const pad = inject(LibGamepadService);
            const host = this.host.nativeElement;
            const destroy = inject(DestroyRef);
            const action = 'tutorialStorySkipMenu';
            pad.registerAction(action, { gamepad: { buttons: [LibGamepadButton.START] } });
            const subscription = pad.buttonEvents().subscribe(event => {
                if (event.type !== 'down' || event.action !== action || !this.onOfferLine() || !this.tutorialSkip?.eligible() ||
                    this.tutorialSkip.busy() || !host.contains(this.documentRef.activeElement)) return;
                this.tutorialSkip.openMenu();
                host.querySelector<HTMLButtonElement>('[data-tutorial-skip]')?.focus();
            });
            destroy.onDestroy(() => { subscription.unsubscribe(); pad.unregisterAction(action); });
        }
        inject(DestroyRef).onDestroy(() => {
            this.stopTyping();
            this.stopPartyChoice();
            this.clearVowPage();
            // Never strand a caller awaiting a batch: a scene handoff closes
            // every dialog (DialogService.closeAll) and this box goes with it.
            this.settleBatch?.(this.picks);
            this.settleBatch = null;
        });
        afterRenderEffect(() => {
            if (!this.tutorialSkip?.menuOpen()) return;
            untracked(() => this.host.nativeElement.querySelector<HTMLButtonElement>('[data-tutorial-skip]')?.focus());
        });
        // A choice that appears must also be FOCUSED, or the first pad press
        // is spent walking into a list the player is already looking at — and
        // a screen reader is told nothing at all. Re-runs on cursor moves,
        // where focusing the already-focused option is a no-op.
        afterRenderEffect(() => {
            if (!this.choiceVisible()) return;
            const index = this.focusedOption();
            untracked(() => {
                const el = this.optionEls()[index]?.nativeElement;
                if (el && this.documentRef.activeElement !== el) el.focus();
            });
        });
        // The options a vow was answered with are gone, and focus with
        // them: it goes to the read-on control, which is what a press now
        // reaches (pad A clicks it, a screen reader lands on it).
        afterRenderEffect(() => {
            if (!this.vowPage()) return;
            untracked(() => {
                const hint = this.advanceHint()?.nativeElement;
                if (hint && this.documentRef.activeElement !== hint) hint.focus();
            });
        });
        // A box held open between two lines (`StorySayService.hold`) waits on
        // the scene's clock. Once Phaser's loop has stopped the next line
        // never comes, and the box has nothing to press and stands over the
        // card that does (`raiseStoppedLoopCard`): read to its end, it goes.
        const loading = inject(SceneLoadingService);
        effect(() => {
            if (!loading.stopped() || !this.idle()) return;
            // A task of its own: closing takes this view away, which Angular cannot do from inside its effect.
            queueMicrotask(() => {
                if (this.idle()) this.dialogRef.close(this.picks);
            });
        });
        // A line cut off (StoryLine.cutOff) changes speaker at the cut, in
        // the same box: their face goes up as any new speaker's does, before
        // the template that names them renders.
        effect(() => {
            if (this.cut()) untracked(() => this.applyPortrait());
        });
        // The face's placement, decided before the frame paints — on what
        // changes the box's height (the line, its speaker, a choice
        // appearing), never on a typed character.
        afterRenderEffect(() => {
            this.lines();
            this.index();
            this.speaker();
            this.chorus();
            this.choiceVisible();
            this.compact();
            untracked(() => this.layoutPortrait());
        });
        this.watchViewport();
        this.takeBackdrop();
        const releaseTaps = inject(StoryTapAdvanceService).register({
            element: this.host.nativeElement,
            advance: () => this.advance(),
            asking: () => this.choiceVisible() && !this.idle(),
        });
        inject(DestroyRef).onDestroy(releaseTaps);
        this.showLine();
    }

    /**
     * A backdrop click is a page tap, which reads on (see the class docblock),
     * so the CDK's own backdrop dismissal comes off. `disableClose` is also
     * what lets ESC close a box, so a box opened dismissable keeps that here.
     */
    private takeBackdrop(): void {
        const ref = this.dialogRef;
        if (ref.disableClose) return;
        ref.disableClose = true;
        ref.keydownEvents.subscribe(event => {
            if (event.key !== 'Escape' || hasModifierKey(event)) return;
            event.preventDefault();
            ref.close(undefined);
        });
    }

    /**
     * Read out another batch of lines in this same open box. Resolves with
     * the choices made during THAT batch (a fresh record — batches are
     * separate answers to separate prompts).
     */
    play(lines: (string | StoryLine)[]): Promise<StoryTextResult> {
        this.settleBatch?.(this.picks);
        this.picks = {};
        this.batchPromise = this.newBatch();
        this.onOfferLine.set(false);
        this.idle.set(false);
        this.lines.set(lines);
        this.index.set(0);
        this.focusedOption.set(0);
        this.showLine();
        return this.batchPromise;
    }

    /** The batch currently being read (the one `DIALOG_DATA` started). */
    batch(): Promise<StoryTextResult> {
        return this.batchPromise;
    }

    onKey(event: Event): void {
        // Native skip buttons and the owned confirmation keep their own Enter/Space.
        if (this.tutorialSkip?.busy() ||
            (event.target instanceof Element && event.target.closest('[data-tutorial-skip], [data-scene-skip]'))) return;
        // Space must not scroll the page behind the dialog
        event.preventDefault();
        if (this.choiceVisible()) {
            this.pickAt(this.focusedOption());
            return;
        }
        this.advance();
    }

    protected requestTutorialSkip(): void {
        if (this.tutorialSkip?.eligible() && !this.tutorialSkip.busy()) void this.tutorialSkip.request();
    }

    protected advance(): void {
        if (this.idle()) return;
        // A Vow page owns the press: it finishes the writing, then reads on.
        const page = this.vowPage();
        if (page) {
            page.pen.press();
            return;
        }
        // First interaction skips the typewriter; the next one advances
        if (this.typed() < this.totalChars()) {
            this.stopTyping();
            this.typed.set(this.totalChars());
            return;
        }
        // An open choice owns advancement — the box click must not skip it
        if (this.choiceVisible()) return;
        this.advanceLine();
    }

    /** Record the pick, then move on — one pick per prompt line. */
    protected pickAt(optionIndex: number): void {
        const choice = this.currentChoice();
        if (!choice || !this.typingDone() || this.vowPage()) return;
        const option = choice.options[optionIndex];
        if (!option || this.picks[choice.id] !== undefined) return;
        if (choice.party) {
            if (this.partyPicked()) return;
            this.partyPicked.set(true);
            choice.party.choose(option.key);
            this.soundFx.play('textSpeak', { volume: UI_SFX_VOLUME.textConfirm });
            return;
        }
        this.picks[choice.id] = option.key;
        this.soundFx.play('textSpeak', { volume: UI_SFX_VOLUME.textConfirm });
        if (choice.vow) {
            this.writeVow(choice, option.key);
            return;
        }
        this.advanceLine();
    }

    /**
     * Write the answer into the Vow page (`story-vow-page.ts`), then read on
     * exactly as a pick does. `key` is the option this client records: its
     * own pick, or the party's verdict. Its already-resolved label is what
     * the page writes.
     */
    private writeVow(choice: StoryChoice, key: string): void {
        this.clearVowPage();
        const option = choice.options.find(candidate => candidate.key === key);
        const text = option?.label ?? key;
        const reduced = prefersReducedMotion();
        const pen: VowPen = new VowPen({
            text,
            reduced,
            letterMs: BALANCE.vowPage.letterMs,
            slideMs: BALANCE.vowPage.slideMs,
            strokeMs: BALANCE.vowPage.strokeMs,
            stroke: () => this.soundFx.play('vowPen', { volume: UI_SFX_VOLUME.vowPen }),
            done: () => {
                if (this.vowPage()?.pen === pen) this.advanceLine();
            },
        });
        this.vowPage.set({ pen, text, lang: option?.lang ?? null, reduced });
        pen.start();
    }

    private clearVowPage(): void {
        this.vowPage()?.pen.stop();
        this.vowPage.set(null);
    }

    /** Load the face of whoever watches this line's vow being written, if anyone. */
    private async loadVowWatcher(): Promise<void> {
        this.vowWatcherUrl.set(null);
        this.vowWatcherMissing.set(false);
        const watcher = this.vow()?.watcher;
        if (!watcher) return;
        const id = portraitIdOf(watcher);
        if (id === null) {
            this.vowWatcherMissing.set(true);
            return;
        }
        const serial = this.lineSerial();
        const current = (): boolean => this.lineSerial() === serial;
        try {
            const face = await this.portraits.getFace(id, watcher.variant, watcher.emotion);
            if (!face) {
                if (current()) this.vowWatcherMissing.set(true);
                return;
            }
            await this.portraits.preloadTraits(id, face.variant, [face.trait]);
            if (current()) this.vowWatcherUrl.set(this.portraits.buildImageUrl(id, face.variant, face.trait));
        } catch {
            if (current()) this.vowWatcherMissing.set(true);
        }
    }

    private advanceLine(): void {
        this.onOfferLine.set(false);
        const next = this.index() + 1;
        if (next >= this.lines().length) {
            const picks = { ...this.picks };
            this.settleBatch?.(picks);
            this.settleBatch = null;
            // An unmanaged box IS its own batch: closing is how it answers.
            if (this.data.managed) this.idle.set(true);
            else this.dialogRef.close(picks);
            return;
        }
        this.index.set(next);
        this.focusedOption.set(0);
        this.showLine();
    }

    /** Start the next line: portrait first (synchronously where it can be). */
    private showLine(): void {
        this.lineSerial.update(serial => serial + 1);
        // The last line's crawl must not count for this one before it starts:
        // a line cut off would come up already cut (`cut`).
        this.stopTyping();
        this.typed.set(0);
        this.clearVowPage();
        void this.loadVowWatcher();
        this.applyPortrait();
        this.startTyping();
        this.startPartyChoice();
        untracked(() => {
            try {
                this.currentLine().onShow?.();
            } catch (err) {
                // Presentation only: a failed effect must never stall the story box.
                console.error('[story] onShow failed', err);
            }
        });
    }

    private stopPartyChoice(): void {
        clearInterval(this.partyTimer);
        this.partyTimer = undefined;
        this.partyGeneration++;
    }

    private startPartyChoice(): void {
        this.stopPartyChoice();
        this.partyPicked.set(false);
        this.partyResult.set('');
        this.partySeconds.set(null);
        this.partyAnnouncement.set('');
        const choice = this.currentChoice();
        const party = choice?.party;
        if (!party || !choice) return;
        const generation = this.partyGeneration;
        const announced = new Set<number>();
        const update = (): void => {
            const progress = party.progress();
            this.partyProgress.set({ voted: progress.voted, expected: progress.expected });
            const seconds = progress.deadlineAt === null ? null : Math.max(0, Math.ceil((progress.deadlineAt - Date.now()) / 1000));
            this.partySeconds.set(seconds);
            if (seconds !== null && seconds > 0) {
                for (const threshold of [10, 5]) {
                    if (seconds <= threshold && !announced.has(threshold)) {
                        announced.add(threshold);
                        this.partyAnnouncement.set(this.t('story.box.party-time', { seconds }));
                    }
                }
            }
        };
        update();
        this.partyAnnouncement.set(this.t('story.box.party-start'));
        if (party.progress().deadlineAt !== null) this.partyTimer = setInterval(update, 1000);
        void party.result.then(option => {
            if (generation !== this.partyGeneration) return;
            this.stopPartyChoice();
            this.stopTyping();
            this.typed.set(this.totalChars());
            this.picks[choice.id] = option;
            this.partyPicked.set(true);
            // A vow's verdict is written on the page, which a screen reader
            // hears once; no second announcement of the same words.
            if (choice.vow) {
                this.writeVow(choice, option);
                return;
            }
            const result = this.t('story.box.party-result', {
                option: choice.options.find(candidate => candidate.key === option)?.label ?? option,
            });
            this.partyResult.set(result);
            this.partyAnnouncement.set(result);
            this.advanceLine();
        }, () => {
            if (generation === this.partyGeneration) {
                this.stopPartyChoice();
                this.advanceLine();
            }
        });
    }

    private newBatch(): Promise<StoryTextResult> {
        return new Promise<StoryTextResult>(resolve => {
            this.settleBatch = resolve;
        });
    }

    /**
     * PMD text crawl with the speak blip, mirroring the dungeon message log.
     * Reveal count comes from ELAPSED TIME, not one-char-per-tick: on a
     * busy main thread (heavy scene, slow CI runner) setInterval callbacks
     * coalesce to one per frame, and a per-tick crawl slows to the frame
     * rate — a late tick must reveal every character it owes.
     */
    private startTyping(): void {
        this.stopTyping();
        this.typed.set(0);
        const flat = this.fullText();
        // A free voice (StoryLine.voice) takes its time.
        const charMs = this.voice() === 'free' ? StoryTextDialogComponent.FREE_CHAR_MS : StoryTextDialogComponent.CHAR_MS;
        const startedAt = performance.now();
        this.typeTimer = setInterval(() => {
            const owed = Math.min(flat.length, Math.floor((performance.now() - startedAt) / charMs));
            const at = this.typed();
            if (owed <= at) return;
            this.typed.set(owed);
            // Unlike the message log, '.' still blips — dramatic ellipsis
            // lines ("......") must stay audible. One blip per tick even
            // when a late tick reveals several characters.
            const char = flat[owed - 1];
            if (char !== ' ' && char !== '\n' && char !== ',' && char !== '!' && char !== '?') {
                this.soundFx.play('textSpeak', { volume: UI_SFX_VOLUME.textSpeak });
            }
            if (owed >= flat.length) this.stopTyping();
        }, charMs);
    }

    private stopTyping(): void {
        if (this.typeTimer) {
            clearInterval(this.typeTimer);
            this.typeTimer = undefined;
        }
    }

    /**
     * Put the face where it fits (`placeStoryPortrait`) and write that onto
     * the DOM synchronously, so the frame that paints the line already
     * carries it. `restart` (a resize) forgets the current speaker's run:
     * the box's width and height have both changed under it.
     */
    private layoutPortrait(restart = false): void {
        const body = this.storyBody().nativeElement;
        if (this.chorus().length) {
            this.layoutChorus(body);
            return;
        }
        if (this.compact()) {
            // A phone: no rule to run, the face is docked from the start.
            this.portraitPlacement = { mode: 'compact', size: STORY_PORTRAIT.compactSize };
            this.placementRun = null;
            this.applyPortraitPlacement(body, this.portraitPlacement);
            return;
        }
        const who = this.speaker();
        const run = who ? faceKey(who) : null;
        // Leaving the compact box (a phone turned into a tablet's width) is
        // a restart: none of the measurements it was placed by apply.
        if (restart || run !== this.placementRun || this.portraitPlacement.mode === 'compact') {
            this.placementRun = run;
            this.portraitPlacement = { mode: 'above', size: STORY_PORTRAIT.size };
        }
        // The current placement goes on first, so what is measured below is
        // the layout it is being judged in (after a restart: above).
        this.applyPortraitPlacement(body, this.portraitPlacement);
        const room = this.measurePortraitRoom(body);
        if (!room) return;
        this.portraitPlacement = placeStoryPortrait(room, this.portraitPlacement.mode);
        this.applyPortraitPlacement(body, this.portraitPlacement);
    }

    /**
     * A chorus row (`placeStoryChorus`): the body is a plain column with the
     * row over the line, and the faces take the largest size at which the
     * chorus fits one row of the box's width, or wrap evenly at the
     * smallest. Measured with the faces at the size last written (the
     * stylesheet's default before that); nothing is written before layout
     * (jsdom). The next single speaker starts their placement afresh.
     */
    private layoutChorus(body: HTMLElement): void {
        this.placementRun = null;
        this.portraitPlacement = { mode: 'above', size: STORY_PORTRAIT.size };
        this.applyPortraitPlacement(body, this.portraitPlacement);
        const compact = this.compact();
        const count = this.chorus().length;
        const row = this.chorusRow()?.nativeElement;
        const width = row ? this.chorusRowWidth(row) : null;
        if (!row || width === null) return;
        const layout = placeStoryChorus(count, width, compact);
        const size = `${layout.size}px`;
        if (row.style.getPropertyValue('--story-chorus-size') !== size) row.style.setProperty('--story-chorus-size', size);
        if (row.style.getPropertyValue('--story-chorus-gap') !== `${STORY_CHORUS.gap}px`) {
            row.style.setProperty('--story-chorus-gap', `${STORY_CHORUS.gap}px`);
        }
        // Caps the row at its balanced width, so a wrapped chorus splits evenly over its rows.
        const rowWidth = `${storyChorusRowWidth(layout)}px`;
        if (row.style.maxWidth !== rowWidth) row.style.maxWidth = rowWidth;
    }

    /**
     * The width the chorus row may fill, in design px: the body's, scaled by
     * a face's rendered size over its CSS size (the pane zoom, as in
     * `measurePortraitRoom`). Null before anything is laid out (jsdom).
     */
    private chorusRowWidth(row: HTMLElement): number | null {
        const face = row.firstElementChild;
        if (!face) return null;
        // The size the faces are drawn at now: what this wrote last, or the stylesheet's default.
        const css = parseFloat(row.style.getPropertyValue('--story-chorus-size')) || STORY_CHORUS_DEFAULT_SIZE;
        const scale = face.getBoundingClientRect().width / css;
        if (!(scale > 0)) return null;
        const width = this.storyBody().nativeElement.getBoundingClientRect().width / scale;
        return width > 0 ? width : null;
    }

    /**
     * The room the face has, in design px. Null when there is no face, or
     * nothing has been laid out (a detached box, jsdom), which leaves the
     * placement as it is.
     *
     * Every length is read as a client rect and divided by the face's own
     * rendered size over its CSS size. That ratio is the pane zoom
     * (`--ui-magnification`) by construction — including mid-way through
     * the entry animation's scale — so nothing here has to know how the
     * pane is zoomed.
     */
    private measurePortraitRoom(body: HTMLElement): StoryPortraitRoom | null {
        const portrait = this.portraitBox()?.nativeElement;
        const frame = portrait?.closest('.portrait-frame');
        if (!portrait || !frame) return null;
        const scale =
            portrait.getBoundingClientRect().width / this.portraitPlacement.size;
        if (!(scale > 0)) return null;
        const bodyRect = body.getBoundingClientRect();
        // How much taller the box is about to get: its content against the
        // scroll region that shows it. FrameHeightSmoother holds the frame at
        // its old height for a beat and then eases, and deciding on the held
        // height would dock the face part-way into the line.
        const region = body.parentElement?.getBoundingClientRect();
        const growth = region ? bodyRect.height - region.height : 0;
        const wrapper = body.closest('.cdk-global-overlay-wrapper');
        const view = this.documentRef.defaultView;
        const safeTop =
            wrapper && view
                ? wrapper.getBoundingClientRect().top +
                  (parseFloat(view.getComputedStyle(wrapper).paddingTop) || 0)
                : 0;
        const label = this.speakerName()?.nativeElement.getBoundingClientRect().width ?? 0;
        return {
            clearanceAbove: (frame.getBoundingClientRect().top - growth - safeTop) / scale,
            contentWidth: bodyRect.width / scale,
            labelWidth: label / scale,
        };
    }

    /** Placement → DOM. Writes only what changed (the frame watches classes). */
    private applyPortraitPlacement(body: HTMLElement, placement: StoryPortraitPlacement): void {
        const modes: StoryPortraitMode[] = ['docked', 'stacked', 'compact'];
        for (const mode of modes) {
            const on = placement.mode === mode;
            if (body.classList.contains(`portrait-${mode}`) !== on) {
                body.classList.toggle(`portrait-${mode}`, on);
            }
        }
        const size = placement.mode === 'above' ? '' : `${placement.size}px`;
        if (body.style.getPropertyValue('--story-portrait-size') !== size) {
            if (size) body.style.setProperty('--story-portrait-size', size);
            else body.style.removeProperty('--story-portrait-size');
        }
    }

    /**
     * Re-decide when the viewport changes (a phone rotating, a window
     * resized) and once the entry animation has finished: it scales the
     * pane, and a face that only just fits is measured a few px off while
     * it runs.
     */
    private watchViewport(): void {
        const view = this.documentRef.defaultView;
        if (!view) return;
        const onResize = (): void => this.layoutPortrait(true);
        const onAnimationEnd = (event: Event): void => {
            const host = this.storyBody().nativeElement.closest('cdk-dialog-container');
            if (event.target === host) this.layoutPortrait();
        };
        view.addEventListener('resize', onResize);
        this.documentRef.addEventListener('animationend', onAnimationEnd, true);
        inject(DestroyRef).onDestroy(() => {
            view.removeEventListener('resize', onResize);
            this.documentRef.removeEventListener('animationend', onAnimationEnd, true);
        });
    }

    /**
     * Put the current line's face in the reserved box.
     *
     * Order matters and is the whole point: the synchronous path runs first
     * so a portrait that is already resolved and decoded is on screen in the
     * SAME tick the line changed. Only a genuine miss goes async, and only a
     * change of SPEAKER blanks the box while it does — an emotion swap on the
     * same speaker keeps the face it has, because a face held a beat too long
     * is invisible and a hole is not.
     */
    private applyPortrait(): void {
        const chorus = this.chorus();
        if (chorus.length) {
            this.portraitUrl.set(null);
            this.portraitMissing.set(false);
            this.shownFace = null;
            this.applyChorus(chorus);
            void this.prefetchPortraitAt(this.index() + 1);
            return;
        }
        this.chorusFaces.set([]);
        const speaker = this.speaker();
        if (!speaker) {
            this.portraitUrl.set(null);
            this.portraitMissing.set(false);
            this.shownFace = null;
            return;
        }
        const face = faceKey(speaker);
        if (portraitIdOf(speaker) === null) {
            // A voice with no single face: the "?" face, at once.
            this.portraitUrl.set(null);
            this.portraitMissing.set(true);
        } else if (!this.applyPortraitSync(speaker)) {
            if (face !== this.shownFace) {
                this.portraitUrl.set(null);
                this.portraitMissing.set(false);
            }
            void this.loadPortrait();
        }
        this.shownFace = face;
        // Prefetch the NEXT line's portrait while this one is on screen, so
        // the swap after it can take the synchronous path above. Fired from
        // here rather than from the async load, or a line that resolved
        // instantly would prefetch nothing and break the chain it depends on.
        void this.prefetchPortraitAt(this.index() + 1);
    }

    /** True when the face could be shown without waiting on anything. */
    private applyPortraitSync(speaker: StorySpeaker): boolean {
        const url = this.peekPortraitUrl(speaker);
        if (url === null) return false;
        this.portraitUrl.set(url);
        this.portraitMissing.set(false);
        return true;
    }

    /** A speaker's face URL when it is already resolved and decoded, else null. */
    private peekPortraitUrl(speaker: StorySpeaker): string | null {
        const id = portraitIdOf(speaker);
        if (id === null) return null;
        try {
            const face = this.portraits.peekFace(id, speaker.variant, speaker.emotion);
            if (!face) return null;
            if (!this.portraits.isImageCached(id, face.variant, face.trait)) return null;
            return this.portraits.buildImageUrl(id, face.variant, face.trait);
        } catch {
            // A loader that cannot answer synchronously is not an error here;
            // the async path is the answer.
            return null;
        }
    }

    /**
     * A chorus line's faces, each the way a lone speaker's is put up: a face
     * already decoded at once, the "?" face at once for a voice with none,
     * and the rest as they load (blank until then, never "?" first). Each
     * keeps its own coat (`StorySpeaker.variant`), as `getFace` resolves
     * it for a lone speaker.
     */
    private applyChorus(chorus: readonly StorySpeaker[]): void {
        const faces = chorus.map((speaker): ChorusFace => {
            if (portraitIdOf(speaker) === null) return { url: null, missing: true };
            return { url: this.peekPortraitUrl(speaker), missing: false };
        });
        this.chorusFaces.set(faces);
        const shownIndex = this.index();
        const lines = this.lines();
        const current = (): boolean => this.index() === shownIndex && this.lines() === lines;
        faces.forEach((face, i) => {
            if (face.url !== null || face.missing) return;
            void this.resolveFace(chorus[i]).then(url => {
                if (!current()) return;
                this.chorusFaces.update(shown =>
                    shown.map((old, at) => (at === i ? { url, missing: url === null } : old)),
                );
            });
        });
    }

    /** A speaker's face URL once loaded, or null when it has none or fails (the "?" face). */
    private async resolveFace(speaker: StorySpeaker): Promise<string | null> {
        const id = portraitIdOf(speaker);
        if (id === null) return null;
        try {
            const face = await this.portraits.getFace(id, speaker.variant, speaker.emotion);
            if (!face) return null;
            await this.portraits.preloadTraits(id, face.variant, [face.trait]);
            return this.portraits.buildImageUrl(id, face.variant, face.trait);
        } catch {
            return null;
        }
    }

    private async loadPortrait(): Promise<void> {
        const speaker = this.speaker();
        const id = speaker ? portraitIdOf(speaker) : null;
        if (!speaker || id === null) {
            this.portraitUrl.set(null);
            this.portraitMissing.set(!!speaker);
            return;
        }
        const shownIndex = this.index();
        const lines = this.lines();
        // Ignore stale loads if the user already advanced past this line (or
        // a new batch replaced it)
        const current = (): boolean => this.index() === shownIndex && this.lines() === lines;
        try {
            const face = await this.portraits.getFace(id, speaker.variant, speaker.emotion);
            if (!face) {
                if (current()) this.showMissingFace();
                return;
            }
            await this.portraits.preloadTraits(id, face.variant, [face.trait]);
            if (current()) {
                this.portraitUrl.set(this.portraits.buildImageUrl(id, face.variant, face.trait));
                this.portraitMissing.set(false);
            }
        } catch {
            if (current()) this.showMissingFace();
        }
    }

    /** No face exists for this speaker, or it failed to load: the "?" face. */
    private showMissingFace(): void {
        this.portraitUrl.set(null);
        this.portraitMissing.set(true);
    }

    private async prefetchPortraitAt(index: number): Promise<void> {
        const raw = this.lines()[index];
        if (!raw || typeof raw === 'string') return;
        // A chorus's every face, or the one speaker's (and who cuts them off).
        const speakers = raw.chorus?.length ? raw.chorus : [raw.speaker, raw.cutOff].filter(who => who !== undefined);
        await Promise.all(
            speakers.map(async speaker => {
                const id = portraitIdOf(speaker);
                if (id === null) return;
                try {
                    const face = await this.portraits.getFace(id, speaker.variant, speaker.emotion);
                    if (!face) return;
                    await this.portraits.preloadTraits(id, face.variant, [face.trait]);
                } catch {
                    // Best-effort prefetch only
                }
            }),
        );
    }
}
