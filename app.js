// Wordbench — a two-player word game synced through Firebase Firestore.
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.15.0/firebase-app.js";
import {
  getFirestore, doc, getDoc, onSnapshot, runTransaction,
} from "https://www.gstatic.com/firebasejs/12.15.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { initTicTacToe, destroyTicTacToe } from "./tictactoe.js";

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

/* ============================== constants ============================== */

const TILES = {
  A: { count: 9, value: 1 },  B: { count: 2, value: 3 },  C: { count: 2, value: 3 },
  D: { count: 4, value: 2 },  E: { count: 12, value: 1 }, F: { count: 2, value: 4 },
  G: { count: 3, value: 2 },  H: { count: 2, value: 4 },  I: { count: 9, value: 1 },
  J: { count: 1, value: 8 },  K: { count: 1, value: 5 },  L: { count: 4, value: 1 },
  M: { count: 2, value: 3 },  N: { count: 6, value: 1 },  O: { count: 8, value: 1 },
  P: { count: 2, value: 3 },  Q: { count: 1, value: 10 }, R: { count: 6, value: 1 },
  S: { count: 4, value: 1 },  T: { count: 6, value: 1 },  U: { count: 4, value: 1 },
  V: { count: 2, value: 4 },  W: { count: 2, value: 4 },  X: { count: 1, value: 8 },
  Y: { count: 2, value: 4 },  Z: { count: 1, value: 10 }, "?": { count: 2, value: 0 },
};
const RACK_SIZE = 7;

const TW = new Set(["0,0","0,7","0,14","7,0","7,14","14,0","14,7","14,14"]);
const DW = new Set(["1,1","2,2","3,3","4,4","1,13","2,12","3,11","4,10","13,1","12,2","11,3","10,4","13,13","12,12","11,11","10,10","7,7"]);
const TL = new Set(["1,5","1,9","5,1","5,5","5,9","5,13","9,1","9,5","9,9","9,13","13,5","13,9"]);
const DL = new Set(["0,3","0,11","2,6","2,8","3,0","3,7","3,14","6,2","6,6","6,8","6,12","7,3","7,11","8,2","8,6","8,8","8,12","11,0","11,7","11,14","12,6","12,8","14,3","14,11"]);

const key = (r, c) => `${r},${c}`;
const letterValue = (letter) => (TILES[letter] ? TILES[letter].value : 0);
const squareClass = (r, c) => {
  if (r === 7 && c === 7) return "center";
  const k = key(r, c);
  if (TW.has(k)) return "tw";
  if (DW.has(k)) return "dw";
  if (TL.has(k)) return "tl";
  if (DL.has(k)) return "dl";
  return "";
};
const letterMult = (r, c) => (TL.has(key(r, c)) ? 3 : DL.has(key(r, c)) ? 2 : 1);
const wordMult = (r, c) => (TW.has(key(r, c)) ? 3 : DW.has(key(r, c)) ? 2 : 1);

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function generateBag() {
  const bag = [];
  for (const [letter, info] of Object.entries(TILES)) {
    for (let i = 0; i < info.count; i++) bag.push(letter);
  }
  return shuffle(bag);
}
function randomId() {
  return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
}

/* ============================== dictionary ============================== */

