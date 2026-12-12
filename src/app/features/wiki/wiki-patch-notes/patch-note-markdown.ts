/**
 * A patch note's markdown, rendered to the small HTML a player reads.
 *
 * The contract is explicit that a note's `body` arrives **verbatim and
 * unsanitised** (`patch-notes.ts`: "Rendering it safely is the client's job"),
 * and the owner writes it in GitHub's release editor, which accepts raw HTML.
 * So this is not a markdown library with a sanitiser bolted on after it; it
 * is the other way round. Every character of the source is ESCAPED before any
 * markup is added, and the only markup that can come out is the handful of
 * tags this file writes itself:
 *
 *   headings · paragraphs · `ul`/`ol`/`li` · `strong`/`em` · `code`/`pre` · `a`
 *
 * Raw HTML in the source is removed rather than escaped: a `<details>` or a
 * `<br>` the owner typed is noise in a player's patch note, not a sentence
 * about angle brackets. `<script>`/`<style>` take their CONTENT with them —
 * stripping only the tags would print a script's source as a paragraph. Inside
 * a code span or a fenced block the source is shown literally (escaped), which
 * is what code formatting means.
 *
 * A link survives only as `http(s):`, `mailto:` or a same-site path; anything
 * else (`javascript:`, `data:`) keeps its text and loses its `href`. Links open
 * in a new tab — the wiki is a page a player may have a game running beside —
 * with `rel="noopener"` and a visually-hidden "(opens in a new tab)" so the
 * change of context is announced rather than discovered.
 *
 * The caller still hands the result to Angular's `DomSanitizer`: this file is
 * the allowlist, the sanitiser is the backstop that holds if it ever grows a
 * bug. Tables, images, block quotes and rules are not in the ticket's list;
 * a table row or a quote reads as a paragraph, an image as its alt text, a
 * rule as nothing.
 *
 * A numbered note (api-time's patch-note-items.ts: `## A. New`, then
 * `- **A1.** …`) gets an anchor target on each lettered section and each
 * numbered top-level item, when the caller passes `anchorPrefix`, so a link
 * to `/wiki#pn-<tag>-a3` opens at item A3. The labels are the note's own
 * text; nothing here numbers anything.
 *
 * Deliberately a subset of CommonMark, not an implementation of it — the
 * release notes this renders are `## Added` / `## Changed` / `## Fixed` and
 * bullet lists (see `docs/patch-notes/`), and a line this reads differently
 * from GitHub still comes out as escaped, harmless text.
 */

export interface PatchNoteMarkdownOptions {
    /**
     * The level the note's SHALLOWEST heading becomes, whatever it was
     * written as. The page's outline is h1 → section h2 → note title h3, so a
     * note's `## Added` has to land at h4 — not climb above it, and not skip
     * down to h5 because the owner happened to start at `##`. Deeper headings
     * keep their distance from it and stop at h6.
     */
    readonly topHeadingLevel: number;
    /** Visually hidden after every link: "(opens in a new tab)", translated. */
    readonly newTabLabel: string;
    /**
     * The note's anchor prefix (`pn-<slug>`, {@link patchNoteAnchorPrefix}).
     * With it, a numbered note's lettered sections (`## A. New`) and numbered
     * items (`- **A3.** …`) are marked as anchor targets: see
     * {@link PATCH_NOTE_ANCHOR_CLASS}.
     */
    readonly anchorPrefix?: string;
}

/**
 * The class every anchor target carries, beside `pn-anchor-<id>` naming the
 * id it should have (`pn-anchor-pn-2026-12-08-3261e8f-a3`). A class, not an
 * `id`: Angular's sanitizer drops `id` (DOM clobbering), and keeps `class`,
 * so the component sets each id on the rendered element itself
 * (`placeAnchors` in wiki-patch-notes.component.ts) rather than bypassing
 * the sanitizer.
 */
export const PATCH_NOTE_ANCHOR_CLASS = 'pn-anchor';

/**
 * A note's anchor prefix from its tag: `pn-2026-12-08-3261e8f`. With an
 * item's or a section's label lowercased after it (`-a3`, `-a`) it is that
 * item's id. Must match api-time's `patchNoteAnchor` (patch-note-items.ts),
 * which writes the links.
 */
export function patchNoteAnchorPrefix(tag: string): string {
    return `pn-${tag.replace(/[^A-Za-z0-9_-]/g, '-')}`;
}

/** A section heading's letter, as api-time numbers a note: `A. New`. */
const SECTION_LABEL = /^([A-Z])\.[ \t]/;
/** A top-level item's label, as api-time numbers a note: `**A3.** …`. */
const ITEM_LABEL = /^\*\*([A-Z][1-9]\d{0,2})\.\*\*/;

