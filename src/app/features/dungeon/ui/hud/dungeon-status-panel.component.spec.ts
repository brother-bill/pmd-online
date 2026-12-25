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
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { WeatherType } from '../../lib/turn-system/dungeon-turn.store';
import { enInstant } from '../../../../../testing/en-pack';
import { DungeonStatusPanelComponent } from './dungeon-status-panel.component';
import type { PortraitLooks } from '../../../../shared/lib/portraits/species-portrait';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';

/**
 * The leader block (doc 69 §3 [G], ticket H2; a row of the party panel since
 * the owner's 2026-11-04 notes): the leader's face, name and level. Its HP
 * and belly are the top of the screen's (`app-dungeon-vitals`,
 * dungeon-vitals.component.spec): the belly moved there on 2026-12-06 and
 * the row's own HP bar went on 2026-12-10 (owner playtest: the leader's HP
 * was shown twice). EXP is a ring round the face and a number under the name
 * (owner 2026-12-24). The AI allies are team rows
 * (party-sidebar.component.spec), and keep their HP bars.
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
    /** False in a dojo bout, which pays no EXP. */
    earnsExp?: boolean;
    /** The leader's `formeSpecies` (Relic Song's 'Meloetta-Pirouette'). */
    formeSpecies?: string;
    speciesName?: string;
    /** The leader's `looks`: its arrived form, its look, its spots. */
    looks?: PortraitLooks;
    /** What the portrait loader is asked for, per dex id. */
    manifests?: Record<string, unknown>;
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
        earnsExp = true,
        formeSpecies,
        speciesName = 'Charmander',
        looks,
        manifests = {},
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
                        speciesName,
                        ...(formeSpecies ? { formeSpecies } : {}),
                        isPlayer: true,
                        isShiny: shiny,
                        ...(looks ? { looks } : {}),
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
            {
                provide: PortraitLoaderService,
                useValue: {
                    getManifest: async (dexId: string) => manifests[dexId] ?? null,
                    preloadTraits: async () => undefined,
                    buildImageUrl: (dexId: string, variant: { path: string }, trait: string) =>
                        `https://cdn.test/portraits/${dexId}/${variant.path}/${trait}.png`,
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(DungeonStatusPanelComponent);
    fixture.componentRef.setInput('compact', compact);
    fixture.componentRef.setInput('earnsExp', earnsExp);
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

});

/**
 * The leader's HP is the top vitals' alone (owner playtest 2026-12-10: "the
 * leader's HP is shown twice"). The row keeps the face, the name and the
 * level, expanded and collapsed, and says nothing about HP, to the eye or to
 * a screen reader: `app-dungeon-vitals` speaks it.
 */
describe('the leader block draws no HP (owner playtest 2026-12-10)', () => {
    for (const compact of [false, true]) {
        it(`has no meter bar at all, HP, belly or EXP${compact ? ' (compact: no thin bar either)' : ''}`, () => {
            const hud = render([], { stats: { hp: 14, maxHp: 19, level: 5 }, belly: [80, 100], compact });
            expect(hud.meters()).toEqual([]);
            expect(hud.host.querySelector('.meter, .track, [data-layout]')).toBeNull();
            expect(hud.host.textContent).not.toContain('14');
            const spoken = [...hud.host.querySelectorAll('[aria-label]')].map(el => el.getAttribute('aria-label'));
            expect(spoken.join(' ')).not.toMatch(/HP/);
        });
    }

    it('keeps the face, the name and the level (the collapsed name only for a screen reader)', () => {
        for (const compact of [false, true]) {
            const hud = render([], { stats: { hp: 14, maxHp: 19, level: 7 }, compact });
            expect(hud.block().querySelector('app-dungeon-hud-portrait.face')).not.toBeNull();
            const [leader] = hud.names();
            expect(text(leader)).toContain('Charmander');
            expect(text(leader.querySelector('.level'))).toBe('Lv 7');
        }
    });

    it('still greys a fainted leader’s face, the one thing its HP decides here', () => {
        const down = render([], { stats: { hp: 0, maxHp: 19, level: 5 } });
        expect(down.block().querySelector('app-dungeon-hud-portrait')!.classList).toContain('down');
        const up = render([], { stats: { hp: 3, maxHp: 19, level: 5 } });
        expect(up.block().querySelector('app-dungeon-hud-portrait')!.classList).not.toContain('down');
    });
});

/**
 * The face follows the body's forme (owner playtest 2026-12-10: Relic Song
 * switched Meloetta's body and the HUD kept the old face). Meloetta's
 * portraits: 0648/0000 is Aria, 0648/0001 Pirouette (the CDN's manifest).
 */
