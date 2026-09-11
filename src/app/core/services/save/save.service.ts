import { Injectable, inject } from '@angular/core';
import type { MangoQuerySelector, MangoQuerySortPart } from 'rxdb';
import type { Mission, PmdSaveBlob, RegisterOrigin, Withdrawal } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import type {
    PmdHome,
    PmdMissionDoc,
    PmdMissionStatus,
    PmdProfile,
    PmdRosterEntry,
    PmdTownRecords,
    RosterOrigin,
} from '../database/database.service';
import { BLOB_CARRIES_BANK_MONEY } from '../../../shared/lib/market/blob-capabilities';
import { BALANCE, MARKET_UI } from '../../../shared/config/balance.config';
import {
    applyRosterQuery,
    buildRosterSelector,
    clampPage,
    pageCountFor,
    rosterMangoSort,
} from '../../../shared/lib/roster/roster-query';
import type { RosterPage, RosterQuery } from '../../../shared/lib/roster/roster-query';
import { resolveSpeciesFilter } from '../../../shared/lib/roster/species-filter';
import type { YardRecords } from '../../../shared/lib/minigames/yard-tickets';
import { emptyYardRecords } from '../../../shared/lib/minigames/yard-tickets';
import {
    getPMDSpriteInfo,
    getPMDSpecies,
    gummiIqGain,
    clampIq,
    rollGender,
} from '../../../shared/lib/pokemon-data';
import { getItemDef } from '../../../shared/config/item-registry';
import { rankForRp, tiersCrossed } from '../../../shared/lib/dungeon/progression';
import type { RankTier } from '../../../shared/config/rank.config';
import { MAX_PARTY_SLOT, nextPartySlot } from './party-slots';
import { raidClaimFlag } from '../../../shared/config/raid-config';
import type { TicketActivity, TicketLedger } from '../../../shared/lib/multiplayer/dojo-tickets';
import { canSpendTicket, ledgerForDay, spendTicket } from '../../../shared/lib/multiplayer/dojo-tickets';

const PROFILE_ID = 'main';
const TOWN_RECORDS_ID = 'main';

/** Why a Set-free was refused — the UI turns this into the keyed line. */
export type ReleaseRefusal = 'hero' | 'partner' | 'missing';

export interface ReleaseOutcome {
    /** Entries actually removed from the roster. */
    freed: PmdRosterEntry[];
    /** Entries left alone, with the reason the player is owed. */
    refused: { id: string; reason: ReleaseRefusal }[];
}

/**
 * The register's wire vocabulary (doc 28 `RegisterOrigin`) mapped onto the
 * roster's (doc 28 §3 `RosterOrigin`). They describe the same fact from two
 * sides — how the server minted it, and how it joined your team — and the
 * Trade Post is the one place both are in scope at once.
 *
 * 'vault', 'event' and 'filed' have no roster equivalent: they say the server
 * granted it, not how it was earned, which is exactly what 'unfiled' means.
 */
export function rosterOriginFor(origin: RegisterOrigin): RosterOrigin {
    switch (origin) {
        case 'starter':
            return 'quiz';
        case 'partner':
            return 'partner';
        case 'raid':
            return 'raid';
        case 'recruit':
            return 'wild';
        default:
            return 'unfiled';
    }
}

/**
 * What a Trade Post withdrawal did to the save (doc 24 §5). Never an
 * exception: an unplaceable good leaves the Vault untouched and is reported
 * so Pelipper can say why.
 */
export type VaultWithdrawalOutcome =
    | {
          applied: false;
          /**
           * 'duplicate' — this ack id already landed here (retry / replay);
           * 'poke-gated' — the sync blob can't carry bankMoney yet (doc 21 M-A);
           * 'unsupported-item' — this build's registry has no such item.
           */
          reason: 'duplicate' | 'poke-gated' | 'unsupported-item';
      }
    | { applied: true; kind: 'item'; itemId: string; toBag: number; toStorage: number }
    | { applied: true; kind: 'pokemon'; rosterId: string }
    | { applied: true; kind: 'poke'; amount: number; bankMoney: number };

/**
 * Single choke point for all save writes (doc 09 §1) so the M5 server-sync
 * hooks land in one place. Client-authoritative RxDB underneath.
 */
@Injectable({ providedIn: 'root' })
export class SaveService {
    private readonly db = inject(DatabaseService);

    // ─── profile ───

    async getProfile(): Promise<PmdProfile> {
        const collections = await this.db.collections();
        const existing = await collections.pmdProfile.findOne(PROFILE_ID).exec();
        if (existing) return existing.toJSON() as PmdProfile;
        const fresh: PmdProfile = {
            id: PROFILE_ID,
            teamName: 'Rescue Team',
            quizCompletedAt: null,
            quizNature: null,
            money: 0,
            rankPoints: 0,
            storyFlags: {},
            updatedAt: new Date().toISOString(),
        };
        await collections.pmdProfile.insert(fresh);
        return fresh;
    }

    async updateProfile(patch: Partial<Omit<PmdProfile, 'id'>>): Promise<PmdProfile> {
        const collections = await this.db.collections();
        const current = await this.getProfile();
        const updated: PmdProfile = {
            ...current,
            ...patch,
            id: PROFILE_ID,
            updatedAt: new Date().toISOString(),
        };
        await collections.pmdProfile.upsert(updated);
        return updated;
    }

    /** One-shot story/cutscene gates (doc 13) — persisted on the profile. */
    async getStoryFlag(flag: string): Promise<boolean> {
        const profile = await this.getProfile();
        return profile.storyFlags[flag] === true;
    }

    async setStoryFlag(flag: string, value = true): Promise<void> {
        const profile = await this.getProfile();
        await this.updateProfile({ storyFlags: { ...profile.storyFlags, [flag]: value } });
    }

    // ─── daily activity tickets (doc 25 §5) ───

    /**
     * Today's ticket ledger, rolled over if the stored one is from an older
     * day. Read-only — the rollover is not written back until something is
     * actually spent, so merely opening the Spar tab never touches the save.
     */
    async getTicketLedger(now = new Date()): Promise<TicketLedger> {
        const profile = await this.getProfile();
        return ledgerForDay(profile.activityTickets, now);
    }

    /**
     * Spend one shared ticket. Returns the ledger AFTER the attempt, plus
     * whether it went through — refused at the cap, and the refusal is the
     * ledger coming back unchanged, so a caller that ignores `spent` still
     * cannot push the count past the cap.
     */
    async spendActivityTicket(
        activity: TicketActivity,
        now = new Date(),
    ): Promise<{ ledger: TicketLedger; spent: boolean }> {
        const current = await this.getTicketLedger(now);
        if (!canSpendTicket(current)) return { ledger: current, spent: false };
        const next = spendTicket(current, activity);
        await this.updateProfile({ activityTickets: next });
        return { ledger: next, spent: true };
    }

