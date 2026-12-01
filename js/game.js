import {
  BOARD,
  SHAPES,
  bounds,
  emptyBoard,
  canPlace,
  anyFits,
  firstFit,
  placeCells,
  linesToClear,
  applyClear,
  isEmpty,
  willClear,
} from "./shapes.js";
import { createBrain } from "./algorithm.js";
import { playRewardedAd } from "./ads.js";
import { createAudio } from "./audio.js";

const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const brain = createBrain();
const audio = createAudio();
audio.setMuted(!!brain.store.muted);

const el = {
  menu: document.getElementById("menu"),
  play: document.getElementById("play"),
  board: document.getElementById("board"),
  tray: document.getElementById("tray"),
  score: document.getElementById("score"),
  best: document.getElementById("best"),
  hint: document.getElementById("hint"),
  toast: document.getElementById("toast"),
  menuBest: document.getElementById("menu-best"),
  dead: document.getElementById("overlay-dead"),
  deadSub: document.getElementById("dead-sub"),
  explain: document.getElementById("overlay-explain"),
  explainBody: document.getElementById("explain-body"),
  about: document.getElementById("overlay-about"),
  btnPlay: document.getElementById("btn-play"),
  btnAbout: document.getElementById("btn-about"),
  btnAboutClose: document.getElementById("btn-about-close"),
  btnHome: document.getElementById("btn-home"),
  btnMute: document.getElementById("btn-mute"),
  btnRestart: document.getElementById("btn-restart"),
  btnRevive: document.getElementById("btn-revive"),
  btnEnd: document.getElementById("btn-end"),
  btnWhat: document.getElementById("btn-what"),
  btnExplainClose: document.getElementById("btn-explain-close"),
};

const state = {
  screen: "menu",
  board: emptyBoard(),
  tray: [],
  score: 0,
  combo: 0,
  dry: 0,
  selected: -1,
  preview: null,
  over: false,
  lastPlaceAt: 0,
  floater: null,
  dragging: -1,
  cells: [],
};

const layout = { cell: 40, gap: 3, pad: 8, rect: null };

function refreshLayout() {
  const cs = getComputedStyle(document.documentElement);
  layout.cell = parseFloat(cs.getPropertyValue("--cell-size")) || 40;
  layout.gap = parseFloat(cs.getPropertyValue("--gap")) || 3;
  if (el.board) layout.rect = el.board.getBoundingClientRect();
}

function cellSize() {
  return layout.cell;
}

function gapSize() {
  return layout.gap;
}

function format(n) {
  return Number(n || 0).toLocaleString("en-US");
}

function showScreen(name) {
  state.screen = name;
  el.menu.hidden = name !== "menu";
  el.play.hidden = name !== "play";
}