/** The class attribute marking an anchor target with id `<prefix>-<label>`, or nothing. */
function anchorClass(options: PatchNoteMarkdownOptions, label: string | undefined): string {
    if (!options.anchorPrefix || !label) return '';
    return ` class="${PATCH_NOTE_ANCHOR_CLASS} ${PATCH_NOTE_ANCHOR_CLASS}-${options.anchorPrefix}-${label.toLowerCase()}"`;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const LIST_ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/;
const QUOTE = /^ {0,3}>[ \t]?/;

/** Elements whose content is as unwanted as their tags. */
const ELEMENT_WITH_CONTENT =
    /<(script|style|iframe|object|embed|template|noscript)\b[\s\S]*?(?:<\/\1\s*>|$)/gi;
const HTML_COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
/** An HTML tag: `<` or `</`, a letter, then anything up to the next `>`. */
const HTML_TAG = /<\/?[a-zA-Z][^>]*>/g;

export function renderPatchNoteMarkdown(source: string, options: PatchNoteMarkdownOptions): string {
    const lines = source.replace(/\r\n?/g, '\n').split('\n');
    const shallowest = shallowestHeading(lines);
    return renderBlocks(
        lines,
        { ...options, topHeadingLevel: options.topHeadingLevel - (shallowest - 1) },
        shallowest,
    ).join('');
}

/** The fewest `#`s any heading outside a code fence is written with (1 if none). */
function shallowestHeading(lines: readonly string[]): number {
    let shallowest = 7;
    let fence: string | null = null;
    for (const line of lines) {
        const marker = FENCE.exec(line)?.[1];
        if (fence) {
            if (line.trimStart().startsWith(fence)) fence = null;
        } else if (marker) {
            fence = marker;
        } else {
            shallowest = Math.min(shallowest, HEADING.exec(line)?.[1].length ?? 7);
        }
    }
    return shallowest === 7 ? 1 : shallowest;
}

// ─── blocks ───

function renderBlocks(lines: readonly string[], options: PatchNoteMarkdownOptions, sectionDepth: number): string[] {
    const out: string[] = [];
    let paragraph: string[] = [];

    const flushParagraph = () => {
        const text = paragraph.join(' ').trim();
        paragraph = [];
        const html = inline(text, options);
        if (html.trim()) out.push(`<p>${html}</p>`);
    };

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (!line.trim()) {
            flushParagraph();
            continue;
        }

        const fence = FENCE.exec(line);
        if (fence) {
            flushParagraph();
            const marker = fence[1];
            const code: string[] = [];
            for (i++; i < lines.length; i++) {
                if (lines[i].trimStart().startsWith(marker)) break;
                code.push(lines[i]);
            }
            out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
            continue;
        }

        const heading = HEADING.exec(line);
        if (heading) {
            flushParagraph();
            // `topHeadingLevel` arrives already shifted by the shallowest depth.
            const level = Math.min(6, options.topHeadingLevel - 1 + heading[1].length);
            const text = heading[2] ?? '';
            const html = inline(text, options);
            const letter = heading[1].length === sectionDepth ? SECTION_LABEL.exec(text)?.[1] : undefined;
            if (html.trim()) out.push(`<h${level}${anchorClass(options, letter)}>${html}</h${level}>`);
            continue;
        }

        if (RULE.test(line)) {
            flushParagraph();
            continue;
        }

        if (LIST_ITEM.test(line)) {
            flushParagraph();
            const start = i;
            while (i + 1 < lines.length && belongsToList(lines[i + 1], lines[i + 2])) i++;
            out.push(renderList(lines.slice(start, i + 1), options));
            continue;
        }

        paragraph.push(line.replace(QUOTE, ''));
    }
    flushParagraph();
    return out;
}

/**
 * Whether `line` continues the list above it: another item, an indented
 * continuation, or a blank line that the list picks up again after.
 */
function belongsToList(line: string, next: string | undefined): boolean {
    if (LIST_ITEM.test(line)) return true;
    if (!line.trim()) return next !== undefined && (LIST_ITEM.test(next) || /^[ \t]+\S/.test(next));
    return /^[ \t]+\S/.test(line);
}

interface ListItem {
    indent: number;
    ordered: boolean;
    text: string[];
    children: ListItem[];
}

/**
 * A run of list lines, nested by indentation. An item's continuation lines
 * join its text; a deeper item becomes a child of the nearest shallower one.
 */