    // ─── home (doc 22 §4: the west-road plot) ───

    /**
     * The singleton home doc. Reads never write: a missing doc returns the
     * bare default (no tier — the player has no home until Persian grants
     * the campsite and updateHome stamps tier 0).
     */
    async getHome(): Promise<PmdHome> {
        const collections = await this.db.collections();
        const existing = await collections.pmdHome.findOne('main').exec();
        if (existing) return existing.toJSON() as PmdHome;
        return { id: 'main' };
    }

    async updateHome(patch: Partial<Omit<PmdHome, 'id'>>): Promise<PmdHome> {
        const collections = await this.db.collections();
        const current = await this.getHome();
        const updated: PmdHome = {
            ...current,
            ...patch,
            id: 'main',
            updatedAt: new Date().toISOString(),
        };
        await collections.pmdHome.upsert(updated);
        return updated;
    }

    /**
     * Quiz completion (doc 09 §4): stamps quizCompletedAt once (retakes never
     * reset it) and adds the quiz's pick to the roster — the first-ever
     * starter becomes the team leader.
     *
     * The FIRST quiz also stamps the story cast's hero (doc 13 §13): the
     * roster id survives evolution, so the record does too. Retakes add
     * starters but never re-anchor the story.
     */
    async completeQuiz(nature: string, starterSpecies: string): Promise<PmdRosterEntry> {
        const profile = await this.getProfile();
        await this.updateProfile({
            quizCompletedAt: profile.quizCompletedAt ?? new Date().toISOString(),
            quizNature: nature,
        });
        const entry = await this.addToRoster(starterSpecies, 5, { origin: 'quiz' });
        if (!profile.heroRosterId) {
            await this.updateProfile({ heroRosterId: entry.id });
        }
        return entry;
    }

    /**
     * The one-time post-quiz partner pick (doc 13 §13): joins the roster AND
     * is recorded as the story Partner. Never re-stamped.
     */
    async recruitPartner(species: string): Promise<PmdRosterEntry> {
        const entry = await this.addToRoster(species, 5, { origin: 'partner' });
        const profile = await this.getProfile();
        if (!profile.partnerRosterId) {
            await this.updateProfile({ partnerRosterId: entry.id });
        }
        return entry;
    }

    async isQuizCompleted(): Promise<boolean> {
        const profile = await this.getProfile();
        return !!profile.quizCompletedAt;
    }

    // ─── roster ───

    async getRoster(): Promise<PmdRosterEntry[]> {
        const collections = await this.db.collections();
        const docs = await collections.pmdRoster.find().exec();
        return docs.map(d => d.toJSON() as PmdRosterEntry);
    }

    /**
     * Leader + partner, ordered by slot. Saves from before the cap dropped
     * to leader + 1 can hold members in out-of-range slots — those are
     * demoted to storage here (idempotent, fires once per legacy save).
     */
    async getParty(): Promise<PmdRosterEntry[]> {
        const roster = await this.getRoster();
        for (const member of roster.filter(r => r.partySlot > MAX_PARTY_SLOT)) {
            await this.updateRosterEntry(member.id, { partySlot: -1 });
            member.partySlot = -1;
        }
        return roster.filter(r => r.partySlot >= 0).sort((a, b) => a.partySlot - b.partySlot);
    }

    async getLeader(): Promise<PmdRosterEntry | undefined> {
        const roster = await this.getRoster();
        return roster.find(r => r.partySlot === 0);
    }

    /** How many Pokémon this player owns — the cap meter's numerator. */
    async getRosterCount(): Promise<number> {
        const collections = await this.db.collections();
        return collections.pmdRoster.count().exec();
    }

    /**
     * Roster cap (doc 28 §4): `BALANCE.rosterCap`, mirroring the contracts'
     * REGISTER_CONFIG.rosterCap. Every acquisition point asks BEFORE it takes
     * the Pokémon, so the refusal can name the remedy (Set free) instead of
     * dropping a recruit on the floor.
     */
    async getRosterUsage(): Promise<{ used: number; cap: number; free: number }> {
        const used = await this.getRosterCount();
        const cap = BALANCE.rosterCap;
        return { used, cap, free: Math.max(0, cap - used) };
    }

    /** Is there room for one more? False = the caller must refuse and say so. */
    async canAddToRoster(): Promise<boolean> {
        return (await this.getRosterCount()) < BALANCE.rosterCap;
    }

    async addToRoster(
        species: string,
        level: number,
        opts: {
            moves?: string[];
            isBossRecruit?: boolean;
            shiny?: boolean;
            toStorage?: boolean;
            /** How it joined (doc 28 §3); omitted reads as 'unfiled'. */
            origin?: RosterOrigin;
            /**
             * Use this id instead of a generated one — the Trade Post
             * withdrawal path passes the REGISTER uuid (doc 24 §3.5), which is
             * the same thing a mint receipt makes the primary key, so the same
             * registered mon can never exist twice under two local ids.
             * Re-adding an existing id is a no-op that returns the entry.
             */
            id?: string;
            /** Already sealed on arrival — a withdrawal is a registered row. */
            registered?: boolean;
            registeredAt?: string;
            gender?: 'M' | 'F';
            iq?: number;
            /**
             * The register's authoritative dex number. Withdrawals pass it
             * rather than letting the sprite table guess: the register owns
             * the immutable half of a registered mon, and a blob that
             * disagrees with it is refused at sync.
             */
            dexNo?: number;
            /** Carried over from a register mirror so a transfer keeps them. */
            xp?: number;
            heldItem?: string | null;
            statBoosts?: PmdRosterEntry['statBoosts'];
        } = {},
    ): Promise<PmdRosterEntry> {
        const collections = await this.db.collections();
        const roster = await this.getRoster();
        if (opts.id) {
            const existing = roster.find(r => r.id === opts.id);
            if (existing) return existing;
        }
        const slot = opts.toStorage ? -1 : nextPartySlot(roster.map(r => r.partySlot));
        const gender = opts.gender ?? rollGender(species);
        const entry: PmdRosterEntry = {
            id:
                opts.id ??
                `${species.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`,
            species,
            dexNo: opts.dexNo ?? (parseInt(getPMDSpriteInfo(species).spriteId, 10) || 0),
            level,
            xp: opts.xp ?? 0,
            moves: opts.moves ?? [],
            heldItem: opts.heldItem ?? null,
            partySlot: slot,
            isBossRecruit: opts.isBossRecruit ?? false,
            ...(opts.shiny ? { shiny: true } : {}),
            ...(gender ? { gender } : {}),
            ...(opts.iq ? { iq: opts.iq } : {}),
            ...(opts.statBoosts ? { statBoosts: opts.statBoosts } : {}),
            ...(opts.origin ? { origin: opts.origin } : {}),
            ...(opts.registered ? { registered: true } : {}),
            ...(opts.registeredAt ? { registeredAt: opts.registeredAt } : {}),
            recruitedAt: new Date().toISOString(),
        };
        await collections.pmdRoster.insert(entry);
        return entry;
    }