const wordCache = new Map();
async function checkWordValid(word) {
  const w = word.toLowerCase();
  if (wordCache.has(w)) return wordCache.get(w);
  let ok;
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`);
    ok = res.ok;
  } catch (e) {
    const err = new Error("NETWORK");
    err.isNetwork = true;
    throw err;
  }
  wordCache.set(w, ok);
  return ok;
}

/* ============================== app state ============================== */

const state = {
  db, roomCode: null, playerId: null, playerName: null,
  game: null, myRack: null, pendingPlacements: [], selectedRackId: null,
  gameRef: null, shownGameOver: false, pendingBlankContext: null, isSubmitting: false,
  unsubscribe: null, tttActive: false, lastKnownTurn: null,
};

const el = (id) => document.getElementById(id);
function showToast(msg, ms = 3200) {
  const t = el("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { t.hidden = true; }, ms);
}
function showScreen(name) {
  ["lobby", "waiting", "game"].forEach((s) => { el(s).hidden = s !== name; });
}
function updateGameTabs(game) {
  document.querySelectorAll(".game-tab").forEach((t) => t.classList.toggle("active", t.dataset.game === game));
}

/* ============================== lobby / session ============================== */

function sanitizeCode(raw) {
  return raw.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}
function saveSession() {
  localStorage.setItem("wordbench_session", JSON.stringify({
    roomCode: state.roomCode, playerId: state.playerId, playerName: state.playerName,
  }));
}
function clearSession() { localStorage.removeItem("wordbench_session"); }

/* ============================== turn ping ============================== */

let pingAudioCtx = null;

function ensureAudioContext() {
  if (!pingAudioCtx) {
    pingAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (pingAudioCtx.state === "suspended") {
    pingAudioCtx.resume();
  }
}

function playTurnPing() {
  try {
    ensureAudioContext();
    const ctx = pingAudioCtx;
    const now = ctx.currentTime;

    // Two quick ascending beeps
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(880, now);
    gain1.gain.setValueAtTime(0, now);
    gain1.gain.linearRampToValueAtTime(0.3, now + 0.02);
    gain1.gain.linearRampToValueAtTime(0, now + 0.15);
    osc1.connect(gain1).connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.15);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(1320, now + 0.12);
    gain2.gain.setValueAtTime(0, now + 0.12);
    gain2.gain.linearRampToValueAtTime(0.3, now + 0.14);
    gain2.gain.linearRampToValueAtTime(0, now + 0.3);
    osc2.connect(gain2).connect(ctx.destination);
    osc2.start(now + 0.12);
    osc2.stop(now + 0.3);
  } catch (_) { /* silently ignore */ }
}

function leaveGame() {
  if (state.unsubscribe) { state.unsubscribe(); state.unsubscribe = null; }
  if (state.tttActive) { destroyTicTacToe(); state.tttActive = false; }
  state.game = null;
  state.myRack = null;
  state.pendingPlacements = [];
  state.selectedRackId = null;
  state.shownGameOver = false;
  state.lastKnownTurn = null;
  state.gameRef = null;
  clearSession();
  showScreen("lobby");
}

async function createTable() {
  ensureAudioContext();
  const name = el("playerName").value.trim();
  const code = sanitizeCode(el("roomCode").value);
  hideLobbyMessages();
  if (!name) return lobbyError("Enter your name first.");
  if (!code) return lobbyError("Pick a table code.");

  const ref = doc(db, "games", code);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists() && snap.data().status !== "finished") {
        throw new Error("TAKEN");
      }
      const bag = generateBag();
      const rack1 = bag.splice(0, RACK_SIZE).map((letter) => ({ id: randomId(), letter }));
      tx.set(ref, {
        status: "waiting",
        turn: "player1",
        players: { player1: { name, score: 0 }, player2: { name: "", score: 0 } },
        racks: { player1: rack1, player2: [] },
        board: {},
        bag,
        passCount: 0,
        lastMove: null,
        gameOver: false,
        finalMessage: "",
        createdAt: Date.now(),
        tictactoe: {
          board: ["", "", "", "", "", "", "", "", ""],
          turn: "player1",
          winner: null,
          winLine: null,
        },
        currentGame: "wordbench",
      });
    });
  } catch (err) {
    if (err.message === "TAKEN") {
      return lobbyError("That table code is already in use and still active. Try a different code.");
    }
    return lobbyError("Couldn't reach the game server. Check your Firebase setup and connection.");
  }

  state.roomCode = code; state.playerId = "player1"; state.playerName = name;
  saveSession();
  subscribeToGame(code);
}

async function joinTable() {
  ensureAudioContext();
  const name = el("playerName").value.trim();
  const code = sanitizeCode(el("roomCode").value);
  hideLobbyMessages();
  if (!name) return lobbyError("Enter your name first.");
  if (!code) return lobbyError("Enter the table code your partner sent you.");

  const ref = doc(db, "games", code);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error("NOTFOUND");
      const data = snap.data();
      if (data.players.player2 && data.players.player2.name) throw new Error("FULL");
      const bag = [...data.bag];
      const rack2 = bag.splice(0, RACK_SIZE).map((letter) => ({ id: randomId(), letter }));
      tx.update(ref, {
        status: "active",
        bag,
        racks: { ...data.racks, player2: rack2 },
        players: { ...data.players, player2: { name, score: 0 } },
      });
    });
  } catch (err) {
    if (err.message === "NOTFOUND") return lobbyError("No table found with that code — double-check with your partner.");
    if (err.message === "FULL") return lobbyError("That table already has two players.");
    return lobbyError("Couldn't reach the game server. Check your Firebase setup and connection.");
  }

  state.roomCode = code; state.playerId = "player2"; state.playerName = name;
  saveSession();
  subscribeToGame(code);
}

function lobbyError(msg) { const e = el("lobbyError"); e.textContent = msg; e.hidden = false; }
function hideLobbyMessages() { el("lobbyError").hidden = true; el("lobbyStatus").hidden = true; }

/* ============================== sync ============================== */

function subscribeToGame(code) {
  state.gameRef = doc(db, "games", code);
  state.unsubscribe = onSnapshot(state.gameRef, (snap) => {
    if (!snap.exists()) {
      showToast("This table no longer exists.");
      leaveGame();
      return;
    }
    const data = snap.data();
    state.game = data;

    const serverRack = (data.racks && data.racks[state.playerId]) || [];
    const serverIds = serverRack.map((t) => t.id).sort().join(",");
    const localIds = state.myRack ? state.myRack.map((t) => t.id).sort().join(",") : null;
    if (state.myRack === null || serverIds !== localIds) {
      state.myRack = [...serverRack];
      state.pendingPlacements = [];
      state.selectedRackId = null;
    }

    // Turn-change ping: play a sound when it becomes this player's turn
    if (state.lastKnownTurn !== null && data.turn === state.playerId && data.turn !== state.lastKnownTurn && data.status === "active" && !data.gameOver) {
      playTurnPing();
    }
    state.lastKnownTurn = data.turn;

    if (data.status === "waiting") {
      el("codeDisplay").textContent = code;
      showScreen("waiting");
    } else {
      showScreen("game");
      const currentGame = data.currentGame || "wordbench";
      state.game.currentGame = currentGame;
      updateGameTabs(currentGame);

      if (currentGame === "tictactoe") {
        if (!state.tttActive) {
          initTicTacToe(state.gameRef, state.playerId, data.players);
          state.tttActive = true;
        }
        el("board").parentElement.hidden = true;
        document.querySelector(".rack-area").hidden = true;
        el("lastMove").hidden = true;
        el("resetWordbenchBtn").hidden = true;
      } else {
        if (state.tttActive) {
          destroyTicTacToe();
          state.tttActive = false;
        }
        el("board").parentElement.hidden = false;
        document.querySelector(".rack-area").hidden = false;
        el("lastMove").hidden = false;
        el("resetWordbenchBtn").hidden = false;
        renderAll();
      }
    }
  }, () => showToast("Connection lost — check your internet and reopen the page."));
}

/* ============================== rendering ============================== */

function myData() { return state.game.players[state.playerId]; }
function oppId() { return state.playerId === "player1" ? "player2" : "player1"; }
function oppData() { return state.game.players[oppId()]; }
function isMyTurn() { return state.game.turn === state.playerId && state.game.status === "active" && !state.game.gameOver; }

function mergedCells() {
  const cells = {};
  for (const [k, v] of Object.entries(state.game.board)) cells[k] = { ...v, isNew: false };
  for (const p of state.pendingPlacements) cells[key(p.row, p.col)] = { letter: p.letter, isBlank: p.isBlank, isNew: true };
  return cells;
}

function renderAll() {
  renderTopbar();
  renderBoard();
  renderRack();
  renderLastMove();
  renderActionState();
  maybeShowGameOver();
}

function renderTopbar() {
  el("nameMe").textContent = myData().name || "You";
  el("nameOpp").textContent = oppData().name || "Partner";
  el("pointsMe").textContent = myData().score || 0;
  el("pointsOpp").textContent = oppData().score || 0;
  const ind = el("turnIndicator");
  if (isMyTurn()) { ind.textContent = "Your turn"; ind.classList.remove("waiting-turn"); }
  else { ind.textContent = `${oppData().name || "Partner"}'s turn`; ind.classList.add("waiting-turn"); }
  el("bagCount").textContent = state.game.bag.length;
}

