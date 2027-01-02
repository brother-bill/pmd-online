import { MediaMatcher } from '@angular/cdk/layout';
import { InputBindingsService } from '../../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../../../../shared/config/input-bindings.config';
import type { InputAction } from '../../../../../shared/config/input-bindings.config';
import { keyRouteNames, padRouteNames } from '../../../../../shared/lib/controls-labels/controls-labels';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { PmdTabStripComponent, type PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { SettingsTabMemory } from '../../../services/settings-tab-memory';
import {
    SETTINGS_TABS,
    SETTINGS_TAB_LABEL_KEYS,
    settingsLayoutFor,
    type SettingsLayout,
    type SettingsTab,
} from '../../../lib/settings-tabs';
import { MinecraftLinkRowComponent } from './minecraft-link-row.component';
import { DiscordLinkRowComponent } from './discord-link-row.component';
import { DiscordAccountRowComponent } from './discord-account-row.component';
import { SaveSlotsSectionComponent } from './save-slots-section.component';
import { UnstuckRowComponent } from '../../../../dungeon/ui/hud/unstuck-row.component';
import { VideoSettingsSectionComponent } from './video-settings-section.component';
import { AccountSettingsSectionComponent } from './account-settings-section.component';
import { AudioSettingsService } from '../../../../../core/services/audio-settings/audio-settings.service';
import { RhythmCalibrationService } from '../../../../rhythm/services/rhythm-calibration.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { TOUCH_BUTTON_SIZE_CHOICES, UiSettingsService, type ChatUi, type HudLayoutChoice, type OnScreenControls, type ReadLogAloud, type TouchButtonSize, type TouchFaceLayout, type TouchPad } from '../../../../../core/services/ui-settings/ui-settings.service';
import { PlayDataSharingService } from '../../../../../core/services/play-numbers/play-data-sharing.service';
import { FullscreenService } from '../../../../../core/services/fullscreen/fullscreen.service';
import { TouchDeviceService } from '../../../../../core/services/touch-device/touch-device.service';
import { ChatService } from '../../../../multiplayer/services/chat.service';
import { FriendMessagesService } from '../../../../multiplayer/services/friend-messages.service';
import { GuildMessagesService } from '../../../../multiplayer/services/guild-messages.service';
import { BuildVersionService } from '../../../../../core/services/build-version/build-version.service';
import type { AuthProviderName } from '@singularity/auth-contract';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { openIssueReport } from '../../../../../core/dialogs/issue-report.dialog';
import { ControlsDialogComponent } from '../controls-dialog/controls-dialog.component';
import { PAGE_RELOAD } from '../../../../../shared/lib/page/page-reload';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';
import {
    BrobotTransferService,
    linkStartKey,
} from '../../../../../core/services/transfer/brobot-transfer.service';
import {
    LibGameButtonDirective,
    LibGameCheckboxDirective,
    LibGameChoiceDirective,
    LibGameRadioDirective,
    LibGameRangeDirective,
    LibSoundFxService,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { UI_SFX_VOLUME } from '../../../../../shared/config/ui-sfx.config';
import {
    UI_PHONE_LAYOUT_QUERY,
    UI_SCALE_PREF_DEFAULT,
    UI_SCALE_PREF_MAX,
    UI_SCALE_PREF_MIN,
    UI_SCALE_PREF_STEP,
} from '../../../../../shared/config/ui-scale.config';
import {
    DEFAULT_GAME_LANGUAGE,
    GAME_LANGUAGES,
    GAME_LANGUAGE_NAMES,
    type GameLanguage,
    isGameLanguage,
} from '../../../../../shared/config/language.config';
import { trackMediaQuery } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { SETTINGS_DIALOG } from '../../../../../core/dialogs/settings.dialog';
import { injectDialogRef, provideDialog } from '../../../../../core/services/dialog/dialog-key';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import type { Provider } from '@angular/core';

/** A sign-in provider's own name, the same in every language. */
const PROVIDER_NAMES: Record<AuthProviderName, string> = { google: 'Google', twitch: 'Twitch', discord: 'Discord' };

/**
 * Main menu → Settings. Its rows are in tabs (owner 2026-12-06: "easier to
 * navigate than scrolling one long list"), `SETTINGS_TABS`: Account, Video,
 * Audio, Interface (size, motion, language, full screen, read aloud, chat),
 * Controls and Help (Unstuck, Report an issue, Credits, the build). The tabs
 * are the shared `PmdTabStripComponent`: a rail beside the panel where the
 * dialog has the room, a sideways-scrolling strip over it on a phone
 * (`settingsLayoutFor`), LB/RB and Q/E from anywhere in the dialog. Only the
 * selected tab's panel is built, and Settings opens on the tab the player
 * last left it on this session (`SettingsTabMemory`), the first time on the
 * account (`AccountSettingsSectionComponent`: the player card, signed in or
 * not, with Sign in / Sign out; the main menu has had no Account row of its
 * own since 2026-11-28). A row hidden when it does not apply (full screen,
 * Team Talk, Unstuck, the online rows) keeps its rule inside its tab; no tab
 * is ever left empty by one, since each has rows that always show.
 *
 * Every control applies live (music reacts while you
 * drag, the interface resizes under the dialog itself) and persists to
 * localStorage — audio via AudioSettingsService, UI size via
 * UiSettingsService, Video via GraphicsSettingsService
 * (`VideoSettingsSectionComponent`). The one exception is Language: it persists at once but
 * applies on the next boot, which "Restart now" starts.
 *
 * The rows are a grid, driven by DialogService's roving walk for every
 * input world (owner, 2026-11-04): Up/Down (arrows, W/S, d-pad) move between
 * rows, Left/Right change the focused slider or radio choice. Keyboard
 * Left/Right/Home/End are the native range input's own; the d-pad goes through
 * `DialogService.adjustFocusedRange` / `cycleFocusedRadio` (a real `input` /
 * `change` event); touch drags the thumb.
 */
@Component({
    selector: 'app-settings-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        LibGameRangeDirective,
        LibGameChoiceDirective,
        LibGameCheckboxDirective,
        LibGameRadioDirective,
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
        PmdScrollShellComponent,
        PmdTabStripComponent,
        MinecraftLinkRowComponent,
        DiscordLinkRowComponent,
        DiscordAccountRowComponent,
        SaveSlotsSectionComponent,
        UnstuckRowComponent,
        VideoSettingsSectionComponent,
        AccountSettingsSectionComponent,
    ],
    template: `
        <!-- The accessible name is the menu entry that opens it: the dialog
             has held audio, chat and the control reference for a while, and
             now interface size too — "Audio settings" named one section.
             scroll="child": the tabs stay put and only the panel scrolls. -->
        <app-pmd-dialog-frame [title]="t('common_settings')" scroll="child" [class.settings-wide]="layout() === 'wide'">

            <!-- Tabs (owner 2026-12-06): a rail beside the panel where the
                 dialog has the room, a sideways-scrolling strip over it on a
                 phone. LB/RB and Q/E cycle them from anywhere in the dialog
                 (PmdTabStripComponent). -->
            <div class="settings-layout" [class.wide]="layout() === 'wide'" [attr.data-layout]="layout()">
                <app-pmd-tab-strip
                    #strip="pmdTabStrip"
                    class="settings-tabs"
                    [tabs]="tabs()"
                    [selected]="tab()"
                    [orientation]="layout() === 'wide' ? 'vertical' : 'horizontal'"
                    [overflow]="layout() === 'wide' ? 'wrap' : 'scroll'"
                    [ariaLabel]="t('story.settings.tabs.label')"
                    (selectedChange)="selectTab($event)" />

                <app-pmd-scroll-shell class="settings-panel-shell">
                    <div
                        #panel
                        class="settings-panel"
                        appPmdDialogScroll
                        role="tabpanel"
                        [id]="strip.panelId(tab())"
                        [attr.aria-labelledby]="strip.tabId(tab())"
                        [attr.data-settings-tab]="tab()">
                        @switch (tab()) {
                        @case ('account') {
                        <!-- Account first (owner, 2026-11-10): signed in or
                             not, at a glance, and first in focus order. -->
                        <app-account-settings-section />

                        <!-- Player numbers (owner 2026-12-29), on until turned off. The hint says
                             no more than this on purpose: what is counted is the privacy
                             page's to list. Not in the community build, which sends nothing. -->
                        @if (online) {
                        <label libGameChoice class="toggle-row">
                            <input
                                id="share-play-data-toggle"
                                type="checkbox"
                                libGameCheckbox
                                aria-describedby="share-play-data-hint"
                                [checked]="playData.sharing()"
                                (change)="onSharePlayDataToggle($event)" />
                            <span class="toggle-label">{{ t('story.settings.playData.label') }}</span>
                            <span class="pct" aria-hidden="true">
                                {{ playData.sharing() ? t('story.settings.playData.on') : t('story.settings.playData.off') }}
                            </span>
                        </label>
                        <p id="share-play-data-hint" class="chat-hint account-hint">
                            {{ auth.isSignedIn() ? t('story.settings.playData.hint') : t('story.settings.playData.hintGuest') }}
                        </p>
                        <p class="chat-hint account-hint">
                            <a class="privacy-link" href="/privacy/" hreflang="en" target="_blank" rel="noopener"
                                data-testid="settings-privacy-link"
                                >{{ t('story.settings.playData.privacy') }}<span class="sr-only"> {{ t('story.settings.credits.newTab') }}</span></a
                            >
                        </p>
                        }

                        <!-- Sign-in methods, Twitch and Minecraft all need the server: the
                             community build (no server) has none of them, and the
                             account section at the top of this tab already says why. Discord follows
                             Minecraft: Bill's server is this server's community, so a
                             community build does not link it either. -->
                        @if (online) {
                        <h2 id="signin-methods-title" tabindex="-1" data-lib-focus-target class="title controls-title">{{ t('accountMethods.title') }}</h2>
                        @if (auth.isSignedIn()) {
                            @if (auth.identities(); as identities) {
                                <!-- Discord has a row of its own below (its badges, its words). -->
                                @if (listedIdentities().length) {
                                <ul class="identity-list" aria-labelledby="signin-methods-title">
                                    @for (identity of listedIdentities(); track identity.provider) {
                                        <li class="account-row">
                                            <span class="account-status">
                                                <strong>{{ providerName(identity.provider) }}</strong>
                                                <span class="identity-detail">{{ identity.displayName }}</span>
                                                <span class="identity-detail">{{ identity.email }}</span>
                                            </span>
                                            <button type="button" libGameBtn variant="secondary"
                                                [disabled]="identities.length <= 1"
                                                [attr.aria-disabled]="accountBusy() ? 'true' : null"
                                                [attr.aria-describedby]="identities.length <= 1 ? 'last-identity-reason' : null"
                                                (click)="unlink(identity.provider, $event)">{{ providerText('accountMethods.unlink', identity.provider) }}</button>
                                        </li>
                                    }
                                </ul>
                                }
                                @if (identities.length <= 1 && listedIdentities().length) {
                                    <p id="last-identity-reason" class="chat-hint account-hint">{{ t('accountMethods.lastIdentity') }}</p>
                                }
                                @if (auth.googleLinkAvailable() && !hasProvider('google')) {
                                    <div class="account-row">
                                        <button type="button" libGameBtn variant="secondary" [attr.aria-disabled]="accountBusy() ? 'true' : null"
                                            (click)="linkGoogle()">{{ t('accountMethods.linkGoogle') }}</button>
                                    </div>
                                }
                                <app-discord-account-row />
                            } @else {
                                <p class="chat-hint account-hint">{{ t('accountMethods.unknown') }}</p>
                            }
                        } @else {
                            <p class="chat-hint account-hint">{{ t('accountMethods.signedOut') }}</p>
                        }
                        <!-- Existing transfer linking is independent of sign-in readiness/profile loading. -->
                        <h2 class="title controls-title">{{ t('transfer.settings.title') }}</h2>
                        <div class="account-row">
                            <span id="twitch-status" class="account-status">{{ twitchStatus() }}</span>
                            @if (auth.isSignedIn()) {
                                <button type="button" libGameBtn variant="secondary" aria-describedby="twitch-status"
                                    [attr.aria-label]="t('accountMethods.linkTwitch')"
                                    [attr.aria-disabled]="accountBusy() ? 'true' : null" (click)="linkTwitch()">
                                    {{ auth.twitchLink() ? t('transfer.settings.relink') : t('transfer.link.button') }}
                                </button>
                            }
                        </div>
                        <p class="chat-hint account-hint">{{ t('transfer.settings.hint') }}</p>
                        <p class="chat-hint account-hint" role="status" aria-live="polite" aria-atomic="true">{{ linkNotice() }}</p>
                        <app-minecraft-link-row />
                        <app-discord-link-row />
                        }

                        <app-save-slots-section />
                        }
                        @case ('video') {
                        <!-- Video (#3531): the 3D views' quality, per device. -->
                        <!-- Video (#3531): the 3D views' quality, per device. -->
                        <app-video-settings-section />
                        }
                        @case ('audio') {
                        <h2 class="title controls-title">{{ t('story.settings.audio.title') }}</h2>

                        <div class="row">
                            <label for="vol-master">{{ t('story.settings.audio.master') }}</label>
                            <input
                                id="vol-master"
                                type="range"
                                libGameRange
                                min="0"
                                max="100"
                                step="5"
                                [value]="pct(settings.master())"
                                (input)="onMaster($event)" />
                            <span class="pct" aria-hidden="true">{{ pct(settings.master()) }}%</span>
                        </div>

                        <div class="row">
                            <label for="vol-music">{{ t('story.settings.audio.music') }}</label>
                            <input
                                id="vol-music"
                                type="range"
                                libGameRange
                                min="0"
                                max="100"
                                step="5"
                                [value]="pct(settings.music())"
                                (input)="onMusic($event)" />
                            <span class="pct" aria-hidden="true">{{ pct(settings.music()) }}%</span>
                        </div>

                        <div class="row">
                            <label for="vol-sfx">{{ t('story.settings.audio.sfx') }}</label>
                            <input
                                id="vol-sfx"
                                type="range"
                                libGameRange
                                min="0"
                                max="100"
                                step="5"
                                [value]="pct(settings.sfx())"
                                (input)="onSfx($event)" />
                            <span class="pct" aria-hidden="true">{{ pct(settings.sfx()) }}%</span>
                        </div>

                        <!-- Background mute (owner 2026-12-10, on by default): silent
                             while the page is hidden, another tab or a minimized
                             window (AudioSettingsService.muteInBackground). -->
                        <label libGameChoice class="toggle-row">
                            <input
                                id="mute-in-background-toggle"
                                type="checkbox"
                                libGameCheckbox
                                aria-describedby="mute-in-background-hint"
                                [checked]="settings.muteInBackground()"
                                (change)="onMuteInBackgroundToggle($event)" />
                            <span class="toggle-label">{{ t('story.settings.audio.backgroundLabel') }}</span>
                            <span class="pct" aria-hidden="true">
                                {{
                                    settings.muteInBackground()
                                        ? t('story.settings.audio.backgroundOn')
                                        : t('story.settings.audio.backgroundOff')
                                }}
                            </span>
                        </label>
                        <p id="mute-in-background-hint" class="chat-hint">
                            {{ t('story.settings.audio.backgroundHint') }}
                        </p>

                        <!-- The Stadium's audio delay (doc 72 §4), per device: a headset
                             or a TV that plays the music late makes every arrow look
                             early, and this holds the arrows back to match. -->
                        <div class="row">
                            <label for="rhythm-timing">{{ t('story.settings.audio.rhythmTiming') }}</label>
                            <input
                                id="rhythm-timing"
                                type="range"
                                libGameRange
                                [min]="rhythmTimingMin"
                                [max]="rhythmTimingMax"
                                [step]="rhythmTimingStep"
                                [value]="rhythmCalibration.offsetMs()"
                                [attr.aria-valuetext]="rhythmTimingText()"
                                aria-describedby="rhythm-timing-hint"
                                (input)="onRhythmTiming($event)" />
                            <span class="pct" aria-hidden="true">{{ rhythmTimingText() }}</span>
                        </div>
                        <p id="rhythm-timing-hint" class="chat-hint">{{ t('story.settings.audio.rhythmTimingHint') }}</p>
                        }
                        @case ('interface') {
                        <h2 class="title controls-title">{{ t('story.settings.interface.title') }}</h2>

                        <div class="row">
                            <label for="ui-scale">{{ t('story.settings.interface.scaleLabel') }}</label>
                            <input
                                id="ui-scale"
                                type="range"
                                libGameRange
                                [min]="scaleMinPct"
                                [max]="scaleMaxPct"
                                [step]="scaleStepPct"
                                [value]="scalePct()"
                                [attr.aria-valuetext]="scaleValueText()"
                                aria-describedby="ui-scale-hint"
                                (input)="onUiScale($event)" />
                            <span class="pct" aria-hidden="true">{{ scalePct() }}%</span>
                        </div>
                        <p id="ui-scale-hint" class="chat-hint scale-hint">
                            {{ t('story.settings.interface.scaleHint') }}
                        </p>
                        <div class="scale-actions">
                            <button
                                type="button"
                                libGameBtn variant="secondary"
                                [disabled]="scaleIsDefault()"
                                (click)="onResetScale()">
                                {{ t('story.settings.interface.scaleReset') }}
                            </button>
                        </div>
                        <!-- The slider announces itself natively on arrow keys; this is
                             for the changes that are NOT a keypress on the input — the
                             d-pad nudge DialogService dispatches, and a touch drag. -->
                        <p class="sr-only" role="status" aria-live="polite">{{ scaleAnnouncement() }}</p>

                        <!-- A toggle is one ngx-ui choice row: the whole row (box, words,
                             state) is the tap target, at least 44px tall, and wears the
                             focus ring while its box has focus. -->
                        <label libGameChoice class="toggle-row">
                            <input
                                id="reduce-motion-toggle"
                                type="checkbox"
                                libGameCheckbox
                                aria-describedby="reduce-motion-hint"
                                [checked]="uiSettings.reduceMotion()"
                                (change)="onReduceMotionToggle($event)" />
                            <span class="toggle-label">{{ t('story.settings.interface.motionLabel') }}</span>
                            <span class="pct" aria-hidden="true">
                                {{
                                    uiSettings.reduceMotion()
                                        ? t('story.settings.interface.motionOn')
                                        : t('story.settings.interface.motionOff')
                                }}
                            </span>
                        </label>
                        <p id="reduce-motion-hint" class="chat-hint">
                            {{ t('story.settings.interface.motionHint') }}
                        </p>

                        <label libGameChoice class="toggle-row">
                            <input
                                id="always-daytime-toggle"
                                type="checkbox"
                                libGameCheckbox
                                aria-describedby="always-daytime-hint"
                                [checked]="uiSettings.alwaysDaytime()"
                                (change)="onAlwaysDaytimeToggle($event)" />
                            <span class="toggle-label">{{ t('story.settings.interface.daytimeLabel') }}</span>
                            <span class="pct" aria-hidden="true">
                                {{
                                    uiSettings.alwaysDaytime()
                                        ? t('story.settings.interface.daytimeOn')
                                        : t('story.settings.interface.daytimeOff')
                                }}
                            </span>
                        </label>
                        <p id="always-daytime-hint" class="chat-hint">
                            {{ t('story.settings.interface.daytimeHint') }}
                        </p>

                        <!-- Native radios in ngx-ui choice rows, one name, one row: Tab
                             (and Up/Down, from the rows around it) lands on the checked
                             one, Left/Right (keys or d-pad) move the choice, Up/Down leave
                             the row (DialogService). The label sits above an even grid,
                             so the options line up at every width. Each name is in its
                             own language and says so (SC 3.1.2). -->
                        <div class="choice-group">
                            <span id="language-label" class="group-label">{{ t('story.settings.language.label') }}</span>
                            <div
                                class="choice-grid language-options"
                                role="radiogroup"
                                aria-labelledby="language-label"
                                aria-describedby="language-hint">
                                @for (language of languages; track language.code) {
                                    <label libGameChoice class="language-option" [attr.lang]="language.code">
                                        <input
                                            type="radio"
                                            libGameRadio
                                            name="pmd-language"
                                            [value]="language.code"
                                            [checked]="language.code === selectedLanguage()"
                                            (change)="onLanguage(language.code)" />
                                        <span class="language-name">{{ language.name }}</span>
                                    </label>
                                }
                            </div>
                        </div>
                        <p id="language-hint" class="chat-hint">
                            {{ t('story.settings.language.hint') }}
                        </p>
                        <!-- Always in the DOM (and never display:none), so the sentence
                             is announced when a pick makes a restart necessary. -->
                        <p class="language-pending" role="status" aria-live="polite">{{ languagePending() ? t('story.settings.language.pending') : '' }}</p>
                        @if (languagePending()) {
                            <div class="scale-actions">
                                <button type="button" libGameBtn variant="secondary" class="language-restart" (click)="restart()">
                                    {{ t('story.settings.language.restart') }}
                                </button>
                            </div>
                        }

                        <!-- Full screen (FullscreenService), touch screens only: a desktop
                             has its own (F11). Not in an install Android opened full
                             screen, which this row could not leave. iPhone Safari cannot
                             do it for a page, so there the row says to add the game to the
                             Home Screen instead, unless it already is there. -->
                        @if (fullScreenRow() === 'toggle') {
                            <label libGameChoice class="toggle-row">
                                <input
                                    id="full-screen-toggle"
                                    type="checkbox"
                                    libGameCheckbox
                                    aria-describedby="full-screen-hint"
                                    [checked]="fullscreen.active()"
                                    (change)="onFullScreenToggle($event)" />
                                <span class="toggle-label">{{ t('story.settings.interface.fullScreenLabel') }}</span>
                                <span class="pct" aria-hidden="true">
                                    {{
                                        fullscreen.active()
                                            ? t('story.settings.interface.fullScreenOn')
                                            : t('story.settings.interface.fullScreenOff')
                                    }}
                                </span>
                            </label>
                            <p id="full-screen-hint" class="chat-hint">
                                {{ t('story.settings.interface.fullScreenHint') }}
                            </p>
                            <!-- Always in the DOM, so the sentence is announced when the
                                 browser refuses (a controller's press is not a gesture
                                 it accepts: FullscreenService.toggle). -->
                            <p class="full-screen-refused" role="status" aria-live="polite">{{ fullScreenRefused() ? t('story.settings.interface.fullScreenRefused') : '' }}</p>
                        } @else if (fullScreenRow() === 'unsupported') {
                            <p id="full-screen-hint" class="chat-hint">
                                {{ t('story.settings.interface.fullScreenUnsupported') }}
                            </p>
                        }

                        <!-- Read battle log aloud (doc 69 §6.1): native radios like the
                             language row above, so Tab lands on the checked one and
                             Left/Right (keys or d-pad) move the choice. -->
                        <div class="choice-group read-aloud-row">
                            <span id="read-aloud-label" class="group-label">{{ t('story.settings.interface.readAloud.label') }}</span>
                            <div
                                class="choice-grid read-aloud-options"
                                role="radiogroup"
                                aria-labelledby="read-aloud-label"
                                aria-describedby="read-aloud-hint">
                                @for (choice of readAloudChoices; track choice.value) {
                                    <label libGameChoice>
                                        <input
                                            type="radio"
                                            libGameRadio
                                            name="pmd-read-aloud"
                                            [value]="choice.value"
                                            [checked]="choice.value === uiSettings.readLogAloud()"
                                            (change)="uiSettings.setReadLogAloud(choice.value)" />
                                        {{ t(choice.key) }}
                                    </label>
                                }
                            </div>
                        </div>
                        <p id="read-aloud-hint" class="chat-hint">
                            {{ t('story.settings.interface.readAloud.hint') }}
                        </p>

                        <!-- Chat: Show or Hide (owner 2026-12-06), for every player, chat
                             unlocked or not: Hide takes the dungeon's battle log too
                             (the log is the chat widget), and that log shows from the
                             first floor. Native radios like Read aloud above. -->
                        <h2 class="title controls-title">{{ t('story.chat.settingsTitle') }}</h2>
                        <div class="choice-group chat-ui-row">
                            <span id="chat-ui-label" class="group-label">{{ t('story.chat.ui.label') }}</span>
                            <div
                                class="choice-grid chat-ui-options"
                                role="radiogroup"
                                aria-labelledby="chat-ui-label"
                                aria-describedby="chat-ui-hint">
                                @for (choice of chatUiChoices; track choice.value) {
                                    <label libGameChoice>
                                        <input
                                            type="radio"
                                            libGameRadio
                                            name="pmd-chat-ui"
                                            [value]="choice.value"
                                            [checked]="choice.value === uiSettings.chatUi()"
                                            (change)="uiSettings.setChatUi(choice.value)" />
                                        {{ t(choice.key) }}
                                    </label>
                                }
                            </div>
                        </div>
                        <p id="chat-ui-hint" class="chat-hint">{{ t('story.chat.ui.hint') }}</p>

                        @if (movesBarOffered()) {
                            <!-- The moves on the dungeon's bar: the arrange mode's own
                                 choice (doc 116 §10), on everything but a phone, which
                                 keeps its one layout. -->
                            <div class="choice-group">
                                <span id="moves-bar-label" class="group-label">{{ t('dungeon.hud.arrange.settings.moves') }}</span>
                                <div
                                    class="choice-grid chat-ui-options"
                                    role="radiogroup"
                                    aria-labelledby="moves-bar-label"
                                    aria-describedby="moves-bar-hint">
                                    @for (hide of [false, true]; track hide) {
                                        <label libGameChoice>
                                            <input
                                                type="radio"
                                                libGameRadio
                                                name="pmd-moves-bar"
                                                [value]="hide"
                                                [checked]="hide === uiSettings.hudHidden('move-bar')"
                                                (change)="uiSettings.setHudHidden('move-bar', hide)" />
                                            {{ t(hide ? 'dungeon.hud.arrange.hide' : 'dungeon.hud.arrange.show') }}
                                        </label>
                                    }
                                </div>
                            </div>
                            <p id="moves-bar-hint" class="chat-hint">{{ t('dungeon.hud.arrange.settings.moves_hint') }}</p>
                        }

                        @if (hudLayoutOffered) {
                            <!-- The one way back for the chat and the dungeon's HUD
                                 (doc 116 §7), chat shown or not. Once pressed it is its
                                 own undo until the dialog closes, so it keeps focus. -->
                            <div class="scale-actions chat-layout-actions">
                                <button
                                    type="button"
                                    libGameBtn variant="secondary"
                                    class="hud-layout-reset"
                                    aria-describedby="hud-layout-reset-hint"
                                    [disabled]="!uiSettings.hudLayoutChosen() && !hudLayoutWas()"
                                    (click)="onResetHudLayout()">
                                    {{ t(hudLayoutUndoes() ? 'dungeon.hud.arrange.settings.undo' : 'dungeon.hud.arrange.settings.reset') }}
                                </button>
                            </div>
                            <p id="hud-layout-reset-hint" class="chat-hint">{{ t('dungeon.hud.arrange.settings.hint') }}</p>
                            <p class="hud-layout-reset-status" role="status" aria-live="polite">{{ hudLayoutSaid() }}</p>
                        } @else {
                            <!-- Reset chat position and size (#6128 item 4): only while the
                                 chat shows (Hide has no panel to put back), chat unlocked or
                                 not, since the dungeon log is the same panel. Disabled while
                                 the layout is already the default. The chat widget reads the
                                 signal live, so no reload. -->
                            @if (uiSettings.chatUi() === 'show') {
                                <div class="scale-actions chat-layout-actions">
                                    <button
                                        type="button"
                                        libGameBtn variant="secondary"
                                        class="chat-layout-reset"
                                        aria-describedby="chat-layout-reset-hint"
                                        [disabled]="uiSettings.chatLayout() === undefined"
                                        (click)="onResetChatLayout()">
                                        {{ t('story.chat.layoutReset.label') }}
                                    </button>
                                </div>
                                <p id="chat-layout-reset-hint" class="chat-hint">{{ t('story.chat.layoutReset.hint') }}</p>
                                <p class="chat-layout-reset-status" role="status" aria-live="polite">{{ chatLayoutResetAnnounced() && uiSettings.chatLayout() === undefined ? t('story.chat.layoutReset.done') : '' }}</p>
                            }

                            <!-- The dungeon's move bar, made narrow by its left edge (owner
                                 2026-12-31): the same way back. -->
                            <div class="scale-actions chat-layout-actions">
                                <button
                                    type="button"
                                    libGameBtn variant="secondary"
                                    class="move-bar-reset"
                                    [disabled]="!uiSettings.hudPiece('move-bar')?.widthEm"
                                    (click)="onResetMoveBar()">
                                    {{ t('dungeon.hud.bar.reset.label') }}
                                </button>
                            </div>
                            <p class="move-bar-reset-status" role="status" aria-live="polite">{{ moveBarResetAnnounced() && !uiSettings.hudPiece('move-bar')?.widthEm ? t('dungeon.hud.bar.reset.done') : '' }}</p>
                        }

                        <!-- The café's order slips, moved and sized the same way
                             (owner 2026-12-25), so their way back is beside the chat's. -->
                        <div class="scale-actions chat-layout-actions">
                            <button
                                type="button"
                                libGameBtn variant="secondary"
                                class="cafe-slips-reset"
                                aria-describedby="cafe-slips-reset-hint"
                                [disabled]="!uiSettings.panelsChosen()"
                                (click)="onResetCafeSlips()">
                                {{ t('story.restaurant.hud.slips.reset.label') }}
                            </button>
                        </div>
                        <p id="cafe-slips-reset-hint" class="chat-hint">{{ t('story.restaurant.hud.slips.reset.hint') }}</p>
                        <p class="cafe-slips-reset-status" role="status" aria-live="polite">{{ cafeSlipsResetAnnounced() && !uiSettings.panelsChosen() ? t('story.restaurant.hud.slips.reset.done') : '' }}</p>

                        <!-- Team Talk only while there is a chat to talk in: unlocked,
                             and shown. -->
                        @if (chat.chatEnabled() && uiSettings.chatUi() === 'show') {
                            <label libGameChoice class="toggle-row">
                                <input
                                    id="team-talk-toggle"
                                    type="checkbox"
                                    libGameCheckbox
                                    [checked]="chat.teamTalkOn()"
                                    (change)="onTeamTalkToggle($event)" />
                                <span class="toggle-label">{{ t('story.chat.teamtalk.label') }}</span>
                                <span class="pct" aria-hidden="true">
                                    {{ chat.teamTalkOn() ? t('story.chat.on') : t('story.chat.off') }}
                                </span>
                            </label>
                            <p class="chat-hint">{{ t('story.chat.settingsHint') }}</p>
                            <!-- What is kept of it, and what a tap on a line does: it was
                                 in the chat's own help until that went (doc 23 §4). -->
                            <p class="chat-hint chat-session-notice">{{ t('story.chat.sessionNotice') }}</p>
                        }

                        <!-- Friends chat (doc 84 §4.2, §4.4): the opt-in, off by default,
                             for a signed-in player whatever else chat is set to, since it
                             also decides who sees them online. The warning and Clear stay
                             with it either way: turning it off keeps the history. -->
                        @if (auth.isSignedIn()) {
                            <label libGameChoice class="toggle-row">
                                <input
                                    id="friend-messages-toggle"
                                    type="checkbox"
                                    libGameCheckbox
                                    aria-describedby="friend-messages-hint friend-messages-warning"
                                    [checked]="friendMessages.enabled()"
                                    (change)="onFriendMessagesToggle($event)" />
                                <span class="toggle-label">{{ t('story.chat.friends.label') }}</span>
                                <span class="pct" aria-hidden="true">
                                    {{ friendMessages.enabled() ? t('story.chat.on') : t('story.chat.off') }}
                                </span>
                            </label>
                            <p id="friend-messages-hint" class="chat-hint">{{ t('story.chat.friends.hint') }}</p>
                            <p id="friend-messages-warning" class="chat-hint">{{ t('story.chat.friends.historyNotice') }}</p>
                            <div class="scale-actions">
                                <button
                                    type="button"
                                    libGameBtn variant="secondary"
                                    class="friend-messages-clear"
                                    aria-describedby="friend-messages-warning"
                                    (click)="onClearFriendMessages()">
                                    {{ t('story.chat.friends.clear') }}
                                </button>
                            </div>
                            <p class="chat-layout-reset-status" role="status" aria-live="polite">{{ friendMessagesCleared() ? t('story.chat.friends.cleared') : '' }}</p>

                            <!-- The Guild channel (doc 102 §4, idea 3): off by default, on the
                                 same terms, since it also decides which guildmates see them
                                 around. Nothing said in it is kept, so there is nothing to clear. -->
                            <label libGameChoice class="toggle-row">
                                <input
                                    id="guild-chat-toggle"
                                    type="checkbox"
                                    libGameCheckbox
                                    aria-describedby="guild-chat-hint"
                                    [checked]="guildMessages.enabled()"
                                    (change)="onGuildChatToggle($event)" />
                                <span class="toggle-label">{{ t('story.chat.guild.label') }}</span>
                                <span class="pct" aria-hidden="true">
                                    {{ guildMessages.enabled() ? t('story.chat.on') : t('story.chat.off') }}
                                </span>
                            </label>
                            <p id="guild-chat-hint" class="chat-hint">{{ t('story.chat.guild.hint') }}</p>
                        }
                        }
                        @case ('controls') {
                        <h2 class="title controls-title">{{ t('story.settings.controls.title') }}</h2>
                        <!-- When the touch deck shows (UiSettingsService.onScreenControls):
                             native radios like Read battle log aloud. Only a touch screen
                             has a deck, so only a touch screen is offered the row.
                             Hidden with the shortcut, neither choice is in force, so
                             neither is checked, and picking one shows the deck again. -->
                        @if (touchDevice.isTouchDevice()) {
                            <div class="choice-group on-screen-controls-row">
                                <span id="on-screen-controls-label" class="group-label">{{ t('story.settings.controls.onScreen.label') }}</span>
                                <div
                                    class="choice-grid"
                                    role="radiogroup"
                                    aria-labelledby="on-screen-controls-label"
                                    aria-describedby="on-screen-controls-hint">
                                    @for (choice of onScreenControlsChoices; track choice.value) {
                                        <label libGameChoice>
                                            <input
                                                type="radio"
                                                libGameRadio
                                                name="pmd-on-screen-controls"
                                                [value]="choice.value"
                                                [checked]="!uiSettings.touchButtonsHidden() && choice.value === uiSettings.onScreenControls()"
                                                (change)="onOnScreenControls(choice.value)" />
                                            {{ t(choice.key) }}
                                        </label>
                                    }
                                </div>
                            </div>
                            <p id="on-screen-controls-hint" class="chat-hint">
                                {{ t('story.settings.controls.onScreen.hint') }}
                            </p>
                            <!-- What the deck steers with (UiSettingsService.touchPad): the
                                 floating stick by default, or a fixed D-pad in its place
                                 (player request #7600). The deck swaps at once. -->
                            <div class="choice-group touch-pad-row">
                                <span id="touch-pad-label" class="group-label">{{ t('story.settings.controls.touchPad.label') }}</span>
                                <div
                                    class="choice-grid"
                                    role="radiogroup"
                                    aria-labelledby="touch-pad-label"
                                    aria-describedby="touch-pad-hint">
                                    @for (choice of touchPadChoices; track choice.value) {
                                        <label libGameChoice>
                                            <input
                                                type="radio"
                                                libGameRadio
                                                name="pmd-touch-pad"
                                                [value]="choice.value"
                                                [checked]="choice.value === uiSettings.touchPad()"
                                                (change)="onTouchPad(choice.value)" />
                                            {{ t(choice.key) }}
                                        </label>
                                    }
                                </div>
                            </div>
                            <p id="touch-pad-hint" class="chat-hint">
                                {{ t('story.settings.controls.touchPad.hint') }}
                            </p>
                            <!-- Where the deck puts X, Y, A and B (UiSettingsService.touchFaceLayout):
                                 Nintendo by default, Xbox swaps the pairs. Each button keeps its
                                 letter and its action; only the position moves. -->
                            <div class="choice-group touch-face-layout-row">
                                <span id="touch-face-layout-label" class="group-label">{{ t('story.settings.controls.faceLayout.label') }}</span>
                                <div
                                    class="choice-grid"
                                    role="radiogroup"
                                    aria-labelledby="touch-face-layout-label"
                                    aria-describedby="touch-face-layout-hint">
                                    @for (choice of touchFaceLayoutChoices; track choice.value) {
                                        <label libGameChoice>
                                            <input
                                                type="radio"
                                                libGameRadio
                                                name="pmd-touch-face-layout"
                                                [value]="choice.value"
                                                [checked]="choice.value === uiSettings.touchFaceLayout()"
                                                (change)="onTouchFaceLayout(choice.value)" />
                                            {{ t(choice.key) }}
                                        </label>
                                    }
                                </div>
                            </div>
                            <p id="touch-face-layout-hint" class="chat-hint">
                                {{ t('story.settings.controls.faceLayout.hint') }}
                            </p>
                            <!-- How big the deck's stick and face buttons are, and which side
                                 each is on (doc 116 §6, owner 2027-01-01). Both apply at once. -->
                            <div class="choice-group touch-size-row">
                                <span id="touch-size-label" class="group-label">{{ t('story.settings.controls.touchSize.label') }}</span>
                                <div
                                    class="choice-grid"
                                    role="radiogroup"
                                    aria-labelledby="touch-size-label"
                                    aria-describedby="touch-size-hint">
                                    @for (size of touchButtonSizes; track size) {
                                        <label libGameChoice>
                                            <input
                                                type="radio"
                                                libGameRadio
                                                name="pmd-touch-size"
                                                [value]="size"
                                                [checked]="size === uiSettings.touchButtonSize()"
                                                (change)="onTouchButtonSize(size)" />
                                            {{ size }}%
                                        </label>
                                    }
                                </div>
                            </div>
                            <p id="touch-size-hint" class="chat-hint">
                                {{ t('story.settings.controls.touchSize.hint') }}
                            </p>
                            <label libGameChoice class="toggle-row">
                                <input
                                    id="touch-swap-toggle"
                                    type="checkbox"
                                    libGameCheckbox
                                    aria-describedby="touch-swap-hint"
                                    [checked]="uiSettings.touchSidesSwapped()"
                                    (change)="onTouchSidesSwapped($event)" />
                                <span class="toggle-label">{{ t('story.settings.controls.touchSwap.label') }}</span>
                                <span class="pct" aria-hidden="true">
                                    {{
                                        uiSettings.touchSidesSwapped()
                                            ? t('story.settings.interface.motionOn')
                                            : t('story.settings.interface.motionOff')
                                    }}
                                </span>
                            </label>
                            <p id="touch-swap-hint" class="chat-hint">
                                {{ t('story.settings.controls.touchSwap.hint') }}
                            </p>
                        }
                        <!-- A mouse click on the ground walks there (player request,
                             owner 2026-12-29); off, only a click on somebody or
                             something does. A finger walks either way. -->
                        <label libGameChoice class="toggle-row">
                            <input
                                id="mouse-walk-toggle"
                                type="checkbox"
                                libGameCheckbox
                                aria-describedby="mouse-walk-hint"
                                [checked]="uiSettings.mouseWalk()"
                                (change)="onMouseWalkToggle($event)" />
                            <span class="toggle-label">{{ t('story.settings.controls.mouseWalk.label') }}</span>
                            <span class="pct" aria-hidden="true">
                                {{
                                    uiSettings.mouseWalk()
                                        ? t('story.settings.interface.motionOn')
                                        : t('story.settings.interface.motionOff')
                                }}
                            </span>
                        </label>
                        <p id="mouse-walk-hint" class="chat-hint">
                            {{ t('story.settings.controls.mouseWalk.hint') }}
                        </p>
                        <!-- A left press while the right button aims attacks that way
                             (owner 2026-12-30). A chord of two mouse buttons has no
                             place in the key and pad bindings, so it is a switch. -->
                        <label libGameChoice class="toggle-row">
                            <input
                                id="mouse-attack-toggle"
                                type="checkbox"
                                libGameCheckbox
                                aria-describedby="mouse-attack-hint"
                                [checked]="uiSettings.mouseAttack()"
                                (change)="onMouseAttackToggle($event)" />
                            <span class="toggle-label">{{ t('story.settings.controls.mouseAttack.label') }}</span>
                            <span class="pct" aria-hidden="true">
                                {{
                                    uiSettings.mouseAttack()
                                        ? t('story.settings.interface.motionOn')
                                        : t('story.settings.interface.motionOff')
                                }}
                            </span>
                        </label>
                        <p id="mouse-attack-hint" class="chat-hint">
                            {{ t('story.settings.controls.mouseAttack.hint') }}
                        </p>
                        <!-- A dungeon HUD quick slot opens the stack's action list by
                             default; on, it uses the stack in one press (owner report
                             2026-12-04). Any device: Shift+1-8, a click and a tap all
                             reach the slots. -->
                        <label libGameChoice class="toggle-row">
                            <input
                                id="quick-slots-instant-toggle"
                                type="checkbox"
                                libGameCheckbox
                                aria-describedby="quick-slots-instant-hint"
                                [checked]="uiSettings.quickSlotsInstant()"
                                (change)="onQuickSlotsInstantToggle($event)" />
                            <span class="toggle-label">{{ t('story.settings.controls.quickSlotsInstant.label') }}</span>
                            <span class="pct" aria-hidden="true">
                                {{
                                    uiSettings.quickSlotsInstant()
                                        ? t('story.settings.interface.motionOn')
                                        : t('story.settings.interface.motionOff')
                                }}
                            </span>
                        </label>
                        <p id="quick-slots-instant-hint" class="chat-hint">
                            {{ t('story.settings.controls.quickSlotsInstant.hint') }}
                        </p>
                        <!-- A move that would catch a teammate asks first, once a
                             dungeon run; off, it never asks (owner request
                             2026-12-09). -->
                        <label libGameChoice class="toggle-row">
                            <input
                                id="warn-friendly-fire-toggle"
                                type="checkbox"
                                libGameCheckbox
                                aria-describedby="warn-friendly-fire-hint"
                                [checked]="uiSettings.warnFriendlyFire()"
                                (change)="onWarnFriendlyFireToggle($event)" />
                            <span class="toggle-label">{{ t('story.settings.controls.warnFriendlyFire.label') }}</span>
                            <span class="pct" aria-hidden="true">
                                {{
                                    uiSettings.warnFriendlyFire()
                                        ? t('story.settings.interface.motionOn')
                                        : t('story.settings.interface.motionOff')
                                }}
                            </span>
                        </label>
                        <p id="warn-friendly-fire-hint" class="chat-hint">
                            {{ t('story.settings.controls.warnFriendlyFire.hint') }}
                        </p>
                        <ul class="controls" [attr.aria-label]="t('story.settings.controls.referenceAria')">
                            @for (row of controlReference; track row.label) {
                                <li><span class="ctrl">{{ t(row.label) }}</span><span class="desc">{{ controlBinding(row) }}</span></li>
                            }
                        </ul>
                        <!-- The remap screen, opened over this dialog like the issue
                             report (Help), so closing it comes back here. -->
                        <div class="report-row">
                            <button type="button" libGameBtn variant="secondary" class="change-controls" (click)="openControls()">
                                {{ t('story.settings.controls.change') }}
                            </button>
                        </div>
                        }
                        @case ('help') {
                        <!-- No developer rows anywhere in Settings (owner
                             2026-11-14): every developer tool is in the Dev
                             tools hub (F3, the main menu's corner, the Tab
                             menu's Dev tools row). -->
                        <!-- Unstuck (moved here from the dungeon menu, owner 2026-11-03):
                             renders only while a floor is live. -->
                        <app-unstuck-row />

                        <!-- Doc 51 §6: the player's issue report, opened over this
                             dialog so closing it still leads back to where they were. -->
                        <div class="report-row">
                            <button type="button" libGameBtn variant="secondary" class="issue-report" (click)="openIssueReport()">
                                {{ t('story.issueReport.open') }}
                            </button>
                        </div>

                        <!-- Who made the game and everything it is built from, stacked
                             over this dialog like the issue report. Its table
                             is loaded on the press (openCredits). -->
                        <div class="report-row">
                            <button type="button" libGameBtn variant="secondary" class="credits-open" (click)="openCredits()">
                                {{ t('story.settings.credits.open') }}
                            </button>
                        </div>

                        <!-- The build, exactly enough for a bug report: the same string
                             as the main menu's corner, plus the two commits it was cut
                             from (only a deployed build records them). -->
                        <p class="version-line" data-testid="settings-build-version">
                            <span class="ctrl">{{ t('story.settings.version.label') }}</span>
                            <span class="desc">
                                {{ buildVersion.label() }}
                                @if (revisionText(); as revision) {
                                    <span class="version-revision">({{ revision }})</span>
                                }
                            </span>
                        </p>
                        }
                        }
                    </div>
                </app-pmd-scroll-shell>
            </div>

            <!-- How the rows move (DialogService): Up/Down walk them, Left/Right
                 change a slider or a choice. Not on touch, which has no arrows. -->
            @if (inputDevice.device() !== 'touch') {
                <p class="nav-hint" pmdDialogFooter>{{ t('story.settings.navHint') }}</p>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* 420px of rows beside a rail of tabs; a phone's cap narrows it,
               and settingsLayoutFor then puts the tabs over the rows. */
            app-pmd-dialog-frame {
                width: 560px;
            }

            /* With the rail beside the rows, ONE height for every tab (owner
               2026-12-10: the dialog grew and shrank on each tab switch, and
               the rail and the footer moved with it): the tallest tab's,
               capped to the screen. The tallest is Account, and it is always
               taller than the cap, so the height IS the cap: the frame's own
               max-height expression, restated as a height the way
               size="full" does. Measured in the e2e build (2026-12-10, a
               guest, pane px): Account's natural height 848 to 1013 against a
               cap of 331 to 382 at 2560x1440, 1920x1080, 1366x768 and
               1280x720; 973 against 442 at 1920x1080 with the smallest UI
               size; 1062 against 345 in Spanish at 1024x600. A tab
               shorter than that leaves room under its rows; a taller one
               scrolls inside the panel, the one scroller. Phone fill mode
               keeps its own height (the frame's column scrolls there), and
               the strip layout follows its content. */
            app-pmd-dialog-frame.settings-wide:not(.pmd-frame-fill) {
                height: calc(var(--pmd-dialog-room-h, 92dvh) * var(--ui-dialog-zoom-inv, 0.3333));
            }

            /* The body's one flex child under scroll="child": the tabs and
               the scrolling panel, a column on a phone, a row with room. */
            .settings-layout {
                flex: 1 1 auto;
                min-height: 0;
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-4);
            }

            .settings-layout.wide {
                flex-direction: row;
                align-items: stretch;
                gap: var(--ui-space-5);
            }

            .settings-tabs {
                flex: none;
            }

            /* The rail is as wide as its longest name, and no wider than a
               third of the dialog (a long translation wraps inside it). */
            .settings-layout.wide .settings-tabs {
                align-self: flex-start;
                max-width: 34%;
            }

            .settings-panel-shell {
                flex: 1 1 auto;
                min-width: 0;
                min-height: 0;
            }

            /* The one scroller (scroll="child", dialog-scroll-ownership.spec.ts). */
            .settings-panel {
                min-height: 0;
                overflow-y: auto;
                overscroll-behavior: contain;
            }

            /* Phone fill mode: the frame's column is the one scroller (the
               tabs, the panel and the footer go by together), so the panel
               is its content's height. A contained panel with nothing to
               scroll swallowed every drag that started on it, and the
               column never moved (nightly e2e, dialog-phone-fill). */
            app-pmd-dialog-frame.pmd-frame-fill .settings-panel {
                overflow: visible;
                overscroll-behavior: auto;
            }

            /* A tab's first heading opens the panel: no rule over it. */
            .settings-panel > .controls-title:first-child {
                margin-top: 0;
                border-top: 0;
            }

            .title {
                margin: 0 0 calc(14px * var(--ui-chrome, 1));
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .controls-title {
                margin-top: var(--ui-space-4);
                padding-top: var(--ui-space-5);
                border-top: 1px solid var(--pmd-divider);
            }

            .controls {
                list-style: none;
                margin: 0 0 var(--ui-space-5);
                padding: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .controls li {
                display: grid;
                grid-template-columns: 120px 1fr;
                gap: calc(10px * var(--ui-chrome, 1));
                padding: calc(3px * var(--ui-chrome, 1)) 0;
            }

            .controls .ctrl {
                color: var(--pmd-gold-bright);
            }

            .controls .desc {
                opacity: 0.85;
            }

            .nav-hint {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.85;
            }

            .version-line {
                display: grid;
                grid-template-columns: 120px 1fr;
                gap: calc(10px * var(--ui-chrome, 1));
                margin: 0 0 var(--ui-space-5);
                padding-top: var(--ui-space-5);
                border-top: 1px solid var(--pmd-divider);
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .version-line .ctrl {
                color: var(--pmd-gold-bright);
            }

            .version-line .desc {
                overflow-wrap: anywhere;
            }

            .version-revision {
                opacity: 0.85;
            }

            .report-row {
                display: flex;
                justify-content: flex-start;
                margin-bottom: var(--ui-space-5);
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .row {
                display: grid;
                grid-template-columns: 120px 1fr 48px;
                align-items: center;
                gap: calc(10px * var(--ui-chrome, 1));
                margin-bottom: var(--ui-space-5);
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            /* The look (gold accent, pointer, the focus ring) is libGameRange's. */
            .lib-game-range {
                width: 100%;
            }

            .pct {
                text-align: right;
                font-variant-numeric: tabular-nums;
            }

            /* A toggle row: ngx-ui's choice row (box, hit area, ring, hover),
               laid out as box, words, state. It stays inside the content box:
               the scroll region clips at that edge, ring included. It sits in
               the frame's flex column, where its explicit min-height would
               otherwise let it shrink below its own box: flex: none. */
            .toggle-row {
                flex: none;
                margin-bottom: var(--ui-space-5);
                padding: 0 var(--ui-space-3);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .toggle-label {
                flex: 1;
                min-width: 0;
            }

            /* A radio group: its label above an even grid of choice rows. */
            .choice-group {
                display: grid;
                gap: var(--ui-space-2);
                margin-bottom: var(--ui-space-5);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .choice-grid {
                display: grid;
                gap: var(--ui-space-2);
            }

            .choice-grid .lib-game-choice {
                padding: 0 var(--ui-space-3);
            }

            /* Three short names: three equal columns at every width. */
            .language-options {
                grid-template-columns: repeat(3, minmax(0, 1fr));
            }

            /* One type size to the eye: 日本語 is drawn by the system's CJK
               fallback, whose ideographs fill the whole em, while Pokemon-MD's
               capitals fill about 0.6 of it, so at the row's size the name
               stood half again as tall as English and Español. 0.8em brings
               it to their height. (font-size-adjust cannot do it: Chromium
               does not apply it to a system fallback font.) On a phone the
               text floor holds it at 12px, a little over their height. */
            .language-option:lang(ja) .language-name {
                font-size: max(var(--ui-text-floor, 0px), 0.8em);
            }

            /* Longer words: as many equal columns as fit, at least two. */
            .read-aloud-options,
            .chat-ui-options {
                grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5em), 1fr));
            }

            /* Hints hold the 12px phone floor: the pane's zoom drops toward 1
               on a narrow phone, and 10px of design type read at 10.8px on a
               360px screen. --ui-text-floor is 12 real px on a phone-sized
               screen and 0 elsewhere (styles.scss "Phone floors"), so on
               desktop 10px wins, as before. */
            .chat-hint {
                margin: calc(-1 * var(--ui-space-3)) 0 var(--ui-space-5);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                opacity: 0.7;
            }

            .scale-hint {
                margin-bottom: var(--ui-space-4);
            }

            .account-row {
                line-height: 1.5;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: calc(10px * var(--ui-chrome, 1));
                margin-bottom: var(--ui-space-5);
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .account-row .lib-game-btn:disabled,
            .account-row .lib-game-btn[aria-disabled='true'],
            .chat-hint.account-hint {
                opacity: 1;
            }

            .chat-hint.account-hint {
                line-height: 1.5;
            }

            /* The static page beside the game: a plain link, with a tap floor and room for the inset focus ring. */
            .privacy-link {
                display: inline-flex;
                align-items: center;
                box-sizing: border-box;
                min-width: var(--ui-target-min, 24px);
                min-height: var(--ui-target-min, 24px);
                padding: calc(6px * var(--ui-chrome, 1)) calc(8px * var(--ui-chrome, 1));
                color: var(--pmd-info);
                text-decoration: underline;
            }

            .identity-list {
                list-style: none;
                padding: 0;
            }

            .identity-detail {
                display: block;
                line-height: 1.5;
            }

            .account-status {
                min-width: 0;
                overflow-wrap: anywhere;
            }

            /* Styled like a hint but its own class: .chat-hint with a status
               role already names the account section's notice line. */
            .language-pending,
            .chat-layout-reset-status,
            .hud-layout-reset-status,
            .move-bar-reset-status,
            .cafe-slips-reset-status {
                margin: calc(-1 * var(--ui-space-3)) 0 var(--ui-space-5);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                opacity: 0.7;
            }

            .language-pending:empty,
            .chat-layout-reset-status:empty,
            .hud-layout-reset-status:empty,
            .move-bar-reset-status:empty,
            .cafe-slips-reset-status:empty {
                margin: 0;
            }

            /* The same status line, in the warning color: the request did not happen. */
            .full-screen-refused {
                margin: calc(-1 * var(--ui-space-3)) 0 var(--ui-space-5);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                color: var(--pmd-warn);
            }

            .full-screen-refused:empty {
                margin: 0;
            }

            .scale-actions {
                display: flex;
                justify-content: flex-start;
                margin-bottom: var(--ui-space-5);
                font-size: calc(13px * var(--ui-font-scale, 1));
            }
        `,
    ],
})
export class SettingsDialogComponent {
    protected readonly t = injectText();
    static readonly dialogKey = SETTINGS_DIALOG;

