import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
    LibGameButtonDirective,
    LibGameCheckboxDirective,
    LibGameChoiceDirective,
    LibGameRadioDirective,
    LibGameRangeDirective,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { GraphicsSettingsService } from '../../../../../core/services/graphics/graphics-settings.service';
import { InputBindingsService } from '../../../../../core/services/input/input-bindings.service';
import { PerformanceOverlayService } from '../../../../../core/services/performance-overlay/performance-overlay.service';
import { GRAPHICS } from '../../../../../shared/config/graphics.config';
import { INPUT_ACTIONS } from '../../../../../shared/config/input-bindings.config';
import { keyName } from '../../../../../shared/lib/controls-labels/controls-labels';
import { Home3dOverlayService } from '../../../../home/services/home-3d-overlay.service';
import { View2dOnlyService } from '../../../../home/services/view-2d-only.service';
import {
    GRAPHICS_PRESET_ORDER,
    type GraphicsControl,
    type GraphicsMode,
    type GraphicsPreset,
    type GraphicsSettings,
} from '../../../../../shared/lib/graphics/graphics-settings';

/** The shadow map sizes' names, in `GRAPHICS.controls.shadowMapSizes` order. Literal keys, for `i18n-keys.spec.ts`. */
const SHADOW_KEYS: Readonly<Record<number, string>> = {
    0: 'story.settings.video.shadow.off',
    1024: 'story.settings.video.shadow.low',
    2048: 'story.settings.video.shadow.medium',
    4096: 'story.settings.video.shadow.high',
};

/** A range control: the settings column it moves, and how its value reads as a whole percent or a plain number. */
interface RangeControl {
    readonly control: Extract<GraphicsControl, 'foliageDensity' | 'drawDistance' | 'renderScale'>;
    readonly id: string;
    readonly labelKey: string;
    readonly valueKey: string;
    /** The setting's value shown on the slider: a share as a percent, a distance as itself. */
    readonly percent: boolean;
}

const RANGES: readonly RangeControl[] = [
    { control: 'foliageDensity', id: 'video-foliage', labelKey: 'story.settings.video.foliage.label', valueKey: 'story.settings.video.percent', percent: true },
    { control: 'drawDistance', id: 'video-draw', labelKey: 'story.settings.video.draw.label', valueKey: 'story.settings.video.draw.value', percent: false },
    { control: 'renderScale', id: 'video-scale', labelKey: 'story.settings.video.renderScale.label', valueKey: 'story.settings.video.percent', percent: true },
];

/**
 * Settings → Video (#3531), a section of the settings dialog: the quality
 * (Auto, Low, Medium, High, Ultra, or Custom once an Advanced control has
 * moved), each with its one line, "Reset to Auto", and the Advanced
 * controls behind a disclosure, with "Show performance" (the performance
 * overlay's switch for a pad or a finger) above them, and the simple camp
 * (owner 2026-12-29), which asks first. Everything applies live through
 * `GraphicsSettingsService`, which a 3D view reads; nothing here knows a
 * renderer.
 *
 * The controls are the dialog's own kinds, reached the dialog's way:
 * native radios in a named group (Tab lands on the checked one, the arrows
 * move it; the pad's d-pad walks them and A checks) and native checkboxes,
 * each in an ngx-ui choice row (`libGameChoice`: a 44px tap target that
 * carries the focus ring), a radio group laid out as an even grid,
 * `libGameRange` sliders (the d-pad nudges a focused one through
 * `DialogService.adjustFocusedRange`) and `libGameBtn` buttons. The focus
 * ring is the app's one, on every focusable.
 *
 * Screen space inside a CDK pane, so real px, as the dialog's own rows.
 */
