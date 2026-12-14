import {
    isKeeperDirection,
    isKeeperVariant,
    keeperCastMember,
    type KeeperBeat,
    type KeeperBlock,
    type KeeperChoice,
    type KeeperCondition,
    type KeeperLine,
    type KeeperSceneSpec,
    type KeeperSpeaker,
} from './keeper-scene';

/**
 * The presence rule (owner playtest 2026-11-29: "Pikachu talks to Chime in
 * the outro and their sprite isn't there"): every Pokémon who speaks a
 * Keeper line, asks its choice, or is spoken to in it has a body on stage at
 * that moment. On stage is the party (the hero and the Partner), the Keeper
 * until it leaves, a cast member from its `present` arrival or its
 * `{ enter }` until its `{ leave }`, and a story guest (`guest` cast member)
 * exactly while its `{ guest }` condition holds.
 *
 * Two kinds of voice have no body, and each says so with a reason:
 * - the narrator, by kind (`OFFSTAGE_SPEAKERS`);
 * - a line marked `offstage` (or said by a cast member marked `offstage`):
 *   a call from below, a word after a Keeper who has gone.
 *
 * The scene's halves are staged as the runner stages them
 * (`playKeeperIntro` / `playKeeperOutro`): the intro, its choice and the
 * challenge on one stage; the forme changes on the live fight, where only
 * the party, the Keeper and the guests stand; the outro, its choice and the
 * money on a second stage, the cast's `present` members back on it; and
 * `after` once that stage is down (the Keeper and its cast gone, the party
 * and the guests still there). A `pass` scene says all of it on the
 * intro's stage.
 *
 * Every save a scene can meet is walked: each condition's answers, each
 * choice's options. Who a line is said TO is read off the English: a
 * `(to X)` stage note, and a name set off by a comma ("…, Chime."). A name
 * standing alone as a sentence is not read as an address, because the
 * scenes use it both ways: "…Raikou. You left the field." is said to
 * Raikou, but "…Growlithe." answers a question and "Jirachi." names someone
 * in passing.
 */

/** Speakers with no body by their kind, and why: the narrator's explicit offstage mark. */
export const OFFSTAGE_SPEAKERS: Readonly<Partial<Record<KeeperSpeaker, string>>> = {
    narrator: 'the narration is a voice over the scene, never a Pokémon on the floor',
};

/** What the rule reads besides the spec. */
export interface KeeperPresenceInput {
    /** The table's name for the scene (`LATIOS_FIRST`), for the findings. */
    name: string;
    spec: KeeperSceneSpec;
    /** The Keeper's species (and name, when it has its own): what an addressee names it by. */
    keeper: { species: string; name?: string };
    /** The English of a key, or undefined. */
    english(key: string): string | undefined;
    /** Is this word a Pokémon's species name (the registry's)? */
    isSpecies(word: string): boolean;
}

/** One answer of a condition: a leaf it reads, and what it reads there. */
type Answers = ReadonlyMap<string, string | boolean>;

/** The leaf conditions a spec reads, grouped by what they ask: one choice id is one group. */
function conditionGroups(spec: KeeperSceneSpec): Map<string, Set<string> | 'bool'> {
    const groups = new Map<string, Set<string> | 'bool'>();
    const visit = (condition: KeeperCondition): void => {
        if ('all' in condition) condition.all.forEach(visit);
        else if ('not' in condition) visit(condition.not);
        else if ('choice' in condition) {
            const key = `choice:${condition.choice}`;
            const values = groups.get(key);
            if (values instanceof Set) values.add(condition.is);
            else groups.set(key, new Set([condition.is]));
        } else groups.set(leafKey(condition), 'bool');
    };
    const blocks = [
        spec.intro,
        spec.challenge,
        spec.outro,
        spec.after ?? [],
        ...(spec.formeChanges ?? []).map(change => change.beats),
        ...(spec.waveBreaks ?? []).map(wave => wave.beats),
        ...(spec.peeks ?? []),
    ];
    const choices = [spec.choice, spec.outroChoice].filter((choice): choice is KeeperChoice => !!choice);
    const walk = (block: readonly (KeeperBeat | KeeperBlock[number])[]): void => {
        for (const entry of block) {
            if (!isKeeperVariant(entry)) continue;
            visit(entry.when);
            walk(entry.lines);
            walk(entry.otherwise ?? []);
        }
    };
    blocks.forEach(walk);
    for (const choice of choices) {
        if (choice.skipWhen) visit(choice.skipWhen);
        Object.values(choice.replies).forEach(walk);
        // The choice the scene itself asks is one more answer of its group.
        const key = `choice:${choice.id}`;
        const values = groups.get(key);
        const options = values instanceof Set ? values : new Set<string>();
        choice.options.forEach(option => options.add(option));
        groups.set(key, options);
    }
    // Every guest the cast names is a question too, read or not.
    for (const member of spec.cast ?? []) if (member.guest) groups.set(leafKey({ guest: member.guest }), 'bool');
    return groups;
}