    /**
     * Set free (doc 28 §4). Removes entries from the roster and reports what
     * it refused, so the UI can say WHY rather than silently doing nothing.
     *
     * The story cast anchors are unfreeable, full stop: the hero and the
     * partner are the two roster ids the whole story record points at (doc 13
     * §13), and releasing one would leave every beat that names them pointing
     * at nothing. A party member CAN be freed — it just leaves its slot.
     *
     * Registered releases still have to reach the register; that's the
     * caller's job (RegistryService.release), because only it can queue the
     * call when the network is gone.
     */
    async removeFromRoster(ids: readonly string[]): Promise<ReleaseOutcome> {
        const collections = await this.db.collections();
        const profile = await this.getProfile();
        const outcome: ReleaseOutcome = { freed: [], refused: [] };
        for (const id of ids) {
            if (id === profile.heroRosterId) {
                outcome.refused.push({ id, reason: 'hero' });
                continue;
            }
            if (id === profile.partnerRosterId) {
                outcome.refused.push({ id, reason: 'partner' });
                continue;
            }
            const doc = await collections.pmdRoster.findOne(id).exec();
            if (!doc) {
                outcome.refused.push({ id, reason: 'missing' });
                continue;
            }
            const entry = doc.toJSON() as PmdRosterEntry;
            await doc.remove();
            outcome.freed.push(entry);
        }
        return outcome;
    }

    /**
     * Adopt the register's uuid for a roster entry (doc 28 §1). RxDB primary
     * keys are immutable, so this is a remove + insert of the same document
     * under the new id — and the cast anchors move with it, or the hero would
     * become a stranger the moment the mint landed.
     *
     * Returns the entry under its new id, or null when it had already gone
     * (freed while the mint was in flight — the release call settles it).
     */
    async adoptRegisteredId(
        localId: string,
        serverId: string,
        registeredAt: string,
    ): Promise<PmdRosterEntry | null> {
        const collections = await this.db.collections();
        const doc = await collections.pmdRoster.findOne(localId).exec();
        if (!doc) return null;
        const current = doc.toJSON() as PmdRosterEntry;
        const next: PmdRosterEntry = {
            ...current,
            id: serverId,
            registered: true,
            registeredAt,
        };
        if (serverId !== localId) {
            await doc.remove();
            await collections.pmdRoster.insert(next);
            const profile = await this.getProfile();
            const patch: Partial<PmdProfile> = {};
            if (profile.heroRosterId === localId) patch.heroRosterId = serverId;
            if (profile.partnerRosterId === localId) patch.partnerRosterId = serverId;
            if (Object.keys(patch).length > 0) await this.updateProfile(patch);
        } else {
            await doc.incrementalPatch({ registered: true, registeredAt });
        }
        return next;
    }

    /**
     * Drop the seal locally (a release the register confirmed, or one the
     * player made offline that the register will confirm later).
     */
    async clearRegistration(id: string): Promise<void> {
        const collections = await this.db.collections();
        const doc = await collections.pmdRoster.findOne(id).exec();
        if (!doc) return;
        await doc.incrementalPatch({ registered: false });
    }

    /**
     * One page of the roster (doc 28 §7) — an RxDB
     * `.find().sort().skip().limit()`, so a thousand-entry roster never
     * materializes in a component.
     *
     * Species text and type narrow to an allow-list of species names FIRST
     * (the dex answers those, not the database), so skip/limit still cut a
     * full page and the page count is the truth.
     */
    async queryRoster(query: RosterQuery): Promise<RosterPage> {
        const collections = await this.db.collections();
        const speciesIn = resolveSpeciesFilter(query.filters);
        const pageSize = Math.max(1, query.pageSize);
        if (speciesIn !== null && speciesIn.length === 0) {
            return { rows: [], total: 0, page: 0, pageCount: 1, nextCursor: null };
        }
        // The mango query is built from plain data (roster-query.ts owns the
        // filter semantics); cast once, here, at the RxDB boundary.
        const selector = buildRosterSelector(
            query.filters,
            speciesIn,
        ) as MangoQuerySelector<PmdRosterEntry>;
        const total = await collections.pmdRoster.count({ selector }).exec();
        const page = clampPage(query.page, total, pageSize);
        const docs = await collections.pmdRoster
            .find({
                selector,
                sort: rosterMangoSort(query.sort) as MangoQuerySortPart<PmdRosterEntry>[],
                skip: page * pageSize,
                limit: pageSize,
            })
            .exec();
        return {
            rows: docs.map(d => d.toJSON() as PmdRosterEntry),
            total,
            page,
            pageCount: pageCountFor(total, pageSize),
            nextCursor: null,
        };
    }

    /**
     * Same query against an in-memory roster — the fallback for callers that
     * already hold the entries, and the shape the specs exercise.
     */
    queryLoadedRoster(entries: readonly PmdRosterEntry[], query: RosterQuery): RosterPage {
        return applyRosterQuery(entries, query);
    }

    // ─── town records (doc 28 §5): registry queues + cached attestation ───

    async getTownRecords(): Promise<PmdTownRecords> {
        const collections = await this.db.collections();
        const existing = await collections.pmdTownRecords.findOne(TOWN_RECORDS_ID).exec();
        if (existing) {
            const doc = existing.toJSON() as PmdTownRecords;
            // Older docs predate a queue: read every list as present-and-empty
            return {
                ...doc,
                pendingRegistrations: doc.pendingRegistrations ?? [],
                pendingReleases: doc.pendingReleases ?? [],
                pendingRunReports: doc.pendingRunReports ?? [],
                pendingPrizes: doc.pendingPrizes ?? [],
            };
        }
        const fresh: PmdTownRecords = {
            id: TOWN_RECORDS_ID,
            pendingRegistrations: [],
            pendingReleases: [],
            pendingRunReports: [],
            pendingPrizes: [],
            attestation: null,
            updatedAt: new Date().toISOString(),
        };
        await collections.pmdTownRecords.insert(fresh);
        return fresh;
    }

