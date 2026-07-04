# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development

There is no build step, bundler, or package manager. This is a set of static files served directly.

- **Run locally:** `python -m http.server 8080` (or any static file server) and open `http://localhost:8080`.
- **Deploy:** Push to the `main` branch of a GitHub repository with GitHub Pages enabled on the root folder. The app is live at `https://<username>.github.io/<repo>/`.
- **No tests exist yet.** There is no test runner or framework configured.

## Architecture

Wordbench is a single-page, two-player Scrabble-style word game. Four files:

| File | Role |
|---|---|
| `index.html` | DOM structure: lobby, waiting, game screens, and modals (blank tile picker, exchange, game over) |
| `app.js` | All game logic: Firebase sync, board rendering, word building/scoring, turn management (~650 lines, single ES module) |
| `firebase-config.js` | Firebase project config object (user pastes their own values from the Firebase Console) |
| `style.css` | All styling; CSS custom properties for the design tokens |

### Data flow

- **Source of truth:** A single Firestore document per game (`games/{roomCode}`). All game state lives there — board, racks, bag, scores, turn, pass count.
- **Real-time sync:** `onSnapshot` subscribes to the document. On each change, the local `state.game` is replaced and the UI re-renders. Both players see updates instantly.
- **Writes:** All mutations (place word, pass, exchange) go through `runTransaction` to prevent race conditions between the two players.
- **Local state (`state` object in app.js):** Mirrors server state plus transient UI state — `myRack`, `pendingPlacements` (tiles placed this turn but not yet submitted), `selectedRackId`, `isSubmitting`.
- **Session persistence:** `localStorage` saves `{ roomCode, playerId, playerName }` so returning players rejoin their game automatically on page load (the `boot()` IIFE).

### Game state shape (Firestore document)

```
{
  status: "waiting" | "active" | "finished",
  turn: "player1" | "player2",
  players: { player1: { name, score }, player2: { name, score } },
  racks: { player1: [{ id, letter }], player2: [{ id, letter }] },
  board: { "row,col": { letter, isBlank } },
  bag: ["A", "B", ...],
  passCount: number,        // two consecutive passes ends the game
  lastMove: { by, text, points } | null,
  gameOver: boolean,
  finalMessage: string,
  createdAt: timestamp
}
```

### Key game rules (implemented in app.js)

- **Board:** 15×15 grid. Multiplier squares (TW, DW, TL, DL) match standard Scrabble layout. Center star at `(7,7)`.
- **First move** must cover the center star. Subsequent moves must touch at least one existing tile.
- **Word building:** `buildWords()` extracts every formed word (main word + cross words) from pending placements. Gaps between placed tiles are rejected.
- **Scoring:** `scoreWord()` applies letter multipliers (`letterMult`) then word multipliers (`wordMult`). Blanks score 0. Playing all 7 tiles in one turn awards a 50-point bingo bonus.
- **Dictionary:** `checkWordValid()` calls the free Dictionary API (`api.dictionaryapi.dev`). Results are cached in a `Map` for the session.
- **End conditions:** (1) bag is empty and a player empties their rack (remaining opponent tiles added as bonus), or (2) two consecutive passes.
- **Exchange:** Swaps selected rack tiles with the bag. Turn passes to opponent.
- **Blank tiles:** Represented as `"?"` in the tile bag. When placed, a modal lets the player choose which letter it represents.

### Rendering

`renderAll()` is the central render entry point, called after every game state change. It delegates to `renderTopbar()`, `renderBoard()`, `renderRack()`, `renderLastMove()`, `renderActionState()`, and `maybeShowGameOver()`. The board merges committed tiles from `state.game.board` with transient `state.pendingPlacements` via `mergedCells()`.

### Firebase setup note

The `firebase-config.js` file contains placeholder values. Each user must replace them with their own Firebase project config. The README documents this setup. Firestore rules should allow open read/write to `games/{roomCode}` since access is gated only by knowing the room code.
