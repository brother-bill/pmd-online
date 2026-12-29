# 109. An item that changes a Pokémon's gender

_Provenance: **report for the owner, nothing approved and nothing built**
(automated job 12451, 2026-12-29). The owner asked for the item the same day,
on condition that it "enforce whatever mainline/canon does". The rules in §4
are this job's proposal. Server code was read at api-time `0d11e3c5`, the
commit this workspace pins._

## §1 The answer

- **You are right: many Pokémon have no gender.** Of 1,025 species, **804 can
  be male or female, 155 have no gender, 37 are always female and 29 are always
  male** (`@pkmn/dex` 0.10.10, the data the game reads; full lists in §6).
- **No official game has an item like this**, as far as we could find. A
  Pokémon keeps its gender for life. The one exception was a side effect: until
  it was fixed, one in three female Azurill turned male on evolving
  ([Serebii](https://serebii.net/games/gender.shtml),
  [Bulbapedia](https://bulbapedia.bulbagarden.net/wiki/Azurill_(Pok%C3%A9mon))).
- **So the item is our invention, but it can respect canon:** it only switches
  a Pokémon between two genders its species really has. The other 221 species
  refuse it.
- **The server has to change first.** Today it would refuse the player's whole
  save after a registered Pokémon changed gender.

## §2 What the official games do

- **Main series.** Gender comes from the species' ratio when the Pokémon is
  created. Sources differ on when the Azurill effect ended: Bulbapedia says
  Generation VI, Serebii says Sword and Shield.
- **Explorers of Sky.** A recruit's gender is random, and guides tell players to
  look on odd floors for males and even floors for females. Gender decides the
  same evolutions as in Generation IV
  ([Evolution FAQ](https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs/59252)).
  We found nothing that changes it.
- **Super Mystery Dungeon and Rescue Team DX** dropped the gender requirement
  for evolving
  ([Bulbapedia](https://bulbapedia.bulbagarden.net/wiki/Gender-based_Evolution)).
- **How sure:** Bulbapedia and the FAQ were read through search summaries, not
  in full. "No such item" means none was found, not that a source says so.

## §3 Where gender matters in our game

| Where | What it does today |
|---|---|
| Evolution | Checked: Burmy (female Wormadam, male Mothim), Combee (female only, Vespiquen), Kirlia (male, Gallade), Snorunt (female, Froslass). **Not checked, but should be:** Salandit (only females evolve), Espurr, Lechonk and Basculin-White-Striped (each gender has its own form). A male Salandit becomes Salazzle here. |
| Eggs | The floor fixes the gender (odd male, even female). A female never hatches with an egg item if her species has both. Nothing breeds, so the item opens no breeding loophole. |
| Battle | Attract, Cute Charm, Rivalry, and the exclusive items that charm an attacker. None works on a Pokémon with no gender. Captivate's text says it needs the opposite gender, but we found no such check in the code. |
| Looks | 61 species have female art on our asset host, and the game never draws it from a Pokémon's gender. **The item would change a word on the Info panel, and nothing you can see.** Meowstic, Indeedee, Basculegion and Oinkologne keep the female as a separate species entry, with its own stats. |
| Registered Pokémon | The server keeps its own copy of the gender for wild recruits, bosses, Pit prizes, Eggs, gifts and Pokémon from brobot or Minecraft. It keeps **none** for starters, partners and raid prizes. |
| Fair-play check | If the server has a gender and the save says another, the **whole save is refused**. The newer one-Pokémon-at-a-time sync would instead **undo the change**, with the item already spent. |
| Other players | Teammates' games are sent the gender for battle and only check that it is M or F. The Dojo seal does not cover it. |

**Two bugs found on the way.** Both exist without the item:

- **Gender can re-roll by itself.** When the server has no gender for a
  Pokémon, one coming back from the Post Vault or Minecraft is given a random
  one. The same Pokémon is sent to Minecraft as having no gender (a test
  Bulbasaur went out as "N").
- **A Shedinja keeps the gender its Nincada had,** though Shedinja has none.

## §4 Proposed rules

| Question | Rule |
|---|---|
| Who can use it | Any Pokémon whose current species can be both genders, the hero and the Partner included. In town, from the bag or storage, after a yes/no question. It can be changed back with another one. |
| Refused, nothing spent | No gender; always male; always female (so never after evolving into Vespiquen, Gallade or Froslass); an Egg; a Pokémon out on a paused run. The list says why in words. |
| What it changes | Gender only. Level, moves, coat, nickname and seal stay. A male Combee made female can then become Vespiquen: that is the item's main use. |
| Registered Pokémon | Allowed, online only. The server changes its copy first, then the game changes the Pokémon and spends the item. Refused while its registration is still waiting. |
| Traded Pokémon | The buyer gets the gender it has when sold, and may use an item of their own. One in the Vault, on sale or in another game is not on the team, so it cannot be picked. |
| Been to brobot or Minecraft | Refused at first. Those games keep their own copy, so the Pokémon would be one gender here and another there. |
| How it is found | With the late-game evolution items: the evolution stalls in four late dungeons (1,000 Poké before the depth markup, like a Dawn Stone) and the Shiny and Deluxe Boxes. Never in the town shop. |

**What the server must accept first, in this order:**

1. **Store a gender where it has none,** taken from the player's save when the
   species can have it. This also stops the re-roll.
2. **A "change gender" request.** The server checks that the player holds the
   Pokémon, that its species has both genders, and that it never visited
   another game. It asks for a gender by name, so a repeated request is
   harmless.
3. **Saves from before the change.** An older save or a second device still
   says the old gender. The server must keep its own answer and send it back,
   not refuse the save.
4. **The item on its lists** of known items, before the game hands one out.

The server cannot prove an item was spent, just as it cannot for an evolution
stone. The request does stop impossible genders. Existing male Salazzle must
stay valid: fixing evolution must not make their saves fail.

## §5 Questions for the owner

1. **Build it with the rules in §4?** Recommended: yes, after the evolution fix,
   or the item does nothing for Salandit, Espurr and Lechonk.
2. **Draw the female art first?** Recommended: yes. Without it the player spends
   a rare item and sees no difference.
3. **What is it called?** It needs a name of our own. Recommended: **Mirror
   Ribbon**, beside the Luminous, Sun and Lunar Ribbons.

## §6 The lists

Base species only; regional forms follow their species.

**Always male (29):** Nidoran-M, Nidorino, Nidoking, Hitmonlee, Hitmonchan,
Tauros, Tyrogue, Hitmontop, Volbeat, Latios, Mothim, Gallade, Throh, Sawk,
Rufflet, Braviary, Tornadus, Thundurus, Landorus, Meowstic, Impidimp, Morgrem,
Grimmsnarl, Indeedee, Basculegion, Oinkologne, Okidogi, Munkidori,
Fezandipiti.

**Always female (37):** Nidoran-F, Nidorina, Nidoqueen, Chansey, Kangaskhan,
Jynx, Smoochum, Miltank, Blissey, Illumise, Latias, Wormadam, Vespiquen,
Happiny, Froslass, Cresselia, Petilil, Lilligant, Vullaby, Mandibuzz,
Flabébé, Floette, Florges, Salazzle, Bounsweet, Steenee, Tsareena, Hatenna,
Hattrem, Hatterene, Milcery, Alcremie, Enamorus, Tinkatink, Tinkatuff,
Tinkaton, Ogerpon.

**No gender (155):** Magnemite, Magneton, Voltorb, Electrode, Staryu, Starmie,
Ditto, Porygon, Articuno, Zapdos, Moltres, Mewtwo, Mew, Unown, Porygon2,
Raikou, Entei, Suicune, Lugia, Ho-Oh, Celebi, Shedinja, Lunatone, Solrock,
Baltoy, Claydol, Beldum, Metang, Metagross, Regirock, Regice, Registeel,
Kyogre, Groudon, Rayquaza, Jirachi, Deoxys, Bronzor, Bronzong, Magnezone,
Porygon-Z, Rotom, Uxie, Mesprit, Azelf, Dialga, Palkia, Regigigas, Giratina,
Phione, Manaphy, Darkrai, Shaymin, Arceus, Victini, Klink, Klang, Klinklang,
Cryogonal, Golett, Golurk, Cobalion, Terrakion, Virizion, Reshiram, Zekrom,
Kyurem, Keldeo, Meloetta, Genesect, Carbink, Xerneas, Yveltal, Zygarde,
Diancie, Hoopa, Volcanion, Type: Null, Silvally, Minior, Dhelmise, Tapu Koko,
Tapu Lele, Tapu Bulu, Tapu Fini, Cosmog, Cosmoem, Solgaleo, Lunala, Nihilego,
Buzzwole, Pheromosa, Xurkitree, Celesteela, Kartana, Guzzlord, Necrozma,
Magearna, Marshadow, Poipole, Naganadel, Stakataka, Blacephalon, Zeraora,
Meltan, Melmetal, Sinistea, Polteageist, Falinks, Dracozolt, Arctozolt,
Dracovish, Arctovish, Zacian, Zamazenta, Eternatus, Zarude, Regieleki,
Regidrago, Glastrier, Spectrier, Calyrex, Tandemaus, Maushold, Great Tusk,
Scream Tail, Brute Bonnet, Flutter Mane, Slither Wing, Sandy Shocks, Iron
Treads, Iron Bundle, Iron Hands, Iron Jugulis, Iron Moth, Iron Thorns,
Gimmighoul, Gholdengo, Wo-Chien, Chien-Pao, Ting-Lu, Chi-Yu, Roaring Moon,
Iron Valiant, Koraidon, Miraidon, Walking Wake, Iron Leaves, Poltchageist,
Sinistcha, Gouging Fire, Raging Bolt, Iron Boulder, Iron Crown, Pecharunt.

Meowstic, Indeedee, Basculegion and Oinkologne are listed as male because the
data names the male form first; their female forms are separate entries.

**Evolutions that need a gender in the main series:** female Burmy to Wormadam
and male Burmy to Mothim (level 20), female Combee to Vespiquen (21), male
Kirlia to Gallade and female Snorunt to Froslass (Dawn Stone), female Salandit
to Salazzle (33). Espurr (25), Lechonk (18) and Basculin-White-Striped evolve
either way, into the form of their gender.

**Species with female art on our asset host (61,
`src/testing/fixtures/sprite-sets.json`):** Venusaur, Butterfree, Pikachu,
Raichu, Gloom, Vileplume, Doduo, Dodrio, Rhyhorn, Magikarp, Gyarados, Eevee,
Meganium, Ledyba, Ledian, Wooper, Wobbuffet, Girafarig, Steelix, Heracross,
Donphan, Combusken, Blaziken, Beautifly, Nuzleaf, Shiftry, Medicham, Gulpin,
Swalot, Numel, Cacturne, Milotic, Relicanth, Starly, Staravia, Staraptor,
Bidoof, Bibarel, Shinx, Luxio, Luxray, Roserade, Combee, Pachirisu, Buizel,
Floatzel, Gible, Gabite, Garchomp, Hippopotas, Hippowdon, Croagunk, Lumineon,
Snover, Tangrowth, Unfezant, Jellicent, Pyroar, Meowstic, Indeedee,
Basculegion.

## §7 Where this is in the code

- Which genders a species has: `speciesGenders` and `rollGender`,
  `src/app/shared/lib/pokemon-data/pmd-species-adapter.ts`.
- Evolution: `evalReq` checks gender, `fallbackMeta` (newer species) does not,
  `src/app/features/dungeon/lib/progression/evolution.ts`. `applyEvolution` in
  `save.service.ts` keeps the old gender.
- Battle: `src/app/features/dungeon/lib/turn-system/gender.ts`. Eggs:
  `src/app/features/town/lib/eggs/`.
- Art: `pickSpriteVariant` leaves female variants out,
  `src/app/shared/lib/sprites/sprite-variant.ts`; the fix is sized as defect B
  in [the variant scan](../variant-scan-2026-12.md).
- Server (api-time): `immutableMismatch` in `pmd/registry-mirror.ts`, used by
  `reconcileRegister` (whole save) and `registerVerdict` (one Pokémon).
- Travel: `pmdView` and `depart` in pmd-contracts' `travel.ts`; the first
  game's gender always wins.

## Open items

- none (proposed as a ticket by job 12451): gender checked for the newer evolutions, and
  cleared for Shedinja (§3).
- none (proposed as a ticket by job 12451): the server stores a missing gender (§4 step 1).
- none (proposed as a ticket by job 12451): female art drawn by gender (§5 question 2).
- none (waits for the owner's answers in §5; proposed as tickets by job 12451): the
  server's change-gender request, and the item itself.
