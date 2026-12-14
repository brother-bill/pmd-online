/**
 * `/wiki/story-script/` (#5818, owner 2026-12-06): every line of PMD Online's
 * story, in English, Spanish and Japanese, by act and scene, with notes on
 * each character's voice and a Suggest edit button on every line.
 *
 * Pages:
 * - `/wiki/story-script/`: what this is, how to suggest an edit, the house
 *   rules for a line (placeholders, marks, line breaks), every character's
 *   voice (`voice-notes.json` beside this file), and the parts below.
 * - `/wiki/story-script/<section>/`: one per section of the story browser's
 *   catalog (`features/town/lib/story-script/story-script-catalog.ts`), every
 *   built scene in story order, each row as the catalog lists it: who says
 *   which line, the choices and their answers, the lines only some saves
 *   hear, and the stage directions between them.
 * - `/wiki/story-script/acts/`: what each released act calls itself (the
 *   campaign registry's name, blurb and act-complete card) and the story's
 *   nudges.
 *
 * The catalog reaches Phaser and Angular through the scene files it reads,
 * so plain Node cannot load it: the page reads `script.snapshot.json`, which
 * `story-script-site-snapshot.spec.ts` (beside the catalog) holds equal to it.
 * The snapshot carries keys, never text. Every sentence is read from the
 * packs (`public/i18n/<lang>.json`) at build time, verbatim, holes and marks
 * included, because that exact string is what a suggestion replaces: the
 * Suggest edit script sends it back as `current`, and api-time refuses one
 * that is no longer what the game's `main` holds.
 *
 * A translation is flagged when it was written against older English
 * (`i18n/translation-state.json`, by `translation-state`'s own rules in
 * @singularity/pmd-contracts), so a translator can see which lines to read
 * first.
 *
 * Suggest edit is `suggest-edit.ts`, the page's module script
 * (`SitePage.script`): without it every button stays hidden and the page
 * says why.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

import { flattenPack, keyState, parseTranslationState, type FlatPack, type TranslationState } from '@singularity/pmd-contracts';
import type { StoryCampaign } from '../../../../src/app/features/story/lib/campaign.ts';
import { playableStoryCampaigns } from '../../../../src/app/features/story/lib/campaign-registry.ts';
import '../../../../src/app/features/story/lib/campaigns/index.ts';
import { GAME_LANGUAGE_NAMES, GAME_LANGUAGES, type GameLanguage } from '../../../../src/app/shared/config/language.config.ts';
import { LIMITS } from '../../core/check.ts';
import { articleNode } from '../../core/head.ts';
import { html, type Html } from '../../core/html.ts';
import type { SitePage } from '../../core/page.ts';

export const SCRIPT_PATH = '/wiki/story-script/';
export const PARENT_PATH = '/wiki/contents/';
/** The acts page's segment: no catalog section may take it (page.spec.ts). */
export const ACTS_SEGMENT = 'acts';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
export const SNAPSHOT_FILE = here('./script.snapshot.json');
export const VOICE_NOTES_FILE = here('./voice-notes.json');
export const SUGGEST_SCRIPT = here('./suggest-edit.ts');
const PACK_FILE = (lang: GameLanguage) => here(`../../../../public/i18n/${lang}.json`);
const STATE_FILE = here('../../../../i18n/translation-state.json');

// ─── the data ───

export type SnapshotRow =
    | {
          kind: 'line';
          depth: number;
          speaker: string;
          key: string;
          voice?: string;
          bubble?: true;
          thought?: true;
          /** Said in unison by these (a chorus: one box, every face in a row), each named as a lone line names them. */
          chorus?: string[];
      }
    | { kind: 'prompt'; depth: number; speaker: string; key: string }
    | { kind: 'option'; depth: number; key: string }
    | { kind: 'condition'; depth: number; text: string }
    | { kind: 'direction'; depth: number; text: string };

export interface SnapshotScene {
    id: string;
    title: string;
    where: string;
    rows: SnapshotRow[];
}

export interface SnapshotSection {
    id: string;
    title: string;
    scenes: SnapshotScene[];
}

export interface VoiceNote {
    id: string;
    name: string;
    speakers: string[];
    role: string;
    voice: string;
    habit: string;
    sound?: string;
}

export function readSnapshot(): SnapshotSection[] {
    return (JSON.parse(readFileSync(SNAPSHOT_FILE, 'utf8')) as { sections: SnapshotSection[] }).sections;
}

export function readVoiceNotes(): VoiceNote[] {
    return (JSON.parse(readFileSync(VOICE_NOTES_FILE, 'utf8')) as { notes: VoiceNote[] }).notes;
}

