import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    InjectionToken,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { LibGameButtonDirective, LibGameScrollStripComponent, LibRovingToolbarDirective, LibSpinnerComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { AssetService } from '../../../../../core/services/asset.service';
import { GraphicsAutoRun } from '../../../../../core/services/graphics/graphics-auto-run';
import { graphicsStepDownNotice } from '../../../../../core/services/graphics/graphics-step-down-notice';
import { ScreenNoticeService } from '../../../../../core/services/screen-notice/screen-notice.service';
import { GraphicsSettingsService } from '../../../../../core/services/graphics/graphics-settings.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { HeldInputService } from '../../../../../core/services/input/held-input.service';
import { INPUT_ACTIONS } from '../../../../../shared/config/input-bindings.config';
import { InputBindingsService } from '../../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { PageOwnerService } from '../../../../../core/services/input/page-owner.service';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import type { StageTime } from '../../../../../shared/lib/three/stage-time';
import { activeGamepad, padButtonPressed } from '../../../../../shared/lib/input/gamepad-poll';
import { HOME_KIT_URL, NO_LOOKS, readLooks, type HomeLooks } from '../../../view-3d/rooms/home-looks';
import { PACK_ROOM_LOCAL_GAME, type PackRoomAction, type PackRoomSet, type PackRoomStage, type RoomSpot } from '../../../view-3d/rooms/pack-room';
import { PACK_ROOM_CATALOGS, PACK_ROOM_CATALOG_URL, readCatalog, type CatalogPiece, type DecorState } from '../../../view-3d/rooms/pack-room-decor';
import { NATURE_CATALOG_URL, readNature } from '../../../view-3d/rooms/pack-yard';
import type { CampMovable } from '../../../lib/camp-spots';
import type { MoveState } from '../../../view-3d/rooms/pack-yard-plot';
import type { PieceAnchor, ViewBox, PackRoomStageDeps, PackRoomStageFactory } from '../../../view-3d/rooms/pack-room-stage';
import { View3dLabelComponent } from '../../view-3d-hint/view-3d-label.component';
import { LightButtonsComponent } from '../light-buttons/light-buttons.component';
import { ViewButtonsComponent } from '../view-buttons/view-buttons.component';

/** Fetches the three.js stage as its own chunk. A token so a spec stands a fake stage in its place. */
export const PACK_ROOM_STAGE_LOADER = new InjectionToken<() => Promise<PackRoomStageFactory>>('PACK_ROOM_STAGE_LOADER', {
    providedIn: 'root',
    factory: () => async () => (await import('../../../view-3d/rooms/pack-room-stage')).createPackRoomStage,
});

/** Reads the pack's list of pieces. A token so a spec needs no server. */
export const PACK_ROOM_CATALOG_LOADER = new InjectionToken<() => Promise<CatalogPiece[]>>('PACK_ROOM_CATALOG_LOADER', {
    providedIn: 'root',
    factory: () => async () => {
        const lists = await Promise.all(PACK_ROOM_CATALOGS.map(async name => {
            const response = await fetch(`${PACK_ROOM_CATALOG_URL}${name}`);
            return response.ok ? readCatalog(await response.json()) : [];
        }));
        return lists.flat();
    },
});

/** Lists the nature models, which only their owners are shown. A token for the same reason. */
export const NATURE_CATALOG_LOADER = new InjectionToken<() => Promise<CatalogPiece[]>>('NATURE_CATALOG_LOADER', {
    providedIn: 'root',
    factory: () => async () => {
        const response = await fetch(NATURE_CATALOG_URL);
        return response.ok ? readNature(await response.json()) : [];
    },
});

/** Reads what a home's walls and floors may be. A token so a spec needs no server. */
export const HOME_LOOKS_LOADER = new InjectionToken<() => Promise<HomeLooks>>('HOME_LOOKS_LOADER', {
    providedIn: 'root',
    factory: () => async () => {
        const response = await fetch(`${HOME_KIT_URL}shell.json`);
        return response.ok ? readLooks(await response.json()) : NO_LOOKS;
    },
});

type Status =
    | { readonly kind: 'loading' | 'shown' | 'unreachable' | 'lost' }
    | { readonly kind: 'failed'; readonly file: number }
    | { readonly kind: 'noStage'; readonly reason: string };

/** Nearer than this to the view's edge, what floats over a piece is pushed back in, CSS px. */
const EDGE = 4;

/** The words over a thing need this much of the view to each side of it, and above it. */
const PROMPT_ROOM = { x: 60, y: 24 } as const;

/** A room's name for people. */
export function roomLabel(t: (key: string, params?: Record<string, unknown>) => string, set: PackRoomSet): string {
    const name = t(set.labelKey);
    return set.number ? t('packRooms.numbered', { name, number: set.number }) : name;
}

/** The picture taken of a room, or '' for one that is built to a plan. */
export function roomPicture({ id, parts, picture }: PackRoomSet): string {
    return (parts[0].home || parts[0].yard) && !picture ? '' : `${PACK_ROOM_CATALOG_URL}pictures/${picture ?? id}.webp`;
}

/** Something of the room was pressed, and where over the view, CSS px. */
export interface RoomPress {
    readonly spot: RoomSpot | null;
    readonly x: number;
    readonly y: number;
    readonly menu: boolean;
}

/** The pad's face buttons, as the dialogs read them: what Enter does, and what Escape does. */
const PAD_USE = 0;
const PAD_BACK = 1;

/**
 * A furnished room of the pack in the game's own 3D view, for the dialogs
 * that show one: the picture, what the view says, and under it one row: the
 * button whose focus gives the view its keys, then all there is to press for
 * the picture, one Tab stop, which arrows page where it does not fit.
 * Anything marked `roomViewFloat` stays over the chosen piece; anything
 * marked `roomViewTools` comes first in the row.
 */
@Component({
    selector: 'app-room-view',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibGameScrollStripComponent, LibRovingToolbarDirective, LibSpinnerComponent, LightButtonsComponent, View3dLabelComponent, ViewButtonsComponent],
    template: `
        <div class="stage" #stageHost>
            <canvas
                #canvas
                class="canvas"
                [class.fresh]="shown() && !still"
                role="img"
                data-testid="pack-room-canvas"
                (pointerup)="focusKeys()"
                [attr.aria-label]="t('packRooms.stageShows', { name: name() })"></canvas>
            @if (status().kind === 'loading') {
                <div class="loading" data-testid="room-loading">
                    <lib-spinner [diameter]="20" aria-hidden="true" />
                    <span aria-hidden="true">{{ statusText() }}</span>
                </div>
            }
            @if (box(); as at) {
                <div class="box" data-testid="room-box" [style.left.%]="at.x * 100" [style.top.%]="at.y * 100" [style.width.%]="at.w * 100" [style.height.%]="at.h * 100"></div>
            }
            <div class="bar-room" #barRoom></div>
            <div class="float" #float [hidden]="!anchored()"><ng-content select="[roomViewFloat]" /></div>
            @if (hanging() ? prompt() : null; as at) {
                <!-- The same as the button that has the view's keys, which is the one a screen reader and Tab reach. -->
                <button type="button" libGameBtn variant="ghost" class="prompt" tabindex="-1" data-testid="room-prompt" (click)="usePrompt()">
                    <app-view-3d-label inPane [kind]="touch() ? 'name' : 'prompt'" [text]="promptText()" [x]="at.x" [y]="at.y" />
                </button>
            }
            <div class="corner" [class.high]="bare()" [class.over]="framed() === 'over'">
                <p class="status" [class.sr-only]="shown() || status().kind === 'loading'" role="status" data-testid="pack-room-status">{{ statusText() }}</p>
                <p class="hint" [class.sr-only]="(quiet() && hint() !== 'blocked') || (hanging() && prompt() !== null && hint() === near())" [class.no]="bare() && hint() === 'blocked'" [hidden]="!hintText()" role="status" data-testid="pack-room-use"><span aria-hidden="true">{{ hintText() }}</span><span class="sr-only">{{ hintSpoken() }}</span></p>
            </div>
        </div>
        <div class="foot" [class.bare]="bare()" [class.framed]="framed()" [class.over]="framed() === 'over'">
            <button
                #keys
                type="button"
                libGameBtn
                variant="secondary"
                class="keys"
                data-pmd-arrow-owner
                data-testid="pack-room-walk"
                aria-describedby="pack-room-keys"
                (focus)="keyed.set(true)"
                (blur)="keyed.set(false)"
                [attr.data-pmd-interact-owner]="prompt() ? '' : null"
                (keydown)="onInteract($event)"
                (click)="stage?.use()">
                {{ nearText() || keysLabel() }}
            </button>
            @if (!bare()) {
            <div class="tools" libRovingToolbar [attr.aria-label]="t('packRooms.tools.label')" data-testid="room-tools">
                <lib-game-scroll-strip [prevLabel]="t('packRooms.decor.actsBack')" [nextLabel]="t('packRooms.decor.actsOn')">
                    <span class="lib-game-scroll-strip__grow"></span>
                    <ng-content select="[roomViewTools]" />
                    <app-view-buttons prefix="pack-room" (click)="handBack($event)" (turned)="stage?.turn($event)" (zoomed)="stage?.zoom($event)" (wasReset)="stage?.reset()" />
                    <app-light-buttons (click)="handBack($event)" [time]="time()" (picked)="setTime($event)" />
                </lib-game-scroll-strip>
            </div>
            }
        </div>
        <p class="sr-only" id="pack-room-keys">{{ keysText() }}</p>
    `,
    styles: [
        `
            :host { position: relative; flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
            .stage { flex: 1 1 0; position: relative; overflow: hidden; min-width: 0; min-height: 0; background: #0a0c14; }
            /* Smooth where a video setting draws it smaller than it is shown: the frame round it is for pixel art. */
            .canvas { display: block; position: absolute; inset: 0; width: 100%; height: 100%; image-rendering: auto; touch-action: none; cursor: grab; }
            .loading { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: flex; align-items: center; gap: var(--ui-space-3); padding: 6px 12px; border-radius: var(--ui-radius-md); background: var(--pmd-place-panel); font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1))); line-height: 1.35; pointer-events: none; }
            /* The next room comes up out of the last one, not in one cut. */
            .canvas.fresh { animation: fresh 260ms ease-out; }
            @keyframes fresh { from { opacity: 0.25; } }
            @media (prefers-reduced-motion: reduce) { .canvas.fresh { animation: none; } }
            /* As tall as the dialog's bar along the top, which nothing floats under. */
            .bar-room { position: absolute; visibility: hidden; width: 1px; height: calc(var(--room-view-top, 0px) + var(--ui-space-3) + max(var(--ui-target-min), 25px) + 10px); }
            /* No box of its own: the bubble in it has the place. */
            button.prompt.prompt { display: contents; }
            .prompt app-view-3d-label { pointer-events: auto; cursor: pointer; }
            .box { position: absolute; box-sizing: border-box; border: 2px dashed #fff; outline: 1px solid #000; background: rgb(255 255 255 / 0.12); pointer-events: none; }
            .float { position: absolute; left: 0; top: 0; max-width: 100%; pointer-events: none; }
            .hint.no { outline: 2px solid #ff3b30; }
            .corner { position: absolute; left: var(--ui-space-3); bottom: var(--ui-space-3); max-width: 60%; display: flex; flex-direction: column; align-items: flex-start; gap: var(--ui-space-2); pointer-events: none; }
            /* Clear of what stands along the bottom edge. */
            .corner.high { bottom: auto; top: calc(var(--room-view-top, 0px) + var(--ui-space-3)); }
            @media (max-aspect-ratio: 1/1) { .corner.over { bottom: calc(max(var(--ui-target-min), 25px) + 6px + 2 * var(--ui-space-2)); } }
            .foot { flex: none; display: flex; align-items: stretch; gap: var(--ui-space-3); padding: 4px; background: var(--pmd-place-panel); }
            /* Its button takes no space: it is the picture's own frame, which shows its ring when it has the focus. */
            .foot.bare { position: absolute; inset: 0; padding: 0; background: none; pointer-events: none; }
            .bare .keys { flex: 1 1 auto; max-width: none; color: transparent; --lib-game-btn-secondary-bg: transparent; background: transparent; border-color: transparent; box-shadow: none; }
            /* The same with the camera's buttons under it, or over its corner. */
            .foot.over { position: absolute; inset: 0; align-items: flex-end; justify-content: flex-end; background: none; pointer-events: none; }
            .framed .keys { position: absolute; inset: 0 0 calc(max(var(--ui-target-min), 25px) + 8px); max-width: none; color: transparent; --lib-game-btn-secondary-bg: transparent; background: transparent; border-color: transparent; box-shadow: none; pointer-events: none; }
            .over .keys { inset: 0; }
            /* As wide as its buttons and no wider: a press beside them is on the room. */
            .over .tools { flex: 0 1 calc(6 * (max(var(--ui-target-min), var(--ui-icon-md) + 10px) + 3px) + 6px); box-sizing: border-box; margin: var(--ui-space-2); padding: 3px; border-radius: var(--ui-radius-md); background: var(--pmd-place-panel); pointer-events: auto; }
            .tools { flex: 1 1 0; min-width: 0; --hud-icon-size: var(--ui-icon-md); --room-icon-size: var(--ui-icon-md); --lib-game-btn-padding: 4px; --lib-game-btn-min-height: var(--ui-target-min); --lib-game-scroll-strip-gap: 3px; --lib-game-scroll-strip-arrow-width: 14px; }
            .keys { flex: 0 1 auto; max-width: 45%; --lib-game-btn-padding: 4px 10px; --lib-game-btn-min-height: var(--ui-target-min); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.2; }
            .status, .hint { margin: 0; padding: 2px 6px; border-radius: var(--ui-radius-sm); background: var(--pmd-place-panel); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .status { color: var(--pmd-info); }
        `,
    ],
})
export class RoomViewComponent {
    /** The room's name, for the status line and the picture. */
    readonly name = input.required<string>();
    /** What the button that takes the keys does, and which keys there are. */
    readonly keysLabel = input.required<string>();
    readonly keysText = input.required<string>();
    /** On a phone the picture has nothing under it or in its way: whoever shows it has the camera's buttons elsewhere. */
    readonly bare = input(false);
    /** The button that takes the keys is the picture's own frame, not one more button; the camera's are then under the picture or over its corner. */
    readonly framed = input<'under' | 'over' | null>(null);
    /** Who knows what a press does is told only that a piece does not fit. */
    readonly quiet = input(false);
    readonly kept = input.required<PackRoomStageDeps['kept']>();
    readonly decor = output<DecorState>();
    /** A key asks for the chosen group to be put away. */
    readonly awayAsked = output<void>();
    readonly pressed = output<RoomPress>();
    readonly moving = output<MoveState>();
    readonly movable = output<CampMovable>();
    /** A garden bed was pressed, or the ground beside the one in hand (null). */
    readonly bed = output<string | null>();
    /** The Pokémon lies or sits where a night can be slept, or got up again. */
    readonly rested = output<boolean>();
    /** All its furniture is in the room on show, not only its walls. */
    readonly filled = signal(false);
    /** Which room of a home the Pokémon is in now. */
    readonly entered = output<number | null>();