    protected readonly inputDevice = inject(InputDeviceService);
    private readonly inputBindings = inject(InputBindingsService);
    protected readonly dialogRef = injectDialogRef(SETTINGS_DIALOG);
    private readonly tabMemory = inject(SettingsTabMemory);

    /**
     * The strip's tabs. Every tab has rows that always show (the account
     * card, the quality picker, the volumes, the UI size, the control
     * reference, Report an issue), so none is ever empty and none is
     * dropped; a tab that could be emptied by the rules of the rows hidden
     * in it would be filtered out here. Labels are read once: the language
     * is fixed for the dialog's life (a pick applies on the next boot).
     */
    protected readonly tabs = computed<readonly PmdTab<SettingsTab>[]>(() =>
        SETTINGS_TABS.map(key => ({ key, label: this.t(SETTINGS_TAB_LABEL_KEYS[key]) })),
    );

    /** The tab on show: the one left this session (`SettingsTabMemory`), else the first. */
    protected readonly tab = computed<SettingsTab>(() => {
        const tabs = this.tabs();
        const last = this.tabMemory.last();
        return tabs.find(tab => tab.key === last)?.key ?? tabs[0].key;
    });

    /** Rail or strip, from the frame's width and the window's height (`settingsLayoutFor`). */
    protected readonly layout = signal<SettingsLayout>('wide');

