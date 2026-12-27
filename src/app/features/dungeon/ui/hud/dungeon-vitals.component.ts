import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../lib/turn-system';
import { bellyWarningLevel } from '../../lib/turn-system/belly-warning';
import { DungeonHudMeterComponent, type HudMeterAlert } from './leader-panel/hud-meter.component';

/** The belly meter's spoken reading at each `bellyWarningLevel`. */
const BELLY_ARIA = [
    'dungeon.hud.belly_aria',
    'dungeon.hud.belly_aria_hungry',
    'dungeon.hud.belly_aria_very_hungry',
    'dungeon.hud.belly_aria_starving',
] as const;

/** The belly's warning over its own tone, from `bellyWarningLevel`: none, then `warn`, then `low`. */
export function bellyAlertFor(level: number): HudMeterAlert | null {
    return level === 0 ? null : level === 1 ? 'warn' : 'low';
}

/**
 * The leader's HP and Belly, always on screen (owner, dec7 review
 * 2026-12-06): at the top, to the LEFT of the floor and turn pill, level with
 * the party panel's Exploring / In combat line. They used to live only in the
 * leader's row of the party panel, and a player who keeps that panel
 * collapsed never saw the belly at all (the compact column draws only a thin
 * HP bar). The party panel keeps the leader's face, name and level beside
 * the teammates'; the leader's HP and belly live here only (owner playtest
 * 2026-12-10 took the panel's second HP bar out), and the EXP bar is gone
 * (the battle log says what EXP each fight gave).
 *
 * The same meters as the panel (`app-dungeon-hud-meter`): the numbers beside
 * the bar, never on its fill, and HP's and a hungry belly's states drawn as
 * patterns and "!" marks as well as colors (WCAG 1.4.1). Each meter is
 * `role="img"` with one spoken reading; the chip is a group named for what it
 * holds. Not a live region: it changes every turn, and the HUD announcer
 * already speaks the hunger lines.
 *
 * Design space: raw 1920x1080 px, fonts times --ui-font-scale, colors from
 * the --dhud-* tokens.
 */
@Component({
    selector: 'app-dungeon-vitals',
    standalone: true,
    imports: [DungeonHudMeterComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="vitals" data-hud-obstacle data-screen-notice-avoid role="group" [attr.aria-label]="t('dungeon.hud.vitals_aria')">
            <app-dungeon-hud-meter
                class="meter hp"
                layout="inline"
                [key]="t('dungeon.hud.hp')"
                [value]="hp()"
                [max]="maxHp()"
                [label]="t('dungeon.hud.hp_aria', { hp: hp(), max: maxHp() })" />
            <app-dungeon-hud-meter
                class="meter belly"
                kind="belly"
                layout="inline"
                [key]="t('dungeon.hud.belly')"
                [value]="store.belly()"
                [max]="store.maxBelly()"
                [alert]="bellyAlert()"
                [label]="bellyLabel()" />
        </div>
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            :host {
                display: block;
                pointer-events: none;
                color: var(--dhud-text);
            }

            /* The pill's own shape, so the row reads as one strip */
            .vitals {
                @include chrome.panel-frame;
                display: flex;
                align-items: center;
                gap: 16px;
                margin: 0;
                padding: 6px 16px;
                border-radius: 999px;
                /* The key sizes to its word (Belly, Barriga, おなか), the
                   number to the widest reading, so the bar never jumps as
                   the numbers change. */
                --dhud-meter-key-w: auto;
                --dhud-meter-value-w: 2.9em;
            }

            /* Wide enough that the bar, not the number, takes the eye:
               at 168px "100/100" left the bar a 45px stub (capture
               2026-12-07). */
            .meter {
                flex: none;
                width: 240px;
                --dhud-meter-track: 8px;
            }

            /* A text size that leaves the top row short of room (hud-fit.ts):
               HP over Belly, half as wide. */
            :host-context(.top-narrow) .vitals {
                flex-direction: column;
                align-items: flex-start;
                gap: 4px;
                border-radius: chrome.$radius;
            }

            :host-context(.phone) .vitals {
                gap: 10px;
                padding: 4px 10px;
            }

            /* Stacked under a centered floor counter (hud-fit.ts) */
            :host-context(.hud-frame.centered.phone[data-vitals='under-stack']) .vitals {
                gap: 0;
                padding: 0 10px;
            }

            :host-context(.phone) .meter {
                width: 180px;
                --dhud-meter-track: 6px;
            }
        `,
    ],
})
export class DungeonVitalsComponent {
    protected readonly store = inject(DungeonTurnStore);
    private readonly trans = inject(TranslationService);

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected readonly hp = computed(() => this.store.playerEntity()?.stats?.hp ?? 0);
    protected readonly maxHp = computed(() => this.store.playerEntity()?.stats?.maxHp ?? 0);

    /**
     * The belly below Explorers of Sky's hunger lines (#5509, owner
     * 2026-12-04: a visible critical-hunger state, not only a log line):
     * hatched below the first, segmented below the second and empty.
     */
    private readonly bellyWarning = computed(() => bellyWarningLevel(this.store.belly()));
    protected readonly bellyAlert = computed(() => bellyAlertFor(this.bellyWarning()));

    /** The belly's spoken reading, with its hunger state. Read at render so a language switch re-reads it. */
    protected bellyLabel(): string {
        const key = BELLY_ARIA[this.bellyWarning()];
        return this.t(key, { belly: this.store.belly(), max: this.store.maxBelly() });
    }
}
