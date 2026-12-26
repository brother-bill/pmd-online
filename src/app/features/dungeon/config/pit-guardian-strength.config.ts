/**
 * What a trial's guardian's own share of its stats is multiplied by, by its
 * dungeon (`pitGuardianStrength`), so that each is as hard as the one that
 * stands there in the main quest's order (doc 106 §3.2): on floor 50, on floor
 * 100, and from floor 150 on. The columns are apart because a guardian's moves
 * change with the level it stands at.
 *
 * Measured with `PitRunSim.toll` (2026-12-26; `PIT_ORDER_TOLL=boss pnpm
 * sim:pit-order`): twelve strong teams of two at the level they have on that
 * floor, the factor read off the line through three tries. Measure again after
 * a change to moves or combat. Bidoof's and Meltan's dungeons have no row: a
 * pack never stands on a trial.
 */
export const PIT_GUARDIAN_STRENGTH: Readonly<Record<string, readonly [floor50: number, floor100: number, from150: number]>> = {
    'frosty-forest': [1.06, 0.91, 0.97], // Articuno
    'mt-thunder': [0.9, 1, 1.04], // Zapdos
    'mt-blaze': [1.07, 1.06, 1.17], // Moltres
    'western-cave': [0.97, 0.95, 1.02], // Mewtwo
    'buried-relic': [1.15, 1.14, 1.19], // Mew
    'lightning-field': [1.06, 1.08, 1.14], // Raikou
    'deep-dark-crater': [1.1, 0.92, 0.99], // Entei
    'northwind-field': [1.1, 0.84, 0.93], // Suicune
    'surrounded-sea': [1, 0.95, 1.02], // Lugia
    'mt-faraway': [1.08, 1.05, 1.07], // Ho-Oh
    'purity-forest': [0.93, 1.24, 1.39], // Celebi
    'aegis-cave-rock': [0.96, 1.27, 1.18], // Regirock
    'aegis-cave-ice': [1.2, 1.48, 1.3], // Regice
    'aegis-cave-steel': [0.99, 1.29, 1.23], // Registeel
    'pitfall-valley': [1, 0.98, 1], // Latias
    'northern-range': [0.94, 0.9, 0.88], // Latios
    'stormy-sea': [0.92, 0.97, 0.96], // Kyogre
    'magma-cavern': [0.97, 1.01, 1.07], // Groudon
    'sky-tower': [0.94, 0.98, 1], // Rayquaza
    'wish-cave': [1.03, 1.73, 1.87], // Jirachi
    'meteor-cave': [1.37, 1.57, 1.94], // Deoxys
    'foggy-forest': [0.87, 1.13, 1.2], // Uxie
    'quicksand-cave': [0.78, 1.07, 1.12], // Mesprit
    'crystal-crossing': [0.78, 1.38, 1.25], // Azelf
    'temporal-tower': [0.84, 0.72, 0.76], // Dialga
    'spacial-rift': [0.96, 0.75, 0.77], // Palkia
    'magma-cavern-pit': [0.93, 0.76, 0.69], // Heatran
    'concealed-ruins': [0.95, 1.14, 1.11], // Regigigas
    'world-abyss': [0.85, 0.81, 0.79], // Giratina
    'the-nightmare': [0.96, 1.07, 1.1], // Cresselia
    'miracle-sea': [1.35, 1.4, 1.43], // Phione
    'waterfall-pond': [1.09, 1.14, 1.17], // Manaphy
    'dark-crater': [0.94, 1.15, 1.19], // Darkrai
    'sky-peak-summit': [1, 1.1, 1.13], // Shaymin
    'hidden-land': [1.04, 0.81, 0.82], // Arceus
    'final-maze': [1.13, 1.24, 1.22], // Victini
    'mt-steel-depths': [1.15, 1.31, 1.42], // Cobalion
    'great-canyon': [1.22, 1.23, 1.25], // Terrakion
    'lush-prairie': [1.28, 1.41, 1.42], // Virizion
    'sky-peak-pass': [1.14, 1.14, 1.19], // Tornadus
    'amp-plains': [0.98, 1.13, 1.18], // Thundurus
    'wyvern-hill': [1.07, 0.69, 0.73], // Reshiram
    'far-amp-plains': [0.99, 0.75, 0.76], // Zekrom
    'northern-desert': [1.09, 0.88, 0.93], // Landorus
    'vast-ice-mountain': [0.88, 0.86, 0.89], // Kyurem
    'craggy-coast': [1.16, 1.12, 1.21], // Keldeo
    'mystifying-forest': [1.17, 1.09, 1.19], // Meloetta
    'darknight-relic': [1.01, 1.25, 1.23], // Genesect
    'treeshroud-forest': [0.99, 1.13, 1.18], // Xerneas
    'dark-wasteland': [0.79, 1, 1.06], // Yveltal
    'southern-cavern': [1.18, 0.8, 0.82], // Zygarde
    'crystal-cave': [0.97, 0.89, 0.99], // Diancie
    'deep-sealed-ruin': [1.07, 1.18, 1.21], // Hoopa
    'steam-cave': [0.91, 0.96, 0.9], // Volcanion
    'electric-maze': [1.14, 1.36, 1.31], // Tapu Koko
    'joyous-tower': [1.14, 1.14, 1.18], // Tapu Lele
    'grass-maze': [1.02, 1.47, 1.53], // Tapu Bulu
    'water-maze': [1.12, 0.85, 0.93], // Tapu Fini
    'sky-peak-7th-pass': [3.5, 2.82, 2.94], // Cosmog
    'spacial-cliffs': [2.38, 1.61, 1.69], // Cosmoem
    'solar-cave': [0.85, 1.12, 1.16], // Solgaleo
    'moonlit-courtyard': [0.67, 0.93, 0.93], // Lunala
    'poison-maze': [1.41, 1.65, 1.71], // Nihilego
    'southern-jungle': [0.71, 1.11, 1.21], // Buzzwole
    'mystery-jungle': [1.22, 1.52, 1.66], // Pheromosa
    'thunderwave-cave': [1.06, 1, 1.09], // Xurkitree
    'hidden-highland': [0.9, 1.32, 1.35], // Celesteela
    'treeshroud-thicket': [1.12, 1.2, 1.39], // Kartana
    'murky-cave': [1.1, 1.22, 1.24], // Guzzlord
    'dark-hill': [1.12, 1.03, 1.05], // Necrozma
    'buried-relic-vault': [0.94, 1.17, 1.22], // Magearna
    'murky-forest': [1.03, 1.09, 1.12], // Marshadow
    'chasm-cave': [1.78, 1.78, 1.82], // Poipole
    'chasm-cave-depths': [1.5, 1.3, 1.35], // Naganadel
    'rock-maze': [0.94, 1.45, 1.46], // Stakataka
    'dark-hill-summit': [1.28, 1.49, 1.39], // Blacephalon
    'northern-range-peak': [1.11, 1.15, 1.17], // Zeraora
    'deep-boulder-quarry': [0.81, 1.1, 1.21], // Melmetal
    'howling-forest': [1.07, 1.15, 1.24], // Zacian
    'howling-forest-depths': [1.08, 1.15, 1.28], // Zamazenta
    'barren-valley': [1.08, 0.89, 0.93], // Eternatus
    'mt-travail': [1.56, 1.82, 1.87], // Kubfu
    'mt-horn': [0.96, 1.23, 1.29], // Urshifu
    'mystery-jungle-depths': [1.13, 1.06, 1.11], // Zarude
    'sealed-ruin': [1.34, 1.8, 1.69], // Regieleki
    'southern-cavern-pit': [1.08, 1.14, 1.05], // Regidrago
    'snow-path': [1.04, 1.26, 1.29], // Glastrier
    'dusk-forest': [1.2, 1.6, 1.42], // Spectrier
    'apple-woods': [1.25, 1.27, 1.41], // Calyrex
    'tiny-meadow': [1, 1.09, 1.21], // Enamorus
    'deep-dusk-forest': [0.87, 1.03, 1.08], // Wo-Chien
    'ice-maze': [1, 1.14, 1.18], // Chien-Pao
    'desert-region': [0.82, 0.73, 0.74], // Ting-Lu
    'golden-chamber': [0.99, 1.07, 1.05], // Chi-Yu
    'deep-limestone-cavern': [0.91, 1.15, 1.16], // Koraidon
    'future-temporal-tower': [0.84, 1.05, 1.07], // Miraidon
    'rock-path': [1.1, 1.25, 1.31], // Okidogi
    'side-path': [1.33, 1.23, 1.28], // Munkidori
    'forest-path': [1.41, 1.34, 1.42], // Fezandipiti
    'uproar-forest': [1.21, 1.4, 1.48], // Ogerpon
    'crystal-cave-depths': [1.28, 1.38, 1.34], // Terapagos
    'silent-chasm': [1.17, 1.05, 1.13], // Pecharunt
};
