# Blockland

A browser block-building game (Three.js, no build step). Break and place blocks, fly, and your edits are saved in the browser.

## Deploy on GitHub Pages

1. Open `guard.js` and replace `ympandalt-dotcom.github.io` in `ALLOWED_HOSTS` with your real Pages address. If you skip this, the game shows a "not authorised" screen.
2. Create a new repo and push these files:
   ```
   git init && git add . && git commit -m "Blockland"
   gh repo create blockland --public --source=. --push
   ```
   (or create the repo on github.com and push manually)
3. Repo Settings → Pages → Deploy from branch → `main` / root.
4. Open `https://ympandalt-dotcom.github.io/blockland/`.

Test locally with `python3 -m http.server` and open `http://localhost:8000`.

## Textures

The game ships with a simple built-in fallback look. To use your own art, add `textures/atlas.png`: 128x32 px, 8 columns x 2 rows of 16x16 tiles, filled left to right, top to bottom:

`grass top, grass side, dirt, stone, sand, log side, log top, leaves, planks, glass (transparent), brick, cobble, snow`

Use art you made or have the rights to. Do not use textures taken from other games.

## About the guard

`guard.js` locks the game to your domain, blocks iframe embedding, and disables right-click and view-source shortcuts. It is a speed bump:

- Anyone can `git clone` a public repo, and GitHub allows forks of public repos. JavaScript cannot prevent that.
- Anything a browser downloads can be saved by someone determined.

If you really want the source hidden: keep the source in a **private** repo and publish only the built or minified output to a separate public Pages repo (Pages from a private repo needs a paid GitHub plan). The `LICENSE` file states all rights are reserved, which is your legal protection.

## Modes and seeds
New World lets you pick **Survival** (collect blocks, limited stock, fall damage, respawn) or **Creative** (unlimited blocks, flying), plus a seed. Numbers or any text work as seeds; the same seed gives the same terrain. The **Bag** (E key, or the Bag button on touch) lets you choose which blocks sit in your hotbar.
