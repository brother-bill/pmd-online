import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import { DUNGEON_REGISTRY } from '../../../config/dungeon-registry';
import type { BossSceneReport } from '../../../../../testing/boss-scene-audit';
import { AUDIT_SCREENS, auditBossScenes, pansIn } from '../../../../../testing/boss-scene-audit';

/**
 * Every boss floor in the registry, staged on the smallest supported
 * screens and a few more (owner playtest 2026-10-07: "the boss is off
 * screen"). `boss-scene-audit.ts` says what is real and what is modelled.
 *
 * The committed report (`src/testing/goldens/boss-scene-framing.golden.json`)
 * IS the list of floors checked: the zoom each screen frames the whole cast
 * at, per party size, or `pans` where the cast cannot fit at
 * `bossSceneCamera.minZoom` and the camera goes to each speaker instead.
 * Regenerate it with `pnpm test:goldens:update` after an intended change to
 * the staging, the camera's tuning or the story box, and read the diff — a
 * floor that moved to `pans` is a screen where the party drops out of shot.
 */

const nodeProcess = (globalThis as { process?: { env: Record<string, string | undefined> } }).process;
// From this file, not the working directory: a run started anywhere but the
// app root (an IDE's vitest, a script one level up) read — or under
// UPDATE_GOLDENS, wrote — a path that is not this golden.
const GOLDEN_PATH = join(import.meta.dirname, '../../../../../testing/goldens/boss-scene-framing.golden.json');
const UPDATE_GOLDENS = nodeProcess?.env['UPDATE_GOLDENS'] === '1';

describe('boss scenes frame the boss on every boss floor', () => {
    const report = auditBossScenes(FRAMES);

    it('stages every floor the CDN has a boss sprite for', () => {
        expect(report.checked.length + report.unchecked.length).toBe(DUNGEON_REGISTRY.length);
        expect(report.checked.length).toBeGreaterThan(0);
        for (const row of report.checked) {
            expect(Object.keys(row.screens)).toEqual(AUDIT_SCREENS.map(s => s.name));
        }
    });

    it('keeps the boss on screen and clear of the HUD and the story box while it speaks', () => {
        // `dungeon @ screen x party size` for every miss. The only ones are
        // the three biggest frames in the registry on the smallest supported
        // screens, where the story box alone is over half the canvas — the
        // golden lists them; nothing on a desktop or a common phone misses.
        expect(report.bossHidden.filter(where => !where.includes('(smallest supported'))).toEqual([]);
    });

    it('frames the whole cast on a desktop at any party size', () => {
        const desktop = pansIn(report).filter(where => / @ (960x540|1920x1080) /.test(where));
        expect(desktop).toEqual([]);
    });

    it('frames a landscape phone party of up to five without panning', () => {
        const phone = pansIn(report).filter(where => / @ 844x390 .* x (1|5)$/.test(where));
        expect(phone).toEqual([]);
    });

    it('pins the report (regenerate via pnpm test:goldens:update)', () => {
        if (UPDATE_GOLDENS) {
            writeFileSync(GOLDEN_PATH, JSON.stringify(report, null, 2) + '\n');
            return;
        }
        const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as BossSceneReport;
        expect(report).toEqual(golden);
    });
});
