import { vi } from 'vitest';
// The turn-system barrel reaches the EventBus, which wraps a Phaser emitter.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../core/services/asset.service';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { WeatherType } from '../../lib/turn-system/dungeon-turn.store';
import { enInstant } from '../../../../../testing/en-pack';
import { DungeonStatusPanelComponent } from './dungeon-status-panel.component';
import { hudMeterTone } from './leader-panel/hud-meter.component';
import { expProgress } from './leader-panel/exp-progress';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * The leader block (doc 69 §3 [G], ticket H2; a row of the party panel since
 * the owner's 2026-11-04 notes): the leader's face, name and level, then the
 * HP, EXP and belly meters on one line each. The AI allies are team rows
 * (party-sidebar.component.spec).
 *
 * The status chips (doc 30 §3.1; was the HUD half of `e2e/tests/status.spec.ts`
 * and `status-badges.spec.ts`): a status on the leader's store snapshot,
 * which `status-engine.spec.ts` proves the engine publishes, becomes a chip
 * that NAMES the status in text, with frame 0 of the same `icon/` strip the
 * over-the-head badge plays beside it as pure decoration (`alt=""`: WCAG
 * 1.4.1 / 4.1.2, never icon-only).
 */

interface RenderStats {
    hp: number;
    maxHp: number;
    level: number;
    levelCap?: number;
}

interface RenderAlly {
    id: string;
    speciesName: string;
    stats: RenderStats;
    isShiny?: boolean;
    megaForme?: string;
}

interface RenderOptions {
    stats?: RenderStats & { xp?: number };
    allies?: RenderAlly[];
    weather?: WeatherType | null;
    floor?: number;
    belly?: [number, number];
    shiny?: boolean;
    /** Wraps every resolved string, so a test can tell a keyed word from an inline one. */
    wrap?: (text: string) => string;
    /** The party panel collapsed. */
    compact?: boolean;
}

function render(statuses: { type: string; turnsLeft: number }[], options: RenderOptions = {}) {
    const {
        stats = { hp: 20, maxHp: 20, level: 5 },
        allies = [],
        weather = null,
        floor = 1,
        belly = [100, 100],
        shiny = false,
        wrap = (text: string) => text,
        compact = false,
    } = options;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonStatusPanelComponent],
        providers: [
            {
                provide: DungeonTurnStore,
                useValue: {
                    floorNumber: signal(floor),
                    playerEntity: signal({
                        id: 'player',
                        speciesName: 'Charmander',
                        isPlayer: true,
                        isShiny: shiny,
                        statuses,
                        stats,
                    }),
                    allyEntities: signal(allies),
                    currentWeather: signal(weather),
                    belly: signal(belly[0]),
                    maxBelly: signal(belly[1]),
                    bellyPercent: signal(Math.round((belly[0] / belly[1]) * 100)),
                },
            },
            {
                // The shipped English pack, so the assertions read like the HUD
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) => wrap(enInstant(key, params)),
                },
            },
            {
                provide: AssetService,
                useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
            },
            { provide: PortraitLoaderService, useValue: { getManifest: async () => null } },
        ],
    });
    const fixture = TestBed.createComponent(DungeonStatusPanelComponent);
    fixture.componentRef.setInput('compact', compact);
    const opened: string[] = [];
    fixture.componentInstance.openMember.subscribe(id => opened.push(id));
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];
    return {
        host,
        fixture,
        opened,
        chips: () => all('.status-chip'),
        weatherChip: () => host.querySelector<HTMLElement>('.weather-chip'),
        capTags: () => all('.cap-tag'),
        names: () => all('app-dungeon-hud-name-row'),
        meters: () => all('app-dungeon-hud-meter'),
        block: () => host.querySelector<HTMLElement>('.leader-block')!,
    };
}

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim();

describe('the conditions moved to the top-left panel (owner 2026-11-03)', () => {
    it('draws no weather or status chip in the leader block: app-party-sidebar’s rail has them', () => {
        const hud = render([{ type: 'poison', turnsLeft: -1 }], { weather: 'sandstorm' });
        expect(hud.chips()).toEqual([]);
        expect(hud.weatherChip()).toBeNull();
    });
});

