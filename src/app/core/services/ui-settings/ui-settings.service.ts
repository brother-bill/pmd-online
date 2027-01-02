import { computed, Injectable, signal } from '@angular/core';
import {
    UI_SCALE_PREF_DEFAULT,
    clampUiScalePref,
} from '../../../shared/config/ui-scale.config';
import { setReducedMotionOverride, systemPrefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { type GameLanguage, isGameLanguage } from '../../../shared/config/language.config';
import {
    type DungeonHudPrefs,
    type HudFoldPanel,
    type MinimapSize,
    flipFold,
    nextMinimapSize,
    parseDungeonHudPrefs,
    resolveDungeonHudPrefs,
    SNUG_HUD_FOLDS,
    isSnugHudFold,
    parseSnugHudFolds,
    type SnugHudFolds,
} from './dungeon-hud-prefs';
import { type ChatLayout, parseChatLayout } from './chat-layout-prefs';
import {
    HUD_PIECES,
    type HudArrangementId,
    type HudPieceId,
    type HudPiecePrefs,
    type HudPiecePrefsMap,
    loadHudPieces,
    parseHudPiecePrefs,
    sharedHudPrefs,
    storeHudPiece,
} from './hud-piece-prefs';
import { type FloatingPanelId, type PanelPrefs, type PanelPrefsMap, parsePanelPrefs } from './panel-prefs';
import type { PanelLayout } from '../../../shared/lib/floating-panel/panel-layout';

const STORAGE_KEY = 'pmd:ui-settings';
const SETTINGS_VERSION = 1;

interface StoredSettings {
    v?: number;
    scale: number;
    /** Absent until the player touches the toggle — see `reduceMotion`. */
    reduceMotion?: boolean;
    alwaysDaytime?: boolean;
    /** Absent until the player picks one — see `language`. */
    language?: GameLanguage;
    /** Only the dungeon HUD choices the player made (doc 69 §3.1). */
    dungeonHud?: Partial<DungeonHudPrefs>;
    /** The folds chosen while the HUD was short of room (`SNUG_HUD_FOLDS`). */
    dungeonHudSnug?: Partial<SnugHudFolds>;
    /** Absent until the player picks one — see `readLogAloud`. */
    readLogAloud?: ReadLogAloud;
    /** Absent until the player picks Always — see `onScreenControls`. */
    onScreenControls?: OnScreenControls;
    /** Written only while hidden — see `touchButtonsHidden`. */
    touchButtonsHidden?: boolean;
    /** Written only while on — see `quickSlotsInstant`. */
    quickSlotsInstant?: boolean;
    /** Written only while Hide — see `chatUi`. */
    chatUi?: ChatUi;
    /** Written only off All — see `chatLogFilter`. */
    chatLogFilter?: ChatLogFilter;
    /** Written only while set — see `chatLayout`. */
    chatLayout?: ChatLayout;
    /** Written only while the player has moved, resized or folded one — see `panel`. */
    panels?: PanelPrefsMap;
    /** A copy for older builds, written only once a piece is changed. The pieces' own key is what counts, see `hud-piece-prefs.ts`. */
    hudPieces?: HudPiecePrefsMap;
    /** Written only while Xbox — see `touchFaceLayout`. */
    touchFaceLayout?: TouchFaceLayout;
    /** Written only while D-pad — see `touchPad`. */
    touchPad?: TouchPad;
    /** Written only off 100 — see `touchButtonSize`. */
    touchButtonSize?: TouchButtonSize;
    /** Written only while on — see `touchSidesSwapped`. */
    touchSidesSwapped?: boolean;
    /** Written only while off — see `warnFriendlyFire`. */
    warnFriendlyFire?: boolean;
    /** Written only while off — see `mouseWalk`. */
    mouseWalk?: boolean;
    /** Written only while off — see `wildRecruits`. */
    wildRecruits?: boolean;
    /** Written only while off — see `mouseAttack`. */
    mouseAttack?: boolean;
}

/**
 * Settings → Chat, "Chat": Show (the default) or Hide (owner 2026-12-06:
 * "Some users just don't want it at all"). Hide removes the whole chat
 * widget everywhere, the dungeon's combat and event log included (the log
 * is that widget), and chat lines stop floating over speakers. A player who
 * picks it has opted out of the log too (owner correction 2026-12-06).
 */
export type ChatUi = 'show' | 'hide';
export const CHAT_UI_CHOICES: readonly ChatUi[] = ['show', 'hide'];
export const CHAT_UI_DEFAULT: ChatUi = 'show';

export function isChatUi(value: unknown): value is ChatUi {
    return (CHAT_UI_CHOICES as readonly unknown[]).includes(value);
}

/**
 * What a dungeon floor's log shows (owner 2026-12-29: "some players just want
 * to see player chat and not crowded dungeon logs all the time"): everything
 * (the default), the chat lines alone or the dungeon's alone.
 */
export type ChatLogFilter = 'all' | 'chat' | 'dungeon';
export const CHAT_LOG_FILTER_CHOICES: readonly ChatLogFilter[] = ['all', 'chat', 'dungeon'];
export const CHAT_LOG_FILTER_DEFAULT: ChatLogFilter = 'all';

export function isChatLogFilter(value: unknown): value is ChatLogFilter {
    return (CHAT_LOG_FILTER_CHOICES as readonly unknown[]).includes(value);
}

/**
 * "Read battle log aloud" (doc 69 §6.1): which dungeon log lines are also
 * said through the HUD's announcer. The log itself is never live.
 */
export type ReadLogAloud = 'off' | 'important' | 'everything';
export const READ_LOG_ALOUD_CHOICES: readonly ReadLogAloud[] = ['off', 'important', 'everything'];
/** Important: danger, level-ups, rewards and your own Pokémon taking a hit. */
export const READ_LOG_ALOUD_DEFAULT: ReadLogAloud = 'important';

export function isReadLogAloud(value: unknown): value is ReadLogAloud {
    return (READ_LOG_ALOUD_CHOICES as readonly unknown[]).includes(value);
}

/**
 * Settings → Controls, "On-screen controls": when a touch screen shows the
 * touch deck. Auto (the default) shows it while touch is the device the
 * player last used and hides it while a controller or a keyboard is, so a
 * tap anywhere brings it back and nobody can lock themselves out of a phone.
 * Always keeps it up whatever was pressed last.
 */
export type OnScreenControls = 'auto' | 'always';
export const ON_SCREEN_CONTROLS_CHOICES: readonly OnScreenControls[] = ['auto', 'always'];
export const ON_SCREEN_CONTROLS_DEFAULT: OnScreenControls = 'auto';

export function isOnScreenControls(value: unknown): value is OnScreenControls {
    return (ON_SCREEN_CONTROLS_CHOICES as readonly unknown[]).includes(value);
}

/**
 * Settings → Controls, where the touch deck puts its four face buttons
 * (#6009: on a phone, X and Y sat swapped against a controller). Owner
 * decision 2026-12-08: the deck defaults to the full Nintendo layout, A
 * right, B bottom, X top, Y left; Xbox is the option, Y top, X left, B right,
 * A bottom. Each button keeps its letter and its action either way; only
 * the positions move.
 */
export type TouchFaceLayout = 'nintendo' | 'xbox';
export const TOUCH_FACE_LAYOUT_CHOICES: readonly TouchFaceLayout[] = ['nintendo', 'xbox'];
export const TOUCH_FACE_LAYOUT_DEFAULT: TouchFaceLayout = 'nintendo';

export function isTouchFaceLayout(value: unknown): value is TouchFaceLayout {
    return (TOUCH_FACE_LAYOUT_CHOICES as readonly unknown[]).includes(value);
}

/**
 * Settings → Controls, "Touch controls": what the touch deck steers with
 * (player request #7600, owner 2026-12-23). Stick, the default, floats to the
 * thumb; D-pad is a fixed cross in its place that a plain tap steps.
 */
export type TouchPad = 'stick' | 'dpad';
export const TOUCH_PAD_CHOICES: readonly TouchPad[] = ['stick', 'dpad'];
export const TOUCH_PAD_DEFAULT: TouchPad = 'stick';

export function isTouchPad(value: unknown): value is TouchPad {
    return (TOUCH_PAD_CHOICES as readonly unknown[]).includes(value);
}

/**
 * Settings → Controls, "Touch button size" (doc 116 §6, owner 2027-01-01): how
 * big the touch deck draws the stick (or D-pad) and A, B, X and Y, in percent
 * of the size they have always had. What a size comes to on a screen, and
 * where it stops growing, is phaser-game.component.scss (`--pmd-touch-face`).
 */
export type TouchButtonSize = 85 | 100 | 115 | 130;
export const TOUCH_BUTTON_SIZE_CHOICES: readonly TouchButtonSize[] = [85, 100, 115, 130];
export const TOUCH_BUTTON_SIZE_DEFAULT: TouchButtonSize = 100;

export function isTouchButtonSize(value: unknown): value is TouchButtonSize {
    return (TOUCH_BUTTON_SIZE_CHOICES as readonly unknown[]).includes(value);
}

/**
 * Whether a touch screen shows its deck: always on Always, and on Auto while
 * the last input was a touch (`InputDeviceService.isTouch`). Never, on
 * either, while the player has hidden it with the shortcut
 * (`UiSettingsService.touchButtonsHidden`).
 */
export function touchDeckShown(mode: OnScreenControls, lastInputWasTouch: boolean, hidden: boolean): boolean {
    return !hidden && (mode === 'always' || lastInputWasTouch);
}

/** All the player chose for the HUD's layout: the chat's, the pieces' at each text size, and what is hidden. */
export interface HudLayoutChoice {
    readonly chat: ChatLayout | undefined;
    readonly chatUi: ChatUi;
    /** As chosen: undefined while M was never pressed. */
    readonly minimap: MinimapSize | undefined;
    readonly pieces: Readonly<Record<HudArrangementId, HudPiecePrefsMap>>;
}

/**
 * User-facing interface settings (Settings → Interface), persisted in
 * localStorage alongside `AudioSettingsService` and shaped the same way:
 * a signal per setting, a versioned blob, a clamp on read and on write, and
 * a try/catch that keeps defaults rather than a broken UI when storage is
 * corrupt or blocked.
 *
 * `alwaysDaytime` keeps outdoor maps in neutral daylight. `reduceMotion`
 * suppresses flashes and lighting modulation, defaulted from the OS.
 * `language` is the pack the NEXT boot starts in (`provideGameLanguage`).
 *
 * The other is `scale` — the player's magnification
 * preference (WCAG 2.2 SC 1.4.4). It is NOT a second scaling model:
 * `BaseUiOverlayComponent` hands it to `computeUiScaleVars()`, which folds
 * it into `--ui-magnification` before the custom properties are published,
 * so the HUD, the dialogs and the menus all move together through the one
 * number they already shared. Read `shared/config/ui-scale.config.ts`
 * before touching the range or the floor.
 */
@Injectable({ providedIn: 'root' })
export class UiSettingsService {
    private readonly _scale = signal(UI_SCALE_PREF_DEFAULT);
    private readonly _reduceMotion = signal(systemPrefersReducedMotion());
    private readonly _alwaysDaytime = signal(false);
    private readonly _language = signal<GameLanguage | undefined>(undefined);
    private readonly _dungeonHud = signal<Partial<DungeonHudPrefs>>({});
    private readonly _dungeonHudSnug = signal<Partial<SnugHudFolds>>({});
    private readonly _readLogAloud = signal<ReadLogAloud>(READ_LOG_ALOUD_DEFAULT);
    private readonly _onScreenControls = signal<OnScreenControls>(ON_SCREEN_CONTROLS_DEFAULT);
    private readonly _touchButtonsHidden = signal(false);
    private readonly _quickSlotsInstant = signal(false);
    private readonly _chatUi = signal<ChatUi>(CHAT_UI_DEFAULT);
    private readonly _chatLogFilter = signal<ChatLogFilter>(CHAT_LOG_FILTER_DEFAULT);
    private readonly _chatLayout = signal<ChatLayout | undefined>(undefined);
    private readonly _panels = signal<PanelPrefsMap>({});
    private readonly _hudPieces = signal<Readonly<Record<HudArrangementId, HudPiecePrefsMap>>>({ normal: {}, large: {} });
    private readonly _touchFaceLayout = signal<TouchFaceLayout>(TOUCH_FACE_LAYOUT_DEFAULT);
    private readonly _touchPad = signal<TouchPad>(TOUCH_PAD_DEFAULT);
    private readonly _touchButtonSize = signal<TouchButtonSize>(TOUCH_BUTTON_SIZE_DEFAULT);
    private readonly _touchSidesSwapped = signal(false);
    private readonly _warnFriendlyFire = signal(true);
    private readonly _mouseWalk = signal(true);
    private readonly _wildRecruits = signal(true);
    private readonly _mouseAttack = signal(true);
    private readLogAloudChosen = false;
    /** Whether the stored blob carried an explicit choice (persist it back). */
    private motionChosen = false;

    /** The player's magnification multiplier, always on the step grid. */
    readonly scale = this._scale.asReadonly();

    /**
     * Suppress full-screen impact flashes (WCAG 2.2 SC 2.3.3).
     *
     * Defaults to the OS preference and only stops following it once the
     * player answers the in-game toggle — the browser-level answer is a
     * real answer, so honouring it needs no interaction, and a player who
     * wants flashes back in an OS-reduced environment (or gone without
     * changing their OS) can still say so here.
     */
    readonly reduceMotion = this._reduceMotion.asReadonly();

    /** Outdoor lighting only; does not change the gameplay clock. */
    readonly alwaysDaytime = this._alwaysDaytime.asReadonly();

    /**
     * The language the player picked in Settings, or undefined while they
     * never have — in which case a boot follows the browser
     * (`resolveStartLanguage`). Like `reduceMotion`, it is only written once
     * chosen, so an untouched install keeps following the browser.
     *
     * Setting it does NOT switch the running game: a boot applies it
     * (Settings offers a restart). The ~180 component `t()` wrappers read
     * `instant()`, which does not repaint under OnPush, and Phaser text is
     * drawn once — a live switch would leave half the screen in the old pack.
     */
    readonly language = this._language.asReadonly();

    /**
     * The dungeon HUD fold and size choices the player has made (doc 69
     * §3.1). Partial on purpose: read the effective state through
     * `dungeonHudPrefs(phone)`, which fills the rest from the layout's
     * defaults (a phone starts with the party cards and log folded).
     */
    readonly dungeonHudChosen = this._dungeonHud.asReadonly();

    /**
     * Which dungeon log lines the HUD announcer also reads out (doc 69
     * §6.1): Off, Important (the default: danger, level-ups, rewards, your
     * own Pokémon hurt) or Everything, coalesced either way.
     */
    readonly readLogAloud = this._readLogAloud.asReadonly();

    /**
     * When a touch screen shows its deck (`OnScreenControls`): Auto or
     * Always. Hidden, the deck is not mounted at all
     * (`phaser-game.component.html`), so its virtual pad is never connected.
     */
    readonly onScreenControls = this._onScreenControls.asReadonly();

    /**
     * The player hid the touch deck with the shortcut (`TOUCH_BUTTONS`,
     * owner 2026-12-23): on Auto and on Always alike it stays down, and a
     * touch no longer brings it back. The shortcut, the small "Show buttons"
     * button (`TouchButtonsShortcutComponent`) or picking Auto or Always in
     * Settings ends it. False on every device that never pressed the key.
     */
    readonly touchButtonsHidden = this._touchButtonsHidden.asReadonly();

    /**
     * Settings → Controls, "Quick slots use instantly" (owner report
     * 2026-12-04). Off, the default: a dungeon HUD quick slot opens its
     * stack's action list (Use / Give / Throw …), as the bag does. On: the
     * slot uses the stack in one press, asking "on whom?" only where the
     * bag's Use would. Read by `DungeonGroundMenuComponent.activateQuickSlot`.
     */
    readonly quickSlotsInstant = this._quickSlotsInstant.asReadonly();

    /**
     * Settings → Chat, Show or Hide (`ChatUi`). Hidden, `ChatWidgetComponent`
     * renders nothing (no dock item, no composer, no dungeon log) and none of
     * its keys or pad buttons act, and `ChatService` floats no chat line over
     * a speaker. Emotes are not chat lines and still play.
     */
    readonly chatUi = this._chatUi.asReadonly();

    /** What a floor's log shows (`ChatLogFilter`), picked in the log's channel menu. */
    readonly chatLogFilter = this._chatLogFilter.asReadonly();

    /**
     * Where the player moved the chat panel and how big they made it
     * (`ChatLayout`, #6128), or undefined for the default docked panel.
     * Stored as fractions and `em`, never pixels; the minimum size and the
     * viewport clamps are the chat widget's, applied when it draws.
     */
    readonly chatLayout = this._chatLayout.asReadonly();

    /** Has the player moved, resized or folded any floating panel but the chat (`panel-prefs.ts`)? */
    readonly panelsChosen = computed(() => Object.keys(this._panels()).length > 0);

    /**
     * Where the touch deck puts A, B, X and Y (`TouchFaceLayout`): Nintendo,
     * the default, or Xbox. Positions only; every button keeps its letter
     * and its action.
     */
    readonly touchFaceLayout = this._touchFaceLayout.asReadonly();

    /** What the touch deck steers with (`TouchPad`): the stick, the default, or a D-pad. */
    readonly touchPad = this._touchPad.asReadonly();

    /** How big the touch deck's stick and face buttons are, in percent (`TouchButtonSize`). */
    readonly touchButtonSize = this._touchButtonSize.asReadonly();

    /** Settings → Controls, "Swap sides": the stick on the right, A, B, X and Y on the left. Off by default. */
    readonly touchSidesSwapped = this._touchSidesSwapped.asReadonly();

    /**
     * Settings → Controls, "Warn before moves that hit my team" (owner
     * request 2026-12-09). On, the default: a move that would catch a
     * teammate (Earthquake, Surf) asks first, once per dungeon run. Off: it
     * never asks. Read by `FriendlyFireGuardService`.
     */
    readonly warnFriendlyFire = this._warnFriendlyFire.asReadonly();

    /**
     * Settings → Controls, "Walk by clicking the ground" (player request,
     * owner 2026-12-29). On, the default: a mouse click on the ground walks
     * the leader there, in dungeons and in towns. Off: it does nothing, and
     * only a click on somebody or something walks up to it. A finger is
     * never asked. Read through `pressWalksGround` (`click-walk.ts`).
     */
    readonly mouseWalk = this._mouseWalk.asReadonly();

    /**
     * The dungeon menu's Team page, "New recruits" (owner 2026-12-30). On,
     * the default: a beaten wild Pokémon may ask to join. Off: a plain one
     * never asks; a shiny or a boss still does. Read by the turn engine after
     * the recruit roll (`TurnEngine.plainWildsMayJoin`).
     */
    readonly wildRecruits = this._wildRecruits.asReadonly();

    /**
     * Settings → Controls, "Hold right click to aim, left click to attack"
     * (owner 2026-12-30). On, the default: on a dungeon floor a left press
     * while the right button is held attacks toward the pointer. Off: it
     * only turns the leader. Read by `DungeonPointerWalk`.
     */
    readonly mouseAttack = this._mouseAttack.asReadonly();

    constructor() {
        let hudPiecesCopy: unknown;
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
                const stored = JSON.parse(raw) as Partial<StoredSettings>;
                if (typeof stored.scale === 'number') {
                    this._scale.set(clampUiScalePref(stored.scale));
                }
                if (typeof stored.reduceMotion === 'boolean') {
                    this._reduceMotion.set(stored.reduceMotion);
                    this.motionChosen = true;
                }
                if (typeof stored.alwaysDaytime === 'boolean') {
                    this._alwaysDaytime.set(stored.alwaysDaytime);
                }
                if (isGameLanguage(stored.language)) {
                    this._language.set(stored.language);
                }
                this._dungeonHud.set(parseDungeonHudPrefs(stored.dungeonHud));
                this._dungeonHudSnug.set(parseSnugHudFolds(stored.dungeonHudSnug));
                if (isReadLogAloud(stored.readLogAloud)) {
                    this._readLogAloud.set(stored.readLogAloud);
                    this.readLogAloudChosen = true;
                }
                if (isOnScreenControls(stored.onScreenControls)) {
                    this._onScreenControls.set(stored.onScreenControls);
                }
                if (stored.touchButtonsHidden === true) {
                    this._touchButtonsHidden.set(true);
                }
                if (stored.quickSlotsInstant === true) {
                    this._quickSlotsInstant.set(true);
                }
                if (isChatUi(stored.chatUi)) {
                    this._chatUi.set(stored.chatUi);
                }
                if (isChatLogFilter(stored.chatLogFilter)) {
                    this._chatLogFilter.set(stored.chatLogFilter);
                }
                this._chatLayout.set(parseChatLayout(stored.chatLayout));
                this._panels.set(parsePanelPrefs(stored.panels));
                hudPiecesCopy = stored.hudPieces;
                if (isTouchFaceLayout(stored.touchFaceLayout)) {
                    this._touchFaceLayout.set(stored.touchFaceLayout);
                }
                if (isTouchPad(stored.touchPad)) {
                    this._touchPad.set(stored.touchPad);
                }
                if (isTouchButtonSize(stored.touchButtonSize)) {
                    this._touchButtonSize.set(stored.touchButtonSize);
                }
                if (stored.touchSidesSwapped === true) {
                    this._touchSidesSwapped.set(true);
                }
                if (stored.warnFriendlyFire === false) {
                    this._warnFriendlyFire.set(false);
                }
                if (stored.mouseWalk === false) {
                    this._mouseWalk.set(false);
                }
                if (stored.wildRecruits === false) {
                    this._wildRecruits.set(false);
                }
                if (stored.mouseAttack === false) {
                    this._mouseAttack.set(false);
                }
            }
        } catch {
            /* corrupted storage — keep defaults */
        }
        this._hudPieces.set({ normal: loadHudPieces('normal', hudPiecesCopy), large: loadHudPieces('large') });
        setReducedMotionOverride(this.motionChosen ? this._reduceMotion() : undefined);
    }

    setScale(value: number): void {
        this._scale.set(clampUiScalePref(value));
        this.persist();
    }

    setReduceMotion(value: boolean): void {
        this._reduceMotion.set(value);
        this.motionChosen = true;
        setReducedMotionOverride(value);
        this.persist();
    }

    setAlwaysDaytime(value: boolean): void {
        this._alwaysDaytime.set(value);
        this.persist();
    }

    setLanguage(value: GameLanguage): void {
        if (!isGameLanguage(value)) return;
        this._language.set(value);
        this.persist();
    }

    setReadLogAloud(value: ReadLogAloud): void {
        if (!isReadLogAloud(value)) return;
        this._readLogAloud.set(value);
        this.readLogAloudChosen = true;
        this.persist();
    }

    /** Pick Auto or Always. Either one also ends `touchButtonsHidden`: it asks for the deck. */
    setOnScreenControls(value: OnScreenControls): void {
        if (!isOnScreenControls(value)) return;
        this._onScreenControls.set(value);
        this._touchButtonsHidden.set(false);
        this.persist();
    }

    setTouchButtonsHidden(value: boolean): void {
        this._touchButtonsHidden.set(value === true);
        this.persist();
    }

    setQuickSlotsInstant(value: boolean): void {
        this._quickSlotsInstant.set(value === true);
        this.persist();
    }

    setWarnFriendlyFire(value: boolean): void {
        this._warnFriendlyFire.set(value !== false);
        this.persist();
    }

    setMouseWalk(value: boolean): void {
        this._mouseWalk.set(value !== false);
        this.persist();
    }

    setWildRecruits(value: boolean): void {
        this._wildRecruits.set(value !== false);
        this.persist();
    }

    setMouseAttack(value: boolean): void {
        this._mouseAttack.set(value !== false);
        this.persist();
    }

    setChatUi(value: ChatUi): void {
        if (!isChatUi(value)) return;
        this._chatUi.set(value);
        this.persist();
    }

    setChatLogFilter(value: ChatLogFilter): void {
        if (!isChatLogFilter(value)) return;
        this._chatLogFilter.set(value);
        this.persist();
    }

    /** Remember a moved or resized chat panel; a malformed layout is ignored. */
    setChatLayout(layout: ChatLayout): void {
        const parsed = parseChatLayout(layout);
        if (!parsed) return;
        this._chatLayout.set(parsed);
        this.persist();
    }

    /** Back to the default docked panel, and forget the stored layout. */
    resetChatLayout(): void {
        this._chatLayout.set(undefined);
        this.persist();
    }

    /** What the player chose for a floating panel; empty for its default place, whole. */
    panel(id: FloatingPanelId): PanelPrefs {
        return this._panels()[id] ?? {};
    }

    /** Remember a moved or resized panel; a malformed layout is ignored. */
    setPanelLayout(id: FloatingPanelId, layout: PanelLayout): void {
        this.setPanel(id, { ...this.panel(id), layout });
    }

    setPanelFolded(id: FloatingPanelId, folded: boolean): void {
        const { layout } = this.panel(id);
        this.setPanel(id, { ...(layout ? { layout } : {}), ...(folded ? { folded: true } : {}) });
    }

    /** Every floating panel but the chat back to its default place, whole. */
    resetPanels(): void {
        this._panels.set({});
        this.persist();
    }

    private setPanel(id: FloatingPanelId, prefs: PanelPrefs): void {
        this._panels.set(parsePanelPrefs({ ...this._panels(), [id]: prefs }));
        this.persist();
    }

    /** Which of the two arrangements this text size has (doc 116 §5). */
    private readonly hudArrangement = computed((): HudArrangementId => (this._scale() > 1 ? 'large' : 'normal'));

    /** Everything the player chose for the HUD's pieces at this text size, and what holds at any (`sharedHudPrefs`). */
    readonly hudPieces = computed((): HudPiecePrefsMap => {
        const { normal, large } = this._hudPieces();
        if (this.hudArrangement() === 'normal') return normal;
        const pieces: Partial<Record<HudPieceId, HudPiecePrefs>> = { ...large };
        for (const id of HUD_PIECES) {
            const shared = sharedHudPrefs(id, normal[id]);
            if (Object.keys(shared).length > 0) pieces[id] = { ...large[id], ...shared };
        }
        return pieces;
    });

    /** Every HUD piece as `pieces` has it: an undo of the arrange mode, and its reset with none (doc 116 §7). */
    setHudPieces(pieces: HudPiecePrefsMap): void {
        for (const id of HUD_PIECES) if (pieces[id] !== this.hudPiece(id)) this.keepHudPiece(id, parseHudPiecePrefs({ [id]: pieces[id] })[id]);
    }

    /**
     * The player hid this piece of the dungeon HUD (doc 116 §10). One choice
     * each, whoever asks: the log is Settings' "Chat and dungeon log" and the
     * map is M's hidden size. Of the moves bar it is the moves alone.
     */
    hudHidden(id: HudPieceId | 'log'): boolean {
        if (id === 'log') return this._chatUi() === 'hide';
        if (id === 'minimap') return this._dungeonHud().minimap === 'hidden';
        return this.hudPiece(id)?.hidden === true;
    }

    setHudHidden(id: HudPieceId | 'log', hidden: boolean): void {
        if (id === 'log') this.setChatUi(hidden ? 'hide' : 'show');
        else if (id === 'minimap') this.setDungeonHud('minimap', hidden ? 'hidden' : 'small');
        else this.setHudPiece(id, { hidden: hidden ? true : undefined });
    }

    /** Anything of the HUD is the player's: the chat's place or size, a piece's at any text size, or one that is hidden. */
    readonly hudLayoutChosen = computed(
        () =>
            this._chatLayout() !== undefined ||
            this.hudHidden('log') ||
            this.hudHidden('minimap') ||
            Object.values(this._hudPieces()).some(pieces => Object.keys(pieces).length > 0),
    );

    /** The chat and every HUD piece back to the usual layout and in sight, at every text size (doc 116 §7). What it was, for `restoreHudLayout`. */
    resetHudLayout(): HudLayoutChoice {
        const { minimap } = this._dungeonHud();
        const was = { chat: this._chatLayout(), chatUi: this._chatUi(), minimap, pieces: this._hudPieces() };
        this.restoreHudLayout({
            chat: undefined, chatUi: CHAT_UI_DEFAULT, minimap: minimap === 'hidden' ? undefined : minimap, pieces: { normal: {}, large: {} },
        });
        return was;
    }

    restoreHudLayout({ chat, chatUi, minimap, pieces }: HudLayoutChoice): void {
        this._chatLayout.set(chat);
        this._chatUi.set(chatUi);
        this._dungeonHud.update(({ minimap: _old, ...kept }) => ({ ...kept, ...(minimap ? { minimap } : {}) }));
        this._hudPieces.set(pieces);
        for (const which of ['normal', 'large'] as const) for (const id of HUD_PIECES) storeHudPiece(which, id, pieces[which]);
        this.persist();
    }

    /** What the player chose for a HUD piece; undefined for its own size in its usual place. */
    hudPiece(id: HudPieceId): HudPiecePrefs | undefined {
        return this.hudPieces()[id];
    }

    /**
     * Change a HUD piece's size or place. What `change` does not name stays,
     * and a field it names as undefined goes back to the piece's own. A
     * change with a value that cannot be one is ignored.
     */
    setHudPiece(id: HudPieceId, change: { readonly [K in keyof HudPiecePrefs]: HudPiecePrefs[K] | undefined }): void {
        const parsed = parseHudPiecePrefs({ [id]: change })[id] ?? {};
        const asked = Object.entries(change).filter(([, value]) => value !== undefined);
        if (asked.some(([field]) => !(field in parsed))) return;
        const next = parseHudPiecePrefs({ [id]: { ...this.hudPiece(id), ...change } })[id];
        this.keepHudPiece(id, next);
    }

    /** A HUD piece back to its own size in its usual place. */
    resetHudPiece(id: HudPieceId): void {
        this.keepHudPiece(id, undefined);
    }

    private keepHudPiece(id: HudPieceId, prefs: HudPiecePrefs | undefined): void {
        const which = this.hudArrangement();
        if (which === 'large') {
            const { normal } = this._hudPieces();
            const { widthEm, hidden } = sharedHudPrefs(id, prefs);
            const bar = id === 'move-bar';
            if (bar || normal[id]?.hidden !== hidden) this.keepHudPieceIn('normal', id, { ...normal[id], hidden, ...(bar ? { widthEm } : {}) });
            this.keepHudPieceIn('large', id, { ...prefs, hidden: undefined, ...(bar ? { widthEm: undefined } : {}) });
        } else {
            this.keepHudPieceIn(which, id, prefs);
        }
        this.persist();
    }

    private keepHudPieceIn(which: HudArrangementId, id: HudPieceId, prefs: { readonly [K in keyof HudPiecePrefs]: HudPiecePrefs[K] | undefined } | undefined): void {
        const all = this._hudPieces();
        const { [id]: _old, ...others } = all[which];
        const pieces = { ...others, ...parseHudPiecePrefs({ [id]: prefs }) };
        this._hudPieces.set({ ...all, [which]: pieces });
        storeHudPiece(which, id, pieces);
    }

    /** The resting log over the dungeon's bar back to its one line. */
    foldSnugLog(): void {
        const { log: _opened, ...kept } = this._dungeonHudSnug();
        this._dungeonHudSnug.set(kept);
        this.persist();
    }

    setTouchFaceLayout(value: TouchFaceLayout): void {
        if (!isTouchFaceLayout(value)) return;
        this._touchFaceLayout.set(value);
        this.persist();
    }

    setTouchPad(value: TouchPad): void {
        if (!isTouchPad(value)) return;
        this._touchPad.set(value);
        this.persist();
    }

    setTouchButtonSize(value: TouchButtonSize): void {
        if (!isTouchButtonSize(value)) return;
        this._touchButtonSize.set(value);
        this.persist();
    }

    setTouchSidesSwapped(value: boolean): void {
        this._touchSidesSwapped.set(value === true);
        this.persist();
    }

    /**
     * The effective dungeon HUD prefs for this layout (doc 69 §3.1). `snug`
     * is a HUD short of room (`PhoneLayoutService.snug`): its folds are its own.
     */
    dungeonHudPrefs(phone: boolean, snug = false): DungeonHudPrefs {
        const prefs = resolveDungeonHudPrefs(this._dungeonHud(), phone);
        return snug ? { ...prefs, ...SNUG_HUD_FOLDS, ...this._dungeonHudSnug() } : prefs;
    }

    /** Record one dungeon HUD choice; it then overrides the layout default. */
    setDungeonHud<K extends keyof DungeonHudPrefs>(key: K, value: DungeonHudPrefs[K]): void {
        const parsed = parseDungeonHudPrefs({ [key]: value });
        if (!(key in parsed)) return;
        this._dungeonHud.update(chosen => ({ ...chosen, ...parsed }));
        this.persist();
    }

    /** Fold or unfold one panel (the toolbar buttons, P / L / J). */
    toggleDungeonHudFold(panel: HudFoldPanel, phone: boolean, snug = false): void {
        const next = flipFold(this.dungeonHudPrefs(phone, snug)[panel]);
        if (!snug || !isSnugHudFold(panel)) return this.setDungeonHud(panel, next);
        this._dungeonHudSnug.update(chosen => ({ ...chosen, [panel]: next }));
        this.persist();
    }

    /** Small → large → hidden → small (the map button, M, pad View). */
    cycleMinimapSize(phone: boolean): MinimapSize {
        const next = nextMinimapSize(this.dungeonHudPrefs(phone).minimap);
        this.setDungeonHud('minimap', next);
        return next;
    }

    /** Back to the marked default — the setting's escape hatch. */
    resetScale(): void {
        this.setScale(UI_SCALE_PREF_DEFAULT);
    }

    private persist(): void {
        try {
            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify({
                    v: SETTINGS_VERSION,
                    scale: this._scale(),
                    alwaysDaytime: this._alwaysDaytime(),
                    // Written only once chosen, so an untouched install keeps
                    // tracking the OS preference across sessions instead of
                    // freezing today's answer into storage.
                    ...(this.motionChosen ? { reduceMotion: this._reduceMotion() } : {}),
                    ...(this._language() ? { language: this._language() } : {}),
                    ...(Object.keys(this._dungeonHud()).length > 0 ? { dungeonHud: this._dungeonHud() } : {}),
                    ...(Object.keys(this._dungeonHudSnug()).length > 0 ? { dungeonHudSnug: this._dungeonHudSnug() } : {}),
                    ...(this.readLogAloudChosen ? { readLogAloud: this._readLogAloud() } : {}),
                    // Written only off the default: an untouched install should
                    // not carry a copy of Auto.
                    ...(this._onScreenControls() === ON_SCREEN_CONTROLS_DEFAULT
                        ? {}
                        : { onScreenControls: this._onScreenControls() }),
                    ...(this._touchButtonsHidden() ? { touchButtonsHidden: true } : {}),
                    ...(this._quickSlotsInstant() ? { quickSlotsInstant: true } : {}),
                    ...(this._chatUi() === CHAT_UI_DEFAULT ? {} : { chatUi: this._chatUi() }),
                    ...(this._chatLogFilter() === CHAT_LOG_FILTER_DEFAULT ? {} : { chatLogFilter: this._chatLogFilter() }),
                    ...(this._chatLayout() ? { chatLayout: this._chatLayout() } : {}),
                    ...(this.panelsChosen() ? { panels: this._panels() } : {}),
                    ...(Object.keys(this._hudPieces().normal).length > 0 ? { hudPieces: this._hudPieces().normal } : {}),
                    ...(this._touchFaceLayout() === TOUCH_FACE_LAYOUT_DEFAULT
                        ? {}
                        : { touchFaceLayout: this._touchFaceLayout() }),
                    ...(this._touchPad() === TOUCH_PAD_DEFAULT ? {} : { touchPad: this._touchPad() }),
                    ...(this._touchButtonSize() === TOUCH_BUTTON_SIZE_DEFAULT
                        ? {}
                        : { touchButtonSize: this._touchButtonSize() }),
                    ...(this._touchSidesSwapped() ? { touchSidesSwapped: true } : {}),
                    ...(this._warnFriendlyFire() ? {} : { warnFriendlyFire: false }),
                    ...(this._mouseWalk() ? {} : { mouseWalk: false }),
                    ...(this._wildRecruits() ? {} : { wildRecruits: false }),
                    ...(this._mouseAttack() ? {} : { mouseAttack: false }),
                } satisfies StoredSettings),
            );
        } catch {
            /* storage full/blocked — settings stay session-only */
        }
    }
}