    async updateTownRecords(
        patch: Partial<Omit<PmdTownRecords, 'id'>>,
    ): Promise<PmdTownRecords> {
        const collections = await this.db.collections();
        const current = await this.getTownRecords();
        const updated: PmdTownRecords = {
            ...current,
            ...patch,
            id: TOWN_RECORDS_ID,
            updatedAt: new Date().toISOString(),
        };
        await collections.pmdTownRecords.upsert(updated);
        return updated;
    }

    async updateRosterEntry(
        id: string,
        patch: Partial<
            Pick<
                PmdRosterEntry,
                'level' | 'xp' | 'moves' | 'pp' | 'heldItem' | 'partySlot' | 'iq' | 'statBoosts'
            >
        >,
    ): Promise<void> {
        const collections = await this.db.collections();
        const doc = await collections.pmdRoster.findOne(id).exec();
        if (!doc) return;
        await doc.incrementalPatch(patch);
    }

    /**
     * Feed a Gummi from the bag to a roster member, raising its IQ (doc 16).
     * The gain is type-derived for type Gummis (works for all 1000+ mons) or a
     * flat amount (Wonder Gummi / Nectar). Consumes one Gummi; returns the IQ
     * gained, or 0 if the member/gummi was invalid or the bag lacked it.
     * Owner-authoritative roster mutation — no netcode concern.
     */
    async feedGummi(memberId: string, itemId: string): Promise<number> {
        const roster = await this.getRoster();
        const member = roster.find(r => r.id === memberId);
        if (!member) return 0;
        const gain = this.gummiGainFor(member, itemId);
        if (gain <= 0) return 0;
        if (!(await this.removeFromBag(itemId, 1))) return 0;
        await this.updateRosterEntry(memberId, { iq: clampIq((member.iq ?? 0) + gain) });
        return gain;
    }

    /**
     * Persist a Gummi's IQ gain WITHOUT touching the home bag — the
     * in-dungeon eat path (doc 16): the Gummi came from the run inventory,
     * which the item handler already consumed. Returns the IQ gained.
     */
    async applyGummiIq(memberId: string, itemId: string): Promise<number> {
        const roster = await this.getRoster();
        const member = roster.find(r => r.id === memberId);
        if (!member) return 0;
        const gain = this.gummiGainFor(member, itemId);
        if (gain <= 0) return 0;
        await this.updateRosterEntry(memberId, { iq: clampIq((member.iq ?? 0) + gain) });
        return gain;
    }

    /**
     * Persist a vitamin's permanent stat boost (doc 06 §4) to the member's
     * roster entry — applied on top of computed stats at every dungeon entry.
     */
    async applyStatBoost(
        memberId: string,
        stat: 'atk' | 'def' | 'spAtk' | 'spDef' | 'speed' | 'maxHp',
        amount: number,
    ): Promise<void> {
        const roster = await this.getRoster();
        const member = roster.find(r => r.id === memberId);
        if (!member || amount === 0) return;
        const boosts = { ...(member.statBoosts ?? {}) };
        boosts[stat] = (boosts[stat] ?? 0) + amount;
        await this.updateRosterEntry(memberId, { statBoosts: boosts });
    }

    /** Type-derived (or flat) IQ a Gummi grants this member; 0 if invalid. */
    private gummiGainFor(member: PmdRosterEntry, itemId: string): number {
        const def = getItemDef(itemId);
        if (def?.effect.kind !== 'iq-gain') return 0;
        const species = getPMDSpecies(member.species);
        return (
            def.effect.flat ??
            (def.effect.gummiType && species ? gummiIqGain(def.effect.gummiType, species.types) : 0)
        );
    }

    /**
     * Gummis currently in the bag with the IQ each would grant THIS member
     * (type-derived), best first — drives the team menu's Feed picker.
     */
    async feedableGummis(
        memberId: string,
    ): Promise<{ itemId: string; name: string; gain: number }[]> {
        const [bag, roster] = await Promise.all([this.getBag(), this.getRoster()]);
        const member = roster.find(r => r.id === memberId);
        if (!member) return [];
        const types = getPMDSpecies(member.species)?.types ?? [];
        return bag
            .map(({ itemId }) => getItemDef(itemId))
            .filter((d): d is NonNullable<typeof d> => d?.effect.kind === 'iq-gain')
            .map(d => {
                const e = d.effect as { kind: 'iq-gain'; gummiType?: string; flat?: number };
                const gain = e.flat ?? (e.gummiType ? gummiIqGain(e.gummiType as never, types) : 0);
                return { itemId: d.id, name: d.name, gain };
            })
            .sort((a, b) => b.gain - a.gain);
    }

    /**
     * Evolve a roster member (doc 12): species/dexNo change, everything
     * else — id, slot, level, xp, moves, held item — is preserved. Stats
     * recompute from the new species at spawn time by construction.
     */
    async applyEvolution(id: string, toSpecies: string, toDexNo: number): Promise<void> {
        const collections = await this.db.collections();
        const doc = await collections.pmdRoster.findOne(id).exec();
        if (!doc) return;
        await doc.incrementalPatch({ species: toSpecies, dexNo: toDexNo });
    }

    /** True when this boss species was already recruited (uniqueness, doc 03 §2). */
    async hasBossRecruit(species: string): Promise<boolean> {
        const roster = await this.getRoster();
        return roster.some(r => r.isBossRecruit && r.species === species);
    }

    // ─── weekly raids (raid-config) ───

    /**
     * Whether this profile already took home the given raid week's legendary.
     *
     * Rides the existing profile `storyFlags` map rather than a new save
     * field on purpose: PmdProfileSchema lives in @singularity/pmd-contracts,
     * and adding a field there means api-time must redeploy in lockstep or
     * the sync strips/rejects the blob. A storyFlag syncs today, unchanged.
     */
    async hasClaimedRaid(weekKey: string): Promise<boolean> {
        return this.getStoryFlag(raidClaimFlag(weekKey));
    }

    /** Record that this week's raid reward has been taken. */
    async markRaidClaimed(weekKey: string): Promise<void> {
        await this.setStoryFlag(raidClaimFlag(weekKey), true);
    }

    // ─── party management (doc 08 §5: editing only in the hub) ───