function renderBoard() {
  const board = el("board");
  board.innerHTML = "";
  const cells = mergedCells();
  for (let r = 0; r < 15; r++) {
    for (let c = 0; c < 15; c++) {
      const sq = document.createElement("div");
      const cls = squareClass(r, c);
      sq.className = "sq" + (cls ? ` ${cls}` : "");
      const k = key(r, c);
      const cellData = cells[k];
      if (cellData) {
        const tile = document.createElement("div");
        tile.className = "tile" + (cellData.isNew ? " pending" : " locked");
        tile.innerHTML = `${cellData.letter}<span class="val">${cellData.isBlank ? 0 : letterValue(cellData.letter)}</span>`;
        if (cellData.isNew) tile.addEventListener("click", () => onBoardSquareClick(r, c));
        sq.appendChild(tile);
      } else {
        if (cls === "center" && Object.keys(state.game.board).length === 0) sq.textContent = "★";
        sq.addEventListener("click", () => onBoardSquareClick(r, c));
      }
      board.appendChild(sq);
    }
  }
}

function renderRack() {
  const rack = el("rack");
  rack.innerHTML = "";
  const usedIds = new Set(state.pendingPlacements.map((p) => p.rackId));
  for (const t of state.myRack) {
    if (usedIds.has(t.id)) continue;
    const tile = document.createElement("div");
    tile.className = "tile rack-tile" + (state.selectedRackId === t.id ? " selected" : "");
    const display = t.letter === "?" ? "" : t.letter;
    tile.innerHTML = `${display}<span class="val">${letterValue(t.letter)}</span>`;
    tile.addEventListener("click", () => onRackTileClick(t.id));
    rack.appendChild(tile);
  }
}

