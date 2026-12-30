/* 点の絵の部品（指示書 079 の校長室で作り、081 の音楽室・082 の職員室でも使う）
 *
 * - pen(g): 四角 R・多角形 P・だ円 O・線 Ln・床の影 Sh。位置は整数にそろえる
 * - hash(n): 決まった並びの「ばらつき」（毎回同じ絵になるように、乱数は使わない）
 * - keyboard(R, …): 白鍵と黒鍵（2つと3つの並び）
 * - guitar(pn, x, y, F): スタンドに立てたエレキギター（6本の弦、3つずつのペグ）
 * - bass(pn, x, y, F): スタンドに立てたエレキベース（長い首、4本の弦、片側に4つのペグ）
 * - layer(w, h): 動かない絵を一度だけ描いておく裏の紙
 * 画像ファイルは使わない。実在の会社のマークや名前は描かない。
 */
(function () {
  "use strict";
  // 小さな道具: 四角・多角形・だ円・線・床の影。点の絵なので、位置は整数にそろえる
  function pen(g) {
    const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    const P = (pts, c) => { g.fillStyle = c; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(Math.round(x), Math.round(y)) : g.moveTo(Math.round(x), Math.round(y)))); g.closePath(); g.fill(); };
    const O = (cx, cy, rx, ry, c) => { g.fillStyle = c; g.beginPath(); g.ellipse(Math.round(cx), Math.round(cy), Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, Math.PI * 2); g.fill(); };
    const Ln = (x1, y1, x2, y2, c, w = 1) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(Math.round(x1) + 0.5, Math.round(y1) + 0.5); g.lineTo(Math.round(x2) + 0.5, Math.round(y2) + 0.5); g.stroke(); };
    // 床に落ちる影。len が正なら左へ、負なら右へ伸びる（部屋ごとに、明かりの反対へ）
    const Sh = (x0, x1, len = 12, a = 0.32) => { g.globalAlpha = a; P([[x0, F0], [x1, F0], [x1 - len, F0 + 5], [x0 - len, F0 + 5]], "#000"); g.globalAlpha = 1; };
    let F0 = 0;
    return { R, P, O, Ln, Sh, floorAt: (f) => { F0 = f; } };
  }
  // 決まった並びの「ばらつき」（毎回同じ絵になるように、乱数は使わない）
  const hash = (n) => { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return (x >>> 0) / 4294967296; };
  const KEYS_BLACK = [1, 1, 0, 1, 1, 1, 0]; // 白鍵のあとに黒鍵があるか（ド・レのあとに2つ、ファ・ソ・ラのあとに3つ）
  function keyboard(R, x, y, n, kw, h, white, black, blackH) {
    R(x, y, n * kw, h, white);
    for (let k = 1; k < n; k++) R(x + k * kw, y, 1, h, "#9a968c");
    for (let k = 0; k < n - 1; k++) if (KEYS_BLACK[k % 7]) R(x + k * kw + kw - 1, y, 2, blackH, black);
  }

  const layer = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

  // スタンドのエレキギター（胴の2つのふくらみとくびれ・ピックガード・ピックアップ・つまみ・フレット・ヘッド・弦・A の字のスタンド）
  // y は首の付け根の高さ。脚の先は床 F
  const RED = { lo: "#8a2a24", mid: "#c0392b", hi: "#d65040" };
  function guitar(pn, gx, gy, F, C = RED, shadow = 10) {
    const { R, P, O, Ln, Sh } = pn;
    if (shadow !== null) Sh(gx - 12, gx + 12, shadow, 0.25); // null なら影は呼んだ側が別の紙に描く
    Ln(gx, gy + 74, gx - 10, F - 1, "#6a6a6a"); Ln(gx, gy + 74, gx + 10, F - 1, "#6a6a6a"); Ln(gx, gy + 74, gx, F - 6, "#555"); // スタンドの脚
    R(gx - 3, gy + 16, 6, 2, "#6a6a6a"); Ln(gx, gy + 18, gx, gy + 58, "#555");
    // 胴: 2つのふくらみとくびれ
    O(gx, gy + 66, 13, 11, C.lo); O(gx - 1, gy + 51, 10, 9, C.lo); O(gx + 2, gy + 58, 9, 6, C.lo);
    O(gx, gy + 66, 11, 9, C.mid); O(gx - 1, gy + 51, 8, 7, C.mid); O(gx + 2, gy + 58, 7, 5, C.mid);
    O(gx - 3, gy + 63, 5, 4, C.hi);
    P([[gx - 6, gy + 47], [gx + 4, gy + 46], [gx + 7, gy + 58], [gx + 4, gy + 70], [gx - 3, gy + 72], [gx - 6, gy + 62]], "#ece8dc"); // ピックガード
    R(gx - 3, gy + 50, 6, 2, "#2a2a2a"); R(gx - 3, gy + 57, 6, 2, "#2a2a2a"); R(gx - 3, gy + 67, 7, 2, "#8a8a8a"); // ピックアップと駒
    for (let k = 0; k < 3; k++) O(gx + 7 - k, gy + 63 + k * 3, 1.3, 1.3, "#e2b84a"); // つまみ
    R(gx - 1, gy + 2, 3, 46, "#7a4a22"); R(gx - 1, gy + 2, 1, 46, "#9a6232");
    for (let k = 0; k < 8; k++) R(gx - 1, gy + 6 + k * 5, 3, 1, "#c9c4b0"); // フレット
    P([[gx - 3, gy + 2], [gx + 3, gy + 2], [gx + 5, gy - 9], [gx - 2, gy - 11]], "#2a1a10"); // ヘッド
    for (let k = 0; k < 3; k++) { R(gx - 4, gy - 8 + k * 3, 2, 1, "#c9c4b0"); R(gx + 4, gy - 7 + k * 3, 2, 1, "#c9c4b0"); }
    for (let k = 0; k < 3; k++) Ln(gx - 1 + k, gy + 1, gx - 1 + k, gy + 67, "rgba(220,220,210,.55)"); // 弦
  }

  // スタンドのエレキベース。ギターより首が長く（フレットが多い）、胴は上の角が長く、ヘッドの片側に大きなペグが4つ、弦は4本
  const BLUE = { lo: "#1f4a8a", mid: "#2f6fd0", hi: "#5a8ee0", guard: "#1a1a1a" };
  function bass(pn, bx, by, F, C = BLUE, shadow = 10) {
    const { R, P, O, Ln, Sh } = pn;
    if (shadow !== null) Sh(bx - 13, bx + 13, shadow, 0.25);
    Ln(bx, by + 92, bx - 11, F - 1, "#6a6a6a"); Ln(bx, by + 92, bx + 11, F - 1, "#6a6a6a"); Ln(bx, by + 92, bx, F - 6, "#555"); // スタンドの脚
    R(bx - 3, by + 36, 6, 2, "#6a6a6a"); Ln(bx, by + 38, bx, by + 78, "#555");
    // 胴: 下が大きく、上の角（左）が長くのびる
    O(bx, by + 84, 14, 11, C.lo); O(bx + 1, by + 70, 10, 8, C.lo); P([[bx - 10, by + 74], [bx - 12, by + 58], [bx - 7, by + 56], [bx - 3, by + 68]], C.lo); P([[bx + 9, by + 72], [bx + 11, by + 63], [bx + 7, by + 62], [bx + 4, by + 70]], C.lo);
    O(bx, by + 84, 12, 9, C.mid); O(bx + 1, by + 70, 8, 6, C.mid); P([[bx - 9, by + 73], [bx - 11, by + 59], [bx - 8, by + 58], [bx - 4, by + 68]], C.mid); P([[bx + 8, by + 71], [bx + 10, by + 64], [bx + 7, by + 63], [bx + 4, by + 69]], C.mid);
    O(bx - 4, by + 81, 5, 4, C.hi);
    P([[bx - 7, by + 66], [bx + 5, by + 65], [bx + 8, by + 78], [bx + 3, by + 90], [bx - 5, by + 90], [bx - 8, by + 80]], C.guard); // ピックガード
    R(bx - 4, by + 73, 8, 3, "#3a3a3a"); R(bx - 4, by + 81, 8, 3, "#3a3a3a"); R(bx - 4, by + 89, 9, 2, "#9a9a9a"); // ピックアップ2つと駒
    for (let k = 0; k < 2; k++) O(bx + 8 - k, by + 84 + k * 4, 1.4, 1.4, "#d0ccc0"); // つまみ
    // 首（長い）とフレット
    R(bx - 2, by - 4, 4, 70, "#7a4a22"); R(bx - 2, by - 4, 1, 70, "#9a6232");
    for (let k = 0; k < 13; k++) R(bx - 2, by + k * 5, 4, 1, "#c9c4b0");
    for (const k of [2, 4, 6, 8]) O(bx, by + k * 5 + 2, 0.7, 0.7, "#e8e4d8"); // ポジションの印
    // ヘッド: 片側に大きなペグが4つ並ぶ
    P([[bx - 2, by - 4], [bx + 2, by - 4], [bx + 3, by - 24], [bx - 1, by - 27], [bx - 3, by - 22]], "#2a1a10");
    for (let k = 0; k < 4; k++) { R(bx - 7, by - 23 + k * 5, 4, 2, "#c9c4b0"); O(bx - 8, by - 22 + k * 5, 1.6, 1.6, "#c9c4b0"); }
    // 4本の弦（駒の上で広がる）
    for (let k = 0; k < 4; k++) Ln(bx - 1.5 + k, by - 4, bx - 3 + k * 2, by + 89, "rgba(225,225,215,.6)");
  }

  window.Pixel = { pen, hash, KEYS_BLACK, keyboard, layer, guitar, bass };
})();
