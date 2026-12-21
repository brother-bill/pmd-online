/**
 * IQ groups for the legendaries and mythicals Explorers of Sky never had
 * (owner, 2026-12-19, epic #85; player request "Second Feedback Post",
 * 2026-12-18). Hand-written: EoS's own table stops at #492, and before this
 * every one of these fell through to the egg-group rule, where
 * `Undiscovered` gives group C (Aggressor) to all of them alike.
 *
 * Picked by role, the way EoS picks its own legendaries (Regis and the
 * weather trio Tank, the beasts and Lugia Speedster, Mew and Cresselia
 * Cleric, Jirachi and Celebi Materialist): a bulky or slow one is E (Tank),
 * a healer or giver H (Cleric) or B (Materialist), a fast attacker D
 * (Speedster) or G (the lake trio's sneaky, fast-learning group), a
 * many-sided or type-changing one F (Utilitarian), a roamer that gathers or
 * brings things A (Gatherer), and the plain heavy hitters stay C.
 *
 * Two rules, pinned by `pmd-iq-legendary.spec.ts`:
 * - A family shares one group, as every EoS family does (branches too: all
 *   of Eevee's are F, all of Wurmple's A). So Cosmog, Cosmoem, Solgaleo and
 *   Lunala are one row's worth, and so are Meltan and Melmetal, Kubfu and
 *   Urshifu, and Type: Null and Silvally.
 * - Never I or J. Those are Dialga's, Darkrai's and Palkia's own, with
 *   Time Tripper and Absolute Mover in them.
 *
 * Keyed by dex number, so a forme takes its species' group (Kyurem-Black,
 * Urshifu-Rapid-Strike, Ogerpon's masks, Terapagos-Stellar).
 *
 * #493 Arceus is here too: EoS has no row for it either, so it fell to C the
 * same way.
 */
export const LEGENDARY_IQ_GROUPS: Readonly<Record<number, string>> = {
    493: 'F', // Arceus: every type through its plates
    494: 'B', // Victini: brings victory, a Jirachi-like giver
    638: 'E', // Cobalion: the Swords' shield, Def 129
    639: 'C', // Terrakion: Atk 129
    640: 'D', // Virizion: fast and graceful
    641: 'D', // Tornadus: Spe 111, a storm that roams
    642: 'C', // Thundurus: mixed attacker
    643: 'F', // Reshiram: special attacker, the seeker of truth
    644: 'C', // Zekrom: Atk 150
    645: 'A', // Landorus: brings bountiful harvests
    646: 'E', // Kyurem: HP 125
    647: 'D', // Keldeo: Spe 108 special attacker
    648: 'H', // Meloetta: its song soothes
    649: 'C', // Genesect: a hunter
    716: 'H', // Xerneas: gives life
    717: 'C', // Yveltal: takes it
    718: 'E', // Zygarde: guards the ecosystem, Def 121
    719: 'B', // Diancie: jewels, Def and Sp. Def 150
    720: 'A', // Hoopa: brings things through its rings
    721: 'E', // Volcanion: Def 120, holds its steam in
    772: 'F', // Type: Null (family with Silvally)
    773: 'F', // Silvally: changes type with its memories
    785: 'D', // Tapu Koko: Spe 130
    786: 'H', // Tapu Lele: heals with its scales
    787: 'C', // Tapu Bulu: Atk 130
    788: 'E', // Tapu Fini: Sp. Def 130
    789: 'G', // Cosmog: curious and quick to teleport (family)
    790: 'G', // Cosmoem
    791: 'G', // Solgaleo
    792: 'G', // Lunala
    800: 'C', // Necrozma: devours light
    801: 'B', // Magearna: made by people, gives its Soul-Heart
    802: 'G', // Marshadow: hides in shadows, Spe 125
    807: 'D', // Zeraora: Spe 143
    808: 'E', // Meltan (family with Melmetal)
    809: 'E', // Melmetal: Atk and Def 143, Spe 34
    888: 'D', // Zacian: the sword, Spe 138
    889: 'E', // Zamazenta: the shield
    890: 'C', // Eternatus: SpA 145
    891: 'C', // Kubfu (family with Urshifu)
    892: 'C', // Urshifu: Atk 130
    893: 'F', // Zarude: jungle-wise, heals its troop
    894: 'D', // Regieleki: Spe 200
    895: 'E', // Regidrago: HP 200, a Regi like the others
    896: 'E', // Glastrier: Atk 145, Def 130, Spe 30
    897: 'G', // Spectrier: senses all, Spe 130
    898: 'H', // Calyrex: king of the bountiful harvest, a healer
    905: 'B', // Enamorus: brings spring and love
    1001: 'E', // Wo-Chien: Sp. Def 135
    1002: 'D', // Chien-Pao: Spe 135
    1003: 'E', // Ting-Lu: HP 155, Def 125
    1004: 'C', // Chi-Yu: SpA 135
    1007: 'D', // Koraidon: Spe 135, a mount
    1008: 'F', // Miraidon: a mount of many modes
    1014: 'C', // Okidogi: Atk 128
    1015: 'G', // Munkidori: sneaky, Spe 106
    1016: 'B', // Fezandipiti: charms with its feathers, Sp. Def 125
    1017: 'D', // Ogerpon: Spe 110, quick in its masks
    1024: 'F', // Terapagos: Terastal, every type's shell
    1025: 'B', // Pecharunt: hands out its mochi, Def 160
};
