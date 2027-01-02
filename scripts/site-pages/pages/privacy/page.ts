/**
 * `/privacy/` (#8216): what the game stores and counts, in plain words. The
 * footer of every page links here, and so does Settings under "Share play
 * data", whose own line says no more on purpose: the list is this page's.
 *
 * Every sentence states what the code does today. A change to what is sent,
 * kept or shown changes this page in the same pull request. Where a fact has
 * a value or a list in this repository it is read from there, or `page.spec.ts`
 * holds the two together (the notes' fields, the bug report's parts). The
 * server's own numbers are the constants below.
 *
 * Its words are the owner's to approve. English only.
 */
import { PLAY_NUMBERS_LIMITS, SAVE_SLOT_IDS, WORLD_RECENT_CHAT_MAX, WORLD_RECENT_CHAT_MAX_AGE_MS, type BugReportDiagnostics, type PlayMinigameMessage, type PlayRunMessage } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { COMMUNITY_LINKS_CONFIG } from '../../../../src/app/shared/config/community-links.config.ts';
import { html, type Html } from '../../core/html.ts';
import type { SiteContext, SitePage } from '../../core/page.ts';
import { ABOUT_PATH, PRIVACY_PATH } from '../../core/site.ts';
import { DEVICE_RETENTION_DAYS } from '../about/page.ts';

/** Days the server keeps a save's dated older copies. */
export const SAVE_COPY_DAYS = 14;

/** Days within which the server has deleted an open tab's random number: a day's set goes 48 hours after its last beat. */
export const TAB_NUMBER_DAYS = 3;

/** The session cookies' lives: the short one, the one that renews it, and the longest a sign-in lasts. */
export const SESSION_COOKIES = { shortMinutes: 15, renewDays: 7, longestDays: 30 } as const;

/** Minutes a cookie that guards a sign-in in progress lasts. */
export const SIGN_IN_COOKIE_MINUTES = 10;

/**
 * What the note about a finished run says, field by field. `page.spec.ts`
 * fails when the game sends a field that is not here.
 */
export const RUN_NOTE_LINES: Readonly<Record<keyof PlayRunMessage, string>> = {
    mode: 'What kind of run it was, such as a story run, a rescue or a raid.',
    dungeon: 'Which dungeon.',
    end: 'How it ended: cleared, finished a request or a rescue, lost, gave up, or left and not picked up again.',
    floor: 'The floor it ended on.',
    boss: 'Whether that was the boss’s floor.',
    players: 'How many players were in the party.',
    team: 'How many Pokémon you brought.',
    level: 'Their average level.',
    sec: 'How many seconds you played.',
    first: 'Whether you had cleared that dungeon before.',
    hit: 'If you lost: what dealt the last hit, such as a kind of Pokémon and its move, a trap or hunger.',
    items: 'How many of 24 common items, such as Oran Berries, you took along and how many you used.',
    again: 'Whether the same run was counted before, for example when a rescue brought it back.',
    nth: 'Whether it was your first, second or later run there that day, on that device.',
    ago: 'How long ago the run ended.',
    guest: 'Whether you played signed out.',
    id: 'A random number for the note, so a note sent twice counts once.',
};

/** The same for the note about a visit to a minigame. */
export const MINIGAME_NOTE_LINES: Readonly<Record<keyof PlayMinigameMessage, string>> = {
    game: 'Which minigame.',
    end: 'How it went: won, lost, drawn, finished with no winner, or left early.',
    rounds: 'How many rounds you finished.',
    players: 'How many players took part.',
    sec: 'How many seconds you played.',
    nth: 'Whether it was your first, second or later visit there that day, on that device.',
    ago: 'How long ago the visit ended.',
    guest: 'Whether you played signed out.',
    id: 'A random number for the note, so a note sent twice counts once.',
};

