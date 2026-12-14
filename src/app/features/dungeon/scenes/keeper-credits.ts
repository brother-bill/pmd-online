import type {
    CreditsRollAct,
    CreditsRollData,
    CreditsRollLine,
    CreditsRollVow,
} from '../../../core/dialogs/credits-roll.dialog';
import { CREDITS_ROLL_ACTS, type CreditsRollActRow } from '../../story/config/credits-roll.config';
import { STORY_BACKDROPS } from '../../story/scenes/story-backdrops';
import type { StoryScript } from '../../story/lib/story-script';
import type { KeeperCreditsDirection, KeeperLine, KeeperMemory } from './keeper-scene';

/** What the roll reads from the save. */
export type CreditsRollSave = Pick<KeeperMemory, 'getChoice' | 'hasBeat'>;

/** Does a resolved text say anything, or is it a silence ("…")? */
function hasWords(text: string): boolean {
    return /\p{L}|\p{N}/u.test(text);
}

function actOf(row: CreditsRollActRow, script: StoryScript): CreditsRollAct {
    return {
        title: script.t(row.card.titleKey),
        stills: row.card.momentKeys.map((key, index) => {
            const painting = row.paintings[index] ?? null;
            return { image: painting ? STORY_BACKDROPS[painting] : null, caption: script.t(key) };
        }),
    };
}

/** A line between the roll's blocks, as its speaker says it (the Partner's species variant included). */
function toldLine(script: StoryScript, line: KeeperLine): CreditsRollLine {
    const emotion = line.emotion ?? 'Normal';
    const said =
        line.who === 'partner'
            ? script.partner(line.key, emotion)
            : line.who === 'hero'
              ? script.hero(line.key, emotion)
              : script.narrator(line.key);
    return { speaker: said.speaker?.name ?? '', text: said.text };
}

/**
 * What a `{ credits }` rolls on this client (doc 71 A4-6a), read off its own
 * save and resolved through the scene's script: every act card whose act is
 * finished, with each moment over its painting (`CREDITS_ROLL_ACTS`); every
 * vow the player answered, in their answer's words (a vow never answered,
 * or answered with an option the scene no longer offers, is left out; a
 * question that was a silence shows no question); and the lines between
 * the blocks.
 */
export async function creditsRollData(
    credits: KeeperCreditsDirection['credits'],
    save: CreditsRollSave,
    script: StoryScript,
): Promise<CreditsRollData> {
    const acts: CreditsRollAct[] = [];
    for (const row of CREDITS_ROLL_ACTS) {
        if ((await save.hasBeat?.(row.completionBeat)) === true) acts.push(actOf(row, script));
    }
    const vows: CreditsRollVow[] = [];
    for (const [index, vow] of credits.vows.entries()) {
        const option = await save.getChoice?.(vow.id);
        if (!option) continue;
        const answerKey = `${vow.promptKey}-opt.${option}`;
        const answer = script.t(answerKey);
        if (answer === answerKey) continue;
        const question = script.t(vow.promptKey);
        vows.push({ ordinal: index + 1, question: hasWords(question) ? question : null, answer });
    }
    return { acts, vows, told: credits.between.map(line => toldLine(script, line)) };
}