describe('the leader’s face is the forme its body is in', () => {
    const MELOETTA = {
        '0648': {
            id: '0648',
            variants: {
                '0000': { traits: ['Normal'], path: '0000' },
                '0000/0001': { traits: ['Normal'], path: '0000_0001' },
                '0001': { traits: ['Normal'], path: '0001' },
                '0001/0001': { traits: ['Normal'], path: '0001_0001' },
            },
        },
    };

    async function faceOf(options: RenderOptions): Promise<string | null | undefined> {
        const hud = render([], { speciesName: 'Meloetta', manifests: MELOETTA, ...options });
        await vi.waitFor(() => expect(hud.block().querySelector('img.face')).not.toBeNull());
        hud.fixture.detectChanges();
        return hud.block().querySelector('img.face')?.getAttribute('src');
    }

    it('draws Pirouette while the body is in it, Aria in its base forme', async () => {
        expect(await faceOf({ formeSpecies: 'Meloetta-Pirouette' })).toBe(
            'https://cdn.test/portraits/0648/0001/Normal.png',
        );
        expect(await faceOf({})).toBe('https://cdn.test/portraits/0648/0000/Normal.png');
    });

    it('a shiny body in Pirouette wears the shiny Pirouette face', async () => {
        expect(await faceOf({ formeSpecies: 'Meloetta-Pirouette', shiny: true })).toBe(
            'https://cdn.test/portraits/0648/0001_0001/Normal.png',
        );
    });

    it('a forme with no portrait of its own shows the base forme’s', async () => {
        const aria = { '0648': { id: '0648', variants: { '0000': { traits: ['Normal'], path: '0000' } } } };
        expect(await faceOf({ formeSpecies: 'Meloetta-Pirouette', manifests: aria })).toBe(
            'https://cdn.test/portraits/0648/0000/Normal.png',
        );
    });

    const manifestOf = (id: string, ...keys: string[]) => ({
        [id]: {
            id,
            variants: Object.fromEntries(keys.map(key => [key, { traits: ['Normal'], path: key.split('/').join('_') }])),
        },
    });

    it('draws the form it arrived as, its alternate colors, and a female forme', async () => {
        const unown = manifestOf('0201', '0000', '0001');
        expect(await faceOf({ speciesName: 'Unown', looks: { arrivedAs: { name: 'Unown-B' } }, manifests: unown }))
            .toBe('https://cdn.test/portraits/0201/0001/Normal.png');
        const bulbasaur = manifestOf('0001', '0000', '0000/0001', '0001', '0001/0001');
        expect(await faceOf({ speciesName: 'Bulbasaur', looks: { look: 1 }, manifests: bulbasaur }))
            .toBe('https://cdn.test/portraits/0001/0001/Normal.png');
        expect(await faceOf({ speciesName: 'Bulbasaur', looks: { look: 1 }, shiny: true, manifests: bulbasaur }))
            .toBe('https://cdn.test/portraits/0001/0001_0001/Normal.png');
        const meowstic = manifestOf('0678', '0000', '0000/0000/0002');
        expect(await faceOf({ speciesName: 'Meowstic-F', manifests: meowstic }))
            .toBe('https://cdn.test/portraits/0678/0000_0000_0002/Normal.png');
    });
});

