import { describe, expect, it } from 'vitest';
import { PATCH_NOTE_ANCHOR_CLASS, patchNoteAnchorPrefix, renderPatchNoteMarkdown } from './patch-note-markdown';

/**
 * The patch note renderer: markdown in, an allowlist of tags out.
 *
 * The note body is the owner's markdown, verbatim and unsanitised by contract,
 * so the assertions that matter most are the hostile ones — every one below is
 * checked against a real DOM parse of the output, because "the string does not
 * contain `<script`" is a weaker claim than "the page has no script element".
 */

const OPTIONS = { topHeadingLevel: 4, newTabLabel: '(opens in a new tab)' };

function render(markdown: string): HTMLElement {
    const host = document.createElement('div');
    host.innerHTML = renderPatchNoteMarkdown(markdown, OPTIONS);
    return host;
}

/** Every tag name in the output — the allowlist, asserted from the outside. */
function tagsIn(host: HTMLElement): Set<string> {
    return new Set([...host.querySelectorAll('*')].map(element => element.tagName.toLowerCase()));
}

const ALLOWED = new Set([
    'h4',
    'h5',
    'h6',
    'p',
    'ul',
    'ol',
    'li',
    'strong',
    'em',
    'code',
    'pre',
    'a',
    'span',
]);

describe('renderPatchNoteMarkdown', () => {
    describe('hostile input', () => {
        it('drops a script element, content and all', () => {
            const host = render('Before\n\n<script>alert("pwned")</script>\n\nAfter');
            expect(host.querySelector('script')).toBeNull();
            expect(host.textContent).not.toContain('alert');
            expect(host.textContent).toContain('Before');
            expect(host.textContent).toContain('After');
        });

        it('drops an onerror handler along with the tag that carried it', () => {
            const host = render(
                'Look: <img src=x onerror="alert(1)"> and <b onmouseover=alert(2)>bold</b>',
            );
            expect(host.querySelector('img')).toBeNull();
            for (const element of host.querySelectorAll('*')) {
                for (const attribute of element.getAttributeNames()) {
                    expect(attribute.startsWith('on'), attribute).toBe(false);
                }
            }
            expect(host.textContent).toContain('bold');
        });

        it('keeps a link’s text but not a javascript: or data: href', () => {
            const host = render(
                '[click](javascript:alert(1)) and [data](data:text/html,x) and [evil](//evil.test)',
            );
            expect(host.querySelector('a')).toBeNull();
            expect(host.textContent).toContain('click');
            expect(host.textContent).toContain('data');
        });

        it('never emits a tag outside the allowlist, whatever the source tries', () => {
            const host = render(
                [
                    '# Title <iframe src="https://evil.test"></iframe>',
                    '<style>body { display: none }</style>',
                    '> quoted <svg onload=alert(1)>',
                    '| a | b |',
                    '![alt text](https://img.test/x.png)',
                    '<!-- a comment <script>alert(1)</script> -->',
                    '<details><summary>More</summary>hidden</details>',
                    '---',
                ].join('\n\n'),
            );
            for (const tag of tagsIn(host)) expect(ALLOWED.has(tag), tag).toBe(true);
            expect(host.textContent).toContain('alt text');
            expect(host.textContent).not.toContain('display: none');
        });

        it('shows HTML in code literally rather than rendering or dropping it', () => {
            const host = render('Use `<script>` carefully.\n\n```\n<img onerror=x>\n```');
            expect(host.querySelector('script, img')).toBeNull();
            expect(host.querySelector('p code')!.textContent).toBe('<script>');
            expect(host.querySelector('pre code')!.textContent).toBe('<img onerror=x>');
        });

        it('keeps a harmless angle bracket as text', () => {
            expect(render('Damage < 1 now rounds up <3').textContent).toBe(
                'Damage < 1 now rounds up <3',
            );
        });
    });

    describe('the allowlisted markup', () => {
        it('renders a real release note: headings under the note title, lists, emphasis', () => {
            const host = render(
                [
                    'A month of making fights feel **closer** to the *original* games.',
                    '',
                    '## Added',
                    '- Status moves now raise and lower stats.',
                    '- Hold `Z` to turn in place.',
                    '',
                    '## Fixed',
                    '1. The message log no longer piles up.',
                    '2. Second fix.',
                    '',
                    '### Detail',
                    'Deeper.',
                ].join('\n'),
            );
            // The note's shallowest heading lands at h4 — it was written as ##,
            // and the page is h1 → section h2 → note title h3.
            expect([...host.querySelectorAll('h4')].map(h => h.textContent)).toEqual([
                'Added',
                'Fixed',
            ]);
            expect(host.querySelector('h5')!.textContent).toBe('Detail');
            expect(host.querySelectorAll('ul > li')).toHaveLength(2);
            expect(host.querySelectorAll('ol > li')).toHaveLength(2);
            expect(host.querySelector('strong')!.textContent).toBe('closer');
            expect(host.querySelector('em')!.textContent).toBe('original');
            expect(host.querySelector('li code')!.textContent).toBe('Z');
        });

        it('nests an indented list under its item', () => {
            const host = render('- Outer\n  - Inner one\n  - Inner two\n- Next');
            const outer = host.querySelectorAll(':scope > ul > li');
            expect(outer).toHaveLength(2);
            expect(outer[0].querySelectorAll('ul > li')).toHaveLength(2);
        });

        it('opens links in a new tab with rel="noopener", and says so to a screen reader', () => {
            const host = render(
                'See [the guide](https://example.test/guide) or https://example.test/raw.',
            );
            const links = host.querySelectorAll('a');
            expect(links).toHaveLength(2);
            for (const link of links) {
                expect(link.getAttribute('rel')).toBe('noopener');
                expect(link.getAttribute('target')).toBe('_blank');
                expect(link.querySelector('.visually-hidden')!.textContent).toContain(
                    '(opens in a new tab)',
                );
            }
            expect(links[0].getAttribute('href')).toBe('https://example.test/guide');
            // The sentence's full stop is not part of the bare URL.
            expect(links[1].getAttribute('href')).toBe('https://example.test/raw');
        });

        it('leaves underscores inside words alone', () => {
            expect(render('snake_case_name stays').querySelector('em')).toBeNull();
        });
    });
});

