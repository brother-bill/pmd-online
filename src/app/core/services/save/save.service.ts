import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../database/database.service';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { nextPartySlot } from './party-slots';

const PROFILE_ID = 'main';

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

    /**
     * Quiz completion (doc 09 §4): stamps quizCompletedAt once (retakes never
     * reset it) and adds the quiz's pick to the roster — the first-ever
     * starter becomes the team leader.
     */
    async completeQuiz(nature: string, starterSpecies: string): Promise<PmdRosterEntry> {
        const profile = await this.getProfile();
        await this.updateProfile({
            quizCompletedAt: profile.quizCompletedAt ?? new Date().toISOString(),
            quizNature: nature,
        });
        return this.addToRoster(starterSpecies, 5);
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

    /** Leader + up to 2 party members, ordered by slot. */
    async getParty(): Promise<PmdRosterEntry[]> {
        const roster = await this.getRoster();
        return roster.filter(r => r.partySlot >= 0).sort((a, b) => a.partySlot - b.partySlot);
    }

    async getLeader(): Promise<PmdRosterEntry | undefined> {
        const roster = await this.getRoster();
        return roster.find(r => r.partySlot === 0);
    }

    async addToRoster(
        species: string,
        level: number,
        opts: { moves?: string[]; isBossRecruit?: boolean } = {},
    ): Promise<PmdRosterEntry> {
        const collections = await this.db.collections();
        const roster = await this.getRoster();
        const slot = nextPartySlot(roster.map(r => r.partySlot));
        const entry: PmdRosterEntry = {
            id: `${species.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`,
            species,
            dexNo: parseInt(getPMDSpriteInfo(species).spriteId, 10) || 0,
            level,
            xp: 0,
            moves: opts.moves ?? [],
            heldItem: null,
            partySlot: slot,
            isBossRecruit: opts.isBossRecruit ?? false,
            recruitedAt: new Date().toISOString(),
        };
        await collections.pmdRoster.insert(entry);
        return entry;
    }

    async updateRosterEntry(
        id: string,
        patch: Partial<Pick<PmdRosterEntry, 'level' | 'xp' | 'moves' | 'heldItem' | 'partySlot'>>,
    ): Promise<void> {
        const collections = await this.db.collections();
        const doc = await collections.pmdRoster.findOne(id).exec();
        if (!doc) return;
        await doc.incrementalPatch(patch);
    }

    /** True when this boss species was already recruited (uniqueness, doc 03 §2). */
    async hasBossRecruit(species: string): Promise<boolean> {
        const roster = await this.getRoster();
        return roster.some(r => r.isBossRecruit && r.species === species);
    }
}
