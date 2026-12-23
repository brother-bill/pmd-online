/**
 * Sprite variant audit (#7224, owner 2026-12-19): every name in
 * SpriteCollab's tracker, sorted into the rule classes of
 * `src/testing/sprite-form-classes.ts`, with what the game does with each
 * class. Writes `docs/audit/sprite-variants.md`.
 *
 *   pnpm run audit:sprite-variants                     print the summary
 *   pnpm run audit:sprite-variants -- --write          write the report
 *   pnpm run audit:sprite-variants -- --check          fail when the report is stale
 *   pnpm run audit:sprite-variants -- --refresh [sha]  re-read the tracker into the fixture
 *
 * The tracker is 10 MB, so the report reads a trimmed copy committed beside
 * the sprite-sets fixture (`src/testing/fixtures/spritecollab-forms.json`:
 * each form's name, its sprite and portrait phases and its coats). The
 * tracker is SpriteCollab's MASTER, not the commit the CDN was built from,
 * so the report also lists what SpriteCollab has that the CDN does not carry
 * yet (Magearna's `Original_Mega`). `--refresh` re-reads master (or the
 * commit given) over the network; `--write` and `--check` never touch it.
 * What the CDN carries is the sprite-sets fixture (`pnpm run emit:sprite-sets`).
 *
 * The `forme` class is the dex matcher every SpriteCollab reader shares
 * (`formFor`, scripts/lib/spritecollab-tracker.ts), so the report and the
 * game agree on which form a forme is.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ALIASES, allFormes, fetchTracker, normalize, variantFor } from './lib/spritecollab-tracker.ts';
import type { Tracker, TrackerNode } from './lib/spritecollab-tracker.ts';
import { classifyForm, FORM_RULES, recolorKind, formWords } from '../src/testing/sprite-form-classes.ts';
import type { FormClass } from '../src/testing/sprite-form-classes.ts';
import { altcolorLooksFrom } from '../src/testing/sprite-sets.ts';
import type { SpriteSets } from '../src/testing/sprite-sets.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
export const AUDIT_DOC_PATH = 'docs/audit/sprite-variants.md';
const FIXTURE = 'src/testing/fixtures/spritecollab-forms.json';
const SPRITE_SETS = 'src/testing/fixtures/sprite-sets.json';

/** One form in the trimmed tracker. */
interface FormEntry {
    /** SpriteCollab's form name. */
    n: string;
    /** Sprite phase: 0 incomplete, 1 exists, 2 full. */
    s: number;
    /** Portrait phase. */
    p: number;
    /** The coat names under it ('Shiny', 'Female'), sorted, when it has any. */
    c?: string[];
}

/** The trimmed tracker the report reads. */
export interface SpritecollabForms {
    source: string;
    commit: string;
    /** The commit's date (ISO). */
    date: string;
    /** By dex id: the species' name and its forms by number ('0000' omitted). */
    species: Record<string, { name: string; forms: Record<string, FormEntry> }>;
}

// ── Refresh ─────────────────────────────────────────────────────────────

/** Every coat name below a form node. */
function coatNames(node: TrackerNode): string[] {
    const names = new Set<string>();
    const walk = (n: TrackerNode) => {
        for (const sub of Object.values(n.subgroups ?? {})) {
            if (sub.name) names.add(sub.name);
            walk(sub);
        }
    };
    walk(node);
    return [...names].sort();
}

