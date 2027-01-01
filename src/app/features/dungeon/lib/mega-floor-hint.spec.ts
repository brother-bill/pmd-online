import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
// The scene half below imports the scene; real Phaser cannot load under jsdom.
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from '../scenes/dungeon.scene';
import {
    MEGA_HINT_KEYS,
    PRIMAL_HINT_KEYS,
    megaChangeKeys,
    MEGA_WAITING_KEY,
    MEGA_WAITING_TOWN_KEY,
    megaFloorHint,
    megaHoldHint,
    megaHoldHintForEntry,
    megaHoldLogLine,
    megaHoldTownLine,
    type MegaHintKind,
    type MegaHintLeader,
} from './mega-floor-hint';
import { toneOf } from '../../../shared/lib/log-tone/log-tone';
import { logLineSpoken } from '../ui/hud/hud-focus';
import { READ_LOG_ALOUD_DEFAULT } from '../../../core/services/ui-settings/ui-settings.service';
import { itemNameText } from '../../../shared/lib/items/item-name';
import { translateLine, type LogLine, type Translate } from '../../../shared/lib/log-line/log-line';

/**
 * The floor start's Mega Evolution hints (player report 2026-12-03: a shiny
 * Sceptile held its Sceptilite and the player never learned the ground menu
 * has a Mega Evolve row). Once of each kind per run; the leader only.
 */

function leader(over: Partial<MegaHintLeader> = {}): MegaHintLeader {
    return { speciesName: 'Sceptile', heldItem: 'sceptilite', moves: ['Leaf Blade'], ...over };
}

const none = new Set<MegaHintKind>();

