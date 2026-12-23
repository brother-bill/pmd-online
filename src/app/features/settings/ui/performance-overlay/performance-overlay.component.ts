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
    type ElementRef,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { PerformanceOverlayService } from '../../../../core/services/performance-overlay/performance-overlay.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { INPUT_ACTIONS, eventToken, unshiftedToken } from '../../../../shared/config/input-bindings.config';
import { LIVE_RENDERERS } from '../../../../shared/lib/graphics/graphics-settings';
import { readHudObstacles } from '../../../../shared/lib/hud-obstacle/hud-obstacle';
import { acceptsTypedText } from '../../../../shared/lib/input/typed-text';
import { SCREEN_NOTICE_AVOID_ATTR, placeScreenNotice, type NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { documentLocale } from '../../../../shared/lib/util/intl-locale';
import { PerformanceSampler, type PerformanceReading } from './performance-sampler';

const ACTION = INPUT_ACTIONS.PERFORMANCE_OVERLAY;
/** How often the numbers move: twice a second can be read, every frame cannot. */
const REFRESH_MS = 500;

/**
 * The performance overlay (owner 2026-12-21), for every player: the frame
 * rate and its 1% low, the frame time, and, with a 3D view up, the
 * triangles and draw calls of a whole frame, the quality, the size it is
 * drawn at and the graphics card. In a 2D scene it says there is no 3D view.
 *
 * On and off is `PerformanceOverlayService.shown`: this shortcut (Ctrl+Shift+F
 * by default; a key or a pad button of the player's in Change controls) or
 * Settings → Video → Show performance, the pad's and the finger's way.
 * Mounted once in the game shell, beside the quick mute.
 *
 * **It costs nothing while off**: no animation frame is asked for, no
 * signal written and no renderer touched. While on, `PerformanceSampler`
 * counts each frame and the text is written every `REFRESH_MS`.
 *
 * **It is never in the way**: no pointer events and nothing focusable, in
 * the top left corner or the nearest place to it clear of the HUD, the chat,
 * the minimap and the touch controls (`placeScreenNotice`), under every
 * dialog. On an upright phone the canvas is a strip, so it keeps off that
 * too where there is room. Hidden from assistive tech, which would read
 * numbers that never settle; turning it on or off by key or button is said
 * once in a polite status line.
 *
 * Screen space, a canvas sibling (ui-scale.config.ts): one font size off
 * `--ui-magnification` on the host, every other length in em.
 */
@Component({
    selector: 'app-performance-overlay',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(document:keydown)': 'keydown($event)' },
    template: `
        <p class="sr-only" role="status" aria-live="polite" data-testid="performance-status">{{ status() }}</p>
        @if (overlay.shown()) {
            <div #insetProbe class="inset-probe" aria-hidden="true"></div>
            @if (lines(); as lines) {
                <div
                    #box
                    class="performance pmd-hud-panel"
                    aria-hidden="true"
                    data-testid="performance-overlay"
                    data-screen-notice-avoid
                    [class.placed]="spot() !== null"
                    [style.left.px]="spot()?.left ?? 0"
                    [style.top.px]="spot()?.top ?? 0">
                    @for (line of lines; track $index) {
                        <p class="line" [class.lead]="$first">{{ line }}</p>
                    }
                </div>
            }
        }
    `,
    styles: [
        `
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            .inset-probe {
                position: fixed;
                top: 0;
                left: 0;
                width: 0;
                height: 0;
                visibility: hidden;
                pointer-events: none;
                padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px)
                    env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
            }

            .performance {
                position: fixed;
                z-index: var(--pmd-z-performance);
                box-sizing: border-box;
                width: max-content;
                max-width: min(18em, calc(100vw - 24px));
                padding: 0.4em 0.7em;
                pointer-events: none;
                user-select: none;
                /* Measured before it is shown: the next frame places it. */
                visibility: hidden;
            }

            .performance.placed {
                visibility: visible;
            }

            .line {
                margin: 0;
                font-size: max(12px, 0.85em);
                font-variant-numeric: tabular-nums;
                overflow-wrap: anywhere;
            }

            .lead {
                color: var(--pmd-gold);
            }
        `,
    ],
})
export class PerformanceOverlayComponent {
    protected readonly overlay = inject(PerformanceOverlayService);
    private readonly graphics = inject(GraphicsSettingsService);
    private readonly bindings = inject(InputBindingsService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly touch = inject(TouchDeviceService);
    private readonly trans = inject(TranslationService);
    private readonly document = inject(DOCUMENT);

    private readonly box = viewChild<ElementRef<HTMLElement>>('box');
    private readonly insetProbe = viewChild<ElementRef<HTMLElement>>('insetProbe');

    private readonly binding = computed(() => this.bindings.bindings()[ACTION]);
    private readonly sampler = new PerformanceSampler();
    private readonly reading = signal<PerformanceReading | null>(null);
    private raf: number | null = null;
    private refreshedMs: number | null = null;
    private placeNext = false;
    private held = false;

    /** What the status line last said. */
    protected readonly status = signal('');
    /** Where the panel stands; null until it has been measured. */
    protected readonly spot = signal<{ readonly left: number; readonly top: number } | null>(null);
    protected readonly lines = computed(() => this.linesOf(this.reading()));

    constructor() {
        effect(() => {
            const shown = this.overlay.shown();
            untracked(() => (shown ? this.start() : this.stop()));
        });
        effect(() => {
            this.gamepad.registerAction(ACTION, { gamepad: { buttons: [...this.binding().buttons] } });
        });
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed())
            .subscribe(event => {
                if (event.action !== ACTION) return;
                const pressed = event.type !== 'up';
                if (pressed && !this.held) this.toggle();
                this.held = pressed;
            });
        inject(DestroyRef).onDestroy(() => {
            this.stop();
            this.gamepad.unregisterAction(ACTION);
        });
    }

    protected keydown(event: KeyboardEvent): void {
        if (event.repeat || event.isComposing || event.defaultPrevented) return;
        // A bare key remapped here stays a letter in a text field; a Ctrl or
        // Cmd chord (the default) types nothing, so it answers there too.
        if (!(event.ctrlKey || event.metaKey) && acceptsTypedText(event.target)) return;
        const keys = this.binding().keys;
        const bare = unshiftedToken(event);
        if (!keys.includes(eventToken(event)) && !(bare !== null && keys.includes(bare))) return;
        event.preventDefault();
        this.toggle();
    }

    private toggle(): void {
        const shown = this.overlay.toggle();
        this.status.set(this.t(shown ? 'story.settings.video.performance.on' : 'story.settings.video.performance.off'));
    }

    private start(): void {
        if (this.raf !== null) return;
        this.document.addEventListener('visibilitychange', this.visibilityChanged);
        this.raf = requestAnimationFrame(this.frame);
    }

    private stop(): void {
        if (this.raf === null) return;
        cancelAnimationFrame(this.raf);
        this.raf = null;
        this.document.removeEventListener('visibilitychange', this.visibilityChanged);
        this.sampler.stop();
        this.refreshedMs = null;
        this.placeNext = false;
        this.reading.set(null);
        this.spot.set(null);
    }

    private readonly visibilityChanged = (): void => this.sampler.restart();

    private readonly frame = (nowMs: number): void => {
        this.raf = requestAnimationFrame(this.frame);
        this.sampler.frame(nowMs, LIVE_RENDERERS);
        if (this.placeNext) {
            // The frame after the text changed: its new size is laid out.
            this.placeNext = false;
            this.place();
        }
        this.refreshedMs ??= nowMs;
        if (nowMs - this.refreshedMs < REFRESH_MS) return;
        this.refreshedMs = nowMs;
        const reading = this.sampler.read();
        if (!reading) return;
        this.reading.set(reading);
        this.placeNext = true;
    };

    private linesOf(reading: PerformanceReading | null): readonly string[] | null {
        if (!reading) return null;
        const locale = documentLocale(this.document);
        const whole = (value: number) => Math.round(value).toLocaleString(locale);
        const one = (value: number) => value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
        const lines = [
            this.t('story.settings.video.performance.fps', { fps: whole(reading.fps), low: whole(reading.lowFps) }),
            this.t('story.settings.video.performance.frame', { ms: one(reading.frameMs) }),
        ];
        const view = reading.view;
        if (!view) return [...lines, this.t('story.settings.video.performance.no3d')];
        lines.push(
            this.t('story.settings.video.performance.triangles', { value: whole(view.triangles) }),
            this.t('story.settings.video.performance.draws', { value: whole(view.drawCalls) }),
            this.qualityLine(),
            this.t('story.settings.video.performance.resolution', { width: view.width, height: view.height }),
        );
        if (view.gpu) lines.push(view.gpu);
        return lines;
    }

    private qualityLine(): string {
        const name = this.t(`story.settings.video.preset.${this.graphics.preset() ?? 'custom'}.name`);
        return this.graphics.mode() === 'auto'
            ? this.t('story.settings.video.performance.qualityAuto', { preset: name })
            : this.t('story.settings.video.performance.quality', { preset: name });
    }

    /** Top left, or as near to it as is clear of everything else on the screen. */
    private place(): void {
        const box = this.box()?.nativeElement;
        const view = this.document.defaultView;
        const probe = this.insetProbe()?.nativeElement;
        if (!box || !view || !probe) return;
        const obstacles: NoticeRect[] = readHudObstacles(this.document, box);
        for (const element of Array.from(this.document.querySelectorAll(`[${SCREEN_NOTICE_AVOID_ATTR}]`))) {
            if (element !== box) obstacles.push(element.getBoundingClientRect());
        }
        if (this.touch.isPortraitTouch()) {
            const canvas = this.document.getElementById('game-container');
            if (canvas) obstacles.push(canvas.getBoundingClientRect());
        }
        const inset = view.getComputedStyle(probe);
        const px = (value: string) => Number.parseFloat(value) || 0;
        const { left, top } = placeScreenNotice({
            viewport: { width: view.innerWidth, height: view.innerHeight },
            insets: {
                top: px(inset.paddingTop),
                right: px(inset.paddingRight),
                bottom: px(inset.paddingBottom),
                left: px(inset.paddingLeft),
            },
            margin: BALANCE.screenNotice.marginPx,
            size: { width: box.offsetWidth, height: box.offsetHeight },
            obstacles,
            anchor: { x: 0, y: 0 },
        });
        const had = this.spot();
        if (had?.left !== left || had.top !== top) this.spot.set({ left, top });
    }

    private t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }
}
