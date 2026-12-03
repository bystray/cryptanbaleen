# Sea chart design (test.baleen.fit)

Branch `seas-design` holds the new site design, deployed to test.baleen.fit before it replaces baleen.fit.

- `sea-chart-mockup.html` — the agreed mockup. Open it from this folder: it loads the Bay figures from `server/public/assets/img/bay`.
- Concept: each chain is a sea (Robinhood, Solana, Elysium), each token a bay on its shore. Sea tabs above the chart show one sea at a time. Most bays sit under fog until scouted; the coastline is fractal.
- Entering a bay opens the Bay view (whale ladder, as `bay.html`) and the Positions view (as `index.html`) under the chart as two tabs.
- Planned routes: `/sea/<chain>`, `/bay/<token>`, `/bay/<token>/positions`; `bay.html?t=` and `/?t=` redirect there.
- Style from the ui-ux-pro-max skill: Space Grotesk, Inter, JetBrains Mono; dark first; amber accent.
