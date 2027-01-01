# Data credits

Checked on 31 December 2026. None of these organisations has endorsed this project.

| Data | Provider | Terms |
|---|---|---|
| RONI, ONI, Dipole Mode Index, NAO, Antarctic Oscillation | NOAA Climate Prediction Center | [US public domain](https://www.weather.gov/disclaimer) |
| Monthly temperature and rainfall | NASA POWER, from MERRA-2 | CC BY 4.0 ([listed here](https://power.larc.nasa.gov/llms.txt)), with [requested wording](https://power.larc.nasa.gov/docs/referencing/) |
| ERA5 daily temperature and rainfall | Copernicus Climate Change Service / ECMWF, through [Open-Meteo](https://open-meteo.com/) | CC BY 4.0. The free service is for [non-commercial use](https://open-meteo.com/en/terms). |
| CHIRPS v3 rainfall | Climate Hazards Center, UC Santa Barbara, through the [World Food Programme's copy](https://source.coop/wfp/chirps-dekad) | CC BY 4.0 |
| City emissions | [Climate TRACE](https://climatetrace.org/data) | [CC BY 4.0](https://climatetrace.org/terms) |
| Urban area outlines | GHSL Functional Urban Areas, European Commission JRC, through the [Portolan mirror](https://github.com/portolan-mirrors/climate-trace) | CC BY 4.0 |
| Weather station records | NOAA NCEI, GHCN-Monthly version 4 | US government data. NOAA asks to be cited. |
| Global indicators and attribution | [Indicators of Global Climate Change](https://github.com/ClimateIndicator/data) | CC BY 4.0 |
| Land outlines | Natural Earth, through [world-atlas](https://github.com/topojson/world-atlas) | Public domain |
| Atkinson Hyperlegible Next typeface | Braille Institute | SIL Open Font License |

## Wording to keep

**NASA POWER:** The data was obtained from the National Aeronautics and Space Administration (NASA) Langley Research Center (LaRC) Prediction of Worldwide Energy Resource (POWER) Project, funded through the NASA Earth Science/Applied Science Program. The API version is recorded in each file in `data/raw/power`, and the fetch date in `fetched_at`. NASA also asks to hear about published uses, at larc-power-project@mail.nasa.gov.

**ERA5:** Contains modified Copernicus Climate Change Service information. Neither the European Commission nor ECMWF is responsible for any use that may be made of it.

**GHCN-Monthly:** Applequist, S., Durre, I., and Vose, R. (2024). Global Historical Climatology Network (GHCN) Monthly Precipitation, Version 4. NOAA National Centers for Environmental Information. https://doi.org/10.25921/67zp-5m03. Monthly Temperature, Version 4: https://doi.org/10.7289/V5XW4GTH. We use the stations within 40 km of each city.

**CHIRPS:** Climate Hazards Center Infrared Precipitation with Stations version 3 (CHIRPS3) Data Repository, https://doi.org/10.15780/G2JQ0P (2025). Funk, C., et al. (2026), Sci Data 13, 718, https://doi.org/10.1038/s41597-026-07096-4.

**Climate TRACE:** Climate TRACE Emissions Inventory, https://climatetrace.org. The access date is in each file in `data/raw/trace`.

**IPCC regional projections (CC BY 4.0):** Iturbide, M., et al. (2022). Implementation of FAIR principles in the IPCC: the WGI AR6 Atlas repository. Scientific Data 9, 629. https://doi.org/10.1038/s41597-022-01739-y. IPCC (2023). Atlas. In Climate Change 2021: The Physical Science Basis, pp. 1927–2058. https://doi.org/10.1017/9781009157896.021. Changed here: monthly values are averaged into periods and summarised across models.

**Forecasts (CC BY 4.0):** ECMWF and national weather services, through [Open-Meteo](https://open-meteo.com). Free for non-commercial use.

**Past forecasts and ERA5 for the track record:** Generated using Copernicus Climate Change Service information (1993 to 2017), from ECMWF, through Planette on the AWS Registry of Open Data ([forecasts](https://registry.opendata.aws/planette_c3s_seasonal_forecast_data/), [ERA5](https://registry.opendata.aws/planette_era5_reanalysis/)). Neither the European Commission nor ECMWF is responsible for any use of it.

**Stored water:** CSR GRACE and GRACE-FO RL06.3 Mascon Solutions, downloaded from https://www2.csr.utexas.edu/grace. Save, H., Bettadpur, S., and Tapley, B. D. (2016), https://doi.org/10.1002/2016JB013007. Save, H. (2020), https://doi.org/10.15781/cgq9-nh24.

**Tree cover loss (CC BY 4.0):** Hansen, M. C., et al. (2013), High-Resolution Global Maps of 21st-Century Forest Cover Change (Hansen/UMD/Google/USGS/NASA), through Global Forest Watch and [DataHub](https://github.com/datasets/tree-cover-loss).

**World records for Our planet**, all through [DataHub](https://github.com/datasets): Arctic sea ice, NSIDC Sea Ice Index v4. Ice sheets, GFZ and AWI GravIS, https://doi.org/10.5880/GFZ.GRAVIS_06_L3_ICE (CC BY 4.0). Glaciers, WGMS (2026), Fluctuations of Glaciers Database, https://doi.org/10.5904/wgms-fog-2026-02-10. Sea level and ocean heat, NOAA. Forest area, FAO Global Forest Resources Assessment 2025. Hunger, FAO (2026), FAOSTAT Suite of Food Security Indicators (CC BY 4.0). Threatened species, IUCN Red List through GBIF (CC BY 4.0). Changed here: yearly values picked or averaged. None of these organisations endorses this site. Sources for statements in the text are in `src/planet.json`.

**Place names (CC BY 4.0):** [GeoNames](https://www.geonames.org), through Open-Meteo.

**Indicators of Global Climate Change:** Forster, P. M., et al. (2026). Indicators of Global Climate Change 2025. Earth System Science Data, 18, 3889–3933. https://doi.org/10.5194/essd-18-3889-2026. Data: Smith, C., et al., https://doi.org/10.5281/zenodo.20499280.

## Changes we make

- NASA rainfall is converted from mm per day to totals. ERA5 daily values are averaged into months.
- Months that are missing or incomplete are left out.
- Global indicators are copied without recalculation, from one fixed version of the repository. To update them, change the commit in `config/sources.json` and the year in the file names in `pipeline/sources/igcc.py`.
