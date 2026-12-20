/* 象棋（大盤）：2 人，9×10 棋盤，紅先。
   棋盤編號 i = r*9 + c，r=0 在黑方底線、r=9 在紅方底線。棋子 = 顏色*8 + 種類（0 紅、1 黑；種類 1帥 2仕 3相 4馬 5車 6炮 7兵）。
   將死或困斃（沒棋可走）就輸；兩邊的帥將不能在同一直線上直接見面。
   連續 120 步（60 回合）沒有吃子算和棋（再比剩下的子力決定名次）。 */
(function (root) {
  const W = 9, H = 10, N = 90;
  const K = 1, A = 2, E = 3, HO = 4, R = 5, C = 6, P = 7;
  const NAME = [[, '帥', '仕', '相', '傌', '俥', '炮', '兵'], [, '將', '士', '象', '馬', '車', '包', '卒']];
  const VAL = [0, 10000, 120, 120, 400, 900, 450, 100];
  const IDLE_MAX = 120;
  const col = p => p >> 3, typ = p => p & 7;
  const rr = i => (i / 9) | 0, cc = i => i % 9;
  function randInt(n) {
    try { const a = new Uint32Array(1), lim = Math.floor(0x100000000 / n) * n; let x; do { crypto.getRandomValues(a); x = a[0]; } while (x >= lim); return x % n; }
    catch (e) { return Math.floor(Math.random() * n); }
  }
  function initBoard() {
    const b = new Array(N).fill(0), back = [R, HO, E, A, K, A, E, HO, R];
    back.forEach((t, c) => { b[c] = 8 + t; b[81 + c] = t; });
    b[2 * 9 + 1] = b[2 * 9 + 7] = 8 + C; b[7 * 9 + 1] = b[7 * 9 + 7] = C;
    for (let c = 0; c < 9; c += 2) { b[3 * 9 + c] = 8 + P; b[6 * 9 + c] = P; }
    return b;
  }
  // seat[s] = 這個座位的顏色；紅先走
  function newGame() {
    const red = randInt(2);
    return { n: 2, board: initBoard(), side: red === 0 ? [0, 1] : [1, 0], toMove: 0, turn: red, over: false, ver: 0, order: [], last: null,
      idle: 0, moves: 0, captured: [[], []], status: [null, null], reason: null, check: false, hist: [] };
  }
  const inPalace = (i, c) => { const r = rr(i), q = cc(i); return q >= 3 && q <= 5 && (c === 0 ? r >= 7 : r <= 2); };
  const ownSide = (i, c) => (c === 0 ? rr(i) >= 5 : rr(i) <= 4);
  const at = (r, q) => (r < 0 || r >= H || q < 0 || q >= W) ? -1 : r * 9 + q;
  // 偽合法步（不檢查自己被將）
  function pseudo(b, c, out, capsOnly) {
    out = out || [];
    const push = (f, t) => { const x = b[t]; if (x && col(x) === c) return; if (capsOnly && !x) return; out.push(f * 128 + t); };
    for (let i = 0; i < N; i++) {
      const p = b[i]; if (!p || col(p) !== c) continue;
      const t = typ(p), r = rr(i), q = cc(i);
      if (t === K || t === A) {
        const ds = t === K ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [[1, 1], [1, -1], [-1, 1], [-1, -1]];
        for (const [dr, dq] of ds) { const j = at(r + dr, q + dq); if (j >= 0 && inPalace(j, c)) push(i, j); }
      } else if (t === E) {
        for (const [dr, dq] of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) { const j = at(r + dr, q + dq); if (j < 0 || !ownSide(j, c)) continue; if (b[at(r + dr / 2, q + dq / 2)]) continue; push(i, j); }
      } else if (t === HO) {
        for (const [dr, dq, lr, lq] of [[2, 1, 1, 0], [2, -1, 1, 0], [-2, 1, -1, 0], [-2, -1, -1, 0], [1, 2, 0, 1], [-1, 2, 0, 1], [1, -2, 0, -1], [-1, -2, 0, -1]]) {
          const j = at(r + dr, q + dq); if (j < 0 || b[at(r + lr, q + lq)]) continue; push(i, j);
        }
      } else if (t === R || t === C) {
        for (const [dr, dq] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          let y = r + dr, x = q + dq, jumped = false;
          while (y >= 0 && y < H && x >= 0 && x < W) {
            const j = y * 9 + x, v = b[j];
            if (t === R) { if (!v) { if (!capsOnly) out.push(i * 128 + j); } else { if (col(v) !== c) out.push(i * 128 + j); break; } }
            else if (!jumped) { if (!v) { if (!capsOnly) out.push(i * 128 + j); } else jumped = true; }
            else if (v) { if (col(v) !== c) out.push(i * 128 + j); break; }
            y += dr; x += dq;
          }
        }
      } else if (t === P) {
        const f = c === 0 ? -1 : 1, j = at(r + f, q); if (j >= 0) push(i, j);
        if (!ownSide(i, c)) { const l = at(r, q - 1), m = at(r, q + 1); if (l >= 0) push(i, l); if (m >= 0) push(i, m); }
      }
    }
    return out;
  }
  function kingAt(b, c) { for (let i = 0; i < N; i++) if (b[i] === c * 8 + K) return i; return -1; }
  // c 方的帥是否被攻擊（含兩帥照面）
  function attacked(b, c) {
    const k = kingAt(b, c); if (k < 0) return true;
    const o = 1 - c, r = rr(k), q = cc(k);
    // 車、炮、帥照面：四個方向
    for (const [dr, dq] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let y = r + dr, x = q + dq, n = 0;
      while (y >= 0 && y < H && x >= 0 && x < W) {
        const v = b[y * 9 + x];
        if (v) {
          if (n === 0) { if (col(v) === o && (typ(v) === R || (typ(v) === K && dq === 0))) return true; }
          else if (n === 1) { if (col(v) === o && typ(v) === C) return true; break; }
          n++;
        }
        y += dr; x += dq;
      }
    }
    // 馬（反向看馬腳）
    for (const [dr, dq, lr, lq] of [[2, 1, 1, 1], [2, -1, 1, -1], [-2, 1, -1, 1], [-2, -1, -1, -1], [1, 2, 1, 1], [-1, 2, -1, 1], [1, -2, 1, -1], [-1, -2, -1, -1]]) {
      const j = at(r + dr, q + dq); if (j < 0) continue; const v = b[j];
      if (v === o * 8 + HO && !b[at(r + lr, q + lq)]) return true;
    }
    // 兵
    const f = o === 0 ? 1 : -1; // 敵兵從哪邊來
    const pj = at(r + f, q); if (pj >= 0 && b[pj] === o * 8 + P) return true;
    for (const dq of [-1, 1]) { const j = at(r, q + dq); if (j >= 0 && b[j] === o * 8 + P && !ownSide(j, o)) return true; }
    return false;
  }
  function legalMoves(b, c) {
    const ms = pseudo(b, c), out = [];
    for (const m of ms) { const f = m >> 7, t = m & 127, cap = b[t]; b[t] = b[f]; b[f] = 0; if (!attacked(b, c)) out.push(m); b[f] = b[t]; b[t] = cap; }
    return out;
  }
  const seatOfColor = (S, c) => (S.side[0] === c ? 0 : 1);
  function legal(S, p) { if (S.over || S.turn !== p) return []; return legalMoves(S.board, S.side[p]).map(m => ({ from: m >> 7, to: m & 127 })); }
  function material(b, c) { let s = 0; for (let i = 0; i < N; i++) if (b[i] && col(b[i]) === c && typ(b[i]) !== K) s += VAL[typ(b[i])]; return s; }
  function act(S, p, m) {
    if (S.over || S.turn !== p) return { err: '還沒輪到你' };
    const c = S.side[p], b = S.board, f = m && m.from | 0, t = m && m.to | 0;
    if (!m || !legalMoves(b, c).includes(f * 128 + t)) return { err: '不能這樣走' };
    const x = b[t], pc = b[f]; let info = {};
    b[t] = pc; b[f] = 0;
    if (x) { S.captured[p].push(x); S.idle = 0; info.cap = x; } else S.idle++;
    S.moves++; S.toMove = 1 - c; S.turn = 1 - p;
    S.check = attacked(b, 1 - c);
    S.last = { by: p, from: f, to: t, cap: x || 0 };
    S.status[p] = (x ? `${NAME[c][typ(pc)]}吃${NAME[1 - c][typ(x)]}` : `${NAME[c][typ(pc)]}`) + (S.check ? '，將軍！' : '');
    S.status[1 - p] = null;
    info.check = S.check;
    S.ver++;
    const opp = legalMoves(b, 1 - c);
    if (!opp.length) { S.over = true; S.order = [p, 1 - p]; S.reason = S.check ? '將死！' : '對方沒棋可走（困斃）'; }
    else if (S.idle >= IDLE_MAX) {
      const m0 = material(b, S.side[0]), m1 = material(b, S.side[1]);
      S.over = true; S.order = m0 >= m1 ? [0, 1] : [1, 0]; S.reason = `${IDLE_MAX / 2} 回合沒有吃子，和棋（比剩下的子力排名）`; S.draw = true;
    }
    return { ok: true, info };
  }

  /* ---------- 電腦：alpha-beta ＋ 吃子延伸，依時間加深 ---------- */
  // 位置分（紅方視角，r 從紅方底線往上數）
  const PST = {};
  PST[P] = (r, q) => { const adv = 9 - r; if (adv < 5) return adv * 2; const mid = 4 - Math.abs(q - 4); return 20 + (adv - 5) * 12 + mid * 6 - (adv === 9 ? 15 : 0); };
  PST[HO] = (r, q) => { const mid = 4 - Math.abs(q - 4); const adv = 9 - r; return mid * 4 + Math.min(adv, 7) * 4 - (q === 0 || q === 8 ? 10 : 0); };
  PST[R] = (r, q) => { const adv = 9 - r; return (adv >= 5 ? 14 : 0) + (q === 3 || q === 5 ? 6 : 0) + (adv === 6 || adv === 7 ? 6 : 0); };
  PST[C] = (r, q) => { const mid = 4 - Math.abs(q - 4); return mid * 3 + (r === 7 ? 6 : 0) + (q === 4 ? 10 : 0); };
  PST[A] = (r, q) => (q === 4 ? 6 : 0);
  PST[E] = (r, q) => (q === 4 ? 6 : 0);
  PST[K] = (r, q) => (q === 4 ? 6 : -4) - (r < 9 ? 6 : 0);
  function pieceScore(p, i) { const t = typ(p), c = col(p); const r = c === 0 ? rr(i) : 9 - rr(i), q = c === 0 ? cc(i) : 8 - cc(i); return VAL[t] + PST[t](r, q); }
  function evaluate(b, c) { let s = 0; for (let i = 0; i < N; i++) { const p = b[i]; if (p) s += (col(p) === c ? 1 : -1) * pieceScore(p, i); } return s; }
  function order(b, ms) { return ms.map(m => { const t = b[m & 127]; return [m, t ? VAL[typ(t)] * 10 - VAL[typ(b[m >> 7])] / 10 : 0]; }).sort((x, y) => y[1] - x[1]).map(x => x[0]); }
  function makeSearch(deadline) {
    let nodes = 0, stop = false;
    function quiesce(b, c, a, be, d) {
      if ((++nodes & 1023) === 0 && Date.now() > deadline) stop = true;
      const stand = evaluate(b, c); if (stand >= be) return stand; if (stand > a) a = stand; if (d > 4) return stand;
      const ms = order(b, pseudo(b, c, [], true));
      for (const m of ms) {
        const f = m >> 7, t = m & 127, x = b[t]; if (typ(x) === K) return 20000;
        b[t] = b[f]; b[f] = 0;
        if (!attacked(b, c)) { const v = -quiesce(b, 1 - c, -be, -a, d + 1); if (v > a) a = v; }
        b[f] = b[t]; b[t] = x;
        if (a >= be || stop) break;
      }
      return a;
    }
    function ab(b, c, depth, a, be, ply) {
      if ((++nodes & 1023) === 0 && Date.now() > deadline) stop = true;
      if (depth <= 0) return quiesce(b, c, a, be, 0);
      const ms = order(b, legalMoves(b, c));
      if (!ms.length) return -20000 + ply;
      let best = -Infinity;
      for (const m of ms) {
        const f = m >> 7, t = m & 127, x = b[t];
        b[t] = b[f]; b[f] = 0;
        const v = -ab(b, 1 - c, depth - 1, -be, -a, ply + 1);
        b[f] = b[t]; b[t] = x;
        if (v > best) best = v; if (v > a) a = v;
        if (a >= be || stop) break;
      }
      return best;
    }
    return { ab, get stop() { return stop; } };
  }
  function aiChoose(S, p, diff) {
    diff = diff || 'normal';
    const c = S.side[p], b = S.board.slice();
    const ms = legalMoves(b, c); if (!ms.length) return null;
    const cfg = diff === 'easy' ? { max: 1, ms: 150, noise: 120 } : diff === 'hard' ? { max: 6, ms: 1400, noise: 4 } : { max: 3, ms: 500, noise: 25 };
    const deadline = Date.now() + cfg.ms;
    let bestM = ms[0], scored = order(b, ms).map(m => [m, 0]);
    for (let d = 1; d <= cfg.max; d++) {
      const s = makeSearch(deadline), res = [];
      for (const [m] of scored) {
        const f = m >> 7, t = m & 127, x = b[t];
        b[t] = b[f]; b[f] = 0;
        const v = -s.ab(b, 1 - c, d - 1, -Infinity, Infinity, 1);
        b[f] = b[t]; b[t] = x;
        if (s.stop) break;
        res.push([m, v]);
      }
      if (res.length === scored.length) { res.sort((x, y) => y[1] - x[1]); scored = res; }
      else break;
      if (Date.now() > deadline) break;
    }
    // 加一點變化，不要每次一樣
    let bv = -Infinity;
    for (const [m, v] of scored) { const vv = v + (Math.random() - 0.5) * 2 * cfg.noise; if (vv > bv) { bv = vv; bestM = m; } }
    return { from: bestM >> 7, to: bestM & 127 };
  }

  const API = { W, H, N, NAME, VAL, K, A, E, HO, R, C, P, IDLE_MAX, col, typ, newGame, legal, act, aiChoose, legalMoves, attacked, seatOfColor };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.Xiangqi = API;
})(this);