    /** Promote a roster member to leader; the old leader takes its slot. */
    async setLeader(id: string): Promise<void> {
        const roster = await this.getRoster();
        const target = roster.find(r => r.id === id);
        if (!target || target.partySlot === 0) return;
        const oldLeader = roster.find(r => r.partySlot === 0);
        const vacated = target.partySlot;
        await this.updateRosterEntry(id, { partySlot: 0 });
        if (oldLeader) {
            await this.updateRosterEntry(oldLeader.id, { partySlot: vacated });
        }
    }

    /** Move a storage member into the partner slot; false when the party is full. */
    async moveToParty(id: string): Promise<boolean> {
        const roster = await this.getRoster();
        const target = roster.find(r => r.id === id);
        if (!target) return false;
        if (target.partySlot >= 0) return true;
        const occupied = roster.map(r => r.partySlot);
        for (let slot = 1; slot <= MAX_PARTY_SLOT; slot++) {
            if (!occupied.includes(slot)) {
                await this.updateRosterEntry(id, { partySlot: slot });
                return true;
            }
        }
        return false;
    }

    /** Send a non-leader party member to storage. */
    async moveToStorage(id: string): Promise<boolean> {
        const roster = await this.getRoster();
        const target = roster.find(r => r.id === id);
        if (!target || target.partySlot <= 0) return false;
        await this.updateRosterEntry(id, { partySlot: -1 });
        return true;
    }

    // ─── bag ───

    async getBag(): Promise<{ itemId: string; qty: number }[]> {
        const collections = await this.db.collections();
        const docs = await collections.pmdBag.find().exec();
        return docs.map(d => ({ itemId: d.itemId, qty: d.qty }));
    }

    /** Distinct-stack cap from the current rank tier (doc 04). */
    async getBagCap(): Promise<number> {
        const profile = await this.getProfile();
        return rankForRp(profile.rankPoints).bagSlots;
    }

    /** Whether one more of this item fits under the rank's slot cap. */
    async canAddToBag(itemId: string): Promise<boolean> {
        const bag = await this.getBag();
        if (bag.some(e => e.itemId === itemId)) return true;
        return bag.length < (await this.getBagCap());
    }

    /**
     * Add to the bag. With `enforceCap` (hub shop buys, doc 04 DoD) a NEW
     * stack that would exceed the rank's slot cap is refused; reward grants
     * bypass the cap so earned items are never silently lost.
     */
    async addToBag(itemId: string, qty = 1, opts: { enforceCap?: boolean } = {}): Promise<boolean> {
        const collections = await this.db.collections();
        const existing = await collections.pmdBag.findOne(itemId).exec();
        if (existing) {
            await existing.incrementalPatch({ qty: existing.qty + qty });
            return true;
        }
        if (opts.enforceCap) {
            const [stacks, cap] = await Promise.all([this.getBag(), this.getBagCap()]);
            if (stacks.length >= cap) return false;
        }
        await collections.pmdBag.insert({ itemId, qty });
        return true;
    }

    async removeFromBag(itemId: string, qty = 1): Promise<boolean> {
        const collections = await this.db.collections();
        const existing = await collections.pmdBag.findOne(itemId).exec();
        if (!existing || existing.qty < qty) return false;
        if (existing.qty === qty) {
            await existing.remove();
        } else {
            await existing.incrementalPatch({ qty: existing.qty - qty });
        }
        return true;
    }

    /** Replace the whole bag (run end writes the carried inventory back). */
    async setBag(entries: { itemId: string; qty: number }[]): Promise<void> {
        const collections = await this.db.collections();
        const docs = await collections.pmdBag.find().exec();
        await Promise.all(docs.map(d => d.remove()));
        for (const entry of entries.filter(e => e.qty > 0)) {
            await collections.pmdBag.insert({ itemId: entry.itemId, qty: entry.qty });
        }
    }

    // ─── Kangaskhan storage (doc 08 §4 / doc 09 §1) ───

    async getStorage(): Promise<{ itemId: string; qty: number; lockedQty: number }[]> {
        const collections = await this.db.collections();
        const docs = await collections.pmdStorage.find().exec();
        return docs.map(d => ({ itemId: d.itemId, qty: d.qty, lockedQty: d.lockedQty ?? 0 }));
    }

    /** Total stored item count vs. the rank tier's storage cap (doc 04). */
    async getStorageUsage(): Promise<{ used: number; cap: number; locked: number }> {
        const [storage, profile] = await Promise.all([this.getStorage(), this.getProfile()]);
        return {
            used: storage.reduce((sum, s) => sum + s.qty, 0),
            cap: rankForRp(profile.rankPoints).storageCap,
            locked: storage.reduce((sum, s) => sum + s.lockedQty, 0),
        };
    }

    /**
     * Rebalance the locked-overflow bin against the cap (2026-07-21).
     * Ran on storage-dialog open, after withdraws, and after banking:
     * - used > cap (pre-v1 saves banked straight past the cap): demote the
     *   excess into lockedQty so usable storage honors the rank cap again.
     * - used < cap while locked items wait: promote them into the free
     *   space — freeing room "unlocks" deliveries without extra ceremony.
     * Deterministic order (itemId) so repeated runs settle identically.
     */
    async normalizeStorageOverflow(): Promise<void> {
        const collections = await this.db.collections();
        const docs = (await collections.pmdStorage.find().exec()).sort((a, b) =>
            a.itemId.localeCompare(b.itemId),
        );
        const profile = await this.getProfile();
        const cap = rankForRp(profile.rankPoints).storageCap;
        const used = docs.reduce((sum, d) => sum + d.qty, 0);

        if (used > cap) {
            let excess = used - cap;
            for (const doc of docs) {
                if (excess <= 0) break;
                const demote = Math.min(doc.qty, excess);
                if (demote <= 0) continue;
                excess -= demote;
                await doc.incrementalPatch({
                    qty: doc.qty - demote,
                    lockedQty: (doc.lockedQty ?? 0) + demote,
                });
            }
        } else if (used < cap) {
            let free = cap - used;
            for (const doc of docs) {
                if (free <= 0) break;
                const locked = doc.lockedQty ?? 0;
                const promote = Math.min(locked, free);
                if (promote <= 0) continue;
                free -= promote;
                await doc.incrementalPatch({
                    qty: doc.qty + promote,
                    lockedQty: locked - promote,
                });
            }
        }

        // Sweep fully-empty rows left behind by locked-side withdrawals
        const after = await collections.pmdStorage.find().exec();
        for (const doc of after) {
            if (doc.qty <= 0 && (doc.lockedQty ?? 0) <= 0) {
                await doc.remove();
            }
        }
    }