function updateMuteIcon() {
  const muted = audio.isMuted();
  el.btnMute.setAttribute("aria-label", muted ? "Unmute" : "Mute");
  el.btnMute.innerHTML = muted
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 9H5v6h4l6 4V5L9 9z"/><path d="M16 9l6 6M22 9l-6 6"/></svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 9H5v6h4l6 4V5L9 9z"/></svg>`;
}

function refreshScores() {
  el.score.textContent = format(state.score);
  const hs = Math.max(brain.getHighScore(), state.screen === "play" ? state.score : 0);
  el.best.textContent = "Best " + format(hs);
  const stored = brain.getHighScore();
  el.menuBest.textContent = stored ? "Best " + format(stored) : "No runs yet";
}

function buildBoard() {
  el.board.innerHTML = "";
  state.cells = [];
  for (let r = 0; r < BOARD; r++) {
    for (let c = 0; c < BOARD; c++) {
      const node = document.createElement("div");
      node.className = "cell";
      node.dataset.r = String(r);
      node.dataset.c = String(c);
      const tile = document.createElement("div");
      tile.className = "tile";
      tile.hidden = true;
      const ghost = document.createElement("div");
      ghost.className = "ghost";
      node.append(tile, ghost);
      el.board.appendChild(node);
      state.cells.push({ node, tile, ghost, color: null, paint: "", preview: "" });
    }
  }
}

function cellAt(r, c) {
  return state.cells[r * BOARD + c];
}

function paintTiles(clearing = []) {
  const clearSet = new Set(clearing.map((x) => x.r + "," + x.c));
  for (let i = 0; i < state.cells.length; i++) {
    const r = (i / BOARD) | 0;
    const c = i % BOARD;
    const rec = state.cells[i];
    const color = state.board[r][c] || null;
    const isClear = clearSet.has(r + "," + c);
    const paint = isClear ? "clear:" + (color || rec.color || "") : color || "";
    if (rec.paint === paint) continue;
    rec.paint = paint;
    rec.color = color;
    if (isClear) {
      rec.tile.hidden = false;
      rec.tile.className = "tile tile-" + (color || rec.tile.dataset.color || "terracotta") + " is-clearing";
    } else if (color) {
      rec.tile.hidden = false;
      rec.tile.dataset.color = color;
      rec.tile.className = "tile tile-" + color;
    } else {
      rec.tile.hidden = true;
      rec.tile.className = "tile";
      delete rec.tile.dataset.color;
    }
  }
}

const previewTouched = [];

function clearPreview() {
  for (const rec of previewTouched) {
    rec.node.classList.remove("is-preview", "is-preview-clear", "is-invalid");
    rec.ghost.className = "ghost";
    rec.preview = "";
  }
  previewTouched.length = 0;
}

function previewsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.r === b.r &&
    a.c === b.c &&
    a.valid === b.valid &&
    a.color === b.color &&
    (a.rows || []).join() === (b.rows || []).join() &&
    (a.cols || []).join() === (b.cols || []).join()
  );
}

function markPreview(rec, className, ghostColor) {
  rec.node.className = "cell " + className;
  rec.ghost.className = ghostColor ? "ghost " + ghostColor : "ghost";
  rec.preview = className + (ghostColor || "");
  previewTouched.push(rec);
}

function setPreview(preview) {
  if (previewsEqual(preview, state.preview)) return;
  clearPreview();
  state.preview = preview || null;
  if (!preview) return;
  const { cells, r, c, color, valid, rows, cols } = preview;
  const clearR = new Set(rows || []);
  const clearC = new Set(cols || []);
  if (!valid) {
    for (const [dr, dc] of cells) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= BOARD || cc >= BOARD) continue;
      markPreview(cellAt(rr, cc), "is-preview is-invalid", color);
    }
    return;
  }
  const marked = new Set();
  for (const [dr, dc] of cells) {
    const rec = cellAt(r + dr, c + dc);
    const extra = clearR.has(r + dr) || clearC.has(c + dc) ? " is-preview-clear" : "";
    markPreview(rec, "is-preview" + extra, color);
    marked.add((r + dr) + "," + (c + dc));
  }
  for (const rr of clearR) {
    for (let cc = 0; cc < BOARD; cc++) {
      const k = rr + "," + cc;
      if (marked.has(k)) continue;
      markPreview(cellAt(rr, cc), "is-preview-clear", "");
      marked.add(k);
    }
  }
  for (const cc of clearC) {
    for (let rr = 0; rr < BOARD; rr++) {
      const k = rr + "," + cc;
      if (marked.has(k)) continue;
      markPreview(cellAt(rr, cc), "is-preview-clear", "");
      marked.add(k);
    }
  }
}

function paintBoard(clearing = []) {
  const keep = state.preview;
  clearPreview();
  state.preview = null;
  paintTiles(clearing);
  if (keep && !clearing.length) setPreview(keep);
}

function trayCellPx() {
  return Math.max(16, Math.round(cellSize() * 0.55));
}

function renderPieceGrid(target, piece, size) {
  const { h, w } = bounds(piece.cells);
  target.innerHTML = "";
  target.className = "piece";
  target.style.gridTemplateColumns = `repeat(${w}, ${size}px)`;
  target.style.gridTemplateRows = `repeat(${h}, ${size}px)`;
  const occ = new Set(piece.cells.map(([r, c]) => r + "," + c));
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const d = document.createElement("div");
      if (occ.has(r + "," + c)) {
        d.className = "piece-cell tile-" + piece.color;
      } else {
        d.style.visibility = "hidden";
      }
      target.appendChild(d);
    }
  }
}

function paintTray() {
  el.tray.innerHTML = "";
  const size = trayCellPx();
  state.tray.forEach((piece, i) => {
    const slot = document.createElement("div");
    slot.className = "tray-slot";
    if (state.selected === i) slot.classList.add("is-selected");
    if (state.dragging === i) slot.classList.add("is-dragging");
    slot.dataset.index = String(i);
    if (piece) {
      if (!anyFits(state.board, piece.cells)) slot.classList.add("is-dead");
      const grid = document.createElement("div");
      renderPieceGrid(grid, piece, size);
      slot.appendChild(grid);
    }
    slot.addEventListener("pointerdown", onTrayPointerDown);
    slot.addEventListener("click", onTrayClick);
    el.tray.appendChild(slot);
  });
}

function toast(text) {
  el.toast.textContent = text;
  el.toast.classList.remove("is-on");
  void el.toast.offsetWidth;
  el.toast.classList.add("is-on");
}

function startGame() {
  closeOverlays();
  audio.unlock();
  brain.startRun();
  state.board = emptyBoard();
  state.score = 0;
  state.combo = 0;
  state.dry = 0;
  state.selected = -1;
  state.preview = null;
  state.over = false;
  state.lastPlaceAt = 0;
  state.dragging = -1;
  for (const rec of state.cells) rec.paint = "";
  dealNewTray();
  showScreen("play");
  refreshLayout();
  paintBoard();
  paintTray();
  refreshScores();
  el.hint.textContent = "Drag a piece onto the board. Fill a row or a column to clear it.";
}

function dealNewTray() {
  state.tray = brain.dealTray(state.board);
  state.selected = -1;
  state.preview = null;
}

function trayEmpty() {
  return state.tray.every((p) => !p);
}

function remainingUnplaceable() {
  const left = state.tray.filter(Boolean);
  if (!left.length) return false;
  return left.every((p) => !anyFits(state.board, p.cells));
}

function scorePlace(cells, lineCount, clearedCells, allCleared) {
  let add = cells.length;
  if (lineCount) {
    const combo = Math.max(1, state.combo);
    const lineBonus = [0, 10, 30, 60, 100, 150, 200][Math.min(lineCount, 6)] || 200;
    add += (clearedCells * 10 + lineBonus) * combo;
  }
  if (allCleared) add += 360;
  return add;
}

function placePiece(index, r, c) {
  const piece = state.tray[index];
  if (!piece || state.over) return false;
  if (!canPlace(state.board, piece.cells, r, c)) return false;

  state.board = placeCells(state.board, piece.cells, r, c, piece.color);
  const { rows, cols, lineCount } = linesToClear(state.board);
  let clearedCells = 0;
  let clearing = [];
  if (lineCount) {
    const applied = applyClear(state.board, rows, cols);
    clearing = applied.cleared;
    clearedCells = clearing.length;
    paintBoard(clearing);
    const next = applied.board;
    const delay = reduced ? 0 : 200;
    setTimeout(() => {
      state.board = next;
      paintBoard();
    }, delay);
  } else {
    paintBoard();
  }

  const after = lineCount ? applyClear(state.board, rows, cols).board : state.board;
  const clearedAll = lineCount > 0 && isEmpty(after);

  if (lineCount) {
    state.combo = state.dry === 0 && state.combo >= 1 ? state.combo + 1 : 1;
    state.dry = 0;
  } else {
    state.dry += 1;
    state.combo = 0;
  }

  const gained = scorePlace(piece.cells, lineCount, clearedCells, clearedAll);
  state.score += gained;
  if (brain.run) brain.run.score = state.score;

  const t = Date.now();
  const interval = state.lastPlaceAt ? t - state.lastPlaceAt : 2000;
  state.lastPlaceAt = t;
  brain.notePlacement({ score: state.score, combo: state.combo, lineCount, interval });

  audio.place();
  if (clearedAll) {
    audio.allClear();
    toast("All clear");
  } else if (lineCount >= 3) {
    audio.clear(lineCount);
    toast(lineCount === 3 ? "Triple" : lineCount === 4 ? "Quad" : lineCount + " lines");
  } else if (lineCount === 2) {
    audio.clear(2);
    audio.combo();
    toast(state.combo >= 2 ? "Combo ×" + state.combo : "Nice");
  } else if (lineCount === 1) {
    audio.clear(1);
    if (state.combo >= 2) toast("Combo ×" + state.combo);
  }

  state.board = after;

  state.tray[index] = null;
  state.selected = -1;
  state.preview = null;
  removeFloater();

  if (trayEmpty()) dealNewTray();
  paintTray();
  refreshScores();

  if (remainingUnplaceable()) {
    endRun("no-fit");
  }
  return true;
}

function endRun(reason) {
  if (state.over) return;
  state.over = true;
  audio.dead();
  brain.noteGameOver({ score: state.score, reason });
  refreshScores();
  el.deadSub.textContent = format(state.score) + " · best " + format(brain.getHighScore());
  el.dead.hidden = false;
  el.hint.textContent = "No space left for the pieces in the tray.";
}

async function revive() {
  const ad = brain.peekAd();
  el.dead.hidden = true;
  const result = await playRewardedAd({
    host: document.body,
    ad,
    muted: audio.isMuted(),
  });
  const { bump, score } = brain.onReviveAccepted();
  state.score = score;
  state.over = false;
  state.selected = -1;
  // Replace the lethal (or stuck) tray with a playable one.
  if (brain.run) brain.run.deathDealt = false;
  dealNewTray();
  // Guarantee the new tray is playable after a revive (mercy deal).
  if (remainingUnplaceable() || !state.tray.some((p) => p && anyFits(state.board, p.cells))) {
    const { SHAPES: S, SHAPE_NAMES } = await import("./shapes.js");
    // force a fair-ish tray via repeated deals
    for (let i = 0; i < 8 && remainingUnplaceable(); i++) dealNewTray();
    if (remainingUnplaceable()) {
      // Place a monomino as a last mercy piece
      const dot = { id: "mercy", name: "dot", cells: [[0, 0]], color: "ochre" };
      const i = state.tray.findIndex((p) => p && !anyFits(state.board, p.cells));
      if (i >= 0) state.tray[i] = dot;
    }
  }
  paintTray();
  refreshScores();
  el.hint.textContent = bump ? "You’re back." : "You’re back.";
  if (bump) {
    // Do not announce the secret bump in the hint — that's the point.
  }
  void result;
}

function finishRun() {
  brain.onReviveDeclined();
  el.dead.hidden = true;
  showScreen("menu");
  refreshScores();
}

function showExplain() {
  const info = brain.explain();
  el.explainBody.innerHTML = info.lines
    .map(
      (l) =>
        `<article><h3>${escapeHtml(l.title)}</h3><p>${escapeHtml(l.body)}</p></article>`
    )
    .join("");
  el.explain.hidden = false;
}

function closeOverlays() {
  el.dead.hidden = true;
  el.explain.hidden = true;
  el.about.hidden = true;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[c]);
}

/* ---------- Pointer / drag ---------- */

function pointToCell(x, y, piece, isTouch) {
  const rect = layout.rect || el.board.getBoundingClientRect();
  const size = layout.cell;
  const gap = layout.gap;
  const pad = layout.pad;
  const lift = isTouch ? Math.round(size * 1.6) : 0;
  const px = x - rect.left - pad;
  const py = y - lift - rect.top - pad;
  const step = size + gap;
  const { h, w } = bounds(piece.cells);
  return { r: Math.round(py / step - h / 2), c: Math.round(px / step - w / 2) };
}

function previewAt(index, r, c) {
  const piece = state.tray[index];
  if (!piece) return null;
  const valid = canPlace(state.board, piece.cells, r, c);
  let rows = [],
    cols = [];
  if (valid) {
    const lines = willClear(state.board, piece.cells, r, c);
    rows = lines.rows;
    cols = lines.cols;
  }
  return { cells: piece.cells, r, c, color: piece.color, valid, rows, cols };
}

function removeFloater() {
  if (state.floater) {
    state.floater.remove();
    state.floater = null;
  }
  state.dragging = -1;
}

function makeFloater(piece) {
  removeFloater();
  const wrap = document.createElement("div");
  wrap.className = "floater";
  const size = layout.cell;
  const gap = layout.gap;
  const grid = document.createElement("div");
  renderPieceGrid(grid, piece, size);
  const { h, w } = bounds(piece.cells);
  grid.style.gap = gap + "px";
  grid.style.gridTemplateColumns = `repeat(${w}, ${size}px)`;
  grid.style.gridTemplateRows = `repeat(${h}, ${size}px)`;
  wrap.appendChild(grid);
  document.body.appendChild(wrap);
  state.floater = wrap;
  return wrap;
}

const drag = {
  raf: 0,
  x: 0,
  y: 0,
  index: -1,
  piece: null,
  isTouch: false,
  width: 0,
  height: 0,
  lift: 0,
  slot: null,
};

function moveFloaterNow(x, y) {
  if (!state.floater) return;
  const tx = x - drag.width / 2;
  const ty = y - drag.lift - drag.height / 2;
  state.floater.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
}

function flushDrag() {
  drag.raf = 0;
  if (!drag.piece) return;
  const { x, y, piece, index, isTouch } = drag;
  moveFloaterNow(x, y);
  const rect = layout.rect;
  if (!rect) return;
  const over =
    x >= rect.left &&
    x <= rect.right &&
    y >= rect.top &&
    y <= rect.bottom + (isTouch ? layout.cell * 2 : 0);
  const pos = pointToCell(x, y, piece, isTouch);
  setPreview(over ? previewAt(index, pos.r, pos.c) : null);
}

function onTrayPointerDown(ev) {
  if (state.over) return;
  const slot = ev.currentTarget;
  const index = Number(slot.dataset.index);
  const piece = state.tray[index];
  if (!piece) return;
  if (ev.button != null && ev.button !== 0) return;
  ev.preventDefault();
  slot.setPointerCapture(ev.pointerId);
  refreshLayout();
  const isTouch = ev.pointerType === "touch";
  const { h, w } = bounds(piece.cells);
  const size = layout.cell;
  const gap = layout.gap;
  state.selected = index;
  state.dragging = index;
  drag.index = index;
  drag.piece = piece;
  drag.isTouch = isTouch;
  drag.slot = slot;
  drag.width = w * size + (w - 1) * gap;
  drag.height = h * size + (h - 1) * gap;
  drag.lift = isTouch ? Math.round(size * 1.6) : 0;
  drag.x = ev.clientX;
  drag.y = ev.clientY;
  makeFloater(piece);
  moveFloaterNow(ev.clientX, ev.clientY);
  slot.classList.add("is-dragging");
  if (state.selected !== index) {
    state.selected = index;
  }
  const selected = el.tray.querySelector(".is-selected");
  if (selected) selected.classList.remove("is-selected");
  slot.classList.add("is-selected");

  const move = (e) => {
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.isTouch = e.pointerType === "touch";
    if (!drag.raf) drag.raf = requestAnimationFrame(flushDrag);
  };
  const up = (e) => {
    slot.releasePointerCapture(e.pointerId);
    slot.removeEventListener("pointermove", move);
    slot.removeEventListener("pointerup", up);
    slot.removeEventListener("pointercancel", up);
    if (drag.raf) {
      cancelAnimationFrame(drag.raf);
      drag.raf = 0;
    }
    const isTouchUp = e.pointerType === "touch";
    const pos = pointToCell(e.clientX, e.clientY, piece, isTouchUp);
    const preview = previewAt(index, pos.r, pos.c);
    slot.classList.remove("is-dragging");
    removeFloater();
    drag.piece = null;
    state.dragging = -1;
    if (preview && preview.valid) {
      placePiece(index, pos.r, pos.c);
    } else {
      clearPreview();
      state.preview = null;
      paintTray();
    }
  };
  slot.addEventListener("pointermove", move, { passive: true });
  slot.addEventListener("pointerup", up);
  slot.addEventListener("pointercancel", up);
}

function onTrayClick(ev) {
  // Selection for tap-to-place (also fires after drag; ignore if we just dragged far).
  if (state.over) return;
  const index = Number(ev.currentTarget.dataset.index);
  if (!state.tray[index]) return;
  if (state.selected === index) return;
  state.selected = index;
  paintTray();
}

el.board.addEventListener("click", (ev) => {
  if (state.over || state.selected < 0) return;
  const cell = ev.target.closest(".cell");
  if (!cell) return;
  const tr = Number(cell.dataset.r);
  const tc = Number(cell.dataset.c);
  const piece = state.tray[state.selected];
  if (!piece) return;
  // Try to place with a filled cell over the tapped square; search offsets.
  let placed = false;
  for (const [dr, dc] of piece.cells) {
    const r = tr - dr;
    const c = tc - dc;
    if (canPlace(state.board, piece.cells, r, c)) {
      placed = placePiece(state.selected, r, c);
      if (placed) break;
    }
  }
  if (!placed) {
    el.hint.textContent = "That piece doesn’t fit there.";
  }
});

let hoverRaf = 0;
let hoverEv = null;
function flushHover() {
  hoverRaf = 0;
  const ev = hoverEv;
  hoverEv = null;
  if (!ev || state.over || state.selected < 0 || state.dragging >= 0) return;
  const cell = ev.target && ev.target.closest ? ev.target.closest(".cell") : null;
  if (!cell) return;
  const piece = state.tray[state.selected];
  if (!piece) return;
  const tr = Number(cell.dataset.r);
  const tc = Number(cell.dataset.c);
  for (const [dr, dc] of piece.cells) {
    const r = tr - dr;
    const c = tc - dc;
    if (canPlace(state.board, piece.cells, r, c)) {
      setPreview(previewAt(state.selected, r, c));
      return;
    }
  }
}
el.board.addEventListener(
  "pointermove",
  (ev) => {
    if (state.over || state.selected < 0 || state.dragging >= 0) return;
    hoverEv = ev;
    if (!hoverRaf) hoverRaf = requestAnimationFrame(flushHover);
  },
  { passive: true }
);

/* ---------- Keyboard ---------- */

window.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") {
    closeOverlays();
    state.selected = -1;
    state.preview = null;
    paintBoard();
    paintTray();
    return;
  }
  if (state.screen !== "play" || state.over) return;
  if (ev.key >= "1" && ev.key <= "3") {
    const i = Number(ev.key) - 1;
    if (state.tray[i]) {
      state.selected = i;
      const fit = firstFit(state.board, state.tray[i].cells);
      state.preview = fit ? previewAt(i, fit.r, fit.c) : null;
      paintBoard();
      paintTray();
    }
  }
  if ((ev.key === "Enter" || ev.key === " ") && state.selected >= 0 && state.preview?.valid) {
    ev.preventDefault();
    placePiece(state.selected, state.preview.r, state.preview.c);
  }
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(ev.key) && state.selected >= 0) {
    ev.preventDefault();
    const piece = state.tray[state.selected];
    if (!piece) return;
    const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[ev.key];
    const cur = state.preview || { r: 0, c: 0 };
    const r = cur.r + d[0];
    const c = cur.c + d[1];
    setPreview(previewAt(state.selected, r, c));
  }
});

/* ---------- Buttons ---------- */

el.btnPlay.addEventListener("click", () => {
  audio.unlock();
  startGame();
});
el.btnAbout.addEventListener("click", () => {
  el.about.hidden = false;
});
el.btnAboutClose.addEventListener("click", () => {
  el.about.hidden = true;
});
el.btnHome.addEventListener("click", () => {
  closeOverlays();
  showScreen("menu");
  refreshScores();
});
el.btnRestart.addEventListener("click", () => {
  startGame();
});
el.btnMute.addEventListener("click", () => {
  const next = !audio.isMuted();
  audio.setMuted(next);
  brain.setMuted(next);
  updateMuteIcon();
});
el.btnRevive.addEventListener("click", () => {
  audio.unlock();
  revive();
});
el.btnEnd.addEventListener("click", finishRun);
el.btnWhat.addEventListener("click", showExplain);
el.btnExplainClose.addEventListener("click", () => {
  el.explain.hidden = true;
});

// Haptics toggle feeds the value model: if the browser can't vibrate, treat as off.
brain.setVibrationOff(typeof navigator.vibrate !== "function");

buildBoard();
refreshLayout();
refreshScores();
updateMuteIcon();
showScreen("menu");
window.addEventListener("resize", refreshLayout, { passive: true });

/* ---------- Test hook ---------- */

window.__PLONK__ = {
  start: startGame,
  getState() {
    return {
      screen: state.screen,
      score: state.score,
      combo: state.combo,
      over: state.over,
      board: state.board.map((row) => row.map((v) => (v ? 1 : 0))),
      tray: state.tray.map((p) => (p ? { name: p.name, color: p.color, cells: p.cells } : null)),
      highScore: brain.getHighScore(),
      policy: brain.run?.lastPolicy || null,
      phase: brain.run?.phase || null,
      deathDealt: !!brain.run?.deathDealt,
      harvestArmed: !!brain.run?.harvestArmed,
      value: brain.run?.value?.score ?? null,
    };
  },
  place(index, r, c) {
    return placePiece(index, r, c);
  },
  fillAwkward() {
    const b = emptyBoard();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) b[r][c] = "slate";
      b[r][r] = 0;
    }
    state.board = b;
    paintBoard();
    return this.getState();
  },
  forceDeath() {
    if (!brain.run) startGame();
    this.fillAwkward();
    const hs = brain.store.highScore || 0;
    state.score = Math.max(state.score, hs + 1000);
    brain.run.score = state.score;
    brain.run.harvestArmed = true;
    brain.run.harvestEligible = true;
    brain.run.deathDealt = false;
    brain.run.gateReachedAt = Date.now() - 1;
    brain.run.extraTraysLeft = 0;
    brain.run.arm = { id: "immediate", label: "kill as soon as the gate is met", delayMs: 0 };
    dealNewTray();
    paintTray();
    paintBoard();
    refreshScores();
    if (remainingUnplaceable()) endRun("no-fit");
    return remainingUnplaceable();
  },
  forceHarvestSetup({ ads = 3, highScore = 500, score = 1600 } = {}) {
    brain.store.rewardedAds = Math.max(brain.store.rewardedAds, ads);
    brain.store.highScore = highScore;
    brain.store.lastAdValue = 1;
    if (!brain.run) startGame();
    brain.run.ad = { id: "premium", mult: 4.2, seconds: 5 };
    brain.run.harvestArmed = true;
    brain.run.harvestEligible = true;
    state.score = score;
    brain.run.score = score;
    refreshScores();
    return this.getState();
  },
  deal() {
    dealNewTray();
    paintTray();
    return this.getState();
  },
  end: endRun,
  explain: () => brain.explain(),
  brain,
};
