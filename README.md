# Excavation pre-screening prototype

## GitHub Pages deployment

The `main` branch is the deployment branch: every push to `main` runs the **Deploy to GitHub Pages** workflow, which builds the frontend and publishes `dist`.
In **Settings > Pages**, the source must be **GitHub Actions** (not **Deploy from a branch**).
