import { vi } from 'vitest';
// The turn-system barrel reaches the EventBus, which wraps a Phaser emitter.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../core/services/asset.service';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import type { WeatherType } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { enInstant } from '../../../../../testing/en-pack';
import { APP_ROOT } from '../../../../../testing/ui-font-metrics';
import { DungeonStatusPanelComponent } from './dungeon-status-panel.component';
import { hudMeterTone } from './leader-panel/hud-meter.component';

/**
 * The leader panel (layout B of #3114): one strip of floor, leader, level,
 * HP, belly, the floor's weather and the leader's statuses, and a tray of
 * AI-ally pills under it.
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
    stats?: RenderStats;
    allies?: RenderAlly[];
    weather?: WeatherType | null;
    floor?: number;
    belly?: [number, number];
    shiny?: boolean;
    /** Wraps every resolved string, so a test can tell a keyed word from an inline one. */
    wrap?: (text: string) => string;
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
        ],
    });
    const fixture = TestBed.createComponent(DungeonStatusPanelComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];
    return {
        host,
        chips: () => all('.status-chip'),
        weatherChip: () => host.querySelector<HTMLElement>('.weather-chip'),
        capTags: () => all('.cap-tag'),
        names: () => all('app-dungeon-hud-name-row'),
        meters: () => all('app-dungeon-hud-meter'),
        pills: () => all('.ally-pill'),
        floor: () => host.querySelector<HTMLElement>('.floor-plate'),
    };
}

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim();

describe('the HUD status chips (doc 30 §3.1)', () => {
    it('draws no chip for a leader with nothing wrong with it', () => {
        expect(render([]).chips()).toEqual([]);
    });

    it('a poisoned leader gets a Poison chip', () => {
        const [chip, ...rest] = render([{ type: 'poison', turnsLeft: -1 }]).chips();
        expect(rest).toEqual([]);
        expect(text(chip)).toBe('Poison');
    });

    it('a sleeping leader gets a Sleep chip on the badge’s own strip, named in text', () => {
        const [chip] = render([{ type: 'sleep', turnsLeft: 4 }]).chips();
        // The NAME is text: the icon is decoration beside it
        expect(text(chip)).toBe('Sleep');
        const img = chip.querySelector<HTMLImageElement>('.status-icon img')!;
        // Frame 0 of the SAME strip the over-the-head badge plays
        expect(img.getAttribute('src')).toMatch(/\/icon\/Sleep\.None\.png$/);
        expect(img.getAttribute('alt')).toBe('');
    });

    it('names a chip through status-name’s key, not STATUS_META’s English label', () => {
        // badPoison's STATUS_META label and its pack row are both "Bad Poison";
        // only the pack goes through the translator, so only it is wrapped.
        const [chip] = render([{ type: 'badPoison', turnsLeft: -1 }], { wrap: w => `«${w}»` }).chips();
        expect(text(chip)).toBe(`«${enInstant('dungeon.status.name.badPoison')}»`);
    });

    it('gives every one of four statuses its word and an alt="" icon', () => {
        const hud = render([
            { type: 'poison', turnsLeft: -1 },
            { type: 'confusion', turnsLeft: 3 },
            { type: 'reflect', turnsLeft: 5 },
            { type: 'paralysis', turnsLeft: -1 },
        ]);
        const chips = hud.chips();
        expect(chips.map(text)).toEqual(['Poison', 'Confusion', 'Reflect', 'Paralysis']);
        for (const chip of chips) {
            const imgs = [...chip.querySelectorAll('img')];
            expect(imgs).toHaveLength(1);
            expect(imgs[0].getAttribute('alt')).toBe('');
        }
    });
});

