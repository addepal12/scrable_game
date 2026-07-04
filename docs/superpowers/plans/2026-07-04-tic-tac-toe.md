# Tic Tac Toe Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Tic Tac Toe game to the existing Wordbench room system so two players can switch between games in the same shared room.

**Architecture:** New `tictactoe.js` module owns all TTT logic and rendering. `app.js` gets a game-switching tab bar and dispatches to the active game module. Both games share the same Firestore document with namespaced state (`tictactoe` key) and a `currentGame` field.

**Tech Stack:** Vanilla JS (ES modules), Firebase Firestore (already in project), CSS Grid for the board.

## Global Constraints

- Match existing CSS aesthetic: cream/ivory tiles, Fraunces serif font, gold accents, felt-green background
- Reuse existing Firebase sync pattern (`onSnapshot` + `runTransaction`)
- X = player1, O = player2
- No build step, no new dependencies

---

### Task 1: Add TTT DOM elements to index.html

**Files:**
- Modify: `index.html`

**Interfaces:**
- Produces: `#gameTabs` with two buttons, `#tttWrap` container holding `#tttBoard` and `#tttStatus`

- [ ] **Step 1: Add game tabs and TTT container to the game screen**

In `index.html`, inside `#game`, add after the opening `<header class="topbar">` (before the closing `</header>`) the tab bar:

```html
<div class="game-tabs" id="gameTabs">
  <button class="game-tab active" data-game="wordbench">Wordbench</button>
  <button class="game-tab" data-game="tictactoe">Tic Tac Toe</button>
</div>
```

Add after `</main>` (the board-wrap closing) and before `<div id="lastMove">`:

```html
<div class="ttt-wrap" id="tttWrap" hidden>
  <div class="ttt-board" id="tttBoard" aria-label="Tic Tac Toe board"></div>
  <p class="ttt-status" id="tttStatus"></p>
</div>
```

- [ ] **Step 2: Verify in browser**

Open `http://localhost:8080`, start a game, and verify the tab bar appears in the header. The TTT wrap should be hidden (the Wordbench board shows normally).

---

### Task 2: Add TTT CSS styles

**Files:**
- Modify: `style.css`

**Interfaces:**
- Consumes: `#gameTabs`, `.game-tab`, `#tttWrap`, `#tttBoard`, `#tttStatus`

- [ ] **Step 1: Add TTT styles**

Append to `style.css`:

```css
/* ---------- game tabs ---------- */
.game-tabs {
  display: flex;
  gap: 0;
  border-radius: var(--radius);
  overflow: hidden;
  border: 1px solid var(--felt-light);
}
.game-tab {
  padding: 6px 14px;
  font-size: 0.78rem;
  font-weight: 600;
  font-family: inherit;
  background: var(--felt);
  color: var(--sky);
  border: none;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
.game-tab.active {
  background: var(--gold-soft);
  color: var(--ink);
}
.game-tab:not(.active):hover {
  background: var(--felt-light);
}

/* ---------- tic tac toe ---------- */
.ttt-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  margin-top: 12px;
}
.ttt-board {
  display: grid;
  grid-template-columns: repeat(3, 90px);
  grid-template-rows: repeat(3, 90px);
  gap: 4px;
  background: var(--felt);
  padding: 6px;
  border-radius: 8px;
  box-shadow: 0 6px 24px rgba(0,0,0,0.35);
}
.ttt-cell {
  width: 90px;
  height: 90px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--cream);
  border-radius: 4px;
  cursor: pointer;
  font-family: "Fraunces", serif;
  font-weight: 600;
  font-size: 2.4rem;
  color: var(--ink);
  user-select: none;
  transition: background 0.1s ease;
}
.ttt-cell:not(.taken):hover {
  background: var(--ivory);
}
.ttt-cell.taken {
  cursor: default;
}
.ttt-cell.win {
  background: var(--gold-soft);
}
.ttt-status {
  font-size: 0.85rem;
  color: var(--gold-soft);
  min-height: 1.2em;
  text-align: center;
}
```

- [ ] **Step 2: Verify styles**

Open the browser, navigate to the game screen. The tab bar should match the existing design. Inspect `#tttWrap` — it should be hidden.

---

### Task 3: Create tictactoe.js module

**Files:**
- Create: `tictactoe.js`

**Interfaces:**
- Produces: `export function initTicTacToe(gameRef, playerId, players)` — returns `{ destroy }`
- Produces: `export function destroyTicTacToe()` — cleans up listener and DOM