function renderList(lines: readonly string[], options: PatchNoteMarkdownOptions): string {
    const roots: ListItem[] = [];
    const stack: ListItem[] = [];
    for (const line of lines) {
        const match = LIST_ITEM.exec(line);
        if (!match) {
            if (line.trim()) stack[stack.length - 1]?.text.push(line.trim());
            continue;
        }
        const item: ListItem = {
            indent: indentWidth(match[1]),
            ordered: /\d/.test(match[2]),
            text: [match[3]],
            children: [],
        };
        while (stack.length && stack[stack.length - 1].indent >= item.indent) stack.pop();
        (stack.length ? stack[stack.length - 1].children : roots).push(item);
        stack.push(item);
    }
    return renderItems(roots, options, true);
}

function renderItems(items: readonly ListItem[], options: PatchNoteMarkdownOptions, top = false): string {
    let html = '';
    // Consecutive items of one kind share a list; a switch of marker starts a new one.
    for (let i = 0; i < items.length; ) {
        const tag = items[i].ordered ? 'ol' : 'ul';
        html += `<${tag}>`;
        for (; i < items.length && (items[i].ordered ? 'ol' : 'ul') === tag; i++) {
            const item = items[i];
            const children = item.children.length ? renderItems(item.children, options) : '';
            const text = item.text.join(' ').trim();
            const label = top ? ITEM_LABEL.exec(text)?.[1] : undefined;
            html += `<li${anchorClass(options, label)}>${inline(text, options)}${children}</li>`;
        }
        html += `</${tag}>`;
    }
    return html;
}

function indentWidth(whitespace: string): number {
    return whitespace.replace(/\t/g, '    ').length;
}

// ─── inline ───

const CODE_SPAN = /(`+)([\s\S]*?[^`])\1(?!`)/g;
/** `[text](url "title")`, or an image with the leading `!`. */
const LINK = /(!?)\[([^\]]*)\]\(\s*<?([^\s)>]*)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const BARE_URL = /https?:\/\/[^\s<]*[^\s<.,:;"')\]!?*_]/g;

/**
 * One line of text: code spans first (their content is literal), then raw
 * HTML out, then links, then emphasis — each on text that is already escaped.
 */
function inline(text: string, options: PatchNoteMarkdownOptions): string {
    let html = '';
    let last = 0;
    for (const match of text.matchAll(CODE_SPAN)) {
        html += prose(text.slice(last, match.index), options);
        html += `<code>${escapeHtml(match[2].trim() || match[2])}</code>`;
        last = match.index + match[0].length;
    }
    return html + prose(text.slice(last), options);
}

function prose(text: string, options: PatchNoteMarkdownOptions): string {
    const clean = stripHtml(text);
    let html = '';
    let last = 0;
    for (const match of clean.matchAll(new RegExp(`${LINK.source}|${BARE_URL.source}`, 'g'))) {
        html += emphasis(escapeHtml(clean.slice(last, match.index)));
        last = match.index + match[0].length;
        const [whole, bang, label, url] = match;
        if (bang) {
            // An image: its alt text is what a reader of this list gets.
            html += emphasis(escapeHtml(label));
            continue;
        }
        const href = label === undefined ? whole : url;
        const shown = label === undefined ? escapeHtml(whole) : emphasis(escapeHtml(label));
        html += link(href, shown || escapeHtml(href), options);
    }
    return html + emphasis(escapeHtml(clean.slice(last)));
}

function link(href: string, content: string, options: PatchNoteMarkdownOptions): string {
    if (!safeHref(href)) return content;
    return (
        `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${content}` +
        `<span class="visually-hidden"> ${escapeHtml(options.newTabLabel)}</span></a>`
    );
}

function safeHref(href: string): boolean {
    if (/^(?:https?:\/\/|mailto:)/i.test(href)) return true;
    // A same-site path — but not `//host`, which is another site in disguise.
    return /^\/(?!\/)/.test(href) || href.startsWith('#');
}

/**
 * `**strong**` / `__strong__`, then `*em*` / `_em_`. Underscores only count at
 * word edges, so `snake_case_name` stays a word rather than half an emphasis.
 */
function emphasis(escaped: string): string {
    return escaped
        .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1<strong>$2</strong>')
        .replace(/\*(?=\S)([^*]*?\S)\*/g, '<em>$1</em>')
        .replace(/(^|[^\w])_(?=\S)([^_]*?\S)_(?!\w)/g, '$1<em>$2</em>');
}

function stripHtml(text: string): string {
    return text.replace(ELEMENT_WITH_CONTENT, '').replace(HTML_COMMENT, '').replace(HTML_TAG, '');
}

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
