import { SCENE_PACK_FORMAT, SCENE_PACK_VERSION } from '@singularity/pmd-contracts';
import type { ScenePack, ScenePackBlock, ScenePackCastMember, ScenePackPremise, ScenePackScene, ScenePackText } from '@singularity/pmd-contracts';
import type { KeeperSceneSpec } from '../../dungeon/scenes/keeper-scene';
import { ZAPDOS_FIRST } from '../../dungeon/scenes/keeper-scenes.act1';
import { HO_OH_FIRST, JIRACHI_WISH_CAVE, TEAM_RASCAL_CHASE } from '../../dungeon/scenes/keeper-scenes.act2';
import { BUYER_SHADOW_CAST, CHIME_BELL } from '../../dungeon/scenes/keeper-scenes.act3';
import { CALYREX_FIRST, PECHARUNT_FIRST } from '../../dungeon/scenes/keeper-scenes.act4';
import { hasSeenBeat, type LedgerMemory } from '../../story/lib/scene-ledger';
import type { ScriptScene } from '../../town/lib/story-script/story-script-catalog';
import {
    beatPremiseWords,
    builtCatalogScenes,
    catalogSceneToPack,
    choicePremiseSource,
    clearedPremiseWords,
    flagPremiseWords,
    PREMISE_ANSWER_KEYS,
    type CatalogConversion,
    type PremiseWords,
} from './catalog-to-pack';
import { KEEPER_PREMISE_NONE, keeperSceneToPack, keeperSpeciesOf, type KeeperPremiseFact } from './keeper-to-pack';

/**
 * The template shelf (doc 90 §5, PS-9): the packs the game ships for a
 * player to start a story from. Picking one opens a COPY in the editor under
 * a fresh id (`templateCopy`); the template itself never changes.
 *
 * The eleven rows of §5's table are `TEMPLATE_ROWS`:
 *
 * - three hand-written packs (`starter`), every line one of our keys;
 * - seven Keeper scenes (`keeper`), made by PS-2's converter at the moment
 *   they are asked for, never copied by hand;
 * - "Lines from the story" (`lines`), one template per scene the scene
 *   ledger replays: every built catalog scene with a beat, at the line level
 *   (PS-3's converter), the scenes of one beat together, as the ledger plays
 *   them.
 *
 * **Spoilers.** A template from the story carries a gate (`TemplateGate`)
 * and is offered only once the save has seen it (`templateOffered`): a
 * beat by the ledger's own rule (`hasSeenBeat`: played, or witnessed as a
 * guest), so the shelf offers exactly the scenes the ledger lists. Zapdos's
 * first scene writes no beat (it is a boss floor's), so its gate is its
 * dungeon cleared, which no save reaches without that floor's first visit.
 * That is a read of the save for the shelf, never for the pack: a template,
 * like every pack, reads nothing of the save (§1.5).
 *
 * **Our words only.** No template holds inline `text` (§4.6). A Keeper
 * conversion writes its premises and a few names in English, so a template
 * puts each in our keys: a premise in the same words the catalog converter
 * uses for the same save fact, and a name by `CAST_NAME_KEYS` (a name that
 * is only the species' own is dropped, as the player sees the species name
 * anyway). A fact or a name with no key throws `TemplateBuildError`, which
 * `templates.spec.ts` names.
 *
 * Pure: no Angular, no save. The shelf service reads the save's memory and
 * passes it in.
 */

/** What a template from the story waits for before the shelf offers it. */
export type TemplateGate = { readonly beat: string } | { readonly cleared: string };

/** Which part of §5's table a template comes from. */
export type TemplateFamily = 'starter' | 'keeper' | 'lines';

/** One template the shelf can offer. */
export interface PackTemplate {
    /** Stable across builds: what the shelf names when the player picks it. */
    readonly id: string;
    readonly family: TemplateFamily;
    /** The template's title, one of our keys (the copy starts with it as its own). */
    readonly title: ScenePackText & { readonly key: string };
    /** What it shows a player how to do, one of our keys. */
    readonly about: string;
    /** Null for a hand-written template: it spoils nothing. */
    readonly gate: TemplateGate | null;
    /** The template's pack, under `TEMPLATE_PACK_ID`; built on each call. */
    build(): ScenePack;
}