    protected readonly status = signal<Status>({ kind: 'loading' });
    protected readonly hint = signal<PackRoomAction | null>(null);
    readonly time = signal<StageTime>('day');
    /** What the Use key would do here, which its button then says. */
    protected readonly near = signal<PackRoomAction | null>(null);
    protected readonly nearText = computed(() => {
        const near = this.near();
        return near ? this.t(`packRooms.menu.act.${near}`) : '';
    });
    protected readonly anchored = signal(false);
    /** Drawn round the pieces that are to be chosen. */
    protected readonly box = signal<ViewBox | null>(null);
    /** The side of the picture with room for a card: the one the chosen piece is not on. */
    readonly beside = signal<'left' | 'right'>('right');
    /** What tells about the chosen piece, in the picture's corner on that side. */
    readonly card = input<HTMLElement | null>(null);
    private readonly device = inject(InputDeviceService);
    private readonly bindings = inject(InputBindingsService);
    /** Where the words for that hang, CSS px of the view: over the thing (owner 2026-12-26: "say press the input youre using to interact"). */
    protected readonly prompt = signal<{ readonly x: number; readonly y: number } | null>(null);
    /** There is no key to name on a touch screen: the words themselves are pressed. */
    protected readonly touch = computed(() => this.device.promptDevice() === 'touch');
    /** The view has the keys; while a list has them, the same key does something else there. */
    protected readonly keyed = signal(false);
    protected readonly hanging = computed(() => this.keyed() || this.touch());
    protected readonly promptText = computed(() => (this.touch() ? this.t('packRooms.tapTo', { act: this.nearText() }) : this.nearText()));
    protected readonly hintText = computed(() => this.hintFor(button => this.device.padGlyph(button)));
    /** The hint as a screen reader should say it: a pad's buttons by name. */
    protected readonly hintSpoken = computed(() => this.hintFor(button => this.device.spokenShortcut([], [button], (key, params) => this.t(key, { ...params }))));
    protected readonly shown = computed(() => this.status().kind === 'shown');
    /** How the room on show, or the next one, is coming along. */
    readonly state = computed(() => this.status().kind);
    protected readonly statusText = computed(() => {
        const status = this.status();
        const name = this.name();
        switch (status.kind) {
            case 'loading': return this.t('packRooms.status.loading', { name });
            case 'shown': return this.t('packRooms.status.shown', { name });
            case 'unreachable': return this.t('packRooms.status.unreachable', { url: PACK_ROOM_LOCAL_GAME });
            case 'failed': return this.t('packRooms.status.failed', { file: status.file });
            case 'noStage': return this.t('devTools.modelViewer.status.noStage', { reason: status.reason });
            case 'lost': return this.t('devTools.modelViewer.status.lost');
        }
    });