/** What a bug report carries beside the player's own words, by part of its diagnostics. */
export const BUG_REPORT_LINES: Readonly<Record<keyof BugReportDiagnostics, string>> = {
    build: 'The game’s version.',
    screen: 'Where you are in the game.',
    run: 'The dungeon, floor and number of items, the number the floor was built from and the tile you stand on, if you are in a run.',
    sync: 'Whether you are signed in, and when your cloud save last went up.',
    errors: 'The last few error messages.',
    device: 'Your browser, system, screen size and language, and whether you use a phone, a tablet or a computer.',
    chat: 'Whether you have the chat yet, and whether you show or hide it.',
    connection: 'How your online connection is doing. Other players appear only as P1, P2 and so on.',
};

const DEVICE_LINES: readonly string[] = [
    'Your browser and its version.',
    'Your system and its version.',
    'Whether it is a phone, a tablet or a computer.',
    'The rough size of the game’s window, and how sharp your screen is.',
    'Your graphics card’s name.',
    'Whether you have a touch screen, and whether you had a controller connected.',
    'Your 2D or 3D setting and the game’s version.',
    'When we first and last saw that device.',
];

const list = (lines: readonly string[]): Html => html`<ul>
${lines.map(line => html`<li>${line}</li>
`)}</ul>`;

/** The game's Discord, the one place to ask. */
export const DISCORD_INVITE = COMMUNITY_LINKS_CONFIG.discordInvite;

