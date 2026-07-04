# Tic Tac Toe — Shared Room, Same Page

**Date:** 2026-07-04
**Status:** approved

## Overview

Add a Tic Tac Toe game to Wordbench, accessible from the same lobby/room system. Two players in a room can switch between Wordbench and Tic Tac Toe at any time via tab buttons. Both games share the same Firebase Firestore document and real-time sync.

## Firestore schema additions

The existing `games/{roomCode}` document gets two new top-level fields:

```
currentGame: "wordbench" | "tictactoe"
tictactoe: {
  board: ["", "", "", "", "", "", "", "", ""],
  turn: "player1",          // X = player1, O = player2
  winner: null | "X" | "O" | "draw",
  winLine: null | [0, 1, 2] // indices of winning cells for highlight
}
```

`tictactoe` is initialized with empty board and `turn: "player1"` in `createTable()` (which already resets finished rooms). `joinTable()` does not touch it since a room may already have a TTT game in progress.

## Architecture: hybrid module approach

### New file: `tictactoe.js`

A self-contained ES module that owns all TTT logic and rendering:

- **`init(gameRef, playerId)`** — Reads `tictactoe` from the same Firestore `onSnapshot` used by `app.js`. Renders the board. Returns an `unsubscribe` function.
- **`render(board, turn, winner, winLine, playerId)`** — Draws the 3×3 grid into `#ttt-board`. Shows whose turn it is. Highlights winning cells on game end.
- **`onCellClick(index, gameRef, playerId)`** — If valid move (player's turn, cell empty, no winner), runs a `runTransaction` to update the board, flip turn, and check win/draw.
- **`destroy()`** — Unsubscribes the listener, clears the board container.

### Changes to `app.js`

- **Game tab bar** — Two buttons in the top bar (`#gameTabs`): "Wordbench" and "Tic Tac Toe". Only visible on the game screen. Clicking one writes `currentGame` to Firestore so both players see the switch.
- **`subscribeToGame` dispatch** — When the `onSnapshot` fires, if `currentGame === "tictactoe"`, hide Wordbench DOM and show `#ttt-board`. If `"wordbench"`, show Wordbench DOM and hide `#ttt-board`. Pass `gameRef` to the active module's init.
- **DOM visibility** — `#board`, `.rack-area`, `#lastMove` hide when TTT is active. `#ttt-board` and a TTT status bar hide when Wordbench is active.
- **State preservation** — Transient Wordbench state (`pendingPlacements`, `selectedRackId`) is preserved when switching away and restored when switching back. TTT state lives entirely in Firestore so nothing to preserve locally.

### New elements in `index.html`

- `#gameTabs` div with two buttons inside the game screen header
- `#ttt-board` div in the game screen main area
- `#tttStatus` div for turn/winner messaging

### Win detection (in `tictactoe.js`)

After each move, check all 8 lines against the updated board. On win: set `winner` and `winLine`. On full board with no winner: set `winner: "draw"`. A new move overwrites a previous finished game state (auto-rematch).

## Turn handling

- TTT: X = player1, O = player2. First game in a room starts with X (player1). After a win/draw, the next move from either player resets the board and the loser goes first (or alternates if draw).
- Wordbench turn state is independent — switching games does not affect the other's turn.

## Styling

Match the existing Wordbench aesthetic:
- Board: 3×3 CSS Grid, cream/ivory cells, rounded corners, gold accent on hover
- X/O marks: Fraunces serif font, ink color
- Winning cells: gold background highlight
- Status bar: matches `.last-move` style
- Game tabs: styled like `.btn-ghost` with an active state matching `.turn-indicator`

## What does NOT change

- Lobby screen, room creation/joining, session management — all unchanged
- Wordbench gameplay, scoring, dictionary — all unchanged
- Firebase rules — same open read/write on `games/{roomCode}`
- The `leaveGame()` cleanup — extended to also destroy the TTT module if active
