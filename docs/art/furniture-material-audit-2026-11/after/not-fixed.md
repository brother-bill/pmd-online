# Remaps the color grade could not fix

Written by `scripts/capture-furniture-material-audit.cjs` from the after capture (grades on) and the before capture (grades off). 120 of 130 graded models are fixed by the rule in the script's header; these are not, and go to the operator's Tripo re-texture with the proposal's own re-texture and replace rows.

| Model | Family | Remap | Why |
|---|---|---|---|
| `card_table` | basics | #351911 → hearthWalnut | did not land (48% → 49% of the model within ΔE 10 of the target; nearest #592b1f at ΔE 7.8) |
| `pot` | yard | #674f26 → terracotta | did not land (18% → 17% of the model within ΔE 10 of the target; nearest #aa5529 at ΔE 5.2) |
| `bell` | yard | #663224 → orchardOak | did not land (40% → 60% of the model within ΔE 10 of the target; nearest #9c5337 at ΔE 6.6) |
| `anvil` | crafted | #573728 → orchardOak | did not land (0% → 6% of the model within ΔE 10 of the target; nearest #b66c3f at ΔE 8.5) |
| `spinning_wheel` | crafted | #3e2e26 → orchardOak | did not land (14% → 43% of the model within ΔE 10 of the target; nearest #a06442 at ΔE 3.7) |
| `potters_wheel` | crafted | #2e2111 → orchardOak | did not land (22% → 24% of the model within ΔE 10 of the target; nearest #a25d39 at ΔE 2.4) |
| `extra_fireplace_small` | extra | #a58c7f → orchardOak | did not land (18% → 25% of the model within ΔE 10 of the target; nearest #ad6948 at ΔE 2.8) |
| `garden_scarecrow` | garden | #cb3f3a → orchardOak | did not land (24% → 19% of the model within ΔE 10 of the target; nearest #895234 at ΔE 9.4) |
| `statue_jirachi` | statue | #a7a5a1 → riverStone | did not land (31% → 43% of the model within ΔE 10 of the target; nearest #85807d at ΔE 2.4) |
| `toys_train` | toys | #602b1b → honeyPine | did not land (18% → 19% of the model within ΔE 10 of the target; nearest #d49c63 at ΔE 1.1) |

## Also for the re-texture

The proposal (`docs/art/furniture-sets-2026-11/README.md`, "Fates for every audited model") gives these no remap at all: re-texture `kotatsu`, `wardrobe_closet`, `plank_table`, `statue_piplup`, `statue_cyndaquil` and `statue_groudon`; replace `stump_table_indoors`, `trunk_small` and `trunk_large`.