describe('the leader block never clips', () => {
    const FOUR = [
        { type: 'poison', turnsLeft: -1 },
        { type: 'confusion', turnsLeft: 3 },
        { type: 'reflect', turnsLeft: 5 },
        { type: 'lightScreen', turnsLeft: 5 },
    ];

    it('cuts nothing it shows but a name or an EXP line too long for its row', () => {
        const hud = render(FOUR, { weather: 'hail' });
        const cut = [...hud.host.querySelectorAll<HTMLElement>('*')].filter(el => {
            const style = getComputedStyle(el);
            return (
                (style.overflow === 'hidden' || style.textOverflow === 'ellipsis') &&
                !el.matches('.track, .status-icon, app-dungeon-hud-portrait')
            );
        });
        expect(cut.map(el => `${el.tagName.toLowerCase()}.${el.className}`)).toEqual(['span.name', 'span.exp']);
        // The EXP line stays one line (the ring's name has the whole of it).
        // The name gives way with an ellipsis; the level after it is always
        // whole (on a phone "Charmander Lv 25" read "Lv 2", 2026-12-24).
        const [name, level] = ['.name', '.level'].map(part => getComputedStyle(hud.names()[0].querySelector(part)!));
        expect([name.flexShrink, name.textOverflow]).toEqual(['1', 'ellipsis']);
        expect(level.flexShrink).toBe('0');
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
 * EXP toward the next level (owner 2026-12-24): a ring round the face, folded
 * or not, and the number in the open row. Lv 5 is 125 to 216 on the level³
 * curve, so 170 is 45 of 91 in and 46 to go.
 */
describe('the leader’s EXP ring (owner 2026-12-24)', () => {
    const LV5 = { hp: 20, maxHp: 20, level: 5 };
    const ring = (hud: ReturnType<typeof render>) =>
        hud.block().querySelector<HTMLElement>('.face-box app-dungeon-hud-exp-ring');
    /** How much of the ring is drawn, in percent: the dash is 100, pulled back by the offset. */
    const filled = (hud: ReturnType<typeof render>) =>
        100 - Number(ring(hud)!.querySelector<SVGElement>('.fill')!.style.strokeDashoffset);
    const number = (hud: ReturnType<typeof render>) => text(hud.block().querySelector('.exp'));

    for (const compact of [false, true]) {
        it(`fills by the share of the level earned, and is named with the number${compact ? ' (folded)' : ''}`, () => {
            const hud = render([], { stats: { ...LV5, xp: 170 }, compact });
            expect(filled(hud)).toBeCloseTo((45 / 91) * 100, 3);
            expect(ring(hud)!.getAttribute('role')).toBe('img');
            expect(ring(hud)!.getAttribute('aria-label')).toBe('EXP: 46 more to Lv 6');
            // HUD focus lands on the row's button, so the button carries it too.
            const describedBy = hud.block().querySelector('.member-hit')!.getAttribute('aria-describedby');
            expect(describedBy).toBe(ring(hud)!.id);
        });
    }

    it('prints the number under the name, once for a screen reader (the ring says it)', () => {
        const hud = render([], { stats: { ...LV5, xp: 170 } });
        expect(number(hud)).toBe('46 EXP to Lv 6');
        expect(hud.block().querySelector('.exp')!.getAttribute('aria-hidden')).toBe('true');
    });

    it('is empty for a body that has earned nothing yet, not broken', () => {
        const hud = render([], { stats: LV5 });
        expect(filled(hud)).toBe(0);
        expect(number(hud)).toBe('91 EXP to Lv 6');
    });

    it('is full at the top level, and says so in words', () => {
        const hud = render([], { stats: { hp: 300, maxHp: 300, level: 100, xp: 1_000_000 } });
        expect(filled(hud)).toBe(100);
        expect(ring(hud)!.getAttribute('aria-label')).toBe('EXP: full, at the max level');
        expect(number(hud)).toBe('Max level');
    });

    it('follows the REAL level under a first-clear cap, which is where the EXP goes', () => {
        const hud = render([], { stats: { ...LV5, levelCap: 5, xp: 1165 } });
        expect(filled(hud)).toBeCloseTo((165 / 331) * 100, 3);
        expect(number(hud)).toBe('166 EXP to Lv 11');
    });

    it('starts a new ring on a level up, so the fill never sweeps backward', () => {
        const hud = render([], { stats: { ...LV5, xp: 215 } });
        const before = ring(hud)!.querySelector('svg');
        const store = TestBed.inject(DungeonTurnStore) as unknown as {
            playerEntity: { update(fn: (body: { stats: object }) => object): void };
        };
        const earn = (stats: object) => {
            store.playerEntity.update(body => ({ ...body, stats }));
            hud.fixture.detectChanges();
        };
        earn({ ...LV5, xp: 215.5 });
        expect(ring(hud)!.querySelector('svg')).toBe(before);
        earn({ ...LV5, level: 6, xp: 216 });
        expect(ring(hud)!.querySelector('svg')).not.toBe(before);
        expect(filled(hud)).toBe(0);
    });

    it('holds still when less motion is asked for, by the OS or by Settings', () => {
        const styles = readFileSync(join(import.meta.dirname, 'leader-panel/hud-exp-ring.component.ts'), 'utf-8');
        expect(styles.match(/transition:[^;]*;/g)).toEqual([
            'transition: stroke-dashoffset calc(0.3s * var(--ui-motion-shift, 1)) ease;',
        ]);
        expect(styles).not.toMatch(/animation\s*:/);
    });

    it('is not drawn where nothing pays EXP (a dojo bout), and neither is the number', () => {
        const hud = render([], { stats: { ...LV5, xp: 170 }, earnsExp: false });
        expect(ring(hud)).toBeNull();
        expect(number(hud)).toBeUndefined();
        expect(hud.block().querySelector('.member-hit')!.hasAttribute('aria-describedby')).toBe(false);
        expect(hud.block().querySelector('app-dungeon-hud-portrait.face')).not.toBeNull();
    });

    it('speaks the pack’s words', () => {
        const hud = render([], { stats: { ...LV5, xp: 170 }, wrap: w => `«${w}»` });
        expect(ring(hud)!.getAttribute('aria-label')).toBe('«EXP: 46 more to Lv 6»');
        expect(number(hud)).toBe('«46 EXP to Lv 6»');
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
