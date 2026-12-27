# Ozark Float Guide

A phone app for floating 13 rivers near Eagle Rock, Missouri: water levels, float plans, on-river GPS and safety info.

- `www/` is the whole app. Netlify publishes this folder as it is, with no build step.
- `www/data.js` holds the rivers, access points, hazards, gauges and three years of water history.
- `test/t.py` clicks through every screen with simulated GPS, water levels and weather. It also redraws the icons.

Before each release, raise the version (`V`) at the top of `www/sw.js`, or phones will keep the old copy.
