import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { parseHtml } from './check.ts';
import { html, raw } from './html.ts';
import { pageHash } from './lastmod.ts';
import { createSiteContext, renderPage } from './layout.ts';
import { FIXTURE_SPA, fixturePage } from './spec-fixtures.ts';
import { boxTables, unboxTables } from './tables.ts';

const TABLE = '<table><tbody><tr><th scope="row">A</th><td>1</td></tr></tbody></table>';
const captioned = (caption: string) => TABLE.replace('<table>', `<table>\n<caption>${caption}</caption>`);
const boxes = (markup: string) => [...parseHtml(markup).querySelectorAll('.site-table')];
const labels = (markup: string) => boxes(markup).map(box => box.getAttribute('aria-label'));

test('every table on a rendered page is in a box that takes keyboard focus and has a name', () => {
    const page = fixturePage({ h1: 'Moves & more', body: raw(`${TABLE}<h2 id="a">First</h2>${captioned('Its caption')}${TABLE}`) });
    const doc = parseHtml(renderPage(page, createSiteContext([page], FIXTURE_SPA), { stylesheet: '/s.css' }));
    const tables = [...doc.querySelectorAll('table')];
    assert.equal(tables.length, 3);
    for (const table of tables) {
        const box = table.parentElement!;
        assert.equal(box.className, 'site-table');
        assert.equal(box.getAttribute('role'), 'group');
        assert.equal(box.getAttribute('tabindex'), '0');
        assert.equal(box.children.length, 1, 'one box a table');
    }
    assert.deepEqual(
        tables.map(table => table.parentElement!.getAttribute('aria-label')),
        ['Moves & more', 'Its caption', 'First'],
        'the h1 when nothing nearer names it, the caption, the heading above',
    );
});

test("a box's name is the caption's words: no markup, one line, nothing that ends the attribute", () => {
    const caption = html`<a href="/x/">${"Farfetch'd"}</a>
  "friends" ${'& <c>'}`.value;
    assert.deepEqual(labels(boxTables(captioned(caption), '')), ['Farfetch\'d "friends" & <c>']);
});

test('the boxes are no part of the text a page is dated by', () => {
    const markup = `<p>x</p>${captioned('One')}<h2>Two</h2>${TABLE}`;
    assert.notEqual(boxTables(markup, 'H'), markup);
    assert.equal(unboxTables(boxTables(markup, 'H')), markup);
    const doc = (main: string) => `<title>t</title><main id="main">${main}</main>`;
    assert.equal(pageHash(doc(boxTables(markup, 'H'))), pageHash(doc(markup)));
});
