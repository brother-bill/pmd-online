import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import type { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { describeStatus } from '../../../lib/status/describe-status';
import type { StatusBagItem, StatusSubject, StatusWeather } from '../../../lib/status/describe-status';
import type { NaturalRegenRule } from '../../../lib/turn-system/natural-regen';
import { StatusSheetComponent } from '../../status-sheet/status-sheet.component';

/** What the opener hands the panel: who, and what the floor's sky is doing. */
export interface StatusPanelData {
    subject: StatusSubject;
    weather?: StatusWeather | null;
    /** How this run heals the team (`DungeonRunService.naturalRegenRule`). */
    regen?: NaturalRegenRule;
    /** The bag's exclusive items that help it on this floor (`floorBagItems`); a town subject carries its own. */
    bagItems?: readonly StatusBagItem[];
}

/**
 * The Status panel (doc 30 §3.1): the numbers behind the HUD's two arrows.
 *
 * The badge row over the leader's sprite aggregates every raised stat into
 * one up arrow and every lowered one into one down arrow — a deliberate
 * choice, and one that leaves the player knowing only that SOMETHING moved.
 * This is where the something is named: every stat stage with the multiplier
 * it is actually worth, the action-speed rule in plain words, and one row per
 * active modifier — held item, status, weather, ability, IQ — carrying the
 * number it contributes. Under them, every IQ skill the Pokémon has
 * unlocked, read-only: the town menu's Team page opens this panel, so a
 * Pokémon's skills are readable there and not only at Chansey's desk,
 * where they are changed (owner 2026-12-06).
 *
 * Every fact comes from `describeStatus()`, which is pure and shared: the
 * dungeon Tab menu, the dungeon HUD and the town Tab menu all open THIS
 * dialog with the same model, so the town's leader and the floor's leader can
 * never be described by two different sets of rules. The body is
 * `StatusSheetComponent`, the same view Chansey's team desk shows for any
 * roster member, so the desk and this panel cannot disagree either.
 *
 * Accessibility: the rows are a list of headed groups, not a table of colour.
 * A raised stage reads "+2", a lowered one "-2", and the arrow glyph beside
 * them is `aria-hidden` decoration — shape and text carry the direction, never
 * the colour (WCAG 1.4.1). The frame supplies the dialog role, its accessible
 * name, the focus trap and the X; `DialogService` supplies the pad. The
 * panel has no control of its own: B, Escape and the X close it (#3392).
 * Focus opens parked on the first heading (`cdkFocusInitial`, no ring),
 * because the X is the only other stop and a panel opened to be read
 * should not open with its dismissal under the cursor.
 */
@Component({
    selector: 'app-status-panel-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, StatusSheetComponent],
    template: `
        <app-pmd-dialog-frame
            [label]="t('story.status.aria')"
            [title]="t('story.status.title')"
            [subtitle]="subtitle()">
            <app-status-sheet [report]="report()" [headingLevel]="3" [focusFirst]="true" />
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px, --ui-font-scale is 1, and
               the pane zoom does the magnifying (ui-scale.config.ts). The
               sheet sizes itself in em off this. */
            app-pmd-dialog-frame {
                width: 460px;
                line-height: 1.35;
            }

            app-status-sheet {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }
        `,
    ],
})
export class StatusPanelDialogComponent {
    private readonly trans = inject(TranslationService);
    private readonly data = inject<StatusPanelData>(DIALOG_DATA);

    protected readonly report = computed(() =>
        describeStatus(this.data.subject, this.data.weather ?? null, this.data.regen, this.data.bagItems),
    );

    protected readonly subtitle = computed(() =>
        this.t('story.status.subtitle', {
            name: this.report().name,
            level: this.report().level,
        }),
    );

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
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
    regen?: NaturalRegenRule,
    bagItems?: readonly StatusBagItem[],
): void {
    dialogService.open<StatusPanelDialogComponent, StatusPanelData>(StatusPanelDialogComponent, {
        data: { subject, weather, regen, bagItems },
    });
}
