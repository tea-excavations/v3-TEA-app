# Excavation pre-screening prototype

## GitHub Pages deployment

In the repository's **Settings > Pages**, set the build and deployment source
to **GitHub Actions**. Push to the `github-pages` branch or run the **Deploy to
GitHub Pages** workflow manually. The workflow builds the frontend and publishes
`dist`; GitHub Pages must not serve the source repository root directly.

The workflow checks out Git LFS files because the pole dataset is stored in
LFS. The checked-in `public/data` files are included in the published site.
If the datasets change, regenerate them locally with `npm run build:data` and
commit the updated files before deploying.