    private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');

    /** The strip's `selectedChange`: remembered for the session, and the new panel starts at its top. */
    protected selectTab(tab: SettingsTab): void {
        this.tabMemory.last.set(tab);
        const panel = this.panel()?.nativeElement;
        if (panel) panel.scrollTop = 0;
    }

    /**
     * The layout follows the frame's own width (a phone held upright caps
     * it) and the window's height (a phone held sideways has no room for a
     * rail of six). The frame's width does not depend on the layout, so the
     * observer cannot flip it back and forth. A ResizeObserver callback, not
     * a render hook, for set-out-dialog's reason: a signal written from a
     * render hook the render depends on is a change-detection loop.
     */
    private observeLayout(): void {
        const host = this.element.nativeElement;
        const view = host.ownerDocument.defaultView;
        const Observer = view?.ResizeObserver;
        const frame = host.querySelector<HTMLElement>('app-pmd-dialog-frame');
        if (!view || !Observer || !frame) return;
        const measure = (): void => {
            const width = frame.clientWidth;
            if (width <= 0) return;
            const next = settingsLayoutFor(width, view.innerHeight);
            if (next !== this.layout()) this.layout.set(next);
        };
        const observer = new Observer(measure);
        observer.observe(frame);
        view.addEventListener('resize', measure);
        this.destroyRef.onDestroy(() => {
            observer.disconnect();
            view.removeEventListener('resize', measure);
        });
    }
    protected readonly settings = inject(AudioSettingsService);
    protected readonly rhythmCalibration = inject(RhythmCalibrationService);
    protected readonly rhythmTimingMin = BALANCE.stadiumClock.calibrationMinMs;
    protected readonly rhythmTimingMax = BALANCE.stadiumClock.calibrationMaxMs;
    protected readonly rhythmTimingStep = BALANCE.stadiumClock.calibrationStepMs;
    protected readonly uiSettings = inject(UiSettingsService);
    protected readonly playData = inject(PlayDataSharingService);
    protected readonly fullscreen = inject(FullscreenService);
    /** The browser turned down the last full-screen request; the row says why. */
    protected readonly fullScreenRefused = signal(false);
    /** Set by Reset chat position and size; the status line says the chat is back in its corner. */
    protected readonly chatLayoutResetAnnounced = signal(false);
    /** The café's order slips were put back in this dialog (the status line above). */
    protected readonly cafeSlipsResetAnnounced = signal(false);
    protected readonly moveBarResetAnnounced = signal(false);
    /** One reset for the chat and the HUD (doc 116 §7), in place of the chat's and the moves bar's. */
    protected readonly hudLayoutOffered = BALANCE.hudPieces.offered;
    private readonly phone = trackMediaQuery(inject(MediaMatcher), inject(DestroyRef), UI_PHONE_LAYOUT_QUERY);
    /** With the arrange mode, and for as long as the moves are hidden, so there is always a way back. */
    protected readonly movesBarOffered = computed(() => !this.phone() && (this.hudLayoutOffered || this.uiSettings.hudHidden('move-bar')));
    /** What this dialog's reset took away, until it is undone. */
    protected readonly hudLayoutWas = signal<HudLayoutChoice | null>(null);
    protected readonly hudLayoutUndoes = computed(() => this.hudLayoutWas() !== null && !this.uiSettings.hudLayoutChosen());
    private readonly hudLayoutDone = signal<'reset' | 'undone' | null>(null);
    protected readonly hudLayoutSaid = computed(() => {
        const done = this.hudLayoutDone();
        if (!done) return '';
        return this.t(done === 'reset' ? 'dungeon.hud.arrange.settings.done' : 'dungeon.hud.arrange.said.undone');
    });
    /** Both screen rows are for touch screens: the deck, and full screen (a desktop has F11). */
    protected readonly touchDevice = inject(TouchDeviceService);
    /**
     * What the full-screen row is (`FullscreenService`): the toggle, the
     * "add it to your Home Screen" note where a page cannot go full screen,
     * or nothing (a desktop, or an install already full screen or already
     * on the Home Screen).
     */
    protected readonly fullScreenRow = computed<'toggle' | 'unsupported' | null>(() => {
        if (!this.touchDevice.isTouchDevice() || this.fullscreen.installedFullScreen) return null;
        if (this.fullscreen.supported) return 'toggle';
        return this.fullscreen.installedStandalone ? null : 'unsupported';
    });
    protected readonly chat = inject(ChatService);
    protected readonly friendMessages = inject(FriendMessagesService);
    protected readonly guildMessages = inject(GuildMessagesService);
    /** Set by Clear message history; the status line under it says so. */
    protected readonly friendMessagesCleared = signal(false);
    protected readonly buildVersion = inject(BuildVersionService);
    private readonly trans = inject(TranslationService);
    private readonly soundFx = inject(LibSoundFxService);
    protected readonly auth = inject(PmdAuthService);
    /** False in the community build: no sign-in methods, Twitch or Minecraft rows. */
    protected readonly online = inject(ONLINE_FEATURES);
    private readonly injector = inject(Injector);
    private readonly brobot = inject(BrobotTransferService);
    private readonly dialogs = inject(DialogService);
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);
    private readonly reloadPage = inject(PAGE_RELOAD);
    private accountActionId = 0;
    private readonly accountAction = signal<{ id: number; version: number; userId: number | undefined; kind: 'link' | 'unlink' } | null>(null);
    protected readonly accountBusy = computed(() => {
        const action = this.accountAction();
        if (!action) return false;
        // These reactive projections change on signout or accepted new sign-in.
        return this.auth.isSignedIn() && this.isCurrentAccount(action);
    });

    private isCurrentAccount(action: { version: number; userId: number | undefined }): boolean {
        return !this.destroyRef.destroyed && action.version === this.auth.accountVersion &&
            (action.userId === undefined || action.userId === this.auth.user()?.id);
    }

    constructor() {
        if (this.online) void this.auth.loadAuthProviders();
        this.fullscreen.start();
        afterNextRender(() => this.observeLayout());
    }

    protected providerName(provider: AuthProviderName): string {
        return PROVIDER_NAMES[provider];
    }

    /** The sign-in methods the list shows: every one but Discord, which `DiscordAccountRowComponent` draws. */
    protected readonly listedIdentities = computed(() => (this.auth.identities() ?? []).filter(identity => identity.provider !== 'discord'));

    protected providerText(key: string, provider: AuthProviderName): string {
        return this.trans.instant(key, { provider: this.providerName(provider) }) as string;
    }

    protected hasProvider(provider: AuthProviderName): boolean {
        return this.auth.identities()?.some(identity => identity.provider === provider) === true;
    }

    protected async unlink(provider: AuthProviderName, event: Event): Promise<void> {
        const identities = this.auth.identities();
        if (this.accountBusy() || !identities || identities.length <= 1 || !this.hasProvider(provider)) return;
        const trigger = event.currentTarget as HTMLElement;
        const accountVersion = this.auth.accountVersion;
        const action = { id: ++this.accountActionId, version: accountVersion, userId: this.auth.user()?.id, kind: 'unlink' as const };
        this.accountAction.set(action);
        this.linkNotice.set('');
        try {
            const confirmed = await this.dialogs.confirm({
                title: this.providerText('accountMethods.confirmTitle', provider),
                body: this.providerText('accountMethods.confirmBody', provider),
                confirmLabel: this.providerText('accountMethods.unlink', provider),
                cancelLabel: this.t('authSignIn.cancel'), defaultTo: 'cancel',
            });
            if (!this.isCurrentAccount(action) || !confirmed || identities !== this.auth.identities()) return;
            const result = await this.auth.unlinkProvider(provider);
            if (!this.isCurrentAccount(action)) return;
            switch (result) {
                case 'unlinked': this.linkNotice.set(this.providerText('accountMethods.unlinked', provider)); break;
                case 'last_identity': this.linkNotice.set(this.t('accountMethods.lastIdentity')); break;
                case 'twitch_pokemon_away': this.linkNotice.set(this.t('accountMethods.pokemonAway')); break;
                case 'unavailable': this.linkNotice.set(this.t('accountMethods.unavailable')); break;
                case 'stale': break;
            }
        } finally {
            const ownsAction = this.accountAction() === action;
            if (ownsAction) this.accountAction.set(null);
            // CDK restores the trigger on cancel/refusal; successful unlink removes it.
            if (ownsAction && this.isCurrentAccount(action)) afterNextRender(() => {
                if (!this.isCurrentAccount(action) || action.id !== this.accountActionId || this.accountAction()) return;
                if (!trigger.isConnected) this.element.nativeElement.querySelector<HTMLElement>('#signin-methods-title')?.focus();
            }, { injector: this.injector });
        }
    }

    protected linkGoogle(): void {
        if (this.accountBusy() || !this.auth.user() || !this.auth.identities() ||
            !this.auth.googleLinkAvailable() || this.hasProvider('google')) return;
        const accountVersion = this.auth.accountVersion;
        const action = { id: ++this.accountActionId, version: accountVersion, userId: this.auth.user()?.id, kind: 'link' as const };
        this.accountAction.set(action);
        this.linkNotice.set('');
        try {
            // A cookie-session navigation: it either leaves the page or says why not.
            this.auth.linkGoogle();
            if (!this.isCurrentAccount(action)) return;
            if (this.auth.flowResult() === 'provider_unavailable') this.linkNotice.set(this.t('accountMethods.unavailable'));
            if (this.auth.flowResult() === 'not_configured') this.linkNotice.set(this.t('authSignIn.notConfigured'));
        } finally { if (this.accountAction() === action) this.accountAction.set(null); }
    }

    /** A link start that did not leave the page, and why. */
    protected readonly linkNotice = signal('');

    /**
     * "Twitch: linked as <login>" / "not linked" (doc 46 §4). A method, not a
     * `computed`, for the same reason as `scaleValueText`: the language is not
     * a signal. The profile is what knows the link, so a session whose profile
     * has not answered yet (offline, or still booting) says it cannot tell
     * rather than claiming "not linked".
     */
    protected twitchStatus(): string {
        if (!this.auth.isSignedIn()) return this.t('transfer.settings.signedOut');
        if (!this.auth.user()) return this.t('transfer.settings.unknown');
        const link = this.auth.twitchLink();
        return link
            ? (this.trans.instant('transfer.settings.linkedAs', { login: link.login }) as string)
            : this.t('transfer.settings.notLinked');
    }

    /**
     * The same flow the storage pane starts. The transfer service is fetched
     * on the press rather than injected up front: it brings the save and sync
     * services with it, and a settings dialog that only ever adjusts a slider
     * has no business constructing them.
     */
    protected async linkTwitch(): Promise<void> {
        if (this.accountBusy() || !this.auth.isSignedIn()) return;
        const accountVersion = this.auth.accountVersion;
        const action = { id: ++this.accountActionId, version: accountVersion, userId: this.auth.user()?.id, kind: 'link' as const };
        this.accountAction.set(action);
        this.linkNotice.set('');
        let navigating = false;
        try {
            const outcome = await this.brobot.startTwitchLink();
            if (!this.isCurrentAccount(action)) return;
            navigating = outcome === 'navigating';
            if (outcome !== 'navigating') this.linkNotice.set(this.t(linkStartKey(outcome)));
        } finally {
            if (!navigating && this.accountAction() === action) this.accountAction.set(null);
        }
    }

    /** The Controls reference: what each action is, and its binding on the device in hand. */
    protected readonly controlReference = CONTROL_REFERENCE;

    protected controlBinding(row: ControlReferenceRow): string {
        const touch = this.uiSettings.touchPad() === 'dpad' ? (row.touchDpad ?? row.touch) : row.touch;
        const key = { keyboard: row.keyboard, gamepad: row.gamepad, touch }[this.inputDevice.device()];
        if (!key) return '';
        if (!row.action || this.inputDevice.isTouch()) return this.t(key);
        // A binding the player can change: the line names the one it has now.
        const t = (k: string, params?: object) => String(this.trans.instant(k, params));
        const map = this.inputBindings.bindings();
        const routes =
            this.inputDevice.device() === 'gamepad'
                ? padRouteNames(map, row.action, t, this.inputDevice.padFamily())
                : keyRouteNames(map, row.action, t);
        return t(key, { route: routes.join(', ') || t('story.controls.none') });
    }

    /** "Read battle log aloud" choices (doc 69 §6.1), in order. */
    protected readonly onScreenControlsChoices: readonly { value: OnScreenControls; key: string }[] = [
        { value: 'auto', key: 'story.settings.controls.onScreen.auto' },
        { value: 'always', key: 'story.settings.controls.onScreen.always' },
    ];
    /** "Touch controls" choices, in order: Stick (the default) first. */
    protected readonly touchPadChoices: readonly { value: TouchPad; key: string }[] = [
        { value: 'stick', key: 'story.settings.controls.touchPad.stick' },
        { value: 'dpad', key: 'story.settings.controls.touchPad.dpad' },
    ];
    /** "Touch button layout" choices, in order: Nintendo (the default) first. */
    protected readonly touchFaceLayoutChoices: readonly { value: TouchFaceLayout; key: string }[] = [
        { value: 'nintendo', key: 'story.settings.controls.faceLayout.nintendo' },
        { value: 'xbox', key: 'story.settings.controls.faceLayout.xbox' },
    ];
    /** "Touch button size" choices, smallest first. */
    protected readonly touchButtonSizes = TOUCH_BUTTON_SIZE_CHOICES;
    protected readonly chatUiChoices: readonly { value: ChatUi; key: string }[] = [
        { value: 'show', key: 'story.chat.ui.show' },
        { value: 'hide', key: 'story.chat.ui.hide' },
    ];

    protected readonly readAloudChoices: readonly { value: ReadLogAloud; key: string }[] = [
        { value: 'off', key: 'story.settings.interface.readAloud.off' },
        { value: 'important', key: 'story.settings.interface.readAloud.important' },
        { value: 'everything', key: 'story.settings.interface.readAloud.everything' },
    ];

    /** The picker's options, each named in its own language. */
    protected readonly languages = GAME_LANGUAGES.map(code => ({
        code,
        name: GAME_LANGUAGE_NAMES[code],
    }));

    /**
     * The pack this session is running in. Fixed for the dialog's life: a
     * pick is applied by a boot, never live (see `UiSettingsService.language`).
     */
    private readonly activeLanguage: GameLanguage = (() => {
        const current = this.trans.getCurrentLang();
        return isGameLanguage(current) ? current : DEFAULT_GAME_LANGUAGE;
    })();

    /** The saved pick, or — before there is one — what is running now. */
    protected readonly selectedLanguage = computed(
        () => this.uiSettings.language() ?? this.activeLanguage,
    );

    /** A pick that the running game is not in yet: offer the restart. */
    protected readonly languagePending = computed(
        () => this.selectedLanguage() !== this.activeLanguage,
    );

    protected onLanguage(language: GameLanguage): void {
        this.uiSettings.setLanguage(language);
        this.blip();
    }

    /** Applies the pick the only way it can be: by booting again in it. */
    protected restart(): void {
        this.reloadPage();
    }

    /**
     * The slider works in whole percent, like the Audio tab's volume rows — so
     * the step grid is expressed there too and DialogService's d-pad nudge
     * (which reads min/max/step off the element) lands on exact steps.
     */
    protected readonly scaleMinPct = Math.round(UI_SCALE_PREF_MIN * 100);
    protected readonly scaleMaxPct = Math.round(UI_SCALE_PREF_MAX * 100);
    protected readonly scaleStepPct = Math.round(UI_SCALE_PREF_STEP * 100);

    protected readonly scalePct = computed(() => this.pct(this.uiSettings.scale()));
    protected readonly scaleIsDefault = computed(
        () => this.uiSettings.scale() === UI_SCALE_PREF_DEFAULT,
    );

    /**
     * What a screen reader reads for the slider itself — "125%", not the
     * bare "125" the raw value would give — with the default called out so
     * "where was I before I started fiddling" is answerable without sight.
     *
     * A method rather than a `computed`, like `t()` beside it: the lookup
     * depends on the active language, which is not a signal here, so a
     * cached value would outlive a language switch.
     */
    protected scaleValueText(): string {
        // Keys spelled out rather than assembled: validate-story-keys.ts
        // scans for string literals, and a template literal built out of a
        // ternary is invisible to it.
        return this.scaleText(
            this.scaleIsDefault()
                ? 'story.settings.interface.scaleValueDefault'
                : 'story.settings.interface.scaleValue',
        );
    }

    /** The live-region sentence, for changes that aren't a keypress. */
    protected scaleAnnouncement(): string {
        return this.scaleText(
            this.scaleIsDefault()
                ? 'story.settings.interface.scaleAnnounceDefault'
                : 'story.settings.interface.scaleAnnounce',
        );
    }

    private scaleText(key: string): string {
        return this.trans.instant(key, { pct: this.scalePct() }) as string;
    }

    /**
     * The commits, as short SHAs — or null for a local build, which records
     * none. A method for the same reason as `scaleValueText`: the language
     * is not a signal.
     */
    protected revisionText(): string | null {
        const revision = this.buildVersion.shortRevision();
        if (!revision?.singularity) return null;
        return revision.app
            ? (this.trans.instant('story.settings.version.revision', {
                  singularity: revision.singularity,
                  app: revision.app,
              }) as string)
            : (this.trans.instant('story.settings.version.revisionSingularity', {
                  singularity: revision.singularity,
              }) as string);
    }

    protected openIssueReport(): void {
        openIssueReport(this.dialogs);
    }

    /** The Credits screen, stacked over Settings so closing it lands back here. */
    protected async openCredits(): Promise<void> {
        // Loaded on demand: the credits table is ~42 KB the title screen never
        // needs, and the boot path has a size cap (scripts/boot-js.mjs).
        const { openCredits } = await import(
            '../../../../../shared/components/dialog/credits-dialog/credits-dialog.component'
        );
        openCredits(this.dialogs);
    }

    /** Keyboard and pad remapping, stacked over Settings rather than replacing it. */
    protected openControls(): void {
        this.dialogs.open(ControlsDialogComponent);
    }

    protected onMuteInBackgroundToggle(event: Event): void {
        this.settings.setMuteInBackground((event.target as HTMLInputElement).checked);
        this.blip();
    }

    protected onReduceMotionToggle(event: Event): void {
        this.uiSettings.setReduceMotion((event.target as HTMLInputElement).checked);
        this.blip();
    }

    protected onSharePlayDataToggle(event: Event): void {
        this.playData.setSharing((event.target as HTMLInputElement).checked);
        this.blip();
    }

    protected onAlwaysDaytimeToggle(event: Event): void {
        this.uiSettings.setAlwaysDaytime((event.target as HTMLInputElement).checked);
        this.blip();
    }

    protected onQuickSlotsInstantToggle(event: Event): void {
        this.uiSettings.setQuickSlotsInstant((event.target as HTMLInputElement).checked);
        this.blip();
    }

    protected onMouseWalkToggle(event: Event): void {
        this.uiSettings.setMouseWalk((event.target as HTMLInputElement).checked);
        this.blip();
    }

    protected onMouseAttackToggle(event: Event): void {
        this.uiSettings.setMouseAttack((event.target as HTMLInputElement).checked);
        this.blip();
    }

    protected onWarnFriendlyFireToggle(event: Event): void {
        this.uiSettings.setWarnFriendlyFire((event.target as HTMLInputElement).checked);
        this.blip();
    }

    protected onOnScreenControls(value: OnScreenControls): void {
        this.uiSettings.setOnScreenControls(value);
        this.blip();
    }

    protected onTouchPad(value: TouchPad): void {
        this.uiSettings.setTouchPad(value);
        this.blip();
    }

    protected onTouchFaceLayout(value: TouchFaceLayout): void {
        this.uiSettings.setTouchFaceLayout(value);
        this.blip();
    }

    protected onTouchButtonSize(value: TouchButtonSize): void {
        this.uiSettings.setTouchButtonSize(value);
        this.blip();
    }

    protected onTouchSidesSwapped(event: Event): void {
        this.uiSettings.setTouchSidesSwapped((event.target as HTMLInputElement).checked);
        this.blip();
    }

    /**
     * The browser may refuse (a controller's press, a policy), so the box is
     * put back to what the browser says rather than to what the player
     * pressed, and a refusal says why under the row.
     */
    protected async onFullScreenToggle(event: Event): Promise<void> {
        const box = event.target as HTMLInputElement;
        const done = await this.fullscreen.toggle();
        box.checked = this.fullscreen.active();
        this.fullScreenRefused.set(!done);
        this.blip();
    }

    protected onTeamTalkToggle(event: Event): void {
        void this.chat.setTeamTalkOn((event.target as HTMLInputElement).checked);
        this.blip();
    }

    protected onFriendMessagesToggle(event: Event): void {
        void this.friendMessages.setEnabled((event.target as HTMLInputElement).checked);
        this.blip();
    }

    protected onGuildChatToggle(event: Event): void {
        void this.guildMessages.setEnabled((event.target as HTMLInputElement).checked);
        this.blip();
    }

    protected async onClearFriendMessages(): Promise<void> {
        this.friendMessagesCleared.set(false);
        const accountVersion = this.auth.accountVersion;
        const confirmed = await this.dialogs.confirm({
            title: this.t('story.chat.friends.clearTitle'),
            body: this.t('story.chat.friends.clearBody'),
            confirmLabel: this.t('story.chat.friends.clearConfirm'),
            cancelLabel: this.t('story.chat.friends.clearCancel'),
            defaultTo: 'cancel',
        });
        // The answer was about the account that was asked.
        if (!confirmed || accountVersion !== this.auth.accountVersion) return;
        this.friendMessages.clearAll();
        this.friendMessagesCleared.set(true);
    }

    protected pct(value: number): number {
        return Math.round(value * 100);
    }

    private read(event: Event): number {
        return Number((event.target as HTMLInputElement).value) / 100;
    }

    protected onMaster(event: Event): void {
        this.settings.setMaster(this.read(event));
        this.blip();
    }

    protected onMusic(event: Event): void {
        this.settings.setMusic(this.read(event));
    }

    /** "+20 ms" / "0 ms": a method, like `scaleValueText`, so a language switch re-reads it. */
    protected rhythmTimingText(): string {
        const ms = this.rhythmCalibration.offsetMs();
        return this.trans.instant('story.settings.audio.rhythmTimingValue', { ms: ms > 0 ? `+${ms}` : String(ms) }) as string;
    }

    protected onRhythmTiming(event: Event): void {
        const value = Number((event.target as HTMLInputElement).value);
        this.rhythmCalibration.set(value);
    }

    protected onSfx(event: Event): void {
        this.settings.setSfx(this.read(event));
        this.blip();
    }

    protected onUiScale(event: Event): void {
        this.uiSettings.setScale(this.read(event));
        this.blip();
    }

    protected onResetScale(): void {
        this.uiSettings.resetScale();
        this.blip();
    }

    protected onResetChatLayout(): void {
        this.uiSettings.resetChatLayout();
        this.chatLayoutResetAnnounced.set(true);
        this.afterPanelReset();
    }

    protected onResetCafeSlips(): void {
        this.uiSettings.resetPanels();
        this.cafeSlipsResetAnnounced.set(true);
        this.afterPanelReset();
    }

    protected onResetMoveBar(): void {
        this.uiSettings.setHudPiece('move-bar', { widthEm: undefined });
        this.moveBarResetAnnounced.set(true);
        this.afterPanelReset();
    }

    protected onResetHudLayout(): void {
        const was = this.hudLayoutUndoes() ? this.hudLayoutWas() : null;
        if (was) this.uiSettings.restoreHudLayout(was);
        this.hudLayoutWas.set(was ? null : this.uiSettings.resetHudLayout());
        this.hudLayoutDone.set(was ? 'undone' : 'reset');
        this.blip();
    }

    private afterPanelReset(): void {
        this.blip();
        // The press disables the button, and a disabled button drops focus to
        // the page: keep the keyboard or pad cursor in the Chat section, on
        // the Show / Hide choice just above.
        this.element.nativeElement.querySelector<HTMLElement>('input[name="pmd-chat-ui"]:checked')?.focus();
    }

    /** Audible preview at the new level (music previews itself live). */
    private blip(): void {
        this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
    }
}

