# Version 2 research: groundwater and forests

Built on 1 January 2027: stored water around each place (CSR GRACE) and tree cover loss by country. The notes below are the original research. Still open: groundwater on its own, loss by cause, and a specialist's reading of the wording.

## Groundwater

| Source | Covers | Notes |
|---|---|---|
| [CSR GRACE/GRACE-FO RL06.3 mascons](https://www2.csr.utexas.edu/grace/RL06_mascons.html) | April 2002 to September 2026 | One NetCDF file, no key seen. Terms still to confirm. |
| [JPL mascons RL06.3 v04](https://catalog.data.gov/dataset/jpl-grace-and-grace-fo-mascon-ocean-ice-and-hydrology-equivalent-water-height-coastal-r-04) | 2002 onwards | From PO.DAAC. Check whether an Earthdata login is needed. |

- GRACE measures **all** stored water: soil moisture, snow, rivers and reservoirs as well as groundwater. Calling it "groundwater" would be wrong. Separating groundwater needs a land model, which adds its own error.
- Its detail is hundreds of kilometres, so it suits river basins, not cities.
- There is a gap between the two missions, from 2017 to 2018. Leave it blank.
- Suggested label: "Total water stored on land, by river basin".

## Forests

| Source | Covers | Terms |
|---|---|---|
| [Global Forest Watch / University of Maryland tree cover loss](https://data-api.globalforestwatch.org/dataset/umd_tree_cover_loss) | 2001 to 2025, yearly | CC BY 4.0 |
| [Global Forest Watch loss by driver](https://www.globalforestwatch.org/blog/data-and-tools/new-drivers-data-forest-loss/) | 2001 onwards, 1 km | Terms to confirm |

- Tree cover **loss** is not deforestation. It includes logging, fire and plantations that grow back.
- Methods [improved over time](https://gfr.wri.org/annual-tree-cover-loss-data-explained), so early and late years are not fully comparable.
- Suggested scale: country or region. A city cell says little about forests.

## Before building

1. Test both downloads from GitHub Actions.
2. Write the plain-language labels first, and have a specialist read them.
3. Do not chart either next to rainfall in a way that suggests cause.
