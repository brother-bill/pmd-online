import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    COMMUNITY_LINKS_CONFIG,
    type CommunityLinks,
    DISCORD_FEEDBACK_FORUM_URL,
    discordInviteToShow,
    minecraftHostToShow,
    webPageToShow,
} from './community-links.config';

/**
 * The community links Settings shows: what counts as a value to show, and
 * the shipped values held equal to the copies the rest of the superproject
 * publishes (tahatime.com's Minecraft pages, the Discord server as code).
 *
 * Those copies live in the superproject, so the comparisons are an optional
 * superproject probe, like content-security-policy.spec.ts: the one path
 * asked about outside this app is `deploy/registry.yaml`, which says whether
 * the superproject is there. Alone (the public pmd-online repository, the
 * nightly's standalone clone) it is not, nothing beside the app is touched,
 * and only the shapes are checked. Inside the superproject the files are
 * read unconditionally, so a moved or missing one fails here instead of
 * skipping in silence.
 */

const ROOT = resolve(process.cwd(), '../..');
/** The superproject root when this app is checked out inside it, else null. */
const SUPERPROJECT = existsSync(resolve(ROOT, 'deploy/registry.yaml')) ? ROOT : null;
const CLIENT_TIME_ENV = resolve(ROOT, 'apps/client-time/src/environments/environment.prod.ts');
const CLIENT_TIME_PATHS = resolve(ROOT, 'apps/client-time/src/app/app.paths.ts');
const DISCORD_HOME = resolve(ROOT, 'apps/discord-bot/servers/home.yaml');
const DISCORD_HOME_LOCK = resolve(ROOT, 'apps/discord-bot/servers/home.lock.json');

const links = (over: Partial<CommunityLinks>): CommunityLinks => ({ ...COMMUNITY_LINKS_CONFIG, ...over });

describe('community links', () => {
    it('ships an address and an invite that are shown', () => {
        expect(minecraftHostToShow(COMMUNITY_LINKS_CONFIG)).toBe(COMMUNITY_LINKS_CONFIG.minecraftHost);
        expect(discordInviteToShow(COMMUNITY_LINKS_CONFIG)).toBe(COMMUNITY_LINKS_CONFIG.discordInvite);
    });

    it('shows nothing for an empty value, never a placeholder', () => {
        expect(minecraftHostToShow(links({ minecraftHost: '' }))).toBeNull();
        expect(minecraftHostToShow(links({ minecraftHost: '   ' }))).toBeNull();
        expect(discordInviteToShow(links({ discordInvite: '' }))).toBeNull();
        expect(discordInviteToShow(links({ discordServerName: '' }))).toBeNull();
    });

    it('takes a host with or without a port, and nothing that is not one', () => {
        expect(minecraftHostToShow(links({ minecraftHost: 'mc.example.com' }))).toBe('mc.example.com');
        expect(minecraftHostToShow(links({ minecraftHost: '203.0.113.7:25565' }))).toBe('203.0.113.7:25565');
        expect(minecraftHostToShow(links({ minecraftHost: 'https://mc.example.com' }))).toBeNull();
        expect(minecraftHostToShow(links({ minecraftHost: 'mc example' }))).toBeNull();
    });

    it("links only Discord's own invite hosts, over https", () => {
        expect(discordInviteToShow(links({ discordInvite: 'https://discord.com/invite/abc123' }))).toBe(
            'https://discord.com/invite/abc123',
        );
        expect(discordInviteToShow(links({ discordInvite: 'http://discord.gg/abc123' }))).toBeNull();
        expect(discordInviteToShow(links({ discordInvite: 'https://discord.gg.example.com/abc123' }))).toBeNull();
        expect(discordInviteToShow(links({ discordInvite: 'javascript:alert(1)' }))).toBeNull();
    });

    it('ships the modpack and wiki pages as https pages on tahatime.com', () => {
        expect(webPageToShow(COMMUNITY_LINKS_CONFIG.minecraftModpackUrl)).toBe('https://tahatime.com/minecraft/play');
        expect(webPageToShow(COMMUNITY_LINKS_CONFIG.minecraftWikiUrl)).toBe('https://tahatime.com/minecraft/wiki');
    });

    it('links only https pages, never another scheme or a non-URL', () => {
        expect(webPageToShow('  https://example.com/a  ')).toBe('https://example.com/a');
        expect(webPageToShow('')).toBeNull();
        expect(webPageToShow('http://example.com/a')).toBeNull();
        expect(webPageToShow('javascript:alert(1)')).toBeNull();
        expect(webPageToShow('/minecraft/wiki')).toBeNull();
        expect(webPageToShow('https://user:pass@example.com/')).toBeNull();
    });

    it.runIf(SUPERPROJECT)("are tahatime.com's own Play and Wiki routes", () => {
        const source = readFileSync(CLIENT_TIME_PATHS, 'utf8');
        const path = (key: string) => new RegExp(`\\b${key}:\\s*'([^']+)'`).exec(source)?.[1];
        expect(new URL(COMMUNITY_LINKS_CONFIG.minecraftModpackUrl).pathname).toBe(`/${path('minecraftPlay')}`);
        expect(new URL(COMMUNITY_LINKS_CONFIG.minecraftWikiUrl).pathname).toBe(`/${path('minecraftWiki')}`);
    });

    it.runIf(SUPERPROJECT)("is tahatime.com's published join address", () => {
        const source = readFileSync(CLIENT_TIME_ENV, 'utf8');
        expect(source).toMatch(/minecraftServerAddress:\s*'([^']+)'/);
        expect(/minecraftServerAddress:\s*'([^']+)'/.exec(source)?.[1]).toBe(COMMUNITY_LINKS_CONFIG.minecraftHost);
    });

    it.runIf(SUPERPROJECT)("is tahatime.com's Discord invite", () => {
        // client-time keeps its community links in one `communityLinks` block
        // of its environment files (singularity #1864).
        const source = readFileSync(CLIENT_TIME_ENV, 'utf8');
        expect(/discordInvite:\s*'([^']+)'/.exec(source)?.[1]).toBe(COMMUNITY_LINKS_CONFIG.discordInvite);
    });

    it('links the feedback forum as a Discord channel, over https', () => {
        expect(DISCORD_FEEDBACK_FORUM_URL).toMatch(/^https:\/\/discord\.com\/channels\/\d{17,20}\/\d{17,20}$/);
    });

    it.runIf(SUPERPROJECT)("is the #feedback forum of the server as code, by the ids its plan keeps", () => {
        const [guild, channel] = new URL(DISCORD_FEEDBACK_FORUM_URL).pathname.split('/').slice(2);
        const home = readFileSync(DISCORD_HOME, 'utf8');
        expect(/^guild_id:\s*"(\d+)"/m.exec(home)?.[1]).toBe(guild);
        expect(home).toMatch(/^\s+pmd-feedback:\n\s+type: forum\n\s+name: feedback$/m);
        const lock = JSON.parse(readFileSync(DISCORD_HOME_LOCK, 'utf8')) as { channels: Record<string, string> };
        expect(lock.channels['pmd-feedback']).toBe(channel);
    });

    it.runIf(SUPERPROJECT)("is labeled with the server's name from its server as code", () => {
        const source = readFileSync(DISCORD_HOME, 'utf8');
        const name = /^server:\n\s+name:\s*(.+?)\s*(?:#.*)?$/m.exec(source)?.[1];
        expect(name).toBe(COMMUNITY_LINKS_CONFIG.discordServerName);
    });
});
