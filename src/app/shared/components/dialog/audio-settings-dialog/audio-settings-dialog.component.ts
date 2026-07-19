import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { AudioSettingsService } from '../../../../core/services/audio-settings/audio-settings.service';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { UI_SFX_VOLUME } from '../../../config/ui-sfx.config';

/**
 * Main menu → Settings → Audio. Sliders apply live (music reacts while
 * you drag) and persist via AudioSettingsService (localStorage).
 */
@Component({
    selector: 'app-audio-settings-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame role="dialog" aria-label="Audio settings">
            <h2 class="title">Audio</h2>

            <div class="row">
                <label for="vol-master">Master</label>
                <input
                    id="vol-master"
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    [value]="pct(settings.master())"
                    (input)="onMaster($event)" />
                <span class="pct" aria-hidden="true">{{ pct(settings.master()) }}%</span>
            </div>

            <div class="row">
                <label for="vol-music">Music</label>
                <input
                    id="vol-music"
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    [value]="pct(settings.music())"
                    (input)="onMusic($event)" />
                <span class="pct" aria-hidden="true">{{ pct(settings.music()) }}%</span>
            </div>

            <div class="row">
                <label for="vol-sfx">Sound Effects</label>
                <input
                    id="vol-sfx"
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    [value]="pct(settings.sfx())"
                    (input)="onSfx($event)" />
                <span class="pct" aria-hidden="true">{{ pct(settings.sfx()) }}%</span>
            </div>

            <h2 class="title controls-title">Controls</h2>
            <ul class="controls" aria-label="Control reference">
                <li><span class="ctrl">Move</span><span class="desc">Arrow keys / WASD · left stick / d-pad</span></li>
                <li><span class="ctrl">Attack</span><span class="desc">Space · A button</span></li>
                <li><span class="ctrl">Quick moves</span><span class="desc">Hold Q / LT / RT → direction, d-pad, stick, or A·B·X·Y</span></li>
                <li><span class="ctrl">Menu / Items</span><span class="desc">Tab or Esc · Start / X</span></li>
                <li><span class="ctrl">Aim / target</span><span class="desc">Hold Z, C, or R · Y button</span></li>
                <li><span class="ctrl">Run</span><span class="desc">Shift or B · B button</span></li>
                <li><span class="ctrl">Message history</span><span class="desc">T</span></li>
            </ul>

            <div class="actions" pmdDialogFooter>
                <button type="button" class="pmd-button" (click)="dialogRef.close()">Done</button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 420px;
            }

            .title {
                margin: 0 0 14px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .controls-title {
                margin-top: 8px;
                padding-top: 12px;
                border-top: 1px solid rgba(255, 255, 255, 0.2);
            }

            .controls {
                list-style: none;
                margin: 0 0 12px;
                padding: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .controls li {
                display: grid;
                grid-template-columns: 120px 1fr;
                gap: 10px;
                padding: 3px 0;
            }

            .controls .ctrl {
                color: var(--pmd-gold-bright);
            }

            .controls .desc {
                opacity: 0.85;
            }

            .row {
                display: grid;
                grid-template-columns: 120px 1fr 48px;
                align-items: center;
                gap: 10px;
                margin-bottom: 12px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            input[type='range'] {
                width: 100%;
                accent-color: var(--pmd-gold);
                cursor: pointer;
            }

            .pct {
                text-align: right;
                font-variant-numeric: tabular-nums;
            }

            .actions {
                display: flex;
                justify-content: flex-end;
                margin-top: 6px;
            }
        `,
    ],
})
export class AudioSettingsDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly settings = inject(AudioSettingsService);
    private readonly soundFx = inject(LibSoundFxService);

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

    protected onSfx(event: Event): void {
        this.settings.setSfx(this.read(event));
        this.blip();
    }

    /** Audible preview at the new level (music previews itself live). */
    private blip(): void {
        this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
    }
}
