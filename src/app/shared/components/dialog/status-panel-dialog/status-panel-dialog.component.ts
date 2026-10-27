import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import type { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { translateLine } from '../../../lib/dungeon/turn-system/log-line';
import type { LogLine } from '../../../lib/dungeon/turn-system/log-line';
import { describeStatus } from '../../../lib/status/describe-status';
import type {
    ModifierSource,
    StatusSubject,
    StatusWeather,
} from '../../../lib/status/describe-status';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/** What the opener hands the panel: who, and what the floor's sky is doing. */
export interface StatusPanelData {
    subject: StatusSubject;
    weather?: StatusWeather | null;
}

/** Modifier groups, in the order the panel stacks them. */
const SOURCES: readonly ModifierSource[] = ['item', 'status', 'weather', 'ability', 'iq'];

/** Each group's heading. Static keys so `validate:story-keys` can see them. */
const SOURCE_KEY: Record<ModifierSource, string> = {
    item: 'story.status.source.item',
    status: 'story.status.source.status',
    weather: 'story.status.source.weather',
    ability: 'story.status.source.ability',
    iq: 'story.status.source.iq',
};

/**
 * The Status panel (doc 30 §3.1): the numbers behind the HUD's two arrows.
 *
 * The badge row over the leader's sprite aggregates every raised stat into
 * one up arrow and every lowered one into one down arrow — a deliberate
 * choice, and one that leaves the player knowing only that SOMETHING moved.
 * This is where the something is named: every stat stage with the multiplier
 * it is actually worth, the action-speed rule in plain words, and one row per
 * active modifier — held item, status, weather, ability, IQ — carrying the
 * number it contributes.
 *
 * Every fact comes from `describeStatus()`, which is pure and shared: the
 * dungeon Tab menu, the dungeon HUD and the town Tab menu all open THIS
 * dialog with the same model, so the town's leader and the floor's leader can
 * never be described by two different sets of rules.
 *
 * Accessibility: the rows are a list of headed groups, not a table of colour.
 * A raised stage reads "+2", a lowered one "-2", and the arrow glyph beside
 * them is `aria-hidden` decoration — shape and text carry the direction, never
 * the colour (WCAG 1.4.1). The frame supplies the dialog role, its accessible
 * name and the focus trap; `DialogService` supplies the pad and the roving
 * arrow walk, so keyboard, gamepad and touch all reach the one control.
 */
@Component({
    selector: 'app-status-panel-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame
            [label]="t('story.status.aria')"
            [title]="t('story.status.title')"
            [subtitle]="subtitle()">
            <div class="content">
                <section class="block">
                    <h3 class="block-title">{{ t('story.status.section.stats') }}</h3>
                    <p class="hp">
                        {{ t('story.status.hp', { hp: report().hp, max: report().maxHp }) }}
                    </p>
                    <ul class="stat-grid">
                        @for (row of report().baseStats; track row.stat) {
                        <li class="stat-cell">
                            <span class="stat-name">{{ line(row.label) }}</span>
                            <span class="stat-value">{{ row.value }}</span>
                        </li>
                        }
                    </ul>
                </section>

                @if (report().stages.length > 0) {
                <section class="block">
                    <h3 class="block-title">{{ t('story.status.section.stages') }}</h3>
                    @if (!report().stagesChanged) {
                    <p class="quiet">{{ t('story.status.stages.none') }}</p>
                    }
                    <ul class="rows">
                        @for (row of report().stages; track row.stat) {
                        <li class="row" [class.quiet]="row.neutral">
                            <!-- Glyph is decoration: the signed number beside
                                 it is what carries the direction (WCAG 1.4.1) -->
                            <span class="glyph" aria-hidden="true">{{ stageGlyph(row.stage) }}</span>
                            <span class="row-name">{{ line(row.label) }}</span>
                            <span class="row-effect">{{ stageText(row) }}</span>
                        </li>
                        }
                    </ul>
                </section>
                }

                @if (report().speed; as speed) {
                <section class="block">
                    <h3 class="block-title">{{ t('story.status.section.speed') }}</h3>
                    <p class="speed-level">
                        {{ t('story.status.speed.level', { level: speedLevelText(speed.level) }) }}
                    </p>
                    <p class="speed-rule">{{ line(speed.rule) }}</p>
                </section>
                }

                <section class="block">
                    <h3 class="block-title">{{ t('story.status.section.modifiers') }}</h3>
                    @if (report().modifiers.length === 0) {
                    <p class="quiet">{{ t('story.status.modifiers.none') }}</p>
                    }
                    @for (group of groups(); track group.source) {
                    <h4 class="group-title">{{ t(sourceKey(group.source)) }}</h4>
                    <ul class="rows">
                        @for (row of group.rows; track row.id) {
                        <li class="row">
                            <span class="row-name">{{ row.name }}</span>
                            <span class="row-effect">{{ line(row.effect) }}</span>
                            @if (row.turns !== undefined) {
                            <span class="turns">{{ turnsText(row.turns) }}</span>
                            }
                        </li>
                        }
                    </ul>
                    }
                </section>
            </div>

            <button type="button" libGameBtn variant="secondary" class="close" pmdDialogFooter (click)="close()">
                {{ t('story.status.close') }}
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px, --ui-font-scale is 1, and
               the pane zoom does the magnifying — see ui-scale.config.ts. The
               explicit line-height is the pane rule: "normal" is re-resolved
               per used font size under "zoom", so game-font text stops
               tracking the viewport (CLAUDE.md, "Line boxes in screen
               space"). */
            app-pmd-dialog-frame {
                width: 460px;
                line-height: 1.35;
            }

            .content {
                display: flex;
                flex-direction: column;
                gap: 12px;
            }

            .block {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .block-title {
                margin: 0;
                font-size: 13px;
                font-weight: normal;
                color: var(--pmd-gold-bright);
            }

            .group-title {
                margin: 6px 0 0;
                font-size: 11px;
                font-weight: normal;
                opacity: 0.75;
            }

            .hp {
                margin: 0;
                font-size: 12px;
            }

            .quiet {
                margin: 0;
                font-size: 11px;
                opacity: 0.65;
            }

            .stat-grid {
                display: grid;
                grid-template-columns: repeat(2, 1fr);
                gap: 2px 12px;
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .stat-cell {
                display: flex;
                justify-content: space-between;
                gap: 8px;
                font-size: 12px;
                background: rgba(255, 255, 255, 0.06);
                border-radius: 3px;
                padding: 2px 6px;
            }

            .stat-value {
                color: var(--pmd-gold-bright);
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 2px;
            }

            .row {
                display: flex;
                align-items: baseline;
                gap: 6px;
                font-size: 12px;
                background: rgba(255, 255, 255, 0.06);
                border-radius: 3px;
                padding: 3px 6px;
            }

            .row.quiet {
                background: none;
                opacity: 0.55;
            }

            .glyph {
                flex: none;
                width: 1em;
                text-align: center;
            }

            .row-name {
                flex: none;
                min-width: 5.5em;
            }

            .row-effect {
                flex: 1;
                min-width: 0;
                opacity: 0.85;
            }

            .turns {
                flex: none;
                font-size: 10px;
                color: var(--pmd-gold-bright);
            }

            .speed-level {
                margin: 0;
                font-size: 12px;
                color: var(--pmd-gold-bright);
            }

            .speed-rule {
                margin: 0;
                font-size: 12px;
            }

            .close {
                margin-top: 8px;
                align-self: flex-end;
            }
        `,
    ],
})
export class StatusPanelDialogComponent {
    private readonly trans = inject(TranslationService);
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly data = inject<StatusPanelData>(DIALOG_DATA);

    protected readonly report = computed(() =>
        describeStatus(this.data.subject, this.data.weather ?? null),
    );

    /** Modifier rows grouped by family, empty families dropped. */
    protected readonly groups = computed(() =>
        SOURCES.map(source => ({
            source,
            rows: this.report().modifiers.filter(row => row.source === source),
        })).filter(group => group.rows.length > 0),
    );

    protected readonly subtitle = computed(() =>
        this.t('story.status.subtitle', {
            name: this.report().speciesName,
            level: this.report().level,
        }),
    );

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /** Resolve a `LogLine` — nested params included — at render time. */
    protected line(value: LogLine): string {
        return translateLine(value, (key, params) => this.t(key, params));
    }

    protected sourceKey(source: ModifierSource): string {
        return SOURCE_KEY[source];
    }

    protected stageGlyph(stage: number): string {
        return stage > 0 ? '▲' : stage < 0 ? '▼' : '·';
    }

    /** "+2 (x1.25)" / "-4 (x0.63)" / "normal". */
    protected stageText(row: { stage: number; multiplier: number; neutral: boolean }): string {
        if (row.neutral) return this.t('story.status.stage.neutral');
        return this.t(row.stage > 0 ? 'story.status.stage.up' : 'story.status.stage.down', {
            stage: Math.abs(row.stage),
            multiplier: row.multiplier,
        });
    }

    /** Half speed is the one level that is not a whole number of turns. */
    protected speedLevelText(level: number): string {
        return level < 1 ? '½' : String(level);
    }

    protected turnsText(turns: number): string {
        return this.t(turns === 1 ? 'story.status.turns-one' : 'story.status.turns', { turns });
    }

    protected close(): void {
        this.dialogRef.close();
    }
}

/**
 * The one way in. Three entry points open this panel — the dungeon Tab menu,
 * the dungeon HUD's own banner and the town Tab menu — and a shared opener is
 * what keeps them from drifting into three differently-fed dialogs (the town
 * one forgetting the weather argument is exactly the bug this closes off).
 */
export function openStatusPanel(
    dialogService: DialogService,
    subject: StatusSubject,
    weather: StatusWeather | null = null,
): void {
    dialogService.open<StatusPanelDialogComponent, StatusPanelData>(StatusPanelDialogComponent, {
        data: { subject, weather },
    });
}
