import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibToolTipDirective } from '@singularity/ngx-ui';
import { DungeonTurnStore } from '../../lib/turn-system';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { PhoneLayoutService } from '../../services/phone-layout/phone-layout.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';

/**
 * The mark at the head of each row, by state: a checklist's tick and its
 * empty ring. A done job and an open one differ by this glyph and by the
 * strike-through as well as by colour (WCAG 1.4.1), so the two still read
 * apart in greyscale. Both come from the fallback face (the game font has
 * neither), so they are drawn at the same weight; the game font's own
 * bullet was a single pixel at HUD size.
 */
export const OBJECTIVE_MARK = { done: '✓', open: '○' } as const;

/** `Requests {{done}}/{{taken}}`'s two numbers (doc 69 §3 [D], §13 Q2). */
export function requestCounts(objectives: readonly { done: boolean }[]): { done: number; taken: number } {
    return { done: objectives.filter(o => o.done).length, taken: objectives.length };
}

/**
 * In-run requests tracker (doc 05, 2026-07-15; doc 69 §3 [D], ticket H6):
 * the accepted missions that target THIS dungeon, on the right edge above
 * the bottom bar, so nobody has to remember what they signed up for. Lines
 * tick off (○ becomes ✓, plus a strike-through) as objectives complete.
 *
 * The header counts objectives done out of missions taken into this run
 * (`Requests 1/2`), not the board's cap of 8 (owner, §13 Q2). With none
 * taken it says so, and where to get some. It folds to its header with the
 * chevron or `J` (`dhud.fold-requests`, the overlay's key), remembered per
 * device (`DungeonHudPrefs.requests`); the chevron is a `libGameBtn` with
 * `aria-expanded`, so its state is spoken.
 *
 * The tick and the strike-through are presentation only, so a done line
 * also carries a visually hidden "Completed:" before its label (WCAG 1.3.1 /
 * 1.4.1) — a screen reader hears the state, not just the job.
 *
 * A panel of the HUD family (#3114): `chrome.panel-frame`, the title on a
 * header strip, rows in `--dhud-text` and a done row in `--pmd-ok`, every
 * pair held to AA over a white floor in `ui-colours.config.spec.ts`.
 */
