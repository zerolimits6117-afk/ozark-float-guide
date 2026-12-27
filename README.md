# Ozark Float Guide

A phone app for floating 38 river sections across the Ozarks and Missouri: water levels, float plans, on-river GPS and safety info.

- `www/` is the whole app. Netlify publishes this folder as it is, after stamping a new version into `www/sw.js`.
- `www/data.js` holds the rivers, access points, hazards, gauges and three years of water history.
- `test/t.py` clicks through every screen with simulated GPS, water levels and weather. It also redraws the icons.

Netlify stamps the version (`V`) in `www/sw.js` on every release, so installed phones pick up updates by themselves. There is no need to raise it by hand.