function renderLastMove() {
  const lm = el("lastMove");
  if (!state.game.lastMove) { lm.hidden = true; return; }
  const who = state.game.lastMove.by === state.playerId ? "You" : (oppData().name || "Partner");
  const { text, points } = state.game.lastMove;
  lm.hidden = false;
  lm.textContent = points > 0 ? `${who} played ${text} for ${points} points` : `${who} ${text}`;
}

function renderActionState() {
  const myTurn = isMyTurn() && !state.isSubmitting;
  el("submitBtn").disabled = !myTurn || state.pendingPlacements.length === 0;
  el("passBtn").disabled = !myTurn;
  el("exchangeBtn").disabled = !myTurn || state.game.bag.length === 0;
  el("recallBtn").disabled = state.pendingPlacements.length === 0 || state.isSubmitting;
  el("turnMessage").textContent = state.isSubmitting
    ? "Checking your words…"
    : myTurn
      ? "Place tiles, then play your word."
      : `Waiting for ${oppData().name || "your partner"} to play…`;
}

function maybeShowGameOver() {
  if (state.game.gameOver && !state.shownGameOver) {
    state.shownGameOver = true;
    el("gameOverBody").textContent =
      `${state.game.finalMessage}\n\nFinal score — ${myData().name}: ${myData().score}, ${oppData().name}: ${oppData().score}.`;
    el("gameOverModal").hidden = false;
  }
}

/* ============================== interaction ============================== */

function onRackTileClick(tileId) {
  if (!isMyTurn() || state.isSubmitting) return;
  state.selectedRackId = state.selectedRackId === tileId ? null : tileId;
  renderRack();
}

function onBoardSquareClick(row, col) {
  if (!isMyTurn() || state.isSubmitting) return;
  const k = key(row, col);
  if (state.game.board[k]) return;

  const pendingIdx = state.pendingPlacements.findIndex((p) => p.row === row && p.col === col);
  if (pendingIdx > -1) {
    state.pendingPlacements.splice(pendingIdx, 1);
    renderAll();
    return;
  }
  if (!state.selectedRackId) { showToast("Tap a tile in your rack first."); return; }
  const rackTile = state.myRack.find((t) => t.id === state.selectedRackId);
  if (!rackTile) return;

  if (rackTile.letter === "?") {
    state.pendingBlankContext = { row, col, rackId: rackTile.id };
    openBlankModal();
  } else {
    state.pendingPlacements.push({ row, col, rackId: rackTile.id, letter: rackTile.letter, isBlank: false });
    state.selectedRackId = null;
    renderAll();
  }
}

function openBlankModal() {
  const grid = el("letterGrid");
  grid.innerHTML = "";
  for (const L of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    const b = document.createElement("button");
    b.textContent = L;
    b.addEventListener("click", () => {
      const ctx = state.pendingBlankContext;
      state.pendingPlacements.push({ row: ctx.row, col: ctx.col, rackId: ctx.rackId, letter: L, isBlank: true });
      state.selectedRackId = null;
      state.pendingBlankContext = null;
      el("blankModal").hidden = true;
      renderAll();
    });
    grid.appendChild(b);
  }
  el("blankModal").hidden = false;
}