    /** Move items bag → storage; false when the storage cap would overflow. */
    async depositToStorage(itemId: string, qty = 1): Promise<boolean> {
        const { used, cap } = await this.getStorageUsage();
        if (used + qty > cap) return false;
        if (!(await this.removeFromBag(itemId, qty))) return false;
        const collections = await this.db.collections();
        const existing = await collections.pmdStorage.findOne(itemId).exec();
        if (existing) {
            await existing.incrementalPatch({ qty: existing.qty + qty });
        } else {
            await collections.pmdStorage.insert({ itemId, qty });
        }
        return true;
    }

    /**
     * Run loot returning home (exit, abandon, collapse remainder) goes
     * STRAIGHT to storage, cap-exempt (2026-07-15): the rank-capped bag
     * can't safely absorb a whole expedition's haul, and dropping items a
     * player legitimately carried out is worse than briefly exceeding the
     * storage cap. Deliberately NOT for shop/board flows — those keep
     * depositToStorage's cap check.
     *
     * v1 (2026-07-21): the cap-exempt part lands in the LOCKED bin — what
     * fits under the rank cap stores normally, the rest waits as a
     * withdraw-only delivery instead of inflating usable storage.
     */
    async bankToStorage(itemId: string, qty = 1): Promise<void> {
        if (qty <= 0) return;
        const { used, cap } = await this.getStorageUsage();
        const fits = Math.max(0, Math.min(qty, cap - used));
        const overflow = qty - fits;
        const collections = await this.db.collections();
        const existing = await collections.pmdStorage.findOne(itemId).exec();
        if (existing) {
            await existing.incrementalPatch({
                qty: existing.qty + fits,
                lockedQty: (existing.lockedQty ?? 0) + overflow,
            });
        } else {
            await collections.pmdStorage.insert({ itemId, qty: fits, lockedQty: overflow });
        }
    }

    /**
     * A successful expedition coming home (2026-07-28): loot goes back into
     * the BAG, which is where the player carried it and where they expect to
     * find it. Only what the rank-capped bag genuinely can't hold spills to
     * storage via bankToStorage.
     *
     * Entering a dungeon MOVES the home bag into the run (so parked runs
     * can't duplicate stacks), so without this every clear emptied the bag
     * into storage — including the supplies you walked in with.
     *
     * Deliberately NOT the collapse / awaiting-rescue path: those still hold
     * or bank the haul, which is the anti-duplication rule.
     *
     * Returns the split so the results screen can report it honestly.
     */
    async returnLootToBag(inventory: { itemId: string; qty: number }[]): Promise<{
        toBag: { itemId: string; qty: number }[];
        toStorage: { itemId: string; qty: number }[];
    }> {
        const toBag: { itemId: string; qty: number }[] = [];
        const toStorage: { itemId: string; qty: number }[] = [];
        for (const entry of inventory) {
            if (entry.qty <= 0) continue;
            if (await this.addToBag(entry.itemId, entry.qty, { enforceCap: true })) {
                toBag.push(entry);
            } else {
                // Bag is out of stack slots — the rest waits in storage
                await this.bankToStorage(entry.itemId, entry.qty);
                toStorage.push(entry);
            }
        }
        return { toBag, toStorage };
    }

    /**
     * Remove items from storage WITHOUT routing through the bag (2026-07-21):
     * used when an item is given away directly (SOS thank-you reward).
     */
    async consumeFromStorage(itemId: string, qty = 1): Promise<boolean> {
        const collections = await this.db.collections();
        const existing = await collections.pmdStorage.findOne(itemId).exec();
        if (!existing || existing.qty < qty) return false;
        if (existing.qty === qty && (existing.lockedQty ?? 0) === 0) {
            await existing.remove();
        } else {
            await existing.incrementalPatch({ qty: existing.qty - qty });
        }
        return true;
    }

    /** Claim a locked over-cap delivery into the bag (bag cap enforced). */
    async withdrawLockedFromStorage(itemId: string, qty = 1): Promise<boolean> {
        const collections = await this.db.collections();
        const existing = await collections.pmdStorage.findOne(itemId).exec();
        if (!existing || (existing.lockedQty ?? 0) < qty) return false;
        if (!(await this.addToBag(itemId, qty, { enforceCap: true }))) return false;
        const remainingLocked = (existing.lockedQty ?? 0) - qty;
        if (existing.qty <= 0 && remainingLocked <= 0) {
            await existing.remove();
        } else {
            await existing.incrementalPatch({ lockedQty: remainingLocked });
        }
        return true;
    }

    /** Move items storage → bag; false when missing or the bag is full. */
    async withdrawFromStorage(itemId: string, qty = 1): Promise<boolean> {
        const collections = await this.db.collections();
        const existing = await collections.pmdStorage.findOne(itemId).exec();
        if (!existing || existing.qty < qty) return false;
        if (!(await this.addToBag(itemId, qty, { enforceCap: true }))) return false;
        if (existing.qty === qty) {
            await existing.remove();
        } else {
            await existing.incrementalPatch({ qty: existing.qty - qty });
        }
        return true;
    }

    // ─── missions (doc 05) ───

    async getMissions(): Promise<PmdMissionDoc[]> {
        const collections = await this.db.collections();
        const docs = await collections.pmdMissions.find().exec();
        return docs.map(d => d.toJSON() as PmdMissionDoc);
    }

    /** Accept a mission from the board; cap 8 active (doc 05 §1). */
    async acceptMission(
        mission: Mission,
    ): Promise<'accepted' | 'full' | 'duplicate' | 'expedition'> {
        // A parked expedition freezes the mission ledger (2026-07-15):
        // a job accepted now would ride a run quicksaved BEFORE it existed
        // — resuming could complete it retroactively against old floors.
        // Finish or abandon the expedition first. Applies to EVERY board
        // (daily/story/rescue all accept through here).
        if ((await this.db.listRunStates()).length > 0) return 'expedition';
        const collections = await this.db.collections();
        const missions = await this.getMissions();
        if (missions.some(m => m.id === mission.id)) return 'duplicate';
        const active = missions.filter(m => m.status !== 'claimed');
        if (active.length >= 8) return 'full';
        await collections.pmdMissions.insert({
            id: mission.id,
            boardDate: mission.id.startsWith('daily-') ? mission.id.slice(6, 16) : '',
            missionJson: mission as unknown as Record<string, unknown>,
            status: 'accepted',
            progress: {},
            acceptedAt: new Date().toISOString(),
        });
        return 'accepted';
    }

    async abandonMission(id: string): Promise<void> {
        const collections = await this.db.collections();
        const doc = await collections.pmdMissions.findOne(id).exec();
        if (doc && doc.status !== 'claimed') await doc.remove();
    }

