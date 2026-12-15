import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../story/lib/campaigns';
import { gateBeats, writtenBeatIds } from '../lib/story-stage/story-timeline';
import { allGates } from '../../dev-tools/services/story-dev/game-overview';
import { BOARD_NOTICES } from './board-notices';
import { TOWN_FEATURES } from '../../../shared/config/town/town-features';
import { STORY_QUESTS } from '../../story/config/story-quests';

/**
 * Every beat a door or a notice READS has a WRITER (2026-10-26).
 *
 * `TOWN_FEATURES` and `BOARD_NOTICES` read `square.chat`, `square.dojo` and
 * `square.post`, which nothing in the game wrote. The doors still opened by
 * their unlock gates, so nobody saw it, but the chat, dojo and Post board
 * notices could never post, and a dojo or Post opened by rank could go gray
 * again if rank fell. The e2e boot spent `square.chat` directly, which kept
 * chat open there and hid it.
 *
 * A beat is written when:
 * - a campaign declares it (the story director plays and marks it), or it is
 *   a campaign's completion beat; or
 * - a named scene or service writes it, listed in `SCENE_WRITERS` with the
 *   expression it marks, which this spec finds in that file's code; or
 * - a story quest records it when claimed (`StoryQuestDef.setsBeat`, written
 *   by `StoryQuestService.recordClaim`: the Kecleon board quest's
 *   `quest.kecleon-messages`, which the brothers' dinner reads); or
 * - it belongs to an act not written yet, listed in `FUTURE_ACT_BEATS`, and
 *   NOTHING writes it (so the list cannot go stale once the act ships).
 */

/** Beats a scene or service writes outside the campaigns: where, and the expression it marks. */
const SCENE_WRITERS: Readonly<Record<string, { file: string; marks: string }>> = {
    'square.dojo': { file: 'features/town/scenes/district/guild-grounds.scene.ts', marks: "getTownFeature('dojo').beat" },
    'square.restaurant': {
        file: 'features/restaurant/services/restaurant-records.service.ts',
        marks: "getTownFeature('restaurant').beat",
    },
    'square.oldwell': { file: 'features/town/scenes/hub-world/hub-world.scene.ts', marks: "getTownFeature('oldwell').beat" },
};

/** Gate beats of acts that are designed but not written: doors that are shut on purpose for now. */
// `act3.the-road-north` left this list when Act 3's campaign declared it (doc 70 A3-7a).
const FUTURE_ACT_BEATS: readonly string[] = ['cipher.scholars-hired'];

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SRC = join(nodeProcess?.cwd() ?? '', 'src/app');

function code(file: string): string {
    return readFileSync(join(SRC, file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
}

/** Every beat read by a door, a notice or a story gate, with who reads it. */
function beatReads(): Map<string, string[]> {
    const reads = new Map<string, string[]>();
    const add = (beat: string, reader: string) => reads.set(beat, [...(reads.get(beat) ?? []), reader]);
    for (const feature of TOWN_FEATURES) {
        add(feature.beat, `town feature ${feature.id} (beat)`);
        for (const beat of gateBeats(feature.unlock)) add(beat, `town feature ${feature.id} (unlock)`);
        for (const beat of gateBeats(feature.slowPath)) add(beat, `town feature ${feature.id} (slow path)`);
    }
    for (const notice of BOARD_NOTICES) {
        for (const beat of [...(notice.requires.beats ?? []), ...(notice.requires.notBeats ?? [])]) {
            add(beat, `board notice ${notice.id}`);
        }
    }
    for (const { owner, gate } of allGates()) for (const beat of gateBeats(gate)) add(beat, owner);
    for (const campaign of BUILT_IN_STORY_CAMPAIGNS) {
        for (const beat of gateBeats(campaign.gate)) add(beat, `campaign ${campaign.id} (gate)`);
        for (const def of campaign.beats) for (const beat of gateBeats(def.requires)) add(beat, `beat ${def.id} (requires)`);
    }
    return reads;
}

describe('every beat a gate or notice reads is written', () => {
    const campaignWritten = writtenBeatIds(BUILT_IN_STORY_CAMPAIGNS);
    const questWritten = new Set(STORY_QUESTS.flatMap(quest => (quest.setsBeat ? [quest.setsBeat] : [])));

    it('has a writer for each read beat, or names it as a future act', () => {
        const orphans = [...beatReads()]
            .filter(([beat]) => !campaignWritten.has(beat) && !questWritten.has(beat) && !SCENE_WRITERS[beat] && !FUTURE_ACT_BEATS.includes(beat))
            .map(([beat, readers]) => `${beat} <- ${[...new Set(readers)].join(', ')}`);
        expect(orphans).toEqual([]);
    });

    it('finds each listed scene writer marking its beat', () => {
        for (const [beat, { file, marks }] of Object.entries(SCENE_WRITERS)) {
            const source = code(file);
            expect(source, `${beat}: ${file}`).toContain(marks);
            expect(source, `${beat}: ${file}`).toMatch(/\.markBeat\(/);
            expect(campaignWritten.has(beat), `${beat} is a campaign beat now; drop it from SCENE_WRITERS`).toBe(false);
        }
    });

    it('keeps the future-act list to beats that are read and that nothing writes yet', () => {
        const reads = beatReads();
        for (const beat of FUTURE_ACT_BEATS) {
            expect(reads.has(beat), `${beat} is read by no gate; drop it`).toBe(true);
            expect(campaignWritten.has(beat) || questWritten.has(beat), `${beat} is written now; drop it from FUTURE_ACT_BEATS`).toBe(false);
        }
    });

    it('gives each town feature a beat its notice reads too', () => {
        for (const feature of TOWN_FEATURES) {
            const notice = BOARD_NOTICES.find(n => n.id === `${feature.id}-open`);
            if (notice) expect(notice.requires.beats, feature.id).toContain(feature.beat);
        }
    });
});
