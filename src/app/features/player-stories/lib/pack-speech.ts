import { speciesByName } from '@singularity/pmd-contracts';
import type { ScenePack, ScenePackBlock, ScenePackCastMember, ScenePackPremise, ScenePackSpeaker, ScenePackText } from '@singularity/pmd-contracts';
import { speakerOf, type StoryScript, type StorySpeakerInfo } from '../../story/lib/story-script';
import type { StoryLine, StorySpeaker } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

/**
 * A pack's words as the story box shows them (doc 90 §1.3, §2; PS-5): one
 * of our keys resolves through `StoryScript` in the READER's language, the
 * Partner's per-species line first; the player's own words are shown as
 * written, with their language tag on the line (WCAG 3.1.2). The three
 * placeholders are filled from the reader's save, read once for display.
 *
 * Pure: the script, the team's name and the species names come in, story
 * lines go out. Nothing here reads or writes a save.
 */

/** The id a `{ prompt }` direction's one-option choice is shown under. */
export const PACK_PROMPT_CHOICE_ID = 'prompt';
/** That choice's one option. */
export const PACK_PROMPT_OPTION_ID = 'go';

/** The keyed line a stage says when the player's picture is not on this device (doc 90 §6). */
export const PICTURE_MISSING_KEY = 'story.playerStories.player.pictureMissing';

export interface PackSpeechDeps {
    /** The reader's cast and display params (`{{player}}`, `{{partner}}`, `{{nib}}` …), over the game's translator. */
    readonly script: StoryScript;
    /** The reader's team name, for `{{team}}`. */
    readonly teamName: string;
    /** A species' name in the reader's language (`StoryStateService.speciesName`). */
    speciesName(species: string): string;
}

const PLACEHOLDER_RE = /\{\{(player|partner|team)\}\}/g;

export class PackSpeech {
    private readonly cast: ReadonlyMap<string, ScenePackCastMember>;
    private readonly script: StoryScript;

    constructor(
        private readonly pack: Pick<ScenePack, 'cast' | 'lang'>,
        private readonly deps: PackSpeechDeps,
    ) {
        this.cast = new Map(pack.cast.map(member => [member.id, member]));
        this.script = deps.script.with({ team: deps.teamName });
    }

    /** A piece of pack text in the reader's words, and its language when it is not ours. */
    text(text: ScenePackText): { text: string; lang?: string } {
        if ('key' in text) return { text: this.script.t(text.key) };
        return { text: this.fill(text.text), lang: text.lang ?? this.pack.lang };
    }

    /** A line block as one story box line. */
    line(block: Extract<ScenePackBlock, { kind: 'line' }>): StoryLine {
        const emotion = block.emotion ?? 'Normal';
        const said = this.spoken(block.who, block.say, emotion);
        return block.thought ? { ...said, thought: true } : said;
    }

    /** A choice block as its prompt line with the options under it; the box answers with an option id. */
    choice(block: Extract<ScenePackBlock, { kind: 'choice' }>): StoryLine {
        const prompt = this.spoken(block.asker ?? 'narrator', block.prompt, 'Normal');
        return {
            ...prompt,
            choice: {
                id: block.id,
                options: block.options.map(option => {
                    const label = this.text(option.label);
                    return { key: option.id, label: label.text, ...(label.lang ? { lang: label.lang } : {}) };
                }),
            },
        };
    }

    /** A `{ prompt }` direction: a one-option question, answered and recorded nowhere. */
    prompt(block: { readonly say: ScenePackText; readonly answer: ScenePackText }): StoryLine {
        const answer = this.text(block.answer);
        return {
            ...this.narrated(block.say),
            choice: {
                id: PACK_PROMPT_CHOICE_ID,
                options: [{ key: PACK_PROMPT_OPTION_ID, label: answer.text, ...(answer.lang ? { lang: answer.lang } : {}) }],
            },
        };
    }

    /** A premise (doc 90 §1.5) asked before the first scene, as a narrated choice under its id. */
    premise(premise: ScenePackPremise): StoryLine {
        return {
            ...this.narrated(premise.prompt),
            choice: {
                id: premise.id,
                options: premise.options.map(option => {
                    const label = this.text(option.label);
                    return { key: option.id, label: label.text, ...(label.lang ? { lang: label.lang } : {}) };
                }),
            },
        };
    }

    /**
     * What a picture stage says when its picture is not on this device
     * (doc 90 §6): our line saying so, then the picture's own words.
     */
    pictureMissing(alt: ScenePackText): StoryLine[] {
        return [{ text: this.script.t(PICTURE_MISSING_KEY) }, this.narrated(alt)];
    }

    /** Who a speaker is, as the box draws them, or null for the narrator. */
    speaker(who: ScenePackSpeaker, emotion = 'Normal'): StorySpeaker | null {
        if (who === 'narrator') return null;
        if (who === 'hero') return speakerOf(this.script.cast.hero, emotion, 'hero');
        if (who === 'partner') return speakerOf(this.script.cast.partner, emotion, 'partner');
        if (typeof who === 'object') return { name: this.text(who.voice).text };
        const member = this.cast.get(who.slice('cast:'.length));
        if (!member) return null;
        return speakerOf(this.memberInfo(member), emotion, member.id);
    }

    /** A cast member as a speaker: its species' face and its own name or the species'. */
    memberInfo(member: ScenePackCastMember): StorySpeakerInfo {
        return {
            species: member.species,
            dexNo: speciesByName(member.species)?.dexNo ?? 0,
            name: member.name ? this.text(member.name).text : this.deps.speciesName(member.species),
            ...(member.shiny ? { shiny: true } : {}),
        };
    }

    private spoken(who: ScenePackSpeaker, say: ScenePackText, emotion: string): StoryLine {
        // Our Partner lines try the species' own wording first, as the story's do.
        if (who === 'partner' && 'key' in say) return this.script.partner(say.key, emotion);
        const words = this.text(say);
        const speaker = this.speaker(who, emotion);
        return { text: words.text, ...(speaker ? { speaker } : {}), ...(words.lang ? { lang: words.lang } : {}) };
    }

    private narrated(say: ScenePackText): StoryLine {
        const words = this.text(say);
        return { text: words.text, ...(words.lang ? { lang: words.lang } : {}) };
    }

    private fill(text: string): string {
        return text.replace(PLACEHOLDER_RE, (_, name: 'player' | 'partner' | 'team') => {
            if (name === 'player') return this.script.cast.hero.name;
            if (name === 'partner') return this.script.cast.partner.name;
            return this.deps.teamName;
        });
    }
}
