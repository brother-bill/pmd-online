import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { DEFAULT_PMD_STAT_STAGES, statStageMultiplier, unlockedIqSkills } from '../../../../../shared/lib/pokemon-data';
import { StatusPanelDialogComponent } from './status-panel-dialog.component';
import type { StatusPanelData } from './status-panel-dialog.component';
import { enText } from '../../../../../../testing/en-pack';

/**
 * The Status panel, rendered against the REAL en.json — so a row whose key
 * was never written fails HERE as prose, not as `story.status.state.burn` in
 * a player's panel.
 *
 * The panel exists because the HUD's two aggregated arrows say only that
 * SOMETHING moved (`badges/status-badge-icons.ts`). So the assertions below
 * are about the thing the arrows cannot say: the stat named, the number it
 * moved by, the rule for a speed that is not 1, and each modifier family
 * showing up with its own contribution.
 */

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_match, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        ),
};

function render(data: StatusPanelData) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close: () => undefined } },
            { provide: TranslationService, useValue: transStub },
        ],
    });
    const fixture = TestBed.createComponent(StatusPanelDialogComponent);
    fixture.detectChanges();
    return { fixture, text: () => (fixture.nativeElement as HTMLElement).textContent ?? '' };
}

const LEADER: StatusPanelData = {
    subject: {
        speciesName: 'Charmander',
        stats: {
            hp: 18,
            maxHp: 44,
            atk: 12,
            def: 9,
            spAtk: 14,
            spDef: 10,
            speed: 11,
            level: 7,
            travelSpeed: 2,
            types: ['Fire'],
            ability: 'Blaze',
            iq: 0,
            statStages: { ...DEFAULT_PMD_STAT_STAGES, atk: DEFAULT_PMD_STAT_STAGES.atk + 2 },
        },
        statuses: [{ type: 'burn', turnsLeft: 5 }],
        heldItem: 'power_band',
    },
    weather: 'sandstorm',
};