function leafKey(condition: KeeperCondition): string {
    if ('choice' in condition) return `choice:${condition.choice}`;
    if ('flag' in condition) return `flag:${condition.flag}`;
    if ('beat' in condition) return `beat:${condition.beat}`;
    if ('guest' in condition) return `guest:${condition.guest}`;
    if ('cleared' in condition) return `cleared:${condition.cleared}`;
    throw new Error('a compound condition has no leaf key');
}

/** Every combination of answers (a choice: each option it is read for, and none of them). */
function everySave(groups: Map<string, Set<string> | 'bool'>): Answers[] {
    let saves: Map<string, string | boolean>[] = [new Map()];
    for (const [key, values] of groups) {
        const answers: (string | boolean)[] = values === 'bool' ? [true, false] : [...values, ''];
        saves = saves.flatMap(save => answers.map(answer => new Map(save).set(key, answer)));
        if (saves.length > MAX_SAVES) throw new Error(`more than ${MAX_SAVES} saves to walk: split the scene's conditions`);
    }
    return saves;
}

/** A bound on the walk: no scene reads this many independent answers. */
const MAX_SAVES = 1 << 16;

function holds(condition: KeeperCondition, save: Answers): boolean {
    if ('all' in condition) return condition.all.every(part => holds(part, save));
    if ('not' in condition) return !holds(condition.not, save);
    if ('choice' in condition) return save.get(leafKey(condition)) === condition.is;
    return save.get(leafKey(condition)) === true;
}

/** Who stands on stage, by actor id ('keeper', 'hero', 'partner', a cast id). */
type Stage = Set<string>;

/**
 * Who a line is said to, read off its English: the `(to …)` note and a name
 * set off by a comma. Nobody, for a thought (`KeeperLine.thought`). Ids the scene can stage ('hero', 'partner', 'keeper',
 * a cast id), or `?Name` for a Pokémon this scene has no body for at all.
 */
