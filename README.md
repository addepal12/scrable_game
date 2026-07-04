# Wordbench

A private two-player Scrabble-style word game for you and your partner, hosted free on GitHub Pages. Full board, standard tile bag, real scoring (letter/word multipliers, blank tiles, 50-point bingo bonus), and live dictionary word-checking. No installs for either of you — just open a link.

Since GitHub Pages only serves static files, the two boards stay in sync using a free Firebase project (Google's backend-as-a-service). This takes about 10 minutes to set up, once.

## 1. Create a Firebase project (free)

1. Go to [console.firebase.google.com](https://console.firebase.google.com) and click **Add project**. Name it anything (e.g. "wordbench"). You can skip Google Analytics.
2. In the left sidebar, go to **Build → Firestore Database → Create database**. Choose any region close to you, and start in **production mode**.
3. Go to the **Rules** tab of Firestore and replace the contents with:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /games/{roomCode} {
         allow read, write: if true;
       }
     }
   }
   ```

   Click **Publish**. This keeps things simple since only the two of you will ever know a room code — but note it means anyone who guessed your exact table code could read or write that game. Pick a non-obvious code (not "test" or "1") and you'll be fine.

4. Go to **Project settings** (gear icon) → scroll to **Your apps** → click the **`</>`** (web) icon → register an app (any nickname, no hosting needed) → copy the `firebaseConfig` object it shows you.

## 2. Add your config

Open `firebase-config.js` in this folder and paste your values in, e.g.:

```js
export const firebaseConfig = {
  apiKey: "AIzaSy...",
  authDomain: "wordbench-1234.firebaseapp.com",
  projectId: "wordbench-1234",
  storageBucket: "wordbench-1234.appspot.com",
  messagingSenderId: "123456789",
  appId: "1:123456789:web:abcdef",
};
```

These values are meant to be public (they're in every Firebase web app's client code) — access is controlled by the Firestore rules above, not by hiding this file.

## 3. Push to GitHub and turn on Pages

1. Create a new **public** GitHub repository.
2. Add all files from this folder to it (`index.html`, `style.css`, `app.js`, `firebase-config.js`, this `README.md`) and push to the `main` branch.
3. In the repo, go to **Settings → Pages**. Under "Build and deployment", set Source to **Deploy from a branch**, branch `main`, folder `/ (root)`. Save.
4. Wait a minute, then your site will be live at `https://<your-username>.github.io/<repo-name>/`. Send that link to your partner.

## How to play

- One of you opens the link, enters a name, picks a **table code** (anything — e.g. `maple-42`), and hits **Start a table**.
- Send them the exact same link and code. They enter their name and the same code, and hit **Join a table**.
- Tap a tile in your rack to select it, then tap a board square to place it. Tap a placed tile to take it back.
- **Play word** checks every word you formed against a live English dictionary and scores it automatically. **Exchange** swaps tiles with the bag instead of playing. **Pass** skips your turn — two passes in a row ends the game.
- The game keeps syncing in real time, so you can each close the tab and come back later; just reopen the same link on the same browser and you'll drop back into your seat at the table.

## Known limitations (kept intentionally simple)

- Word checking uses a general English dictionary API, not an official Scrabble word list — a handful of valid tournament Scrabble words (like short words such as "za" or "qi") may not be recognized, and a few dictionary words that aren't Scrabble-legal might pass. Fine for a casual game between the two of you.
- Racks are technically visible in the browser's dev tools / network tab, since both racks live in the same shared game document. There's no way to peek at it through the normal UI, though.
- If you clear your browser's storage mid-game, you'll lose your seat at the table and may need to start a new one.