el("blankCancel").addEventListener("click", () => { state.pendingBlankContext = null; el("blankModal").hidden = true; });

function recallAll() {
  state.pendingPlacements = [];
  state.selectedRackId = null;
  renderAll();
}

function shuffleRack() {
  state.myRack = shuffle(state.myRack);
  renderRack();
}

/* ============================== word building & scoring ============================== */

function extendWord(row, col, dRow, dCol, cells) {
  let r = row, c = col;
  while (cells[key(r - dRow, c - dCol)]) { r -= dRow; c -= dCol; }
  const tiles = [];
  let cr = r, cc = c;
  while (cells[key(cr, cc)]) { tiles.push({ row: cr, col: cc, ...cells[key(cr, cc)] }); cr += dRow; cc += dCol; }
  return { word: tiles.map((t) => t.letter).join(""), tiles };
}

function buildWords(cells) {
  const rows = [...new Set(state.pendingPlacements.map((p) => p.row))];
  const cols = [...new Set(state.pendingPlacements.map((p) => p.col))];

  if (rows.length > 1 && cols.length > 1) throw new Error("Tiles must be placed in a single row or column.");

  if (rows.length === 1 && cols.length === 1) {
    const r = rows[0], c = cols[0];
    const horiz = extendWord(r, c, 0, 1, cells);
    const vert = extendWord(r, c, 1, 0, cells);
    if (horiz.tiles.length > 1 && vert.tiles.length > 1) return [horiz, vert];
    if (horiz.tiles.length > 1) return [horiz];
    if (vert.tiles.length > 1) return [vert];
    return [horiz];
  }

  if (rows.length === 1) {
    const row = rows[0];
    const allCols = state.pendingPlacements.map((p) => p.col);
    const minC = Math.min(...allCols), maxC = Math.max(...allCols);
    for (let c = minC; c <= maxC; c++) if (!cells[key(row, c)]) throw new Error("There's a gap in your word — bridge it with a tile.");
    const main = extendWord(row, minC, 0, 1, cells);
    const cross = state.pendingPlacements.map((p) => extendWord(p.row, p.col, 1, 0, cells)).filter((w) => w.tiles.length > 1);
    return [main, ...cross];
  } else {
    const col = cols[0];
    const allRows = state.pendingPlacements.map((p) => p.row);
    const minR = Math.min(...allRows), maxR = Math.max(...allRows);
    for (let r = minR; r <= maxR; r++) if (!cells[key(r, col)]) throw new Error("There's a gap in your word — bridge it with a tile.");
    const main = extendWord(minR, col, 1, 0, cells);
    const cross = state.pendingPlacements.map((p) => extendWord(p.row, p.col, 0, 1, cells)).filter((w) => w.tiles.length > 1);
    return [main, ...cross];
  }
}

function scoreWord(w) {
  let sum = 0, mult = 1;
  for (const t of w.tiles) {
    const base = t.isBlank ? 0 : letterValue(t.letter);
    if (t.isNew) { sum += base * letterMult(t.row, t.col); mult *= wordMult(t.row, t.col); }
    else sum += base;
  }
  return sum * mult;
}

/* ============================== submit / pass / exchange ============================== */

