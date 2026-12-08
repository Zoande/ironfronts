# The living campaign map

**Start with one coastal province.** Give it a curved road passing a stand of trees, a town entrance, a working quay and an airfield. In one continuous shot, the player should be able to follow a column into town, see a cruiser turn a turret offshore, follow its shot to the quay, and see the nearest infantry duck while the rear of the column keeps marching. After the fight, the smoke clears. The broken roof is still there. At campaign zoom the same scene should tell the player who is arriving, where the fight is, and which way the losing side is going.

## Starting point

Development already has 19 campaign representations, three mesh detail levels per family, infantry fieldworks, ground engagement transitions, aircraft banking and landing gear, and clearance checks for ship hulls. The next work is how these pieces meet. Treat building HP and province morale from 1–100 as available at implementation. The naval bomber has a staged art asset and joins the campaign when its gameplay unit exists. [Unit art](../unit-art/README.md) · [Road engagement](assets/engagement/road-engagement.mp4) · [Roster reel](assets/roster/campaign-roster.mp4)

## 1. Put the whole formation on the map

Sample a position and tangent **along the road curve for each slot**. The first axle rounds a bend while the last gun is still approaching it. Foot columns can use the shoulder. A long vehicle needs clearance along its full swept footprint, including between snapshots. Sample wheel and track contact across the slope, ease hull pitch and roll, and drive the gait from distance traveled. The towed artillery model travels barrel-first.

Give roads, bridge decks, deep water, shore staging areas, building footprints and tree clusters a consistent placement query. Search nearby legal slots when space is tight. Compress a formation at a bridge and let it open again beyond the exit. At contact let infantry fan into streets and gaps in the trees. Let armor leave the road where its footprint fits. Only foot troops build cover. Vehicles ease away their lead before center contact. Reinforcements enter through free slots, withdrawing survivors turn back onto their route, and winners gather toward the province center. Keep representative identity and animation phase through a turn, a roster update or an interrupted order.

**Review gate.** Follow the outside wheel of a tank, one infantry figure and the back of a gun carriage through a coastal hairpin, a battle and an interrupted retreat. Repeat at a bridge and across the wrapped map seam. No wheel skates sideways over water, no ship cuts the cape and no survivor blinks out to change pose.

The coastal pilot is available on the overhaul branch. The replay shows a mixed column rounding the bank, deploying and withdrawing. The review includes the crossing and seam checks, the software-renderer comparison and the capture instructions. [Watch the pilot](assets/coastal-column/coastal-column.mp4) · [Read the measurements](assets/coastal-column/README.md)

## 2. Give every exchange a visible beginning and end

Extend the existing army presenter, weapon sockets and pooled effects. For a visible combat event, associate a displayed source, a displayed destination, a release cue and an arrival cue. Sample the source socket after hull movement, mount rotation and animation. Use the same target point for aim, the visible path and the receiving reaction. Retain the identity of the target through the short sequence. A committed shot finishes at its committed point if the target moves. A new burst can acquire a new target. For a hidden attacker, show only the impact information the player is entitled to see. [Army presenter](../src/app/army-presentation.ts) · [Combat feedback](../src/app/combat-feedback.ts) · [Effect pool](../src/rendering/combat-effects.ts)

| Interaction | What the player can follow |
| --- | --- |
| Infantry across a road | Leading figures set down sandbags. Once the front opens, one leans out, shoulders the rifle, fires, lowers it and reloads. A short flash and a chip from the opposite barricade connect the two figures. Stagger the section so the whole line never performs one clip in unison. |
| Armor and field artillery | A turret visibly rotates while the hull can hold its road heading. The gun settles, flashes at the barrel tip and recoils. A field piece lowers its trails before the first shot and gathers them for travel. Give shells enough screen time to follow at normal zoom. Nearby figures flinch or duck and resume their prior action. |
| Ship against ship or shore | The moving hull keeps its course while the visible mount turns. Stagger flashes across the mounts taking part. A water arrival throws a narrow splash that collapses into rings. The same effect arriving on the quay throws grit or masonry. A wake bends behind the hull and dies away when it stops. A submerged contact leaves only cues permitted by its detection state. |
| Fighter, bomber and anti-air | A fighter banks into a visible pass. A bomber carries its motion through release and pulls away while the payload continues toward the authorized impact point. An anti-air mount turns and elevates before a rising tracer meets an airburst at flight height. A nearby crewman looks up or ducks briefly. A distant column keeps its cadence. |
| Loss and recovery | A hit can cause a small interruption. A confirmed loss gets its own terminal motion. A retreat stays a moving formation. A unit disappearing into fog follows the visibility rules. Each outcome must read differently with particles turned down. |