/** The trimmed copy of `tracker`. */
export function trimTracker(tracker: Tracker, commit: string, date: string): SpritecollabForms {
    const species: SpritecollabForms['species'] = {};
    for (const [dex, node] of Object.entries(tracker).sort(([a], [b]) => a.localeCompare(b))) {
        const forms: Record<string, FormEntry> = {};
        // The base form's own coats ('0000' → 'Shiny', 'Female') are names in the tracker too.
        for (const [id, form] of Object.entries(node.subgroups ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
            const coats = coatNames(form);
            forms[id] = {
                n: form.name ?? '',
                s: form.sprite_complete ?? 0,
                p: form.portrait_complete ?? 0,
                ...(coats.length > 0 ? { c: coats } : {}),
            };
        }
        species[dex] = { name: node.name, forms };
    }
    return { source: 'https://github.com/PMDCollab/SpriteCollab/blob/<commit>/tracker.json', commit, date, species };
}

/** The fixture's text: one line per species, like sprite-sets.json, so a refresh diffs by species. */
export function serializeForms(forms: SpritecollabForms): string {
    const species = Object.entries(forms.species).map(
        ([dex, entry]) => `        ${JSON.stringify(dex)}: ${JSON.stringify(entry)}`,
    );
    return [
        '{',
        `    "source": ${JSON.stringify(forms.source)},`,
        `    "commit": ${JSON.stringify(forms.commit)},`,
        `    "date": ${JSON.stringify(forms.date)},`,
        '    "species": {',
        species.join(',\n'),
        '    }',
        '}',
        '',
    ].join('\n');
}

async function refresh(sha: string | undefined): Promise<void> {
    const ref = sha ?? 'master';
    const res = await fetch(`https://api.github.com/repos/PMDCollab/SpriteCollab/commits/${ref}`);
    if (!res.ok) throw new Error(`${res.status}: SpriteCollab commit ${ref}`);
    const head = (await res.json()) as { sha: string; commit: { committer: { date: string } } };
    const tracker = await fetchTracker(head.sha);
    const trimmed = trimTracker(tracker, head.sha, head.commit.committer.date);
    writeFileSync(join(APP, FIXTURE), serializeForms(trimmed));
    console.info(`${FIXTURE}: ${Object.keys(trimmed.species).length} species at ${head.sha}`);
}

// ── Classify ────────────────────────────────────────────────────────────

/** One form of one species, classified. */
export interface ClassifiedForm {
    dex: string;
    species: string;
    form: string;
    name: string;
    cls: FormClass;
    sprite: number;
    portrait: number;
    coats: string[];
    /** Manifest keys the CDN carries under this form ('0001', '0001/0001'). */
    cdn: string[];
}

/** The tracker node `formFor` reads, rebuilt from the trimmed copy. */
function nodeOf(entry: SpritecollabForms['species'][string]): TrackerNode {
    return {
        name: entry.name,
        subgroups: Object.fromEntries(Object.entries(entry.forms).map(([id, f]) => [id, { name: f.n }])),
    };
}

/**
 * Every `<dex>/<form>` some @pkmn forme is drawn with (`variantFor`), and
 * every other one whose name extends a forme's name or alias (`extended`).
 */
function formeForms(forms: SpritecollabForms): { drawn: Set<string>; extended: Set<string> } {
    const tracker: Tracker = Object.fromEntries(
        Object.entries(forms.species).map(([dex, entry]) => [dex, nodeOf(entry)]),
    );
    const drawn = new Set<string>();
    const extended = new Set<string>();
    for (const forme of allFormes()) {
        const dex = String(forme.num).padStart(4, '0');
        const variant = variantFor(tracker, forme);
        if (variant && !variant.includes('/')) drawn.add(`${dex}/${variant}`);
        const names = [forme.forme, ...(ALIASES[forme.forme] ?? [])].map(normalize);
        for (const [id, form] of Object.entries(forms.species[dex]?.forms ?? {})) {
            if (id !== '0000' && names.some(name => normalize(form.n).startsWith(name))) extended.add(`${dex}/${id}`);
        }
    }
    return { drawn, extended };
}

export function classifyAll(forms: SpritecollabForms, sets: SpriteSets): ClassifiedForm[] {
    const formes = formeForms(forms);
    const rows: ClassifiedForm[] = [];
    for (const [dex, entry] of Object.entries(forms.species)) {
        const cdnKeys = Object.keys(sets.sprites[dex]?.variants ?? {});
        for (const [form, f] of Object.entries(entry.forms)) {
            if (form === '0000') continue;
            rows.push({
                dex,
                species: entry.name,
                form,
                name: f.n,
                cls: classifyForm(f.n, {
                    dex,
                    isForme: formes.drawn.has(`${dex}/${form}`),
                    extendsForme: formes.extended.has(`${dex}/${form}`),
                }),
                sprite: f.s,
                portrait: f.p,
                coats: f.c ?? [],
                cdn: cdnKeys.filter(key => key.split('/')[0] === form).sort(),
            });
        }
    }
    return rows;
}

/** Every coat name in the tracker (below a form, the base form's included). */
function allCoatNames(forms: SpritecollabForms): Set<string> {
    const names = new Set<string>();
    for (const entry of Object.values(forms.species)) {
        for (const f of Object.values(entry.forms)) for (const c of f.c ?? []) names.add(c);
    }
    return names;
}

// ── Report ──────────────────────────────────────────────────────────────

const PHASE = ['incomplete', 'exists', 'full'];
const md = (text: string) => text.replace(/\|/g, '\\|');
const at = (row: ClassifiedForm) => `${row.dex}/${row.form} ${row.species}`;

/** The CDN column: which coats of a form the game can draw today. */
function cdnCell(row: ClassifiedForm): string {
    if (row.cdn.length === 0) return 'not on the CDN';
    const plain = row.cdn.includes(row.form);
    const shiny = row.cdn.includes(`${row.form}/0001`);
    return [plain ? 'plain' : '', shiny ? 'shiny' : ''].filter(Boolean).join(' + ') || 'gendered only';
}

/** Group rows by name, in name order. */
function byName(rows: readonly ClassifiedForm[]): [string, ClassifiedForm[]][] {
    const map = new Map<string, ClassifiedForm[]>();
    for (const row of rows) map.set(row.name, [...(map.get(row.name) ?? []), row]);
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function renderReport(forms: SpritecollabForms, sets: SpriteSets): string {
    const rows = classifyAll(forms, sets);
    const coats = [...allCoatNames(forms)].sort();
    const formNames = new Set(rows.map(row => row.name));
    const allNames = new Set([...formNames, ...coats]);
    const classOfName = new Map<string, Set<FormClass>>();
    for (const row of rows) classOfName.set(row.name, new Set([...(classOfName.get(row.name) ?? []), row.cls]));
    for (const coat of coats) if (!formNames.has(coat)) classOfName.set(coat, new Set(['coat']));
    const looksOnCdn = altcolorLooksFrom(sets);
    const lookRows = rows.filter(row => row.cls === 'look');
    const offered = lookRows.filter(row => looksOnCdn[Number(row.dex)]?.some(look => look.form === row.form));
    // Looks the CDN offers that the tracker no longer calls a look: SpriteCollab
    // renamed or renumbered the form after the commit the CDN was built from.
    const drifted = Object.entries(looksOnCdn).flatMap(([dex, looks]) =>
        looks
            .filter(look => !offered.some(row => Number(row.dex) === Number(dex) && row.form === look.form))
            .map(look => {
                const id = String(dex).padStart(4, '0');
                const upstream = rows.find(row => row.dex === id && row.form === look.form);
                return { id, form: look.form, cdnName: sets.sprites[id]?.variants[look.form] ?? '', upstream };
            }),
    );
    const offeredCount = Object.values(looksOnCdn).reduce((sum, looks) => sum + looks.length, 0);
    const unclassified = byName(rows.filter(row => row.cls === 'unclassified'));

    const out: string[] = [];
    out.push('# SpriteCollab form names and the rules the game draws them by', '');
    out.push(
        '<!-- GENERATED by scripts/audit-sprite-variants.ts (pnpm run audit:sprite-variants -- --write). Do not hand-edit:',
    );
    out.push('     `--check` fails when this file is stale. -->', '');
    out.push(
        `Every name in SpriteCollab's \`tracker.json\`, sorted into the rule classes of \`src/testing/sprite-form-classes.ts\` ` +
            `(#7224, owner 2026-12-19: "we approved alt colors, but why not original colors too?"). The tracker is ` +
            `SpriteCollab's master at \`${forms.commit}\` (${forms.date.slice(0, 10)}), trimmed into \`${FIXTURE}\` by ` +
            '`--refresh`. What the game can draw today is what the CDN carries: the sprite-sets fixture ' +
            '(`pnpm run emit:sprite-sets`), the "CDN" column below.',
        '',
    );
    out.push(
        'A rule class says what the game does with a form, read off its words, since SpriteCollab flags none of them. ' +
            'The looks offered at Chansey are exactly the forms of class `look` that the CDN carries ' +
            '(`altcolor-looks.generated.ts`), so a recolor word added to `RECOLOR_WORDS` is a look on the next ' +
            '`pnpm run generate:altcolor-looks`.',
        '',
    );

    out.push('## Summary', '');
    out.push(
        `- **${allNames.size}** distinct names: **${formNames.size}** form names over **${rows.length}** forms of ` +
            `**${Object.keys(forms.species).length}** dex ids, and **${coats.filter(c => !formNames.has(c)).length}** coat names (${coats.map(c => `\`${c}\``).join(', ')}).`,
    );
    out.push(
        `- Looks: **${lookRows.length}** forms of class \`look\` upstream, **${offered.length}** of them on the CDN; ` +
            `**${offeredCount}** offered at Chansey (\`altcolor-looks.generated.ts\`), **${drifted.length}** of which the tracker ` +
            'no longer calls a look (below, "The CDN and the tracker disagree").',
    );
    out.push(`- Unclassified: **${unclassified.length}** names (below, "Needs a decision").`, '');

    out.push('## Rule classes', '');
    out.push('Tried in this order; the first that takes a name wins.', '');
    out.push('| Class | Names | Forms | On the CDN | What the game does |', '|---|---|---|---|---|');
    for (const rule of FORM_RULES) {
        const inClass = rows.filter(row => row.cls === rule.id);
        const names =
            rule.id === 'coat'
                ? coats.length
                : new Set(inClass.map(row => row.name)).size;
        const forms = rule.id === 'coat' ? '—' : String(inClass.length);
        const cdn = rule.id === 'coat' ? '—' : String(inClass.filter(row => row.cdn.length > 0).length);
        out.push(`| \`${rule.id}\` | ${names} | ${forms} | ${cdn} | ${md(rule.treatment)} |`);
    }
    out.push('');

    out.push('## Composition', '');
    out.push(
        'How a look combines with the other things a sprite can ask for (`pickSpriteVariant`, ' +
            '`src/app/shared/lib/sprites/sprite-variant.ts`):',
        '',
    );
    out.push(
        "- **Shiny** carries over: a shiny with a look draws `<look>/0001`, and is offered the look only when the CDN has that coat. It never draws the plain recolor under a ✨.",
    );
    out.push(
        "- **Mega** wins over the look, then takes it when it can: a Mega with a look draws the `look-of-mega` form whose recolor and Mega words match (`Original_Mega` for Mega Magearna in its Original colors, `Mega_Altcolor` for a Mega Slowbro in its alternate ones), shiny first for a shiny. Without that art it draws what the Mega rule draws.",
    );
    out.push(
        '- **A form** (a forme it is in or kept in, a form it arrived as) wins over the look, and is offered none: `look-of-form` palettes are not drawn.',
    );
    out.push(
        "- **Missing animations** of a look's sheet are drawn from the sheet the same coat wears without the look (`PokemonSpriteManager`, borrowed animations).",
        '',
    );

    out.push('## Looks', '');
    out.push(
        'Every form of class `look` and `look-of-mega`. "Offered" is a `look` form whose coat the CDN carries; ' +
            'a `look-of-mega` form the CDN carries is drawn "with the Mega" for a Mega in that look.',
        '',
    );
    out.push('| Dex | Species | Form | Name | Kind | Sprite | CDN | Offered |', '|---|---|---|---|---|---|---|---|');
    for (const row of rows.filter(r => r.cls === 'look' || r.cls === 'look-of-mega')) {
        const kind = recolorKind(formWords(row.name)) ?? '';
        const isOffered =
            row.cls === 'look-of-mega'
                ? row.cdn.length > 0
                    ? 'with the Mega'
                    : 'no'
                : offered.includes(row)
                  ? 'yes'
                  : 'no';
        out.push(
            `| ${row.dex} | ${md(row.species)} | ${row.form} | \`${row.name}\` | ${kind}${row.cls === 'look-of-mega' ? ' (Mega)' : ''} | ${PHASE[row.sprite] ?? row.sprite} | ${cdnCell(row)} | ${isOffered} |`,
        );
    }
    out.push('');

    out.push('## The CDN and the tracker disagree', '');
    out.push(
        'Looks the game offers (the CDN, built from an older SpriteCollab commit) whose form SpriteCollab master now ' +
            'names as something else. The next CDN re-ingest and `pnpm run emit:sprite-sets` will drop or change them; ' +
            'a Pokémon wearing one then draws its usual colors (`lookForm`).',
        '',
    );
    if (drifted.length === 0) out.push('None today.');
    for (const d of drifted) {
        const now = d.upstream ? `\`${d.upstream.name}\` (\`${d.upstream.cls}\`)` : 'no such form';
        out.push(`- ${d.id}/${d.form} ${d.upstream?.species ?? ''}: \`${d.cdnName}\` on the CDN, ${now} on master`);
    }
    out.push('');

    out.push('## Needs a decision', '');
    out.push(
        'Names no rule takes. None is drawn. Each needs a call: a recolor word (a look), an art word (never drawn), a ' +
            'forme alias in `scripts/lib/spritecollab-tracker.ts` (`ALIASES`), or left out on purpose.',
        '',
    );
    if (unclassified.length === 0) out.push('None today.');
    for (const [name, group] of unclassified) {
        out.push(`- \`${name}\`: ${group.map(row => `${at(row)} (${cdnCell(row)})`).join(', ')}`);
    }
    out.push('');

    out.push('## Open items', '');
    if (unclassified.length === 0) out.push('- none (every name has a rule class)');
    for (const [name] of unclassified) out.push(`- #7224 \`${name}\`: give it a rule class, or record why it stays out`);
    out.push('');

    out.push('## Every name', '');
    out.push(
        'Each form name with its class, how many forms carry it, how many of those the CDN carries, and up to four of them.',
        '',
    );
    out.push('| Name | Class | Forms | On the CDN | Where |', '|---|---|---|---|---|');
    for (const [name, group] of byName(rows)) {
        const classes = [...(classOfName.get(name) ?? [])].map(cls => `\`${cls}\``).join(', ');
        const where = group.slice(0, 4).map(at).join(', ') + (group.length > 4 ? ', …' : '');
        out.push(
            `| \`${md(name)}\` | ${classes} | ${group.length} | ${group.filter(row => row.cdn.length > 0).length} | ${md(where)} |`,
        );
    }
    for (const coat of coats.filter(c => !formNames.has(c))) out.push(`| \`${coat}\` | \`coat\` | — | — | under a form |`);
    out.push('');
    return out.join('\n');
}

