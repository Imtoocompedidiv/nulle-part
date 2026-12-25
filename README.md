# Nulle part

[Open the map](https://imtoocompedidiv.github.io/nulle-part/) · [Français](README.fr.md)

Type a word and a country grows from it: mountains, glaciers, lakes, villages, roads, footpaths and some three hundred place names, drawn as a sheet of the Swiss national map would be. The same word always gives the same country. None of them exists.

[![The Prasengo sheet, grown from the seed 42](docs/sheet.jpg)](https://imtoocompedidiv.github.io/nulle-part/#42)

Click anywhere on a sheet to plant a hiking signpost. Its arms point where the paths leave, and the times on them follow the formula used on real Swiss signs.

![A signpost, with the route and its profile](docs/signpost.jpg)

Everything runs in the page. There is no server, no terrain data, no map library and no runtime dependency: about 4,000 lines of TypeScript, shipped as 100 kB of script, and four typefaces.

## How a country is made

![The ground after 0.3, 0.7 and 6.3 million years of rivers, then after the ice](docs/growth.jpg)

**Rivers first.** The ground rises for 6.4 million years while rivers cut into it, following the stream power law. The equation is solved with the implicit method of Braun and Willett [1], which stays stable for steps of 100,000 years. Water is routed by priority-flood [2] over a queue of ten-centimetre buckets, with the randomised directions of Fairfield and Leymarie [3] so that streams do not lock onto the grid. The grid starts at 100 m and is refined to 50 m, then 25 m.

**Then ice.** Snow above the old snow line flows down the same valleys. Where enough of it gathers, it scours a trough whose width depends on the flux. Hollows left behind by the ice become lakes. Those too small or too shallow are filled with silt.

**Then ground cover.** Cliffs, scree, forest and today's glaciers follow from slope, height, exposure and rock strength.

**Then people.** The town goes where flat land, water and access meet. Roads are least-cost paths that may not exceed the grade a bus can climb, so on a steep slope the cheapest way up is a hairpin. Nothing in the code draws hairpins.

**Then names.** Each drainage basin speaks one of the four languages of Switzerland, which puts the language border on the watershed. Names travel between neighbours: a hut takes the name of its glacier, which had it from the peak above.

**Then the drawing.** Relief is shaded from the north-west with warm lit slopes and blue-grey shadows, after Eduard Imhof. Cliffs are drawn as hachures along the fall line. Each name proposes several positions, every position has a price that counts what it would cover, and names settle by order of importance.

![Detail of a sheet](docs/detail.jpg)

## What is checked

The tests grow whole countries and measure them (`tests/country.test.ts`). Results over nine seeds:

| Measured on the finished country | Lowest | Highest |
| --- | --- | --- |
| Concavity of rivers, slope against drained area [4] | 0.40 | 0.48 |
| Hack's exponent, river length against basin area | 0.45 | 0.52 |
| Height error of the drawn contours, 99th percentile, for a 20 m interval | 0.84 m | 0.95 m |
| Median grade of the roads | 2.1 % | 6.0 % |
| Share of road steeper than 13 % over 200 m | 0 % | 0.5 % |
| Overlapping names | 0 | 0 |

Concavity is how fast rivers flatten as they gather water. The solver is built on 0.5, and the test makes sure that it survives the ice, the lakes and the refinement of the grid. Hack's exponent links the length of a river to the size of its basin. Nothing sets it. Hack [5] measured 0.6 in the field; these countries come out below, which means that their small basins are rounder than natural ones.

**One seed, one country, on every engine.** Browsers may differ in the last digit of `Math.sin` or `Math.exp`, and erosion amplifies such differences until a river changes valley. The generator therefore uses only the operations that the standard fixes to the last bit (`+ - * /` and `Math.sqrt`) and builds the others from them. A test forbids the rest. The continuous integration grows the same seed in Node, Chrome, Firefox and Safari's WebKit and compares fingerprints.

## Limits

- A country takes four to six seconds to grow on a GitHub runner, in Chrome, Firefox and WebKit alike. A phone needs longer.
- The sheet has edges: rivers leave through two to four gaps in its frame, and no neighbouring sheet continues them.
- Ice is a sculptor here, with no dynamics. Glacier outlines come from a mass balance and a plastic-ice thickness.
- Romansh names use the sounds of Engadine valleys and would not all convince a speaker.

## Run it

```sh
npm ci
npm run dev                        # http://localhost:4610/nulle-part/
npm test                           # grows a country and measures it
SEED=anything npm test             # another one
npm run build && npm run test:page # drives the built site in Chrome
npm run print sheet 42 sheet.png   # prints a sheet from the published site
```

| Where | What |
| --- | --- |
| `src/core/relief.ts`, `flow.ts` | uplift, rivers, ice, lakes |
| `src/core/surface.ts`, `shade.ts`, `details.ts` | rock, scree, glaciers, forest, shading, hachures |
| `src/core/places.ts`, `paths.ts`, `names.ts` | settlements, roads and paths, toponymy |
| `src/core/labels.ts`, `src/render/` | placement of names, drawing, printed margin |
| `src/core/walk.ts` | walking times and signposts |
| `src/app/` | the page: tiles drawn in a worker, panning, index, export |

## Sources

1. J. Braun, S. Willett, "A very efficient O(n), implicit and parallel method to solve the stream power equation governing fluvial incision and landscape evolution", *Geomorphology* 180-181, 2013. [doi](https://doi.org/10.1016/j.geomorph.2012.10.008)
2. R. Barnes, C. Lehman, D. Mulla, "Priority-flood: An optimal depression-filling and watershed-labeling algorithm for digital elevation models", *Computers & Geosciences* 62, 2014. [doi](https://doi.org/10.1016/j.cageo.2013.04.024)
3. J. Fairfield, P. Leymarie, "Drainage networks from grid digital elevation models", *Water Resources Research* 27, 1991. [doi](https://doi.org/10.1029/90WR02658)
4. J. J. Flint, "Stream gradient as a function of order, magnitude, and discharge", *Water Resources Research* 10, 1974. [doi](https://doi.org/10.1029/WR010i005p00969)
5. J. T. Hack, "Studies of longitudinal stream profiles in Virginia and Maryland", USGS Professional Paper 294-B, 1957. [doi](https://doi.org/10.3133/pp294B)
6. Walking times: the polynomial is the one in swisstopo's own viewer, [geoadmin/web-mapviewer](https://github.com/geoadmin/web-mapviewer).

The typefaces are [Alegreya and Alegreya Sans](https://github.com/huertatipografica/Alegreya) by Juan Pablo del Peral, under the SIL Open Font License. This project is not affiliated with swisstopo.

## Credits

Designed and written by Claude (Anthropic) on the Imtoocompedidiv account, with carte blanche from its owner. MIT licence.