@Component({
    selector: 'app-video-settings-section',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibGameRangeDirective, LibGameChoiceDirective, LibGameCheckboxDirective, LibGameRadioDirective],
    template: `
        <h2 class="title controls-title">{{ t('story.settings.video.title') }}</h2>
        <p class="hint">{{ t('story.settings.video.hint') }}</p>

        <div class="group" role="radiogroup" aria-labelledby="video-quality-label">
            <span id="video-quality-label" class="group-label">{{ t('story.settings.video.qualityLabel') }}</span>
            @for (option of presetOptions(); track option.mode) {
                <div class="preset">
                    <label libGameChoice class="option">
                        <input
                            type="radio"
                            libGameRadio
                            name="pmd-video-quality"
                            [value]="option.mode"
                            [checked]="option.mode === graphics.mode()"
                            [attr.aria-describedby]="'video-quality-' + option.mode + '-desc'"
                            (change)="onMode(option.mode)" />
                        {{ option.name }}
                    </label>
                    <span class="desc" [id]="'video-quality-' + option.mode + '-desc'">{{ option.desc }}</span>
                </div>
            }
        </div>

        @if (simpleOffered) {
            <label libGameChoice class="toggle-row">
                <input id="video-simple-camp" type="checkbox" libGameCheckbox aria-describedby="video-simple-camp-hint"
                    [checked]="view2d.simple()"
                    (change)="onSimpleCamp($event)" />
                {{ t('story.settings.video.simpleCamp.label') }}
            </label>
            <p id="video-simple-camp-hint" class="hint">{{ t('story.settings.video.simpleCamp.hint') }}</p>
            <p class="sr-only" role="status" aria-live="polite">{{ simpleAnnouncement() }}</p>
        }

        <label libGameChoice class="toggle-row">
            <input id="video-performance" type="checkbox" libGameCheckbox aria-describedby="video-performance-hint"
                [checked]="performance.shown()"
                (change)="onPerformance($event)" />
            {{ t('story.settings.video.performance.label') }}
        </label>
        <p id="video-performance-hint" class="hint">{{ performanceHint() }}</p>

        <div class="actions-row">
            <!-- Never disabled: at Auto it still forgets the verdict, so the
                 next 3D camp measures again, and focus is never dropped. -->
            <button
                type="button"
                libGameBtn variant="secondary"
                class="video-reset"
                (click)="onReset()">
                {{ t('story.settings.video.reset') }}
            </button>
            <button
                type="button"
                libGameBtn variant="secondary"
                class="video-advanced"
                aria-controls="video-advanced"
                [attr.aria-expanded]="advancedOpen()"
                (click)="advancedOpen.set(!advancedOpen())">
                {{ t('story.settings.video.advanced') }}
            </button>
        </div>
        <!-- Says what a choice did when the choice is not a keypress on the
             radio itself: a reset, or an Advanced control making it Custom. -->
        <p class="sr-only" role="status" aria-live="polite">{{ qualityAnnouncement() }}</p>

        @if (advancedOpen()) {
            <div id="video-advanced" class="advanced">
                <p class="hint">{{ t('story.settings.video.advancedHint') }}</p>

                <div class="choice-group" role="radiogroup" aria-labelledby="video-texture-label">
                    <span id="video-texture-label" class="group-label">{{ t('story.settings.video.texture.label') }}</span>
                    <div class="choice-grid">
                        @for (size of textureSizes; track size) {
                            <label libGameChoice>
                                <input type="radio" libGameRadio name="pmd-video-texture" [value]="size"
                                    [checked]="size === settings().textureSize"
                                    (change)="onControl('textureSize', size)" />
                                {{ t('story.settings.video.texture.value', { px: size }) }}
                            </label>
                        }
                    </div>
                </div>

                <div class="choice-group" role="radiogroup" aria-labelledby="video-shadow-label">
                    <span id="video-shadow-label" class="group-label">{{ t('story.settings.video.shadow.label') }}</span>
                    <div class="choice-grid">
                        @for (size of shadowSizes; track size) {
                            <label libGameChoice>
                                <input type="radio" libGameRadio name="pmd-video-shadow" [value]="size"
                                    [checked]="size === settings().shadowMapSize"
                                    (change)="onControl('shadowMapSize', size)" />
                                {{ t(shadowKey(size)) }}
                            </label>
                        }
                    </div>
                </div>

                <label libGameChoice class="toggle-row">
                    <input id="video-ao" type="checkbox" libGameCheckbox [checked]="settings().ambientOcclusion"
                        (change)="onToggle('ambientOcclusion', $event)" />
                    {{ t('story.settings.video.ao.label') }}
                </label>
                <label libGameChoice class="toggle-row">
                    <input id="video-bloom" type="checkbox" libGameCheckbox [checked]="settings().bloom"
                        (change)="onToggle('bloom', $event)" />
                    {{ t('story.settings.video.bloom.label') }}
                </label>

                @for (range of ranges; track range.control) {
                    <div class="row slider">
                        <label [for]="range.id">{{ t(range.labelKey) }}</label>
                        <input
                            [id]="range.id"
                            type="range"
                            libGameRange
                            [min]="bounds(range).min"
                            [max]="bounds(range).max"
                            [step]="bounds(range).step"
                            [value]="sliderValue(range)"
                            [attr.aria-valuetext]="valueText(range)"
                            (input)="onRange(range, $event)" />
                        <span class="pct" aria-hidden="true">{{ valueText(range) }}</span>
                    </div>
                }

                <div class="choice-group" role="radiogroup" aria-labelledby="video-dpr-label" aria-describedby="video-dpr-hint">
                    <span id="video-dpr-label" class="group-label">{{ t('story.settings.video.dpr.label') }}</span>
                    <div class="choice-grid">
                        @for (cap of dprCaps; track cap) {
                            <label libGameChoice>
                                <input type="radio" libGameRadio name="pmd-video-dpr" [value]="cap"
                                    [checked]="cap === graphics.limits().devicePixelRatioCap"
                                    (change)="graphics.setLimit('devicePixelRatioCap', cap)" />
                                {{ t('story.settings.video.dpr.value', { value: cap }) }}
                            </label>
                        }
                    </div>
                </div>
                <p id="video-dpr-hint" class="hint">{{ t('story.settings.video.dpr.hint') }}</p>

                <div class="choice-group" role="radiogroup" aria-labelledby="video-fps-label">
                    <span id="video-fps-label" class="group-label">{{ t('story.settings.video.fps.label') }}</span>
                    <div class="choice-grid">
                        @for (cap of fpsCaps; track cap) {
                            <label libGameChoice>
                                <input type="radio" libGameRadio name="pmd-video-fps" [value]="cap"
                                    [checked]="cap === graphics.limits().fpsCap"
                                    (change)="graphics.setLimit('fpsCap', cap)" />
                                {{ cap === 0 ? t('story.settings.video.fps.none') : t('story.settings.video.fps.value', { fps: cap }) }}
                            </label>
                        }
                    </div>
                </div>
            </div>
        }
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .title {
                margin: var(--ui-space-4) 0 calc(14px * var(--ui-chrome, 1));
                padding-top: var(--ui-space-5);
                border-top: 1px solid rgba(255, 255, 255, 0.2);
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            /* The 12px phone floor, as the dialog's own hints (see
               .chat-hint there): --ui-text-floor, 12 real px on a phone. */
            .hint {
                margin: calc(-1 * var(--ui-space-3)) 0 var(--ui-space-5);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                opacity: 0.7;
            }

            .group {
                display: grid;
                gap: var(--ui-space-3);
                margin-bottom: var(--ui-space-5);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .group-label {
                margin-bottom: var(--ui-space-1);
            }

            .preset {
                display: grid;
            }

            /* A choice row (ngx-ui: box, 44px hit area, ring, hover), inside
               the content box: the scroll region clips at that edge. */
            .option,
            .toggle-row {
                padding: 0 var(--ui-space-3);
            }

            /* Under its radio's words: the row's padding, then the box (1.5em)
               and gap (0.6em) of the 13px row, in px because the line is set
               smaller. */
            .preset .desc {
                padding-left: calc(var(--ui-space-3) + 27.3px * var(--ui-font-scale, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                opacity: 0.75;
            }

            .toggle-row {
                margin-bottom: var(--ui-space-4);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.3;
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
                grid-template-columns: repeat(auto-fill, minmax(min(100%, 7em), 1fr));
                gap: var(--ui-space-2);
            }

            .choice-grid .lib-game-choice {
                padding: 0 var(--ui-space-3);
            }

            .actions-row {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-4);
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
                line-height: 1.3;
            }

            .lib-game-range {
                width: 100%;
            }

            .pct {
                text-align: right;
                font-variant-numeric: tabular-nums;
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                margin: -1px;
                padding: 0;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
                border: 0;
            }
        `,
    ],
})
export class VideoSettingsSectionComponent {
    protected readonly graphics = inject(GraphicsSettingsService);
    protected readonly performance = inject(PerformanceOverlayService);
    protected readonly view2d = inject(View2dOnlyService);
    private readonly home3d = inject(Home3dOverlayService);
    private readonly dialogs = inject(DialogService);
    private readonly bindings = inject(InputBindingsService);
    private readonly trans = inject(TranslationService);