describe('the Status panel', () => {
    it('names the stat the arrow only hinted at, with its multiplier', () => {
        const { fixture, text } = render(LEADER);
        try {
            expect(text()).toContain('Attack');
            // +2 stages and what that is actually worth, from the stage table
            // the damage reads (Attack: EoS's offensive table, 332/256).
            const worth = Math.round(statStageMultiplier('atk', DEFAULT_PMD_STAT_STAGES.atk + 2) * 100) / 100;
            expect(worth).toBe(1.3);
            expect(text()).toContain(`+2 (x${worth})`);
            // The five neutral stats still have rows, and read as neutral.
            expect(text()).toContain('normal');
        } finally {
            fixture.destroy();
        }
    });

    it('spells the action-speed rule out in words', () => {
        const { fixture, text } = render(LEADER);
        try {
            expect(text()).toContain('Speed level 2');
            expect(text()).toContain(enText('story.status.speed.double'));
        } finally {
            fixture.destroy();
        }
    });

    it('writes the half-speed rule for a slowed leader', () => {
        const slow = {
            ...LEADER,
            subject: { ...LEADER.subject, stats: { ...LEADER.subject.stats, travelSpeed: 0.5 } },
        };
        const { fixture, text } = render(slow);
        try {
            expect(text()).toContain('Speed level ½');
            expect(text()).toContain(enText('story.status.speed.half'));
        } finally {
            fixture.destroy();
        }
    });

    it('shows every modifier family with the number it contributes', () => {
        const { fixture, text } = render(LEADER);
        try {
            const body = text();
            // Held item: the band, and the +10 it is worth.
            expect(body).toContain('Power Band');
            expect(body).toContain('Attack +10');
            // Status: the burn, its clock and its two numbers.
            expect(body).toContain('Burn');
            expect(body).toContain('5 turns left');
            expect(body).toContain(
                `${BALANCE.statusDot.burn.damage} HP next turn, then every ${BALANCE.statusDot.burn.everyTurns} turns.`,
            );
            expect(body).toContain(`Every hit it lands deals about x${Math.round(BALANCE.burnDamageScalar * 100) / 100}.`);
            // Weather: the chip and its cadence, from the same knobs the
            // engine ticks with (#5509 moved the cadence under regen's).
            expect(body).toContain(
                `${BALANCE.damagingWeatherDamage} HP every ${BALANCE.damagingWeatherTickEvery} turns`,
            );
            // Ability: its own PMD description, not a placeholder.
            expect(body).toContain('Blaze');
            expect(body).not.toContain(enText('story.status.ability.unknown'));
        } finally {
            fixture.destroy();
        }
    });

    for (const type of ['poison', 'badPoison'] as const) {
        it(`writes ${type}'s EoS rule: next turn, then every ${BALANCE.statusDot[type].everyTurns}`, () => {
            const poisoned: StatusPanelData = {
                ...LEADER,
                subject: { ...LEADER.subject, statuses: [{ type, turnsLeft: -1 }] },
            };
            const { fixture, text } = render(poisoned);
            try {
                const rule = BALANCE.statusDot[type];
                expect(text()).toContain(
                    `${rule.damage} HP next turn, then every ${rule.everyTurns} turns. No natural healing.`,
                );
            } finally {
                fixture.destroy();
            }
        });
    }

    it('renders a town leader with no dungeon-only sections', () => {
        const town: StatusPanelData = {
            subject: {
                speciesName: 'Bulbasaur',
                stats: {
                    hp: 60,
                    maxHp: 60,
                    atk: 30,
                    def: 30,
                    spAtk: 35,
                    spDef: 35,
                    speed: 28,
                    level: 20,
                    ability: 'Overgrow',
                },
                heldItem: 'power_band',
            },
        };
        const { fixture, text } = render(town);
        try {
            const body = text();
            expect(body).toContain('Bulbasaur');
            expect(body).toContain('Power Band');
            expect(body).not.toContain(enText('story.status.section.stages'));
            expect(body).not.toContain(enText('story.status.section.speed'));
            expect(body).not.toContain(enText('story.status.source.weather'));
        } finally {
            fixture.destroy();
        }
    });

    it('leaves no raw i18n key on the panel', () => {
        const { fixture, text } = render(LEADER);
        try {
            expect(text()).not.toMatch(/story\.status\./);
            expect(text()).not.toMatch(/dungeon\.log\./);
            expect(text()).not.toMatch(/\{\{\w+\}\}/);
        } finally {
            fixture.destroy();
        }
    });

    /**
     * Close is the frame's X (#3392), and the X is not focused on open: with
     * no other control, CDK's first-tabbable would put the cursor on the
     * dismissal. The first heading takes it instead, with no ring.
     */
    it('has no control of its own and parks focus on its first heading', () => {
        const { fixture } = render(LEADER);
        try {
            const el = fixture.nativeElement as HTMLElement;
            expect(el.querySelectorAll('button:not([data-pmd-frame-close])')).toHaveLength(0);
            const initial = el.querySelectorAll('[cdkFocusInitial]');
            expect(initial).toHaveLength(1);
            expect(initial[0].getAttribute('role')).toBe('heading');
            expect(initial[0].getAttribute('aria-level')).toBe('3');
            expect(initial[0].getAttribute('tabindex')).toBe('-1');
            expect(initial[0].hasAttribute('data-lib-focus-target')).toBe(true);
        } finally {
            fixture.destroy();
        }
    });

    /**
     * Discord, 2026-12-04: the panel showed only the IQ skills that move a
     * stat (two rows under Modifiers), and the full list lived at Chansey's
     * desk. The panel opened from a floor (a `DungeonEntity` carries `iq` and
     * `iqGroup`) lists EVERY unlocked skill, the same list the desk shows.
     */
    it('lists every IQ skill the Pokémon has unlocked, not only the stat ones', () => {
        const iq = 400;
        const group = 'A';
        const unlocked = unlockedIqSkills(iq, group);
        expect(unlocked.length).toBeGreaterThan(2);
        const { fixture } = render({
            ...LEADER,
            subject: { ...LEADER.subject, stats: { ...LEADER.subject.stats, iq, iqGroup: group } },
        });
        try {
            const section = (fixture.nativeElement as HTMLElement).querySelector('[data-testid="status-iq-skills"]');
            expect(section).not.toBeNull();
            const rows = [...section!.querySelectorAll('li')].map(li => li.querySelector('.row-name')?.textContent?.trim());
            expect(rows).toEqual(unlocked.map(skill => skill.name));
        } finally {
            fixture.destroy();
        }
    });
});

