import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    COMMUNITY_LINKS_CONFIG,
    type CommunityLinks,
    discordInviteToShow,
    minecraftHostToShow,
    webPageToShow,
} from './community-links.config';

/**
 * The community links Settings shows: what counts as a value to show, and
 * the shipped values held equal to the copies the rest of the superproject
 * publishes (tahatime.com's Minecraft pages, the Discord server as code).
 * In a checkout of this app alone those files are not there, and only the
 * shapes are checked.
 */

const ROOT = resolve(process.cwd(), '../..');
const CLIENT_TIME_ENV = resolve(ROOT, 'apps/client-time/src/environments/environment.prod.ts');
const CLIENT_TIME_PATHS = resolve(ROOT, 'apps/client-time/src/app/app.paths.ts');
const DISCORD_HOME = resolve(ROOT, 'apps/discord-bot/servers/home.yaml');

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

    it.runIf(existsSync(CLIENT_TIME_PATHS))("are tahatime.com's own Play and Wiki routes", () => {
        const source = readFileSync(CLIENT_TIME_PATHS, 'utf8');
        const path = (key: string) => new RegExp(`\\b${key}:\\s*'([^']+)'`).exec(source)?.[1];
        expect(new URL(COMMUNITY_LINKS_CONFIG.minecraftModpackUrl).pathname).toBe(`/${path('minecraftPlay')}`);
        expect(new URL(COMMUNITY_LINKS_CONFIG.minecraftWikiUrl).pathname).toBe(`/${path('minecraftWiki')}`);
    });

    it.runIf(existsSync(CLIENT_TIME_ENV))("is tahatime.com's published join address", () => {
        const source = readFileSync(CLIENT_TIME_ENV, 'utf8');
        expect(source).toMatch(/minecraftServerAddress:\s*'([^']+)'/);
        expect(/minecraftServerAddress:\s*'([^']+)'/.exec(source)?.[1]).toBe(COMMUNITY_LINKS_CONFIG.minecraftHost);
    });

    it.runIf(existsSync(CLIENT_TIME_ENV))("is tahatime.com's Discord invite", () => {
        // client-time keeps its community links in one `communityLinks` block
        // of its environment files (singularity #1864).
        const source = readFileSync(CLIENT_TIME_ENV, 'utf8');
        expect(/discordInvite:\s*'([^']+)'/.exec(source)?.[1]).toBe(COMMUNITY_LINKS_CONFIG.discordInvite);
    });

    it.runIf(existsSync(DISCORD_HOME))("is labeled with the server's name from its server as code", () => {
        const source = readFileSync(DISCORD_HOME, 'utf8');
        const name = /^server:\n\s+name:\s*(.+?)\s*(?:#.*)?$/m.exec(source)?.[1];
        expect(name).toBe(COMMUNITY_LINKS_CONFIG.discordServerName);
    });
});