describe('the leader block’s words are the pack’s, in every language', () => {
    // Every string the block shows or announces goes through the translator:
    // wrapping its output proves none of them is inline English.
    const wrap = (w: string) => `«${w}»`;

    it('is a region named for the leader, and the floor is no longer here (the pill has it)', () => {
        const hud = render([], { floor: 3, wrap });
        expect(hud.block().tagName).toBe('SECTION');
        expect(hud.block().getAttribute('aria-label')).toBe('«Charmander, you»');
        expect(hud.host.querySelector('.floor-plate')).toBeNull();
    });

    it('keys the level and the shiny mark on the name row', () => {
        const hud = render([], { shiny: true, wrap });
        const [leader] = hud.names();
        expect(text(leader.querySelector('.level'))).toBe('«Lv 5»');
        expect(leader.querySelector('.shiny')?.getAttribute('role')).toBe('img');
        expect(leader.querySelector('.shiny')?.getAttribute('aria-label')).toBe('«Shiny»');
    });

    it('keys the HP, the EXP bar and the belly, each one spoken reading', () => {
        const hud = render([], {
            stats: { hp: 14, maxHp: 19, level: 5, xp: 125 + 45 },
            belly: [80, 100],
            wrap,
        });
        const [hp, exp, belly] = hud.meters();
        expect(text(hp.querySelector('.key'))).toBe('«HP»');
        expect(hp.getAttribute('aria-label')).toBe('«HP 14 of 19»');
        // Discord request 2026-12-05: the number is the EXP still to earn.
        expect(text(exp.querySelector('.key'))).toBe('«Next»');
        // 5³ = 125 to 6³ = 216: 45 of 91 is 49%, and 46 still to go.
        expect(exp.getAttribute('aria-label')).toBe('«Experience: 46 more to level 6, 49% of the way»');
        expect(text(exp.querySelector('.value'))).toBe('46');
        expect(text(belly.querySelector('.key'))).toBe('«Belly»');
        expect(belly.getAttribute('aria-label')).toBe('«Belly 80 of 100»');
    });
});

describe('the leader block’s meters (WCAG 1.4.3 / 1.4.1)', () => {
    it('lays every meter on one line, the bars sharing the panel’s columns', () => {
        const hud = render([], { stats: { hp: 14, maxHp: 19, level: 5 } });
        expect(hud.meters().map(m => m.getAttribute('data-layout'))).toEqual(['inline', 'inline', 'inline']);
        expect(hud.meters()[0].getAttribute('data-tone')).toBe('ok');
        expect(hudMeterTone('belly', 10)).toBe('belly');
        expect(hudMeterTone('exp', 10)).toBe('exp');
    });

    it('collapsed, keeps the face over a bare HP bar, still spoken in full', () => {
        const hud = render([], { stats: { hp: 14, maxHp: 19, level: 5 }, compact: true });
        expect(hud.host.classList.contains('compact')).toBe(true);
        const [hp] = hud.meters();
        expect(hp.getAttribute('data-layout')).toBe('bar');
        expect(hp.getAttribute('aria-label')).toBe('HP 14 of 19');
    });

    it('keeps every meter number off its coloured fill', () => {
        const hud = render([], { stats: { hp: 14, maxHp: 19, level: 5 }, belly: [80, 100] });
        const meters = hud.meters();
        expect(meters).toHaveLength(3);
        for (const meter of meters) {
            const fill = meter.querySelector('.fill')!;
            expect(fill.textContent).toBe('');
            expect(meter.querySelector('.value')!.closest('.track')).toBeNull();
        }
    });
});

