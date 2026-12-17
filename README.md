# Game Book: Constraint-Led Jiu Jitsu

A library for your class games, with categories, connections between games, and dated notes on what to change.
It works on its own on one device. With the optional setup below it also **syncs between your phone, your computer, and anyone else you approve.**

## 1. Put the app online (GitHub Pages)

1. Unzip `gamebook.zip`.
2. In your GitHub repository, choose **Add file → Upload files** and upload **every file** from the folder (there are no subfolders). Commit.
3. First time only: **Settings → Pages**, Source **Deploy from a branch**, Branch **main**, folder **/ (root)**, Save.
   Your address is `https://YOUR-USERNAME.github.io/REPO-NAME/`

## 2. Install it on your iPhone

Open the address in **Safari**, tap **Share → Add to Home Screen → Add**. Open it from that icon from now on.
On your computer you just open the same address in a browser.

At this point the app already works, on that one device. To make devices share a library, continue below.

## 3. Turn on sync (Firebase, free, about 15 minutes, one time)

Firebase is Google's free online database. You don't need a credit card.

**a. Create the project**
1. Go to <https://console.firebase.google.com> and sign in with your Google account.
2. **Create a project**. Name it `game-book`. You can turn off Google Analytics.

**b. Create the database**
1. In the left menu: **Build → Firestore Database → Create database**.
2. Choose the **Standard** edition and a location near you. Start in **production mode**.

**c. Turn on sign-in**
1. **Build → Authentication → Get started → Sign-in method**.
2. Enable **Google** (pick your email as the support email) and Save.
3. Also enable **Email/Password**. This is a backup way to sign in if Google sign-in misbehaves in the iPhone Home Screen app.
4. Open **Settings → Authorized domains → Add domain** and add `YOUR-USERNAME.github.io` (just that part, no `https://` and no path).

**d. Get your app settings**
1. Click the gear icon, then **Project settings**. Scroll to **Your apps** and click the web icon `</>`.
2. Give it a nickname like `Game Book` and register it (skip Firebase Hosting).
3. You'll see a block of settings called `firebaseConfig`. Keep that page open.

**e. Paste the settings into the app**
1. In your GitHub repository, open **`firebase-config.js`** and click the pencil icon (Edit).
2. Replace the four `PASTE_...` values with the `apiKey`, `authDomain`, `projectId` and `appId` from Firebase. Keep the quotes.
3. Commit the change.

**f. Lock the database to the people you approve**
1. In Firebase: **Firestore Database → Rules**.
2. Replace everything with the contents of **`firestore.rules`**.
3. Change `you@gmail.com` to the Google address you'll sign in with (lowercase). Click **Publish**.

When `firestore.rules` changes in an update (for example, the **Working on** section added in 1.19), paste it in again the same way and keep your email lists. Until you do, the rest of the app syncs normally and new Working on items stay on the device, then upload once the rules are in.

**g. Sign in**
1. Open the app, go to the **Sync** tab, and tap **Sign in with Google**.
2. Your existing games are uploaded automatically. Do the same on your phone and computer, and they stay in sync.

If the app still shows the old version, close it fully and open it again. The second launch picks up updates.

## Adding other people later

- **Can edit**: add their Google email to the `isEditor` list in the rules (inside the brackets, separated by commas, in quotes) and Publish.
- **Can only view**: add their email to the `isViewer` list instead.
- They open the same address, tap **Sync**, and sign in with that Google account.

## How sync behaves

- The app always works without signal. Changes made offline are sent when you're back online.
- If two people change the same game at the same moment, the most recent save wins. Notes are stored separately, so two people adding notes never overwrite each other.
- Deleting a game or category deletes it for everyone.
- The first time a device signs in, its local games are merged with what's already online (nothing is lost).

## Using the app

