# Excavation pre-screening prototype

## Refreshing the data

The pole data comes from the GIS export `data/excel-data/New-GIS-Poles/GIS-poles-2026.xlsx` (worksheet `in`). `data/excel-data/` is git-ignored, so the spreadsheets are never committed.

1. Replace the spreadsheet (and, if needed, the files in `data/excel-data/PEC` and `Species-Map`).
2. Run `npm run build:data`. It writes `public/data/*.json` and reports any duplicate pole numbers that were skipped (the first occurrence is kept).
3. Commit the regenerated `public/data` files. `poles.json` is stored with Git LFS (see `.gitattributes`).

`poles.json` keeps only `pole-number` (Assembly), `type-material` (Material Type) and `soil-type` (Soil Type), which the calculator uses, plus `pole-diameter`, `pole-length`, `timber-species-id` and `owner`, which are preserved but not used yet. Every other GIS column is dropped, and the build fails if the spreadsheet contains a column it does not recognise, so new columns never reach the public data by accident.

## GitHub Pages deployment

The `main` branch is the deployment branch: every push to `main` runs the **Deploy to GitHub Pages** workflow, which builds the frontend and publishes `dist`.
In **Settings > Pages**, the source must be **GitHub Actions** (not **Deploy from a branch**).
