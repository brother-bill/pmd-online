/**
 * The Credits screen's data, read out of the files that already record it:
 * `THIRD_PARTY_NOTICES.md` (every third-party work, its author, licence and
 * source) and `public/asset-attribution/*.json` (the per-file artist and
 * composer records). Settings → Credits renders what this returns, so the
 * screen cannot drift from the notices: `credits.generated.ts` is this
 * module's output, written by `pnpm run generate:credits`, and
 * `notice-credits.spec.ts` fails when the two disagree.
 *
 * A leaf on purpose (no imports): the generator runs it under
 * `node --experimental-strip-types`, which cannot resolve a local value import.
 *
 * The text stays as the notices word it, in English. It is legal record,
 * not game copy; the dialog marks it `lang="en"` and says so.
 */

/** Where the credits come from, relative to the app root. */
export const CREDIT_SOURCE_FILES = {
    notices: 'THIRD_PARTY_NOTICES.md',
    spriteCollab: 'public/asset-attribution/spritecollab.json',
    spriteBytes: 'public/asset-attribution/spritecollab-bytes.json',
    fileCredits: ['public/asset-attribution/audio.json', 'public/asset-attribution/manual.json'],
} as const;

/** A run of text, a link when `href` is set (https only). */
export interface CreditSpan {
    readonly text: string;
    readonly href?: string;
}

export type CreditText = readonly CreditSpan[];

/** One table cell under its column's header ("Author", "Licence", …). */
export interface CreditField {
    readonly label: string;
    readonly value: CreditText;
}

/** One table row: the work (the first column) and the rest of its row. */
export interface CreditEntry {
    readonly work: CreditText;
    readonly fields: readonly CreditField[];
}

export type CreditBlock =
    | { readonly kind: 'text'; readonly text: CreditText }
    | { readonly kind: 'entries'; readonly entries: readonly CreditEntry[] };

/** A `#`/`##` heading of the notices and everything under it. */
export interface CreditSection {
    readonly heading: string;
    readonly blocks: readonly CreditBlock[];
}

/** Everyone credited for one role in the per-file records. */
export interface CreditRole {
    readonly role: string;
    readonly names: readonly string[];
}

export interface CreditsData {
    readonly notices: readonly CreditSection[];
    readonly spriteArtists: {
        /** Every artist credited on a sprite or portrait the game uses, by name. */
        readonly names: readonly string[];
        /** Artists SpriteCollab records by a Discord ID only, with no name to show. */
        readonly unnamed: number;
    };
    /** Contributors recorded on individual audio and art files, by role. */
    readonly assetRoles: readonly CreditRole[];
}

/** A link, a bare URL, or neither — after `**` and backticks are dropped. */
const INLINE_LINK = /\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s)]+)/g;

