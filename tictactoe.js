// Tic Tac Toe — two-player game synced through the same Firestore document as Wordbench.
import { getFirestore, onSnapshot, runTransaction } from "https://www.gstatic.com/firebasejs/12.15.0/firebase-firestore.js";

let unsubscribe = null;
let currentGameRef = null;
let currentPlayerId = null;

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

function render(ttt, players) {
  const boardEl = document.getElementById("tttBoard");
  const statusEl = document.getElementById("tttStatus");
  if (!boardEl || !statusEl) return;

  const { board, turn, winner, winLine } = ttt;
  const winSet = new Set(winLine || []);

  boardEl.innerHTML = "";
  for (let i = 0; i < 9; i++) {
    const cell = document.createElement("div");
    cell.className = "ttt-cell" + (board[i] ? " taken" : "") + (winSet.has(i) ? " win" : "");
    cell.textContent = board[i];
    if (!board[i] && !winner) {
      cell.addEventListener("click", () => onCellClick(i));
    }
    if (winner) {
      cell.addEventListener("click", () => onCellClick(i));
    }
    boardEl.appendChild(cell);
  }

  if (winner === "draw") {
    statusEl.textContent = "It's a draw! Tap any cell to play again.";
  } else if (winner) {
    const winnerName = winner === "X"
      ? (players.player1?.name || "Player 1")
      : (players.player2?.name || "Player 2");
    statusEl.textContent = `${winnerName} wins! Tap any cell to play again.`;
  } else {
    const turnName = turn === "player1"
      ? (players.player1?.name || "Player 1")
      : (players.player2?.name || "Player 2");
    const mark = turn === "player1" ? "X" : "O";
    statusEl.textContent = `${turnName}'s turn (${mark})`;
  }
}

async function onCellClick(index) {
  if (!currentGameRef || !currentPlayerId) return;

  try {
    await runTransaction(getFirestore(), async (tx) => {
      const snap = await tx.get(currentGameRef);
      const data = snap.data();
      const ttt = data.tictactoe || {
        board: ["", "", "", "", "", "", "", "", ""],
        turn: "player1",
        winner: null,
        winLine: null,
      };

      if (ttt.winner) {
        // Rematch: reset board; loser goes first (alternate on draw)
        const prevWinner = ttt.winner;
        const newTurn = prevWinner === "X" ? "player2"
          : prevWinner === "O" ? "player1"
          : ttt.turn === "player1" ? "player2" : "player1";
        tx.update(currentGameRef, {
          "tictactoe.board": ["", "", "", "", "", "", "", "", ""],
          "tictactoe.turn": newTurn,
          "tictactoe.winner": null,
          "tictactoe.winLine": null,
        });
        return;
      }

      if (ttt.turn !== currentPlayerId) return;
      if (ttt.board[index]) return;

      const mark = currentPlayerId === "player1" ? "X" : "O";
      const newBoard = [...ttt.board];
      newBoard[index] = mark;

      const { winner, winLine } = checkWinner(newBoard);
      const opp = currentPlayerId === "player1" ? "player2" : "player1";

      tx.update(currentGameRef, {
        "tictactoe.board": newBoard,
        "tictactoe.turn": winner ? ttt.turn : opp,
        "tictactoe.winner": winner || null,
        "tictactoe.winLine": winLine || null,
      });
    });
  } catch (e) {
    // Transaction failed — onSnapshot will re-render with latest data
  }
}

export function initTicTacToe(gameRef, playerId, players) {
  currentGameRef = gameRef;
  currentPlayerId = playerId;

  unsubscribe = onSnapshot(gameRef, (snap) => {
    const data = snap.data();
    if (data.currentGame !== "tictactoe") return;
    const ttt = data.tictactoe || {
      board: ["", "", "", "", "", "", "", "", ""],
      turn: "player1",
      winner: null,
      winLine: null,
    };
    document.getElementById("tttWrap").hidden = false;
    render(ttt, data.players || players);
  });

  return { destroy: destroyTicTacToe };
}

export function destroyTicTacToe() {
  if (unsubscribe) { unsubscribe(); unsubscribe = null; }
  currentGameRef = null;
  currentPlayerId = null;
  const wrap = document.getElementById("tttWrap");
  if (wrap) wrap.hidden = true;
}