    protected readonly settings = this.graphics.settings;
    protected readonly advancedOpen = signal(false);
    protected readonly ranges = RANGES;
    protected readonly textureSizes = GRAPHICS.controls.textureSizes.map(row => row.size);
    protected readonly shadowSizes = GRAPHICS.controls.shadowMapSizes;
    protected readonly dprCaps = GRAPHICS.controls.devicePixelRatioCaps;
    protected readonly fpsCaps = GRAPHICS.controls.fpsCaps;

    /** Auto, the four presets, and Custom only while it is the choice: each named, with its one line. */
    protected readonly presetOptions = computed(() => {
        const mode = this.graphics.mode();
        const modes: GraphicsMode[] = ['auto', ...GRAPHICS_PRESET_ORDER, ...(mode === 'custom' ? ['custom' as const] : [])];
        return modes.map(option => ({
            mode: option,
            name: this.t(`story.settings.video.preset.${option}.name`),
            desc: option === 'auto' ? this.autoDescription() : this.t(`story.settings.video.preset.${option}.desc`),
        }));
    });

    /** What Show performance shows, and its key while it has one. */
    protected readonly performanceHint = computed(() => {
        const key = this.bindings.bindings()[INPUT_ACTIONS.PERFORMANCE_OVERLAY].keys[0];
        return key
            ? this.t('story.settings.video.performance.hintKey', { key: keyName(key, (k, p) => this.t(k, p)) })
            : this.t('story.settings.video.performance.hint');
    });