describe('the leader panel’s words are the pack’s, in every language', () => {
    // Every string the panel shows or announces goes through the translator:
    // wrapping its output proves none of them is inline English any more.
    const wrap = (w: string) => `«${w}»`;

    it('keys the floor header', () => {
        const floor = render([], { floor: 3, wrap }).floor();
        expect(text(floor)).toBe('«B3F»');
        expect(floor?.tagName).toBe('H2');
    });

    it('keys the level, the MEGA tag and the shiny mark on the name row', () => {
        const hud = render([], {
            shiny: true,
            wrap,
            allies: [{ id: 'a1', speciesName: 'Lucario', megaForme: 'mega', stats: { hp: 9, maxHp: 30, level: 31 } }],
        });
        const [leader, ally] = hud.names();
        expect(text(leader.querySelector('.level'))).toBe('«Lv 5»');
        expect(leader.querySelector('.shiny')?.getAttribute('role')).toBe('img');
        expect(leader.querySelector('.shiny')?.getAttribute('aria-label')).toBe('«Shiny»');
        expect(text(ally.querySelector('.mega-tag'))).toBe('«MEGA»');
        expect(text(ally.querySelector('.level'))).toBe('«Lv 31»');
    });

    it('keys the meters’ words and their spoken readings, the ally’s included', () => {
        const hud = render([], {
            stats: { hp: 14, maxHp: 19, level: 5 },
            belly: [80, 100],
            wrap,
            allies: [{ id: 'a1', speciesName: 'Snorunt', stats: { hp: 20, maxHp: 20, level: 5 } }],
        });
        const [hp, belly, allyHp] = hud.meters();
        expect(text(hp.querySelector('.key'))).toBe('«HP»');
        expect(hp.getAttribute('role')).toBe('img');
        expect(hp.getAttribute('aria-label')).toBe('«HP 14 of 19»');
        expect(text(belly.querySelector('.key'))).toBe('«Belly»');
        expect(belly.getAttribute('aria-label')).toBe('«Belly 80 of 100»');
        expect(allyHp.getAttribute('aria-label')).toBe('«Snorunt: 20 of 20 HP»');
    });

    it('keys the weather chip, and puts it on the panel’s chip list', () => {
        const hud = render([], { weather: 'sandstorm', wrap });
        const chip = hud.weatherChip();
        expect(text(chip)).toBe('«Sandstorm»');
        // On the strip, in the same list as the statuses: not floating
        expect(chip?.closest('.leader-strip ul.chips')).not.toBeNull();
        expect(chip?.closest('ul')?.getAttribute('aria-label')).toBe('«Weather and conditions»');
    });

    it('draws no weather chip on a clear floor', () => {
        expect(render([]).weatherChip()).toBeNull();
    });
});

