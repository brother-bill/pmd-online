import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { StatusType } from '../../../../shared/types/status';
import { STATUS_META } from '../turn-system/status-engine';
import { STATUS_NAME_TYPES, statusName, statusNameKey } from './status-name';

/**
 * Every status chip has a name in every language (the HUD's leader panel
 * reads them). i18n-keys.spec only holds a key to an en row, since es/ja fall
 * back to English; a chip that falls back is the bug this family exists to
 * fix, so here all three packs are asserted.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const ROOT = nodeProcess?.cwd() ?? '';

type Pack = Record<string, unknown>;
const readPack = (lang: string) =>
    JSON.parse(readFileSync(join(ROOT, `public/i18n/${lang}.json`), 'utf8')) as Pack;
const PACKS = { en: readPack('en'), es: readPack('es'), ja: readPack('ja') };

/**
 * Chips named in English only, by the owner's rule for the 2026-11-18 polish
 * pass (es and ja are the translation pass's to fill; until then they fall
 * back to English). A type leaves this list the day its es and ja rows land.
 */
const AWAITING_TRANSLATION: ReadonlySet<StatusType> = new Set<StatusType>([
    'enduring',
    'focusEnergy',
    'aquaRing',
    'wish',
    'sureShot',
    'luckyChant',
    'followMe',
    // Dungeon moves 2/2.
    'paused',
    'healBlock',
    'gastroAcid',
    'destinyBond',
]);

function resolve(pack: Pack, key: string): unknown {
    let node: unknown = pack;
    for (const part of key.split('.')) {
        if (typeof node !== 'object' || node === null) return undefined;
        node = (node as Pack)[part];
    }
    return node;
}

const TYPES = Object.keys(STATUS_META) as StatusType[];

describe('status names', () => {
    it('covers every status in STATUS_META', () => {
        expect(TYPES).toHaveLength(51);
        expect([...STATUS_NAME_TYPES].sort()).toEqual([...TYPES].sort());
    });

    it('keys each status under dungeon.status.name', () => {
        expect(statusNameKey('badPoison')).toBe('dungeon.status.name.badPoison');
    });

    it.each(Object.keys(PACKS) as (keyof typeof PACKS)[])('has a non-empty %s row for every status', lang => {
        const missing = TYPES.filter(type => {
            if (lang !== 'en' && AWAITING_TRANSLATION.has(type)) return false;
            const row = resolve(PACKS[lang], statusNameKey(type));
            return typeof row !== 'string' || row.trim() === '';
        });
        expect(missing).toEqual([]);
    });

    it('the en row is the label the engine already shows', () => {
        const differs = TYPES.filter(type => resolve(PACKS.en, statusNameKey(type)) !== STATUS_META[type].label);
        expect(differs).toEqual([]);
    });

    it.each(['es', 'ja'] as const)('no %s row is its own key', lang => {
        const raw = TYPES.filter(type => resolve(PACKS[lang], statusNameKey(type)) === statusNameKey(type));
        expect(raw).toEqual([]);
    });

    it('awaits translation only for statuses that are still missing a row', () => {
        const translated = [...AWAITING_TRANSLATION].filter(
            type =>
                typeof resolve(PACKS.es, statusNameKey(type)) === 'string' &&
                typeof resolve(PACKS.ja, statusNameKey(type)) === 'string',
        );
        expect(translated).toEqual([]);
    });

    it('statusName resolves through the translator it is handed', () => {
        const ja = (key: string) => String(resolve(PACKS.ja, key));
        expect(statusName(ja, 'burn')).toBe('やけど');
    });
});