/** Each language's pack, flat (`story.act1.intro.1` → text). */
export type Packs = Readonly<Record<GameLanguage, FlatPack>>;

export function readPacks(): Packs {
    return Object.fromEntries(GAME_LANGUAGES.map(lang => [lang, flattenPack(JSON.parse(readFileSync(PACK_FILE(lang), 'utf8')))])) as unknown as Packs;
}

export function readTranslationState(): TranslationState {
    return parseTranslationState(readFileSync(STATE_FILE, 'utf8'));
}

/** One language's text of a line: null where it has none; `stale` when it was written against older English. */
export interface LineText {
    lang: GameLanguage;
    text: string | null;
    stale: boolean;
}

/** `key` → each language's text, with the stale flags already worked out. */
export type LineTexts = ReadonlyMap<string, readonly LineText[]>;

/** Every key's texts in the three languages. */
export async function lineTexts(keys: Iterable<string>, packs: Packs, state: TranslationState): Promise<LineTexts> {
    const out = new Map<string, LineText[]>();
    for (const key of new Set(keys)) {
        const en = packs.en[key];
        if (en === undefined) throw new Error(`the story script names ${key}, which en.json does not have`);
        const texts: LineText[] = [];
        for (const lang of GAME_LANGUAGES) {
            const text = packs[lang][key];
            const slot = lang === 'en' ? -1 : state.locales.indexOf(lang);
            const record = slot < 0 ? undefined : state.keys[key]?.[slot];
            const stale = lang !== 'en' && (await keyState(en, text, record)) === 'stale';
            texts.push({ lang, text: text ?? null, stale });
        }
        out.set(key, texts);
    }
    return out;
}

// ─── the acts page's rows ───

/** What a campaign's own key is, by its tail. */
function campaignLabel(tail: string): string {
    if (tail === 'name') return 'Name';
    if (tail === 'blurb') return 'Summary';
    if (tail === 'card.title') return 'End card';
    if (tail.startsWith('card.moment.')) return 'End card, what happened';
    if (tail.startsWith('card.next')) return 'End card, what comes next';
    return 'Act text';
}

/**
 * The acts page as scenes: each released campaign's own keys in pack order
 * (`story.campaign.<id>.*`), then the nudges (`story.campaign.nudge.*`).
 * An unreleased campaign is never listed.
 */
export function actScenes(packs: Packs, campaigns: readonly StoryCampaign[] = playableStoryCampaigns({ preview: false })): SnapshotScene[] {
    const under = (prefix: string) => Object.keys(packs.en).filter(key => key.startsWith(prefix));
    const scenes: SnapshotScene[] = campaigns.map(campaign => {
        const prefix = `story.campaign.${campaign.id}.`;
        return {
            id: `campaign-${campaign.id}`,
            title: packs.en[campaign.nameKey] ?? campaign.id,
            where: 'The Story menu, and the card that closes the act.',
            rows: under(prefix).map(key => ({ kind: 'line', depth: 0, speaker: campaignLabel(key.slice(prefix.length)), key })),
        };
    });
    const nudges = under('story.campaign.nudge.');
    if (nudges.length > 0) {
        scenes.push({
            id: 'campaign-nudges',
            title: 'Nudges',
            where: 'The line the town shows when the story is waiting on you somewhere.',
            rows: nudges.map(key => ({ kind: 'line', depth: 0, speaker: 'Nudge', key })),
        });
    }
    return scenes;
}

// ─── words ───

/** The speaker as a contributor reads it. */
export function speakerName(row: { speaker: string; voice?: string }, packs: Packs): string {
    if (row.voice) return packs.en[row.voice] ?? row.speaker;
    if (row.speaker === 'hero') return 'You';
    if (row.speaker === 'partner') return 'Partner';
    if (row.speaker === 'narrator') return 'Narrator';
    return row.speaker;
}

/** A source file, an all-caps id, a camelCase or snake_case name, a BALANCE path, a component: the catalog's notes to its developers. */
const CODE_REF = /^(?:[\w./-]+\.tsx?|[A-Z][A-Z0-9_]+|[a-z]+[A-Z][\w.]*|[a-z]+(?:_[a-z0-9]+)+|BALANCE\.[\w.]+|[A-Z]\w*Component)$/;

/**
 * The catalog's English notes (where a scene plays, a stage direction, a
 * condition) as a contributor reads them: a quest named by its title key
 * gets its title, and a parenthesis that only names code is dropped.
 */