- [ ] **Step 1: Create tictactoe.js**

```js
// Tic Tac Toe — two-player game synced through the same Firestore document as Wordbench.
import { getFirestore, doc, onSnapshot, runTransaction } from "https://www.gstatic.com/firebasejs/12.15.0/firebase-firestore.js";

let unsubscribe = null;

const WIN_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8], // rows
  [0, 3, 6], [1, 4, 7], [2, 5, 8], // cols
  [0, 4, 8], [2, 4, 6],             // diags
];

function checkWinner(board) {
  for (const line of WIN_LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], winLine: line };
    }
  }
  if (board.every((cell) => cell !== "")) return { winner: "draw", winLine: null };
  return { winner: null, winLine: null };
}

function render(gameData, playerId, players) {
  const boardEl = document.getElementById("tttBoard");
  const statusEl = document.getElementById("tttStatus");
  if (!boardEl || !statusEl) return;

  const { board, turn, winner, winLine } = gameData;
  const winSet = new Set(winLine || []);

  boardEl.innerHTML = "";
  for (let i = 0; i < 9; i++) {
    const cell = document.createElement("div");
    cell.className = "ttt-cell" + (board[i] ? " taken" : "") + (winSet.has(i) ? " win" : "");
    cell.textContent = board[i];
    if (!board[i] && !winner) {
      cell.addEventListener("click", () => onCellClick(i));
    }
    boardEl.appendChild(cell);
  }

  if (winner === "draw") {
    statusEl.textContent = "It's a draw! Tap any cell to play again.";
  } else if (winner) {
    const winnerName = winner === "X" ? (players.player1?.name || "Player 1") : (players.player2?.name || "Player 2");
    statusEl.textContent = `${winnerName} wins! Tap any cell to play again.`;
  } else {
    const turnName = turn === "player1" ? (players.player1?.name || "Player 1") : (players.player2?.name || "Player 2");
    const mark = turn === "player1" ? "X" : "O";
    statusEl.textContent = `${turnName}'s turn (${mark})`;
  }
}

async function onCellClick(index) {
  const gameRef = window.__tttGameRef;
  const playerId = window.__tttPlayerId;
  if (!gameRef || !playerId) return;

  try {
    await runTransaction(getFirestore(), async (tx) => {
      const snap = await tx.get(gameRef);
      const data = snap.data();
      const ttt = data.tictactoe || { board: ["", "", "", "", "", "", "", "", ""], turn: "player1", winner: null, winLine: null };

      if (ttt.winner) {
        // Rematch: reset board, loser goes first (or alternate on draw)
        const prevWinner = ttt.winner;
        const newTurn = prevWinner === "X" ? "player2" : prevWinner === "O" ? "player1" : (ttt.turn === "player1" ? "player2" : "player1");
        tx.update(gameRef, {
          "tictactoe.board": ["", "", "", "", "", "", "", "", ""],
          "tictactoe.turn": newTurn,
          "tictactoe.winner": null,
          "tictactoe.winLine": null,
        });
        return;
      }

      if (ttt.turn !== playerId) return; // not your turn
      if (ttt.board[index]) return;      // cell taken

      const mark = playerId === "player1" ? "X" : "O";
      const newBoard = [...ttt.board];
      newBoard[index] = mark;

      const { winner, winLine } = checkWinner(newBoard);
      const opp = playerId === "player1" ? "player2" : "player1";

      tx.update(gameRef, {
        "tictactoe.board": newBoard,
        "tictactoe.turn": winner ? ttt.turn : opp,
        "tictactoe.winner": winner || null,
        "tictactoe.winLine": winLine || null,
      });
    });
  } catch (e) {
    // Transaction failed — the onSnapshot will re-render with latest data
  }
}

export function initTicTacToe(gameRef, playerId, players) {
  window.__tttGameRef = gameRef;
  window.__tttPlayerId = playerId;

  unsubscribe = onSnapshot(gameRef, (snap) => {
    const data = snap.data();
    const ttt = data.tictactoe || { board: ["", "", "", "", "", "", "", "", ""], turn: "player1", winner: null, winLine: null };
    document.getElementById("tttWrap").hidden = false;
    document.getElementById("board").parentElement.hidden = true;
    document.querySelector(".rack-area").hidden = true;
    document.getElementById("lastMove").hidden = true;
    render(ttt, playerId, data.players);
  });

  return { destroy: destroyTicTacToe };
}