/** A template that cannot be put in our words (a premise or a name with no key). */
export class TemplateBuildError extends Error {
    override readonly name = 'TemplateBuildError';
}

/** The id every template is built under: a copy gets a fresh one before anyone edits it. */
export const TEMPLATE_PACK_ID = '00000000-0000-4000-8000-00000000000e';

const K = 'story.playerStories.templates';

/** "None of these": a Keeper choice premise's answer for every answer the scene does not ask about. */
export const PREMISE_NONE_KEY = 'story.playerStories.premise.none';

/**
 * Names a Keeper or catalog conversion gives a cast member, as our keys.
 * A name the species already carries ('Zapdos' on Zapdos) needs no row.
 */
export const CAST_NAME_KEYS: Readonly<Record<string, string>> = {
    Chime: `${K}.name.chime`,
    Nib: `${K}.name.nib`,
    // The Chime scene's buyer, by the name the scene gives it.
    ...(BUYER_SHADOW_CAST.name ? { [BUYER_SHADOW_CAST.name]: `${K}.name.peachShadow` } : {}),
    '▯▯▯': `${K}.name.erased`,
};

// ─── the hand-written templates ───

function starterPack(title: string, cast: ScenePackCastMember[], scenes: ScenePackScene[]): ScenePack {
    return {
        format: SCENE_PACK_FORMAT,
        version: SCENE_PACK_VERSION,
        id: TEMPLATE_PACK_ID,
        title: { key: title },
        lang: 'en',
        cast,
        premises: [],
        images: [],
        acts: [{ id: 'act-1', title: { key: title }, scenes }],
        start: { act: 'act-1', scene: scenes[0]!.id },
    };
}

/** Two friends talk: the blank stage, two cast members, lines and faces. */
function twoFriends(): ScenePack {
    const T = `${K}.twoFriends`;
    const say = (who: string, n: number, emotion: string): ScenePackBlock => ({ kind: 'line', who: `cast:${who}`, say: { key: `${T}.${n}` }, emotion });
    return starterPack(
        `${T}.title`,
        [
            { id: 'first', species: 'Bulbasaur', place: { at: 'left' }, present: true },
            { id: 'second', species: 'Squirtle', place: { at: 'right' }, present: true },
        ],
        [
            {
                id: 'talk',
                title: { key: `${T}.title` },
                stage: { blank: true },
                blocks: [
                    say('first', 1, 'Happy'),
                    say('second', 2, 'Surprised'),
                    say('first', 3, 'Joyous'),
                    say('second', 4, 'Sigh'),
                    say('first', 5, 'Inspired'),
                    say('second', 6, 'Happy'),
                ],
            },
        ],
    );
}

/** A memory, narrated: a painting, the narrator, a cut to black and back, a pause. */
function memory(): ScenePack {
    const T = `${K}.memory`;
    const narrate = (n: number): ScenePackBlock => ({ kind: 'line', who: 'narrator', say: { key: `${T}.${n}` } });
    return starterPack(
        `${T}.title`,
        [],
        [
            {
                id: 'memory',
                title: { key: `${T}.title` },
                stage: { backdrop: 'pond-morning' },
                light: 'dawn',
                blocks: [
                    narrate(1),
                    { kind: 'direction', do: 'black', on: true },
                    { kind: 'direction', do: 'pause', ms: 1200 },
                    narrate(2),
                    { kind: 'direction', do: 'black', on: false },
                    narrate(3),
                    { kind: 'line', who: 'partner', say: { key: `${T}.4` }, emotion: 'Happy', thought: true },
                ],
            },
        ],
    );
}

