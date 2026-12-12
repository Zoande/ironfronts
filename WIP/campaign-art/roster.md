# The unit collection

[Visual proposal](README.md) · [Production plan](production.md)

Every step below is a **distinct 3D model**. The steps describe the most visible change from the previous level. Use new geometry, proportion and animation throughout, with a family resemblance in the roofline, stance, hull or wing. Design the first two as siblings, sketch the final silhouette alongside them, then bridge the gap. The art direction moves from interwar improvisation to polished late industrial design within the game's existing technology levels.

The [catalog](../../src/game/units/unit-catalog.ts) and [caps](../../src/game/technology-branches.ts) yield 48 land, 28 air and 28 naval designs. The [convoy](../../src/game/naval/transport.ts) adds five more. The aircraft truck is an additional presentation state. Three rendering distances for each unit give **327 mesh representations** before support props. Reuse skeletons, materials and compatible pieces. A different paint job or a lower polygon count never counts as an upgrade.

## Land · 48

![Five scout car concepts, from a canvas roadster to a broad low scout](cars.png)

*Keep the ivory fender stripe. Watch the roof, wheel spacing and posture change. At the real camera angle the roof is often the largest visible surface.*

| Family | Designs in level order, beginning at L1 |
| --- | --- |
| Infantry | Long tunic and cap → rolled coat across shoulders → round helmet and high pack → shorter jacket and webbing → low field pack and gaiters → smock and covered helmet → compact layered field kit with radio silhouette |
| Militia | Rolled sleeves and cap → satchel and jacket → blanket roll and mixed headgear → coordinated field coats and scarves |
| Armored Car | Narrow canvas roadster → enclosed upright cab → boxy patrol car with raised roof → long six-wheel scout → low eight-wheel wedge |
| Light Tank | Tiny upright hull → extended rear deck → clipped corners → offset rounded top → wider low shoulders → compact sloping silhouette with open track outline |
| Medium Tank | Squared body and narrow track line → deeper fenders → raised rear deck → sloped front → rounded upper mass → skirted sides → broad, low, integrated hull |
| Heavy Tank | Tall slab body → projecting side boxes → lengthened tracks → deep stepped shoulders → oversized rounded crown → continuous side skirts → monumental low, wide silhouette with squared rear |
| Artillery | Narrow spoked carriage → heavy wheels and broad face → split rear profile → recessed crew platform → long twin-axle carriage → substantial low silhouette with heavy tow vehicle in travel pose |
| Anti-Air | Small open cart → wider platform → circular crew rail → raised central silhouette → angular side panels → broad wheeled carriage with stepped crew decks |

Let infantry plant their feet and shift weight. Militia carry uneven packs and settle at different times. Vehicles lean over changes in slope. Track motion, wheels and foot cycles follow distance traveled. Keep towed equipment and crews together when the formation changes direction.

## Sea · 28 plus 5 transports

![Five transport concepts evolving from a low coastal steamer into an ocean freight vessel](convoys.png)

*The buff funnel, ivory bridge and dark hull survive every refit. Compress the length difference for play so the largest model can use the campaign's legal berths. Give every variant a real boarding point.*

| Family | Designs in level order, beginning at L1 |
| --- | --- |
| Transport | Low open coaster → canvas hold and derrick → longer double hatch → paired derricks and tall bridge → streamlined freighter with open vehicle deck |
| Destroyer | Slender flush deck → raised bow → taller split funnels → stepped bridge → swept funnels → enclosed bridge wings → unified deckhouse → sleek high bow and compact tower |
| Cruiser | Long low waist → raised forecastle → tall twin stacks → wide bridge wings → stepped tower and boat deck → flowing central superstructure |
| Battleship | Broad, short hull → higher prow → tripod skyline → deeper central block → tall terraced bridge → sweeping bow and massive tower silhouette |
| Submarine | Narrow spindle → raised walk deck → upright sail → longer aft casing → wider sail cap → softened bow → swept sail → uninterrupted rounded hull |

Use the waterline as a shared scale reference. Make hulls displace the surface visually, cast a narrow reflection, rock gently at anchor, and leave persistent curved wakes only while moving. Remove every residual cue when visibility forbids it.

## Air · 28

| Family | Designs in level order, beginning at L1 |
| --- | --- |
| Light Fighter | Open biplane → faired biplane → braced high wing → low wing with fixed wheels → retracting gear profile → rounded wing tips and canopy → cut-back rear deck → clean tapered wing and bubble canopy |
| Medium Bomber | Boxy twin with fixed gear → glazed nose and enclosed cabin → streamlined nacelles and tapered wing → compact fast twin with broad fin |
| Heavy Bomber | Thick high wing → longer cabin → twin fins → deeper glazed nose → broad four-engine wing → tall shoulder and dorsal spine → cleaner nacelles and tail → long, sleek high-altitude silhouette |
| Naval Bomber | Short flying boat → raised cockpit → braced floats → broad gull wing → stepped hull and twin fins → integrated side floats → long smooth bow → ocean-going flying boat with high tail |

Carry a recognizable tail band through flight, parked, servicing and packed truck states. The aircraft truck gets a new cab, chassis and cargo cradle. Vary its packed silhouette with the authorized airframe. Use a matching model turntable and previous-level comparison in the training and upgrade panels. Refresh the dossier portraits and counter silhouettes from the same source art.

## How to judge the set

1. Show adjacent designs from above and in profile under the same light. At least one outline change must survive the middle detail mesh. Check L1 against the final design in silhouette alone.
2. Place the whole family in a moving lineup on a real road, at a real berth or over terrain. Review at normal zoom with level labels hidden. A viewer should recognize the family, order early versus late designs, and tell adjacent models apart up close.
3. Put old and new levels in one formation. Preserve a representative of each family, then spend available extra slots on distinct visible levels before duplicating a model. Keep exact counts and levels in the inspector. At strategic distance use a stable family counter.
4. Review the same models against snow, sand, woodland, sea and night backgrounds. Use restrained faction accents on panels, pennants or bands, with shape and contrast carrying identity for players who cannot distinguish team hues.