// ── Run ─────────────────────────────────────────────────────────────────

function readJson<T>(rel: string): T {
    return JSON.parse(readFileSync(join(APP, rel), 'utf8')) as T;
}

export async function run(argv: readonly string[]): Promise<number> {
    if (argv.includes('--refresh')) {
        const sha = argv[argv.indexOf('--refresh') + 1];
        await refresh(sha && /^[0-9a-f]{7,40}$/.test(sha) ? sha : undefined);
    }
    const report = renderReport(readJson<SpritecollabForms>(FIXTURE), readJson<SpriteSets>(SPRITE_SETS));
    const path = join(APP, AUDIT_DOC_PATH);
    if (argv.includes('--write')) {
        writeFileSync(path, report);
        console.info(`wrote ${AUDIT_DOC_PATH}`);
        return 0;
    }
    if (argv.includes('--check')) {
        let current = '';
        try {
            current = readFileSync(path, 'utf8');
        } catch {
            /* missing reads as stale */
        }
        if (current === report) return 0;
        console.error(`${AUDIT_DOC_PATH} is stale: pnpm run audit:sprite-variants -- --write`);
        return 1;
    }
    const summary = report.slice(report.indexOf('## Summary'), report.indexOf('## Rule classes'));
    console.info(summary.trim());
    return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(await run(process.argv.slice(2)));