/** Markdown inline text → spans. Emphasis and code marks are dropped; links kept. */
export function parseInline(markdown: string): CreditText {
    const plain = markdown.replace(/\*\*/g, '').replace(/`/g, '').replace(/\\\|/g, '|').trim();
    const spans: CreditSpan[] = [];
    const push = (text: string, href?: string): void => {
        if (!text) return;
        const last = spans[spans.length - 1];
        if (!href && last && !last.href) {
            spans[spans.length - 1] = { text: last.text + text };
        } else {
            spans.push(href ? { text, href } : { text });
        }
    };
    let at = 0;
    for (const match of plain.matchAll(INLINE_LINK)) {
        const [whole, label, target, bare] = match;
        let end = match.index + whole.length;
        let text = label ?? bare;
        let href = target ?? bare;
        if (bare) {
            // A sentence's own full stop or comma is not part of the URL.
            const trimmed = bare.replace(/[.,;:]+$/, '');
            end -= bare.length - trimmed.length;
            text = href = trimmed;
        }
        push(plain.slice(at, match.index));
        push(text, /^https:\/\//.test(href) ? href : undefined);
        at = end;
    }
    push(plain.slice(at));
    return spans;
}

/** The text of some spans with the links flattened — labels, emptiness tests. */
export function plainText(text: CreditText): string {
    return text.map(span => span.text).join('');
}

/** `| a | b |` → `['a', 'b']`, honouring an escaped `\|` inside a cell. */
function tableCells(line: string): string[] {
    return line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split(/(?<!\\)\|/)
        .map(cell => cell.trim());
}

/** A table's header row, separator and body → one entry per body row. */
function tableEntries(lines: readonly string[]): CreditEntry[] {
    const [header, , ...rows] = lines.map(tableCells);
    const labels = header.map(cell => plainText(parseInline(cell)));
    return rows.map(cells => ({
        work: parseInline(cells[0] ?? ''),
        fields: cells.slice(1).flatMap((cell, i) => {
            const value = parseInline(cell);
            // An em dash is the notices' "nothing here".
            const empty = ['', '—'].includes(plainText(value).trim());
            return empty ? [] : [{ label: labels[i + 1] ?? '', value }];
        }),
    }));
}

/** The notices markdown → its sections, paragraphs and tables, in order. */
export function parseNotices(markdown: string): CreditSection[] {
    const sections: { heading: string; blocks: CreditBlock[] }[] = [];
    let paragraph: string[] = [];
    let table: string[] = [];
    const current = (): { heading: string; blocks: CreditBlock[] } => {
        if (!sections.length) sections.push({ heading: '', blocks: [] });
        return sections[sections.length - 1];
    };
    const flush = (): void => {
        if (paragraph.length) {
            current().blocks.push({ kind: 'text', text: parseInline(paragraph.join(' ')) });
        }
        if (table.length) current().blocks.push({ kind: 'entries', entries: tableEntries(table) });
        paragraph = [];
        table = [];
    };
    for (const raw of markdown.split(/\r?\n/)) {
        const line = raw.trim();
        const heading = /^#{1,6}\s+(.*)$/.exec(line);
        if (heading) {
            flush();
            sections.push({ heading: plainText(parseInline(heading[1])), blocks: [] });
        } else if (line.startsWith('|')) {
            if (paragraph.length) flush();
            table.push(line);
        } else if (!line) {
            flush();
        } else {
            if (table.length) flush();
            paragraph.push(line);
        }
    }
    flush();
    return sections.filter(section => section.blocks.length);
}

/** The slice of `public/asset-attribution/spritecollab.json` this reads. */
export interface SpriteCollabRecord {
    readonly snapshotOrder?: readonly string[];
    readonly snapshots: readonly {
        readonly commit: string;
        readonly artists: Readonly<Record<string, { readonly name: string }>>;
    }[];
    readonly assets: readonly {
        readonly path?: string;
        readonly snapshots?: readonly ({ readonly artists?: readonly string[] } | null)[] | null;
    }[];
}

/**
 * The slice of `public/asset-attribution/spritecollab-bytes.json` this reads:
 * per variant, how many of its served files are byte-identical to each
 * candidate commit (`pnpm run verify:spritecollab-bytes`).
 */
export interface SpriteBytesRecord {
    readonly snapshotOrder: readonly string[];
    readonly variants: readonly {
        readonly path: string;
        readonly files: number;
        readonly matches: readonly number[];
    }[];
}

/** The slice of `audio.json` / `manual.json` this reads. */
export interface FileCreditRecord {
    readonly assets: readonly {
        readonly contributors?: readonly { readonly role: string; readonly credit: string }[];
    }[];
}

/** SpriteCollab's placeholder for an artist it knows only as a Discord user. */
const DISCORD_ID_ONLY = /^<@!?\d+>$/;

/** Case-folded, then exact: the same order on every machine, unlike a locale collator. */
function sortNames(names: Iterable<string>): string[] {
    return [...new Set(names)].sort((a, b) => {
        const la = a.toLowerCase();
        const lb = b.toLowerCase();
        if (la !== lb) return la < lb ? -1 : 1;
        return a < b ? -1 : a > b ? 1 : 0;
    });
}

/**
 * Every artist credited on a sprite variant the game uses, by display name.
 *
 * A variant carries one credit record per candidate commit. Where the byte
 * check found the served files identical to some of those commits, only
 * their records count; a variant it could not settle keeps every candidate,
 * because dropping a real artist is worse than naming one extra.
 */
export function spriteArtists(record: SpriteCollabRecord, bytes?: SpriteBytesRecord): CreditsData['spriteArtists'] {
    // The newest snapshot names an artist when two disagree, unless all it
    // has is the Discord placeholder and an older one has a real name.
    const order = record.snapshotOrder ?? record.snapshots.map(s => s.commit);
    const byCommit = new Map(record.snapshots.map(s => [s.commit, s]));
    const nameOf = new Map<string, string>();
    for (const commit of order) {
        for (const [id, artist] of Object.entries(byCommit.get(commit)?.artists ?? {})) {
            const name = artist.name.trim();
            const known = nameOf.get(id);
            if (!known || DISCORD_ID_ONLY.test(known) || (name && !DISCORD_ID_ONLY.test(name))) {
                nameOf.set(id, name);
            }
        }
    }
    const servedFrom = new Map<string, Set<string>>();
    for (const variant of bytes?.variants ?? []) {
        const commits = bytes!.snapshotOrder.filter((_, i) => variant.matches[i] === variant.files);
        if (variant.files > 0 && commits.length) servedFrom.set(variant.path, new Set(commits));
    }
    const used = new Set<string>();
    for (const asset of record.assets) {
        const verified = asset.path === undefined ? undefined : servedFrom.get(asset.path);
        for (const [i, snapshot] of (asset.snapshots ?? []).entries()) {
            if (verified && !verified.has(order[i])) continue;
            for (const id of snapshot?.artists ?? []) used.add(id);
        }
    }
    const names: string[] = [];
    let unnamed = 0;
    for (const id of used) {
        const name = nameOf.get(id) ?? id;
        if (!name || DISCORD_ID_ONLY.test(name)) unnamed++;
        else names.push(name);
    }
    return { names: sortNames(names), unnamed };
}

/**
 * Per-file contributors, grouped by role. A credit naming several people
 * (`A/B/C` from an audio tag, `A, B` from a hand-written record) is one name
 * each.
 */
export function assetRoles(records: readonly FileCreditRecord[]): CreditRole[] {
    const roles = new Map<string, Set<string>>();
    for (const record of records) {
        for (const asset of record.assets) {
            for (const { role, credit } of asset.contributors ?? []) {
                const names = roles.get(role) ?? new Set<string>();
                for (const name of credit.split(/\s*\/\s*|,\s+/)) {
                    if (name.trim()) names.add(name.trim());
                }
                roles.set(role, names);
            }
        }
    }
    return sortNames(roles.keys()).map(role => ({ role, names: sortNames(roles.get(role)!) }));
}

/** The whole screen's data from the five sources. */
export function buildCredits(sources: {
    notices: string;
    spriteCollab: SpriteCollabRecord;
    spriteBytes?: SpriteBytesRecord;
    fileCredits: readonly FileCreditRecord[];
}): CreditsData {
    return {
        notices: parseNotices(sources.notices),
        spriteArtists: spriteArtists(sources.spriteCollab, sources.spriteBytes),
        assetRoles: assetRoles(sources.fileCredits),
    };
}