describe('anchors on a numbered note', () => {
    const NUMBERED = '## A. New\n\n- **A1.** **Huge Apple**: new.\n  - **A9.** nested, not an item\n- **A2.** **Stamina Band**: new.\n\n### B. not a section\n\n## B. Fixes\n\n- **B1.** **Café**: fixed.';

    function anchored(markdown: string, anchorPrefix?: string): HTMLElement {
        const host = document.createElement('div');
        host.innerHTML = renderPatchNoteMarkdown(markdown, { ...OPTIONS, anchorPrefix });
        return host;
    }

    it('marks each lettered section and each numbered top-level item with the id it should have', () => {
        const host = anchored(NUMBERED, patchNoteAnchorPrefix('2026.12.08+3261e8f'));
        const marked = [...host.querySelectorAll(`.${PATCH_NOTE_ANCHOR_CLASS}`)].map(node => [
            node.tagName.toLowerCase(),
            [...node.classList].find(name => name.startsWith(`${PATCH_NOTE_ANCHOR_CLASS}-`)),
        ]);
        expect(marked).toEqual([
            ['h4', 'pn-anchor-pn-2026-12-08-3261e8f-a'],
            ['li', 'pn-anchor-pn-2026-12-08-3261e8f-a1'],
            ['li', 'pn-anchor-pn-2026-12-08-3261e8f-a2'],
            ['h4', 'pn-anchor-pn-2026-12-08-3261e8f-b'],
            ['li', 'pn-anchor-pn-2026-12-08-3261e8f-b1'],
        ]);
        // No id: the sanitiser would drop it; the component sets it.
        expect(host.querySelector('[id]')).toBeNull();
    });

    it('marks nothing without a prefix, or in a note that is not numbered', () => {
        expect(anchored(NUMBERED).querySelector(`.${PATCH_NOTE_ANCHOR_CLASS}`)).toBeNull();
        const legacy = anchored('## New\n- **Stamina Band**: new.', patchNoteAnchorPrefix('v1'));
        expect(legacy.querySelector(`.${PATCH_NOTE_ANCHOR_CLASS}`)).toBeNull();
    });

    it("keeps a tag's dots and plus out of the prefix", () => {
        expect(patchNoteAnchorPrefix('2026.12.08+3261e8f')).toBe('pn-2026-12-08-3261e8f');
    });
});