/** A road that forks: a choice whose answers go to different scenes, and a pack flag read at the end. */
function roadForks(): ScenePack {
    const T = `${K}.fork`;
    const line = (who: 'hero' | 'partner' | 'narrator', key: string, emotion?: string): ScenePackBlock => ({
        kind: 'line',
        who,
        say: { key: `${T}.${key}` },
        ...(emotion ? { emotion } : {}),
    });
    const scene = (id: string, blocks: ScenePackBlock[]): ScenePackScene => ({ id, title: { key: `${T}.scene.${id}` }, stage: { blank: true }, blocks });
    return starterPack(`${T}.title`, [], [
        scene('crossroads', [
            line('narrator', 'crossroads.1'),
            line('partner', 'crossroads.2', 'Worried'),
            {
                kind: 'choice',
                id: 'way',
                prompt: { key: `${T}.way` },
                asker: 'partner',
                options: [
                    { id: 'woods', label: { key: `${T}.way-opt.woods` }, replies: [{ kind: 'direction', do: 'set', flag: 'took-woods' }, { kind: 'goto', act: 'act-1', scene: 'woods' }] },
                    { id: 'river', label: { key: `${T}.way-opt.river` }, replies: [{ kind: 'goto', act: 'act-1', scene: 'river' }] },
                ],
            },
        ]),
        scene('woods', [line('narrator', 'woods.1'), line('partner', 'woods.2', 'Surprised'), { kind: 'goto', act: 'act-1', scene: 'home' }]),
        scene('river', [line('narrator', 'river.1'), line('partner', 'river.2', 'Joyous')]),
        scene('home', [
            line('narrator', 'home.1'),
            { kind: 'branch', when: { flag: 'took-woods' }, then: [line('partner', 'home.woods', 'Happy')], otherwise: [line('partner', 'home.river', 'Happy')] },
            { kind: 'end' },
        ]),
    ]);
}

// ─── the Keeper templates ───

/** The answers' keys for a premise's pair, as the pack's yes and no options. */
function yesNoPremise(id: string, words: PremiseWords): ScenePackPremise {
    const keys = PREMISE_ANSWER_KEYS[words.answers];
    return { id, prompt: words.prompt, options: [{ id: 'yes', label: { key: keys.yes } }, { id: 'no', label: { key: keys.no } }], default: 'no' };
}

/** One Keeper premise in our words, keeping its id, its option ids and its default. */
function keyedPremise(premise: ScenePackPremise, fact: KeeperPremiseFact): ScenePackPremise {
    if (fact.kind === 'choice') {
        const source = choicePremiseSource(fact.choice);
        if (!source) throw new TemplateBuildError(`premise ${premise.id}: no scene asks the choice "${fact.choice}", so no key can put it`);
        const labels = new Map(source.options.map(option => [option.id, option.labelKey]));
        return {
            ...premise,
            prompt: { key: source.promptKey },
            options: premise.options.map(option => {
                if (option.id === KEEPER_PREMISE_NONE) return { id: option.id, label: { key: PREMISE_NONE_KEY } };
                const is = fact.answers.find(answer => answer.option === option.id)?.is;
                const label = is === undefined ? undefined : labels.get(is);
                if (!label) throw new TemplateBuildError(`premise ${premise.id}: "${fact.choice}" has no answer "${is ?? option.id}" to label`);
                return { id: option.id, label: { key: label } };
            }),
        };
    }
    const words =
        fact.kind === 'beat'
            ? beatPremiseWords(fact.value)
            : fact.kind === 'cleared'
              ? clearedPremiseWords(fact.value)
              : flagPremiseWords(fact.value);
    if (!words) throw new TemplateBuildError(`premise ${premise.id}: no story guest or quest sets the flag "${fact.value}"`);
    return yesNoPremise(premise.id, words);
}

/** A cast member's name as one of our keys, or none when it is only the species' own. */
function keyedName(member: ScenePackCastMember): ScenePackCastMember {
    const name = member.name;
    if (!name || 'key' in name) return member;
    const { name: _dropped, ...rest } = member;
    if (name.text === member.species) return rest;
    const key = CAST_NAME_KEYS[name.text];
    if (!key) throw new TemplateBuildError(`cast member ${member.id}: no key for the name "${name.text}" (add it to CAST_NAME_KEYS)`);
    return { ...rest, name: { key } };
}

