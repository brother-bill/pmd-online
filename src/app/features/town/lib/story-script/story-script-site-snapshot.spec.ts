import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isScriptChoice, isScriptConditional, isScriptLine, STORY_SCRIPT } from './story-script-catalog';
import type { ScriptEntry, ScriptSection } from './story-script-catalog';

/**
 * The public Story script page (`scripts/site-pages/pages/story-script/`,
 * #5818) lists every line of this catalog, by act and scene, with each
 * locale's text (read-only: a line is suggested in the game's scene ledger,
 * #6273). The page is written by plain Node
 * at build time, which cannot load this catalog: it reaches Phaser and
 * Angular through the scene files it reads. So the page reads a snapshot of
 * it, `script.snapshot.json` in its folder, and this spec holds the snapshot
 * to the catalog.
 *
 * The snapshot carries keys, never text: the page reads every sentence from
 * the packs when it is built, so a wording change needs nothing here. A
 * scene, line, choice or speaker added to or moved in the catalog does:
 *
 *   UPDATE_GOLDENS=1 pnpm run test:dir src/app/features/town/lib/story-script/story-script-site-snapshot.spec.ts
 *
 * A scene that is only planned (`status: 'planned'`) has no lines yet and is
 * left out, so the page cannot announce a scene the game does not play.
 */

const nodeProcess = (globalThis as { process?: { env: Record<string, string | undefined>; cwd(): string } }).process;
const SNAPSHOT_PATH = join(nodeProcess?.cwd() ?? '', 'scripts/site-pages/pages/story-script/script.snapshot.json');
const UPDATE_GOLDENS = nodeProcess?.env['UPDATE_GOLDENS'] === '1';

/** One row of a scene as the page lists it. Mirrors `scriptRows`, keeping what names the voice. */
type SnapshotRow =
    | { kind: 'line'; depth: number; speaker: string; key: string; voice?: string; bubble?: true; thought?: true; chorus?: string[] }
    | { kind: 'prompt'; depth: number; speaker: string; key: string }
    | { kind: 'option'; depth: number; key: string }
    | { kind: 'condition'; depth: number; text: string }
    | { kind: 'direction'; depth: number; text: string };

interface SnapshotScene {
    id: string;
    title: string;
    where: string;
    rows: SnapshotRow[];
}

interface SnapshotSection {
    id: string;
    title: string;
    scenes: SnapshotScene[];
}

interface Snapshot {
    note: string;
    sections: SnapshotSection[];
}

function rows(entries: readonly ScriptEntry[], depth = 0): SnapshotRow[] {
    const out: SnapshotRow[] = [];
    for (const entry of entries) {
        if (isScriptChoice(entry)) {
            out.push({ kind: 'prompt', depth, speaker: entry.speaker ?? 'narrator', key: entry.promptKey });
            for (const option of entry.options) {
                out.push({ kind: 'option', depth: depth + 1, key: option.key });
                out.push(...rows(option.replies, depth + 2));
            }
        } else if (isScriptConditional(entry)) {
            out.push({ kind: 'condition', depth, text: entry.condition.charAt(0).toUpperCase() + entry.condition.slice(1) });
            out.push(...rows(entry.entries, depth + 1));
            if (entry.otherwise?.length) {
                out.push({ kind: 'condition', depth, text: 'Otherwise' });
                out.push(...rows(entry.otherwise, depth + 1));
            }
        } else if (isScriptLine(entry)) {
            out.push({
                kind: 'line',
                depth,
                // A cast member with a proper name ('Nib') is named by it.
                speaker: entry.cast?.name ?? entry.speaker,
                key: entry.key,
                ...(entry.voice ? { voice: entry.voice } : {}),
                ...(entry.bubble ? { bubble: true as const } : {}),
                ...(entry.thought ? { thought: true as const } : {}),
                // A chorus names everyone who says it, each as a lone line names them.
                ...(entry.chorus ? { chorus: entry.chorus.map(member => member.cast?.name ?? member.speaker) } : {}),
            });
        } else {
            out.push({ kind: 'direction', depth, text: entry.direction });
        }
    }
    return out;
}

function snapshot(sections: readonly ScriptSection[] = STORY_SCRIPT): Snapshot {
    return {
        note: 'Generated from story-script-catalog.ts by story-script-site-snapshot.spec.ts (UPDATE_GOLDENS=1). Do not edit by hand.',
        sections: sections.map(section => ({
            id: section.id,
            title: section.title,
            scenes: section.scenes
                .filter(scene => scene.status !== 'planned')
                .map(scene => ({ id: scene.id, title: scene.title, where: scene.where, rows: rows(scene.entries) })),
        })),
    };
}

/** One row a line: a scene's rows diff line by line, and the file stays a quarter the size of indented JSON. */
function serialize(value: Snapshot): string {
    const json = JSON.stringify;
    const scene = (s: SnapshotScene) =>
        `        {"id": ${json(s.id)}, "title": ${json(s.title)}, "where": ${json(s.where)}, "rows": [\n${s.rows.map(row => `            ${json(row)}`).join(',\n')}\n        ]}`;
    const section = (s: SnapshotSection) =>
        `    {"id": ${json(s.id)}, "title": ${json(s.title)}, "scenes": [\n${s.scenes.map(scene).join(',\n')}\n    ]}`;
    return `{"note": ${json(value.note)}, "sections": [\n${value.sections.map(section).join(',\n')}\n]}\n`;
}

describe('the Story script page snapshot', () => {
    it('is the catalog as it stands (UPDATE_GOLDENS=1 rewrites it)', () => {
        const current = snapshot();
        if (UPDATE_GOLDENS) {
            writeFileSync(SNAPSHOT_PATH, serialize(current));
            return;
        }
        const committed = JSON.parse(readFileSync(SNAPSHOT_PATH, 'utf8')) as Snapshot;
        expect(committed, 'the Story script page snapshot is stale: see this spec header for the command').toEqual(current);
    });

    it('leaves out planned scenes and keeps every built one', () => {
        const built = STORY_SCRIPT.flatMap(section => section.scenes).filter(scene => scene.status !== 'planned');
        const listed = snapshot().sections.flatMap(section => section.scenes);
        expect(listed.map(scene => scene.id)).toEqual(built.map(scene => scene.id));
        expect(listed.every(scene => scene.rows.length > 0)).toBe(true);
    });
});