export function tidy(text: string, packs: Packs): string {
    return text
        .replace(/"(story\.[\w.-]+)"/g, (whole, key: string) => (packs.en[key] ? `"${packs.en[key]}"` : whole))
        .replace(/\s*\(([^()]*)\)/g, (whole, inner: string) => (CODE_REF.test(inner.trim()) ? '' : whole))
        .replace(/\s+([.,;:])/g, '$1');
}

/** A stage direction that is only staging for the developers (a prop, a sound cue): not a story beat. */
export function isStagingNote(text: string): boolean {
    return /^(?:Prop|Sound):/.test(text);
}

/** The first candidate within a range, else the first one cut at a word to fit. */
function within(candidates: readonly string[], { min, max }: { min: number; max: number }): string {
    const fit = candidates.find(text => text.length >= min && text.length <= max);
    if (fit) return fit;
    const cut = candidates[0].slice(0, max - 1);
    return `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

// ─── rendering ───

/** The page's one dialog, which `suggest-edit.ts` fills and opens. Hidden until then. */
function suggestDialog(): Html {
    return html`<dialog class="story-script-dialog" id="suggest-edit" aria-labelledby="suggest-edit-title" data-suggest-dialog>
<form>
<h2 id="suggest-edit-title">Suggest an edit</h2>
<p><span data-suggest-speaker></span> · <code data-suggest-key></code></p>
<p><label for="suggest-locale">Language</label>
<select id="suggest-locale" name="locale">
${GAME_LANGUAGES.map(lang => html`<option value="${lang}">${GAME_LANGUAGE_NAMES[lang]}</option>
`)}</select></p>
<p>The line now:</p>
<blockquote class="story-script-current" data-suggest-current></blockquote>
<p><label for="suggest-text">Your wording</label>
<textarea id="suggest-text" name="text" rows="5" maxlength="4000"></textarea></p>
<p><label for="suggest-note">A note for the reviewer (optional)</label>
<textarea id="suggest-note" name="note" rows="2" maxlength="500"></textarea></p>
<p class="story-script-status" role="status" data-suggest-status></p>
<p class="story-script-actions"><button class="site-button" type="submit">Send suggestion</button>
<button class="site-button site-button-quiet" type="button" data-suggest-cancel>Close</button></p>
</form>
</dialog>
`;
}

/** The sentence that stands in for the buttons until the script runs, and for good without it. */
const NO_SCRIPT = html`<p class="site-in-short" data-suggest-off>Suggest edit needs JavaScript. Without it, this page is still the whole script to read.</p>
`;

interface RenderContext {
    packs: Packs;
    texts: LineTexts;
    notes: ReadonlyMap<string, VoiceNote>;
}

/** Each line's row number on its page, for the ids its button points at. */
let rowCounter = 0;

function textBlock(row: { key: string }, id: string, ctx: RenderContext): Html {
    const texts = ctx.texts.get(row.key)!;
    return html`<div class="story-script-texts">
${texts.map(
    t => html`<p class="story-script-text"><span class="story-script-lang">${GAME_LANGUAGE_NAMES[t.lang]}</span> ${
        t.text === null
            ? html`<span class="story-script-missing" lang="en" data-text data-locale="${t.lang}" data-missing>Not translated yet</span>`
            : html`<span lang="${t.lang}" id="${id}-${t.lang}" data-text data-locale="${t.lang}">${t.text}</span>`
    }${t.stale ? html` <span class="story-script-stale">(written for older English)</span>` : null}</p>
`,
)}</div>
`;
}

function speakerLabel(row: { speaker: string; voice?: string }, ctx: RenderContext): Html {
    const name = speakerName(row, ctx.packs);
    const note = ctx.notes.get(row.speaker);
    return note
        ? html`<a class="story-script-speaker" href="${SCRIPT_PATH}#voice-${note.id}" data-speaker>${name}</a>`
        : html`<span class="story-script-speaker" data-speaker>${name}</span>`;
}

function renderRow(row: SnapshotRow, ctx: RenderContext): Html | null {
    const depth = html` style="--depth: ${row.depth}"`;
    if (row.kind === 'direction') {
        if (isStagingNote(row.text)) return null;
        return html`<li class="story-script-direction"${depth}><i>${tidy(row.text, ctx.packs)}</i></li>
`;
    }
    if (row.kind === 'condition') {
        return html`<li class="story-script-condition"${depth}><strong>${tidy(row.text, ctx.packs)}:</strong></li>
`;
    }
    const id = `l${++rowCounter}`;
    const who =
        row.kind === 'option'
            ? html`<span class="story-script-speaker" data-speaker>Answer</span>`
            : speakerLabel(row, ctx);
    const how = [
        row.kind === 'prompt' ? 'asks' : null,
        row.kind === 'line' && row.thought ? 'thinking' : null,
        row.kind === 'line' && row.bubble ? 'speech bubble' : null,
        row.kind === 'line' && row.chorus ? `together: ${row.chorus.map(speaker => speakerName({ speaker }, ctx.packs)).join(', ')}` : null,
    ].filter(Boolean);
    return html`<li class="story-script-line"${depth} data-line="${row.key}">
<p class="story-script-who">${who}${how.length ? html` <span class="story-script-how">(${how.join(', ')})</span>` : null} <code>${row.key}</code></p>
${textBlock(row, id, ctx)}<button class="site-button site-button-quiet" type="button" aria-describedby="${id}-en" data-suggest hidden>Suggest edit</button>
</li>
`;
}

function renderScene(scene: SnapshotScene, ctx: RenderContext): Html {
    return html`<section aria-labelledby="scene-${scene.id}">
<h2 id="scene-${scene.id}">${scene.title}</h2>
<p class="story-script-where">${tidy(scene.where, ctx.packs)}</p>
<ol class="story-script-rows">
${scene.rows.map(row => renderRow(row, ctx))}</ol>
</section>
`;
}

/** A section page's body: where it sits, its scenes, then each scene. */
export function sectionBody(title: string, scenes: readonly SnapshotScene[], ctx: RenderContext): Html {
    rowCounter = 0;
    return html`<p class="site-lede">Every line of ${title}, in story order, in English, Spanish and Japanese. Who says each one links to how they talk: keep that voice in anything you suggest.</p>
<p>Back to <a href="${SCRIPT_PATH}">the story script</a>, with <a href="${SCRIPT_PATH}#how">how to suggest an edit</a>, <a href="${SCRIPT_PATH}#rules">the rules for a line</a> and <a href="${SCRIPT_PATH}#voices">every character's voice</a>.</p>
${NO_SCRIPT}<nav aria-labelledby="scenes">
<h2 id="scenes">Scenes</h2>
<ol>
${scenes.map(scene => html`<li><a href="#scene-${scene.id}">${scene.title}</a></li>
`)}</ol>
</nav>
${scenes.map(scene => renderScene(scene, ctx))}${suggestDialog()}`;
}

/** Lines (and prompts and answers) a scene list carries. */
function lineCount(scenes: readonly SnapshotScene[]): number {
    return scenes.reduce((sum, scene) => sum + scene.rows.filter(row => 'key' in row).length, 0);
}

export interface PartEntry {
    path: string;
    title: string;
    scenes: number;
    lines: number;
}

/** The index page's body. */
export function indexBody(parts: readonly PartEntry[], notes: readonly VoiceNote[]): Html {
    return html`<p class="site-lede">Every line PMD Online’s story says, in the order you hear it, in all three languages the game speaks. Spot a clumsy line, a typo or a better translation? Suggest an edit. The owner reads every suggestion, and the ones that land go into the game.</p>
<p><strong>Spoilers: this is the whole story, ending included.</strong> If you have not played it yet, <a href="/wiki/story/">the story page</a> tells you what it is about without giving it away.</p>
<section aria-labelledby="how">
<h2 id="how">How to suggest an edit</h2>
<ol>
<li>Sign in to <a href="/">PMD Online</a> in this browser (Settings, Account). A suggestion is always someone’s, so it needs an account.</li>
<li>Find the line in the parts below and press <strong>Suggest edit</strong> under it. Pick the language you are correcting, write your wording, and add a note for the reviewer if it helps (“Alakazam speaks in haiku: this was 5-8-5”).</li>
<li>Send it. It waits in a queue until the owner reviews it. Sending another suggestion for the same line and language replaces the one waiting, and up to 200 can wait at once.</li>
</ol>
<p>Each line shows its key (<code>story.act1.intro.find.1</code>), which names it in the game’s text files. A translation marked “written for older English” was translated before its English line last changed, so it is the first to check.</p>
${NO_SCRIPT}</section>
<section aria-labelledby="rules">
<h2 id="rules">The rules for a line</h2>
<ul>
<li><strong>Short, silly and witty, never wordy.</strong> One idea per line. Two sentences is long.</li>
<li><strong>Keep the placeholders as they are.</strong> <code>{{partner}}</code> and <code>{{player}}</code> are the names the player chose, <code>{{species}}</code> is a guardian’s species, and the others (<code>{{nib}}</code>, <code>{{rank}}</code>, <code>{{money}}</code>…) are filled in by the game. Move them within the line if the language needs it, but never translate or drop them.</li>
<li><strong>Keep the marks.</strong> <code>[item]…[/item]</code> is an item the line hands over, <code>[key]…[/key]</code> a term of the plot where the story first names it, and <code>[buyer]…[/buyer]</code> the buyer. A line keeps the same marks in every language.</li>
<li><strong>A line break is part of the line.</strong> It shows as a new line here and in the game’s text box. Alakazam’s three-line haiku depend on them.</li>
<li><strong>No em dashes</strong>, in any language. Use a colon, a comma or a new sentence.</li>
<li><strong>Lines in parentheses</strong> are thoughts or stage directions said in the box, not speech.</li>
<li><strong>Keep the voice.</strong> Every character has one habit of speech, and no two share one. Read the speaker’s note below before you change how they talk.</li>
</ul>
</section>
<section aria-labelledby="voices">
<h2 id="voices">Every character’s voice</h2>
<p>Who talks how, from the game’s own notes for its writers. A sound in the last column is written into a line once or twice a scene, never every line.</p>
<table>
<thead><tr><th scope="col">Who</th><th scope="col">Voice</th><th scope="col">Habit</th><th scope="col">Sound</th></tr></thead>
<tbody>
${notes.map(note => html`<tr id="voice-${note.id}"><th scope="row">${note.name}<br><span class="story-script-role">${note.role}</span></th><td>${note.voice}</td><td>${note.habit}</td><td>${note.sound ?? ''}</td></tr>
`)}</tbody>
</table>
</section>
<section aria-labelledby="parts">
<h2 id="parts">The script, part by part</h2>
<ol>
${parts.map(part => html`<li><a href="${part.path}">${part.title}</a>: ${part.scenes} ${part.scenes === 1 ? 'scene' : 'scenes'}, ${part.lines} lines</li>
`)}</ol>
</section>
`;
}

/** A section page's title, description and h1, kept inside the site's lengths. */
export function sectionTexts(title: string): { title: string; description: string; h1: string } {
    return {
        title: within([`Story script: ${title}`, `${title}: script`], LIMITS.title),
        description: within(
            [
                `Every line of "${title}" in PMD Online's story, in English, Spanish and Japanese, with who says it. Suggest a better wording for any line.`,
                `Every line of "${title}" in PMD Online's story, in English, Spanish and Japanese. Suggest a better wording.`,
                `One part of PMD Online's story script, every line in English, Spanish and Japanese, with who says it. Suggest a better wording.`,
            ],
            LIMITS.description,
        ),
        h1: `Story script: ${title}`,
    };
}