type Pack = Record<string, unknown>;
function pack(lang: string): Pack {
    const candidates = [`public/i18n/${lang}.json`, `apps/pmd-online/public/i18n/${lang}.json`];
    for (const path of candidates) {
        try {
            return JSON.parse(readFileSync(join(process.cwd(), path), 'utf8')) as Pack;
        } catch {
            /* the other root */
        }
    }
    throw new Error(`${lang}.json not found`);
}
function node(p: Pack, key: string): unknown {
    return key.split('.').reduce<unknown>((at, part) => (at as Pack | undefined)?.[part], p);
}
/** `instant` over one pack; a key it does not hold comes back as the key. */
const translator =
    (p: Pack): Translate =>
    (key, params) =>
        String(node(p, key) ?? key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
function render(p: Pack, line: LogLine): string {
    return translateLine(line, translator(p));
}
/** The stone as this pack names it: "Sceptilita" in Spanish, the English name in Japanese. */
const stoneName = (p: Pack): string => itemNameText('sceptilite', translator(p));

describe('megaFloorHint', () => {
    it('a leader that can Mega Evolve and has not: the ready hint, naming it', () => {
        expect(megaFloorHint(leader(), none)).toEqual({
            kind: 'ready',
            line: { key: 'dungeon.log.floor.mega-ready', params: { name: 'Sceptile' } },
        });
    });

    it('once per run: a ready hint already given is not given again', () => {
        expect(megaFloorHint(leader(), new Set(['ready']))).toBeNull();
    });

    it('nothing once the leader is Mega already', () => {
        expect(megaFloorHint(leader({ megaForme: 'Mega' }), none)).toBeNull();
    });

    it('Rayquaza knowing Dragon Ascent gets the ready hint without a stone', () => {
        const ray = leader({ speciesName: 'Rayquaza', heldItem: null, moves: ['Outrage', 'Dragon Ascent'] });
        expect(megaFloorHint(ray, none)?.kind).toBe('ready');
        expect(megaFloorHint({ ...ray, moves: ['Outrage'] }, none)).toBeNull();
    });

    it('a Grovyle holding a Sceptilite: one hint naming the species the stone is for', () => {
        expect(megaFloorHint(leader({ speciesName: 'Grovyle' }), none)).toEqual({
            kind: 'wrong-stone',
            line: {
                key: 'dungeon.log.floor.mega-wrong-stone',
                params: { name: 'Grovyle', stone: 'Sceptilite', species: 'Sceptile' },
            },
        });
        expect(megaFloorHint(leader({ speciesName: 'Grovyle' }), new Set(['wrong-stone']))).toBeNull();
    });

    it('any species holding another species’ stone, lettered stones included', () => {
        const hint = megaFloorHint(leader({ speciesName: 'Blastoise', heldItem: 'charizardite_y' }), none);
        expect(hint?.line.params).toEqual({ name: 'Blastoise', stone: 'Charizardite Y', species: 'Charizard' });
    });

    it('no stone, or an item that is not one: no hint', () => {
        expect(megaFloorHint(leader({ heldItem: null }), none)).toBeNull();
        expect(megaFloorHint(leader({ heldItem: 'power_band' }), none)).toBeNull();
        expect(megaFloorHint(null, none)).toBeNull();
    });

    describe('the words, in every pack', () => {
        for (const lang of ['en', 'es', 'ja']) {
            it(`${lang}: the ready hint names the menu row by the label the row carries`, () => {
                const p = pack(lang);
                const row = String(node(p, 'dungeon.hud.buffer.kind.mega'));
                const ready = render(p, megaFloorHint(leader(), none)!.line);
                expect(ready).toContain('Sceptile');
                expect(ready).toContain(row);
                const stone = render(p, megaFloorHint(leader({ speciesName: 'Grovyle' }), none)!.line);
                for (const word of ['Grovyle', stoneName(p), 'Sceptile']) expect(stone).toContain(word);
                expect(stone).not.toMatch(/\{\{/);
            });
        }

        it('en reads as the player sees it', () => {
            expect(render(pack('en'), megaFloorHint(leader(), none)!.line)).toBe(
                'Sceptile can Mega Evolve! Open the menu (Esc, START or Ⓧ) and choose Mega Evolve.',
            );
        });
    });

    it('is toned like the shiny hint, so the default read-aloud setting announces it', () => {
        for (const key of Object.values(MEGA_HINT_KEYS)) {
            const line = { key };
            expect(toneOf(line)).toBe(toneOf({ key: 'dungeon.log.floor.shiny-nearby' }));
            expect(logLineSpoken(line, toneOf(line), READ_LOG_ALOUD_DEFAULT)).toBe(true);
            expect(logLineSpoken(line, toneOf(line), 'off')).toBe(false);
        }
    });
});

/**
 * The hint when a stone is GIVEN (Discord, 2026-12-04 and 12-06: "holding
 * the Mega Stone does nothing"): in the dungeon log on a give, and after the
 * "now holding" line in town.
 */
describe('megaHoldHint', () => {
    it('a stone its holder can use: fits, naming the stone and its species', () => {
        expect(megaHoldHint({ speciesName: 'Sceptile' }, 'sceptilite')).toMatchObject({
            kind: 'fits',
            stone: 'Sceptilite',
            species: 'Sceptile',
        });
    });

    it('another species\' stone: whose it is', () => {
        expect(megaHoldHint({ speciesName: 'Grovyle' }, 'sceptilite')?.kind).toBe('other-species');
        expect(megaHoldHint({ speciesName: 'Blastoise' }, 'charizardite_y')).toMatchObject({
            kind: 'other-species',
            stone: 'Charizardite Y',
            species: 'Charizard',
        });
    });

    it('nothing for an item that is not a stone', () => {
        expect(megaHoldHint({ speciesName: 'Sceptile' }, 'power_band')).toBeNull();
        expect(megaHoldHint({ speciesName: 'Sceptile' }, null)).toBeNull();
        expect(megaHoldHintForEntry(undefined, 'sceptilite')).toBeNull();
    });

    it('reads a roster entry by its species', () => {
        expect(megaHoldHintForEntry({ species: 'Sceptile', moves: [] }, 'sceptilite')?.kind).toBe('fits');
    });

    it('in the dungeon log: the leader hears the ready hint, a teammate is told to lead', () => {
        const fits = megaHoldHint({ speciesName: 'Sceptile' }, 'sceptilite')!;
        expect(megaHoldLogLine(fits, { name: 'Sceptile', isLeader: true })).toEqual({
            key: MEGA_HINT_KEYS.ready,
            params: { name: 'Sceptile' },
        });
        expect(megaHoldLogLine(fits, { name: 'Sceptile', isLeader: false })).toEqual({
            key: 'dungeon.log.item.mega-not-leader',
            params: { name: 'Sceptile', stone: 'Sceptilite' },
        });
        const other = megaHoldHint({ speciesName: 'Grovyle' }, 'sceptilite')!;
        expect(megaHoldLogLine(other, { name: 'Grovyle', isLeader: true })).toEqual({
            key: MEGA_HINT_KEYS['wrong-stone'],
            params: { name: 'Grovyle', stone: 'Sceptilite', species: 'Sceptile' },
        });
    });

    for (const lang of ['en', 'es', 'ja']) {
        it(`${lang}: every hold line is written and names what it is about`, () => {
            const p = pack(lang);
            const row = String(node(p, 'dungeon.hud.buffer.kind.mega'));
            const fits = megaHoldHint({ speciesName: 'Sceptile' }, 'sceptilite')!;
            const other = megaHoldHint({ speciesName: 'Grovyle' }, 'sceptilite')!;
            const town = render(p, megaHoldTownLine(fits, 'Sceptile'));
            expect(town).toContain('Sceptile');
            expect(town).toContain(row);
            const townOther = render(p, megaHoldTownLine(other, 'Grovyle'));
            for (const word of [stoneName(p), 'Sceptile']) expect(townOther).toContain(word);
            const teammate = render(p, megaHoldLogLine(fits, { name: 'Sceptile', isLeader: false })!);
            for (const word of ['Sceptile', stoneName(p)]) expect(teammate).toContain(word);
            for (const text of [town, townOther, teammate]) {
                expect(text).not.toMatch(/\{\{|undefined/);
            }
        });
    }
});

describe('the scene gives it at most once of each kind per run', () => {
    type Call = (...args: unknown[]) => unknown;
    const give = (DungeonScene.prototype as unknown as Record<string, Call>)['giveMegaHint'];

    it('through the dungeon log, once, and again after a fresh run clears it', () => {
        const addMessage = vi.fn();
        const megaHintsShown = new Set<MegaHintKind>();
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            dungeonTurnStore: { addMessage },
            megaHintsShown,
        });
        give.call(scene, leader());
        give.call(scene, leader());
        give.call(scene, leader({ speciesName: 'Grovyle' }));
        give.call(scene, leader({ speciesName: 'Grovyle' }));
        expect(addMessage.mock.calls.map(([line]) => (line as LogLine).key)).toEqual([
            'dungeon.log.floor.mega-ready',
            'dungeon.log.floor.mega-wrong-stone',
        ]);

        megaHintsShown.clear(); // what a fresh entry does
        give.call(scene, leader());
        expect(addMessage).toHaveBeenCalledTimes(3);
    });
});

describe('a Zygarde with its Zygardite waits for its Complete Forme (doc 114 §3.4)', () => {
    const zygarde = { speciesName: 'Zygarde', heldItem: 'zygardite', moves: [] };
    const complete = { ...zygarde, formeSpecies: 'Zygarde-Complete' };

    it('a floor start says what is missing, once, and points at the menu once it is Complete', () => {
        const waiting = { kind: 'waiting', line: { key: MEGA_WAITING_KEY, params: { name: 'Zygarde' } } };
        expect(megaFloorHint(zygarde, new Set())).toEqual(waiting);
        expect(megaFloorHint({ ...zygarde, speciesName: 'Zygarde-10%' }, new Set())?.kind).toBe('waiting');
        expect(megaFloorHint(zygarde, new Set(['waiting']))).toBeNull();
        expect(megaFloorHint(complete, new Set(['waiting']))?.line.key).toBe('dungeon.log.floor.mega-ready');
        expect(megaFloorHint({ ...complete, megaForme: 'Mega' }, new Set())).toBeNull();
        expect(megaFloorHint({ ...zygarde, speciesName: 'Garchomp' }, new Set())?.line.key).toBe('dungeon.log.floor.mega-wrong-stone');
    });

    it('a give says the same, and so does town, where no Zygarde is Complete', () => {
        const hint = megaHoldHint(zygarde, 'zygardite')!;
        expect(hint).toMatchObject({ kind: 'fits', words: 'mega', waits: true });
        expect(megaHoldLogLine(hint, { name: 'Zygarde', isLeader: true })?.key).toBe(MEGA_WAITING_KEY);
        expect(megaHoldLogLine(hint, { name: 'Zygarde', isLeader: false })?.key).toBe('dungeon.log.item.mega-not-leader');
        expect(megaHoldLogLine(megaHoldHint(complete, 'zygardite')!, { name: 'Zygarde', isLeader: true })?.key).toBe('dungeon.log.floor.mega-ready');
        expect(megaHoldTownLine(hint, 'Zygarde').key).toBe(MEGA_WAITING_TOWN_KEY);
        expect(megaHoldTownLine(megaHoldHint({ speciesName: 'Sceptile' }, 'sceptilite')!, 'Sceptile').key).toBe('story.town_use.mega.fits');
    });

    it('in every pack', () => {
        for (const lang of ['en', 'es', 'ja'] as const) {
            expect(render(pack(lang), megaFloorHint(zygarde, new Set())!.line), lang).toContain('Zygarde');
            expect(render(pack(lang), megaHoldTownLine(megaHoldHint(zygarde, 'zygardite')!, 'Zygarde')), lang).toContain('Zygarde');
        }
    });
});

describe('Primal Kyogre and Primal Groudon have their own words (doc 109)', () => {
    const groudon = { speciesName: 'Groudon', heldItem: 'red_orb', moves: [] };

    it('a floor start with the own orb points at the menu, with another’s says whose it is', () => {
        expect(megaFloorHint(groudon, new Set())).toEqual({
            kind: 'ready',
            line: { key: PRIMAL_HINT_KEYS.ready, params: { name: 'Groudon' } },
        });
        expect(megaFloorHint({ ...groudon, megaForme: 'Primal' }, new Set())).toBeNull();
        expect(megaFloorHint({ ...groudon, speciesName: 'Kyogre' }, new Set())).toEqual({
            kind: 'wrong-stone',
            line: {
                key: PRIMAL_HINT_KEYS['wrong-stone'],
                params: { name: 'Kyogre', stone: 'Red Orb', species: 'Groudon' },
            },
        });
    });

    it('a give says the same, sends a teammate to lead, and has a town line', () => {
        const fits = megaHoldHint({ speciesName: 'Groudon' }, 'red_orb')!;
        expect(megaHoldLogLine(fits, { name: 'Groudon', isLeader: true })?.key).toBe(PRIMAL_HINT_KEYS.ready);
        expect(megaHoldLogLine(fits, { name: 'Groudon', isLeader: false })).toEqual({
            key: 'dungeon.log.item.primal-not-leader',
            params: { name: 'Groudon', stone: 'Red Orb' },
        });
        expect(megaHoldTownLine(fits, 'Groudon').key).toBe('story.town_use.primal.fits');
        const other = megaHoldHint({ speciesName: 'Mew' }, 'red_orb')!;
        expect(megaHoldTownLine(other, 'Mew').key).toBe('story.town_use.primal.other');
    });

    it('an item that changes its holder by itself says whose it is, and leaves the change to its own line', () => {
        const fits = megaHoldHint({ speciesName: 'Dialga' }, 'adamant_crystal')!;
        expect(fits).toEqual({ kind: 'fits', stone: 'Adamant Crystal', species: 'Dialga', words: 'origin' });
        expect(megaHoldLogLine(fits, { name: 'Dialga', isLeader: false })).toBeNull();
        expect(megaHoldTownLine(fits, 'Dialga').key).toBe('story.town_use.origin.fits');
        const sword = megaHoldHint({ speciesName: 'Zacian' }, 'rusted_sword')!;
        expect(sword).toEqual({ kind: 'fits', stone: 'Rusted Sword', species: 'Zacian', words: 'crowned' });
        expect(megaHoldLogLine(sword, { name: 'Zacian', isLeader: true })).toBeNull();
        expect(megaHoldTownLine(sword, 'Zacian').key).toBe('story.town_use.crowned.fits');
        const shield = megaHoldHint({ speciesName: 'Zacian' }, 'rusted_shield')!;
        expect(megaHoldLogLine(shield, { name: 'Zacian', isLeader: true })?.key).toBe('dungeon.log.item.forme-other');
        expect(megaHoldTownLine(shield, 'Zacian').key).toBe('story.town_use.origin.other');
        const other = megaHoldHint({ speciesName: 'Palkia' }, 'adamant_crystal')!;
        expect(megaHoldLogLine(other, { name: 'Palkia', isLeader: true })).toEqual({
            key: 'dungeon.log.item.forme-other',
            params: { name: 'Palkia', stone: 'Adamant Crystal', species: 'Dialga' },
        });
        // Holding it is no change the leader makes from the menu.
        expect(megaFloorHint({ speciesName: 'Dialga', heldItem: 'adamant_crystal', moves: [] }, new Set())).toBeNull();
    });

    it('the change and its end, by the forme that changed', () => {
        expect(megaChangeKeys('Primal')).toEqual({
            started: 'dungeon.log.combat.primal-reverted',
            ended: 'dungeon.log.combat.primal-ended',
        });
        expect(megaChangeKeys('Mega-X').started).toBe('dungeon.log.combat.mega-evolved');
        expect(megaChangeKeys(undefined).ended).toBe('dungeon.log.combat.mega-ended');
    });
});
