# Game design notes

These pages describe campaign pacing and selected unit/system behavior. Authoritative rules and current values live in `src/game` and `packages/game-core`; tests and code take precedence if a value changes.

- [Army orders, selection, and scheduling](army-orders.md)
- [Campaign pacing and opening economy](campaign-pacing.md)
- [Campaign balance review and proposals](campaign-balance-review.md)
- [Air warfare, missions, and air defense](air-warfare.md)
- [Naval units, concealment, and refits](naval-units-and-refits.md)
- [Unit balance table](unit-balance.csv)

The table covers every level of each trainable unit and transport. Militia cap at Level IV and Armored Cars cap at Level V. The damage basis column distinguishes continuous surface combat from discrete aircraft attack passes. Ordinary air return fire is measured per incoming pass. Dedicated Anti-Air fire includes its base rate and its per-real-minute rate at 6× Combat. Airborne oil upkeep is measured against the Resources clock.

At the live defaults, multiply game-hour rates by 6× for combat, 30× for movement, and 3× for resources before applying game modifiers. Level VIII surface firepower reaches 6× Level I. Level VIII aircraft damage and ordinary air return fire reach 2.2×, and dedicated air defense reaches 3×. Level VIII trainable units cost 4× the material and funds and about 1.3× the manpower of Level I. Training columns show wall-clock hours at the default 2× and each facility level. Transport hulls form automatically when troops embark. Shared research is paid once per branch and level.
