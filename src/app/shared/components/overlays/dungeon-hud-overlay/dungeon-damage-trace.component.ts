import { ChangeDetectionStrategy, Component, inject, isDevMode } from '@angular/core';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { AutoScrollOverflowDirective } from '../../../directives/auto-scroll-overflow.directive';

/**
 * Dev-only damage tuning overlay (design doc 01 tuning workflow).
 * Toggled with F3 while in a dungeon; prints per hit:
 * raw calc damage → post-tuning damage → HP remaining.
 */
@Component({
    selector: 'app-dungeon-damage-trace',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(window:keydown.f3)': 'onToggle($event)',
    },
    imports: [AutoScrollOverflowDirective],
    template: `
        @if (devMode && store.damageTraceEnabled()) {
        <div class="trace-panel" aria-hidden="true">
            <div class="trace-title">dmg trace (F3)</div>
            @for (trace of store.damageTraces(); track $index) {
            <div class="trace-row" appAutoScrollLine [class.tuned]="trace.rawDamage !== trace.tunedDamage">
                <span class="turn">T{{ trace.turn }}</span>
                {{ trace.attacker }} → {{ trace.target }} · {{ trace.moveName }} ·
                {{ trace.rawDamage }} → {{ trace.tunedDamage }} · HP
                {{ trace.targetHpAfter }}/{{ trace.targetMaxHp }}
            </div>
            } @empty {
            <div class="trace-row" appAutoScrollLine>no hits yet</div>
            }
        </div>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: none;
            }

            /* Above the HUD dock's reach (hud-dock.service.ts), like every
               other panel in the HUD: the dock owns the bottom-right. */
            .trace-panel {
                position: absolute;
                bottom: calc(16px + var(--hud-dock-block-size, 0px) / var(--ui-scale, 1));
                right: 16px;
                max-width: 420px;
                background: rgba(0, 0, 0, 0.8);
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: 4px;
                padding: 6px 8px;
                font-family: monospace;
                font-size: 11px;
                color: #cfd8dc;
            }

            .trace-title {
                color: var(--pmd-gold-bright);
                margin-bottom: 4px;
            }

            /* One line per hit, panned rather than ellipsed
               (appAutoScrollLine owns the overflow): the numbers at the
               END of the line — raw → tuned, HP after — are the reason this
               panel exists, and they are what the ellipsis was eating. */
            .trace-row {
                white-space: nowrap;
            }

            .trace-row.tuned {
                color: #80deea;
            }

            .turn {
                opacity: 0.6;
                margin-right: 4px;
            }
        `,
    ],
})
export class DungeonDamageTraceComponent {
    protected readonly store = inject(DungeonTurnStore);
    protected readonly devMode = isDevMode();

    onToggle(event: Event): void {
        if (!this.devMode) return;
        event.preventDefault();
        this.store.toggleDamageTrace();
    }
}
