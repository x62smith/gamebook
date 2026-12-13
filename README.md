# Game Book: Constraint-Led Jiu Jitsu

A personal iPhone app for storing your class games and the notes on what to change. Free, works offline, and your data stays on your phone.

## Upload to GitHub (one time)

Everything is in one flat folder, with no subfolders to create.

1. Unzip `gamebook.zip`.
2. In your repository on GitHub, tap **Add file → Upload files** and upload every file from the folder:
   `index.html`, `styles.css`, `app.js`, `sw.js`, `manifest.webmanifest`, `README.md`, `icon-180.png`, `icon-192.png`, `icon-512.png`.
3. Commit the changes.
4. If this is a new repository: go to **Settings → Pages**, set Source to **Deploy from a branch**, Branch **main**, folder **/ (root)**, then Save.
   Your address will be `https://YOUR-USERNAME.github.io/REPO-NAME/`

If you already uploaded the earlier Mat Log version to the same repository, uploading these files with the same names replaces it. You can delete the old `icons` folder if it's there.

## Install on your iPhone

1. Open the address in **Safari**.
2. Tap **Share**, then **Add to Home Screen**, then **Add**.
3. Open Game Book from the Home Screen icon from now on.

If you're replacing an older version, open the app, close it fully, and open it again. The second launch picks up the update.

## Using it

- **Games**: browse by category, then subcategory (the chips at the top). Search covers names, descriptions and notes.
- **New**: add a game with its setup, constraints and rules, goal and scoring, and coaching points. Only the name is required.
- **Open a game** to read it, then add dated notes after class about what to change. **Edit** is at the top right.
- **Connections**: in a game's Edit screen, use **Leads to** to link it to the games that come next. The game page then shows what it leads to, what leads into it, and the full chain. Tap any game in the chain to jump to it.
- **Duplicate as a new variation** copies a game so you can change one constraint. **Share as text** sends it to a message or email.
- **Categories**: tap a name to rename it. Use the arrows to reorder. Add or delete categories and subcategories.
- **Backup**: save a backup file to Files or iCloud Drive every few weeks. Restore it on a new phone, or after clearing Safari data.

## Making changes later

Edit the files on GitHub. Then open `sw.js` and change `gamebook-v2` to `gamebook-v3` (and so on) so phones pick up the new version.
