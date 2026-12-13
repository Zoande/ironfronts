# Ironfronts · The model collection

[Campaign screenshots](../campaign/README.md) · [Initial sketches and art direction](../../campaign-art/roster.md) · [Rebuild the models](../../../unit-art/collection/README.md)

## In the game

Select a unit in the army panel, inspect a training option or open a province building. Drag the model, pinch to zoom, or use the arrow keys, plus, minus and Home. Choose **Compare** to pin the current level. The numbered strip controls the other pane and the stats shown below it. **Packed** switches aircraft to their road appearance.

![First and final heavy tank levels, with the first pinned](comparison.png)

![A working shipyard at levels two and five](yard-comparison.png)

The two images above come from [the dossier check](../../../scripts/qa/campaign/catalogue.mjs) with the public unit and facility catalogues. Run `node scripts/qa/campaign/catalogue.mjs` against a running Vite client. The check exercises a WebGL light stage, the CPU triangle renderer and still cards on browsers without offscreen drawing. The game map runs separately.

## Studio lineups

These studio plates use the actual campaign GLBs at their highest detail. Blender Cycles provides the light and paper backdrop. Sizes share one scale within each family. Read each row from left to right, then top to bottom.

## Armored cars

![Five scout models, from open roadster to low eight-wheel scout](armored-car.jpg)

The ivory fender flash runs through all five levels. The first pair share a long bonnet. The third raises the roof for a lookout and gains cargo lockers. The final pair spread the weight across three and four axles respectively.

## Merchant fleet

![Five transports, from a coaster to a broad ocean-going freighter](transport.jpg)

The buff funnel, ivory deckhouse and red waterline carry across all five hulls. The opening facing the camera is the loading bay. The models leave it clear for the actual cargo representative. A separate plain lighter covers transitions when the viewer has no authorized transport level.

## Light tanks

![Six light designs from riveted drum to open tracks](light-tank.jpg)

A narrow ivory stripe runs down the fender. Notice the length of the back deck, the offset rounded roof on the fourth design and the open tracks on the last one.

## Medium tanks

![Seven medium designs with an evolving roofline and side skirts](medium-tank.jpg)

Read the progression in the long slope at the front, rising rear deck and rounded fifth design. The sixth gets short side panels. The last sits low across both tracks.

## Heavy tanks

![Seven heavy designs from a high-sided body to the broad slab-sided seventh design](heavy-tank.jpg)

The heavy series carries a scalloped observation crown and steps along its shoulders. A wide gallery wraps around the cast roof on the fifth and sixth designs. The seventh pulls these shapes into one broad silhouette.

Each tracked model has its own articulated belt. On the closest mesh the individual shoes travel around the wheels in both directions. The suspension moves the body independently of the wheel contacts.

## Infantry

![Seven uniformed figures in tunics, rolled kit, short jackets and a radio pack](infantry.jpg)

The first two share a long hem and leather satchel. The field pack sits high on the third figure, then settles lower as the uniform gets shorter. The last two have a woven helmet cover and a radio aerial respectively.

## Militia

![Four militia figures in rolled sleeves, a beret, a knit cap and a blue field coat](militia.jpg)

The local uniforms carry a flash of red at the collar, on the beret or in a scarf. The alternating weight of the hips, head turns and pack movement are tied to the figure's stride. Hands and boots are checked against the exported motion curves.

## Artillery

![Six field carriages with walking crews and a short tow cab](artillery.jpg)

A light spoked carriage grows a wider front and a second crew member. The low deck, widely spaced axles and seats distinguish the late designs.

## Anti-air

![Six blue and teal carriages with a low platform, open rail and stepped bridge](anti-air.jpg)

The raised circular rail frames the crew's position. In both series the final design couples to its tow cab for travel. The crew rides with the carriage while the cab clears the front and parks alongside.

## Submarines

![Eight hulls with changes in casing, sail, bow and length](submarine.jpg)

The first generation has a timber walkway over a narrow hull. The fourth extends the casing behind the sail. The last three progressively smooth away these surfaces. On the final boat the sail blends into the hull.

## Destroyers

![Eight destroyers progressing from a low flush deck to a single swept funnel](destroyer.jpg)

The raised bow on the second hull is the first change. The bridge steps up and gains enclosed wings. The funnels split, sweep back and finally merge behind the new tower.

## Cruisers

![Six cruisers with a long waist, pale funnels and a growing boat deck](cruiser.jpg)

Look for the change in forecastle height, the stepped bridge and the arrangement of boats between the masts.

## Battleships

![Six capital ships with broad timber decks, angular dazzle panels and tall signal masts](battleship.jpg)

The tallest ships have a stack of cantilevered galleries and a separate aft lookout. Each model carries a stern pennant, signal flags and a matching set of ship's boats.

## Light fighters

![Eight fighters in rows, from a fabric biplane to a silver monoplane](light-fighter.jpg)

A pilot in leather goggles sits behind the top wing of the first design. The wing drops to the belly on the fourth, the wheels tuck away in flight on the fifth and the pilot gains a bubble canopy on the seventh. Look for the ivory tail bands and blue roundels.

## Medium bombers

![Four bombers with different noses, cabins, engine fairings and wings](medium-bomber.jpg)

The blunt nose gives way to a glasshouse, while the thick wings narrow into a rounded, swept pair.

## Heavy bombers

![Eight high-wing, twin-fin and long-range airframes](heavy-bomber.jpg)

Watch the cabin grow longer, the tail split into two, and the single pair of engines become four. The last two designs have a raised spine, a single broad fin and an aluminum finish.

## Naval bombers

![Eight flying boats from a single raised engine to a long-hulled aircraft with a high tail](naval-bomber.jpg)

The first pair has an engine on struts over the high wing. Compare the development of the hull and the shape of the floats. The final plane raises its tailplane almost to the crown of the fin.

## Road transport

The cradle, axles and bed change with the load. The panels keep their original section, roundels and colors. Each fuselage is compressed to fit its carrier and the convoy deck. A covered truck is available when the projection does not disclose an aircraft.

### Fighters

![Eight packed fighter levels, with four panels on the first two trucks](packed-light-fighter.jpg)

### Medium bombers

![Four packed medium bombers](packed-medium-bomber.jpg)

### Heavy bombers

![Eight packed heavy bombers, including the detached twin fins](packed-heavy-bomber.jpg)

### Naval bombers

![Eight packed flying boats on teal carriers](packed-naval-bomber.jpg)

### Unidentified cargo

![Neutral covered truck](airplane-truck.jpg)