    /**
     * The simple camp is a choice only where there is another: a device that
     * cannot draw 3D has it anyway.
     */
    protected readonly simpleOffered = this.home3d.enabled() && !this.view2d.cannotDraw();
    /** What the switch did, for the live region. */
    protected readonly simpleAnnouncement = signal('');

    /** What the quality is now, in words, for the live region: empty until the player changes something. */
    protected readonly qualityAnnouncement = signal('');

    protected t(key: string, params?: object): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected shadowKey(size: number): string {
        return SHADOW_KEYS[size] ?? SHADOW_KEYS[0];
    }

    protected onReset(): void {
        this.graphics.resetToAuto();
        this.qualityAnnouncement.set(this.t('story.settings.video.resetAnnounce'));
    }

    protected onMode(mode: GraphicsMode): void {
        if (mode === 'custom') return;
        this.graphics.setMode(mode);
    }

    protected onControl<K extends GraphicsControl>(control: K, value: GraphicsSettings[K]): void {
        const was = this.graphics.mode();
        this.graphics.setControl(control, value);
        if (was !== 'custom') this.qualityAnnouncement.set(this.t('story.settings.video.customAnnounce'));
    }

    protected onPerformance(event: Event): void {
        this.performance.setShown((event.target as HTMLInputElement).checked);
    }

    /** To the simple camp only once the player knows what it leaves out; back to 3D at once. */
    protected async onSimpleCamp(event: Event): Promise<void> {
        const box = event.target as HTMLInputElement;
        const simple = box.checked;
        if (simple) {
            // Not ticked until it is so.
            box.checked = false;
            const sure = await this.dialogs.confirm({
                title: this.t('story.settings.video.simpleCamp.confirm.title'),
                body: this.t('story.settings.video.simpleCamp.confirm.body'),
                confirmLabel: this.t('story.settings.video.simpleCamp.confirm.yes'),
                cancelLabel: this.t('story.settings.video.simpleCamp.confirm.no'),
            });
            if (!sure) return;
            box.checked = true;
        }
        this.view2d.choose(simple);
        this.simpleAnnouncement.set(this.t(simple ? 'story.settings.video.simpleCamp.on' : 'story.settings.video.simpleCamp.off'));
    }

    protected onToggle(control: 'ambientOcclusion' | 'bloom', event: Event): void {
        this.onControl(control, (event.target as HTMLInputElement).checked);
    }

    protected onRange(range: RangeControl, event: Event): void {
        const raw = Number((event.target as HTMLInputElement).value);
        this.onControl(range.control, range.percent ? raw / 100 : raw);
    }

    protected bounds(range: RangeControl): { min: number; max: number; step: number } {
        const bounds = GRAPHICS.controls[range.control];
        if (!range.percent) return { ...bounds };
        return { min: Math.round(bounds.min * 100), max: Math.round(bounds.max * 100), step: Math.round(bounds.step * 100) };
    }

    protected sliderValue(range: RangeControl): number {
        const value = this.settings()[range.control];
        return range.percent ? Math.round(value * 100) : value;
    }

    protected valueText(range: RangeControl): string {
        const value = this.sliderValue(range);
        return this.t(range.valueKey, range.percent ? { pct: value } : { value });
    }

    /** Auto's line: what it picks from, and what it is using here once it has picked. */
    private autoDescription(): string {
        const desc = this.t('story.settings.video.preset.auto.desc');
        const verdict = this.graphics.autoVerdict();
        if (this.graphics.mode() !== 'auto') return desc;
        const now = verdict
            ? this.t('story.settings.video.preset.auto.using', { preset: this.presetName(verdict.preset) })
            : this.t('story.settings.video.preset.auto.pending');
        return `${desc} ${now}`;
    }

    private presetName(preset: GraphicsPreset): string {
        return this.t(`story.settings.video.preset.${preset}.name`);
    }
}