- **Games**: the home screen is a list of your categories with how many games each holds. Tap one to see its games grouped by subcategory, or tap **All games** for everything. **Back** (or tapping the Games tab again) returns to the list. Search covers names, descriptions and notes, and searches inside a category when you're in one.
- **Classes**: plan the classes you teach. Tap **+ Plan a class**, pick the date (and a start time if you like), and fill in the blocks: Warm-up, Technique, Games and Live rounds to start with. Rename, reorder, remove or add blocks, and set the minutes for each; the total shows at the top. In each block tap **+ Add techniques** (type a new one and it's saved to your **Technique list** for next time, or tick ones you've used before) and **+ Add games** to pick from your library. Upcoming classes are listed soonest first, past classes below. Each class belongs to the coach who planned it: once another coach has classes, choose **My classes** or **All coaches** at the top. You can read and copy other coaches' classes, but only they can change them. Tap any technique (on a class or in the **Technique list**) to see **What it is**, **Key details** and its links; tap **Edit** to fill them in. Techniques can have a category and subcategory (the same ones your games use, managed on the **Categories** tab); the Technique list opens on your categories, just like the Games tab (tap one to see its techniques by subcategory, or **All techniques**), and when you add techniques to a class you can tap a category to narrow the list. On a class: tap a game to open it, write **After class notes**, **Copy to a new class**, or **Share as text**.
- **Working on** (top of the Classes tab): your own training focus points. Tap **+ Add**, choose **Technique** (pick one from your list), **Concept** (e.g. "Pinning") or **Other**, and write what you're working on ("Pull them forward more and look away"). Each item is **Only me** unless you choose **Other coaches can see**. Open an item to add dated **check-ins** after training, and tap **✓ Got it** when it's sorted; it moves to **Got it** with the date. A technique's page shows what you're working on for it. **See all** lists everything, including items other coaches have shared (read-only; **Add to my list** copies one).
- **Tags**: give games and techniques tags such as "Underhook" or "Level change" when you edit them (type one and press return, or tap a suggestion from tags you've used before). Tags show on the game or technique page; tap one to see every technique and game with that tag, whatever their category. Searching on the Games tab, the Technique list and the pickers also matches tags. **Browse by tag** (at the bottom of the Games home and the Technique list) lists all tags; on a tag's page you can rename it (give an existing tag's name to merge them) or remove it from everything.
- **New**: add a game. Only the name is required. You can add **Links** to videos or pages that explain it (as many as you like, each with an optional label such as "No-gi version"); each shows as a button on the game. You can also set a **Level**: Easy (green), Intermediate (orange) or Advanced (red). Levels show on the game cards, and you can filter by them on the Games tab.
- **Open a game** to read it and add dated notes. **Edit** is at the top right. On a game's page, **Connections** lets you tick the games it **leads to** and the games that **lead here**. Tap **Choose games**, tick as many as you like, then **Done**.
- **Duplicate as a new variation** and **Share as text** are at the bottom of a game.
- **Categories**: tap a name to rename, use the arrows to reorder, add or delete.
- **Sync**: sign in, see sync status, and save or restore a backup file. Keep making backups now and then; sync is not a backup if someone deletes something.

## Troubleshooting

- **Names in Firebase**: your *project* has a name and an ID (Project settings → General → Project ID, often the name plus a few characters). Use the **Project ID** for `projectId` and in `authDomain`. The *database* is normally called `(default)` and needs no setting. If you gave your database a custom name, add `, databaseId: "that-name"` as shown in `firebase-config.js`. On the free plan the database is normally `(default)`.
- **"Authorized domains" error when signing in**: repeat step 3c-4.
- **"No access for ..." message**: that email isn't in the rules yet (step 3f).
- **Google sign-in does nothing in the Home Screen app**: use **Use email and password instead**. Create an account with the same email; Firebase emails you a link to verify it. The rules treat it the same as Google as long as the email is on your list.
- **Making changes to the app files later**: open `sw.js` and change `gamebook-v11` to `gamebook-v12` (and so on) so phones pick up the new version.