async function onSubmitWord() {
  if (state.pendingPlacements.length === 0 || state.isSubmitting) return;
  state.isSubmitting = true;
  el("submitBtn").disabled = true;
  try {
    const cells = mergedCells();
    const isFirstMove = Object.keys(state.game.board).length === 0;

    if (isFirstMove) {
      if (!state.pendingPlacements.some((p) => p.row === 7 && p.col === 7)) {
        throw new Error("Your first word must cover the center star.");
      }
    } else {
      const touches = state.pendingPlacements.some((p) =>
        [[p.row - 1, p.col], [p.row + 1, p.col], [p.row, p.col - 1], [p.row, p.col + 1]]
          .some(([rr, cc]) => !!state.game.board[key(rr, cc)]));
      if (!touches) throw new Error("Your word must connect to a tile already on the board.");
    }

    const words = buildWords(cells);
    const uniqueWords = [...new Set(words.map((w) => w.word.toLowerCase()))].filter((w) => w.length > 0);

    let results;
    try {
      results = await Promise.all(uniqueWords.map(async (w) => [w, await checkWordValid(w)]));
    } catch (e) {
      throw new Error("Couldn't reach the dictionary to check your words — check your connection and try again.");
    }
    const bad = results.find(([, ok]) => !ok);
    if (bad) throw new Error(`"${bad[0].toUpperCase()}" isn't in the dictionary.`);

    const totalScore = words.reduce((s, w) => s + scoreWord(w), 0) + (state.pendingPlacements.length === RACK_SIZE ? 50 : 0);
    const wordList = words.map((w) => w.word.toUpperCase()).join(", ");
    const pendingCopy = state.pendingPlacements.map((p) => ({ ...p }));
    const myId = state.playerId;

    await runTransaction(db, async (tx) => {
      const snap = await tx.get(state.gameRef);
      const data = snap.data();
      if (data.turn !== myId) throw new Error("It's no longer your turn — refresh to see the latest board.");
      const board = { ...data.board };
      for (const p of pendingCopy) {
        const k = key(p.row, p.col);
        if (board[k]) throw new Error("Someone already placed a tile there — refresh and try again.");
        board[k] = { letter: p.letter, isBlank: p.isBlank };
      }
      const usedIds = new Set(pendingCopy.map((p) => p.rackId));
      let myRack = (data.racks[myId] || []).filter((t) => !usedIds.has(t.id));
      const bag = [...data.bag];
      while (myRack.length < RACK_SIZE && bag.length > 0) myRack.push({ id: randomId(), letter: bag.pop() });

      const opp = myId === "player1" ? "player2" : "player1";
      const players = { ...data.players, [myId]: { ...data.players[myId], score: (data.players[myId].score || 0) + totalScore } };

      let gameOver = false, finalMessage = data.finalMessage || "";
      if (bag.length === 0 && myRack.length === 0) {
        gameOver = true;
        const oppRack = data.racks[opp] || [];
        const oppLeftover = oppRack.reduce((s, t) => s + (t.letter === "?" ? 0 : letterValue(t.letter)), 0);
        players[myId].score += oppLeftover;
        finalMessage = `${players[myId].name} played their last tile and picked up ${oppLeftover} bonus points from ${players[opp].name}'s leftover tiles.`;
      }

      tx.update(state.gameRef, {
        board, bag,
        racks: { ...data.racks, [myId]: myRack },
        players,
        turn: gameOver ? data.turn : opp,
        passCount: 0,
        lastMove: { by: myId, text: wordList, points: totalScore },
        gameOver, finalMessage,
        status: gameOver ? "finished" : data.status,
      });
    });

    state.pendingPlacements = [];
    state.selectedRackId = null;
    showToast(`Nice — ${wordList} for ${totalScore} points!`);
  } catch (err) {
    showToast(err.message || "Something went wrong — try again.");
  } finally {
    state.isSubmitting = false;
    renderAll();
  }
}

async function onPass() {
  if (!isMyTurn() || state.isSubmitting) return;
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(state.gameRef);
      const data = snap.data();
      if (data.turn !== state.playerId) throw new Error("It's no longer your turn.");
      const opp = state.playerId === "player1" ? "player2" : "player1";
      const newPassCount = (data.passCount || 0) + 1;
      let players = data.players, gameOver = false, finalMessage = data.finalMessage || "";
      if (newPassCount >= 2) {
        gameOver = true;
        players = { ...data.players };
        for (const pid of ["player1", "player2"]) {
          const rack = data.racks[pid] || [];
          const value = rack.reduce((s, t) => s + (t.letter === "?" ? 0 : letterValue(t.letter)), 0);
          players[pid] = { ...players[pid], score: (players[pid].score || 0) - value };
        }
        finalMessage = "Both players passed in a row — game over. Each score dropped by the value of the tiles left in that player's rack.";
      }
      tx.update(state.gameRef, { turn: opp, passCount: newPassCount, players, gameOver, finalMessage, lastMove: { by: state.playerId, text: "passed their turn", points: 0 }, status: gameOver ? "finished" : data.status });
    });
    recallAll();
  } catch (err) { showToast(err.message); }
}