Bound cosmetic wind-up so the client never postpones a gameplay result. At accelerated speed, sample fewer representative exchanges and keep one complete release-to-impact beat. On pause freeze it. On reconnect reconstruct durable poses from the current snapshot and discard expired exchanges. Use event identity or an existing sequence cursor to prevent duplicate bursts. Preserve the authoritative center, targeting, damage and fog rules throughout.

**Review gate.** Watch a tank turn to a second target, a cruiser fire while moving and an aircraft cross a coastline. Step the recording frame by frame through release and impact. Check socket alignment and target height, then watch again at normal zoom with labels, sound and most particles off.

## 3. Make the port a real transfer point

Pair a land staging area and a sea berth with one agreed quay edge, ramp direction and approach path. Trucks queue clear of the ramp, infantry carry a few shared crate props, and vehicles roll toward the deck. Use representative loading gestures so a stack of fifty does not require fifty actors. The last troops fade as loading completes and the underway transport takes over. On arrival the ship settles at the berth, the transport fades, and the same troop families emerge on legal shore slots. Keep the army selectable throughout. Give beach transfers a shore-specific staging layout wherever the game permits them.

**Review gate.** Record embarkation, a voyage around a headland and disembarkation without a cut. Rejoin halfway through unloading and check that progress resumes from the right point. Include an occupied quay, a mixed stack with aircraft trucks, and an interrupted order wherever the game permits it.

## 4. Author the town and the land around it

Build one block at a time around the actual route, entrances and berth. Use one palette of plaster, brick, timber, roofing and painted steel. Change roofline, spacing and yard furniture across districts. Leave a readable road through a dense town and open ground around its functional landmark. The production set covers all nine building types. [Building roster](../src/game/building-ids.ts)

| Art set | Silhouettes to author |
| --- | --- |
| Barracks, recruitment office, fort | Long barrack roofs and a drill yard, a compact civic frontage and flag, a low earth-and-masonry perimeter. |
| Tank plant, ordnance, industry | Broad sawtooth assembly roof and vehicle doors, separated low magazines and stores, a taller chimney and clustered workshops. |
| Shipyard, airbase, missile site | Crane and slipway at the water, the existing runway with its hangar and tower, a distinct service apron and site structure. Preserve the identifying feature through damage. |
| Filler buildings and port furniture | Small homes, shopfronts, corner blocks, warehouses, sheds and fenced yards. Use lamps and bollards to show the street or quay edge. Reserve the biggest shapes for facilities. |
| Trees and rural ground | Broadleaf crowns, tall narrow conifers, low scrub, hedgerows and field edges. Vary cluster density by terrain. Leave gaps along roads and keep roots clear of bridges and buildings. Individual crowns give way to canopy clusters with distance. |

Make one healthy and one damaged street readable at the typical campaign camera before expanding the kit. Use a common pivot, footprint and entrances across each building’s intact model and three ruin stages. Keep repairable pieces such as roofs, doors and tower caps on consistent attachment points. Instance repeated modules and share material atlases.

## 5. Let damage tell the history of the province

| Source | Proposed visual rule |
| --- | --- |
| Functional building HP | Starting art bands are intact above 75% HP, damaged stage 1 at 51–75%, stage 2 at 26–50% and stage 3 at 25% or below. A roof patch gives way first, then an open bay or exposed interior, then a recognizable shell. At zero HP follow the building lifecycle supplied by gameplay. Repair restores the appropriate pieces on the same plot. |
| Province morale | Begin with bands of 76–100, 51–75, 26–50 and 1–25. Each lower band raises the share and severity of worn or ruined **filler** plots. Rank plots deterministically by province and street so the same houses deteriorate first. Keep healthy pockets even in the lowest band. Low morale can read through boarded openings, patched roofs and fewer lit windows without perpetual smoke. |
| Battle damage to filler | Assign a visible impact to a nearby eligible decorative plot using a stable plot ID. An impact in an empty field leaves a ground mark. A hit on a warehouse block can open one roof and scatter a short-lived dust cloud. Combine the local scar and the morale-driven stage by taking the more severe of the two, capped at stage 3. A healthy province can carry one badly hit street; a quiet low-morale province can look worn across several streets. |
| Recovery and persistence | Render observed HP changes immediately and soften the visual change with dust or a repair beat. Use a small recovery margin and stagger filler repairs to avoid flicker at morale boundaries. Rising morale restores the morale contribution. Battle scars clear according to a shared recovery rule. For durable battle scars, reuse projected devastation or a compact visible per-province scar record if available. A late join must recover the same durable state. Client-only impact marks expire locally. |

