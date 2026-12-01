# Plonk

A free, original block puzzle you can play in the browser.

Place three pieces at a time on an 8×8 board. Fill a whole row or column and it clears. Pieces do not rotate. The run ends when none of the pieces left in the tray can fit.

## The other loop

Plonk also recreates the **ad-harvest game loop** described in a 2026 investigation (and a widely shared Short) of a popular ad-supported block puzzle. It is not affiliated with that game or its publisher. It does not copy their name, art, or assets.

What is implemented, on your device only:

- A local **value model** from device hints, region/timezone, past simulated ad revenue, and whether vibration is available (off if the browser cannot vibrate).
- **Boost then kill** — easier, line-friendly trays until you reach your average run length, so an early run can feel unusually good.
- Easier pieces when you are well **under your high score**; slightly harder trays if you play very fast or have just gone over a best.
- **High value ad harvest** — after three rewarded views, if a staged ad is worth at least 3.5× your last one, the game can help you climb **1,000 points past your high score**, then run a **death algorithm** that deals a tray that cannot be placed.
- On a loss, the first action is **Watch to continue**. The “ads” are fake. They sell nothing and do not call an ad network.
- After a continue, a **secret bump** of 10% of your high score is added to the current run.
- **Loss-timing experiments** pick when to deal the lethal tray (immediately, 15s, 30s, 1 min, 90s, or a tray later) and remember, locally, which arm you accepted.

Open **What happened?** after a run to see which of those rules actually fired. Nothing in the model or the ads is sent off the device.

## Play

**[Play Plonk](https://lamkln.github.io/plonk/)** in the browser.

Or open `index.html` from any static server:

```bash
python3 -m http.server 4173
```

Then visit `http://localhost:4173`.

Works with a mouse, a finger, or the keyboard (1 / 2 / 3 to pick a piece, arrows to move the preview, Enter to place).

## License

MIT. Original work. No official assets or trademarks of any commercial puzzle game are used.