function openExchangeModal() {
  if (!isMyTurn() || state.isSubmitting) return;
  if (state.pendingPlacements.length > 0) { showToast("Recall your placed tiles first."); return; }
  const rack = el("exchangeRack");
  rack.innerHTML = "";
  const selected = new Set();
  for (const t of state.myRack) {
    const tile = document.createElement("div");
    tile.className = "tile rack-tile";
    const display = t.letter === "?" ? "" : t.letter;
    tile.innerHTML = `${display}<span class="val">${letterValue(t.letter)}</span>`;
    tile.addEventListener("click", () => {
      if (selected.has(t.id)) { selected.delete(t.id); tile.classList.remove("selected"); }
      else { selected.add(t.id); tile.classList.add("selected"); }
    });
    rack.appendChild(tile);
  }
  el("exchangeModal").hidden = false;
  el("exchangeConfirm").onclick = () => doExchange([...selected]);
}

async function doExchange(ids) {
  if (ids.length === 0) { showToast("Select at least one tile to exchange."); return; }
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(state.gameRef);
      const data = snap.data();
      if (data.turn !== state.playerId) throw new Error("It's no longer your turn.");
      let bag = [...data.bag];
      if (bag.length < ids.length) throw new Error("Not enough tiles left in the bag to exchange that many.");
      let myRack = [...(data.racks[state.playerId] || [])];
      const removed = myRack.filter((t) => ids.includes(t.id));
      myRack = myRack.filter((t) => !ids.includes(t.id));
      removed.forEach((t) => bag.push(t.letter));
      bag = shuffle(bag);
      for (let i = 0; i < removed.length; i++) myRack.push({ id: randomId(), letter: bag.pop() });
      const opp = state.playerId === "player1" ? "player2" : "player1";
      tx.update(state.gameRef, {
        racks: { ...data.racks, [state.playerId]: myRack },
        bag, turn: opp, passCount: 0,
        lastMove: { by: state.playerId, text: `exchanged ${removed.length} tile${removed.length > 1 ? "s" : ""}`, points: 0 },
      });
    });
    el("exchangeModal").hidden = true;
  } catch (err) { showToast(err.message); }
}

/* ============================== reset ============================== */

async function onResetWordbench() {
  if (!state.gameRef || !state.game) return;
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(state.gameRef);
      const data = snap.data();
      const bag = generateBag();
      const rack1 = bag.splice(0, RACK_SIZE).map((letter) => ({ id: randomId(), letter }));
      const rack2 = bag.splice(0, RACK_SIZE).map((letter) => ({ id: randomId(), letter }));
      tx.update(state.gameRef, {
        board: {},
        bag,
        racks: { player1: rack1, player2: rack2 },
        turn: "player1",
        passCount: 0,
        lastMove: null,
        gameOver: false,
        finalMessage: "",
        players: {
          player1: { ...data.players.player1, score: 0 },
          player2: { ...data.players.player2, score: 0 },
        },
        status: "active",
      });
    });
    state.pendingPlacements = [];
    state.selectedRackId = null;
    showToast("New Scrabble game started!");
  } catch (err) { showToast("Couldn't reset the game."); }
}

/* ============================== wiring ============================== */

el("createBtn").addEventListener("click", createTable);
el("joinBtn").addEventListener("click", joinTable);
el("shuffleBtn").addEventListener("click", shuffleRack);
el("recallBtn").addEventListener("click", recallAll);
el("submitBtn").addEventListener("click", onSubmitWord);
el("passBtn").addEventListener("click", onPass);
el("exchangeBtn").addEventListener("click", openExchangeModal);
el("exchangeCancel").addEventListener("click", () => { el("exchangeModal").hidden = true; });
el("resetWordbenchBtn").addEventListener("click", onResetWordbench);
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
el("gameOverClose").addEventListener("click", () => {
  el("gameOverModal").hidden = true;
  leaveGame();
});
el("copyCodeBtn").addEventListener("click", async () => {
  const code = el("codeDisplay").textContent;
  try { await navigator.clipboard.writeText(code); showToast("Code copied."); }
  catch (e) { showToast("Copy this code: " + code, 5000); }
});

/* ============================== boot ============================== */

(async function boot() {
  const saved = localStorage.getItem("wordbench_session");
  if (!saved) { showScreen("lobby"); return; }
  try {
    const { roomCode, playerId, playerName } = JSON.parse(saved);
    const ref = doc(db, "games", roomCode);
    const snap = await getDoc(ref);
    if (!snap.exists()) { clearSession(); showScreen("lobby"); return; }
    state.roomCode = roomCode; state.playerId = playerId; state.playerName = playerName;
    subscribeToGame(roomCode);
  } catch (e) {
    clearSession();
    showScreen("lobby");
  }
})();
