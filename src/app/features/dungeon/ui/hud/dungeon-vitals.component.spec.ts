import { vi } from 'vitest';
// The turn-system barrel reaches the EventBus, which wraps a Phaser emitter.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { enInstant } from '../../../../../testing/en-pack';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DungeonVitalsComponent, bellyAlertFor } from './dungeon-vitals.component';

/**
 * The leader's HP and Belly at the top of the dungeon HUD, left of the floor
 * pill (owner, dec7 review 2026-12-06): always on screen, whatever the party
 * panel is folded to. The meters are the panel's own
 * (`app-dungeon-hud-meter`), so their tones and patterns are pinned once,
 * here and in dungeon-status-panel.component.spec.
 */

interface RenderOptions {
    hp?: [number, number];
    belly?: [number, number];
    /** Wraps every resolved string, so a test can tell a keyed word from an inline one. */
    wrap?: (text: string) => string;
}

function render(options: RenderOptions = {}) {
    const { hp = [20, 20], belly = [100, 100], wrap = (text: string) => text } = options;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonVitalsComponent],
        providers: [
            {
                provide: DungeonTurnStore,
                useValue: {
                    playerEntity: signal({
                        id: 'player',
                        speciesName: 'Charmander',
                        isPlayer: true,
                        statuses: [],
                        stats: { hp: hp[0], maxHp: hp[1], level: 5 },
                    }),
                    belly: signal(belly[0]),
                    maxBelly: signal(belly[1]),
                },
            },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) => wrap(enInstant(key, params)),
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(DungeonVitalsComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const meters = [...host.querySelectorAll<HTMLElement>('app-dungeon-hud-meter')];
    return { host, hp: meters[0], belly: meters[1], meters };
}

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim();

describe('the HP and Belly chip (owner, dec7 review 2026-12-06)', () => {
    const wrap = (w: string) => `«${w}»`;

    it('is one group named for what it holds, HP first, then Belly', () => {
        const hud = render({ hp: [14, 19], belly: [80, 100], wrap });
        const group = hud.host.querySelector('[role="group"]');
        expect(group?.getAttribute('aria-label')).toBe('«Your HP and Belly»');
        expect(hud.meters).toHaveLength(2);
        expect(text(hud.hp.querySelector('.key'))).toBe('«HP»');
        expect(hud.hp.getAttribute('aria-label')).toBe('«HP 14 of 19»');
        expect(text(hud.belly.querySelector('.key'))).toBe('«Belly»');
        expect(hud.belly.getAttribute('aria-label')).toBe('«Belly 80 of 100»');
    });

    it('lays both meters on one line, the numbers beside the bars and off their fills', () => {
        const hud = render({ hp: [14, 19], belly: [80, 100] });
        for (const meter of hud.meters) {
            expect(meter.getAttribute('data-layout')).toBe('inline');
            expect(meter.querySelector('.fill')!.textContent).toBe('');
            expect(meter.querySelector('.value')!.closest('.track')).toBeNull();
        }
        expect(text(hud.hp.querySelector('.value'))).toBe('14/19');
        expect(text(hud.belly.querySelector('.value'))).toBe('80/100');
    });

    it('steps HP through its tones like the party panel', () => {
        expect(render({ hp: [20, 20] }).hp.getAttribute('data-tone')).toBe('ok');
        expect(render({ hp: [9, 20] }).hp.getAttribute('data-tone')).toBe('warn');
        expect(render({ hp: [4, 20] }).hp.getAttribute('data-tone')).toBe('low');
    });

    it('is not a live region: it changes every turn, and the announcer speaks hunger', () => {
        const hud = render();
        expect(hud.host.querySelector('[aria-live]')).toBeNull();
    });
});

describe('the belly meter’s hunger state (#5509, owner 2026-12-04: not only a log line)', () => {
    const { first, second } = BALANCE.bellyWarningBelow;
    const belly = (value: number, wrap?: (w: string) => string) => render({ belly: [value, 100], wrap }).belly;

    it('maps the warning levels onto the meter’s alerts', () => {
        expect([0, 1, 2, 3].map(bellyAlertFor)).toEqual([null, 'warn', 'low', 'low']);
    });

    it('is plain at and above the first line', () => {
        for (const value of [100, first]) {
            const meter = belly(value);
            expect(meter.getAttribute('data-alert')).toBeNull();
            expect(meter.getAttribute('data-tone')).toBe('belly');
            expect(meter.querySelector('.alert-mark')).toBeNull();
            expect(meter.getAttribute('aria-label')).toBe(`Belly ${value} of 100`);
        }
    });

    it('below the first line: hatched, one "!" before the number, and said', () => {
        const meter = belly(first - 1);
        expect(meter.getAttribute('data-alert')).toBe('warn');
        expect(meter.getAttribute('data-tone')).toBe('warn');
        expect(meter.querySelector('.fill')!.classList).toContain('tone-warn');
        expect(text(meter.querySelector('.value'))).toBe(`!${first - 1}/100`);
        expect(meter.getAttribute('aria-label')).toBe(`Belly ${first - 1} of 100, getting hungry`);
    });

    it('below the second line and empty: segmented, "!!", and said', () => {
        const low = belly(second - 1);
        expect(low.getAttribute('data-alert')).toBe('low');
        expect(low.querySelector('.fill')!.classList).toContain('tone-low');
        expect(text(low.querySelector('.value'))).toBe(`!!${second - 1}/100`);
        expect(low.getAttribute('aria-label')).toBe(`Belly ${second - 1} of 100, very hungry`);

        // Empty, the bar has no fill to pattern: the marks and the words carry it.
        const empty = belly(0);
        expect(empty.getAttribute('data-alert')).toBe('low');
        expect(text(empty.querySelector('.value'))).toBe('!!0/100');
        expect(empty.getAttribute('aria-label')).toBe('Belly 0 of 100, starving');
    });

    it('says the state in the pack’s words', () => {
        const wrap = (w: string) => `«${w}»`;
        expect(belly(first - 1, wrap).getAttribute('aria-label')).toBe(`«Belly ${first - 1} of 100, getting hungry»`);
        expect(belly(0, wrap).getAttribute('aria-label')).toBe('«Belly 0 of 100, starving»');
    });

    it('leaves HP without a mark', () => {
        expect(render({ belly: [0, 100] }).hp.getAttribute('data-alert')).toBeNull();
    });
});
