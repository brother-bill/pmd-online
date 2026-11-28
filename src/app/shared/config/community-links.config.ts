import { InjectionToken } from '@angular/core';

/**
 * Where the game's community lives outside the game: the Minecraft server
 * players join and Bill's Discord server. Settings shows them in its
 * Minecraft and Discord sections (owner, 2026-11-28). A value left empty
 * shows nothing, never a guess.
 *
 * Both values are copies of the ones tahatime.com already publishes for the
 * same server, so a change to one is a change to both
 * (`community-links.config.spec.ts` compares them when the superproject is
 * checked out beside this app):
 *
 * - `minecraftHost`: client-time's `environment.minecraftServerAddress`, the
 *   join address "as approved for publication" (the playit.gg tunnel, owner
 *   2026-10-16). `minecraftVersion` is what that server answered a server
 *   list ping with on the same day (1.21.1), and client-time's Play page
 *   says it is Java Edition only.
 * - `discordInvite`: client-time's `MINECRAFT_DISCORD_INVITE`, Bill's server
 *   (#1670). Its name is `server.name` in the discord-bot's
 *   `servers/home.yaml`, the server as code, so a rename there is a rename
 *   here.
 *
 * The Twitch section links an account; it has no channel to link, so there
 * is no Twitch value here.
 */
export interface CommunityLinks {
    /** The address typed into Minecraft's Add Server, port included. */
    readonly minecraftHost: string;
    /** The Minecraft: Java Edition version to join with; empty says no version. */
    readonly minecraftVersion: string;
    /** A permanent invite, `https://discord.gg/<code>`. */
    readonly discordInvite: string;
    /** The Discord server's own name, which the link is labeled with. */
    readonly discordServerName: string;
}

export const COMMUNITY_LINKS_CONFIG: CommunityLinks = {
    minecraftHost: 'search-literary.gl.at.ply.gg:59497',
    minecraftVersion: '1.21.1',
    discordInvite: 'https://discord.gg/BqnuTmfHJH',
    discordServerName: "Bill's server",
};

/** A token rather than a direct read, so a spec can supply other values (or none). */
export const COMMUNITY_LINKS = new InjectionToken<CommunityLinks>('COMMUNITY_LINKS', {
    providedIn: 'root',
    factory: () => COMMUNITY_LINKS_CONFIG,
});

/** A Minecraft address: a host name (or IP), optionally `:port`. Anything else shows nothing. */
const MINECRAFT_HOST = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?(?::\d{1,5})?$/;

/** Discord's own invite hosts over https, one invite code. Anything else shows nothing. */
const DISCORD_INVITE = /^https:\/\/(?:discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]{2,32}$/;

/** The address to show, or null when there is none (or it is not an address). */
export function minecraftHostToShow(links: CommunityLinks): string | null {
    const host = links.minecraftHost.trim();
    return MINECRAFT_HOST.test(host) ? host : null;
}

/** The invite to link, or null when there is none (or it is not a Discord invite). */
export function discordInviteToShow(links: CommunityLinks): string | null {
    const invite = links.discordInvite.trim();
    return DISCORD_INVITE.test(invite) && links.discordServerName.trim() !== '' ? invite : null;
}