interface KeeperRow {
    readonly id: string;
    readonly name: string;
    readonly spec: KeeperSceneSpec;
    readonly gate: TemplateGate;
}

function keeperTemplate(row: KeeperRow, title: string, about: string): PackTemplate {
    return {
        id: row.id,
        family: 'keeper',
        title: { key: title },
        about,
        gate: row.gate,
        build: () => {
            const keeperSpecies = keeperSpeciesOf(row.name);
            if (!keeperSpecies) throw new TemplateBuildError(`${row.name}: no Keeper species`);
            const { pack, premiseFacts } = keeperSceneToPack({ name: row.name, spec: row.spec, keeperSpecies, packId: TEMPLATE_PACK_ID, title: { key: title } });
            const facts = new Map(premiseFacts.map(fact => [fact.premise, fact]));
            return {
                ...pack,
                cast: pack.cast.map(keyedName),
                premises: pack.premises.map(premise => {
                    const fact = facts.get(premise.id);
                    if (!fact) throw new TemplateBuildError(`${row.name}: premise ${premise.id} has no fact behind it`);
                    return keyedPremise(premise, fact);
                }),
            };
        },
    };
}

// ─── "Lines from the story" ───

/** Each beat the ledger replays, with its built scenes in story order (a scene with nothing left to say is left out). */
function ledgerBeats(): { beat: string; scenes: ScriptScene[] }[] {
    const byBeat = new Map<string, ScriptScene[]>();
    for (const scene of builtCatalogScenes()) {
        const beat = scene.beatId ?? scene.ledgerBeat;
        if (!beat) continue;
        byBeat.set(beat, [...(byBeat.get(beat) ?? []), scene]);
    }
    return [...byBeat].map(([beat, scenes]) => ({ beat, scenes }));
}

/** The scenes of one beat as one pack: one act, a scene each, the cast and premises merged (the same id must mean the same thing). */
function linesPack(beat: string, conversions: readonly CatalogConversion[]): ScenePack {
    const cast = new Map<string, ScenePackCastMember>();
    const premises = new Map<string, ScenePackPremise>();
    const merge = <T extends { id: string }>(into: Map<string, T>, items: readonly T[], what: string): void => {
        for (const item of items) {
            const known = into.get(item.id);
            if (known && JSON.stringify(known) !== JSON.stringify(item)) throw new TemplateBuildError(`lines ${beat}: two scenes mean different things by the ${what} "${item.id}"`);
            into.set(item.id, item);
        }
    };
    for (const conversion of conversions) {
        merge(cast, conversion.cast.map(keyedName), 'cast member');
        merge(premises, conversion.premises, 'premise');
    }
    const scenes = conversions.map(conversion => conversion.scene);
    const title = scenes[0]!.title;
    return {
        format: SCENE_PACK_FORMAT,
        version: SCENE_PACK_VERSION,
        id: TEMPLATE_PACK_ID,
        title,
        lang: 'en',
        cast: [...cast.values()],
        premises: [...premises.values()],
        images: [],
        acts: [{ id: 'act-1', title, scenes }],
        start: { act: 'act-1', scene: scenes[0]!.id },
    };
}

/** The "Lines from the story" templates: one per beat with something to say. */
function linesTemplates(about: string): PackTemplate[] {
    return ledgerBeats().flatMap(({ beat, scenes }) => {
        // Converted once to learn which scenes say anything; the build converts again, so no pack is shared.
        const said = scenes.filter(scene => !catalogSceneToPack(scene).report.empty);
        if (said.length === 0) return [];
        const title = catalogSceneToPack(said[0]!).scene.title as { key: string };
        return [
            {
                id: `lines:${beat}`,
                family: 'lines' as const,
                title,
                about,
                gate: { beat },
                build: () => linesPack(beat, said.map(scene => catalogSceneToPack(scene))),
            },
        ];
    });
}

// ─── the table ───