export async function pages(): Promise<SitePage[]> {
    const sections = readSnapshot();
    const notes = readVoiceNotes();
    const packs = readPacks();
    const acts = actScenes(packs);
    const parts = [
        ...sections.map(section => ({ segment: section.id, title: section.title, scenes: section.scenes })),
        { segment: ACTS_SEGMENT, title: 'The acts and the nudges', scenes: acts },
    ].filter(part => part.scenes.length > 0);
    const keys = parts.flatMap(part => part.scenes.flatMap(scene => scene.rows.flatMap(row => ('key' in row ? [row.key] : []))));
    const ctx: RenderContext = {
        packs,
        texts: await lineTexts(keys, packs, readTranslationState()),
        notes: new Map(notes.flatMap(note => note.speakers.map(speaker => [speaker, note] as const))),
    };

    const partEntries: PartEntry[] = parts.map(part => ({
        path: `${SCRIPT_PATH}${part.segment}/`,
        title: part.title,
        scenes: part.scenes.length,
        lines: lineCount(part.scenes),
    }));
    const index: SitePage = {
        path: SCRIPT_PATH,
        title: 'PMD Online story script: every line, open to edits',
        description:
            "Every line of PMD Online's story in English, Spanish and Japanese, by act and scene, with each character's voice. Suggest a better wording for any line.",
        h1: 'The story script',
        parent: PARENT_PATH,
        hub: { label: 'The story script', order: 0 },
        ogType: 'article',
        body: () => indexBody(partEntries, notes),
        jsonLd: site => [articleNode(index, site.origin)],
    };
    const sectionPages = parts.map((part, i): SitePage => {
        const page: SitePage = {
            path: partEntries[i].path,
            ...sectionTexts(part.title),
            parent: SCRIPT_PATH,
            ogType: 'article',
            body: () => sectionBody(part.title, part.scenes, ctx),
            jsonLd: site => [articleNode(page, site.origin)],
            script: SUGGEST_SCRIPT,
        };
        return page;
    });
    return [index, ...sectionPages];
}
