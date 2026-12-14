# Campaign pacing and opening economy

The campaign timeline follows real time by default. Movement runs at 30×, training at 2×, construction at 7×, combat at 6×, research at 1× and resources at 3×. Daylight follows the separate real-time visual clock.

Military research progresses one level at a time: complete the previous level, then pay the next level's normal cost and research time. It has two concurrent slots and a full branch takes 176 game hours. Research is available from the start. Construction uses researched facility levels and production uses the appropriate completed facility.

In the debug inspector, Movement also controls retreats and naval transit. Training includes refits. Construction controls building queues. Combat includes troop healing, warhead accrual, reveal and devastation timers, and AI planning. Research controls how quickly queued research completes. Resources controls production, stockpile limits, upkeep, shortages, and army supply. The two presets apply 1× or 50× to all six systems. The visual clock continues to follow real time.

Idle and moving land armies recover continuously inside territory their country controls. At 6× combat speed, uninterrupted healing restores 15% of each surviving unit group's maximum HP in 24 real hours. At 12× it restores 30%. Healing pauses during combat, including bombardment, and while troops are in transit by sea or in foreign territory. Alliances and right of way do not grant healing. Recovery caps at full health for the surviving troops.

AI countries stagger strategic and research decisions. Combat speed can lengthen the time between strategic checks, which are always at least one real minute apart. Recruitment, Industry, and military construction checks are at least one real hour apart. From 23:00 to 08:00 Amsterdam time, the AI issues no new movement or attack orders. Existing orders continue.

AI land forces can invade a player's starting provinces along a shared land border with one of the AI's still-held starting provinces. Capturing a border province gives the AI no new invasion rights. Player-occupied territory remains open to invasion by land and, starting 24 real hours after war is declared, by sea. Existing wars without a real declaration timestamp start their delay when the save is first loaded under these rules.

## Treaties

Ongoing treaties have an agreed term of 1–30 real days from acceptance. Either signatory can cancel at any time. Unanswered offers expire after two real days. A ceasefire leaves the war in place and suspends combat and capture. A force entering the other signatory's territory breaks the ceasefire immediately. An encounter in neutral territory leaves it active.

Each named treaty can contain multiple articles. An Alliance grants mutual passage and shared intelligence. Each side can grant Right of Way or Intelligence Sharing independently. A Defensive Pact calls only the attacked country's direct guarantors into the war. A Peace Treaty ends the war and blocks new declarations between the signatories while it remains active.

Capturing a starting province held by an enemy returns it to its original country when the capturing country has an active Alliance or Defensive Pact with that country.

Either side can commit resources or territory as one-time transfers. Use **Province Transfer** to pick one province held by the giving party. **Country Transfer** opens the political map with starting borders and includes every core province of the selected country that the giver holds. The proposal records those provinces. If the set changes, update the proposal before signing. The game checks ownership, payments, and storage under the final ownership before applying the exchange. A payment that will not fit is rejected without changing balances or territory. Transferred buildings go with their provinces, and the previous owner’s queues and rally points clear. Transfers settle once when both parties sign; a transfer-only agreement becomes Completed rather than an ongoing diplomatic commitment.

Automated countries review incoming treaties on staggered real-time schedules. The composer shows their acceptance assessment based on relations, relative strength, threats, and the proposed commitment. Automated governments can respond, counter, or initiate their own proposals.

## Provincial economy

Every province produces funds, manpower, and one of food, stone, metal, or oil. Output varies by population and geography. Nations with at least four provinces start with a producer for each resource. Smaller nations can buy resources they lack through the market.

The market lists buy and sell offers from commanders and automated national economies. Posting an offer reserves the funds or goods until the order fills or is cancelled. Compatible offers match at the best available price, with older offers first at the same price. Offers can also be taken in part. The seller pays a 10% tax on each fill. AI and neutral economies review offers every two to three and a half real minutes on staggered schedules. They can reserve a small portion of their own funds or stock for offers even when their supplies are healthy.

Occupied provinces produce 50% of their funds and resource output and 25% of their manpower. These rates apply until the original owner recaptures the province. The province panel shows gross output per real day. The top bar shows net income per real hour, with gross production and upkeep in the tooltip.

Industry can be built in owned cities and increases local resource and funds output. Base manpower production is 40% lower across all provinces, preserving the original distribution. A Recruitment Office multiplies the reduced local rate, including in occupied provinces.

Barracks, Ordnance Workshops, Recruitment Offices, and Forts can be built in any owned province. Tank Plants and Missile Sites require a city. Shipyards require a city with navigable sea access. Training and construction each hold up to eight orders per province, including the active job.

