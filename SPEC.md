# NameJig — Spec

A client-side web tool (GitHub Pages) that designs a **name jigsaw suncatcher** and exports laser-ready SVGs for LightBurn. Single user (me); a dense, technical UI is fine.

## 1. The object

One or more names, set in a heavy font and **welded** (letters overlap) into one connected silhouette. The silhouette is divided into jigsaw pieces cut from **transparent colored acrylic**. The pieces sit in a name-shaped pocket in a clear frame. The frame is sandwiched between clear plates, a cover slides on and locks, and the whole thing hangs in a window.

### Layers (all 1/8" / 3 mm cast acrylic by default; every thickness is a setting)

Example numbers are from the original design (W = 10").

| Part | Material | Size | Notes |
|---|---|---|---|
| **L1 backing** | clear | W × H | Plain plate. |
| **L2 frame** | clear | (W + 2·o) × H | Name pocket(s) cut out. `o` = overhang, default 0.25" → 10.5". Glued to L1, centered, top edges flush. |
| **Pieces** | colored transparent | — | Same thickness as L2. Fill the pocket. |
| **L3 cover** | clear | (W + 2·o + 2·s) × (H + crossbar + overrun) | `s` = default 0.25" → 11". Mirrored text engraved on its **back** face. |
| **L3b strips** | clear, thickness = L2 | side strips `s` wide + top crossbar | Glued under L3. Flank L2. |
| **L3c strips** | clear, thickness = L1 | side strips `s + o` wide (0.5") + top crossbar | Glued under L3b. Flank L1; the inner `o` is a lip that hooks under L2's overhang → T-slot. |

**Assembly / lock.**
1. L1+L2 (glued) slide into the cover's T-slot from the bottom until the top edges hit the 3b/3c crossbar (stop).
2. **Spring tabs** at L3's bottom edge are heat-bent ~10° toward the back. While the cover slides on, they flex against L2's face. When the cover seats, they pass L2's bottom edge and snap behind it. Press them in by hand to release.
3. So L3 runs past L1+L2's bottom edge by an **overrun** that lets the tabs clear L2's edge.
4. Tabs are **U-cut tongues** inside L3 near its bottom edge, which keeps the cover's outer edge clean. Tab parameters: count, width, length, slot (cut) width, overrun.
5. The **bend line** across each tongue's root is a **light score** (low-power engrave/line pass) that guides the heat-bend.

**Hanging.** Two holes, one at each **top corner** of the body, through **all** layers (L3 + L2 + L1). They sit below the crossbar and inboard of the L2 overhang, so they never hit the side strips. Diameter and inset are settings, and the name must stay clear of them. While it hangs, the cord pins the assembly closed.

**Islands.**
- **Counters** (inside O, A, e, g…): empty space. Nothing is cut there in L2, and the leftover is discarded. The pieces must be designed to **interlock so that none can slide into a counter** (see "Lock rule" in §3).
- **Detached marks** (i/j dots, accents): separate small pockets in L2, each with its own piece(s).

## 2. Design workflow (UI)

1. **Names**: a list of one or more names. Multiple names are **merged** into one connected shape (touching or overlapping). The tool generates several arrangement candidates (stacked/centered with overlap, staggered, offset…) and I pick one. Line overlap and offset are adjustable.
2. **Font**: one font per puzzle, from a **Google Fonts browser** with live preview of my actual names, filtered toward heavy weights. Favorites are saved locally. Letter-spacing slider (negative tracking) controls the weld.
3. **Sizing**, as a mode switch:
   - set the panel width → height follows;
   - set the letter cap height → the panel grows to fit;
   - set both panel dimensions → the name scales to the largest size that fits.

   Margins are settings.
4. **Validation** (live warnings):
   - the main body is one connected component per puzzle;
   - flag thin necks below a minimum width;
   - detect small detached components and turn them into dot pockets;
   - flag features too small to cut.
5. **Piecing**:
   - Several algorithms are offered, rendered as side-by-side thumbnails; I pick one per puzzle. No hand-editing of cut lines.
   - **Piece-size slider per name.**
   - A seeded RNG with a "re-roll" button.
6. **Coloring**: I list my stock colors. Pieces are auto-colored so no two neighbors match, with usage balanced across colors. Re-roll is available, and clicking a piece cycles or overrides its color.
7. **Engraving**: text blocks (date, message) are engraved **mirrored on the back of L3**. Position and font are settings.
8. **Preview**:
   - a realistic "light through glass" render;
   - an exploded layer view;
   - an assembly map (an image of the finished layout with piece colors, for reassembly, since pieces are packed when cut).
9. **Export** (see §4).

## 3. Geometry pipeline

```
font (TTF) ──opentype.js──▶ glyph outlines per name
   └─ tracking + auto-weld + union (Clipper) ──▶ welded name silhouettes
   └─ arrangement + union ──▶ puzzle silhouette (+ dot components, counters as holes)
   └─ piecing algorithm(name, pieceSize, seed) ──▶ cut graph
   └─ jigsaw tabs on interior cut edges ──▶ piece polygons
   └─ adjacency graph ──▶ coloring
   └─ kerf / clearance offsets ──▶ cut geometry
   └─ nesting per material sheet ──▶ sheet SVGs
```

**Auto-weld.** Some "welded" fonts have letters that barely touch, or don't touch, at a given tracking. Each glyph is slid left (binary search) until it is joined to the name so far by a neck at least the weld width (max(3.5 mm, 1.2 × min neck)), so every name comes out as one connected shape.

### Piecing algorithms (initial set)

- **Per-letter**: cut at the narrowest necks between letters; subdivide letters larger than the target size.
- **Stroke-following**: compute the medial axis/skeleton and cut perpendicular to the strokes at the target spacing. Pieces follow the letterforms.
- **Grid clipped**: a regular jigsaw grid at the target cell size, clipped to the silhouette, with slivers merged into neighbors.
- **Voronoi**: seeds placed by Poisson-disk sampling at the target density, Lloyd-relaxed, clipped to the silhouette. Organic, stained-glass look.

Rules for all algorithms:
- **Seams between different names are always cut lines**, so each piece belongs to exactly one name, which keeps per-name piece size meaningful (assumption).
- All algorithms reduce to seed points → Voronoi cells clipped to each name's region (so the "different algorithms" are seed strategies: skeleton + Poisson, k-means per glyph, Poisson + Lloyd, lattice).
- Interior joints of at least `minJoint = max(8, 2(minNeck/2 + 1.6) + 2·minWall)` mm get a jigsaw knob. Shorter joints are *incidental contacts*: straight, knobless, and not counted as a fit.
- Knobs must keep a minimum material width on both sides and stay inside the silhouette.
- Pieces smaller than 0.3 × size² are merged into their longest neighbour.
- **Repair loop.** If a joint can't get a unique knob, both pieces across it are merged, as a batch (every failed joint in one round, each piece touched once). Up to 3 rounds per layout, then the layout is re-seeded. There are up to 6 layout variants, and the user's seed always picks the first, so results are reproducible.
- **Soft contacts.** A joint shorter than 1.5 × minJoint that has no room for a unique knob may stay knobless, but only if the lock rule still holds without it. The certificate reports how many there are.

### Lock rule (no piece can move into a counter)

Counters are open voids, so the pocket wall does not hold the inner edge of a piece that borders one. That piece has to be held by its neighbors through jigsaw tabs. A knob-and-socket joint blocks in-plane motion in every direction relative to the neighbor, leaving only lift-out, which the cover blocks.

- **Every interior joint of at least minJoint carries a knob**, except soft contacts (see Piecing). Shorter contacts can't hold a knob and don't need one.
- **Joint graph check.** Build a graph: nodes are pieces plus the pocket wall ("ground"); a tabbed shared edge, or a stretch of pocket wall long enough to brace a piece, is an edge. Every piece must reach ground through tabbed joints.
- **Counter-bordering pieces** need at least one knob joint. (A knob blocks in-plane motion both ways, so any one knob ties the piece to a neighbour.)
- **Ground** is a piece with ≥ 3 mm of contact with the pocket wall.
- **Tab direction**: on an edge bordering a counter-adjacent piece, prefer the knob that points from that piece into the neighbor away from the void.
- **Ring of pieces around a counter**: a closed ring of tabbed pieces locks itself, because moving any piece inward would mean compressing the ring.
- A violation is a hard error with the offending piece highlighted. The algorithm retries (re-seeds or re-cuts locally) before giving up.

### Global uniqueness (no false fits, even flipped)

**Requirement.** No two pieces may cleanly fit together unless they are true neighbors, including when one piece is turned upside down. Every knob/socket and every border shape between two pieces must be globally unique, and the tool must **prove** it rather than just make it likely.

**Definitions.**
- Every cut between two pieces is a *joint* J with exactly one knob (Lock rule).
- The knob's *region* P is the area between its base chord and its outline. ∂P is the closed boundary of that region.
- A *clean fit* of knob i into socket j means a rigid motion M (rotation + translation, **with or without reflection**; reflection = flipped piece) puts ∂P_i within the fit tolerance τ of ∂P_j, in Hausdorff distance.
  - A knob that is more than τ too big will not seat.
  - A knob that is more than τ too small rattles by more than τ.
  - Either way it is not a clean fit.
- There are two tolerances, both settings:
  - **τ_border** (default 0.75 mm) for whole joint curves;
  - **τ_knob** (default 0.5 mm) for knob seats.

  A knob seat is a small shape. At 0.75 mm only about 23 mutually distinct knobs exist (measured), and at 0.5 mm about 140. That is too few for one tolerance on large puzzles. Both values are well above kerf + clearance (≈ 0.3 mm).

**What is proved, for every puzzle before export:**
1. **Cross pairs**: for all i ≠ j and all M (proper and improper), H(∂P_i, M ∂P_j) > τ_knob.
2. **Self-flip**: for all i and all reflections R, H(∂P_i, R ∂P_i) > τ_knob. A flipped piece can't fit back into its own spot, because every knob is deliberately asymmetric.
3. **Border shapes**: for all joints i ≠ j and all M, H(J_i, M J_j) > τ_border, where J is the whole cut curve between two pieces.

**How it is proved (sound, conservative).**
- **Invariant lower bounds first** (rigorous, cheap): diameter, convex-hull width and convex-hull perimeter are Lipschitz in Hausdorff distance (|Δdiam| ≤ 2H, |Δwidth| ≤ 2H, |Δper| ≤ 2πH). They are also unchanged by rotation and reflection. Any one gap that is large enough proves the pair distinct.
- **Branch-and-bound over all rigid motions** for the pairs that remain:
  - Search space: rotation θ ∈ [0, 2π) × translation × {proper, reflected}.
  - Translations are boxed by the fact that axis-aligned bounding boxes must agree within τ + η.
  - Each cell is evaluated at its center. For every motion in the cell, no point moves more than η = r_max·Δθ/2 + half-diagonal(Δt), so H ≥ H(center) − η.
  - Distances come from a Euclidean distance field of the target curve, with its discretization error subtracted. The moving set is sampled, which gives a lower bound on its directed distance.
  - A cell is discarded once its lower bound exceeds τ, and otherwise subdivided. If a cell gets down to η < η_min without being discarded, the pair counts as a **possible false fit**: conservative, never a false "proved".
- **Budget**: each directed proof has an evaluation budget (60k cells). Running out of budget counts as *not proved*.
- **On failure** the tool redraws that knob (new shape parameters) and re-proves only the affected pairs.
- **Certified knob library** (`src/data/knobs.json`, generated by `npm run knob-library`):
  - ~190 knob shapes, proved pairwise distinct (with reflection) and chiral at τ_lib = 0.55 mm when the library was built.
  - At run time a library knob is placed with its exact shape on a joint whose base is straight (deviation < 0.005 mm). Pairs of two such *exact* knobs, and their self-flips, are then covered by the library proof, which is valid for any τ_knob ≤ τ_lib − 0.02.
  - Pairs involving a non-library knob (random fallback draw), and all border-shape pairs, are proved at run time.
  - A unit test re-proves a random sample of library pairs.
- The UI shows a certificate: number of knobs, pairs checked, how many were settled by invariants vs. branch-and-bound, and the smallest certified margin.

**Knob design for uniqueness.** Each knob is drawn from a parametric family:
- neck width, fillet, stem height, and stem flare on each side;
- a four-quadrant superellipse head (left/right half-widths, top/bottom half-heights, squareness exponent);
- lean and head tilt, with guaranteed handedness (lean and tilt have opposite signs and the larger half-width is on the lean side), so a knob is never mirror-symmetric;
- position along the joint (off-center) and which side it points to.

Sizes scale with joint length and local room. Knob validity:
- head wider than the neck (it locks);
- minimum wall to every other edge;
- no collision with other knobs entering the same piece.

### Kerf & fit (baked into SVG; LightBurn kerf offset OFF)

Parameters:
- beam kerf;
- piece↔pocket clearance;
- piece↔piece clearance (pieces come from different sheets, so every piece edge is cut independently);
- T-slot slide clearance (width);
- tab snap overrun.

Each output path is offset according to which side is kept.

A **test coupon** generator produces:
- a small pocket with pieces at several clearances;
- a short T-slot section;
- a sample tab.

Cutting these lets me dial in the numbers.

### Units

Internal math in mm (×1000 integer scale for Clipper). The UI shows inches by default, with an mm toggle.

## 4. Output

- **One SVG per physical sheet**, grouped by material + thickness + color:
  - clear sheet(s): L1, L2, L3, 3b strips, 3c strips;
  - one sheet set per piece color.
- **Materials panel** (page inputs, saved with the project):
  - laser bed size;
  - a stock list of sheets: color (clear or a named tint), width × height, and **measured thickness**.
- **Thickness use**:
  - Part depths come from the measured thickness of the sheet each part is assigned to (L1, L2, pieces, L3, 3b, 3c).
  - Live warnings:
    - 3b sheet thinner than L2 or any piece sheet → the cover rides on the pieces / the slide binds;
    - piece sheet thicker than L2 → pieces stand proud;
    - 3c thinner than L1 → the lip doesn't seat.
  - Suggest which clear sheet to use for which part.
- **Nesting**: pieces are packed onto the stock sheets I entered (largest first, then offcuts), with free rotation, never beyond the bed size. Clear parts are nested the same way.
- SVG in real units (`width="…in"`). Operations are separated by **LightBurn palette colors**, with a configurable mapping. Defaults:
  - cut = black;
  - engrave (mirrored text) = blue;
  - bend-line light score = red (a low-power line pass);
  - reference-only geometry (assembly outlines) = a color set to "don't output".
- Download all as a ZIP, plus the assembly map and project.json.
- **Test coupon** (separate download), shelf-packed to the stock width:
  - a miniature body + cover (L1/L2/L3/3b/3c, one tongue, holes) to check the slide and the tongue spring;
  - four pocket frames at clearance −0.05/0/+0.05/+0.1 mm around the current setting, marked with 1–4 engraved dots (2 = current);
  - a two-piece knob set that should drop into the right pocket.
- Project state is saved to localStorage, with JSON export/import.

## 5. Tech

- **TypeScript + Vite**, deployed to GitHub Pages via a GitHub Action.
- **Preact + signals** for the UI. Geometry runs as pure TS modules in a **Web Worker** so sliders stay responsive.
- Libraries:
  - `opentype.js` for glyphs;
  - `clipper-lib` (Clipper 1) for union and offsets;
  - `d3-delaunay` for Voronoi;
  - `fflate` for the ZIP;
  - nesting: a conservative raster bottom-left fill (masks grown by spacing/2 + one cell; pieces tried at 12 rotations, frame parts at 0°/90°).
- **Google Fonts**: served via Fontsource. `scripts/fetch-fonts.mjs` snapshots the catalog to `src/data/fonts.json`. At run time the browser fetches static TTFs from `cdn.jsdelivr.net/fontsource/fonts/<id>@latest/<subset>-<weight>-normal.ttf` (CORS enabled, no key). It loads `latin`, and adds `latin-ext` only when a name needs a glyph that `latin` lacks.
- **Tests**: Vitest, with a bundled font fixture so no network is needed:
  - end-to-end certification for every algorithm (single and multi-name);
  - proof soundness (a moved or flipped copy is never "proved" distinct; a symmetric knob is rejected);
  - library re-verification;
  - the coupon.

## 6. Milestones

1. **Frame first**:
   - font browser;
   - welded single name;
   - sizing modes;
   - materials panel (bed size, stock sheets, measured thicknesses);
   - full layer geometry (L1/L2/L3/3b/3c, U-tongue tabs with scored bend line, holes, mirrored text);
   - kerf;
   - SVG export.

   This is enough to cut an empty frame and test the slide/lock.
2. **Pieces**: piecing algorithms, jigsaw tabs, lock-rule checking, validation, test coupon.
3. **Color & nesting**: coloring with click override, per-color sheet nesting, ZIP export, assembly map.
4. **Multi-name & polish**: merged arrangements, per-name piece size, realistic preview, persistence.

## 7. Decisions log

- **Empty counters** → counters stay as voids; pieces interlock so none can move into one (Lock rule, §3).
- **Cover tabs** → U-cut tongues inside L3.
- **Bend line** → light score.
- **Sheet and bed sizes** → page inputs (materials panel, §4).
- **Measured thicknesses** → page inputs per sheet, with fit warnings (§4).
- **Hanging** → two holes at the top corners, through all layers.
- **False fits** → globally unique knobs and border shapes, *proved* per puzzle (§3, Global uniqueness).
- **Font source** → the Fontsource catalog (all Google Fonts, static TTF per weight over a CORS CDN, no API key). The catalog is snapshotted into the repo by `scripts/fetch-fonts.mjs`.
- **Geometry library** → `clipper-lib` (Clipper 1, integer coordinates, 1 unit = 1 µm).
- **Cover side strips** → three separate strips per layer (left, right, top), as in the original description.
- **Two tolerances + knob library** → τ_knob 0.5 / τ_border 0.75, with a precomputed library proved at 0.55 (§3). A single 0.75 mm tolerance saturates at ~23 distinct knobs.
- **Short joints** → incidental contacts below minJoint; soft contacts up to 1.5 × minJoint when the lock rule still holds.