function body(site: SiteContext): Html {
    const { historyLinesPerFriend, historyMaxConversations } = BALANCE.friendMessages;
    const discord = html`<a href="${DISCORD_INVITE}">our Discord</a>`;
    return html`<p class="site-lede">This page says what ${site.link(ABOUT_PATH, 'PMD Online')} stores, what it counts and who can see it.</p>
<section aria-labelledby="short">
<h2 id="short">In short</h2>
<ul>
<li>You can play without an account. Your save then stays in your browser.</li>
<li>If you sign in, our server keeps your account and a copy of your save.</li>
<li>When a dungeon run ends, the game sends a short note about it. You can turn that off.</li>
<li>In a party, the other players’ devices can see your network address.</li>
<li>There are no ads, and no ad or analytics scripts from other companies.</li>
</ul>
</section>
<section aria-labelledby="guests">
<h2 id="guests">Playing as a guest</h2>
<p>Your save stays in your browser. We do not get a copy.</p>
<p>Our server does get two random numbers, to count players:</p>
<ul>
<li>One is made when your game first saves. We keep it with the time we first saw it. It has no end date.</li>
<li>One is made for each open tab, and sent about once a minute while you play. It is deleted within ${TAB_NUMBER_DAYS} days.</li>
</ul>
<p>Neither says who you are. If you sign in later, the first one is linked to your account. Players who are signed in have both numbers too.</p>
<p>A guest’s game can also send play data, error reports and bug reports. They are described below.</p>
</section>
<section aria-labelledby="account">
<h2 id="account">Your account</h2>
<p>You sign in with Google, Twitch or Discord. We never see your password. We keep:</p>
<ul>
<li>Your name and email address, as that service gives them to us.</li>
<li>Your id there, and your username on Twitch or Discord.</li>
<li>When you linked it, and which of our sites the account was made on.</li>
<li>Your display name, if you choose one in the game.</li>
<li>When you accepted the notice about online play.</li>
</ul>
<p>Other players do not see your email address or the name from your sign-in service. They see a made-up name and number, or the display name you chose.</p>
<p>If you link Discord, the game reads your roles on our Discord server to show badges. If you link Minecraft, we keep your Minecraft name and player id.</p>
</section>
<section aria-labelledby="saves">
<h2 id="saves">Cloud saves and online play</h2>
<p>While you are signed in, our server keeps a copy of your save. That is your whole game: your team, items, story and the settings saved with it. You have ${SAVE_SLOT_IDS.length} save slots.</p>
<p>We also keep older copies, so a lost game can be brought back. Dated copies are deleted after ${SAVE_COPY_DAYS} days. A few more stay with your save and have no end date.</p>
<p>Online saves are scanned for unusual activity. The game tells you so before you first play online.</p>
<p>Online features keep records with your account. These are things like your friends, the players you blocked, your Guild, gifts, trades, rescues, challenge results and your home. If you suggest new words for the story, we keep those too.</p>
<p>In Settings you can download your save, or reset it. A reset empties the slot. Older copies stay as described above.</p>
</section>
<section aria-labelledby="device">
<h2 id="device">Your device</h2>
<p>When you are signed in, the game tells our server what you play on:</p>
${list(DEVICE_LINES)}
<p>This helps us fix problems on the devices players use. It is kept with your account and deleted ${DEVICE_RETENTION_DAYS} days after you last play on that device. Members of your Guild can see when you were last online, to the hour. They cannot see this list.</p>
</section>
<section aria-labelledby="play-data">
<h2 id="play-data">Play data</h2>
<p>When a dungeon run is over, the game sends a short note about it. It helps us find what is too hard or broken. The note says:</p>
${list(Object.values(RUN_NOTE_LINES))}
<p>When you leave a minigame you played, such as Fishing or the Colosseum, the game sends a note too. It says:</p>
${list(Object.values(MINIGAME_NOTE_LINES))}
<p>Neither note holds your name, your Pokémon’s names, chat, other players’ names or your device. They decide no reward and no ban.</p>
<ul>
<li><strong>Signed in:</strong> we keep the note with your account for ${PLAY_NUMBERS_LIMITS.resultDays} days.</li>
<li><strong>Guest:</strong> we add it to totals and do not keep the note.</li>
<li><strong>Totals:</strong> these are counts for each day, dungeon, floor and minigame. They name nobody. We keep them for ${PLAY_NUMBERS_LIMITS.totalDays} days.</li>
</ul>
<h3 id="play-data-off">How to turn it off</h3>
<p>Open Settings, then Account, and turn off “Share play data”. Nothing more is noted or sent from that browser, and notes still waiting there are deleted. Notes we already have stay until their ${PLAY_NUMBERS_LIMITS.resultDays} days are over. The switch is for one browser, so set it on each one you use.</p>
<p>If your browser sends the Global Privacy Control signal, play data is off until you turn it on.</p>
</section>
<section aria-labelledby="errors">
<h2 id="errors">Error reports</h2>
<p>When something in the game breaks, the game sends an error report to Sentry, a company that collects them for us. It says:</p>
${list([
        'What went wrong, and where in the game’s code.',
        'The game’s version and the address of the page.',
        'Your browser, system, language and time zone.',
        'What the game was doing, such as which screen was open or how a party connection went.',
    ])}
<p>Some reports hold small pieces of game data that show what broke. We do not add your name, email address or account number. The reports pass through our own server, so Sentry does not get your network address from them.</p>
<p>When our server itself fails, it also reports to Sentry. That report can hold the request that failed and your network address.</p>
<p>“Share play data” does not turn error reports off.</p>
</section>
<section aria-labelledby="bug-reports">
<h2 id="bug-reports">Bug reports you send</h2>
<p>“Report a bug” sends only when you press Send. The form shows what goes with your words:</p>
${list([
        'Your account number, or “guest”.',
        ...Object.values(BUG_REPORT_LINES),
    ])}
<p>The game takes out email addresses and sign-in codes it finds in the text. We keep the report so we can work on it. It has no end date. If our server cannot take it, it goes to Sentry instead.</p>
</section>
<section aria-labelledby="chat">
<h2 id="chat">Chat and safety</h2>
<ul>
<li><strong>Party chat</strong> goes from player to player. Our servers do not keep it.</li>
<li><strong>Chat in Zosma</strong>, the shared town, goes through our server. It holds the last ${WORLD_RECENT_CHAT_MAX} lines of each place for up to ${WORLD_RECENT_CHAT_MAX_AGE_MS / 60_000} minutes, to show people who walk in. It does not save them.</li>
<li><strong>Messages to friends</strong> go through our server, which does not save them. Your own browser keeps up to ${historyLinesPerFriend} lines for each of ${historyMaxConversations} friends. So does your friend’s.</li>
<li><strong>Guild chat</strong> goes through our server and is not saved.</li>
</ul>
<p>If you report a chat line or a café name, we keep those words for 90 days, with who wrote them, who reported them, and where and when. Only staff can read them. We keep them for the full 90 days even if an account is deleted. We never keep the lines around them. Our server’s log also keeps a fingerprint of the words.</p>
<p>If you report a player, we keep who reported whom, the reason and your note. Only staff can read it, and the player is not told. These reports have no end date, and we keep them even if an account is deleted. We also keep warnings and bans.</p>
</section>
<section aria-labelledby="parties">
<h2 id="parties">Parties and your network address</h2>
<p>In a party, players’ devices connect straight to each other where they can. This means the other devices in your party can see your network address (IP address), and yours can see theirs. An address can show roughly where you are and who your internet provider is. Join parties only with people you are happy to share that with.</p>
<p>Sparring, games at a table and visiting a home together work the same way.</p>
<p>Other servers help a party connect, and they see your network address too:</p>
<ul>
<li>Public relays run by other people help the devices find each other. The connection details that pass through them are encrypted.</li>
<li>Servers from Google and Cloudflare tell your device what its own address is.</li>
<li>Our own relay carries the party when no direct way works. It cannot read what it carries.</li>
</ul>
<p>Zosma goes through our server, so the players you meet there do not get your address. They do if you join a party together.</p>
</section>
<section aria-labelledby="browser">
<h2 id="browser">Cookies and browser storage</h2>
<p>We set cookies only for signing in:</p>
<ul>
<li>One proves you are signed in. It lasts ${SESSION_COOKIES.shortMinutes} minutes.</li>
<li>One renews it. It lasts ${SESSION_COOKIES.renewDays} days, and a sign-in lasts ${SESSION_COOKIES.longestDays} days at most.</li>
<li>Short ones protect you while you sign in or link an account. They last up to ${SIGN_IN_COOKIE_MINUTES} minutes.</li>
</ul>
<p>The sign-in window loads Google’s button from Google. Google may use cookies of its own there.</p>
<p>The game also uses your browser’s storage. It holds your save, your settings, the random numbers above, your messages with friends, play data waiting to be sent, the party to go back to and which account signed in last. It also holds game files, so the game loads faster.</p>
<p>Clearing the site’s data in your browser deletes all of this. If you play as a guest, that deletes your save.</p>
</section>
<section aria-labelledby="who">
<h2 id="who">Who else handles your data</h2>
<ul>
<li><strong>The people who run the game</strong> can open your account. They can see your name, email address, saves, devices, play data and reports.</li>
<li><strong>Cloudflare</strong> delivers the game’s pages and files, so it handles your network address.</li>
<li><strong>Sentry</strong> gets the error reports described above.</li>
<li><strong>Google, Twitch or Discord</strong> knows that you signed in, if you used it.</li>
</ul>
<p>Our server also uses your network address to stop floods of requests. We do not keep it with your account.</p>
</section>
<section aria-labelledby="delete">
<h2 id="delete">Asking us to delete your data</h2>
<p>The game has no button to delete an account yet. Ask on ${discord}. A person does it by hand. Give your player name and number from Settings. Do not post your email address where others can read it.</p>
<p>Deleting an account today closes it, and deletes its device list and its run notes. Your name, email address, saves and other records are not erased by that step. If you want those erased too, say so when you ask.</p>
<p>Guests can delete their save by clearing the site’s data in their browser.</p>
<p>Questions about this page are welcome on ${discord} too.</p>
</section>
`;
}

export function pages(): SitePage[] {
    return [
        {
            path: PRIVACY_PATH,
            title: 'Privacy: what PMD Online stores and counts',
            description:
                'What PMD Online stores and counts, in plain words: accounts, cloud saves, play data, error reports, chat, parties, cookies, and how to ask for deletion.',
            h1: 'Privacy',
            body,
        },
    ];
}
