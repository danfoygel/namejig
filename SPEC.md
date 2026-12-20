# NameJig — Spec

A client-side web tool (GitHub Pages) that designs a **name jigsaw suncatcher** and exports laser-ready SVGs for LightBurn. Single user (me); a dense, technical UI is fine.

## 1. The object

One or more names, set in a heavy font and **welded** (letters overlap) into one connected silhouette. The silhouette is divided into jigsaw pieces cut from **transparent colored acrylic**. The pieces sit in a name-shaped pocket in a clear frame. The frame is sandwiched between clear plates, a cover slides on and locks, and the whole thing hangs in a window.

### Layers (all 1/8" / 3 mm cast acrylic by default; every thickness is a setting)

Example numbers are from the original design (W = 10").

| Part | Material | Size | Notes |
|---|---|---|---|
| **L1 backing** | clear | W × H | Plain plate. |
| **L2 frame** | clear, 467MP on one side | (W + 2·o) × H | Name pocket(s) cut out. `o` = overhang, default 0.25" → 10.5". Glued to L1, centered, top edges flush. |
| **Pieces** | colored transparent | — | Same thickness as L2. Fill the pocket. |
| **Gap parts** (G1, G2, …) | clear, 467MP on one side | the name's holes | Same thickness as L2. The spaces between letters and the counters inside them (see Islands), stuck down to L1 in the pocket. |
| **L3 cover** | clear | (W + 2·o + 2·s) × (H + crossbar + overrun) | `s` = default 0.25" → 11". Cut **front face up**. Text engraved on its **front** face, mirrored so it reads from the back; the bottom lines sit in the overrun strip under the L4 border. |
| **L3b strips** | clear, 468MP on both sides, thickness = L2 | side strips `s` wide + top crossbar | Stuck to L3 in front and to 3c behind. Flank L2. |
| **L3c strips** | clear, plain, thickness = L1 | side strips `s + o` wide (0.5") + top crossbar | Stuck under 3b by 3b's back tape. Flank L1; the inner `o` is a lip that hooks under L2's overhang → T-slot. |
| **L4 border** (optional) | one tinted colour, 468MP on one side | a band `b` wide (default 1") round L3's outline | Jigsaw pieces glued to L3's **front** face, outer edge flush with the cover's. It covers the margins of the clear frame and the tongues (which are bent before it goes on). Its piece outlines are engraved on L3 to place them by. See §3, L4 border. |

**Transfer tape.** Every part that is glued on is cut from a sheet with 3M adhesive transfer tape laminated to it before cutting, so it is peeled and stuck rather than glued. Each sheet in the materials panel names its tape (467MP, 2 mil = 0.05 mm; 468MP, 5 mil = 0.13 mm) and whether it is on one face or both, and the sheets taped differently are cut lists of their own:
- **467MP on one side**: L2 (to L1) and the gap parts (into the pocket), where the thin tape keeps the pocket depth true. The parts are drawn as seen from the front and their tape goes on the back, so these sheets are cut **taped face down**.
- **468MP on one side**: the L4 border pieces (to L3's front), on a taped version of the border's colour, which the materials list gains while the border is on (and loses when it is off or changes colour). Nothing fits against the border, so its tape's thickness doesn't matter, and the thicker tape beds down over the glue lines and text engraved on L3 without trapping air, which would show through the tinted border. Cut **taped face down**, like the 467MP sheets.
- **468MP on both sides**: the 3b strips, stuck to L3 in front and to 3c behind. So 3c is cut from a plain sheet and its lip, where L2 slides, has no tape on it. The two 5 mil layers are the slot's play (below).
- L1, L3, 3c and the names' pieces are plain.

L2's tape runs out past L1 onto its overhang, where it would drag on 3c's lip: once L2 is stuck to L1, it is rubbed off there.

**Assembly / lock.**
1. L1+L2 (glued) slide into the cover's T-slot from the bottom until the top edges hit the 3b/3c crossbar (stop).
2. **Spring tabs** at L3's bottom edge are heat-bent ~10° toward the back. While the cover slides on, they flex against L2's face. When the cover seats, they pass L2's bottom edge and snap behind it. Press them in by hand to release.
3. So L3 runs past L1+L2's bottom edge by an **overrun** that lets the tabs clear L2's edge.
4. Tabs are **U-cut tongues** inside L3 near its bottom edge, which keeps the cover's outer edge clean. The outermost tongues sit an **inset** (default 1.5″) in from the body's sides and any others spread evenly between, leaving the middle of the strip for the bottom engraving. Tab parameters: on/off, count, width, length, slot (cut) width, relief hole diameter, root margin, tip gap, inset. With the tongues off, L3 has no slots (and the assembly drops the bending step) but keeps its overrun strip, so the bottom engraving and the L4 border don't move.
5. Each slot leg ends at the tongue's root in a round **relief hole** (default 2.5 mm), centred on the bend line with its inner edge flush with the tongue's side, so the root keeps its full width. A square slot end gathers the flex stress into a sharp corner where acrylic cracks; the round end spreads it. The bend line is not scored: a score is a notch right where the tongue flexes. A warning shows if the holes leave under 1.5 mm of cover below them.

**Hanging.** Two holes, one at each **top corner** of the body, through **all** layers (L4 + L3 + L2 + L1). They sit below the crossbar and inboard of the L2 overhang, so they never hit the side strips. Diameter and inset are settings, and the name must stay clear of them. While it hangs, the cord pins the assembly closed.

**Islands.**
- **Counters** (inside O, A, e, g…): filled. Each counter (less the pocket clearance all round) is a gap part, cut from the clear sheet with 467MP on one side and stuck into the pocket like the spaces between letters, so its edge holds the pieces round it like the pocket wall (see "Lock rule" in §3). A counter under 1 mm² is too small to cut and stays empty.
- **Rounded corners**: the outside corners of the gap parts, and of L2 where it meets the pocket, are rounded to the **corner radius** (default 1 mm, a setting; 0 keeps them sharp). Where two letters' outlines run together, or where L2 reaches up into a notch between a letter's legs (an M's, a W's), the acrylic ends in a sharp tip: a hairline that chars on the laser and snaps off when the part is weeded or its backing peeled. Rounded, it ends short of the point, which is left open.
  - *Gap parts*: each is rounded by a morphological opening at twice the radius. One too thin somewhere for the full radius (the opening would split it or wear it away) takes the largest of half, a quarter, … that keeps it whole, and under 0.05 mm stays sharp.
  - *L2*: what an opening of L2 at twice the radius takes away within reach of the pocket is trimmed off, but only where it is a tip, meeting the rest of the frame in one place. A strip thinner than that which joins the frame at both ends (between a dot's pocket and its stem, say) is a bridge and stays, so the pocket keeps its shape; L2's outer edges are never touched. The pocket edges beside a trimmed tip hold no piece (the lock rule sees them as open edges).
  - A project saved before the setting existed keeps sharp corners (radius 0), so its hand merges still apply.
- **Pocket scrap**: the cut list cuts the name's holes (the spaces enclosed between letters and the counters) out of that scrap, in place, so the scrap comes away shaped like the letters. L2 and the gap parts are both cut from the 467MP sheet, so those islands are the gap parts, stuck back into the pocket, and are not cut again elsewhere. If "Gap parts" in the materials panel is set to a sheet other than L2's, they are nested on that sheet instead, and the islands cut from the scrap are just scrap. With several names, seams cut the scrap into one piece per name, along the lines that split the pieces between names (an overlap goes to the earlier name). Nothing else is nested into the pocket, so the scrap stays whole.
- **Detached marks** (i/j dots, accents): separate small pockets in L2, each with its own piece(s).
- **Thin-necked frame**: a part of L2 that reaches the rest of the frame only through a neck narrower than **min frame neck** (default 3 mm, a setting; 0 turns it off) would snap off, so it is cut away with the pocket and left empty: the pocket edges beside it hold no piece (the lock rule sees them as open edges). One between two letters is glued back in as a gap part; one in a bay of a single letter is not. The neck is found with a morphological opening of L2 at that width; parts it splits off from the main frame go, neck included, while thin tips of the main frame stay (rounded to the corner radius, see Rounded corners). A warning says how many parts were cut away.

## 2. Design workflow (UI)

The design is built in five explicit steps, walked in order with **Next** / **Back** (a stepper in the header shows where I am). Each step decides something, and the later steps build on it: changing a step's settings closes the steps after it until I walk forward again. Each step computes only as far as it needs, so the early steps are quick.

- **Step 1 · Names & font**: names, single colour mode, arrangement, font, tracking, min neck, size and margins (items 1–4 below). Each word is shown in its own colour (each name, in single colour mode); nothing is cut into pieces yet. A quick estimate of the welds shows at once, and the exact layout replaces it a moment later.
- **Step 2 · Pieces**: the piecing algorithm, piece size, seed and whether pieces stay within words (item 5), and the L4 border (on/off, width, its own piece length, with its own size plot). Pieces are shown with straight cuts and no connectors, and can be merged by hand. These are exactly the pieces step 3 starts from.
- **Step 3 · Connectors**: knobs on the step-2 pieces, the uniqueness proof and the lock rule (§3), with the knob settings (min wall, lock margin, τ) and **Try again**. Joints that get no unique knob merge their pieces (the repair loop); the view shows which. Pieces are uncoloured in steps 2 and 3.
- **Step 4 · Colours**: which tinted sheets are on offer (colour, name, on/off, pieces per colour), the L4 border's colour, the automatic colouring and re-colour, and clicking a piece to change its colour (item 6), with the fewest colours the layout needs and a highlight of touching pieces that share one. A suncatcher preview shows the result in light.
- **Step 5 · Frame & export**: frame, cover, fit, materials (sheet sizes, thickness, counts), engraving, the previews and export (items 7–9).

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
   - Several algorithms are offered, rendered as side-by-side thumbnails; I pick one per puzzle. No hand-editing of cut lines, but in step 2 I can merge two touching pieces by clicking one and then the other (undo and clear are in the sidebar). Merges are saved against the cut they were made on, so a re-roll or a new piece size starts without them.
   - **Piece-size slider** (one size for all the names), with a scatterplot of the names' piece sizes. The L4 border has its own piece-length slider and scatterplot (length along the side × depth across).
   - A seeded RNG with a "re-roll" button.
6. **Coloring**: I list my stock colors. Pieces are auto-colored so no two neighbors match, with usage balanced across colors. Re-roll is available, and clicking a piece cycles or overrides its color.
   - **Single colour mode** (a step-1 switch, off by default): every piece of a name is cut from the same colour, picked from the colours ticked for that name. Names get different colours wherever there are enough colours (touching names first); clicking a piece cycles its whole name through the colours no other name wears. Two names that end up sharing a colour are warned about, since their connectors were not proved against each other (§3). In this mode no merge (sliver, tiny-piece, repair or by hand) joins pieces from different names, and cuts between words carry knobs like any other cut. So do cuts between names, unless **Connectors across names** (a step-3 switch, shown in this mode, on by default) is off: then they get only the bowed edge, the lock rule must hold without them, and the certificate counts them.
7. **Engraving**: text blocks (date, message) are engraved **on the front of L3, mirrored, so they read from the back**. L3 is cut front face up, so the glue lines and score lines go on that face too. A line goes either in the **bottom strip** (the overrun below the body, between the tongues; centred in the part of it the L4 border covers, when the border is on, so the border seals it from the front) or at the **top** (in the margin below the crossbar). Warnings when bottom text runs into a tongue, is taller than the strip, or reaches above the border; and when the border hides top text. Size is a setting.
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
- **Keep pieces within words** (on by default): each word (names on separate lines, and space-separated words within a name) is pieced on its own, and no merge (tiny-piece or repair) joins pieces from different words, so every piece stays inside one word. Where two words weld, the earlier word owns the overlap. A cut between two words carries no knob (only the gently bowed edge), so no tab pokes from one word into another; the lock rule must still hold without them, and the certificate reports how many such seams there are. Pieces that touch across a word seam are still neighbours for colouring, so they never share a colour. Off: regions are per name, and merges may cross between names.
- All algorithms reduce to seed points → Voronoi cells clipped to each name's region (so the "different algorithms" are seed strategies: skeleton + Poisson, k-means per glyph, Poisson + Lloyd, lattice).
- **Cut tidying** (after slivers are fixed): a cut that ends just short of a corner of the outline (within 8% of the piece size, at least 1.2 mm) is moved onto the corner; where four pieces meet at a point, or two junctions stand closer than 15% of the piece size, one cut is slid along the other until they stand apart; and a cut square across a stroke that leaves a piece nearly a rectangle (filling 90% of its smallest enclosing rectangle) is tilted to about 25°. Grid piecing keeps its crossings and rectangles. Each move redraws the cut straight and is kept only if both pieces stay whole and get no more fragile.
- **Every cut is a classic jigsaw edge.** The edge shape follows Draradech's open (CC0) jigsaw generator: three cubic Béziers per edge, with one round tab whose neck and head size come from a tab unit T, plus small jitter on the shoulders, tab position, tab height and head lean. The edge is laid along a gently bowed baseline (one cubic C- or S-curve off the joint, control points up to ±20 % of its length), like the curved edges of a real puzzle. A joint with a corner in it (left by a merge) is first cut straight across from end to end, and follows its smoothed bend only if that does not fit.
- Interior joints of at least `minJoint` also get one jigsaw knob. `minJoint` is measured, not estimated: the widest of the regular tab shapes (corners of the neck pinch and head spread ranges) at the smallest size its neck and lock margin allow, plus `minWall` either side, with no fixed floor (min neck, min wall and lock margin alone decide it). At the defaults it is about 9.7 mm, set by the pinched-neck, wide-head shape. When the lock margin binds instead, narrow-headed shapes (little natural overhang) must scale up the most and set it. Shorter joints are *incidental contacts*: a gentler bow, no tab, and not counted as a fit.
- Cuts (edge and tab) must stay inside the two pieces they separate, keep a minimum material width to every other edge (including the other cuts of both pieces) and to themselves, and never self-intersect. Near a joint's end points a cut may come no closer to a neighbouring edge than 75 % of what the original straight joint had.
- Final pieces are rebuilt from their rings: every joint stretch is replaced by its cut curve, so neighbours share exactly the same points.
- **No fragile slivers.** Voronoi cells ignore the silhouette's shape, so a cell edge can meet the outline at a shallow angle (a long thin wedge), a cell can wrap round a notch and leave a thin prong on the far side, or a cell can leak across a weld into the next letter. Thin acrylic like that snaps. In step 2, right after the cells are clipped, each piece is checked with a morphological opening at width w = max(4 mm, 1.4 × min neck) and again at w/2 (a wedge looks the same at any scale, but a hairline spike off a wide body only shows at the finer one). A *thin part* is what the opening removes, if it runs more than 0.95 w past where it meets the kept core, measured from that meeting line so a prong that doubles back alongside its own piece counts at full length. That passes corners of about 40° and wider. Each thin part goes to the neighbour across its cut (most shared cut first), cut off along the chord of the opening's arc so the new cut is straight and meets the outline steeply. A piece that is thin all over merges whole into a neighbour. A move is kept only if both pieces stay single shapes without holes and are less fragile together than before, and never across a word seam (Keep pieces within words). So a letter that is thin to begin with, with no cut to blame, is left alone.
- **No piece wraps a sharp notch.** Where the outline turns inward through less than 75° (the V where an M's stem meets its diagonal, or the cusp where two welded letters meet), stress gathers at the tip, and a piece bent round it snaps there. Such a notch is found by looking 0.5 mm along the outline either side of each inside corner, so a rounded tip counts as one corner. A piece that wraps one is cut in two with a straight line from the tip that leaves at least 50° either side. The cut runs to another sharp notch of the same piece if it can (cusp to cusp across a weld's neck), else to the far edge, as short and square to it as it can, snapped to a corner within 1 mm so it leaves no sliver of edge. The smaller half becomes a piece of its own, or, if it is under 0.3 × size², goes to a neighbour; if neither works for any cut, the notch stays wrapped rather than leave a crumb. The tiny-piece merge never makes a union that wraps a notch neither piece wrapped.
- **Straight cuts.** Moving slivers and splitting at notches leave cuts that turn a corner partway, a step in what should be one line. Each cut between two pieces of the same word that strays more than 0.1 mm from the straight line between its ends is redrawn along that line, the material between the two changing sides, if both pieces stay whole and neither gets a thin part or a wrapped notch. Each piece changes at most once per pass.
- These three passes and the tiny-piece merge (next rule) take turns, up to 3 rounds, since a merge can make a new sliver or a bent cut; the cuts are straightened once more at the end. Whenever two pieces are joined (a sliver move or a merge), gaps under 5 µm between them are bridged: cells clipped separately can round their shared cut a micron differently, and without the bridge their union falls in two and a hairline piece beside it could never merge.
- Pieces smaller than 0.3 × size² are merged into their longest neighbour.
- **Repair loop.** If a joint can't get a unique knob, both pieces across it are merged, as a batch (every failed joint in one round, each piece touched once). Only joints that need it are merged: every failed joint of at least 1.5 × minJoint, and failed shorter ones (soft contacts) only where they border a piece that can move (Lock rule, §3). A piece that can move with no failed joint of its own (every joint too short for any knob, the rest of its edge open) is merged across its longest joint. A round that does not reduce the number of failed joints is undone, since it would only make pieces larger. Up to 3 rounds. Only one layout is built per run.
- **Try again.** A button (step 3) draws the connectors again on the same step-2 pieces in the background and switches to the new attempt only if it is strictly better: fewer joints without a unique knob, then fewer pieces that can move (Lock rule, §3). It never re-cuts the pieces: that is step 2's re-roll. The attempt number is saved with the project, so results are reproducible; changing anything the pieces depend on goes back to attempt 1.
- When a name's pieces come out much larger than its piece size (average √area over 1.4 × the size), a warning gives the size they came out at.
- **Soft contacts.** A joint shorter than 1.5 × minJoint that gets no provably unique knob may stay knobless, but only if the lock rule still holds without it. The certificate reports how many there are.

### L4 border

An optional frame of jigsaw pieces, `b` wide (a setting), glued round the front of the cover with its outer edge flush with L3's outline, so it runs over the crossbar, the strips and the tongue overrun. It is one more layer, in one colour of its own.

- **Pieces.** A corner piece (`b` square) at each corner, and each side cut straight across into pieces `b` deep and about the border's piece length long (a setting of its own, apart from the names' piece size; default 0.9"), the cuts jittered by the step-2 seed. Step 3 turns every cut into a classic jigsaw edge with a knob, exactly as for the names. Pieces can be merged by hand in step 2, but never with a name's piece.
- **Hanging holes** go through the border. A corner piece grows along its side until no cut passes within (hole radius + min wall + 2.5 mm) of a hole, a side cut steps round one, and in step 3 every bow and knob keeps min wall from the holes as from any edge. A warning names any hole that still meets a cut, or that comes within min wall of the band's edge.
- **Proof.** Its cuts are proved unique among themselves (any rotation, translation or flip), not against the names' cuts: its colour tells its pieces apart. So the names don't use the border's colour (it is greyed out for them in step 4) unless a name has no other ticked, which is warned about. The certificate counts the border's pieces and knobs.
- **Lock rule.** The border is glued down, so both its edges count as walls and the lock rule is about the names.
- **Colour.** Chosen in step 4 (default: the last piece colour); clicking a border piece steps it through the tinted sheets.
- **Glue lines.** The outline of every border piece is engraved on L3 as a 0.4 mm line, on its front face (the face up when cut) as drawn, right where each piece goes. The lines stop 1 mm short of L3's own cut edges (outline, tongue slots, holes). A piece that comes within 6 mm of the box round a line of text gets no outline of its own, rather than a clipped one: its sides are still marked by its neighbours' whole outlines, and no line comes nearer the text than 6 mm. They are engraved in orange, a layer of their own, apart from the blue text. The cut-sheet view shows the engraving.
- Warnings when the band hides part of the name or of the top engraving (the band covers the frame's margins; widen them or narrow the border). The bottom engraving is meant to be under it.

### Lock rule (no piece can move into an empty space)

The name's holes are filled with glued-in gap parts, which hold like the pocket wall. What is left open is a hole too small to glue in (under 1 mm²), the point beyond each rounded tip of a gap part or of L2, and a part of the frame cut away at a thin neck in a bay of one letter (Islands, §1); nothing holds a piece's edge there. The pieces otherwise fill the pocket, so a piece that can move at all can only move into one of those. The rule is checked directly as rigid-body mobility, from the final cut curves and the pocket wall, not from knob counts:

- **Model.** Each piece gets a small in-plane motion: slide x, slide y and turn. Every straight edge of every cut and of the pocket wall forbids the two sides from pressing into each other (the wall stays still). This is exact to first order for polyline geometry: along a straight edge the condition is linear, so its two ends stand for all of it. Open edges impose nothing.
- **Locked** means the only allowed motion is no motion, for single pieces and for any group of pieces moving together. Lift-out is blocked by the cover and is not part of the check.
- **Knobs need no special case.** A knob's undercut forbids pulling apart, so a knob joint holds its two pieces rigidly together by geometry. Equally, a knobless piece is fine when its shape holds it: the wall wraps around it, or its cuts converge or bow so it cannot slide along them. A piece whose cuts run parallel toward an open space can slide into it, and is reported.
- **Solving.** Pairs held rigid by their joint alone are glued into one body. Bodies held still by the wall and by bodies already found still are fixed, one at a time. A remaining body that can move with everything around it still is movable. Each body left is then tested in a linear program over the free bodies around it, which finds motions that need several pieces to move together; a body proved still is fixed, and fixing resumes from it. The LP perturbs its zero bounds by ~10⁻⁹ so the simplex does not stall at the degenerate start.
- **Every interior joint of at least 1.5 × minJoint carries a knob** regardless (see Piecing): that is about the puzzle holding together in the hand and about uniqueness, not about the frame.
- A violation is a hard error listing the pieces that can move; the knobless joints beside them are highlighted. The repair loop merges across failed joints beside those pieces before giving up.

### Global uniqueness (no false fits, even flipped)

**Requirement.** No two pieces may cleanly fit together unless they are true neighbors, including when one piece is turned upside down. Every cut between two pieces must be globally unique, and the tool must **prove** it rather than just make it likely.

**Definitions.**
- Every knobbed joint has a *cut* C: the whole curve between the two pieces, edge and tab together, from one end of the joint to the other.
- A *clean fit* of two pieces along cuts i and j means a rigid motion M (rotation + translation, **with or without reflection**; reflection = flipped piece) puts C_i within the fit tolerance τ of C_j, in Hausdorff distance. A knob may seat in a wrong socket, but if the cuts around it differ by more than τ the pieces cannot lie flush, so it is not a clean fit.
- One tolerance, **τ** (default 0.5 mm, a setting), above kerf + clearance (≈ 0.3 mm). It sets how many knobs a puzzle can hold: at 0.4″ pieces about 22 at 0.75 mm against about 47 at 0.5 mm, and every joint that gets none is merged away or left as a plain contact. Knobs go first to the joints the lock rule needs (long joints, and those of pieces bordering an open space).

Tabs themselves are the plain classic shape, so they are not unique on their own: uniqueness comes from the whole cut. The classic generator's own jitter (±4 %) is too slight for that at τ = 0.75 mm, so cuts get three extra sources of variety that still look like a real puzzle: the overall bow, tab sizes from the minimum up to 2.2× it, and a tab anywhere from 30 % to 70 % along the edge. Tab size matters most: a 23 mm joint holds about 85 provably distinct cuts this way, against about 26 with sizes up to 1.4× and the classic 40–60 % placement. A cut and its mirror image count as the same, so only the size of the tab's offset helps, not its direction. (An earlier design proved the knob seats unique on their own, which needed hook-like asymmetric heads that are fragile to cut.)

**Single colour mode.** A piece's colour tells which name it belongs to, so a cut need only differ from the cuts that share a name with it: a cut inside name A is proved against every other cut with a piece of A on either side, and a cut between names A and B against every cut that touches A or B. Cuts with no name in common are not compared. This leaves far more cuts for each joint, so more joints keep a knob.

**What is proved, for every puzzle before export:**
1. **Cross pairs**: for all knobbed joints i ≠ j and all M (proper and improper), H(C_i, M C_j) > τ.
2. **Self-flip**: for all i and all reflections R, H(C_i, R C_i) > τ. A flipped piece can't fit back into its own spot. Tabs sit off-centre where the joint has room (at least 1.1 mm, up to 20 % of the joint length) and bows, shoulders and head lean are random, so cuts are almost never mirror-symmetric; the ones that are fail this check and are redrawn.

**How it is proved (sound, conservative).**
- **Invariant lower bounds first** (rigorous, cheap): diameter, convex-hull width and convex-hull perimeter are Lipschitz in Hausdorff distance (|Δdiam| ≤ 2H, |Δwidth| ≤ 2H, |Δper| ≤ 2πH). They are also unchanged by rotation and reflection. Any one gap that is large enough proves the pair distinct.
- **Branch-and-bound over all rigid motions** for the pairs that remain:
  - Search space: rotation θ ∈ [0, 2π) × translation × {proper, reflected}.
  - Translations are boxed by the fact that axis-aligned bounding boxes must agree within τ + η.
  - Each cell is evaluated at its center. For every motion in the cell, no point moves more than η = r_max·Δθ/2 + half-diagonal(Δt), so H ≥ H(center) − η.
  - Distances come from a Euclidean distance field of the target curve, with its discretization error subtracted. The moving set is sampled, which gives a lower bound on its directed distance.
  - A cell is discarded once its lower bound exceeds τ, and otherwise subdivided. If a cell gets down to η < η_min without being discarded, the pair counts as a **possible false fit**: conservative, never a false "proved".
- **Budget**: each directed proof has an evaluation budget (60k cells). Running out of budget counts as *not proved*.
- **On failure** the tool redraws that cut (new bow and tab) and re-proves it against the cuts accepted so far. Later attempts use calmer bows and smaller, squatter, more compact tabs (for short joints and thin pieces).
- The UI shows a certificate: number of knobs, cut pairs checked, how many were settled by invariants vs. branch-and-bound, and the self-flip checks.

**Cut design.** Each knobbed cut is drawn from:
- the bow: cubic control offsets p, q at 1/3 and 2/3 of the joint, each up to ±20 % of its length;
- the tab (classic control points, in mm): neck pinch ±(0.8–1)·T, head spread ±(2.0–2.5)·T and head height (2.5–3.1)·T (the classic shape has 1, 2 and 3; a slightly pinched neck under a wide head gives the round, bulbous head of a real puzzle tab), tab height jitter ±0.4 T, head lean ±0.2 T, shoulder jitter ±3 % of the edge. The shoulders sit 3 T either side of the tab (the classic 20 % / 80 % of the edge at t = 0.1 L), so a tab keeps its shape on short edges. For each drawn shape, T is measured: from the smallest size whose neck and head overhang meet the knobs' min neck (default 3 mm, a setting of its own, separate from step 1's min neck) and the lock margin (head width minus neck width, default 1.2 mm, a setting) (+6 % / +12 %) up to 2.2× that (or 13 % of the edge), within the room the edge has. Neck and lock are checked in the tab's own frame and corrected for the bow's curvature under the tab, which only pinches a tab on the concave side (on the convex side both neck and overhang grow); if the bow would pinch them, the bow is flattened just enough;
- the knob's position along the joint (off-centre) and which side it points to.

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

### Units

Internal math in mm (×1000 integer scale for Clipper). The UI shows inches by default, with an mm toggle.

## 4. Output

- **One SVG per physical sheet**, grouped by material + thickness + color:
  - clear sheet(s): L1, L3, 3c strips;
  - clear with 467MP on one side: L2 (with the gap parts in its pocket);
  - clear with 468MP on both sides: 3b strips;
  - one sheet set per piece color;
  - the L4 border's colour with 468MP on one side: the border's pieces.
- Each taped sheet's file name says its tape (`…-467mp-one-side.svg`, `…-468mp-both-sides.svg`), its cut-sheet view carries a badge, and `cut-list.txt` lists every sheet with its tape and parts.
- **Materials panel** (page inputs, saved with the project):
  - laser bed size;
  - a stock list of sheets: color (clear or a named tint), width × height, and **measured thickness**.
- **Thickness use**:
  - Part depths come from the measured thickness of the sheet each part is assigned to (L1, L2, gap parts, pieces, L3, 3b, 3c).
  - The tape counts. The cover's slot, between L3's back and the front of 3c's lip, is 3b plus the tape between them (3b's two faces, and 3c's front if it had any): 3 mm + 2 × 0.13 mm = 3.26 mm by default, so L2's overhang has 0.26 mm of play. The pieces sit on L1, behind L2's tape, so they get that and 0.05 mm more. The materials panel shows both.
  - Live warnings:
    - L2 thicker than the slot → the slide binds; the pieces thicker than the room under the cover → the same;
    - piece sheet thicker than L2 and its tape → pieces stand proud;
    - gap parts and their tape not as thick as L2 and its tape → they don't sit flush;
    - 3c thinner than L1 → the lip doesn't seat;
    - a glue line with no tape on either face (L2–L1, 3b–L3, 3c–3b, the gap parts);
    - tape on 3c (bare on its lip, where L2 slides) or on both sides of L2 (its front would stick to the cover).
  - Suggest which clear sheet to use for which part.
- **Nesting**: pieces are packed onto the stock sheets I entered (largest first, then offcuts), with free rotation, never beyond the bed size. Clear parts are nested the same way.
- SVG in real units (`width="…in"`). Operations are separated by **LightBurn palette colors**, with a configurable mapping. Defaults:
  - cut, outlines = black;
  - cut, inside a part (mounting holes, tongue slots, holes in a piece, the cuts through L2's pocket scrap) = red, so they can be cut first, while the part is still held by the sheet;
  - engrave, text = blue;
  - engrave, the L4 border's glue lines = orange (LightBurn 05), a layer of their own so they can be set apart from the text;
  - reference-only geometry (assembly outlines) = a color set to "don't output".
- Download all as a ZIP, plus the assembly map and project.json.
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
  - proof soundness (a moved or flipped copy is never "proved" distinct; a symmetric cut is rejected);
  - curved-cut placement (stays inside its two pieces with walls, knobs round and locking).

## 6. Milestones

1. **Frame first**:
   - font browser;
   - welded single name;
   - sizing modes;
   - materials panel (bed size, stock sheets, measured thicknesses);
   - full layer geometry (L1/L2/L3/3b/3c, U-tongue tabs with relief holes, holes, engraved text);
   - kerf;
   - SVG export.

   This is enough to cut an empty frame and test the slide/lock.
2. **Pieces**: piecing algorithms, jigsaw tabs, lock-rule checking, validation.
3. **Color & nesting**: coloring with click override, per-color sheet nesting, ZIP export, assembly map.
4. **Multi-name & polish**: merged arrangements, per-name piece size, realistic preview, persistence.

## 7. Decisions log

- **Counters** → filled with glued-in gap parts, like the spaces between letters; pieces still interlock so none can move into what is left open (Lock rule, §3).
- **Cover tabs** → U-cut tongues inside L3.
- **Bend line** → no score (a notch where the tongue flexes); the slots end in round relief holes instead.
- **Sheet and bed sizes** → page inputs (materials panel, §4).
- **Measured thicknesses** → page inputs per sheet, with fit warnings (§4).
- **Hanging** → two holes at the top corners, through all layers.
- **False fits** → globally unique knobs and border shapes, *proved* per puzzle (§3, Global uniqueness).
- **Font source** → the Fontsource catalog (all Google Fonts, static TTF per weight over a CORS CDN, no API key). The catalog is snapshotted into the repo by `scripts/fetch-fonts.mjs`.
- **Geometry library** → `clipper-lib` (Clipper 1, integer coordinates, 1 unit = 1 µm).
- **Cover side strips** → three separate strips per layer (left, right, top), as in the original description.
- **Classic jigsaw edges** → every cut is a classic jigsaw edge (Draradech's Bézier shape) on a gently bowed baseline. Uniqueness is proved on whole cuts at one tolerance (0.75 mm). This replaced asymmetric hook-shaped knobs with a separately proved knob library, whose hooks were fragile.
- **Short joints** → incidental contacts below minJoint; soft contacts up to 1.5 × minJoint when the lock rule still holds.