**Review gate.** Compare the same block in four conditions: high morale after bombardment, low morale in peacetime, a damaged factory among healthy homes, and a repaired factory in a still-damaged neighborhood. Reload independently on two clients and compare the durable silhouettes. Reassignment of ownership must preserve the street layout.

## 6. Give quiet moments as much care as combat

Let one or two local details explain what a place is doing. In a working port a crane lowers a crate beside a waiting transport. At an active factory a wisp rises from a stack. On a country road a single crown moves in the wind while a column passes through its shadow. After a fight the last dust settles, the barricades remain briefly, and the road becomes readable again.

Use the existing rain and daylight across the whole scene. Wet roads suppress loose dust. Smoke, flags and treetops share a wind direction. Night lights follow roads and inhabited blocks, while a ruined roof stays dark. Anchor optional sound to the same visible cues, with distance and overlapping voices capped. At strategic zoom keep the town silhouette, route, ownership and battle direction clear. At tactical zoom spend detail on the selected action.

## 7. Roll out against measured budgets

Keep authoritative changes limited to information the client genuinely needs and is allowed to see. Inventory the projected HP, morale, fronts, cargo, visibility and events before requesting any protocol additions. Use stable IDs and sparse updates for changed buildings or provinces. Keep ambient animation, model placement, recoil, debris, smoke and most repair presentation on the client.

- **Geometry.** Start close-up ordinary houses around 300–900 triangles, landmarks around 1,000–3,000 and trees around 80–250. Treat these as first-pass art budgets. Count all visible ruin pieces. Use a simpler silhouette at each distance and keep one resident art family across quality presets.
- **Rendering.** Reuse the campaign instance batches, texture atlases, LODs, animation palettes, chunk visibility and effect pool. Batch by mesh, damage stage and material across visible plots. Swap only changed instances. Pool impact marks and stagger ambient motion. Give feedback for selected units and nearby impacts priority over distant dust.
- **Measurement.** Lock camera, viewport, weather, event sequence and unit counts. Replay a quiet town, mixed coastal fight and busy port with an air raid on Low and default High. Record p95 frame time, draw calls, submitted triangles, peak effects, GPU memory where available and camera-pan stalls. A provisional acceptance budget is at most 10% higher p95 frame time than the matched baseline on the same device, while meeting its agreed frame-rate target. Record hardware and software-renderer results separately. [Quality presets](../src/graphics/quality.ts)
- **Release.** Each milestone gets a short normal-zoom MP4, a close-up showing the changed behavior, and the matched performance numbers. Test Low, reduced effects, the 2D fallback, fast-forward, fog transitions, rejoining and map wrap. Expand to other provinces after the pilot passes.

## Implementation order

| Milestone | What earns the next step |
| --- | --- |
| 1. Coastal road | One mixed column rounds the bend, sets up, fights and regroups on legal surfaces. |
| 2. Connected combat | A moving mount, a shore impact and an air interception can each be followed from source to reaction. |
| 3. Working quay | A selectable mixed army loads, sails and unloads through one uninterrupted sequence. |
| 4. First district | One functional facility, a residential block and a forest edge establish scale and sightlines. HP, morale and local battle damage pass the four-condition comparison. |
| 5. Full art set | All nine functional families, their three ruin stages, the filler kit, vegetation and ambient variants work across representative provinces. |
| 6. Campaign sign-off | The coastal province plays from peacetime through a combined engagement, withdrawal and recovery at both map scales within the measured budget. |

**First implementation ticket:** choose and save the coastal test camera and its baseline, then fix road-slot sampling and swept footprint placement for infantry, one tank and one artillery piece. That single replay becomes the comparison shot for every later milestone.

## Pilot progress

Milestones 1–3 run in the campaign presenter. The review films follow a road column, a coastal engagement and a port-to-port crossing. The next milestone is the first district, with one functional facility, a residential block and a forest edge. [Coastal column](assets/coastal-column/README.md) · [Combat and quay](assets/coastal-exchanges/README.md)
