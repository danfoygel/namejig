# NameJig

Design laser-cut acrylic **name-puzzle suncatchers** in the browser and export LightBurn-ready SVGs.

Each name is cut into jigsaw pieces of coloured transparent acrylic. The pieces sit in a clear frame (L2) stuck to a clear backing plate (L1); every glued-on part is cut from acrylic with 3M transfer tape (467MP or 468MP) laminated to one side or both. A clear cover (L3) slides down over them in a T-slot channel and is held by heat-bent tongues. The pieces have curved edges with round, classic jigsaw knobs, and the piecing is **certified**: every cut between two pieces is proved globally unique, even with a piece flipped over, so no two pieces fit together unless they belong together. The holes inside and between letters are filled with clear parts glued into the frame, and every piece is locked so it can't slide.

Everything runs client-side; nothing is uploaded.

## Use

The design is built in five steps, walked in order with **Next**:

1. **Names & font**: type one or more names, pick a font from the Google Fonts catalog, an arrangement and the size. Each word is shown in its own colour.
2. **Pieces**: choose how the names are cut into pieces and how big they are. No connectors yet. Optionally add an **L4 border**: a frame of jigsaw pieces with their own piece length and size plot, glued round the cover's front.
3. **Connectors**: knobs go on every joint and are proved unique; joints that get none merge their pieces. The **Proof** tab has the certificate.
4. **Colours**: pick the acrylic colours on offer; pieces are coloured so touching ones differ. Click a piece to change its colour. The border gets a colour of its own.
5. **Frame & export**: frame, fit, sheets and engraving, then export.

- **Export SVGs** gives one SVG per stock sheet, plus an assembly map and project.json.
  - Colours: outline cut = black, inside cuts (holes, tongue slots, the pocket's scrap) = red, engrave = blue (text) and orange (the L4 border's glue lines). Put the red layer above black in LightBurn's Cuts list so the insides are cut before the parts drop free.
  - Kerf is already baked in; turn LightBurn's kerf offset **off**.

See [SPEC.md](SPEC.md) for the full design.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # geometry + certification tests (offline)
npm run build
npm run fonts          # refresh the Google Fonts catalog snapshot
```

Pushes to `main` are tested and deployed to GitHub Pages by `.github/workflows/deploy.yml`.