    private readonly assets = inject(AssetService);
    private readonly graphics = inject(GraphicsSettingsService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly holds = inject(HeldInputService);
    private readonly ui = inject(UiSettingsService);
    protected readonly still = this.ui.reduceMotion();
    private readonly dialogs = inject(DialogService);
    private readonly loadStage = inject(PACK_ROOM_STAGE_LOADER);
    private readonly translations = inject(TranslationService);
    private readonly stageHost = viewChild.required<ElementRef<HTMLElement>>('stageHost');
    private readonly keys = viewChild.required<string, ElementRef<HTMLElement>>('keys', { read: ElementRef });
    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
    private readonly barRoom = viewChild.required<ElementRef<HTMLElement>>('barRoom');
    private readonly float = viewChild.required<ElementRef<HTMLElement>>('float');
    /** The room itself, once there is one. */
    stage: PackRoomStage | null = null;
    private boot: Promise<PackRoomStage | null> | null = null;
    private resizes: ResizeObserver | null = null;
    private destroyed = false;
    private pick = 0;

    /** What can be done under the pointer or in front, in the words of the device in hand. */
    private hintFor(name: (button: number) => string): string {
        const hint = this.hint();
        if (!hint) return '';
        switch (this.device.device()) {
            case 'touch': return this.t(`packRooms.tap.${hint}`);
            case 'gamepad': return this.t(`packRooms.pad.${hint}`, { use: name(PAD_USE), back: name(PAD_BACK) });
            default: return this.t(`packRooms.use.${hint}`);
        }
    }

    /**
     * Auto's watch, as the camp's (`GraphicsAutoRun`): a furnished room is
     * more to draw than the camp, so a device the camp runs well on may be
     * slow here (player report 2026-12-27). Only the watch: the verdict is
     * made in the camp, whose cap (`campLimits`) is a covered view's while a
     * room is up.
     */
    private readonly watch = new GraphicsAutoRun({
        mode: this.graphics.mode, campLimits: this.graphics.limits, autoWanted: () => false,
        device: gpu => this.graphics.device(gpu), noteSoftwareRenderer: device => this.graphics.noteSoftwareRenderer(device),
        recordAutoGuess: device => this.graphics.recordAutoGuess(device), recordAutoProbe: (fps, device) => this.graphics.recordAutoProbe(fps, device),
        autoStepDown: () => this.graphics.autoStepDown(),
    }, ({ preset, tell }) => {
        if (tell) this.notices.show(graphicsStepDownNotice((key, params) => this.t(key, params), preset));
    });

    constructor() {
        effect(() => {
            const settings = this.graphics.settings();
            untracked(() => this.stage?.setGraphics(settings));
        });
        // Whatever 3D the game has behind this rests while it is up.
        const uncover = this.graphics.cover();
        inject(DestroyRef).onDestroy(() => {
            uncover();
            this.watch.stop();
            this.destroyed = true;
            this.resizes?.disconnect();
            this.stage?.dispose();
            this.stage = null;
        });
        // While the view has the focus the triggers zoom it; elsewhere they page the lists, as in every dialog.
        const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
        const unpage = inject(PageOwnerService).register({
            element: host,
            selected: () => false,
            pageBy: direction => this.stage?.zoom(direction === 1 ? -1 : 1),
        });
        inject(DestroyRef).onDestroy(unpage);
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    setTime(time: StageTime): void {
        this.time.set(time);
        this.stage?.setTime(time);
    }

    /** The player's own key to interact does what Enter does here, as it does in the camp. */
    protected onInteract(event: KeyboardEvent): void {
        // The button presses itself for these two.
        if (event.key === 'Enter' || event.key === ' ' || event.repeat || event.isComposing) return;
        if (!this.bindings.actionFor(event, [INPUT_ACTIONS.HOME_INTERACT])) return;
        event.preventDefault();
        event.stopPropagation();
        this.stage?.use();
    }

    protected usePrompt(): void {
        this.focusKeys();
        this.stage?.use();
    }

    focusKeys(): void {
        this.keys().nativeElement.focus();
    }

    /**
     * A button over the room pressed with a mouse or a finger gives the room
     * its keys back, or the walk stops and Space presses that button again
     * (the old rooms' stuck player, 2026-12-24). A keyboard's or a pad's
     * press carries no `detail`, and stays where it is.
     */
    handBack(event: MouseEvent): void {
        if (event.detail > 0) this.focusKeys();
    }

    /** Show a room; answers whether it is now the one on show. `begun` hears the stage before its first room. */
    async show(set: PackRoomSet, begun?: (stage: PackRoomStage) => void): Promise<boolean> {
        this.status.set({ kind: 'loading' });
        this.filled.set(false);
        try {
            const first = !this.boot;
            const stage = await (this.boot ??= this.build());
            if (!stage || this.destroyed) return false;
            if (first) {
                stage.setTime(this.time());
                begun?.(stage);
            }
            const result = await stage.show(set);
            if (this.destroyed || result.kind === 'stale') return false;
            this.status.set(result);
            if (result.kind === 'shown') {
                // A room asked for meanwhile says so for itself.
                const pick = ++this.pick;
                if (result.filled) void result.filled.then(() => pick === this.pick && !this.destroyed && this.filled.set(true), error => this.fail(error));
                else this.filled.set(true);
            }
            return result.kind === 'shown';
        } catch (error) {
            this.fail(error);
            return false;
        }
    }

    /** The room on show is on the screen: its first frame, which links every shader, takes a second or so, and black is lifted after that. */
    drawn(): Promise<void> {
        return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    }

    private async build(): Promise<PackRoomStage | null> {
        const canvas = this.canvas().nativeElement;
        const host = this.stageHost().nativeElement;
        const create = await this.loadStage();
        if (this.destroyed) return null;
        const stage = create({
            canvas,
            keys: this.keys().nativeElement,
            resolveUrl: relative => this.assets.getAssetUrl(relative),
            graphics: gpu => {
                this.watch.begin(gpu);
                return this.graphics.settings();
            },
            limits: this.graphics.limits(),
            plainLight: this.graphics.settings().plainLight,
            reducedMotion: this.ui.reduceMotion(),
            onFrame: () => { if (this.shown()) this.watch.frame(performance.now()); },
            onFrameError: error => this.fail(error),
            onContextLost: () => this.status.set({ kind: 'lost' }),
            onHint: action => this.hint.set(action),
            onNear: action => this.near.set(action),
            onPrompt: at => this.hangPrompt(at),
            onRest: canSleep => this.rested.emit(canSleep),
            onDecor: state => this.decor.emit(state),
            onMove: state => this.moving.emit(state),
            onMovable: which => this.movable.emit(which),
            onBed: id => this.bed.emit(id),
            onBox: box => this.box.set(box),
            onPutAway: () => this.awayAsked.emit(),
            onAnchor: anchor => this.floatOver(anchor),
            onSpot: (spot, at, menu) => {
                const rect = host.getBoundingClientRect();
                const scale = host.offsetWidth / Math.max(1, rect.width);
                this.pressed.emit({ spot, menu, x: (at.x - rect.left) * scale, y: (at.y - rect.top) * scale });
            },
            onRoom: room => this.entered.emit(room),
            kept: this.kept(),
            running: pad => this.holds.isHeld(INPUT_ACTIONS.SPRINT, pad),
            // A presses whatever has the focus, so it is left to do that.
            using: pad => this.keys().nativeElement === document.activeElement && this.bindings.buttonsFor(INPUT_ACTIONS.HOME_INTERACT).some(button => button !== PAD_USE && padButtonPressed(pad, button)),
            pad: () => (this.dialogs.inputPane()?.contains(host) ? activeGamepad() : null),
        });
        this.stage = stage;
        const fit = (): void => {
            const rect = host.getBoundingClientRect();
            // Folded away beside a panel that has all the room.
            if (rect.width < 2 || rect.height < 2) return;
            const dpr = window.devicePixelRatio || 1;
            stage.resize(Math.round(rect.width * dpr), Math.round(rect.height * dpr), dpr);
        };
        fit();
        if (typeof ResizeObserver !== 'undefined') {
            this.resizes = new ResizeObserver(fit);
            this.resizes.observe(host);
        }
        return stage;
    }

    /** Over the thing, and inside the view whatever of it is out of it. */
    private hangPrompt(at: { readonly x: number; readonly y: number } | null): void {
        const { offsetWidth: wide, offsetHeight: tall } = this.stageHost().nativeElement;
        const clear = this.barRoom().nativeElement.offsetHeight;
        const within = (value: number, least: number, most: number): number => Math.max(least, Math.min(Math.max(least, most), value));
        this.prompt.set(at && { x: Math.round(within(at.x * wide, PROMPT_ROOM.x, wide - PROMPT_ROOM.x)), y: Math.round(within(at.y * tall, clear + PROMPT_ROOM.y, tall - EDGE)) });
    }

    /** Over the piece, under it where there is no room above, and never past the picture's edges. */
    private floatOver(anchor: PieceAnchor | null): void {
        const was = this.anchored();
        this.anchored.set(anchor !== null);
        if (!anchor) return;
        // Past the middle by some, or a piece slid along it would send the card to and fro.
        if (anchor.x > 0.53) this.beside.set('left');
        else if (anchor.x < 0.47) this.beside.set('right');
        const place = (): void => {
            const host = this.stageHost().nativeElement;
            const float = this.float().nativeElement;
            const [w, h] = [host.offsetWidth, host.offsetHeight];
            const [wide, tall] = [float.offsetWidth, float.offsetHeight];
            const within = (value: number, most: number): number => Math.max(EDGE, Math.min(most - EDGE, value));
            const above = anchor.top * h - tall - 8;
            const clear = this.barRoom().nativeElement.offsetHeight;
            const under = anchor.bottom * h + 8;
            // The light and view buttons keep the bottom: under the piece only when that ends over
            // them. With no room either way it lies over the piece's own top, below the bar.
            const y = above >= clear || under + tall > h - clear ? Math.max(clear, above) : under;
            const top = within(y, h - tall);
            const left = within(anchor.x * w - wide / 2, w - wide);
            // Its details have a corner: their buttons move over rather than under them.
            const card = this.card();
            const meets = card && top + tall > h - card.offsetHeight - clear;
            const beside = !meets ? left : this.beside() === 'right' ? Math.min(left, w - card.offsetWidth - wide - 2 * EDGE) : Math.max(left, card.offsetWidth + 2 * EDGE);
            float.style.transform = `translate(${Math.round(within(beside, w - wide))}px, ${Math.round(top)}px)`;
        };
        place();
        // Hidden until now, it had no size to be placed by.
        if (!was) requestAnimationFrame(() => !this.destroyed && place());
    }

    private fail(error: unknown): void {
        if (this.destroyed) return;
        console.error('[Furnished rooms]', error);
        this.status.set({ kind: 'noStage', reason: error instanceof Error ? error.message : String(error) });
    }
}
