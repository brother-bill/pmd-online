import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { escapeHtml, html, Html, join, raw } from './html.ts';

test('every interpolated string is escaped, in content and in attributes', () => {
    const name = `X & <b>"Y"</b> 'z'`;
    assert.equal(html`<p title="${name}">${name}</p>`.value, '<p title="X &amp; &lt;b&gt;&quot;Y&quot;&lt;/b&gt; &#39;z&#39;">X &amp; &lt;b&gt;&quot;Y&quot;&lt;/b&gt; &#39;z&#39;</p>');
});

test('numbers render as text; null, undefined and false render nothing', () => {
    assert.equal(html`${3}|${null}|${undefined}|${false}|${0}`.value, '3||||0');
});

test('Html values and raw() pass through as markup', () => {
    const inner = html`<em>${'a<b'}</em>`;
    assert.ok(inner instanceof Html);
    assert.equal(html`<p>${inner}${raw('<br>')}</p>`.value, '<p><em>a&lt;b</em><br></p>');
});

test('arrays are joined with nothing, each item escaped unless Html', () => {
    assert.equal(html`<ul>${['<a>', html`<li>b</li>`]}</ul>`.value, '<ul>&lt;a&gt;<li>b</li></ul>');
    assert.equal(join(['a', html`<b>`], ', ').value, 'a, <b>');
});

test('escapeHtml covers the five characters and nothing else', () => {
    assert.equal(escapeHtml(`&<>"' é`), '&amp;&lt;&gt;&quot;&#39; é');
    assert.equal(String(html`${'x'}`), 'x');
});