describe('the EXP bar reads the REAL level (doc 69 §3 [G])', () => {
    it('measures from this level’s threshold to the next', () => {
        expect(expProgress({ level: 5, xp: 125 })).toEqual({ percent: 0, next: 6, remaining: 91 });
        expect(expProgress({ level: 5, xp: 215 })).toEqual({ percent: 98, next: 6, remaining: 1 });
    });

    it('a capped body fills toward its real next level, off its banked XP', () => {
        // Capped at 5, really level 10 (1000 XP), halfway-ish to 11 (1331).
        expect(expProgress({ level: 5, xp: 1165 })).toEqual({ percent: 49, next: 11, remaining: 166 });
    });

    it('a body with no XP yet sits at the start of its level; the top level is full', () => {
        expect(expProgress({ level: 7 })).toEqual({ percent: 0, next: 8, remaining: 169 });
        expect(expProgress({ level: 100, xp: 1_000_000 })).toEqual({ percent: 100, next: null, remaining: null });
    });

    it('says the top level in words rather than a percentage of nothing', () => {
        const hud = render([], { stats: { hp: 1, maxHp: 1, level: 100, xp: 1_000_000 } });
        const exp = hud.meters()[1];
        expect(exp.getAttribute('aria-label')).toBe('Experience: top level reached');
        expect(text(exp.querySelector('.key'))).toBe('EXP');
        expect(text(exp.querySelector('.value'))).toBe('MAX');
    });
});

describe('the leader block never clips', () => {
    const FOUR = [
        { type: 'poison', turnsLeft: -1 },
        { type: 'confusion', turnsLeft: 3 },
        { type: 'reflect', turnsLeft: 5 },
        { type: 'lightScreen', turnsLeft: 5 },
    ];

    it('cuts nothing it shows', () => {
        const hud = render(FOUR, { weather: 'hail' });
        const cut = [...hud.host.querySelectorAll<HTMLElement>('*')].filter(el => {
            const style = getComputedStyle(el);
            return (
                (style.overflow === 'hidden' || style.textOverflow === 'ellipsis') &&
                !el.matches('.track, .status-icon, app-dungeon-hud-portrait')
            );
        });
        expect(cut.map(el => `${el.tagName.toLowerCase()}.${el.className}`)).toEqual([]);
    });
});

describe('the HUD level of a first-clear-capped leader (doc 02 §3.1)', () => {
    it('shows the capped level and SAYS it is capped, in words', () => {
        const hud = render([], { stats: { hp: 50, maxHp: 50, level: 20, levelCap: 20 } });
        const [leader] = hud.names();

        expect(leader.textContent).toContain('Lv 20');
        expect(hud.capTags().map(tag => text(tag))).toEqual(['Capped']);
    });

    it('draws no tag on an uncapped leader', () => {
        expect(render([]).capTags()).toEqual([]);
    });
});

describe('the belly meter’s hunger state (#5509, owner 2026-12-04: not only a log line)', () => {
    const { first, second } = BALANCE.bellyWarningBelow;
    const belly = (value: number, wrap?: (w: string) => string) =>
        render([], { belly: [value, 100], wrap }).meters()[2];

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

    it('leaves HP and EXP without a mark', () => {
        const meters = render([], { belly: [0, 100] }).meters();
        expect(meters[0].getAttribute('data-alert')).toBeNull();
        expect(meters[1].getAttribute('data-alert')).toBeNull();
    });
});

/**
 * The leader's row is a button (owner 2026-12-06): a click, a tap, or Enter /
 * Space / Ⓐ on it in HUD focus mode asks for the leader's page of the ground
 * menu. One ngx-ui button over the row, named in words, in both layouts.
 */
describe('the leader’s row opens the leader’s menu (owner 2026-12-06)', () => {
    const wrap = (w: string) => `«${w}»`;

    for (const compact of [false, true]) {
        it(`is one named libGameBtn over the row that emits the leader's id${compact ? ' (compact)' : ''}`, () => {
            const hud = render([], { wrap, compact });
            const hits = hud.block().querySelectorAll<HTMLButtonElement>('button.member-hit');
            expect(hits).toHaveLength(1);
            const [hit] = hits;
            expect(hit.classList).toContain('lib-game-btn');
            expect(hit.type).toBe('button');
            expect(hit.getAttribute('aria-label')).toBe("«Open Charmander's menu»");
            expect(hit.dataset['memberId']).toBe('player');
            hit.click();
            expect(hud.opened).toEqual(['player']);
        });
    }

    it('a mouse press never parks focus on it (mousedown is cancelled, as on every HUD button)', () => {
        const hud = render([]);
        const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        hud.host.querySelector('button.member-hit')!.dispatchEvent(down);
        expect(down.defaultPrevented).toBe(true);
    });
});
