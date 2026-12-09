import type { WikiMore, WikiSection, WikiTable, WikiTopic } from '../wiki.models';

/**
 * The reader's search (`wiki.component.html`, player request 2026-12-08):
 * every section and topic of `WIKI_SECTIONS` read in place, with no index
 * file and no network, so it works the same on /wiki and in the Journal.
 *
 * A hit is a section (its title, summary and "In short" lines) or a topic
 * (its title and everything under it: paragraphs, bullets, the difference
 * and limitation boxes, the diagram, the figure's words, every table's
 * caption and rows, and the folded "More about" text). Every term of the
 * query must appear; case and accents are folded away, so "pokemon" finds
 * "Pokémon". A topic may take a term from its section's title ("abilities
 * thick fat"), but not all of them, or a search for a section's name would
 * list each of its topics after it.
 */
export interface WikiSearchHit {
    /** The section's id: the hit links to `/wiki#<sectionId>`. */
    readonly sectionId: string;
    readonly sectionTitle: string;
    /** The topic's title, or null when the hit is the section itself. */
    readonly topicTitle: string | null;
    /** A short piece of the text that matched, cut at words, with "…" where it was cut. */
    readonly snippet: string;
}

/** About how many characters a snippet keeps. */
export const WIKI_SNIPPET_LENGTH = 140;
/** How much of a snippet comes before the first term it shows. */
const SNIPPET_LEAD = 40;

/** One searchable piece of text, as written and folded. */
interface Field {
    readonly text: string;
    readonly folded: string;
}

/** A hit before a query: its title and body, each folded once. */
interface Entry {
    readonly section: WikiSection;
    readonly topic: WikiTopic | null;
    readonly title: Field;
    readonly body: readonly Field[];
    /** Title and body together, one field per line, for the "every term" test. */
    readonly haystack: string;
    /** The section's folded title, which a topic may draw terms from. */
    readonly sectionTitle: string;
    /** Page order, for ties. */
    readonly order: number;
}