| Industry level | Resource bonus | Funds bonus | Construction time |
| --- | ---: | ---: | ---: |
| I | +20% | +30% | 8 game hours |
| II | +50% | +65% | 18 game hours |
| III | +115% | +135% | 36 game hours |
| IV | +240% | +260% | 72 game hours |
| V | +500% | +500% | 144 game hours |

Recruitment Offices and Forts each have five levels available without research. Forts increase defensive fire when a land army's actual position is within 0.5 world units of the center of the province it controls. At levels III–V, a stationary garrison appears as an unidentified contact under normal observation. A scout with the matching reveal level can identify it, and firing temporarily reveals it.

| Level | Recruitment Office manpower | Fort defensive fire | Fort camouflage | Fort build time at 7× | Fort funds | Fort stone | Fort metal |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| I | 2× | +10% | — | 30 min | 500 | 260 | 0 |
| II | 3× | +30% | — | 2 h | 1,500 | 700 | 100 |
| III | 4× | +50% | 1 | 6 h | 4,500 | 1,800 | 650 |
| IV | 5× | +100% | 2 | 16 h | 12,500 | 4,200 | 2,400 |
| V | 8× | +200% | 3 | 32 h | 30,000 | 8,500 | 6,500 |

The Technology panel governs unit tiers, refits, and naval logistics. The Experimental tab previews future Drone and Nuclear research. The Train tab shows the highest researched level of each unit. A finished facility can train it at any facility level. Building upgrades are available without research. Each production facility has five levels with 1×, 2×, 4×, 10×, and 16× training speed. Level I Infantry in a Level I Barracks is the 15-minute baseline at the default 2× training speed. Apply the unit’s work multiplier and divide by the facility’s speed boost. Level VII Infantry takes 24 hours in a Level I Barracks and 1 hour 30 minutes in a Level V Barracks. The Train and Build workshop shows current jobs and previews upcoming entries in each queue.

All countries start with Transport Ships Level I, so land armies can embark immediately. New campaigns require Level I research for militia, anti-air, aircraft, and warships. [Unit research times and costs](unit-balance.csv)

| Level cap | Research lines |
| --- | --- |
| IV | Militia, Medium Bomber |
| V | Armored Car, Transport Ships |
| VI | Artillery, Anti-Air, Light Tank, Battleship, Cruiser |
| VII | Infantry, Medium Tank, Heavy Tank |
| VIII | Submarine, Destroyer, Light Fighter, Heavy Bomber, Naval Bomber |

When campaigns reload, retired troop and hull levels map to the highest remaining level with the same percentage of health. Retired training orders retain their completion percentage and payment record. Active research for retired levels is refunded.


## National Power

The command bar shows your country's Power and a breakdown of military, territory, and economy. The military score uses health and firepower across all armor classes for every unit. Embarked troops count once as cargo. Every controlled province adds 400 points, with an additional 800 for a city. Gross resource production contributes a smaller amount and uses base hourly income, independent of the debug speed.

## Opening balance and saves

Opening reserves give countries room to build and trade, and local income supports their starting garrisons. The balance check covers every nation with territory on both compiled maps.

Every national stockpile resource has a minimum capacity of 50,000, including manpower. Above that floor, capacity equals domestic hourly production × 78 × the live Resources multiplier. There is no world-average fallback. Market reservations count toward capacity. Storage updates immediately when the Resources multiplier changes; surplus above a reduced limit is discarded. Hover over a resource in the HUD to see its storage limit.

Connected armies can replenish only the reserve supported by their own paid upkeep. Support is weighted by the funds, food, metal and oil that formation actually consumes, including doubled oil use while airborne. Unrelated resource shortages do not reduce its support. Existing reserves above that supported level decline gradually; completely unpaid upkeep exhausts a full connected reserve over 24 resource-hours. Funding restores fast replenishment, and the existing supply effectiveness thresholds apply. Disconnected armies still consume reserves at their normal upkeep rate. See [economy, diplomacy and easy AI rules](economy-diplomacy-ai.md) for precise limits and AI information rules.

Older saves retain stockpiles within the storage limits, ownership, military facilities, and unit research. Older eight-level buildings map to the first new tier with at least the previous bonus. Outstanding building research and redundant construction orders are refunded. Retained construction orders keep their work and original cost. Existing engineers become infantry at the same level. Retired extraction construction and research orders are cleared, and base production is regenerated from the original map.
