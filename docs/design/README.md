# Sea chart design (test.baleen.fit)

Branch `seas-design` holds the new site design, deployed to test.baleen.fit before it replaces baleen.fit.

- `server/public/sea.html` — the mockup, served at https://test.baleen.fit/sea.html. It uses the Bay figures from `server/public/assets/img/bay`.
- Concept: each chain is a sea (Robinhood, Solana, Elysium). Each sea has one coastline that runs on without end, and each token is a bay on it.
- Bays are charted in the order tokens were added, starting at the home port. A new token charts the next bay at the edge of the fog, and the coast is extended by one more segment there. Segment `i`, its bay, its cape and its islands depend only on the sea's seed and `i`, so the charted coast never moves.
- A related token opens as a smaller bay inside the fjord of the token it belongs to. The fjord runs deeper inland with each one, and its mouth and the coast stay where they are. This nests: a side bay can become a fjord of its own.
- The coastline is fractal (fBm noise). Octaves are only added, never renormalised: zooming in adds finer detail and the large shape stays put. Only the stretch of coast around the view is drawn, at the detail the zoom needs, so the length of the coast does not slow the page.
- Zoom levels: far shows the coast and top-level bays only, mid adds the creatures, near adds the side bays' labels.
- Fog is drawn in screen space: the charted strip along the coast, every charted bay, and wherever the visitor has sailed are clear. Bays past the edge are spotted by sailing there.
- Demo controls: "+ Chart a new token", "+10", and "Chart a related token here" in a bay's card. Tokens added this way vanish on reload.
- Entering a bay opens the Bay view (whale ladder, as `bay.html`) and the Positions view (as `index.html`) under the chart as two tabs.
- Planned routes: `/sea/<chain>`, `/bay/<token>`, `/bay/<token>/positions`; `bay.html?t=` and `/?t=` redirect there.
- Style: Space Grotesk, Inter, JetBrains Mono; light theme only (no dark theme); amber accent.
