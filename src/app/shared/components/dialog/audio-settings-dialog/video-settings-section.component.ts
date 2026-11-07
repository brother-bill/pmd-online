import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { LibGameButtonDirective, LibGameRangeDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { GRAPHICS } from '../../../config/graphics.config';
import {
    GRAPHICS_PRESET_ORDER,
    type GraphicsControl,
    type GraphicsMode,
    type GraphicsPreset,
    type GraphicsSettings,
} from '../../../lib/graphics/graphics-settings';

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
 * controls behind a disclosure. Everything applies live through
 * `GraphicsSettingsService`, which a 3D view reads; nothing here knows a
 * renderer.
 *
 * The controls are the dialog's own kinds, reached the dialog's way:
 * native radios in a named group (Tab lands on the checked one, the arrows
 * move it; the pad's d-pad walks them and A checks), native checkboxes,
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
    imports: [LibGameButtonDirective, LibGameRangeDirective],
    template: `
        <h2 class="title controls-title">{{ t('story.settings.video.title') }}</h2>
        <p class="hint">{{ t('story.settings.video.hint') }}</p>

        <div class="group" role="radiogroup" aria-labelledby="video-quality-label">
            <span id="video-quality-label" class="group-label">{{ t('story.settings.video.qualityLabel') }}</span>
            @for (option of presetOptions(); track option.mode) {
                <div class="preset">
                    <label class="option">
                        <input
                            type="radio"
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

                <div class="row radios" role="radiogroup" aria-labelledby="video-texture-label">
                    <span id="video-texture-label">{{ t('story.settings.video.texture.label') }}</span>
                    <div class="options">
                        @for (size of textureSizes; track size) {
                            <label class="option">
                                <input type="radio" name="pmd-video-texture" [value]="size"
                                    [checked]="size === settings().textureSize"
                                    (change)="onControl('textureSize', size)" />
                                {{ t('story.settings.video.texture.value', { px: size }) }}
                            </label>
                        }
                    </div>
                </div>

                <div class="row radios" role="radiogroup" aria-labelledby="video-shadow-label">
                    <span id="video-shadow-label">{{ t('story.settings.video.shadow.label') }}</span>
                    <div class="options">
                        @for (size of shadowSizes; track size) {
                            <label class="option">
                                <input type="radio" name="pmd-video-shadow" [value]="size"
                                    [checked]="size === settings().shadowMapSize"
                                    (change)="onControl('shadowMapSize', size)" />
                                {{ t(shadowKey(size)) }}
                            </label>
                        }
                    </div>
                </div>

                <div class="row check">
                    <label for="video-ao">{{ t('story.settings.video.ao.label') }}</label>
                    <input id="video-ao" type="checkbox" [checked]="settings().ambientOcclusion"
                        (change)="onToggle('ambientOcclusion', $event)" />
                </div>
                <div class="row check">
                    <label for="video-bloom">{{ t('story.settings.video.bloom.label') }}</label>
                    <input id="video-bloom" type="checkbox" [checked]="settings().bloom"
                        (change)="onToggle('bloom', $event)" />
                </div>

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

                <div class="row radios" role="radiogroup" aria-labelledby="video-dpr-label" aria-describedby="video-dpr-hint">
                    <span id="video-dpr-label">{{ t('story.settings.video.dpr.label') }}</span>
                    <div class="options">
                        @for (cap of dprCaps; track cap) {
                            <label class="option">
                                <input type="radio" name="pmd-video-dpr" [value]="cap"
                                    [checked]="cap === graphics.limits().devicePixelRatioCap"
                                    (change)="graphics.setLimit('devicePixelRatioCap', cap)" />
                                {{ t('story.settings.video.dpr.value', { value: cap }) }}
                            </label>
                        }
                    </div>
                </div>
                <p id="video-dpr-hint" class="hint">{{ t('story.settings.video.dpr.hint') }}</p>

                <div class="row radios" role="radiogroup" aria-labelledby="video-fps-label">
                    <span id="video-fps-label">{{ t('story.settings.video.fps.label') }}</span>
                    <div class="options">
                        @for (cap of fpsCaps; track cap) {
                            <label class="option">
                                <input type="radio" name="pmd-video-fps" [value]="cap"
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
                gap: var(--ui-space-1);
            }

            .preset .desc {
                padding-left: calc(24px * var(--ui-chrome, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                opacity: 0.75;
            }

            .option {
                display: inline-flex;
                align-items: center;
                gap: var(--ui-space-3);
                cursor: pointer;
            }

            input[type='radio'],
            input[type='checkbox'] {
                width: 18px;
                height: 18px;
                margin: 0;
                accent-color: var(--pmd-gold);
                cursor: pointer;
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

            .row.radios .options {
                grid-column: 2 / -1;
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-3) calc(14px * var(--ui-chrome, 1));
            }

            .row.check input {
                justify-self: start;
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

    /** What the quality is now, in words, for the live region: empty until the player changes something. */
    protected readonly qualityAnnouncement = signal('');

    protected t(key: string, params?: Record<string, string | number>): string {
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
