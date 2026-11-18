import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DUNGEON_REGISTRY, dungeonName, dungeonNameById, dungeonNameKey } from './dungeon-registry';
import { raidDungeonDef } from './raid-config';

/**
 * Dungeon names through the pack (doc 69 D14). The en row of every registry
 * dungeon is its `displayName` word for word, so switching a reader over to
 * `dungeonName` changes nothing an English player sees.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const ROOT = nodeProcess?.cwd() ?? '';
const EN = JSON.parse(readFileSync(join(ROOT, 'public/i18n/en.json'), 'utf8')) as {
    dungeon: { name: Record<string, string> };
};

/** A pack resolver over en.json, returning the key on a miss as ngx-translate does. */
const english = (key: string): string => {
    const prefix = 'dungeon.name.';
    return key.startsWith(prefix) ? (EN.dungeon.name[key.slice(prefix.length)] ?? key) : key;
};

describe('dungeon names', () => {
    it('gives every registry dungeon its key, with its English as the en row', () => {
        for (const dungeon of DUNGEON_REGISTRY) {
            expect(dungeon.nameKey).toBe(dungeonNameKey(dungeon.id));
            expect(EN.dungeon.name[dungeon.id], dungeon.id).toBe(dungeon.displayName);
        }
    });

    it('has no en row for an id the registry does not have', () => {
        const ids = new Set(DUNGEON_REGISTRY.map(dungeon => dungeon.id));
        expect(Object.keys(EN.dungeon.name).filter(id => !ids.has(id))).toEqual([]);
    });

    it('resolves the name through the translator', () => {
        const spanish = (key: string) => (key === 'dungeon.name.tiny-woods' ? 'Bosque Diminuto' : key);
        expect(dungeonNameById(spanish, 'tiny-woods')).toBe('Bosque Diminuto');
        expect(dungeonNameById(english, 'mt-thunder')).toBe('Mt. Thunder');
    });

    it('falls back to displayName with no pack row, and null for an unknown id', () => {
        expect(dungeonNameById(key => key, 'tiny-woods')).toBe('Tiny Woods');
        expect(dungeonNameById(english, 'no-such-dungeon')).toBeNull();
    });

    it('keeps a raid on its own name rather than its source dungeon’s', () => {
        const raid = raidDungeonDef({ sourceDungeonId: 'tiny-woods', boss: 'Mew', dexNo: 151 });
        expect(raid).toBeDefined();
        expect(dungeonName(english, raid!)).toBe('Mew Raid');
    });
});
