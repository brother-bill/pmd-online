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
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';

/**
 * The leader block (doc 69 §3 [G], ticket H2; a row of the party panel since
 * the owner's 2026-11-04 notes): the leader's face, name and level, then the
 * HP meter on one line. The belly moved to the top of the screen
 * (`app-dungeon-vitals`, dungeon-vitals.component.spec) and the EXP bar is
 * gone (owner, dec7 review 2026-12-06). The AI allies are team rows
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

    it('keys the HP, one spoken reading', () => {
        const hud = render([], { stats: { hp: 14, maxHp: 19, level: 5, xp: 125 + 45 }, wrap });
        const [hp] = hud.meters();
        expect(text(hp.querySelector('.key'))).toBe('«HP»');
        expect(hp.getAttribute('aria-label')).toBe('«HP 14 of 19»');
    });

    it('draws no EXP bar and no belly (owner, dec7 review 2026-12-06): the vitals chip has the belly, the log the EXP', () => {
        const hud = render([], { stats: { hp: 14, maxHp: 19, level: 5, xp: 170 }, belly: [80, 100] });
        expect(hud.meters()).toHaveLength(1);
        expect(hud.host.querySelector('.meter.exp, .meter.belly')).toBeNull();
    });
});

describe('the leader block’s meters (WCAG 1.4.3 / 1.4.1)', () => {
    it('lays the HP meter on one line, its bar sharing the panel’s columns', () => {
        const hud = render([], { stats: { hp: 14, maxHp: 19, level: 5 } });
        expect(hud.meters().map(m => m.getAttribute('data-layout'))).toEqual(['inline']);
        expect(hud.meters()[0].getAttribute('data-tone')).toBe('ok');
        expect(hudMeterTone('belly', 10)).toBe('belly');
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
        expect(meters).toHaveLength(1);
        for (const meter of meters) {
            const fill = meter.querySelector('.fill')!;
            expect(fill.textContent).toBe('');
            expect(meter.querySelector('.value')!.closest('.track')).toBeNull();
        }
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