/** Lowercase with accents and other marks removed ("Pokémon" → "pokemon"). */
export function foldSearchText(text: string): string {
    return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * `foldSearchText` with, for each folded code unit, the index in `text` it
 * came from: a match in the folded text is cut from the text as written.
 */
function foldWithOrigins(text: string): { folded: string; origins: number[] } {
    let folded = '';
    const origins: number[] = [];
    for (let at = 0; at < text.length;) {
        const char = String.fromCodePoint(text.codePointAt(at)!);
        const part = foldSearchText(char);
        folded += part;
        for (let unit = 0; unit < part.length; unit++) origins.push(at);
        at += char.length;
    }
    return { folded, origins };
}

/** The query's terms, folded, without the punctuation around them, each once. */
export function wikiSearchTerms(query: string): string[] {
    const terms = foldSearchText(query)
        .split(/\s+/)
        .map(term => term.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
        .filter(term => term.length > 0);
    return [...new Set(terms)];
}

function field(text: string): Field {
    return { text, folded: foldSearchText(text) };
}

/** A table's caption, then each row as one line, its cells joined. */
function tableTexts(table: WikiTable | undefined): string[] {
    if (!table) return [];
    return [table.caption, ...table.rows.map(row => row.join(' · '))];
}

function moreTexts(more: WikiMore | undefined): string[] {
    if (!more) return [];
    return [...(more.paragraphs ?? []), ...(more.bullets ?? []), ...tableTexts(more.table)];
}

/** Everything under a topic's title, in the order the page shows it. */
function topicTexts(topic: WikiTopic): string[] {
    const figure = topic.figure;
    return [
        ...(topic.paragraphs ?? []),
        ...(topic.bullets ?? []),
        ...(topic.difference ? [topic.difference] : []),
        ...(topic.note ? [topic.note] : []),
        ...(topic.diagram
            ? [...topic.diagram.steps.map(step => (step.detail ? `${step.label}: ${step.detail}` : step.label)), topic.diagram.caption]
            : []),
        ...(figure?.kind === 'gallery'
            ? figure.tiles.map(tile => (tile.detail ? `${tile.label}: ${tile.detail}` : tile.label))
            : []),
        ...(figure ? [figure.caption] : []),
        ...tableTexts(topic.table),
        ...tableTexts(topic.extraTable),
        ...moreTexts(topic.more),
    ];
}

function entry(section: WikiSection, topic: WikiTopic | null, title: string, body: string[], order: number): Entry {
    const titleField = field(title);
    const bodyFields = body.filter(text => text.trim().length > 0).map(field);
    return {
        section,
        topic,
        title: titleField,
        body: bodyFields,
        haystack: [titleField.folded, ...bodyFields.map(part => part.folded)].join('\n'),
        sectionTitle: foldSearchText(section.title),
        order,
    };
}

/** Folded once per list of sections: the page's content does not change while it is open. */
const ENTRIES = new WeakMap<readonly WikiSection[], readonly Entry[]>();

function entriesOf(sections: readonly WikiSection[]): readonly Entry[] {
    const cached = ENTRIES.get(sections);
    if (cached) return cached;
    const entries: Entry[] = [];
    for (const section of sections) {
        entries.push(entry(section, null, section.title, [section.summary, ...(section.inShort ?? [])], entries.length));
        for (const topic of section.topics) {
            entries.push(entry(section, topic, topic.title, topicTexts(topic), entries.length));
        }
    }
    ENTRIES.set(sections, entries);
    return entries;
}

/**
 * `text` cut to about `WIKI_SNIPPET_LENGTH` characters showing the character
 * at `matchAt`, starting a little before it, both ends at a space.
 */
function cutAround(text: string, matchAt: number): string {
    const flat = text.replace(/\s+/g, ' ').trim();
    if (flat.length <= WIKI_SNIPPET_LENGTH) return flat;
    let from = Math.max(0, Math.min(matchAt - SNIPPET_LEAD, flat.length - WIKI_SNIPPET_LENGTH));
    if (from > 0) {
        // Forward to the next word's start, never past the match.
        const space = flat.indexOf(' ', from - 1);
        if (space >= 0 && space < matchAt) from = space + 1;
    }
    let to = Math.min(flat.length, from + WIKI_SNIPPET_LENGTH);
    if (to < flat.length) {
        const space = flat.lastIndexOf(' ', to);
        if (space > Math.max(from, matchAt)) to = space;
    }
    return `${from > 0 ? '…' : ''}${flat.slice(from, to).trim()}${to < flat.length ? '…' : ''}`;
}

/**
 * The body text that holds the most terms, cut around the first of them;
 * when only the title matched, the start of the first body text (or the
 * title alone, for a topic with no words of its own).
 */
function snippetOf(entry: Entry, terms: readonly string[]): string {
    let best: Field | null = null;
    let bestCount = 0;
    for (const part of entry.body) {
        const count = terms.filter(term => part.folded.includes(term)).length;
        if (count > bestCount) { best = part; bestCount = count; }
    }
    if (!best) return cutAround(entry.body[0]?.text ?? entry.title.text, 0);
    const flat = best.text.replace(/\s+/g, ' ').trim();
    const { folded, origins } = foldWithOrigins(flat);
    const first = Math.min(...terms.map(term => folded.indexOf(term)).filter(at => at >= 0));
    return cutAround(flat, origins[first]);
}

/**
 * Every section and topic that holds all the terms of `query`, titles
 * first: those whose own title holds every term, then those whose title
 * holds some, then the rest, each group in page order. An empty query (or
 * one of punctuation only) finds nothing.
 */
export function searchWiki(query: string, sections: readonly WikiSection[]): WikiSearchHit[] {
    const terms = wikiSearchTerms(query);
    if (terms.length === 0) return [];
    const ranked: { entry: Entry; rank: number }[] = [];
    for (const entry of entriesOf(sections)) {
        const own = terms.filter(term => entry.haystack.includes(term));
        if (own.length === 0) continue;
        if (own.length < terms.length) {
            // A topic may borrow the rest from its section's title.
            if (!entry.topic || !terms.every(term => own.includes(term) || entry.sectionTitle.includes(term))) continue;
        }
        const inTitle = terms.filter(term => entry.title.folded.includes(term)).length;
        const rank = inTitle === terms.length ? 0 : inTitle > 0 ? 1 : 2;
        ranked.push({ entry, rank });
    }
    ranked.sort((a, b) => a.rank - b.rank || a.entry.order - b.entry.order);
    return ranked.map(({ entry }) => ({
        sectionId: entry.section.id,
        sectionTitle: entry.section.title,
        topicTitle: entry.topic?.title ?? null,
        snippet: snippetOf(entry, terms),
    }));
}
