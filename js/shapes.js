/** Polyomino catalog and board helpers. Pieces do not rotate. */

export const BOARD = 8;

export const COLOR_NAMES = [
  "terracotta",
  "moss",
  "slate",
  "ochre",
  "rose",
  "teal",
  "plum",
];

function rect(h, w) {
  const cells = [];
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) cells.push([r, c]);
  return cells;
}

export const SHAPES = {
  dot: [[0, 0]],
  i2h: [[0, 0], [0, 1]],
  i2v: [[0, 0], [1, 0]],
  i3h: [[0, 0], [0, 1], [0, 2]],
  i3v: [[0, 0], [1, 0], [2, 0]],
  i4h: [[0, 0], [0, 1], [0, 2], [0, 3]],
  i4v: [[0, 0], [1, 0], [2, 0], [3, 0]],
  i5h: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]],
  i5v: [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]],
  o2: rect(2, 2),
  o3: rect(3, 3),
  r2x3: rect(2, 3),
  r3x2: rect(3, 2),
  r2x4: rect(2, 4),
  r4x2: rect(4, 2),
  c3_nw: [[0, 0], [0, 1], [1, 0]],
  c3_ne: [[0, 0], [0, 1], [1, 1]],
  c3_sw: [[0, 0], [1, 0], [1, 1]],
  c3_se: [[0, 1], [1, 0], [1, 1]],
  l4_n0: [[0, 0], [1, 0], [2, 0], [2, 1]],
  l4_n1: [[0, 0], [0, 1], [0, 2], [1, 0]],
  l4_n2: [[0, 0], [0, 1], [1, 1], [2, 1]],
  l4_n3: [[0, 2], [1, 0], [1, 1], [1, 2]],
  l4_m0: [[0, 1], [1, 1], [2, 0], [2, 1]],
  l4_m1: [[0, 0], [1, 0], [1, 1], [1, 2]],
  l4_m2: [[0, 0], [0, 1], [1, 0], [2, 0]],
  l4_m3: [[0, 0], [0, 1], [0, 2], [1, 2]],
  t4_n: [[0, 0], [0, 1], [0, 2], [1, 1]],
  t4_e: [[0, 1], [1, 0], [1, 1], [2, 1]],
  t4_s: [[0, 1], [1, 0], [1, 1], [1, 2]],
  t4_w: [[0, 0], [1, 0], [1, 1], [2, 0]],
  s4_h: [[0, 1], [0, 2], [1, 0], [1, 1]],
  s4_v: [[0, 0], [1, 0], [1, 1], [2, 1]],
  z4_h: [[0, 0], [0, 1], [1, 1], [1, 2]],
  z4_v: [[0, 1], [1, 0], [1, 1], [2, 0]],
  c5_nw: [[0, 0], [0, 1], [0, 2], [1, 0], [2, 0]],
  c5_ne: [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]],
  c5_sw: [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]],
  c5_se: [[0, 2], [1, 2], [2, 0], [2, 1], [2, 2]],
};

export const SHAPE_NAMES = Object.keys(SHAPES);

export function cellCount(name) {
  return SHAPES[name].length;
}

export function bounds(cells) {
  let h = 0, w = 0;
  for (const [r, c] of cells) {
    if (r + 1 > h) h = r + 1;
    if (c + 1 > w) w = c + 1;
  }
  return { h, w };
}

export function emptyBoard() {
  return Array.from({ length: BOARD }, () => Array(BOARD).fill(0));
}

export function cloneBoard(board) {
  return board.map((row) => row.slice());
}

export function canPlace(board, cells, r, c) {
  for (const [dr, dc] of cells) {
    const rr = r + dr;
    const cc = c + dc;
    if (rr < 0 || cc < 0 || rr >= BOARD || cc >= BOARD) return false;
    if (board[rr][cc]) return false;
  }
  return true;
}

export function firstFit(board, cells) {
  for (let r = 0; r < BOARD; r++) {
    for (let c = 0; c < BOARD; c++) {
      if (canPlace(board, cells, r, c)) return { r, c };
    }
  }
  return null;
}

export function allFits(board, cells) {
  const out = [];
  for (let r = 0; r < BOARD; r++) {
    for (let c = 0; c < BOARD; c++) {
      if (canPlace(board, cells, r, c)) out.push({ r, c });
    }
  }
  return out;
}

export function anyFits(board, cells) {
  return firstFit(board, cells) !== null;
}

export function placeCells(board, cells, r, c, color) {
  const next = cloneBoard(board);
  for (const [dr, dc] of cells) next[r + dr][c + dc] = color;
  return next;
}

export function linesToClear(board) {
  const rows = [];
  const cols = [];
  for (let i = 0; i < BOARD; i++) {
    if (board[i].every(Boolean)) rows.push(i);
    if (board.every((row) => row[i])) cols.push(i);
  }
  return { rows, cols, lineCount: rows.length + cols.length };
}

export function applyClear(board, rows, cols) {
  const next = cloneBoard(board);
  const cleared = [];
  const marked = new Set();
  for (const r of rows) {
    for (let c = 0; c < BOARD; c++) {
      const k = r + "," + c;
      if (!marked.has(k)) {
        marked.add(k);
        cleared.push({ r, c, color: next[r][c] });
      }
      next[r][c] = 0;
    }
  }
  for (const c of cols) {
    for (let r = 0; r < BOARD; r++) {
      const k = r + "," + c;
      if (!marked.has(k)) {
        marked.add(k);
        cleared.push({ r, c, color: next[r][c] });
      }
      next[r][c] = 0;
    }
  }
  return { board: next, cleared };
}

export function isEmpty(board) {
  return board.every((row) => row.every((v) => !v));
}

export function emptyCount(board) {
  let n = 0;
  for (const row of board) for (const v of row) if (!v) n++;
  return n;
}

export function willClear(board, cells, r, c) {
  const color = "preview";
  const next = placeCells(board, cells, r, c, color);
  return linesToClear(next);
}