/** `SETTINGS_DIALOG` is this component. Provided once, in `app.config.ts`. */
export function provideSettingsDialog(): Provider {
    return provideDialog(SettingsDialogComponent);
}

/** One row of the Controls reference: the action's name, and a binding per device (null: none there). */
interface ControlReferenceRow {
    label: string;
    keyboard: string | null;
    gamepad: string | null;
    touch: string | null;
    /** The touch binding while the deck draws a D-pad, where it differs. */
    touchDpad?: string;
    /** The binding a keyboard's and a pad's line name as `{{route}}`; touch keeps its own line. */
    action?: InputAction;
}

const CONTROL_REFERENCE: readonly ControlReferenceRow[] = [
    {
        label: 'story.settings.controls.ref.move.label',
        keyboard: 'story.settings.controls.ref.move.keyboard',
        gamepad: 'story.settings.controls.ref.move.gamepad',
        touch: 'story.settings.controls.ref.move.touch',
        touchDpad: 'story.settings.controls.ref.move.touchDpad',
    },
    {
        label: 'story.settings.controls.ref.attack.label',
        keyboard: 'story.settings.controls.ref.attack.keyboard',
        gamepad: 'story.settings.controls.ref.attack.gamepad',
        touch: 'story.settings.controls.ref.attack.touch',
    },
    // Talk / Interact (owner 2026-12-02: a player opened Options looking
    // for how to talk to Smeargle and found nothing). E, Space or Ⓧ in a
    // town, E, Space or Ⓐ on a floor while the prompt names somebody, and
    // the walk-up prompt itself is a control on every map and device.
    {
        label: 'story.settings.controls.ref.talk.label',
        keyboard: 'story.settings.controls.ref.talk.keyboard',
        gamepad: 'story.settings.controls.ref.talk.gamepad',
        touch: 'story.settings.controls.ref.talk.touch',
    },
    // Walk on the map (owner 2026-12-04): a click or a tap on the minimap,
    // or its cursor by Shift+M or L3, the arrows or the d-pad, and Enter or Ⓐ.
    {
        label: 'story.settings.controls.ref.mapWalk.label',
        keyboard: 'story.settings.controls.ref.mapWalk.keyboard',
        gamepad: 'story.settings.controls.ref.mapWalk.gamepad',
        touch: 'story.settings.controls.ref.mapWalk.touch',
    },
    // The two quick wheels (#6105, owner 2026-12-09): LT (Q, the L pill)
    // fans out the moves, RT (the R pill) the eight quick slots, and the
    // keyboard presses a slot straight away with Shift+1-8.
    {
        label: 'story.settings.controls.ref.quickMoves.label',
        keyboard: 'story.settings.controls.ref.quickMoves.keyboard',
        gamepad: 'story.settings.controls.ref.quickMoves.gamepad',
        touch: 'story.settings.controls.ref.quickMoves.touch',
    },
    {
        label: 'story.settings.controls.ref.quickItems.label',
        keyboard: 'story.settings.controls.ref.quickItems.keyboard',
        gamepad: 'story.settings.controls.ref.quickItems.gamepad',
        touch: 'story.settings.controls.ref.quickItems.touch',
    },
    {
        label: 'story.settings.controls.ref.menu.label',
        keyboard: 'story.settings.controls.ref.menu.keyboard',
        gamepad: 'story.settings.controls.ref.menu.gamepad',
        touch: 'story.settings.controls.ref.menu.touch',
    },
    {
        label: 'story.settings.controls.ref.aim.label',
        keyboard: 'story.settings.controls.ref.aim.keyboard',
        gamepad: 'story.settings.controls.ref.aim.gamepad',
        touch: 'story.settings.controls.ref.aim.touch',
    },
    {
        label: 'story.settings.controls.ref.run.label',
        keyboard: 'story.settings.controls.ref.run.keyboard',
        gamepad: 'story.settings.controls.ref.run.gamepad',
        touch: 'story.settings.controls.ref.run.touch',
    },
    // Rest (`rest-hold.ts`): on touch since the player report of 2026-12-27,
    // on every device since it can be changed (owner 2026-12-30), so a
    // keyboard and a pad read the binding it has now.
    {
        label: 'story.settings.controls.ref.wait.label',
        keyboard: 'story.settings.controls.ref.wait.bound',
        gamepad: 'story.settings.controls.ref.wait.bound',
        touch: 'story.settings.controls.ref.wait.touch',
        action: INPUT_ACTIONS.DUNGEON_REST,
    },
    {
        label: 'story.settings.controls.ref.history.label',
        keyboard: 'story.settings.controls.ref.history.keyboard',
        gamepad: null,
        touch: null,
    },
    // The quick mute (owner 2026-12-06): Ctrl+M or Cmd+M, a pad button only
    // once the player binds one, and the HUD dock's speaker to turn it back
    // on by touch (`MuteShortcutComponent`).
    {
        label: 'story.settings.controls.ref.mute.label',
        keyboard: 'story.settings.controls.ref.mute.keyboard',
        gamepad: 'story.settings.controls.ref.mute.gamepad',
        touch: 'story.settings.controls.ref.mute.touch',
    },
    // The performance overlay (owner 2026-12-21, `PerformanceOverlayComponent`).
    {
        label: 'story.settings.controls.ref.performance.label',
        keyboard: 'story.settings.controls.ref.performance.keyboard',
        gamepad: 'story.settings.controls.ref.performance.gamepad',
        touch: 'story.settings.controls.ref.performance.touch',
    },
];