export function keeperAddressees(input: KeeperPresenceInput, line: KeeperLine): string[] {
    // A thought is said to nobody: a name in it is a name thought about.
    if (line.thought) return [];
    const text = input.english(line.key);
    if (!text) return [];
    const found = new Set<string>();
    const named = (word: string): string | null => {
        const lower = word.toLowerCase();
        for (const member of input.spec.cast ?? []) {
            if ((member.name ?? member.species).toLowerCase() === lower || member.species.toLowerCase() === lower) return `cast:${member.id}`;
        }
        const keeperNames = [input.keeper.species, input.keeper.name, input.spec.keeperName].filter((name): name is string => !!name);
        if (keeperNames.some(name => name.toLowerCase() === lower)) return 'keeper';
        return input.isSpecies(word) ? `?${word}` : null;
    };
    // The note names whoever it leads with: "(to the fire)" is said to a
    // thing, "(to the ember Deino carried home)" to the ember, not to Deino.
    for (const match of text.matchAll(/\(to ([^),;]+)/gi)) {
        const phrase = match[1].trim();
        if (/^\{\{\s*partner\s*\}\}/.test(phrase)) found.add('partner');
        if (/^(the hero|you)\b/i.test(phrase)) found.add('hero');
        if (/^(the two of you|the team|you two|both of you|you and \{\{\s*partner\s*\}\})/i.test(phrase)) {
            found.add('hero');
            found.add('partner');
        }
        const lead = /^[A-Z][\w'-]*/.exec(phrase)?.[0];
        // A name the scene cannot place is still a Pokémon spoken to.
        if (lead) found.add(named(lead) ?? `?${lead}`);
    }
    // A vocative: a capitalized name set off by a comma, at a sentence's edge.
    for (const match of text.matchAll(/(?:^|[,.!?…—]\s+|^\s*…?)([A-Z][\w'-]*),|,\s+([A-Z][\w'-]*)(?=[.!?…]|$)/g)) {
        const who = named(match[1] ?? match[2]);
        if (who) found.add(who);
    }
    return [...found];
}

/** Everything the rule finds wrong with one scene (empty: every voice has a body, or a reason). */
export function keeperPresenceFindings(input: KeeperPresenceInput): string[] {
    const { spec, name } = input;
    const findings = new Set<string>();
    const report = (part: string, key: string, problem: string) => findings.add(`${name} ${part}: ${key}: ${problem}`);
    const cast = spec.cast ?? [];

    for (const member of cast) {
        if (member.guest && member.present) report('cast', member.id, 'a story guest is the live ally on the floor: it is never `present` on the stage');
        if (member.offstage !== undefined && !member.offstage.trim()) report('cast', member.id, 'an offstage voice needs its reason');
    }

    for (const save of everySave(conditionGroups(spec))) {
        const guestsHere = cast.filter(member => member.guest && holds({ guest: member.guest }, save)).map(member => member.id);
        const freshStage = (withCast: boolean): Stage =>
            new Set([
                'keeper',
                'hero',
                'partner',
                ...(withCast ? cast.filter(member => member.present && !member.guest && !member.offstage).map(member => member.id) : []),
                ...guestsHere,
            ]);
        const say = (part: string, block: readonly KeeperBeat[], stage: Stage) => {
            for (const entry of block) {
                if (isKeeperDirection(entry)) {
                    if ('enter' in entry) {
                        const member = cast.find(candidate => candidate.id === entry.enter);
                        if (!member) report(part, `{ enter: ${entry.enter} }`, 'no cast member has that id');
                        else if (member.guest) report(part, `{ enter: ${entry.enter} }`, 'a story guest walks in with the team: never entered');
                        else stage.add(entry.enter);
                    } else if ('leave' in entry) stage.delete(entry.leave);
                    else if ('prompt' in entry) speakerCheck(part, entry.prompt, 'keeper', stage, undefined);
                    continue;
                }
                const line = entry;
                if (line.offstage !== undefined) {
                    if (!line.offstage.trim()) report(part, line.key, 'an offstage mark needs its reason');
                    const needed = !onStage(line.who, stage) || keeperAddressees(input, line).some(who => !onStage(who, stage));
                    if (!needed) report(part, line.key, `marked offstage ("${line.offstage}"), but whoever says and hears it is on stage`);
                    continue;
                }
                speakerCheck(part, line.key, line.who, stage, line);
            }
        };
        const onStage = (who: string, stage: Stage): boolean => {
            if (who in OFFSTAGE_SPEAKERS) return true;
            if (who.startsWith('cast:')) {
                const member = keeperCastMember(spec, who as KeeperSpeaker);
                if (member?.offstage) return true;
                return stage.has(who.slice('cast:'.length));
            }
            if (who.startsWith('?')) return false;
            return stage.has(who);
        };
        const speakerCheck = (part: string, key: string, who: KeeperSpeaker, stage: Stage, line: KeeperLine | undefined) => {
            if (who.startsWith('cast:') && !keeperCastMember(spec, who)) {
                report(part, key, `said by ${who}, which is not in the cast`);
                return;
            }
            if (!onStage(who, stage)) report(part, key, `said by ${who}, who is not on stage${guestNote(spec, who, save)}`);
            if (!line || who === 'narrator') return;
            for (const to of keeperAddressees(input, line)) {
                if (to === who) continue;
                if (!onStage(to, stage)) {
                    report(part, key, to.startsWith('?') ? `said to ${to.slice(1)}, who is not in this scene` : `said to ${to}, who is not on stage${guestNote(spec, to, save)}`);
                }
            }
        };
        const ask = (part: string, choice: KeeperChoice | undefined, stage: Stage) => {
            if (!choice || (choice.skipWhen && holds(choice.skipWhen, save))) return;
            speakerCheck(part, choice.promptKey, choice.asker ?? 'keeper', stage, undefined);
            const picked = save.get(`choice:${choice.id}`);
            const option = typeof picked === 'string' && choice.options.includes(picked) ? picked : choice.options[0];
            say(`${part} reply ${option}`, choice.replies[option] ?? [], stage);
        };
        const resolve = (block: KeeperBlock): KeeperBeat[] =>
            block.flatMap(entry => (isKeeperVariant(entry) ? (holds(entry.when, save) ? entry.lines : (entry.otherwise ?? [])) : [entry]));

        // A Hiding floor's peeks: said on the floor before the Keeper is on it.
        (spec.peeks ?? []).forEach((peek, i) => say(`peek ${i}`, resolve(peek), new Set(['hero', 'partner', ...guestsHere])));
        // The intro's stage: the arrival, the choice, the challenge (or a pass's whole scene).
        const first = freshStage(true);
        say('intro', resolve(spec.intro), first);
        ask('choice', spec.choice, first);
        if (spec.pass) {
            say('outro', resolve(spec.outro), first);
            ask('outro choice', spec.outroChoice, first);
            say('after', resolve(spec.after ?? []), first);
            continue;
        }
        say('challenge', resolve(spec.challenge), first);
        // The fight: the party, the Keeper (in its forme) and the guests; the stage's cast is gone.
        for (const change of spec.formeChanges ?? []) say(`forme ${change.forme}`, resolve(change.beats), freshStage(false));
        // A crew's wave breaking: its member is on the floor as it falls.
        for (const wave of spec.waveBreaks ?? []) {
            const stage = freshStage(false);
            for (const member of cast) if (member.species === wave.member) stage.add(member.id);
            say(`wave ${wave.member}`, resolve(wave.beats), stage);
        }
        // The outro's stage, its present cast back on it.
        const second = freshStage(true);
        say('outro', resolve(spec.outro), second);
        ask('outro choice', spec.outroChoice, second);
        // The stage is down: the Keeper and its cast have gone, the party and its guests have not.
        const after: Stage = new Set(['hero', 'partner', ...guestsHere]);
        say('after', resolve(spec.after ?? []), after);
    }
    return [...findings];

}

/** For a story guest, the answer a finding was met under: whether it was with the team. */
function guestNote(spec: KeeperSceneSpec, who: string, save: Answers): string {
    const member = who.startsWith('cast:') ? keeperCastMember(spec, who as KeeperSpeaker) : undefined;
    if (!member?.guest) return '';
    return ` (${member.guest} ${save.get(leafKey({ guest: member.guest })) ? 'with the team' : 'not with the team'})`;
}
