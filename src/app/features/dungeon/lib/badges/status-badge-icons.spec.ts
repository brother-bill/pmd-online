import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import MANIFEST from '../../../../../testing/fixtures/icon-manifest.json';
import { DEFAULT_PMD_STAT_STAGES } from '../../../../shared/lib/pokemon-data';
import { STATUS_META } from '../turn-system/status-engine';
import type { StatusType } from '../../../../shared/types/status';
import {
    AGGRO_MARKER_ICONS,
    STAT_ARROW_COLOR,
    persistentStatArrows,
    statArrowIcon,
} from './status-badge-icons';

/**
 * Every indicator the game asks `icon/` for, held against the shipped
 * manifest (`pnpm run emit:icon-manifest`).
 *
 * This is the test that a missing badge is a RED BUILD rather than a silent
 * nothing. `SheetLoaderService` is 404-tolerant by design — a cosmetic sheet
 * that is not there draws nothing and the turn loop carries on — which is
 * exactly right at runtime and exactly wrong as the only check: a typo in a
 * `Skull_Purple.None` would ship as "bad poison has no badge" and no spec
 * would notice. The manifest is the art's own list of what exists.
 *
 * It also pins the two shape invariants the drawing code assumes without
 * being able to see them: ONE row (the rig always resolves the `down` row)
 * and SQUARE frames (the HUD chip crops frame 0 out of the strip with a
 * square window sized off its own height, with no geometry to consult).
 */

const SHEETS = new Map(MANIFEST.sheets.map(sheet => [sheet.key, sheet]));
const STATUS_TYPES = Object.keys(STATUS_META) as StatusType[];

describe('badge icons against the shipped icon/ manifest (doc 30 §3.1)', () => {
    it('gives every status an icon that exists', () => {
        const missing = STATUS_TYPES.filter(type => !SHEETS.has(STATUS_META[type].icon)).map(
            type => `${type} → ${STATUS_META[type].icon}`,
        );
        expect(missing).toEqual([]);
    });

    it('keeps the log glyph as well — the badge did not replace the text', () => {
        // The sprite indicator is art now, but a log line and a chip label
        // still want one character, so `glyph` stays populated.
        for (const type of STATUS_TYPES) {
            expect(STATUS_META[type].glyph, type).not.toBe('');
            expect(STATUS_META[type].label, type).not.toBe('');
        }
    });

    it('never draws two statuses with the same icon', () => {
        const icons = STATUS_TYPES.map(type => STATUS_META[type].icon);
        expect(new Set(icons).size).toBe(icons.length);
    });

    it('has both arrows for every stat a stage change can name', () => {
        for (const stat of Object.keys(STAT_ARROW_COLOR)) {
            for (const delta of [2, -2]) {
                const key = statArrowIcon(stat, delta)!;
                expect(SHEETS.has(key), key).toBe(true);
            }
        }
        // A stat the arrows have no colour for, and a change that did not
        // move, both draw nothing rather than guessing a sheet name.
        expect(statArrowIcon('hp', 2)).toBeNull();
        expect(statArrowIcon('atk', 0)).toBeNull();
    });

    it('aggregates the persistent arrows to one per direction, deterministically', () => {
        const neutral = { ...DEFAULT_PMD_STAT_STAGES };

        // Nothing to say: no reading, and a reading that is all neutral.
        expect(persistentStatArrows(null)).toEqual([]);
        expect(persistentStatArrows({ statStages: neutral, travelSpeed: 1 })).toEqual([]);

        // Four debuffs, one arrow — the row holds four badges in total, so a
        // badge per stat would bury the statuses. Colour names the worst.
        const arrows = persistentStatArrows({
            statStages: { ...neutral, atk: 6, def: 8, spDef: 8, accuracy: 8 },
            travelSpeed: 0.5,
        });
        expect(arrows.map(arrow => arrow.icon)).toEqual(['Arrow_Down_Red.None']);
        expect(SHEETS.has(arrows[0].icon)).toBe(true);

        // A tie goes to the first stat in the table, not to iteration luck:
        // two clients watching the same Pokémon must draw the same colour.
        expect(
            persistentStatArrows({ statStages: { ...neutral, def: 8, spAtk: 8 } })[0].icon,
        ).toBe('Arrow_Down_Blue.None');
    });

    it('has every aggro marker', () => {
        for (const key of Object.values(AGGRO_MARKER_ICONS)) {
            expect(SHEETS.has(key), key).toBe(true);
        }
    });

    it('draws only one-row, square-framed, animated strips', () => {
        const keys = [
            ...STATUS_TYPES.map(type => STATUS_META[type].icon),
            ...Object.values(AGGRO_MARKER_ICONS),
            ...Object.keys(STAT_ARROW_COLOR).flatMap(stat => [
                statArrowIcon(stat, 1)!,
                statArrowIcon(stat, -1)!,
            ]),
        ];
        for (const key of keys) {
            const sheet = SHEETS.get(key)!;
            // One row → `resolveAnim(..., 'down', …)` always has a row to hit.
            expect(sheet.rows, key).toBe(1);
            // Square → the HUD's square crop over the strip IS frame 0.
            expect(sheet.frame_width, key).toBe(sheet.frame_height);
            // Animated → there is something to play at 8 fps.
            expect(sheet.frames_per_row, key).toBeGreaterThan(1);
        }
    });

    it('scales every badge DOWN onto the tile grid, never up', () => {
        for (const type of STATUS_TYPES) {
            // 16² native, 32²/48² scaled down — an icon smaller than the
            // badge box would be magnified and show its own pixel grid.
            expect(SHEETS.get(STATUS_META[type].icon)!.frame_height, type).toBeGreaterThanOrEqual(
                16,
            );
        }
    });
});

describe('the emoji indicator above the sprite is gone (A2)', () => {
    /**
     * The two duplicated `add.text(...glyph...)` blocks this ticket replaced
     * are the kind of thing that comes back one copy at a time. Reading the
     * files is the only way to assert a deletion stayed deleted.
     */
    const TURN_SYSTEM = join(import.meta.dirname, '../turn-system');
    const ENTITY_FILES = ['player-entity-adapter.ts', 'enemy-entity.ts'].map(name =>
        join(TURN_SYSTEM, name),
    );

    it('leaves no text glyph, offset constant or update-listener survivor', () => {
        for (const file of ENTITY_FILES) {
            const source = readFileSync(file, 'utf8');
            expect(source, file).not.toContain('STATUS_GLYPH_OFFSET_Y');
            expect(source, file).not.toContain('statusGlyph');
            expect(source, file).not.toContain('STATUS_META');
            // Both drew through `scene.add.text`; the rig draws sprites.
            expect(source, file).not.toMatch(/add\s*\.\s*text\(/);
        }
    });

    it('routes both entities through the one rig', () => {
        for (const file of ENTITY_FILES) {
            const source = readFileSync(file, 'utf8');
            expect(source, file).toContain('StatusBadgeRig');
        }
    });
});
