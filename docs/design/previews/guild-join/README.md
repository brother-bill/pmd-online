# Joining a Guild without asking

These pictures are from before the Guild Roll's new look (doc 87 §6.6,
[its pictures](../guild-roll-restyle/README.md)).

Doc 87 §6.5: the leader's checkbox on the Edit page, and a Guild's card with
its new line and its Join button, before the press, for a player who was
already waiting, and after joining. Every name is made up, and so are the
server's answers.

| Screen | Pictures |
|---|---|
| Desktop, 1440×810 | [sheet](desktop.png) |
| Phone upright, 390×844 | [sheet](phone-upright.png) |
| Phone sideways, 844×390 | [sheet](phone-sideways.png) |
| Phone upright, in Spanish and in Japanese | [sheet](phone-upright-es-ja.png) |

The new lines, for the owner to change:

| Where | English | Spanish | Japanese |
|---|---|---|---|
| The checkbox | Anyone can join without asking | Cualquiera puede entrar sin pedirlo | だれでも もうしこみ なしで はいれる |
| Under it | Players join at once while there is room. Someone your Guild declined or removed still has to ask. | Los jugadores entran de inmediato mientras haya sitio. Quienes tu Gremio rechazó o expulsó todavía tienen que pedirlo. | あきが あれば、すぐに ギルドに はいります。まえに ことわった プレイヤーや はずした プレイヤーは、いままでどおり もうしこみが いります。 |
| The Guild's card | You can join without asking | Puedes entrar sin pedirlo | もうしこみ なしで はいれます |
| Its button | Join | Unirme | はいる |

`node scripts/capture-guild-join.cjs` takes these again, over a built e2e
app.