@Component({
    selector: 'app-dungeon-mission-tracker',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibToolTipDirective, LibGameButtonDirective],
    template: `
        <aside class="tracker" data-hud-obstacle [class.collapsed]="collapsed()" [attr.aria-label]="t('dungeon.hud.requests.aria')">
            <div class="title">
                <span class="count" aria-hidden="true">{{
                    t('dungeon.hud.requests.title', { done: counts().done, taken: counts().taken })
                }}</span>
                <span class="sr-only">{{
                    t('dungeon.hud.requests.title_aria', { done: counts().done, taken: counts().taken })
                }}</span>
                <button
                    type="button"
                    libGameBtn
                    variant="ghost"
                    class="fold"
                    aria-controls="dhud-requests-list"
                    [attr.aria-expanded]="!collapsed()"
                    [attr.aria-label]="t('dungeon.hud.requests.fold')"
                    [libTooltip]="foldKey()" libTooltipPassEscape
                    (mousedown)="$event.preventDefault()"
                    (click)="toggle()">
                    <span class="key" aria-hidden="true">{{ foldKey() }}</span>
                    <span class="chevron" aria-hidden="true">{{ collapsed() ? '▴' : '▾' }}</span>
                </button>
            </div>
            <div id="dhud-requests-list" class="body" [hidden]="collapsed()">
                @if (store.missionObjectives().length > 0) {
                <ul class="objectives">
                    @for (objective of store.missionObjectives(); track objective.label) {
                    <li class="objective" [class.done]="objective.done">
                        <span class="mark" aria-hidden="true">{{
                            objective.done ? mark.done : mark.open
                        }}</span>
                        <span class="label">
                            @if (objective.done) {
                            <span class="sr-only">{{ t('dungeon.hud.tracker.done') }} </span>
                            }
                            {{ objective.label }}
                        </span>
                    </li>
                    }
                </ul>
                } @else {
                <p class="none">{{ t('dungeon.hud.requests.none') }}</p>
                }
            </div>
        </aside>
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            /* As tall as its content, and never taller than the slot the
               overlay gives it: past that the list scrolls inside the card,
               so the frame stays whole (integration pass 2026-11-06: in a
               phone's strip the slot cut the card off at its second line). */
            :host {
                display: flex;
                flex-direction: column;
                flex: 0 1 auto;
                min-height: 0;
                pointer-events: none;
            }

            .tracker {
                @include chrome.panel-frame;
                display: flex;
                flex-direction: column;
                flex: 0 1 auto;
                min-height: 0;
                overflow: hidden;
            }

            /* The list takes the pointer so a wheel or a finger scrolls it */
            .body {
                min-height: 0;
                overflow: hidden auto;
                overscroll-behavior: contain;
                pointer-events: auto;
                @include chrome.game-scrollbar-thin;
            }

            /* The card's title row, in the header tokens: the count, then
               the fold chevron with its key at the row's end */
            .title {
                @include chrome.header-strip(11px, top);
                display: flex;
                align-items: center;
                gap: 6px;
                padding: 3px 4px 3px 10px;
                letter-spacing: 1px;
                flex: none;
            }

            .tracker.collapsed .title {
                border-radius: 4px;
            }

            .count {
                flex: 1 1 auto;
                font-variant-numeric: tabular-nums;
            }

            /* The chevron: a ghost button, 44px tall to the touch (SC 2.5.8)
               while it reads as a small key chip. The panel takes no clicks;
               this button does. */
            .fold {
                pointer-events: auto;
                display: inline-flex;
                align-items: center;
                gap: 4px;
                min-width: 44px;
                min-height: 44px;
                margin: -10px 0;
                padding: 0 6px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .key {
                padding: 1px 4px;
                border: 1px solid var(--dhud-chip-edge);
                border-radius: 3px;
            }

            .none {
                margin: 0;
                padding: 5px 10px 7px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                color: var(--dhud-text-dim);
            }

            /* Rows sit well apart and a wrapped label's lines close
               together, so a long job reads as one row, not two */
            .objectives {
                display: flex;
                flex-direction: column;
                gap: 8px;
                list-style: none;
                margin: 0;
                padding: 5px 10px 7px;
            }

            /* The mark sits in a column of its own, so a label that wraps
               lines up under its first word rather than under the mark */
            .objective {
                display: flex;
                gap: 6px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
            }

            .mark {
                flex: none;
                width: 1em;
                text-align: center;
            }

            /* The game font draws well inside its em box, so a unitless 1
               still clears its glyphs; the mark keeps the row's own box */
            .label {
                min-width: 0;
                line-height: 1;
                overflow-wrap: anywhere;
            }

            .objective.done {
                color: var(--pmd-ok);
            }

            .objective.done .label {
                text-decoration: line-through;
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                margin: -1px;
                padding: 0;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
                border: 0;
            }
        `,
    ],
})
export class DungeonMissionTrackerComponent {
    protected readonly store = inject(DungeonTurnStore);
    private readonly trans = inject(TranslationService);
    private readonly ui = inject(UiSettingsService);
    private readonly layout = inject(PhoneLayoutService);
    private readonly bindings = inject(InputBindingsService);
    protected readonly mark = OBJECTIVE_MARK;

    protected readonly counts = computed(() => requestCounts(this.store.missionObjectives()));
    protected readonly collapsed = computed(
        () => this.ui.dungeonHudPrefs(this.layout.phone()).requests === 'collapsed',
    );

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /** The bound fold key, as the Controls dialog names it ("J"). */
    protected foldKey(): string {
        const token = this.bindings.keysFor(INPUT_ACTIONS.DUNGEON_FOLD_REQUESTS)[0];
        return token ? keyName(token, (key, params) => this.t(key, params)) : '';
    }

    toggle(): void {
        this.ui.toggleDungeonHudFold('requests', this.layout.phone());
    }
}