export function destroyTicTacToe() {
  if (unsubscribe) { unsubscribe(); unsubscribe = null; }
  window.__tttGameRef = null;
  window.__tttPlayerId = null;
  const wrap = document.getElementById("tttWrap");
  if (wrap) wrap.hidden = true;
}
```

- [ ] **Step 2: Verify module loads without errors**

Add a temporary `<script type="module">import "./tictactoe.js"; console.log("TTT loaded");</script>` to index.html, load the page, and check the console. Then remove the temporary script.

---

### Task 4: Wire game switching into app.js

**Files:**
- Modify: `app.js`

**Interfaces:**
- Consumes: `initTicTacToe`, `destroyTicTacToe` from `tictactoe.js`
- Consumes: `#gameTabs`, `.game-tab` elements from index.html

- [ ] **Step 1: Import TTT module**

Add at top of `app.js` after the Firebase imports:

```js
import { initTicTacToe, destroyTicTacToe } from "./tictactoe.js";
```

- [ ] **Step 2: Add TTT initialization to createTable**

In `createTable()`, add `tictactoe` to the document initialization after the `createdAt` line:

```js
tictactoe: {
  board: ["", "", "", "", "", "", "", "", ""],
  turn: "player1",
  winner: null,
  winLine: null,
},
currentGame: "wordbench",
```

- [ ] **Step 3: Add game tab click handlers**

Add after the existing wiring section, before the `copyCodeBtn` handler:

```js
el("gameTabs").addEventListener("click", async (e) => {
  const tab = e.target.closest(".game-tab");
  if (!tab || !state.gameRef) return;
  const game = tab.dataset.game;
  if (game === state.game.currentGame) return;
  try {
    await runTransaction(db, async (tx) => {
      tx.update(state.gameRef, { currentGame: game });
    });
  } catch (err) { showToast("Couldn't switch games."); }
});
```

- [ ] **Step 4: Dispatch to active game in subscribeToGame**

In the `subscribeToGame` function, replace the `else` block (that currently calls `showScreen("game")` and `renderAll()`) with:

```js
} else {
  showScreen("game");
  const currentGame = data.currentGame || "wordbench";
  updateGameTabs(currentGame);

  if (currentGame === "tictactoe") {
    destroyTicTacToe();
    initTicTacToe(state.gameRef, state.playerId, data.players);
    document.getElementById("board").parentElement.hidden = true;
    document.querySelector(".rack-area").hidden = true;
    document.getElementById("lastMove").hidden = true;
  } else {
    destroyTicTacToe();
    document.getElementById("board").parentElement.hidden = false;
    document.querySelector(".rack-area").hidden = false;
    document.getElementById("lastMove").hidden = false;
    renderAll();
  }
}
```

- [ ] **Step 5: Add updateGameTabs helper and extend leaveGame**

Add the helper function near `showScreen`:

```js
function updateGameTabs(game) {
  const tabs = document.querySelectorAll(".game-tab");
  tabs.forEach((t) => t.classList.toggle("active", t.dataset.game === game));
}
```

In `leaveGame()`, add before `showScreen("lobby")`:

```js
destroyTicTacToe();
```

- [ ] **Step 6: Verify game switching**

Open the browser, start a game. Click the "Tic Tac Toe" tab — the Wordbench board and rack should hide, the TTT board should appear. Click "Wordbench" — it should switch back. Switch to TTT, place X and O marks, verify win detection.

---

### Task 5: Clean up debug logging and final verification

**Files:**
- Modify: `app.js`

- [ ] **Step 1: Remove debug console.log statements**

Remove the `console.log` lines added during debugging in `boot()`, `leaveGame()`, and the `gameOverClose` handler. The `gameOverClose` handler should be:

```js
el("gameOverClose").addEventListener("click", () => {
  el("gameOverModal").hidden = true;
  leaveGame();
});
```

- [ ] **Step 2: Final integration test**

Open the app, create a room, verify:
- [ ] Wordbench plays correctly
- [ ] Switch to Tic Tac Toe — board appears, turns work, win/draw detected
- [ ] Switch back to Wordbench — board and rack restored, game state preserved
- [ ] Game over on Wordbench — close returns to lobby
- [ ] Game over on TTT — can tap to rematch
- [ ] Both games work in the same room session
