import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BugReportDiagnosticsSchema, parsePlayMessage, PlayMinigameMessageSchema } from '@singularity/pmd-contracts';
import { settlePlayNumbers, type RunNote } from '../../../../src/app/core/services/play-numbers/play-numbers-state.ts';
import { isStaticPagePath } from '../../../../src/app/shell/static-page-handoff/static-page-paths.ts';
import { LIMITS, parseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import { PRIVACY_PATH, spaLinkTargets } from '../../core/site.ts';
import { DEVICE_NOTE, DEVICE_RETENTION_DAYS, pages as aboutPages } from '../about/page.ts';
import { BUG_REPORT_LINES, DISCORD_INVITE, MINIGAME_NOTE_LINES, pages, RUN_NOTE_LINES } from './page.ts';

const [privacy] = pages();
const site = createSiteContext([privacy, ...aboutPages()], await spaLinkTargets());
const doc = parseHtml(renderPage(privacy, site, { stylesheet: '/s.css' }));
const text = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const section = (id: string) => doc.querySelector(`section[aria-labelledby="${id}"]`)!;
const items = (id: string) => [...section(id).querySelectorAll('li')].map(li => text(li.textContent));

test('one page at /privacy/, a path the game hands over, within the length rules', () => {
    assert.equal(pages().length, 1);
    assert.equal(privacy.path, PRIVACY_PATH);
    assert.ok(isStaticPagePath(PRIVACY_PATH.split('/')));
    assert.ok(privacy.title.length >= LIMITS.title.min && privacy.title.length <= LIMITS.title.max, privacy.title);
    assert.ok(
        privacy.description.length >= LIMITS.description.min && privacy.description.length <= LIMITS.description.max,
        `${privacy.description.length}: ${privacy.description}`,
    );
});

test('the footer of the page and of About link to it', () => {
    const about = parseHtml(renderPage(aboutPages()[0], site, { stylesheet: '/s.css' }));
    for (const page of [doc, about]) assert.equal(page.querySelector(`footer a[href="${PRIVACY_PATH}"]`)?.textContent, 'Privacy');
    assert.ok(about.querySelector(`main a[href="${PRIVACY_PATH}"]`), 'About’s saving section links it');
});

test('the run note’s list is every field the game sends, and no other', () => {
    const note: RunNote = {
        id: '5b6f1c2a-8d3e-4a9b-b7c4-2e1f0a9d8c7b', slot: 1, dungeon: 'tiny-woods', seed: 7, account: null, mode: 'expedition',
        team: 2, level: 6, first: true, again: true, floor: 3, boss: false, players: 1, sec: 60, requestDone: false, at: 1_000, end: 'lost',
        hit: ['starvation'], carried: { oran_berry: 3 }, used: { oran_berry: 1 },
    };
    // A guest's, first and counted before: every optional field is on it.
    const [waiting] = settlePlayNumbers({ open: [note], waiting: [], counts: {} }, 1_000).waiting;
    const sent = parsePlayMessage({ ...waiting.message, ago: 0 });
    assert.ok(sent, 'the server would read it');
    assert.deepEqual(Object.keys(RUN_NOTE_LINES).sort(), Object.keys(sent).sort());
    for (const line of Object.values(RUN_NOTE_LINES)) assert.ok(items('play-data').includes(line), line);
});

test('the minigame note’s list is every field such a note can have, and no other', () => {
    assert.deepEqual(Object.keys(MINIGAME_NOTE_LINES).sort(), Object.keys(PlayMinigameMessageSchema.shape).sort());
    for (const line of Object.values(MINIGAME_NOTE_LINES)) assert.ok(items('play-data').includes(line), line);
});

test('the bug report’s list is every part of its diagnostics', () => {
    assert.deepEqual(Object.keys(BUG_REPORT_LINES).sort(), Object.keys(BugReportDiagnosticsSchema.shape).sort());
    for (const line of Object.values(BUG_REPORT_LINES)) assert.ok(items('bug-reports').includes(line), line);
});

test('the device section keeps to what About says', () => {
    assert.ok(DEVICE_NOTE.includes(`${DEVICE_RETENTION_DAYS} days`));
    assert.match(text(section('device').textContent), new RegExp(`deleted ${DEVICE_RETENTION_DAYS} days after you last play on that device`));
});

test('it says how long play data is kept, how to turn it off and that a browser can ask', () => {
    const said = text(section('play-data').textContent);
    assert.match(said, /with your account for 90 days/);
    assert.match(said, /for 400 days/);
    assert.match(said, /Settings, then Account, and turn off “Share play data”/);
    assert.match(said, /Global Privacy Control/);
});

test('it says what is kept of a reported chat line or café name (approved word for word by the owner, 2026-12-30)', () => {
    assert.ok(
        text(section('chat').textContent).includes(
            'If you report a chat line or a café name, we keep those words for 90 days, with who wrote them, who reported them, and where and when. Only staff can read them. We keep them for the full 90 days even if an account is deleted. We never keep the lines around them. Our server’s log also keeps a fingerprint of the words.',
        ),
    );
});

test('deletion is asked for on the game’s Discord', () => {
    assert.ok(section('delete').querySelector(`a[href="${DISCORD_INVITE}"]`));
});

test('every section is headed, and every link resolves', () => {
    for (const s of doc.querySelectorAll('main section')) assert.ok(doc.getElementById(s.getAttribute('aria-labelledby')!));
    for (const a of doc.querySelectorAll('main a')) {
        const href = a.getAttribute('href')!;
        assert.ok(href === DISCORD_INVITE || site.has(href), href);
    }
});