describe('the leader panel’s meters (WCAG 1.4.3 / 1.4.1)', () => {
    it('keeps every number off the coloured fill', () => {
        const hud = render([], {
            stats: { hp: 14, maxHp: 19, level: 5 },
            belly: [80, 100],
            allies: [{ id: 'a1', speciesName: 'Snorunt', stats: { hp: 4, maxHp: 20, level: 5 } }],
        });
        const meters = hud.meters();
        expect(meters).toHaveLength(3);
        for (const meter of meters) {
            const fill = meter.querySelector('.fill')!;
            // The fill is an empty box: no text, nothing inside it
            expect(fill.textContent).toBe('');
            expect(fill.children).toHaveLength(0);
            const value = meter.querySelector('.value')!;
            expect(value.closest('.track')).toBeNull();
        }
        expect(meters.map(m => text(m.querySelector('.value')))).toEqual(['14/19', '80/100', '4/20']);
    });

    it('steps HP through three tones a player can tell apart without colour', () => {
        const tone = (hp: number) =>
            render([], { stats: { hp, maxHp: 100, level: 5 } }).meters()[0].getAttribute('data-tone');
        expect([tone(100), tone(51), tone(50), tone(26), tone(25), tone(0)]).toEqual([
            'ok', 'ok', 'warn', 'warn', 'low', 'low',
        ]);
        expect(hudMeterTone('belly', 10)).toBe('belly');

        // ...and each step is a different FILL, not just a different hue:
        // solid, hatched, segmented.
        const source = readFileSync(
            join(APP_ROOT, 'src/app/shared/components/overlays/dungeon-hud-overlay/leader-panel/hud-meter.component.ts'),
            'utf-8',
        );
        const pattern = (tone: string) =>
            new RegExp(`\\.fill\\.tone-${tone}\\s*\\{[^}]*background-image:\\s*([^;]+);`).exec(source)?.[1];
        expect(pattern('ok')).toBeUndefined();
        expect(pattern('warn')).toMatch(/repeating-linear-gradient\(\s*135deg/);
        expect(pattern('low')).toMatch(/repeating-linear-gradient\(\s*90deg/);
    });
});

describe('the leader panel never clips (1920x1080 and 2560x1440)', () => {
    const LONG_PARTY: RenderAlly[] = [
        'Pikachu', 'Bulbasaur', 'Crabominable', 'Fletchinder', 'Squawkabilly', 'Snorunt',
    ].map((speciesName, i) => ({
        id: `a${i}`,
        speciesName,
        megaForme: i === 2 ? 'mega' : undefined,
        stats: { hp: 10 + i, maxHp: 40, level: 20 + i, levelCap: i % 2 ? 20 : undefined },
    }));
    const FOUR = [
        { type: 'poison', turnsLeft: -1 },
        { type: 'confusion', turnsLeft: 3 },
        { type: 'reflect', turnsLeft: 5 },
        { type: 'lightScreen', turnsLeft: 5 },
    ];

    it('renders a long ally list and four statuses whole, with no overflow class', () => {
        const hud = render(FOUR, { weather: 'hail', allies: LONG_PARTY });
        expect(hud.pills().map(pill => text(pill.querySelector('.name')))).toEqual(
            LONG_PARTY.map(ally => ally.speciesName),
        );
        expect(hud.chips()).toHaveLength(4);
        const classes = [...hud.host.querySelectorAll('*')].flatMap(el => [...el.classList]);
        expect(classes.filter(c => /overflow|clip|trunc|ellips|more|hidden/i.test(c))).toEqual([]);
    });

    it('wraps the strip, its chips and the ally tray instead of hiding any of them', () => {
        const hud = render(FOUR, { weather: 'hail', allies: LONG_PARTY });
        const wraps = ['.leader-strip', '.chips', '.ally-tray'].map(sel => {
            const el = hud.host.querySelector(sel)!;
            const style = getComputedStyle(el);
            return [sel, style.flexWrap, style.overflow || 'visible'];
        });
        expect(wraps).toEqual([
            ['.leader-strip', 'wrap', 'visible'],
            ['.chips', 'wrap', 'visible'],
            ['.ally-tray', 'wrap', 'visible'],
        ]);
        // Only a meter's own track and a chip's icon window crop, by design;
        // no text box anywhere in the panel is cut or ellipsed.
        const cut = [...hud.host.querySelectorAll<HTMLElement>('*')].filter(el => {
            const style = getComputedStyle(el);
            return (
                (style.overflow === 'hidden' || style.textOverflow === 'ellipsis') &&
                !el.matches('.track, .status-icon')
            );
        });
        expect(cut.map(el => el.className)).toEqual([]);
    });
});

describe('the HUD level of a first-clear-capped body (doc 02 §3.1)', () => {
    it('shows the capped level and SAYS it is capped, in words', () => {
        const hud = render([], { stats: { hp: 50, maxHp: 50, level: 20, levelCap: 20 } });
        const [leader] = hud.names();

        expect(leader.textContent).toContain('Lv 20');
        expect(hud.capTags().map(tag => text(tag))).toEqual(['Capped']);
    });

    it('tags a capped ally and leaves an uncapped one alone', () => {
        const hud = render([], {
            allies: [
                { id: 'a1', speciesName: 'Pikachu', stats: { hp: 40, maxHp: 40, level: 20, levelCap: 20 } },
                { id: 'a2', speciesName: 'Bulbasaur', stats: { hp: 30, maxHp: 30, level: 12 } },
            ],
        });
        const [, pikachu, bulbasaur] = hud.names();

        expect(pikachu.textContent).toContain('Lv 20');
        expect(text(pikachu.querySelector('.cap-tag'))).toBe('Capped');
        expect(bulbasaur.querySelector('.cap-tag')).toBeNull();
        expect(hud.capTags()).toHaveLength(1);
    });

    it('draws no tag on an uncapped leader', () => {
        expect(render([]).capTags()).toEqual([]);
    });
});
