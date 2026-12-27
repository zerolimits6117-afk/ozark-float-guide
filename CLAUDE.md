# Ozark Float Guide

This repo is the app people have on their phones. Pushing to `main` makes Netlify publish `www/`.

There is also a preview copy in Claude: the artifact titled "Ozark Float Guide". It does not feed the phone app.

When the app changes:

1. Change both copies: `www/` here and the Claude artifact (`app.js`, `data.js`, `index.html`, `app.css`).
2. Run `python3 test/t.py`, `python3 test/maps.py` (offline maps), `python3 test/ready.py` (one-tap ready box, daylight) and `python3 test/update.py`. If gauges were added or removed, update the gauge count in `test/t.py`.
3. Push to `main` once the tests pass (the owner gave a standing OK for app updates on 2026-12-27), then check that the live site has the change before saying it is done.

Netlify stamps the version in `www/sw.js`, so it does not need raising by hand.
