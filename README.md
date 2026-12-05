# NameJig

Design laser-cut acrylic **name-puzzle suncatchers** in the browser and export LightBurn-ready SVGs.

Each name is cut into jigsaw pieces of coloured transparent acrylic. The pieces sit in a clear frame (L2) glued to a clear backing plate (L1). A clear cover (L3) slides down over them in a T-slot channel and is held by heat-bent tongues. The piecing is **certified**: every knob and every border shape is proved globally unique, even with a piece flipped over, so no two pieces fit together unless they belong together. Every piece is also locked so it can't slide into a letter's counter.

Everything runs client-side; nothing is uploaded.

## Use

- Pick a font from the Google Fonts catalog, type one or more names, and choose an arrangement and a piecing algorithm.
- Click pieces to change their colour.
- Check the **Proof** tab for the certificate.
- **Export SVGs** gives one SVG per stock sheet, plus an assembly map and project.json.
  - Colours: cut = black, engrave = blue, bend score = red.
  - Kerf is already baked in; turn LightBurn's kerf offset **off**.
- Cut a **Test coupon** first to dial in kerf and clearances.

See [SPEC.md](SPEC.md) for the full design.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # geometry + certification tests (offline)
npm run build
npm run fonts          # refresh the Google Fonts catalog snapshot
npm run knob-library   # regenerate the certified knob library (slow)
```

Pushes to `main` are tested and deployed to GitHub Pages by `.github/workflows/deploy.yml`.