    async updateMissionProgress(id: string, patch: Record<string, boolean>): Promise<void> {
        const collections = await this.db.collections();
        const doc = await collections.pmdMissions.findOne(id).exec();
        if (!doc || doc.status === 'claimed') return;
        await doc.incrementalPatch({ progress: { ...doc.progress, ...patch } });
    }

    async setMissionStatus(id: string, status: PmdMissionStatus): Promise<void> {
        const collections = await this.db.collections();
        const doc = await collections.pmdMissions.findOne(id).exec();
        if (doc) await doc.incrementalPatch({ status });
    }

    // ─── rank points (doc 04) ───

    /**
     * Award RP and apply crossed-tier money + item rewards (doc 04). Rank-ups
     * only ever happen through here — and this is only called from hub flows.
     */
    async awardRp(amount: number): Promise<{ oldRp: number; newRp: number; crossed: RankTier[] }> {
        const profile = await this.getProfile();
        const oldRp = profile.rankPoints;
        const newRp = oldRp + Math.max(0, amount);
        const crossed = tiersCrossed(oldRp, newRp);
        const rewardMoney = crossed.reduce((sum, t) => sum + t.rewardMoney, 0);
        await this.updateProfile({
            rankPoints: newRp,
            money: profile.money + rewardMoney,
        });
        for (const tier of crossed) {
            for (const reward of tier.rewardItems) {
                await this.addToBag(reward.itemId, reward.qty);
            }
        }
        return { oldRp, newRp, crossed };
    }

    // ─── snapshot restore (doc 09 §2) ───

    /** A save with no quiz and no roster is safe to overwrite silently. */
    async isFreshInstall(): Promise<boolean> {
        const [profile, roster] = await Promise.all([this.getProfile(), this.getRoster()]);
        return !profile.quizCompletedAt && roster.length === 0;
    }

    /**
     * Replace the entire local save with a server snapshot. The blob was
     * already validated against PmdSaveBlobSchema by the caller.
     */
    async importBlob(blob: PmdSaveBlob): Promise<void> {
        const collections = await this.db.collections();

        const wipe = async (collection: {
            find(): { exec(): Promise<{ remove(): Promise<unknown> }[]> };
        }) => {
            const docs = await collection.find().exec();
            await Promise.all(docs.map(d => d.remove()));
        };

        await wipe(collections.pmdProfile);
        await wipe(collections.pmdRoster);
        await wipe(collections.pmdBag);
        await wipe(collections.pmdStorage);
        await wipe(collections.pmdMissions);
        await wipe(collections.pmdProgress);

        await collections.pmdProfile.insert({ ...blob.profile, id: PROFILE_ID });
        for (const entry of blob.roster) {
            await collections.pmdRoster.insert({ ...entry, heldItem: entry.heldItem ?? null });
        }
        for (const entry of blob.bag) {
            await collections.pmdBag.insert(entry);
        }
        for (const entry of blob.storage ?? []) {
            await collections.pmdStorage.insert(entry);
        }
        for (const mission of blob.missions ?? []) {
            await collections.pmdMissions.insert(mission as PmdMissionDoc);
        }
        await collections.pmdProgress.insert({ ...blob.progress, id: 'main' });

        // Town records (doc 19 §8) — absent on older blobs, in which case the
        // doc is re-created empty on the next facility visit.
        //
        // The blob carries this key as `z.unknown()` on purpose (contracts
        // save-schema): the server stores it opaquely so a client-only shape
        // change ships without an api-time redeploy. That opacity is what
        // makes the narrowing below the CLIENT's job — and why it is
        // defensive rather than a bare cast. Unrecognised facility keys are
        // spread through untouched, which is the whole point of the opacity;
        // only the two fields RxDB itself requires are repaired.
        //
        // Replaced only when the blob actually carries records: a blob
        // written before this shipped must not delete Play Yard tickets and
        // dojo belts it has nothing to put back.
        const townRecords = blob.townRecords as Partial<PmdTownRecords> | undefined | null;
        if (townRecords && typeof townRecords === 'object') {
            await wipe(collections.pmdTownRecords);
            await collections.pmdTownRecords.insert({
                ...townRecords,
                id: 'main',
                // The register's queues are required on the doc; a blob
                // written before they existed reads as present-and-empty.
                pendingRegistrations: townRecords.pendingRegistrations ?? [],
                pendingReleases: townRecords.pendingReleases ?? [],
                pendingRunReports: townRecords.pendingRunReports ?? [],
                pendingPrizes: townRecords.pendingPrizes ?? [],
                updatedAt:
                    typeof townRecords.updatedAt === 'string'
                        ? townRecords.updatedAt
                        : new Date().toISOString(),
            });
        }

        // Done AFTER the restore, or the blob would put the queue straight
        // back. A restore replaces the roster wholesale, so queued MINTS now
        // name local ids that no longer exist — replaying them would seal
        // Pokémon this save never had. Queued RELEASES survive: a surrendered
        // seal is a fact about the register, not about the local roster, and
        // it still has to reach the server.
        const records = await this.getTownRecords();
        if (records.pendingRegistrations.length > 0) {
            await this.updateTownRecords({ pendingRegistrations: [] });
        }
    }

    // ─── money ───

    async earnMoney(amount: number): Promise<number> {
        const profile = await this.getProfile();
        const updated = await this.updateProfile({ money: profile.money + Math.max(0, amount) });
        return updated.money;
    }

    /** False (and no change) when funds are insufficient. */
    async spendMoney(amount: number): Promise<boolean> {
        const profile = await this.getProfile();
        if (profile.money < amount) return false;
        await this.updateProfile({ money: profile.money - amount });
        return true;
    }

    // ─── Trade Post withdrawal (doc 24 §5) ───

    /**
     * Whether this withdrawal ack was already applied here (doc 24 §3.5).
     * Rides T0's town-records doc rather than a ledger of its own — it is
     * exactly the `townRecords.collectedIds` doc 19 §8 reserves for it.
     */
    async hasCollected(ackId: string): Promise<boolean> {
        return ((await this.getTownRecords()).collectedIds ?? []).includes(ackId);
    }

