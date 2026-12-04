import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
// The scene half below imports the scene; real Phaser cannot load under jsdom.
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { DungeonScene } from '../scenes/dungeon.scene';
import { MEGA_HINT_KEYS, megaFloorHint, type MegaHintKind, type MegaHintLeader } from './mega-floor-hint';
import { toneOf } from '../../../shared/lib/log-tone/log-tone';
import { logLineSpoken } from '../ui/hud/hud-focus';
import { READ_LOG_ALOUD_DEFAULT } from '../../../core/services/ui-settings/ui-settings.service';
import { translateLine, type LogLine } from '../../../shared/lib/log-line/log-line';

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
function render(p: Pack, line: LogLine): string {
    return translateLine(line, (key, params) =>
        String(node(p, key)).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => String(params?.[name] ?? '')),
    );
}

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
                for (const word of ['Grovyle', 'Sceptilite', 'Sceptile']) expect(stone).toContain(word);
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