/** One row of doc 90 §5's table: a template, or (the last row) a family of them. */
export interface TemplateRow {
    readonly id: string;
    readonly family: TemplateFamily;
    readonly title: string;
    readonly about: string;
    readonly templates: () => readonly PackTemplate[];
}

function starterRow(id: string, title: string, about: string, build: () => ScenePack): TemplateRow {
    return { id, family: 'starter', title, about, templates: () => [{ id, family: 'starter', title: { key: title }, about, gate: null, build }] };
}

function keeperRow(row: KeeperRow, key: string): TemplateRow {
    const title = `${K}.${key}.title`;
    const about = `${K}.${key}.about`;
    return { id: row.id, family: 'keeper', title, about, templates: () => [keeperTemplate(row, title, about)] };
}

/** Doc 90 §5's eleven rows, in its order. */
export const TEMPLATE_ROWS: readonly TemplateRow[] = [
    starterRow('two-friends', `${K}.twoFriends.title`, `${K}.twoFriends.about`, twoFriends),
    starterRow('memory', `${K}.memory.title`, `${K}.memory.about`, memory),
    keeperRow({ id: 'three-answers', name: 'ZAPDOS_FIRST', spec: ZAPDOS_FIRST, gate: { cleared: 'mt-thunder' } }, 'threeAnswers'),
    keeperRow({ id: 'bursts-in', name: 'HO_OH_FIRST', spec: HO_OH_FIRST, gate: { beat: 'act2.ho-oh' } }, 'burstsIn'),
    keeperRow({ id: 'gang-smoke', name: 'TEAM_RASCAL_CHASE', spec: TEAM_RASCAL_CHASE, gate: { beat: 'act2.rascal-chase' } }, 'gangSmoke'),
    keeperRow({ id: 'no-fight', name: 'JIRACHI_WISH_CAVE', spec: JIRACHI_WISH_CAVE, gate: { beat: 'act2.jirachi-day-7' } }, 'noFight'),
    keeperRow({ id: 'bell', name: 'CHIME_BELL', spec: CHIME_BELL, gate: { beat: 'act3.chime' } }, 'bell'),
    keeperRow({ id: 'shapes-dark', name: 'CALYREX_FIRST', spec: CALYREX_FIRST, gate: { beat: 'act4.calyrex' } }, 'shapesDark'),
    keeperRow({ id: 'chains-light', name: 'PECHARUNT_FIRST', spec: PECHARUNT_FIRST, gate: { beat: 'act4.pecharunt' } }, 'chainsLight'),
    starterRow('road-forks', `${K}.fork.title`, `${K}.fork.about`, roadForks),
    {
        id: 'lines',
        family: 'lines',
        title: 'story.playerStories.catalog.title',
        about: `${K}.lines.about`,
        templates: () => linesTemplates(`${K}.lines.about`),
    },
];

let allTemplates: readonly PackTemplate[] | null = null;

/** Every template, the rows' order, "Lines from the story" in story order; worked out once. */
export function packTemplates(): readonly PackTemplate[] {
    allTemplates ??= TEMPLATE_ROWS.flatMap(row => row.templates());
    return allTemplates;
}

/** What the gate reads of the save: its beats, the beats it witnessed, and its clears. */
export type TemplateSeen = Pick<LedgerMemory, 'beats' | 'witnessed' | 'cleared'>;

/** Whether the shelf offers `template` to a save that remembers `seen`: a beat seen as the ledger sees it, or a dungeon cleared. */
export function templateOffered(template: PackTemplate, seen: TemplateSeen): boolean {
    const gate = template.gate;
    if (!gate) return true;
    if ('beat' in gate) return hasSeenBeat(gate.beat, seen);
    return seen.cleared.has(gate.cleared);
}

/** The templates the shelf offers this save, in the table's order. */
export function offeredTemplates(seen: TemplateSeen): PackTemplate[] {
    return packTemplates().filter(template => templateOffered(template, seen));
}

/** The template's pack under the player's own new id: what the editor opens. */
export function templateCopy(template: PackTemplate, id: string): ScenePack {
    return { ...template.build(), id };
}