    /**
     * Claim an ack id. Returns false when it was ALREADY claimed — the caller
     * must then not apply anything.
     *
     * Claiming happens BEFORE the goods land. Withdrawal is two-phase (doc 24
     * §3.5): the server has already moved the goods out of the vault and a
     * crash before the ack leaves the row re-claimable, so the same payload
     * legitimately arrives twice. Applying it twice mints goods the ledger
     * cannot account for; claiming first cannot, because everything after this
     * point is local RxDB writes with no network in the way.
     */
    private async claimCollected(ackId: string): Promise<boolean> {
        const records = await this.getTownRecords();
        const collected = records.collectedIds ?? [];
        if (collected.includes(ackId)) return false;
        await this.updateTownRecords({ collectedIds: [...collected, ackId] });
        return true;
    }

    /**
     * Apply a Trade Post withdrawal (doc 24 §5) — the ONE way a server-side
     * Vault good enters the client-authoritative save, and a one-way door:
     * nothing here reads the bag, storage or roster to send anywhere.
     *
     * - items land in the bag under the rank slot cap, with the remainder in
     *   the locked over-cap bin exactly like returning run loot;
     * - a Pokémon joins the roster in STORAGE under the server uuid, stamped
     *   `origin: 'vault'` so it stays verified (doc 28);
     * - Poké goes to the Persian Bank balance — gated until the sync blob
     *   carries `bankMoney` (doc 21 M-A), because a withdrawal the next cloud
     *   restore would strip is worse than a withdrawal that waits.
     *
     * Idempotent by ack id; never throws for a good the client can't place.
     * Callers checkpoint with `SyncService.markDirty()` afterwards (SaveService
     * deliberately doesn't inject SyncService — SyncService injects IT).
     */
    async applyVaultWithdrawal(withdrawal: Withdrawal): Promise<VaultWithdrawalOutcome> {
        const { payload } = withdrawal;
        // The ack id is the server's withdrawal row id (doc 24 §3.5).
        const ackId = String(withdrawal.id);

        // Validate BEFORE claiming the ack, so a payload this build can't place
        // stays claimable and can be collected after an update.
        if (payload.kind === 'item' && !getItemDef(payload.itemId)) {
            return { applied: false, reason: 'unsupported-item' };
        }
        if (payload.kind === 'poke' && !BLOB_CARRIES_BANK_MONEY) {
            return { applied: false, reason: 'poke-gated' };
        }
        if (!(await this.claimCollected(ackId))) {
            return { applied: false, reason: 'duplicate' };
        }

        switch (payload.kind) {
            case 'item': {
                const toBag = (await this.addToBag(payload.itemId, payload.qty, {
                    enforceCap: true,
                }))
                    ? payload.qty
                    : 0;
                if (toBag === 0) {
                    // Bag is out of stack slots — the delivery waits in the
                    // locked storage bin instead of being dropped.
                    await this.bankToStorage(payload.itemId, payload.qty);
                }
                return {
                    applied: true,
                    kind: 'item',
                    itemId: payload.itemId,
                    toBag,
                    toStorage: payload.qty - toBag,
                };
            }
            case 'pokemon': {
                // The payload IS a register row (doc 28): its immutable half
                // (id/species/dexNo/shiny) is the server's, and `mirror` holds
                // the values the player earned by playing. A row that has never
                // been played has no mirror at all, hence the fallback level —
                // everything else simply starts empty.
                const { pokemon } = payload;
                const mirror = pokemon.mirror;
                const entry = await this.addToRoster(
                    pokemon.species,
                    mirror?.level ?? MARKET_UI.withdrawnLevelFallback,
                    {
                        id: pokemon.id,
                        dexNo: pokemon.dexNo,
                        moves: mirror?.moves ?? [],
                        xp: mirror?.xp,
                        iq: mirror?.iq,
                        heldItem: mirror?.heldItem ?? null,
                        statBoosts: mirror?.statBoosts,
                        shiny: pokemon.shiny,
                        gender: pokemon.gender ?? undefined,
                        toStorage: true,
                        // A withdrawal arrives already sealed: it IS a
                        // register row, so it does not queue for a mint.
                        registered: true,
                        registeredAt: pokemon.createdAt,
                        // Its real provenance, not a flattened "came from the
                        // Post" — a raid prize that travelled through the
                        // Post is still a raid prize.
                        origin: rosterOriginFor(pokemon.origin),
                    },
                );
                return { applied: true, kind: 'pokemon', rosterId: entry.id };
            }
            case 'poke': {
                const profile = await this.getProfile();
                const updated = await this.updateProfile({
                    bankMoney: (profile.bankMoney ?? 0) + payload.poke,
                });
                return {
                    applied: true,
                    kind: 'poke',
                    amount: payload.poke,
                    bankMoney: updated.bankMoney ?? 0,
                };
            }
        }
    }

    // ─── Persian Bank (doc 08) — banked Poké survives a team collapse ───

    /** Move carried Poké into the bank. False (and no change) when short. */
    async depositMoney(amount: number): Promise<boolean> {
        const clean = Math.floor(amount);
        const profile = await this.getProfile();
        if (clean <= 0 || profile.money < clean) return false;
        await this.updateProfile({
            money: profile.money - clean,
            bankMoney: (profile.bankMoney ?? 0) + clean,
        });
        return true;
    }

    /**
     * Spend BANKED Poké directly, without it passing through the bag
     * (doc 22 §1.1): a home deed is bought from the vault, so a team
     * collapse on the way to the bank can never cost you a house. Deliberately
     * not `withdrawMoney` + `spendMoney` — that pair leaves a window where
     * the money is carried, which is exactly the risk the rule removes.
     */
    async spendBankMoney(amount: number): Promise<boolean> {
        const clean = Math.floor(amount);
        const profile = await this.getProfile();
        const banked = profile.bankMoney ?? 0;
        if (clean < 0) return false;
        if (banked < clean) return false;
        await this.updateProfile({ bankMoney: banked - clean });
        return true;
    }

    /** Move banked Poké back into the bag. False (and no change) when short. */
    async withdrawMoney(amount: number): Promise<boolean> {
        const clean = Math.floor(amount);
        const profile = await this.getProfile();
        const banked = profile.bankMoney ?? 0;
        if (clean <= 0 || banked < clean) return false;
        await this.updateProfile({
            money: profile.money + clean,
            bankMoney: banked - clean,
        });
        return true;
    }

    /** Play Yard records, defaulted for saves that have never visited it. */
    async getYardRecords(): Promise<YardRecords> {
        return (await this.getTownRecords()).yard ?? emptyYardRecords();
    }

    /**
     * Write the yard's records. MP-1: only ever called with values this
     * client computed from its own finished table — nothing a peer asserted
     * about a result reaches this method.
     */
    async setYardRecords(yard: YardRecords): Promise<YardRecords> {
        await this.updateTownRecords({ yard });
        return yard;
    }
}
