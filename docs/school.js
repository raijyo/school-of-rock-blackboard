/* 音楽の学校 — ドット絵の廊下と教室
 *
 * 廊下: 床を短く押すとそこへ、押し続けると指のほうへ歩く（離すと止まる）。横になぞると景色が動く。
 *       ドアか下の校内案内図をタップすると、歩いて（遠ければ走って）行って中へ入る
 * 教室: アーティストたちが学生服で座っている。入るとみんながこちらを見て、席に着くと黒板の方を向く。
 *       そのまま黒板に近づいて、黒板の画面（年表）へ切り替わる
 *
 * 絵はすべてプログラムで描いたドット絵（外部の画像は使わない）。アーティストの顔は写真を 8×8 に縮めて使う。
 * 低い解像度（縦 180 ドット）で描いて、CSS で拡大している。
 */
(() => {
  "use strict";

  const VH = 180; // 仮想画面の高さ（ドット）
  const WALL_BASE = 96; // 壁と床の境目
  const FLOOR_FAR = 100; // 歩ける範囲（奥）
  const FLOOR_NEAR = 172; // 歩ける範囲（手前）
  const DOOR_GAP = 84;
  const DOOR_W = 30;
  const DOOR_H = 50;
  const SPEED = 70; // ドット/秒

  const C = {
    wall: "#e8dcc0", wallShade: "#d6c7a5", wainscot: "#8a6440", wainscotDark: "#6b4a2b",
    ceiling: "#cfc2a3", light: "#fff6d8", floor: "#b5844f", floorLine: "#9c6f40", floorLight: "#c4955f",
    door: "#7a5230", doorDark: "#5a3a20", doorFrame: "#4a321c", plate: "#f4f1e6", knob: "#e2b84a",
    sky: "#8fd0f0", skyLight: "#bfe6f8", cloud: "#ffffff", frame: "#f4f1e6",
    board: "#2b5a40", boardDark: "#1f4430", chalk: "#f4f1e6",
    uniform: "#1d2030", uniformLight: "#2c3048", button: "#e8c04a", pants: "#191b27", shoe: "#5a3a20",
    skin: "#f2c9a0", skinShade: "#d9a87c", hair: "#2a1d14", playerHair: "#7a4a22",
    desk: "#c9975a", deskDark: "#9c6f40", chair: "#7a5230", locker: "#7d8fa3", lockerDark: "#5e6f82",
    guitar: "#c0392b", guitarLight: "#e0604a", guitarDark: "#7d2219", neck: "#6b4a2b", headstock: "#2a1d14",
    black: "#000000", outline: "#14110d", eyeWhite: "#ffffff", cheek: "#e8a08a", hairLight: "#5a4030",
    coat: "#5b4a3a", coatLight: "#76624f", shirt: "#e8e4d8",
  };

  let canvas, ctx, overlay, root, scale = 4, VW = 320;
  let data = null, faces = null, faceImgs = [];
  let scene = null; // "corridor" | "classroom"
  let raf = 0, last = 0, onEnterRoom = null, onPickArtist = null;
  const keysHeld = new Set();

  // ---------------------------------------------------------------- 準備
  function setup() {
    if (canvas) return;
    root = document.getElementById("school");
    canvas = document.getElementById("school-canvas");
    overlay = document.getElementById("school-overlay");
    ctx = canvas.getContext("2d");
    canvas.addEventListener("pointerdown", onTap);
    // 廊下の操作（押し続けて歩く・横になぞって見渡す・タップで歩く）は #school 全体で受ける。
    // 名札（HTML のボタン）の上から始めたなぞりも拾うため
    root.addEventListener("pointerdown", gestureDown);
    root.addEventListener("pointermove", gestureMove);
    root.addEventListener("pointerup", gestureUp);
    root.addEventListener("pointercancel", gestureUp);
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", (e) => { if (!root.hidden) keysHeld.add(e.key); });
    window.addEventListener("keyup", (e) => keysHeld.delete(e.key));
    resize();
  }

  function resize() {
    if (!canvas) return;
    const w = root.clientWidth || window.innerWidth;
    const h = root.clientHeight || window.innerHeight;
    let vh = VH;
    if (scene === "classroom") {
      // 教室は全体が画面に収まるように。縦長の画面では 3 列にする
      layoutRoom(w < h);
      scale = Math.max(1, Math.min(w / ROOM_W, (h - 44) / roomH()));
      vh = Math.ceil(h / scale);
    } else if (scene === "staff") {
      staffLayout(w < h);
      scale = Math.max(1, Math.min(w / staff.W, (h - 44) / staffH()));
      vh = Math.ceil(h / scale);
    } else {
      // 廊下は半ドットを画面の整数個の画素で描く（ドットの大きさがそろい、にじまない）。余った下の部分は床が続く
      const dpr = window.devicePixelRatio || 1;
      K = Math.max(1, Math.floor((h * dpr) / (VH * U)));
      scale = (U * K) / dpr;
      vh = Math.max(VH, Math.ceil(h / scale));
      VW = Math.ceil(w / scale);
      H2 = vh * U;
      canvas.width = VW * U * K;
      canvas.height = H2 * K;
      canvas.style.width = `${canvas.width / dpr}px`;
      canvas.style.height = `${canvas.height / dpr}px`;
      ctx.imageSmoothingEnabled = false;
      return;
    }
    VW = Math.ceil(w / scale);
    canvas.width = VW;
    canvas.height = vh;
    canvas.style.width = `${VW * scale}px`;
    canvas.style.height = `${vh * scale}px`;
    ctx.imageSmoothingEnabled = false;
    if (scene === "classroom") {
      room.ox = Math.round((VW - ROOM_W) / 2);
      room.oy = Math.max(0, Math.round((vh - 44 / scale - roomH()) / 2));
      placeSeatNames();
    }
    if (scene === "staff") {
      staff.ox = Math.round((VW - staff.W) / 2);
      staff.oy = Math.max(0, Math.round((vh - 44 / scale - staffH()) / 2));
      placeStaffLabels();
    }
  }

  // 写真のシートのアドレス。app.js が faces.json から作った版番号を付ける（古いシートを使わないように）
  const sheetUrl = (i) => `img/faces-${i}.jpg${faces && faces.v ? `?v=${faces.v}` : ""}`;
  function loadFaces(f) {
    faces = f;
    if (!f) return;
    faceImgs = [];
    for (let i = 0; i < f.sheets; i++) {
      const img = new Image();
      img.src = sheetUrl(i);
      faceImgs.push(img);
    }
  }

  // 画面のドット座標 → 仮想ドット座標
  function toVirtual(ev) {
    const r = canvas.getBoundingClientRect();
    return { x: (ev.clientX - r.left) / scale, y: (ev.clientY - r.top) / scale };
  }

  const px = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); };

  // ---------------------------------------------------------------- 人（ドット絵）
  // ギター（赤いボディに茶色のネック）。front: 抱えている（体の前で斜め）、back: 背負っている
  function drawGuitar(top, how) {
    if (how === "front") {
      // ネック（左上へ斜め）とヘッド
      for (let i = 0; i < 6; i++) px(-i, top + 10 - i, 1, 1, C.neck);
      px(-7, top + 3, 2, 2, C.headstock);
      // ボディ（くびれのある形）
      px(1, top + 10, 4, 1, C.outline);
      px(0, top + 11, 6, 2, C.guitar);
      px(1, top + 13, 4, 1, C.guitarDark);
      px(-1, top + 14, 8, 3, C.guitar);
      px(0, top + 17, 6, 1, C.guitarDark);
      px(0, top + 11, 1, 1, C.guitarLight);
      px(-1, top + 14, 1, 2, C.guitarLight);
      px(2, top + 14, 2, 1, C.black); // サウンドホール
      px(1, top + 16, 4, 1, C.headstock); // ブリッジ
      // 手（ネックを握る手と、弦をはじく手）
      px(-3, top + 7, 2, 2, C.skin);
      px(4, top + 13, 2, 2, C.skin);
    } else {
      // 背負っている。how: "up"（後ろ姿。体の上に全部見える）| "left" | "right"（横向き。背中側に見える）
      const b = top + 8; // 胴の上
      if (how === "up") slungGuitar(px, 6, b + 9, -9, b - 6, 0.5);
      else { const fl = how === "left" ? -1 : 1; slungGuitar(px, -fl * 6, b + 8, -fl * 8.5, b - 13, 0.5); }
    }
  }

  // 背負ったギター1本。(bx, by) はボディの下のふくらみの中心、(tx, ty) はヘッドの先。
  // ボディ・ネック・ヘッドを同じ1本の線の上に並べて描く（体に隠れても、見えている部分が1本につながって見える）。
  // fill(x, y, w, h, c) で塗る。z は大きさ（半ドットの絵は 1、ドットの絵は 0.5）
  function slungGuitar(fill, bx, by, tx, ty, z) {
    const dx = tx - bx, dy = ty - by, L = Math.hypot(dx, dy) || 1;
    const ux = dx / L, uy = dy / L; // ネックの向き
    const S = L / z; // 大きさ 1 のときの長さ
    const at = (s) => [bx + ux * s * z, by + uy * s * z];
    const disc = (s, r, c) => {
      const [cx, cy] = at(s), rr = r * z;
      for (let yy = Math.floor(cy - rr); yy <= Math.ceil(cy + rr); yy++) {
        const h = rr * rr - (yy + 0.5 - cy) * (yy + 0.5 - cy);
        if (h <= 0) continue;
        const w = Math.sqrt(h), x0 = Math.round(cx - w), x1 = Math.round(cx + w);
        if (x1 > x0) fill(x0, yy, x1 - x0, 1, c);
      }
    };
    const bar = (s0, s1, hw, c) => {
      const d = Math.max(1, Math.round(hw * 2 * z));
      const n = Math.max(1, Math.ceil((s1 - s0) * z * 1.6));
      for (let i = 0; i <= n; i++) { const [cx, cy] = at(s0 + ((s1 - s0) * i) / n); fill(Math.round(cx - d / 2), Math.round(cy - d / 2), d, d, c); }
    };
    const head0 = S - 5;
    // ふち（黒）→ 中身の順に塗る
    bar(9, head0, 2.5, C.outline); bar(head0, S, 3, C.outline);
    disc(0, 7, C.outline); disc(9, 5.5, C.outline);
    bar(9, head0, 1.5, C.neck); bar(head0, S, 2, C.headstock);
    disc(0, 6, C.guitar); disc(9, 4.5, C.guitar);
    // 光（左上）、ピックガード、ブリッジ、ヘッドの糸巻き
    const [hx, hy] = at(2.5);
    fill(Math.round(hx - 4 * z), Math.round(hy - 3 * z), Math.max(1, Math.round(2 * z)), Math.max(1, Math.round(3 * z)), C.guitarLight);
    disc(4, 1.6, C.guitarDark);
    const [bx2, by2] = at(-2.5), nx = -uy, ny = ux;
    for (let k = -2; k <= 2; k++) fill(Math.round(bx2 + nx * k * z), Math.round(by2 + ny * k * z), Math.max(1, Math.round(z * 1.5)), Math.max(1, Math.round(z * 1.5)), C.headstock);
    for (const s of [head0 + 1.2, head0 + 3.6]) {
      const [px2, py2] = at(s);
      for (const side of [-1, 1]) fill(Math.round(px2 + nx * side * 3.1 * z), Math.round(py2 + ny * side * 3.6 * z), Math.max(1, Math.round(z * 1.5)), Math.max(1, Math.round(z * 1.5)), C.chalk);
    }
  }

  // (x, y) は足元。dir: "down" | "up" | "left" | "right"。face: {sheet, i} があれば写真の顔
  // coat: 先生の上着の色。arm: "up" なら右手を上げてチョークで書いている
  function drawPerson(x, y, o) {
    const { dir = "down", step = 0, seated = false, face = null, player = false, s = 1, coat = null, arm = null } = o;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    if (s !== 1) ctx.scale(s, s);
    const hair = player ? C.playerHair : o.hair || C.hair;
    const cloth = coat || C.uniform, clothLight = coat ? C.coatLight : C.uniformLight;
    // 影
    if (!seated) { ctx.fillStyle = "rgba(0,0,0,.22)"; ctx.fillRect(-6, -1, 12, 2); }
    // 足
    if (!seated) {
      const a = step % 2 === 0 ? 0 : 1;
      const side = dir === "left" || dir === "right";
      px(-4, -7 + (side ? a : 0), 3, 6, C.pants);
      px(1, -7 + (side ? 1 - a : 0), 3, 6, C.pants);
      px(-4, -1, 3, 1, C.shoe);
      px(1, -1, 3, 1, C.shoe);
      if (!side && a) px(-4, -7, 3, 1, cloth);
    }
    const top = seated ? -15 : -22;
    // ギターを背負っている（横向きは体の後ろ。後ろ姿は胴を描いたあとに重ねる）
    if (player && (dir === "left" || dir === "right")) drawGuitar(top, dir);
    // 胴（ふちを暗く、右側に影）
    px(-6, top + 8, 12, 10, C.outline);
    px(-5, top + 8, 10, 9, cloth);
    px(2, top + 9, 3, 8, C.outline + "55");
    px(-5, top + 8, 10, 1, clothLight); // 詰め襟・肩
    if (coat && dir === "down") { px(-1, top + 9, 2, 5, C.shirt); px(0, top + 10, 1, 3, "#a03a2a"); } // シャツとネクタイ
    if (!coat && dir === "down") { px(0, top + 10, 1, 1, C.button); px(0, top + 13, 1, 1, C.button); px(0, top + 16, 1, 1, C.button); }
    if (dir === "left") px(-2, top + 11, 1, 1, C.button);
    if (dir === "right") px(1, top + 11, 1, 1, C.button);
    if (player && dir === "up") drawGuitar(top, "up");
    // 腕
    px(-7, top + 9, 2, 6, cloth);
    px(-7, top + 15, 2, 1, C.skin);
    if (arm === "up") {
      // 右手を上げて黒板に書く（チョークを持っている）
      px(5, top + 1, 2, 9, cloth);
      px(5, top, 2, 1, C.skin);
      px(6, top - 1, 1, 1, C.chalk);
    } else {
      px(5, top + 9, 2, 6, cloth);
      px(5, top + 15, 2, 1, C.skin);
    }
    if (player && dir === "down") drawGuitar(top, "front");
    // 頭（8×8。写真の顔は 12×12 で大きく）
    const big = !!(face && dir !== "up");
    const hs = big ? 12 : 8;
    const hx = -hs / 2, hy = top + 8 - hs;
    if (dir === "up") {
      px(hx - 1, hy - 1, 10, 9, C.outline);
      px(hx, hy, 8, 8, hair);
      px(hx + 1, hy + 1, 3, 1, C.hairLight);
      px(hx + 1, hy + 7, 6, 1, C.skinShade); // うなじ
    } else if (face && faceImgs[face.sheet] && faceImgs[face.sheet].complete) {
      const { tile, cols } = faces;
      px(hx - 1, hy - 1, hs + 2, hs + 2, C.outline);
      ctx.drawImage(faceImgs[face.sheet], (face.i % cols) * tile, Math.floor(face.i / cols) * tile, tile, tile, hx, hy, hs, hs);
    } else {
      px(hx - 1, hy - 1, 10, 10, C.outline);
      px(hx, hy, 8, 8, C.skin);
      px(hx, hy, 8, 3, hair);
      px(hx + 1, hy, 3, 1, C.hairLight);
      if (dir === "left") { px(hx + 5, hy, 3, 6, hair); px(hx + 1, hy + 4, 1, 2, C.black); px(hx + 2, hy + 6, 1, 1, C.cheek); }
      else if (dir === "right") { px(hx, hy, 3, 6, hair); px(hx + 6, hy + 4, 1, 2, C.black); px(hx + 5, hy + 6, 1, 1, C.cheek); }
      else {
        px(hx, hy, 1, 6, hair); px(hx + 7, hy, 1, 6, hair); px(hx + 3, hy + 3, 1, 1, hair); // 前髪
        px(hx + 2, hy + 4, 1, 2, C.black); px(hx + 5, hy + 4, 1, 2, C.black); // 目
        px(hx + 1, hy + 6, 1, 1, C.cheek); px(hx + 6, hy + 6, 1, 1, C.cheek); // ほお
        px(hx + 3, hy + 7, 2, 1, C.skinShade); // 口
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- 廊下
  const corridor = {
    me: { x: 60, y: 140, tx: 60, ty: 140, dir: "down", step: 0, stepT: 0, s: 1, a: 1 },
    camX: 0,
    target: null, // 入ろうとしているドア
    entering: 0, // 入っていくアニメーション 0→1
    openDoor: -1,
    freeCam: false, // なぞって景色を動かしたあと（自分が歩き出すまでカメラを追わせない）
    here: -1, // 案内図で「いまここ」にしている教室
  };
  // 押している指（マウス）の様子。mode: "tap"（まだ決まっていない）| "hold"（押し続けて歩く）| "pan"（なぞって見渡す）
  const gesture = { id: null, mode: null, t0: 0, x0: 0, y0: 0, x: 0, y: 0, cam0: 0, onPlate: false, panned: 0 };
  const HOLD_MS = 250; // これより長く押すと「押し続けて歩く」
  const PAN_PX = 12; // これより横に動かすと「なぞって見渡す」
  const RUN_FROM = 110; // これより遠いドアへは走る（ドット）
  const RUN_TIME = 2.1; // 遠いドアへは、この秒数で着く速さで走る

  function doorX(i) { return 70 + slotOfRoom(i) * DOOR_GAP; }
  function worldW() { return 70 + (slotCount() - 1) * DOOR_GAP + 90; }

  function showCorridor(d, f, fromRoom, enter) {
    data = d;
    onEnterRoom = enter;
    setup();
    if (f && f !== faces) loadFaces(f);
    root.hidden = false;
    scene = "corridor";
    root.dataset.scene = scene;
    resize();
    const i = Math.max(0, data.rooms.findIndex((r) => r.id === fromRoom));
    const spFrom = SPECIAL_DOORS.find((q) => q.id === fromRoom);
    const fx = spFrom ? specialX(spFrom) : doorX(i);
    // 教室から戻ってきたら、そのドアの前に立つ
    corridor.me = { x: fx, y: FLOOR_FAR + 14, tx: fx, ty: FLOOR_FAR + 14, dir: "down", step: 0, stepT: 0, s: 1, a: 1 };
    if (!fromRoom) { corridor.me.x = corridor.me.tx = doorX(0) - 30; corridor.me.y = corridor.me.ty = 150; }
    buildCorridorLabels();
    corridor.me.y = corridor.me.ty = Math.min(corridor.me.y, floorNear()); // 案内図に隠れないところに立つ
    corridor.target = null;
    corridor.entering = 0;
    corridor.openDoor = -1;
    corridor.freeCam = false;
    corridor.here = -1;
    corridor.spots = null;
    corridor.ajar = [];
    corridor.npcs = makeNPCs();
    gesture.id = null;
    corridor.camX = clampCam(corridor.me.x - VW / 2);
    buildCorridorLabels();
    start();
  }

  function clampCam(x) { return Math.max(0, Math.min(x, worldW() - VW)); }

  function buildCorridorLabels() {
    overlay.replaceChildren();
    data.rooms.forEach((r, i) => {
      const el = document.createElement("button");
      el.className = "plate-label" + (r.count < 12 ? " closed" : "");
      el.dataset.i = i;
      el.innerHTML = `<b></b><small></small>`;
      el.querySelector("b").textContent = r.name;
      el.querySelector("small").textContent = r.count < 12 ? "準備中" : `${r.count}組`;
      // 押した指は #school が受け持つ（なぞりを拾うため）ので、軽く押して離したら gestureUp からも呼ぶ
      el._act = () => goToDoor(i);
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (performance.now() - gesture.panned < 400) return; // なぞって見渡した直後は、誤って教室に入らない
        actOnce(el);
      });
      overlay.append(el);
    });
    for (const sp of SPECIAL_DOORS) {
      const el = document.createElement("button");
      el.className = "plate-label special";
      el.dataset.special = sp.id;
      el.innerHTML = `<b></b><small></small>`;
      el.querySelector("b").textContent = sp.name;
      el.querySelector("small").textContent = sp.sub;
      el._act = () => goToSpecial(sp);
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (performance.now() - gesture.panned < 400) return;
        actOnce(el);
      });
      overlay.append(el);
    }
    // 校内案内図: 全部の教室を一度に見せ、タップでその教室へ（遠ければ走って）行く
    const map = document.createElement("nav");
    map.className = "school-map";
    map.setAttribute("aria-label", "校内案内図");
    data.rooms.forEach((r, i) => {
      const b = document.createElement("button");
      const closed = r.count < 12;
      b.className = "map-room" + (closed ? " closed" : "");
      b.dataset.i = i;
      b.disabled = closed;
      // 「・」のあとで改行できるようにする（スマホの狭い幅で「フォーク・／カントリー」のように折り返す）
      const nm = document.createElement("span");
      b.append(nm);
      const parts = r.name.split("・");
      parts.forEach((part, k) => {
        const w = document.createElement("span");
        // 短いまとまりは途中で折り返さない（長い1語だけは狭い画面で途中でも折り返す）
        if (part.length <= 5) w.className = "w";
        w.textContent = part + (k < parts.length - 1 ? "・" : "");
        nm.append(w);
        if (k < parts.length - 1) nm.append(document.createElement("wbr"));
      });
      if (closed) {
        const sm = document.createElement("small");
        sm.textContent = "準備中";
        b.append(sm);
      }
      b.setAttribute("aria-label", closed ? `${r.name}（準備中）` : `${r.name}の教室へ`);
      b.addEventListener("click", (ev) => { ev.stopPropagation(); goToDoor(i); });
      map.append(b);
    });
    for (const sp of SPECIAL_DOORS) {
      const b = document.createElement("button");
      b.className = "map-room special";
      b.dataset.special = sp.id;
      const nm = document.createElement("span");
      nm.textContent = sp.name;
      b.append(nm);
      b.setAttribute("aria-label", `${sp.name}へ`);
      b.addEventListener("click", (ev) => { ev.stopPropagation(); goToSpecial(sp); });
      map.append(b);
    }
    overlay.append(map);
    // 掲示板の貼り紙（graph.json のアルバムから。押すとその人の黒板へ）
    const note = pickNotice();
    if (note) {
      const nb = document.createElement("button");
      nb.className = "notice-board";
      nb.dataset.id = note.n.id;
      const nm = data.edition === "jp" ? note.n.ja || note.n.name : note.n.name;
      const parts = [["small", `今年で${note.age}年`], ["b", `『${note.a.t}』`], ["span", `${nm}・${note.a.y}年`]];
      for (const [tag, text] of parts) { const e = document.createElement(tag); e.textContent = text; nb.append(e); }
      nb.setAttribute("aria-label", `掲示板: 今年で${note.age}年『${note.a.t}』（${nm}、${note.a.y}年）。押すとこの人の黒板へ`);
      nb._act = () => {
        if (corridor.entering || scene !== "corridor") return;
        stop();
        root.hidden = true;
        if (onEnterRoom) onEnterRoom(note.n.rooms[0], note.n.id);
      };
      nb.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (performance.now() - gesture.panned < 400) return;
        actOnce(nb);
      });
      overlay.append(nb);
    }
    const sign = document.createElement("div");
    sign.className = "school-sign" + (data.edition === "jp" ? " jp" : "");
    sign.textContent = data.edition === "jp" ? "日本の学校" : "世界の学校";
    overlay.append(sign);
    const hint = document.createElement("div");
    hint.className = "school-hint";
    hint.textContent = "床を押すと歩き、横になぞると先を見渡せます";
    overlay.append(hint);
  }

  // 名札・掲示板のボタンは、click と指の「軽く押して離す」の両方から呼ばれることがあるので、1回だけ動かす
  function actOnce(el) {
    const now = performance.now();
    if (now - (el._done || 0) < 600) return;
    el._done = now;
    el._act();
  }

  // 特別教室のドアへ歩いて入る
  function goToSpecial(sp) {
    if (corridor.entering) return;
    const me = corridor.me;
    corridor.target = sp;
    corridor.freeCam = false;
    gesture.mode = gesture.mode === "hold" ? null : gesture.mode;
    me.tx = specialX(sp);
    me.ty = FLOOR_FAR + 4;
    const dist = Math.hypot(me.tx - me.x, me.ty - me.y);
    me.speed = dist > RUN_FROM ? Math.max(SPEED, dist / RUN_TIME) : SPEED;
  }
  function goToDoor(i) {
    if (data.rooms[i].count < 12 || corridor.entering) return;
    const me = corridor.me;
    corridor.target = i;
    corridor.freeCam = false;
    gesture.mode = gesture.mode === "hold" ? null : gesture.mode;
    me.tx = doorX(i);
    me.ty = FLOOR_FAR + 4;
    // 遠い教室へは走る（いちばん遠い教室でも RUN_TIME 秒ほどで着く）
    const dist = Math.hypot(me.tx - me.x, me.ty - me.y);
    me.speed = dist > RUN_FROM ? Math.max(SPEED, dist / RUN_TIME) : SPEED;
  }

  function corridorTap(p) {
    if (corridor.entering) return;
    const wx = p.x + corridor.camX;
    // 触ると反応するもの（反応しながら、いつもどおりそこへ歩く）
    const sp = spotAt(wx, p.y);
    if (sp) { touchSpot(sp); return walkTo(wx, p.y); }
    // ドアをタップ
    for (let i = 0; i < data.rooms.length; i++) {
      const dx = doorX(i);
      if (wx > dx - DOOR_W / 2 - 4 && wx < dx + DOOR_W / 2 + 4 && p.y > WALL_BASE - DOOR_H - 14 && p.y < WALL_BASE + 6) {
        return goToDoor(i);
      }
    }
    for (const sp of SPECIAL_DOORS) {
      const dx = specialX(sp);
      if (wx > dx - DOOR_W / 2 - 4 && wx < dx + DOOR_W / 2 + 4 && p.y > WALL_BASE - DOOR_H - 14 && p.y < WALL_BASE + 6) return goToSpecial(sp);
    }
    // 床をタップ
    walkTo(wx, p.y);
  }

  function walkTo(wx, y) {
    corridor.target = null;
    corridor.freeCam = false;
    corridor.me.speed = SPEED;
    corridor.me.tx = Math.max(16, Math.min(worldW() - 16, wx));
    corridor.me.ty = Math.max(FLOOR_FAR, Math.min(floorNear(), y));
  }

  // 歩ける手前の端。校内案内図に隠れるところへは行かない
  function floorNear() {
    const map = overlay && overlay.querySelector(".school-map");
    if (!map) return FLOOR_NEAR;
    const top = (map.getBoundingClientRect().top - canvas.getBoundingClientRect().top) / scale - 2;
    return Math.max(FLOOR_FAR + 20, Math.min(FLOOR_NEAR, top));
  }

  // 廊下の指（マウス）の操作。短く押すとそこへ歩く、押し続けると指のほうへ歩き続けて離すと止まる、
  // 横になぞると景色が動く（自分は動かない）
  function gestureDown(ev) {
    if (scene !== "corridor" || gesture.id != null || corridor.entering) return;
    if (ev.button > 0) return;
    // 案内図やボタンの上では何もしない（それぞれのボタンが受ける）
    if (ev.target.closest && ev.target.closest(".school-map, .chip, .school-back, .school-skip")) return;
    gesture.id = ev.pointerId;
    gesture.mode = "tap";
    gesture.t0 = performance.now();
    gesture.x0 = gesture.x = ev.clientX;
    gesture.y0 = gesture.y = ev.clientY;
    gesture.cam0 = corridor.camX;
    gesture.plate = (ev.target.closest && ev.target.closest(".plate-label, .notice-board")) || null;
    gesture.onPlate = !!gesture.plate;
    try { root.setPointerCapture(ev.pointerId); } catch (e) { /* 取れなくてもよい */ }
  }

  function gestureMove(ev) {
    if (ev.pointerId !== gesture.id) return;
    gesture.x = ev.clientX;
    gesture.y = ev.clientY;
    const dx = gesture.x - gesture.x0, dy = gesture.y - gesture.y0;
    if (gesture.mode === "tap" && Math.abs(dx) > PAN_PX && Math.abs(dx) > Math.abs(dy)) gesture.mode = "pan";
    if (gesture.mode === "pan") {
      corridor.freeCam = true;
      corridor.camX = clampCam(gesture.cam0 - dx / scale);
      gesture.panned = performance.now();
    }
  }

  function gestureUp(ev) {
    if (ev.pointerId !== gesture.id) return;
    const mode = gesture.mode;
    gesture.id = null;
    gesture.mode = null;
    if (scene !== "corridor") return;
    if (mode === "hold") {
      // 離すと止まる。名札の上で離しても、その教室には入らない
      gesture.panned = performance.now();
      corridor.me.tx = corridor.me.x;
      corridor.me.ty = corridor.me.y;
    } else if (mode === "tap" && ev.type === "pointerup") {
      if (gesture.plate) { if (gesture.plate._act) actOnce(gesture.plate); }
      else corridorTap(toVirtual(ev));
    }
  }

  // 押し続けている間は、指のほうへ歩き続ける（毎フレーム行き先を指の位置にする）
  function updateHold() {
    if (gesture.id == null || corridor.entering) return;
    if (gesture.mode === "tap" && performance.now() - gesture.t0 > HOLD_MS) gesture.mode = "hold";
    if (gesture.mode !== "hold") return;
    const p = toVirtual({ clientX: gesture.x, clientY: gesture.y });
    walkTo(p.x + corridor.camX, p.y);
  }

  function walk(me, dt) {
    const dx = me.tx - me.x;
    const dy = me.ty - me.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.8) { me.x = me.tx; me.y = me.ty; me.step = 0; return true; }
    const v = Math.min(dist, (me.speed || SPEED) * dt);
    me.x += (dx / dist) * v;
    me.y += (dy / dist) * v;
    me.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
    me.stepT += dt;
    if (me.stepT > ((me.speed || SPEED) > SPEED * 1.5 ? 0.07 : 0.14)) { me.stepT = 0; me.step++; } // 走るときは足を速く
    return false;
  }

  function updateCorridor(dt) {
    const me = corridor.me;
    // キーボードでも歩ける
    const k = (a, b) => keysHeld.has(a) || keysHeld.has(b);
    updateHold();
    if (!corridor.entering && (k("ArrowLeft", "a") || k("ArrowRight", "d") || k("ArrowUp", "w") || k("ArrowDown", "s"))) {
      corridor.target = null;
      corridor.freeCam = false;
      me.speed = SPEED;
      me.tx = me.x + (k("ArrowRight", "d") ? 20 : k("ArrowLeft", "a") ? -20 : 0);
      me.ty = Math.max(FLOOR_FAR, Math.min(floorNear(), me.y + (k("ArrowDown", "s") ? 20 : k("ArrowUp", "w") ? -20 : 0)));
      me.tx = Math.max(16, Math.min(worldW() - 16, me.tx));
    }
    updateNPCs(dt);
    for (const s of hotspots()) if (s.t >= 0) s.t += dt;
    if (corridor.entering) {
      corridor.entering += dt / 0.9;
      me.y -= dt * 18;
      me.a = Math.max(0, 1 - corridor.entering * 1.4);
      if (corridor.entering >= 1) {
        corridor.entering = 0;
        if (typeof corridor.target === "object") {
          // 特別教室（職員室など）は、画面のアドレスを変えて開く（戻るボタンで戻れるように）
          const sp = corridor.target;
          stop();
          root.hidden = true;
          if (handlers.special) handlers.special(sp.id);
          return;
        }
        const room = data.rooms[corridor.target].id;
        showClassroom(room);
      }
    } else {
      const arrived = walk(me, dt);
      if (arrived && corridor.target != null && Math.abs(me.x - targetX(corridor.target)) < 1) {
        me.dir = "up";
        corridor.openDoor = typeof corridor.target === "object" ? -1 : corridor.target;
        corridor.entering = 0.001;
      } else if (arrived && keysHeld.has("Enter")) {
        const i = data.rooms.findIndex((r, j) => Math.abs(doorX(j) - me.x) < DOOR_W);
        if (i >= 0) goToDoor(i);
      }
    }
    // カメラ（なぞって見渡している間と、そのあと自分が歩き出すまでは追わない）
    if (!corridor.freeCam) {
      const want = clampCam(me.x - VW / 2);
      // 走っているときは遅れないよう速めに追う
      corridor.camX += (want - corridor.camX) * Math.min(1, dt * ((me.speed || SPEED) > SPEED * 1.5 ? 9 : 5));
    }
  }

  // ---------------------------------------------------------------- 廊下の絵（半ドット）
  // 廊下は「半ドット」（1ドットの半分）の細かさで描く。座標の計算はこれまでどおりドットで行い、絵だけを2倍細かくする。
  // 動かない絵（壁・床・ドア・置き物）は教室の並びと時間帯が変わったときだけ別の板に描いておき、毎回はそれを写して、
  // 動くもの（人・光・音符・触ったものの動き）だけを上に描く。最後に整数倍で拡大するので、ドットの大きさがそろい、にじまない
  const U = 2; // 1ドット = 2半ドット
  let K = 1; // 半ドット1つが画面の何画素か（整数）
  let H2 = VH * U; // 画面の高さ（半ドット）
  let stat = null; // { cv, key } 動かない絵
  let fb = null, fctx = null; // 画面1枚分の下書き（半ドット）
  let mid = null, mctx = null; // 触れるものと人の板（夕方と夜に暗くするため）
  const reduceMotion = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // 決まった並びの乱数（毎回同じ木目・傷・ステッカーになるように）
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const R = (g, x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };

  // 日本時間の時と月（Date を偽の時刻にした確認でも同じように動く）
  function jst() {
    const d = new Date();
    try {
      const p = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", month: "numeric", hourCycle: "h23" }).formatToParts(d);
      const v = (k) => +p.find((x) => x.type === k).value;
      return { hour: v("hour") % 24, month: v("month") };
    } catch (e) {
      const t = new Date(d.getTime() + 9 * 3600e3);
      return { hour: t.getUTCHours(), month: t.getUTCMonth() + 1 };
    }
  }
  const partOfDay = (h) => (h >= 5 && h < 10 ? "morning" : h >= 10 && h < 16 ? "day" : h >= 16 && h < 19 ? "evening" : "night");
  // 時間帯ごとの空と、床に落ちる光の色
  const SKY = {
    morning: { bands: ["#f3b7a0", "#f8d2b4", "#fbe6c8", "#d7ecf4"], sun: "#ffe7a0", hill: "#8fa7a0", far: "#b6c3c8", pool: "rgba(255,214,150,.20)", dark: 0, lamp: 0.12 },
    day: { bands: ["#5aa9e6", "#73bbec", "#8fd0f0", "#bfe6f8"], sun: "#fff7d0", hill: "#6f9a6a", far: "#9bb8c8", pool: "rgba(255,255,236,.16)", dark: 0, lamp: 0.08 },
    evening: { bands: ["#4a3f7a", "#a05a78", "#e6845c", "#f6b56a"], sun: "#ffd27a", hill: "#4a3a4e", far: "#7a5a6a", pool: "rgba(255,160,90,.22)", dark: 0.12, lamp: 0.35 },
    night: { bands: ["#0b1230", "#121c44", "#1b2a58", "#26386a"], sun: "#f2eed0", hill: "#0e1424", far: "#1a2238", pool: "rgba(150,180,255,.10)", dark: 0.45, lamp: 0.9 },
  };

  // 特別教室（職員室・音楽室など）のドアは、ここに { id, at: "start" | "middle" | "end" } を足すと、
  // 教室のドアと同じ間隔で廊下に並ぶ。職員室は廊下のいちばん奥（指示書 014）
  const SPECIAL_DOORS = [{ id: "staff", at: "end", name: "職員室", sub: "先生たち" }];
  function slotOfSpecial(sp) {
    const st = SPECIAL_DOORS.filter((q) => q.at === "start"), mid = SPECIAL_DOORS.filter((q) => q.at === "middle"), end = SPECIAL_DOORS.filter((q) => q.at === "end");
    if (sp.at === "start") return st.indexOf(sp);
    if (sp.at === "middle") return st.length + Math.ceil(data.rooms.length / 2) + mid.indexOf(sp);
    return st.length + mid.length + data.rooms.length + end.indexOf(sp);
  }
  function specialX(sp) { return 70 + slotOfSpecial(sp) * DOOR_GAP; }
  const targetX = (t) => (typeof t === "object" && t ? specialX(t) : doorX(t));
  // 廊下に並ぶドアの順番（教室のドアの番号 i → 並びの何番目か）
  function slotOfRoom(i) {
    const n = data.rooms.length, half = Math.ceil(n / 2);
    const before = SPECIAL_DOORS.filter((s) => s.at === "start").length + (i >= half ? SPECIAL_DOORS.filter((s) => s.at === "middle").length : 0);
    return before + i;
  }
  const slotCount = () => data.rooms.length + SPECIAL_DOORS.length;

  // ---- 教室ごとのドアと置き物
  // leaf: 戸の色、glow: 窓からもれる光の色、art(g, x0, y0): 戸の絵、props(g, x0, y0): まわりの置き物（どちらも半ドット）
  const DW = DOOR_W * U, DH = DOOR_H * U;
  function panelDoor(g, x0, y0, c, dark, light) {
    R(g, x0, y0, DW, DH, c);
    R(g, x0 + 2, y0 + 2, DW - 4, 2, light);
    R(g, x0, y0, 2, DH, dark);
    R(g, x0 + DW - 3, y0, 3, DH, dark);
    R(g, x0 + 8, y0 + 54, DW - 16, 36, dark);
    R(g, x0 + 10, y0 + 56, DW - 20, 32, c);
    R(g, x0 + 10, y0 + 56, DW - 20, 1, light);
  }
  function knob(g, x, y, c = "#e2b84a") { R(g, x, y, 5, 4, "#5a4020"); R(g, x, y, 4, 3, c); R(g, x + 1, y, 1, 1, "#fff3c0"); }
  function amp(g, x, y, w, h) {
    R(g, x, y, w, h, "#1b1b1f"); R(g, x + 2, y + 2, w - 4, h - 4, "#2c2c33");
    for (let yy = y + 4; yy < y + h - 4; yy += 2) R(g, x + 3, yy, w - 6, 1, "#3d3d46");
    R(g, x + 2, y + 2, w - 4, 1, "#55555f"); R(g, x + w - 6, y + h - 5, 3, 2, "#c9c9c9");
  }
  const DOORS = {
    rock: {
      glow: "#ff5a3a",
      art(g, x0, y0) {
        panelDoor(g, x0, y0, "#26232a", "#151318", "#3c3842");
        const r = rng(11);
        const cols = ["#e8443a", "#f3d86b", "#4aa8e8", "#f4f1e6", "#9be564", "#f39ac2"];
        for (let k = 0; k < 16; k++) {
          const sx = x0 + 4 + Math.floor(r() * (DW - 14)), sy = y0 + 48 + Math.floor(r() * 46), c = cols[k % cols.length];
          if (k % 3 === 0) { R(g, sx + 2, sy, 2, 6, c); R(g, sx, sy + 2, 6, 2, c); } // 星
          else if (k % 3 === 1) { R(g, sx, sy, 8, 4, c); R(g, sx + 1, sy + 1, 6, 1, "#00000040"); }
          else { R(g, sx, sy, 5, 5, c); R(g, sx + 1, sy + 1, 3, 3, "#ffffff55"); }
        }
      },
      props(g, x0, y0) {
        const fx = x0 - 30, base = y0 + DH;
        amp(g, fx, base - 26, 24, 26); amp(g, fx + 1, base - 46, 22, 20); amp(g, fx + 3, base - 60, 18, 14);
        R(g, fx + 6, base - 58, 10, 2, "#e8443a");
        // ケーブル
        for (let k = 0; k < 10; k++) R(g, x0 + DW + 4 + Math.round(Math.sin(k) * 3), base - 2 - k, 2, 1, "#111");
        R(g, x0 + DW + 2, base - 3, 14, 3, "#111"); R(g, x0 + DW + 4, base - 4, 10, 1, "#333");
      },
    },
    blues: {
      glow: "#4a7cff",
      art(g, x0, y0) {
        R(g, x0, y0, DW, DH, "#6a4a2e");
        for (let x = x0; x < x0 + DW; x += 10) { R(g, x, y0, 1, DH, "#4a321e"); R(g, x + 1, y0, 1, DH, "#7d5a3a"); }
        const r = rng(23);
        for (let k = 0; k < 14; k++) R(g, x0 + Math.floor(r() * DW), y0 + 48 + Math.floor(r() * 50), 1, 3 + Math.floor(r() * 6), "#3e2a18");
        R(g, x0 + 4, y0 + 40, DW - 8, 3, "#3e2a18"); R(g, x0 + 4, y0 + 80, DW - 8, 3, "#3e2a18");
      },
      props(g, x0, y0) {
        // 天井からつるした青い裸電球（ドアの左。光は動く絵で描く）
        const bx = x0 - 12;
        R(g, bx, 20, 1, 78, "#222");
        R(g, bx - 2, 98, 5, 3, "#444");
        // 木の箱といす
        const base = y0 + DH;
        R(g, x0 - 26, base - 16, 18, 16, "#8a6a3a"); R(g, x0 - 26, base - 16, 18, 2, "#a8844c");
        R(g, x0 - 26, base - 9, 18, 1, "#5a4020"); R(g, x0 - 20, base - 13, 6, 2, "#c0c0c0"); // ハーモニカ
        R(g, x0 + DW + 6, base - 14, 12, 3, "#5a3a20"); R(g, x0 + DW + 7, base - 11, 2, 11, "#5a3a20"); R(g, x0 + DW + 15, base - 11, 2, 11, "#5a3a20");
      },
    },
    jazz: {
      glow: "#ffb34a",
      art(g, x0, y0) {
        panelDoor(g, x0, y0, "#5a1a1e", "#3a0c10", "#7a2a2e");
        R(g, x0 + 4, y0 + DH - 12, DW - 8, 10, "#c9a24a"); R(g, x0 + 4, y0 + DH - 12, DW - 8, 1, "#f0d48a");
      },
      props(g, x0, y0) {
        // 壁に映るトランペットの影
        const sx = x0 + DW + 6, sy = y0 + 30;
        g.fillStyle = "rgba(30,10,10,.35)";
        g.fillRect(sx, sy + 6, 14, 3); g.fillRect(sx + 14, sy + 2, 4, 11); g.fillRect(sx + 18, sy, 3, 15);
        g.fillRect(sx + 4, sy + 3, 2, 3); g.fillRect(sx + 7, sy + 3, 2, 3); g.fillRect(sx + 10, sy + 3, 2, 3);
        // 赤いカーテンの端（ドアの横）
        R(g, x0 - 12, y0 - 8, 9, DH + 8, "#9a1e26");
        for (let y = y0 - 8; y < y0 + DH; y += 4) R(g, x0 - 9, y, 2, 3, "#6e1018");
        R(g, x0 - 12, y0 - 10, 12, 3, "#c9a24a");
      },
      curtain: true,
    },
    soul: {
      glow: "#e04ad0",
      art(g, x0, y0) {
        panelDoor(g, x0, y0, "#4a2266", "#2e1244", "#6a3a8a");
        R(g, x0 + 2, y0 + 2, DW - 4, 1, "#e6c35a"); R(g, x0 + 2, y0 + DH - 3, DW - 4, 1, "#e6c35a");
      },
      props(g, x0, y0) {
        // ミラーボール（光の粒は動く絵で）
        const bx = x0 + DW / 2, by = 22;
        R(g, bx, 20, 1, 6, "#222");
        R(g, bx - 6, by + 4, 13, 12, "#9aa4ae"); R(g, bx - 4, by + 2, 9, 16, "#9aa4ae");
        for (let y = 0; y < 14; y += 3) for (let x = -5; x < 7; x += 3) R(g, bx + x, by + 3 + y, 2, 2, (x + y) % 2 ? "#e8eef4" : "#6a7480");
      },
      ball: true,
    },
    hiphop: {
      glow: "#9be564",
      art(g, x0, y0) {
        R(g, x0, y0, DW, DH, "#7d838a");
        for (let y = y0 + 2; y < y0 + DH; y += 5) { R(g, x0, y, DW, 1, "#5a5f66"); R(g, x0, y + 1, DW, 1, "#a2a8ae"); }
        R(g, x0 + DW / 2 - 6, y0 + DH - 8, 12, 4, "#3a3d42");
      },
      props(g, x0, y0) {
        // 壁の自作グラフィティ（文字ではない、ふくらんだ形と矢印）
        const gx = x0 - 34, gy = y0 + 26;
        const blob = (x, y, w, h, c, o) => { R(g, x - 1, y - 1, w + 2, h + 2, o); R(g, x, y, w, h, c); R(g, x + 1, y + 1, w - 2, 2, "#ffffff66"); };
        blob(gx, gy, 10, 14, "#f3d86b", "#1a1a1a"); blob(gx + 9, gy + 4, 9, 12, "#4ae0c8", "#1a1a1a"); blob(gx + 17, gy - 2, 10, 16, "#f05a8a", "#1a1a1a");
        R(g, gx + 2, gy + 20, 22, 2, "#4ae0c8"); R(g, gx + 22, gy + 18, 2, 6, "#4ae0c8"); R(g, gx + 24, gy + 19, 2, 4, "#4ae0c8");
        for (let k = 0; k < 6; k++) R(g, gx + 4 + k * 4, gy - 6 - (k % 2) * 2, 1, 1, "#f05a8a");
        // ターンテーブル
        const base = y0 + DH, tx = x0 + DW + 4;
        R(g, tx, base - 22, 20, 22, "#2a2a2e"); R(g, tx + 2, base - 20, 2, 18, "#3a3a40"); R(g, tx + 16, base - 20, 2, 18, "#3a3a40");
        R(g, tx - 2, base - 28, 24, 6, "#3a3a40"); R(g, tx + 2, base - 27, 12, 4, "#111"); R(g, tx + 7, base - 26, 2, 2, "#e8443a");
        R(g, tx + 17, base - 28, 1, 4, "#c0c0c0");
      },
    },
    pop: {
      glow: "#ff7ac0",
      art(g, x0, y0) {
        panelDoor(g, x0, y0, "#f07aaa", "#c4507e", "#ffb0d0");
        R(g, x0 + 22, y0 + 64, 6, 5, "#fff0f6"); R(g, x0 + 32, y0 + 64, 6, 5, "#fff0f6"); R(g, x0 + 23, y0 + 69, 14, 4, "#fff0f6"); R(g, x0 + 26, y0 + 73, 8, 3, "#fff0f6");
      },
      props() {},
      bulbs: true,
    },
    electronic: {
      glow: "#3ae8ff",
      art(g, x0, y0) {
        R(g, x0, y0, DW, DH, "#14203a"); R(g, x0 + 2, y0 + 2, DW - 4, 1, "#2a3a5e");
        const tr = [[6, 50, 20, 0], [26, 50, 0, 20], [26, 70, 22, 0], [10, 84, 30, 0], [40, 60, 0, 24], [14, 60, 0, 24]];
        for (const [x, y, w, h] of tr) R(g, x0 + x, y0 + y, Math.max(1, w), Math.max(1, h), "#2ab8d8");
        for (const [x, y] of [[26, 50], [26, 70], [48, 70], [40, 84], [14, 60]]) R(g, x0 + x - 1, y0 + y - 1, 3, 3, "#7af0ff");
      },
      props(g, x0, y0) {
        const base = y0 + DH;
        // 壁をはうケーブルと、つまみの付いた箱
        for (let x = x0 + DW + 2; x < x0 + DW + 24; x++) R(g, x, base - 30 + Math.round(Math.sin(x / 3) * 2), 1, 1, "#111");
        R(g, x0 + DW + 4, base - 18, 22, 18, "#1e2430"); R(g, x0 + DW + 4, base - 18, 22, 2, "#3a4458");
        for (let k = 0; k < 4; k++) R(g, x0 + DW + 7 + k * 5, base - 12, 3, 3, "#0c0f14");
        R(g, x0 - 22, base - 6, 18, 6, "#1e2430"); R(g, x0 - 22, base - 6, 18, 1, "#3a4458");
        for (const [cx, h] of [[x0 - 20, 22], [x0 - 15, 28], [x0 - 9, 18]]) { R(g, cx, base - 6 - h, 2, h, "#111"); R(g, cx - 1, base - 8 - h, 4, 3, "#2a3a5e"); }
      },
      knobs: true,
    },
    folk: {
      glow: "#ffd47a",
      art(g, x0, y0) {
        R(g, x0, y0, DW, DH, "#c89a5e");
        for (let x = x0; x < x0 + DW; x += 12) R(g, x, y0, 1, DH, "#9c7240");
        R(g, x0, y0 + 48, DW, 4, "#8a6438"); R(g, x0, y0 + DH - 6, DW, 4, "#8a6438");
        for (let k = 0; k < 40; k++) R(g, x0 + 4 + k * 1.3, y0 + 52 + k * 1.05, 2, 2, "#8a6438");
      },
      props(g, x0, y0) {
        const base = y0 + DH;
        // 干し草
        R(g, x0 - 30, base - 18, 26, 18, "#d9b24a"); R(g, x0 - 30, base - 18, 26, 2, "#f0cf6a");
        const r = rng(37);
        for (let k = 0; k < 26; k++) R(g, x0 - 30 + Math.floor(r() * 26), base - 18 + Math.floor(r() * 18), 1, 2 + Math.floor(r() * 3), "#a8862e");
        R(g, x0 - 30, base - 10, 26, 1, "#8a6a20");
        // 立てかけたアコースティックギター
        const gx = x0 + DW + 8;
        R(g, gx + 4, base - 48, 3, 24, "#6b4a2b"); R(g, gx + 3, base - 52, 5, 5, "#3a2614");
        R(g, gx, base - 24, 11, 10, "#d8a050"); R(g, gx - 1, base - 15, 13, 13, "#d8a050"); R(g, gx + 3, base - 18, 5, 4, "#3a2614");
        R(g, gx, base - 24, 1, 20, "#f0c070"); R(g, gx + 4, base - 6, 3, 1, "#3a2614");
      },
    },
    reggae: {
      glow: "#6ae06a",
      art(g, x0, y0) {
        R(g, x0, y0, DW, 34, "#2e8a3e"); R(g, x0, y0 + 34, DW, 33, "#e8c83a"); R(g, x0, y0 + 67, DW, 33, "#c8382e");
        R(g, x0, y0, 2, DH, "#00000040"); R(g, x0 + DW - 3, y0, 3, DH, "#00000040");
      },
      props(g, x0, y0) {
        const base = y0 + DH;
        // 積み上げたスピーカー
        for (let k = 0; k < 3; k++) {
          const sy = base - 20 * (k + 1), sx = x0 - 30;
          R(g, sx, sy, 24, 20, "#1c1c1c"); R(g, sx + 2, sy + 2, 20, 16, "#2a2a2a");
          R(g, sx + 6, sy + 4, 12, 12, "#111"); R(g, sx + 9, sy + 7, 6, 6, "#3a3a3a"); R(g, sx + 11, sy + 9, 2, 2, "#666");
        }
        // ヤシの鉢
        const px0 = x0 + DW + 6;
        R(g, px0 + 2, base - 12, 14, 12, "#b8643a"); R(g, px0 + 2, base - 12, 14, 2, "#d8845a");
        R(g, px0 + 8, base - 34, 3, 22, "#8a6a3a");
        for (let k = -3; k <= 3; k++) { R(g, px0 + 9 + k * 4, base - 38 + Math.abs(k) * 2, 5, 2, "#3a9a4a"); R(g, px0 + 9 + k * 4, base - 36 + Math.abs(k) * 2 + 1, 4, 1, "#2a7a38"); }
      },
    },
    classical: {
      glow: "#fff0c8",
      art(g, x0, y0) {
        const half = DW / 2;
        for (const lx of [x0, x0 + half]) {
          R(g, lx, y0 - 6, half, DH + 6, "#4a2414");
          R(g, lx + 3, y0 + 46, half - 6, 22, "#3a1a0c"); R(g, lx + 4, y0 + 47, half - 8, 20, "#5a2e1a");
          R(g, lx + 3, y0 + 72, half - 6, 22, "#3a1a0c"); R(g, lx + 4, y0 + 73, half - 8, 20, "#5a2e1a");
          R(g, lx + 4, y0 + 47, half - 8, 1, "#7a4a2a"); R(g, lx + 4, y0 + 73, half - 8, 1, "#7a4a2a");
        }
        R(g, x0 + half - 1, y0 - 6, 2, DH + 6, "#2a1208");
        R(g, x0 + half - 6, y0 + 58, 3, 10, "#e2b84a"); R(g, x0 + half + 3, y0 + 58, 3, 10, "#e2b84a");
      },
      props(g, x0, y0) {
        // アーチ形の重い枠
        R(g, x0 - 6, y0 - 14, DW + 12, 8, "#2e1a10"); R(g, x0 - 2, y0 - 18, DW + 4, 4, "#2e1a10");
        R(g, x0 + DW / 2 - 4, y0 - 22, 8, 4, "#c9a24a");
        // 譜面台
        const base = y0 + DH, sx = x0 - 26;
        R(g, sx + 9, base - 34, 2, 34, "#2a2a2a"); R(g, sx + 3, base - 2, 14, 2, "#2a2a2a");
        R(g, sx, base - 46, 20, 13, "#2a2a2a"); R(g, sx + 2, base - 44, 16, 9, "#f4f1e6");
        for (let k = 0; k < 4; k++) R(g, sx + 3, base - 43 + k * 2, 14, 1, "#9a9a9a");
      },
      double: true,
    },
  };
  const FALLBACK_DOOR = { glow: "#fff0c8", art(g, x0, y0) { panelDoor(g, x0, y0, "#7a5230", "#5a3a20", "#8e6640"); }, props() {} };

  // ---- 触ると反応するもの（ドットの座標。hit は触れる範囲、kind で動きを変える）
  function hotspots() {
    if (corridor.spots && corridor.spots.n === data.rooms.length) return corridor.spots.list;
    const d = (i) => doorX(Math.min(i, data.rooms.length - 1));
    const gap = (i) => (d(i) + d(i + 1)) / 2;
    const list = [
      { kind: "locker", x: 21, hit: [9, 54, 25, 44], label: data.edition === "jp" ? "下駄箱" : "ロッカー" },
      { kind: "board", x: gap(0), hit: [gap(0) - 19, 18, 38, 30], label: "掲示板" },
      { kind: "cowbell", x: d(1) + 22, hit: [d(1) + 19.5, 55, 9, 17], label: "非常ベル" },
      { kind: "clock", x: d(2), hit: [d(2) - 8, 12, 16, 16], label: "時計" },
      { kind: "trophy", x: d(5) - 28, hit: [d(5) - 35, 50, 13, 46], label: "トロフィー棚" },
      { kind: "pick", x: d(5) + 16, hit: [d(5) + 9, 110, 15, 16], label: "ピック" },
      { kind: "plant", x: d(3) - 22, hit: [d(3) - 28, 62, 9, 34], label: "鉢植え" },
      { kind: "vending", x: gap(7) - 4, hit: [gap(7) - 14, 58, 20, 38], label: "自動販売機" },
      { kind: "metronome", x: d(9) - 23, hit: [d(9) - 31, 58, 11, 38], label: "メトロノーム" },
    ];
    for (const s of list) s.t = -10; // 触ってからの秒数（-10 は触っていない）
    corridor.spots = { n: data.rooms.length, list };
    return list;
  }
  function spotAt(wx, y) {
    return hotspots().find((s) => wx >= s.hit[0] && wx <= s.hit[0] + s.hit[2] && y >= s.hit[1] && y <= s.hit[1] + s.hit[3]);
  }
  function touchSpot(s) {
    if (s.kind === "pick" && s.gone) return;
    s.t = 0;
    s.n = (s.n || 0) + 1;
    if (s.kind === "locker") {
      // 楽譜がなだれ落ちる
      const r = rng(s.n * 97);
      s.papers = Array.from({ length: 14 }, () => ({ x: s.x * U + (r() - 0.5) * 20, y: 130 + r() * 30, vx: (r() - 0.3) * 60, vy: -30 - r() * 40, rot: r() > 0.5 }));
    }
  }

  // ---- ほかの生徒
  function makeNPCs() {
    const W = worldW();
    return [
      { x: 140, y: FLOOR_FAR + 30, from: 110, to: Math.min(W - 40, 420), speed: 22, hair: "#1a1a1a", skin: "#f2c9a0", dir: "right", step: 0, stepT: 0, carry: null, walk: true },
      { x: 380, y: FLOOR_FAR + 8, from: 380, to: 380, hair: "#c9a25a", skin: "#e8b890", dir: "right", step: 0, stepT: 0, chat: 1 },
      { x: 400, y: FLOOR_FAR + 8, from: 400, to: 400, hair: "#4a2e1a", skin: "#f2c9a0", dir: "left", step: 0, stepT: 0, chat: 2 },
      { x: 620, y: FLOOR_FAR + 18, from: 520, to: Math.min(W - 40, 860), speed: 16, hair: "#7a4a22", skin: "#d9a07a", dir: "left", step: 0, stepT: 0, carry: "case", walk: true },
      { x: 250, y: FLOOR_FAR + 44, from: 200, to: 330, speed: 14, hair: "#2a1d14", skin: "#f2c9a0", dir: "right", step: 0, stepT: 0, carry: "keys", walk: true },
    ];
  }
  function updateNPCs(dt) {
    const me = corridor.me;
    for (const n of corridor.npcs) {
      const near = Math.abs(me.x - n.x) < 36 && Math.abs(me.y - n.y) < 40;
      n.look = near;
      if (near) {
        // こちらを見る（止まって、自分のほうを向く）
        n.dir = Math.abs(me.x - n.x) < 8 ? (me.y > n.y ? "down" : "up") : me.x > n.x ? "right" : "left";
        n.step = 0;
        continue;
      }
      if (n.chat) { n.dir = n.chat === 1 ? "right" : "left"; continue; }
      if (!n.walk) continue;
      const goal = n.dir === "right" ? n.to : n.from;
      const dx = goal - n.x;
      if (Math.abs(dx) < 1) { n.dir = n.dir === "right" ? "left" : "right"; n.pause = 1.2; }
      if (n.pause > 0) { n.pause -= dt; n.step = 0; continue; }
      n.x += Math.sign(dx) * Math.min(Math.abs(dx), n.speed * dt);
      n.stepT += dt;
      if (n.stepT > 0.18) { n.stepT = 0; n.step = (n.step + 1) % 4; }
    }
  }

  // ---- 人（半ドット）。(x, y) は足元（半ドット）。frame: 0〜3 の歩くコマ
  function drawHD(g, x, y, o) {
    const { dir = "down", frame = 0, moving = false, guitar = false, hair = "#2a1d14", skin = C.skin, carry = null, alpha = 1 } = o;
    x = Math.round(x); y = Math.round(y);
    const out = "#14110d", cloth = C.uniform, clothL = C.uniformLight, clothD = "#121420", pants = C.pants;
    const f = moving ? frame % 4 : 0;
    const bob = moving && (f === 1 || f === 3) ? -1 : 0;
    const side = dir === "left" || dir === "right";
    const fl = dir === "left" ? -1 : 1; // 横向きの向き
    g.globalAlpha = alpha;
    // 影
    R(g, x - 10, y - 2, 20, 3, "rgba(0,0,0,.25)");
    // 足（4コマ: 前後に開く → そろう → 反対に開く → そろう）
    if (side) {
      const sp = f === 0 ? 4 : f === 2 ? -4 : 0;
      for (const [dx, c] of [[-sp, "#0f1018"], [sp, pants]]) {
        R(g, x - 3 + dx * fl, y - 15 + bob, 6, 13, c);
        R(g, x - 3 + dx * fl + (fl > 0 ? 0 : -2), y - 3, 8, 3, C.shoe);
      }
    } else {
      const lift = f === 0 ? 2 : f === 2 ? -2 : 0;
      R(g, x - 7, y - 15 + bob, 6, 13 - Math.max(0, lift), pants);
      R(g, x + 1, y - 15 + bob, 6, 13 - Math.max(0, -lift), "#14151f");
      R(g, x - 8, y - 3 - Math.max(0, lift), 7, 3, C.shoe);
      R(g, x + 1, y - 3 - Math.max(0, -lift), 7, 3, C.shoe);
      R(g, x - 8, y - 3 - Math.max(0, lift), 7, 1, "#7a5a3a");
    }
    const top = y - 50 + bob; // 頭のてっぺん
    const by = top + 16; // 胴の上
    // 背中のギター。前向きと横向きは胴より先に描いて体の後ろに見せる（ボディとネックは1本の線の上）。
    // 前向き: ボディが左の腰からのぞき、ネックとヘッドが右肩の上へ。横向き: 背中に沿って立つ
    if (guitar && dir === "down") slungGuitar((a, b, w, h, c) => R(g, a, b, w, h, c), x - 12, by + 19, x + 20, by - 13, 1);
    if (guitar && side) slungGuitar((a, b, w, h, c) => R(g, a, b, w, h, c), x - fl * 12, by + 16, x - fl * 17, by - 24, 1);
    // 胴（詰め襟）
    R(g, x - 10, by, 20, 20, out);
    R(g, x - 9, by + 1, 18, 18, cloth);
    R(g, x + 3, by + 2, 6, 17, clothD);
    R(g, x - 9, by + 1, 18, 2, clothL);
    if (dir === "down") {
      R(g, x - 3, by, 6, 3, clothL);
      for (let k = 0; k < 3; k++) R(g, x - 1, by + 5 + k * 5, 2, 2, C.button);
    } else if (dir === "up") {
      R(g, x, by + 3, 1, 15, clothD);
    } else {
      R(g, x + fl * 5, by + 6, 2, 2, C.button);
    }
    // 後ろ姿: 背中の上にギター全体が見える（右の腰にボディ、左肩の上へネック）
    if (guitar && dir === "up") {
      slungGuitar((a, b, w, h, c) => R(g, a, b, w, h, c), x + 12, by + 19, x - 20, by - 13, 1);
    }
    // 腕（横向きは前後に振る）
    const swing = moving && side ? (f === 0 ? 3 : f === 2 ? -3 : 0) : 0;
    if (side) {
      R(g, x - 2 + swing * fl, by + 3, 5, 14, out); R(g, x - 1 + swing * fl, by + 3, 3, 13, clothL);
      R(g, x - 1 + swing * fl, by + 16, 3, 3, skin);
    } else {
      const sw = moving ? (f === 0 ? 1 : f === 2 ? -1 : 0) : 0;
      R(g, x - 13, by + 2 + sw, 4, 15, out); R(g, x - 12, by + 2 + sw, 3, 14, cloth); R(g, x - 12, by + 16 + sw, 3, 3, skin);
      R(g, x + 9, by + 2 - sw, 4, 15, out); R(g, x + 9, by + 2 - sw, 3, 14, clothD); R(g, x + 9, by + 16 - sw, 3, 3, skin);
    }
    // 前向きは、ギターと同じ向きのストラップを胸にかける（右肩から左の腰へ）
    if (guitar && dir === "down") {
      for (let k = 0; k < 17; k++) R(g, x + 7 - k, by + 1 + k, 1, 1, "#4a3220");
    }
    // 持ち物
    if (carry === "case") {
      // 楽器のケースを手で下げて持つ（取っ手が手につながる）
      const hx2 = side ? x + 0.5 + swing * fl : x + 10.5, hy2 = by + 19 + (side ? 0 : -(moving ? (f === 0 ? 1 : f === 2 ? -1 : 0) : 0));
      R(g, hx2 - 2, hy2 - 1, 4, 3, out); R(g, hx2 - 1, hy2 - 1, 2, 2, "#1a1a1a"); // 取っ手
      R(g, hx2 - 4, hy2 + 2, 8, 7, out); R(g, hx2 - 3, hy2 + 3, 6, 6, "#3a2a1a");
      R(g, hx2 - 5, hy2 + 8, 10, 7, out); R(g, hx2 - 4, hy2 + 8, 8, 6, "#3a2a1a");
      R(g, hx2 - 2, hy2 + 4, 1, 9, "#5a4430");
    }
    if (carry === "keys") { R(g, x - 18, by + 9, 36, 7, out); R(g, x - 17, by + 10, 34, 5, "#f4f1e6"); for (let k = 0; k < 8; k++) R(g, x - 15 + k * 4, by + 10, 2, 3, "#1a1a1a"); }
    // 頭（16×16）
    const hx = x - 8;
    R(g, hx - 1, top - 1, 18, 18, out);
    if (dir === "up") {
      R(g, hx, top, 16, 16, hair); R(g, hx + 2, top + 2, 6, 2, "#ffffff22"); R(g, hx + 2, top + 14, 12, 2, C.skinShade);
    } else if (side) {
      R(g, hx, top, 16, 16, skin);
      R(g, hx, top, 16, 6, hair);
      if (fl > 0) { R(g, hx, top, 7, 14, hair); R(g, hx + 11, top + 8, 2, 3, "#1a1a1a"); R(g, hx + 15, top + 10, 2, 2, C.skinShade); R(g, hx + 10, top + 12, 2, 1, C.cheek); }
      else { R(g, hx + 9, top, 7, 14, hair); R(g, hx + 3, top + 8, 2, 3, "#1a1a1a"); R(g, hx - 1, top + 10, 2, 2, C.skinShade); R(g, hx + 4, top + 12, 2, 1, C.cheek); }
      R(g, hx + 3, top + 1, 5, 1, "#ffffff30");
    } else {
      R(g, hx, top, 16, 16, skin);
      R(g, hx, top, 16, 5, hair); R(g, hx, top, 2, 12, hair); R(g, hx + 14, top, 2, 12, hair); R(g, hx + 5, top + 4, 3, 2, hair);
      R(g, hx + 3, top + 1, 5, 1, "#ffffff30");
      R(g, hx + 4, top + 8, 2, 3, "#1a1a1a"); R(g, hx + 10, top + 8, 2, 3, "#1a1a1a");
      R(g, hx + 4, top + 8, 1, 1, "#ffffff"); R(g, hx + 10, top + 8, 1, 1, "#ffffff");
      R(g, hx + 2, top + 12, 2, 1, C.cheek); R(g, hx + 12, top + 12, 2, 1, C.cheek);
      R(g, hx + 6, top + 13, 4, 1, C.skinShade);
    }
    g.globalAlpha = 1;
  }

  // ---- 動かない絵を描く
  function buildStatic(key, part, month) {
    const jp = data.edition === "jp";
    const W = (worldW() + 8) * U;
    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = H2;
    const g = cv.getContext("2d");
    const sky = SKY[part];
    const P = jp
      ? { wall: "#eef0e2", wallD: "#dfe3cf", wain: "#7f9a78", wainD: "#5d7757", wainL: "#9ab492", floor: "#c39a63", floorD: "#a87f4b", floorL: "#d6af78" }
      : { wall: "#e8dcc0", wallD: "#d8caa8", wain: "#8a6440", wainD: "#6b4a2b", wainL: "#a47a52", floor: "#b5844f", floorD: "#9c6f40", floorL: "#c99762" };
    const WB = WALL_BASE * U, TOP = 20; // 壁と床の境目、天井の下端
    // 天井（梁と蛍光灯）
    R(g, 0, 0, W, TOP, "#cfc2a3"); R(g, 0, TOP - 2, W, 2, "#b5a888");
    for (let x = 0; x < W; x += 96) { R(g, x, 0, 4, TOP, "#bcae8e"); R(g, x + 1, 0, 1, TOP, "#ddd2b6"); }
    const lamps = [];
    for (let x = 40; x < W; x += 128) { lamps.push(x); R(g, x, 6, 48, 6, "#9a9a9a"); R(g, x + 2, 7, 44, 4, "#fff8de"); R(g, x + 2, 7, 44, 1, "#ffffff"); }
    // 壁
    R(g, 0, TOP, W, WB - TOP, P.wall);
    R(g, 0, TOP, W, 4, P.wallD);
    const r = rng(jp ? 5 : 3);
    for (let k = 0; k < W / 3; k++) R(g, Math.floor(r() * W), TOP + 6 + Math.floor(r() * (WB - TOP - 54)), 1, 1, P.wallD);
    // 腰壁（木目）
    const wy = WB - 44;
    R(g, 0, wy, W, 44, P.wain);
    for (let x = 0; x < W; x += 48) { R(g, x, wy + 4, 1, 36, P.wainD); R(g, x + 1, wy + 4, 1, 36, P.wainL); }
    for (let k = 0; k < W / 5; k++) { const gx = Math.floor(r() * W), gy = wy + 6 + Math.floor(r() * 32); R(g, gx, gy, 4 + Math.floor(r() * 10), 1, P.wainD); }
    for (let k = 0; k < W / 60; k++) R(g, Math.floor(r() * W), wy + 30 + Math.floor(r() * 10), 3 + Math.floor(r() * 4), 1, "#00000030"); // すり傷
    R(g, 0, wy - 3, W, 4, P.wainD); R(g, 0, wy - 3, W, 1, P.wainL);
    R(g, 0, WB - 4, W, 4, P.wainD);
    // 床（板張り。奥ほど板が細い）
    R(g, 0, WB, W, H2 - WB, P.floor);
    let gapY = 6, row = 0;
    for (let y = WB + 4; y < H2; y += Math.round(gapY), row++) {
      R(g, 0, y, W, 1, P.floorD);
      R(g, 0, y + 1, W, 1, P.floorL + "80");
      const off = (row * 37) % 60;
      for (let x = off; x < W; x += 60 + (row % 3) * 8) R(g, x, y - Math.round(gapY) + 1, 1, Math.round(gapY) - 1, P.floorD);
      gapY += 1.6;
    }
    for (let k = 0; k < W / 30; k++) R(g, Math.floor(r() * W), WB + 10 + Math.floor(r() * (H2 - WB - 10)), 2 + Math.floor(r() * 6), 1, "#00000022"); // 床の傷
    R(g, 0, WB, W, 3, P.wainD);
    // 夜と夕方は、全体を少し暗くする（あとで電灯の下だけ明るくする）
    if (sky.dark) { g.fillStyle = `rgba(12,16,40,${sky.dark})`; g.fillRect(0, TOP, W, H2 - TOP); }
    // 電灯の明かり（壁は上から下へ薄く広がり、床にはだ円の明かりとつや）
    for (const x of lamps) {
      const cx = x + 24;
      for (let y = TOP; y < TOP + 40; y += 2) {
        const f = (y - TOP) / 40, w = 40 + f * 60;
        g.fillStyle = `rgba(255,244,210,${sky.lamp * 0.22 * (1 - f)})`; g.fillRect(Math.round(cx - w / 2), y, Math.round(w), 2);
      }
      ellipse(g, cx, WB + 26, 56, 10, `rgba(255,244,210,${0.03 + sky.lamp * 0.1})`);
      g.fillStyle = `rgba(255,255,255,${0.08 + sky.lamp * 0.1})`; g.fillRect(cx - 14, WB + 25, 28, 1); // 床のつや
    }
    // 窓（ドアの間）
    const nGap = slotCount() - 1;
    const boardGap = 0, vendingGap = 7;
    for (let i = 0; i < nGap && i < data.rooms.length - 1; i++) {
      const mx = Math.round((doorX(i) + doorX(i + 1)) / 2) * U;
      if (i === boardGap) {
        // 掲示板（コルク）。貼り紙の文字は HTML で重ねる
        R(g, mx - 38, 34, 76, 62, "#6b4a2b"); R(g, mx - 35, 37, 70, 56, "#c9935a");
        const rr = rng(41);
        for (let k = 0; k < 80; k++) R(g, mx - 35 + Math.floor(rr() * 70), 37 + Math.floor(rr() * 56), 1, 1, "#a8743e");
        R(g, mx - 35, 37, 70, 2, "#dcab70");
        continue;
      }
      const wx = mx - 28, wy0 = 40, ww = 56, wh = 56;
      R(g, wx - 3, wy0 - 3, ww + 6, wh + 6, "#f4f1e6"); R(g, wx - 3, wy0 + wh + 1, ww + 6, 3, "#cfc6ae");
      sky.bands.forEach((c, k) => R(g, wx, wy0 + (k * wh) / 4, ww, wh / 4 + 1, c));
      // 遠くの山と木
      R(g, wx, wy0 + 38, ww, 18, sky.far);
      for (let x = 0; x < ww; x += 2) { const hh = 4 + Math.round(4 * Math.abs(Math.sin((x + i * 13) / 7))); R(g, wx + x, wy0 + 46 - hh, 2, hh + 10, sky.hill); }
      // 太陽・月
      if (part !== "night") R(g, wx + 38 - (i % 3) * 6, wy0 + (part === "evening" ? 30 : part === "morning" ? 24 : 8), 8, 8, sky.sun);
      else { R(g, wx + 10 + (i % 3) * 8, wy0 + 8, 8, 8, sky.sun); R(g, wx + 13 + (i % 3) * 8, wy0 + 8, 5, 5, sky.bands[0]); }
      if (jp) { R(g, wx + 2, wy0 + 44, 16, 10, "#f4b6c8"); R(g, wx + 6, wy0 + 40, 10, 6, "#f7c9d6"); R(g, wx + 38, wy0 + 46, 14, 10, "#f4b6c8"); }
      // 窓枠
      R(g, mx - 1, wy0, 3, wh, "#f4f1e6"); R(g, wx, wy0 + 26, ww, 3, "#f4f1e6");
      R(g, wx, wy0, ww, 1, "#ffffff80");
      // 床に落ちる窓の光
      g.fillStyle = sky.pool;
      g.beginPath(); g.moveTo(mx - 24, WB + 4); g.lineTo(mx + 24, WB + 4); g.lineTo(mx + 64, H2); g.lineTo(mx - 8, H2); g.closePath(); g.fill();
      // 窓の下の貼り紙（自販機の前は貼らない）
      if (i !== vendingGap) {
        const py = 104;
        if (jp) {
          R(g, mx - 12, py, 24, 34, "#f4f1e6"); R(g, mx - 12, py, 24, 1, "#d8d2c0");
          if (i % 2) { for (const lx of [4, -2, -8]) R(g, mx + lx, py + 4, 2, 22 - Math.abs(lx), "#222"); R(g, mx - 8, py + 28, 4, 2, "#c0392b"); }
          else { R(g, mx - 6, py + 8, 12, 12, "#c0392b"); R(g, mx - 4, py + 6, 8, 16, "#c0392b"); R(g, mx - 8, py + 28, 16, 1, "#7f8c8d"); }
        } else {
          const pc = ["#c0392b", "#2e86c1", "#27ae60", "#8e44ad"][i % 4];
          R(g, mx - 18, py, 36, 26, "#f4f1e6"); R(g, mx - 18, py, 36, 1, "#d8d2c0");
          R(g, mx - 14, py + 4, 28, 8, pc); R(g, mx - 14, py + 15, 20, 2, "#7f8c8d"); R(g, mx - 14, py + 19, 24, 2, "#7f8c8d");
          R(g, mx - 1, py - 1, 2, 2, "#e8443a");
        }
      }
    }
    // 季節の飾り（月ごと）
    drawSeason(g, W, month, jp);
    // 日本の学校: 天井の提灯
    if (jp) {
      for (let x = 30; x < W; x += 70) {
        R(g, x, TOP, 1, 6, "#444");
        R(g, x - 5, TOP + 6, 11, 14, "#d8402e"); R(g, x - 6, TOP + 8, 13, 10, "#e8543e"); R(g, x - 4, TOP + 6, 9, 1, "#1a1a1a"); R(g, x - 4, TOP + 19, 9, 1, "#1a1a1a");
        R(g, x - 3, TOP + 9, 2, 6, "#ff8a6a");
        for (let k = 1; k < 70 && x + k < W; k += 2) R(g, x + k, TOP + 2 + Math.round(Math.sin((k / 70) * Math.PI) * 4), 1, 1, "#444");
      }
    }
    // ドアと置き物
    data.rooms.forEach((rm, i) => {
      const dx = doorX(i) * U, x0 = dx - DW / 2, y0 = WB - DH;
      const th = DOORS[rm.id] || FALLBACK_DOOR;
      th.props(g, x0, y0);
      R(g, x0 - 6, y0 - 6, DW + 12, DH + 6, "#3a2716"); R(g, x0 - 4, y0 - 4, DW + 8, 1, "#5a4030");
      if (jp) {
        // 日本の学校は引き戸（戸の色はジャンルのまま）
        th.art(g, x0, y0);
        R(g, x0 + DW / 2 - 1, y0, 2, DH, "#00000055");
        R(g, x0 + 4, y0 + 12, DW / 2 - 8, 30, "#3a2716"); R(g, x0 + DW / 2 + 4, y0 + 12, DW / 2 - 8, 30, "#3a2716");
      } else {
        th.art(g, x0, y0);
      }
      // 戸の窓（中の光と人影は動く絵で描く）
      const win = doorWindow(rm, x0, y0, jp);
      for (const w of win) R(g, w[0] - 2, w[1] - 2, w[2] + 4, w[3] + 4, "#2a1a0e");
      if (!th.double) knob(g, x0 + DW - 10, y0 + 58);
      if (rm.count < 12) { g.fillStyle = "rgba(60,60,60,.45)"; g.fillRect(x0, y0, DW, DH); }
      // 名札の板
      R(g, dx - 40, y0 - 30, 80, 20, "#f4f1e6"); R(g, dx - 40, y0 - 12, 80, 2, "#cfc6ae"); R(g, dx - 40, y0 - 30, 80, 1, "#ffffff");
    });
    // 特別教室のドア（職員室: 灰緑色の引き戸に、すりガラスの窓。横に先生の「在室」の札）
    for (const sp of SPECIAL_DOORS) {
      const dx = specialX(sp) * U, x0 = dx - DW / 2, y0 = WB - DH;
      R(g, x0 - 6, y0 - 6, DW + 12, DH + 6, "#3a3e38"); R(g, x0 - 4, y0 - 4, DW + 8, 1, "#5a6058");
      R(g, x0, y0, DW, DH, "#7d8c7e"); R(g, x0 + DW / 2 - 1, y0, 2, DH, "#4a554c");
      R(g, x0 + 2, y0 + 2, DW - 4, 2, "#9fae9f");
      for (const lx of [x0 + 5, x0 + DW / 2 + 4]) {
        R(g, lx - 1, y0 + 9, DW / 2 - 8, 34, "#3a3e38"); R(g, lx, y0 + 10, DW / 2 - 10, 32, "#dfe9e4");
        for (let k = 0; k < 8; k++) R(g, lx + (k * 5) % (DW / 2 - 12), y0 + 12 + k * 4, 2, 1, "#c4d2cc"); // すりガラスの模様
        R(g, lx + 2, y0 + 58, 6, 2, "#2e322c"); // 引き手
      }
      // 在室の札（先生ごとの磁石）
      const bx = x0 + DW + 12;
      R(g, bx - 1, y0 + 9, 30, 46, "#5a4030"); R(g, bx, y0 + 10, 28, 44, "#f8f6ee");
      R(g, bx + 3, y0 + 13, 22, 3, "#2e6a4a");
      const mags = ["#d8402e", "#2f6fd0", "#e2b84a", "#3aa05a", "#8a4ad0"];
      for (let k = 0; k < 10; k++) { R(g, bx + 3 + (k % 2) * 12, y0 + 20 + Math.floor(k / 2) * 6, 9, 3, "#cfc6ae"); R(g, bx + 3 + (k % 2) * 12 + (k % 3) * 2, y0 + 19 + Math.floor(k / 2) * 6, 3, 4, mags[k % 5]); }
      // 名札の板
      R(g, dx - 40, y0 - 30, 80, 20, "#f4f1e6"); R(g, dx - 40, y0 - 12, 80, 2, "#cfc6ae"); R(g, dx - 40, y0 - 30, 80, 1, "#ffffff");
    }
    // 廊下の端の壁（奥へ続く暗がり）
    R(g, 0, TOP, 4, WB - TOP, "#00000022"); R(g, W - 4, TOP, 4, WB - TOP, "#00000022");
    stat = { cv, key };
  }

  // だ円（半ドットの横線を重ねる）
  function ellipse(g, cx, cy, rx, ry, c) {
    g.fillStyle = c;
    for (let y = -ry; y <= ry; y += 1) { const w = Math.round(rx * Math.sqrt(1 - (y / ry) ** 2)); g.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2, 1); }
  }

  // 戸の窓（半ドットの矩形の一覧）
  function doorWindow(rm, x0, y0, jp) {
    const th = DOORS[rm.id] || FALLBACK_DOOR;
    if (jp) return [[x0 + 6, y0 + 14, DW / 2 - 12, 26], [x0 + DW / 2 + 6, y0 + 14, DW / 2 - 12, 26]];
    if (th.double) return [[x0 + 6, y0 + 8, 18, 30], [x0 + DW - 24, y0 + 8, 18, 30]];
    return [[x0 + 10, y0 + 14, DW - 20, 28]];
  }

  function drawSeason(g, W, month, jp) {
    const TOP = 20;
    // 天井の下に、月の色のガーランド
    const cols = { 1: ["#c0392b", "#f4f1e6"], 2: ["#e86a8a", "#f4f1e6"], 3: ["#f39ac2", "#9be564"], 4: ["#f7c9d6", "#f4b6c8"], 5: ["#4aa8e8", "#e8443a"],
      6: ["#8ab4e8", "#c8a0e0"], 7: ["#f3d86b", "#4ae0c8"], 8: ["#f3a83a", "#4aa8e8"], 9: ["#e0c070", "#a0a0c0"], 10: ["#f08a2a", "#4a2a5a"], 11: ["#d8602a", "#e8a03a"], 12: ["#2e8a3e", "#c0392b"] }[month];
    for (let x = 6; x < W; x += 12) {
      const sag = Math.round(Math.sin(((x % 96) / 96) * Math.PI) * 6);
      R(g, x, TOP + 2 + sag, 12, 1, "#5a5a5a");
      const c = cols[(x / 12) % 2 | 0];
      R(g, x + 3, TOP + 3 + sag, 6, 5, c); R(g, x + 4, TOP + 8 + sag, 4, 2, c);
    }
    // 廊下の入り口のそばに、その月の大きな飾り
    const x = 76, base = WALL_BASE * U;
    const tri = (cx, ty, h, c) => { for (let k = 0; k < h; k++) R(g, cx - Math.floor(k / 2), ty + k, Math.floor(k / 2) * 2 + 1, 1, c); };
    switch (month) {
      case 12: tri(x, base - 50, 40, "#2e7a3e"); tri(x, base - 36, 30, "#3a9a4a"); R(g, x - 3, base - 10, 6, 10, "#6b4a2b"); R(g, x - 2, base - 54, 5, 5, "#f3d86b");
        for (const [a, b, c] of [[-6, -26, "#e8443a"], [5, -20, "#4aa8e8"], [-9, -16, "#f3d86b"], [8, -32, "#e8443a"]]) R(g, x + a, base + b, 3, 3, c); break;
      case 1: for (const dx of [-8, 0, 8]) { R(g, x + dx - 2, base - 40 + Math.abs(dx), 5, 34 - Math.abs(dx), "#5a9a4a"); R(g, x + dx - 2, base - 40 + Math.abs(dx), 5, 2, "#8ac07a"); }
        R(g, x - 14, base - 10, 28, 10, "#c8a05a"); R(g, x - 14, base - 7, 28, 1, "#8a6a3a"); break;
      case 2: for (const [a, b] of [[-10, -40], [6, -30], [-4, -22]]) { R(g, x + a, base + b, 4, 3, "#e86a8a"); R(g, x + a + 5, base + b, 4, 3, "#e86a8a"); R(g, x + a + 1, base + b + 3, 7, 3, "#e86a8a"); R(g, x + a + 3, base + b + 6, 3, 2, "#e86a8a"); } break;
      case 3: R(g, x - 12, base - 14, 24, 14, "#c0392b"); for (let k = 0; k < 5; k++) R(g, x - 10 + k * 5, base - 26 + (k % 2) * 3, 4, 4, "#f3d86b"); break;
      case 4: R(g, x - 1, base - 46, 3, 46, "#6b4a2b"); for (const [a, b] of [[-12, -46], [4, -50], [-4, -38], [8, -36]]) { R(g, x + a, base + b, 12, 8, "#f4b6c8"); R(g, x + a + 2, base + b - 2, 8, 2, "#f7c9d6"); } break;
      case 5: R(g, x - 16, base - 70, 1, 70, "#6b4a2b"); for (const [c, oy] of [["#2a4a8a", 0], ["#c0392b", 12]]) { R(g, x - 15, base - 68 + oy, 24, 8, c); R(g, x + 9, base - 68 + oy, 3, 8, c); R(g, x - 12, base - 66 + oy, 3, 3, "#f4f1e6"); } break;
      case 6: for (const dx of [-10, 6]) { R(g, x + dx, TOP + 10, 1, 14, "#666"); R(g, x + dx - 4, TOP + 24, 9, 8, "#f4f1e6"); R(g, x + dx - 3, TOP + 32, 7, 6, "#f4f1e6"); R(g, x + dx - 2, TOP + 27, 1, 1, "#222"); R(g, x + dx + 1, TOP + 27, 1, 1, "#222"); } break;
      case 7: R(g, x - 1, base - 70, 3, 70, "#5a9a4a"); for (let k = 0; k < 6; k++) { R(g, x + (k % 2 ? 2 : -10), base - 64 + k * 9, 8, 2, "#5a9a4a"); R(g, x + (k % 2 ? 6 : -6), base - 62 + k * 9, 3, 8, ["#e8443a", "#f3d86b", "#4aa8e8"][k % 3]); } break;
      case 8: R(g, x - 1, base - 44, 3, 44, "#4a8a3a"); for (let k = 0; k < 8; k++) R(g, x - 8 + Math.round(8 * Math.cos(k)), base - 52 + Math.round(8 * Math.sin(k)), 5, 5, "#f3c83a"); R(g, x - 3, base - 50, 7, 7, "#6b3a14"); break;
      case 9: R(g, x - 12, base - 50, 12, 12, "#f4eec0"); for (let k = 0; k < 5; k++) R(g, x + 2 + k * 3, base - 40 + k * 2, 1, 40 - k * 2, "#c8b070"); break;
      case 10: R(g, x - 12, base - 16, 24, 16, "#f08a2a"); R(g, x - 12, base - 16, 24, 2, "#ffaa4a"); R(g, x - 1, base - 20, 3, 4, "#4a8a3a");
        R(g, x - 7, base - 12, 4, 3, "#2a1a0a"); R(g, x + 4, base - 12, 4, 3, "#2a1a0a"); R(g, x - 6, base - 6, 12, 2, "#2a1a0a"); break;
      case 11: for (const [a, b, c] of [[-12, -40, "#d8602a"], [2, -34, "#e8a03a"], [-6, -26, "#c0392b"], [8, -46, "#d8602a"]]) { R(g, x + a + 2, base + b, 2, 8, c); R(g, x + a, base + b + 2, 6, 4, c); } break;
      default: break;
    }
  }

  // ---- 動く絵
  function drawSpots(g, cam, t, still) {
    const WB = WALL_BASE * U;
    for (const s of hotspots()) {
      const sx = s.x * U - cam;
      if (sx < -80 || sx > g.canvas.width + 80) continue;
      const age = s.t;
      const shake = !still && age >= 0 && age < 0.6 ? Math.round(Math.sin(age * 60) * 2) : 0;
      switch (s.kind) {
        case "locker": {
          const x0 = 20 - cam, y0 = WB - 84, jp = data.edition === "jp";
          if (jp) {
            // 下駄箱（扉のない棚に上履き）
            R(g, x0 - 2, y0 - 2, 48, 86, "#5a3a20"); R(g, x0, y0, 44, 82, "#8a6440");
            for (let k = 0; k < 6; k++) { R(g, x0, y0 + 12 + k * 12, 44, 2, "#5a3a20"); if (!(age >= 0 && age < 3 && k === 2)) for (let m = 0; m < 4; m++) R(g, x0 + 3 + m * 10, y0 + 6 + k * 12, 8, 5, m % 2 ? "#f4f1e6" : "#e8e4d0"); }
          } else {
            for (let k = 0; k < 3; k++) {
              const lx = x0 + k * 15;
              R(g, lx, y0, 14, 82, "#5e6f82"); R(g, lx + 1, y0 + 1, 12, 80, "#7d8fa3");
              for (let v = 0; v < 4; v++) R(g, lx + 3, y0 + 6 + v * 3, 8, 1, "#5e6f82");
              R(g, lx + 10, y0 + 40, 2, 5, "#c9d2dc");
              if (k === 1 && age >= 0 && age < 3) { R(g, lx + 1, y0 + 1, 12, 80, "#2a3440"); R(g, lx - 10, y0, 10, 82, "#9aaabb"); R(g, lx + 2, y0 + 20, 10, 2, "#555"); }
            }
          }
          if (s.papers && age >= 0 && age < 3.5) {
            for (const p of s.papers) {
              const tt = Math.min(age, 1.6);
              const x = p.x + p.vx * tt - cam, y = Math.min(WB + 26, p.y + p.vy * tt + 60 * tt * tt);
              const a = age > 2.5 ? Math.max(0, 1 - (age - 2.5)) : 1;
              g.globalAlpha = a;
              R(g, x, y, p.rot ? 8 : 6, p.rot ? 6 : 8, "#f8f6ee"); R(g, x + 1, y + 2, 5, 1, "#555"); R(g, x + 1, y + 4, 4, 1, "#555");
              g.globalAlpha = 1;
            }
          }
          break;
        }
        case "cowbell": {
          const x0 = sx - 8, y0 = 114 + shake;
          R(g, x0 - 2, y0 - 2, 20, 26, "#7a1a14"); R(g, x0, y0, 16, 22, "#d8402e"); R(g, x0 + 1, y0 + 1, 14, 2, "#f06a50");
          // カウベル（台形）
          for (let k = 0; k < 10; k++) R(g, x0 + 5 - Math.floor(k / 3), y0 + 5 + k, 6 + Math.floor(k / 3) * 2, 1, k < 2 ? "#e8d080" : "#b8a050");
          R(g, x0 + 7, y0 + 3, 2, 2, "#6a5a2a");
          if (!still && age >= 0 && age < 1.2) {
            for (const [a, b] of [[-8, -6], [20, -6], [-10, 8], [22, 8]]) R(g, x0 + a, y0 + b, 4, 2, "#f3d86b");
            R(g, x0 + 6, y0 - 12 - Math.round(age * 10), 2, 6, "#f3d86b");
          }
          break;
        }
        case "clock": {
          const cx = sx, cy = 40;
          R(g, cx - 13, cy - 13, 26, 26, "#3a2716"); R(g, cx - 11, cy - 11, 22, 22, "#f8f6ee");
          for (let k = 0; k < 12; k++) R(g, cx + Math.round(Math.sin((k * Math.PI) / 6) * 9) - 1, cy - Math.round(Math.cos((k * Math.PI) / 6) * 9) - 1, k % 3 ? 1 : 2, k % 3 ? 1 : 2, "#555");
          const { hour } = jst(); const mins = new Date().getUTCMinutes();
          const spin = !still && age >= 0 && age < 1 ? age * Math.PI * 4 : 0;
          const ha = ((hour % 12) + mins / 60) / 12 * Math.PI * 2 + spin, ma = mins / 60 * Math.PI * 2 + spin * 3;
          for (let k = 0; k < 6; k++) R(g, cx + Math.round(Math.sin(ha) * k), cy - Math.round(Math.cos(ha) * k), 2, 2, "#1a1a1a");
          for (let k = 0; k < 9; k++) R(g, cx + Math.round(Math.sin(ma) * k), cy - Math.round(Math.cos(ma) * k), 1, 1, "#c0392b");
          break;
        }
        case "trophy": {
          const x0 = sx - 13, y0 = WB - 88;
          R(g, x0 - 2, y0 - 2, 30, 90, "#5a3a20"); R(g, x0, y0, 26, 86, "#c8e0e8"); R(g, x0, y0, 26, 86, "#ffffff30");
          for (let k = 0; k < 3; k++) R(g, x0, y0 + 26 + k * 28, 26, 2, "#5a3a20");
          const cups = [[6, 12], [17, 14], [7, 40], [18, 40], [12, 68]];
          cups.forEach(([a, b], k) => {
            const jump = !still && age >= 0 && age < 1.5 && k === s.n % cups.length ? -Math.round(Math.abs(Math.sin(age * 8)) * 6) : 0;
            R(g, x0 + a - 3, y0 + b + jump, 8, 5, "#e2b84a"); R(g, x0 + a - 1, y0 + b + 5 + jump, 4, 4, "#c99a2a"); R(g, x0 + a - 3, y0 + b + 9 + jump, 8, 2, "#8a6a2a"); R(g, x0 + a - 2, y0 + b + 1 + jump, 2, 2, "#fff3c0");
          });
          if (!still && (age >= 0 && age < 1.5 || Math.floor(t / 900) % 4 === 0)) {
            const k = Math.floor(t / 150) % 5; const [a, b] = cups[k]; R(g, x0 + a + 3, y0 + b - 2, 2, 2, "#ffffff");
          }
          R(g, x0 + 2, y0 + 2, 2, 82, "#ffffff70");
          break;
        }
        case "pick": {
          if (s.gone) break;
          const fy = age >= 0 && age < 1.2 ? -Math.round(Math.sin(Math.min(1, age) * Math.PI) * 30) : 0;
          if (age >= 1.2) { s.gone = true; break; }
          const x0 = sx, y0 = 236 + fy;
          R(g, x0 - 3, y0, 7, 2, "#f3d86b"); R(g, x0 - 2, y0 + 2, 5, 2, "#e8b830"); R(g, x0 - 1, y0 + 4, 3, 1, "#c89820");
          if (!still && Math.floor(t / 600) % 3 === 0) R(g, x0 + 3, y0 - 2, 1, 1, "#ffffff");
          break;
        }
        case "plant": {
          const x0 = sx, base = WB;
          const sway = !still && age >= 0 && age < 1.5 ? Math.round(Math.sin(age * 20) * 3 * (1.5 - age)) : 0;
          R(g, x0 - 9, base - 18, 18, 18, "#b8643a"); R(g, x0 - 9, base - 18, 18, 2, "#d8845a"); R(g, x0 - 7, base - 4, 14, 2, "#8a4a2a");
          R(g, x0 - 1, base - 40, 2, 22, "#4a8a3a");
          for (let k = 0; k < 7; k++) { const ly = base - 60 + k * 6, lx = x0 + (k % 2 ? 2 : -12) + sway; R(g, lx, ly, 10, 5, k % 3 ? "#3a9a4a" : "#5ab85a"); R(g, lx + 2, ly + 1, 6, 1, "#8ad87a"); }
          break;
        }
        case "vending": {
          const x0 = sx - 18, y0 = WB - 76;
          R(g, x0 - 2, y0 - 2, 40, 78, "#1a3a6a"); R(g, x0, y0, 36, 74, "#2a5a9a"); R(g, x0 + 2, y0 + 2, 32, 2, "#5a8aca");
          R(g, x0 + 3, y0 + 6, 22, 40, "#d8eef8");
          const drinks = ["#e8443a", "#f3d86b", "#4ae0c8", "#f08a2a", "#9be564", "#f39ac2"];
          for (let k = 0; k < 12; k++) R(g, x0 + 5 + (k % 4) * 5, y0 + 9 + Math.floor(k / 4) * 13, 3, 8, drinks[k % 6]);
          for (let k = 0; k < 3; k++) R(g, x0 + 5, y0 + 18 + k * 13, 18, 1, "#8aa0b0");
          R(g, x0 + 27, y0 + 8, 6, 3, "#111"); R(g, x0 + 27, y0 + 14, 6, 6, "#e8e8e8");
          const lit = !still && Math.floor(t / 700) % 2;
          for (let k = 0; k < 4; k++) R(g, x0 + 28, y0 + 24 + k * 4, 4, 2, lit && k === 0 ? "#ff6a4a" : "#6a2a2a");
          R(g, x0 + 4, y0 + 54, 28, 12, "#111");
          if (age >= 0 && age < 2.5) {
            const dy = Math.min(8, age * 30);
            R(g, x0 + 14, y0 + 52 + dy, 4, 6, drinks[s.n % 6]);
          }
          break;
        }
        case "metronome": {
          const x0 = sx, base = WB - 46;
          for (let k = 0; k < 14; k++) R(g, x0 - Math.floor(k / 2), base - 14 + k, Math.floor(k / 2) * 2 + 2, 1, k < 2 ? "#8a5a3a" : "#5a3a20");
          const ang = !still && age >= 0 && age < 6 ? Math.sin(age * Math.PI * 2) * 0.5 * Math.max(0, 1 - age / 6) : 0;
          for (let k = 0; k < 12; k++) R(g, x0 + Math.round(Math.sin(ang) * k), base - Math.round(Math.cos(ang) * k), 1, 1, "#e2c06a");
          R(g, x0 + Math.round(Math.sin(ang) * 8) - 1, base - Math.round(Math.cos(ang) * 8) - 1, 3, 2, "#e2c06a");
          break;
        }
        default: break;
      }
    }
  }

  function drawNote(g, x, y, c) {
    R(g, x, y + 5, 3, 2, c); R(g, x + 2, y, 1, 6, c); R(g, x + 3, y, 2, 1, c); R(g, x + 4, y + 1, 1, 1, c);
  }

  // 戸の窓の中の光と人影、近づいたときの半開き、ジャンルごとの光
  function drawDoorsLive(g, cam, t, still) {
    const WB = WALL_BASE * U, me = corridor.me, jp = data.edition === "jp";
    const ts = still ? 0 : t / 1000;
    data.rooms.forEach((rm, i) => {
      const dxw = doorX(i) * U - cam, x0 = dxw - DW / 2, y0 = WB - DH;
      if (dxw < -90 || dxw > g.canvas.width + 90) return;
      const th = DOORS[rm.id] || FALLBACK_DOOR;
      const open = rm.count >= 12;
      // 近づくと少し開く（ゆっくり）
      const near = open && !corridor.entering && Math.abs(me.x - doorX(i)) < 26 && me.y < FLOOR_FAR + 46;
      const o = (corridor.ajar[i] = Math.max(0, Math.min(1, (corridor.ajar[i] || 0) + (near ? 0.06 : -0.06))));
      // 窓の中: 光と、ジャンルらしく動く人影
      for (const [wx, wy, ww, wh] of doorWindow(rm, x0, y0, jp)) {
        const pulse = th.bulbs ? ["#ff7ac0", "#ffd36a", "#7ad8ff", "#b48aff"][Math.floor(ts * 2) % 4] : th.glow;
        R(g, wx, wy, ww, wh, open ? pulse : "#3b3b3b");
        if (!open) continue;
        R(g, wx, wy, ww, Math.round(wh / 3), "#ffffff30");
        if (th.curtain) { R(g, wx, wy, 6, wh, "#9a1e26"); R(g, wx + ww - 6, wy, 6, wh, "#9a1e26"); }
        drawSilhouette(g, rm.id, wx + ww / 2, wy + wh, ts, i);
      }
      if (!open) return;
      // 半開き: 戸がずれて、すき間から光と音符がもれる
      if (corridor.openDoor === i) {
        R(g, x0, y0, DW, DH, "#14261c"); R(g, x0 + 6, y0 + 12, DW - 12, 20, C.board);
        R(g, x0 + DW - 12, y0, 12, DH, "#00000080");
      } else if (o > 0.01) {
        const gapw = Math.round(6 * o);
        g.fillStyle = th.glow; g.globalAlpha = 0.75; g.fillRect(x0 + DW - gapw, y0 + 2, gapw, DH - 2); g.globalAlpha = 1;
        g.fillStyle = th.glow; g.globalAlpha = 0.18 * o;
        g.beginPath(); g.moveTo(x0 + DW - gapw, WB); g.lineTo(x0 + DW, WB); g.lineTo(x0 + DW + 50, WB + 70); g.lineTo(x0 + DW - 20, WB + 70); g.fill(); g.globalAlpha = 1;
        if (!still) {
          for (let k = 0; k < 3; k++) {
            const ph = (ts * 0.6 + k / 3) % 1;
            g.globalAlpha = o * (1 - ph);
            drawNote(g, x0 + DW + 2 + Math.round(ph * 22 + Math.sin(ph * 9 + k) * 4), y0 + 40 - Math.round(ph * 46) - k * 4, th.glow);
            g.globalAlpha = 1;
          }
        }
      }
      // ジャンルごとの光
      if (th.ball) {
        // ミラーボールの光の粒（壁と床）
        const r = rng(i * 31 + 7);
        for (let k = 0; k < 14; k++) {
          const ax = r() * 140 - 70, ay = r() * 120 + 20;
          const x = Math.round(dxw + ((ax + ts * 18 * (k % 2 ? 1 : -1)) % 140 + 140) % 140 - 70), y = Math.round(ay + (ay > 90 ? 40 : 0));
          g.fillStyle = ["#ffffffb0", "#ffb0f0a0", "#b0e0ffa0"][k % 3]; g.fillRect(x, y, 2, 2);
        }
      }
      if (th.bulbs) {
        // 枠の電飾
        const cols = ["#ff5a7a", "#ffd36a", "#7ad8ff", "#9be564"];
        let k = 0;
        for (let x = x0 - 6; x <= x0 + DW + 4; x += 6, k++) R(g, x, y0 - 8, 3, 3, cols[(k + Math.floor(ts * 4)) % 4]);
        for (let y = y0; y < WB - 4; y += 6, k++) { R(g, x0 - 9, y, 3, 3, cols[(k + Math.floor(ts * 4)) % 4]); R(g, x0 + DW + 6, y, 3, 3, cols[(k + 2 + Math.floor(ts * 4)) % 4]); }
      }
      if (th.knobs) {
        // 光るつまみ
        for (let k = 0; k < 4; k++) R(g, x0 + DW + 8 + k * 5, WB - 11, 1, 1, Math.floor(ts * 3 + k) % 3 === 0 ? "#3ae8ff" : "#1a6a7a");
        R(g, x0 - 18, WB - 4, 2, 1, Math.floor(ts * 2) % 2 ? "#ff3a6a" : "#5a1a2a");
      }
      if (rm.id === "blues") {
        // 青い裸電球（少しゆらぐ）
        const fl = still ? 1 : 0.85 + 0.15 * Math.sin(ts * 7) * Math.sin(ts * 3.1);
        const bx = x0 - 12, by = 104;
        g.globalAlpha = 0.22 * fl; ellipse(g, bx, by, 16, 14, "#4a7cff"); g.globalAlpha = 0.4 * fl; ellipse(g, bx, by, 8, 7, "#6a9cff"); g.globalAlpha = 1;
        R(g, bx - 3, by - 3, 7, 7, "#9ec0ff"); R(g, bx - 1, by - 2, 2, 2, "#ffffff");
      }
    });
  }

  // 戸の窓の中の人影（ジャンルらしい動き）
  function drawSilhouette(g, id, cx, bottom, ts, i) {
    const c = "#1a0f0a";
    const ph = ts * 2 + i;
    let dx = 0, dy = 0, arm = 0;
    switch (id) {
      case "rock": dy = Math.round(Math.abs(Math.sin(ph * 3)) * 3); break; // 頭を振る
      case "blues": dx = Math.round(Math.sin(ph * 0.8) * 2); break; // ゆっくり揺れる
      case "jazz": arm = Math.sin(ph) > 0 ? 1 : 0; break; // トランペットを上げる
      case "soul": dx = Math.round(Math.sin(ph * 1.5) * 4); break; // ステップ
      case "hiphop": dy = Math.round(Math.abs(Math.sin(ph * 2.2)) * 2); arm = Math.sin(ph * 2.2) > 0 ? 2 : 0; break;
      case "pop": dy = Math.round(Math.max(0, Math.sin(ph * 2.5)) * 5); break; // とぶ
      case "electronic": arm = Math.sin(ph * 4) > 0 ? 3 : 0; break; // 手を上げる
      case "folk": dx = Math.round(Math.sin(ph) * 1); break;
      case "reggae": dy = Math.round((Math.sin(ph * 2) > 0 ? 1 : 0) * 2); break;
      case "classical": arm = Math.round((Math.sin(ph * 1.5) + 1) * 2); break; // 指揮棒
      default: break;
    }
    const x = Math.round(cx + dx), b = bottom;
    R(g, x - 5, b - 14 - dy, 10, 14 + dy, c); // 体
    R(g, x - 3, b - 22 - dy, 7, 7, c); // 頭
    if (id === "rock" || id === "folk") R(g, x - 9, b - 9, 12, 4, c); // ギター
    if (id === "jazz") R(g, x + 3, b - 18 - arm * 4, 9, 2, c);
    if (id === "electronic" || id === "hiphop") { R(g, x - 8, b - 20 - arm * 2, 2, 8, c); R(g, x + 6, b - 20 - arm * 2, 2, 8, c); }
    if (id === "classical") { R(g, x + 4, b - 16 - arm * 2, 2, 6, c); R(g, x + 5, b - 22 - arm * 2, 1, 6, "#f4f1e6"); }
  }

  function drawSkyLive(g, cam, t, still) {
    const part = corridor.part;
    const ts = still ? 0 : t / 1000;
    for (let i = 0; i < data.rooms.length - 1; i++) {
      if (i === 0) continue; // 掲示板
      const mx = Math.round((doorX(i) + doorX(i + 1)) / 2) * U - cam;
      if (mx < -40 || mx > g.canvas.width + 40) continue;
      const wx = mx - 28, wy0 = 40;
      g.save(); g.beginPath(); g.rect(wx, wy0, 56, 56); g.clip();
      if (part === "night") {
        const r = rng(i * 13 + 1);
        for (let k = 0; k < 7; k++) { const on = still || Math.floor(ts * 2 + k) % 3 !== 0; if (on) R(g, wx + Math.floor(r() * 54), wy0 + 2 + Math.floor(r() * 26), 1, 1, "#ffffe0"); }
      } else {
        const cx = ((ts * 4 + i * 23) % 80) - 16;
        R(g, wx + cx, wy0 + 12, 14, 4, "#ffffffd8"); R(g, wx + cx + 3, wy0 + 9, 7, 3, "#ffffffd8");
        const cx2 = ((ts * 2.5 + i * 41 + 30) % 80) - 16;
        R(g, wx + cx2, wy0 + 20, 10, 3, "#ffffffb0");
      }
      // 4月は桜の花びらが舞う
      if (corridor.month === 4 && !still) for (let k = 0; k < 3; k++) R(g, wx + ((ts * 10 + k * 19 + i * 7) % 56), wy0 + ((ts * 14 + k * 23) % 56), 2, 1, "#f7c9d6");
      g.restore();
    }
  }

  // 半ドットの下書きを用意し、画面に整数倍で写す
  function drawCorridor(t) {
    const still = reduceMotion();
    const { hour, month } = jst();
    const part = partOfDay(hour);
    corridor.part = part; corridor.month = month;
    const key = `${data.edition}|${data.rooms.map((r) => r.id + r.count).join(",")}|${H2}|${part}|${month}`;
    if (!stat || stat.key !== key) buildStatic(key, part, month);
    const fw = Math.ceil(canvas.width / K), fh = Math.ceil(canvas.height / K);
    if (!fb || fb.width !== fw || fb.height !== fh) { fb = document.createElement("canvas"); fb.width = fw; fb.height = fh; fctx = fb.getContext("2d"); }
    const g = fctx;
    const cam = Math.round(corridor.camX * U);
    g.fillStyle = "#2b2219"; g.fillRect(0, 0, fw, fh);
    g.drawImage(stat.cv, cam, 0, fw, fh, 0, 0, fw, fh);
    drawSkyLive(g, cam, t, still);
    drawDoorsLive(g, cam, t, still);
    // 触れるものと人は別の板に描き、夕方と夜はそれだけを暗くしてから重ねる（壁と床はもう暗くしてある）
    if (!mid || mid.width !== fw || mid.height !== fh) { mid = document.createElement("canvas"); mid.width = fw; mid.height = fh; mctx = mid.getContext("2d"); }
    const dark = SKY[part].dark;
    const m = dark ? mctx : g;
    if (dark) mctx.clearRect(0, 0, fw, fh);
    drawSpots(m, cam, t, still);
    // 人（奥にいる人から）
    const me = corridor.me;
    const people = corridor.npcs.map((n) => ({ y: n.y, draw: () => {
      drawHD(m, n.x * U - cam, n.y * U, { dir: n.dir, frame: n.step, moving: n.walk && !n.look && !(n.pause > 0), hair: n.hair, skin: n.skin, carry: n.carry });
      if (n.chat && !n.look && !still && Math.floor(t / 1400 + n.chat) % 3 === 0) {
        const bx = n.x * U - cam + (n.chat === 1 ? 4 : -16), by = n.y * U - 66;
        R(m, bx, by, 12, 7, "#f8f6ee"); for (let k = 0; k < 3; k++) R(m, bx + 2 + k * 3, by + 3, 2, 1, "#555");
      }
      if (n.look && !still) R(m, n.x * U - cam - 1, n.y * U - 62, 2, 4, "#f3d86b"); // 気づいた印
    } }));
    people.push({ y: me.y, draw: () => drawHD(m, me.x * U - cam, me.y * U, { dir: me.dir, frame: me.step, moving: Math.abs(me.tx - me.x) > 0.8 || Math.abs(me.ty - me.y) > 0.8, guitar: true, alpha: me.a }) });
    people.sort((a, b) => a.y - b.y).forEach((p) => p.draw());
    if (dark) {
      mctx.globalCompositeOperation = "source-atop";
      mctx.fillStyle = `rgba(12,16,40,${dark * 0.8})`;
      mctx.fillRect(0, 0, fw, fh);
      mctx.globalCompositeOperation = "source-over";
      g.drawImage(mid, 0, 0);
    }
    // 行き先の印
    if (!corridor.entering && (Math.abs(me.tx - me.x) > 2 || Math.abs(me.ty - me.y) > 2)) {
      const mx = Math.round(me.tx * U - cam), my = Math.round(me.ty * U);
      for (const [a, b, w, h] of [[-7, -3, 14, 1], [-7, 3, 14, 1], [-7, -3, 1, 7], [7, -3, 1, 7]]) R(g, mx + a, my + b, w, h, "rgba(255,255,255,.75)");
    }
    if (corridor.entering > 0.4) { g.fillStyle = `rgba(0,0,0,${Math.min(1, (corridor.entering - 0.4) / 0.6)})`; g.fillRect(0, 0, fw, fh); }
    // 画面へ（整数倍・ぼかしなし）
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(fb, 0, 0, fw * K, fh * K);
    placeCorridorLabels(me);
  }

  // 名札・掲示板（HTML）の位置合わせと、案内図の「いまここ」
  function placeCorridorLabels(me) {
    const cam = corridor.camX;
    for (const el of overlay.querySelectorAll(".plate-label")) {
      const sp = el.dataset.special && SPECIAL_DOORS.find((q) => q.id === el.dataset.special);
      const x = sp ? specialX(sp) : doorX(+el.dataset.i);
      el.style.transform = `translate(${(x - cam) * scale}px, ${(WALL_BASE - DOOR_H - 15) * scale}px) translateX(-50%)`;
      el.style.fontSize = `${Math.max(10, scale * 4.2)}px`;
      el.style.width = `${40 * scale}px`;
      el.style.height = `${10 * scale}px`;
    }
    const nb = overlay.querySelector(".notice-board");
    if (nb) {
      const s = hotspots().find((q) => q.kind === "board");
      nb.style.transform = `translate(${(s.x - cam) * scale}px, ${20 * scale}px) translateX(-50%)`;
      nb.style.width = `${34 * scale}px`;
      nb.style.height = `${26 * scale}px`;
      nb.style.fontSize = `${Math.max(9, Math.min(13, scale * 2.6))}px`;
    }
    let here = 0;
    for (let i = 1; i < data.rooms.length; i++) if (Math.abs(doorX(i) - me.x) < Math.abs(doorX(here) - me.x)) here = i;
    if (here !== corridor.here) {
      corridor.here = here;
      for (const b of overlay.querySelectorAll(".map-room")) {
        const on = +b.dataset.i === here;
        b.classList.toggle("here", on);
        if (on) b.setAttribute("aria-current", "location"); else b.removeAttribute("aria-current");
      }
    }
  }

  // 掲示板: graph.json のアルバムから「今年で○年」を選ぶ（開くたびに変わる）
  function pickNotice() {
    const year = new Date().getFullYear();
    const nice = [10, 20, 25, 30, 40, 50, 60, 70];
    const cands = [];
    for (const n of data.nodes) {
      if (!n.rooms || !n.rooms.length) continue;
      for (const a of n.albums || []) if (a.t && a.y && nice.includes(year - a.y)) cands.push({ n, a, age: year - a.y });
    }
    if (!cands.length) return null;
    cands.sort((p, q) => (q.n.pop || 0) - (p.n.pop || 0));
    const top = cands.slice(0, 60);
    return top[Math.floor(Math.random() * top.length)];
  }


  // ---------------------------------------------------------------- 教室
  const room = {
    id: null, students: [], me: null, phase: "enter", t: 0, zoom: 0, seat: null, picked: null,
    ox: 0, oy: 0, // 教室の左上（画面の中央に寄せる）
  };
  let ROWS = 4, COLS = 5, DESK_DX = 38, ROOM_W = 230;
  const DESK_DY = 31, DESK_TOP = 80;
  function layoutRoom(portrait) {
    if (portrait) { ROWS = 5; COLS = 3; DESK_DX = 40; } else { ROWS = 4; COLS = 5; DESK_DX = 38; }
    ROOM_W = 42 + (COLS - 1) * DESK_DX + 36;
  }
  function roomH() { return DESK_TOP + (ROWS - 1) * DESK_DY + 18 + 10; }

  function seatPos(r, c) { return { x: room.ox + 30 + c * DESK_DX + 12, y: DESK_TOP + r * DESK_DY + 18 }; }

  // その教室で有名な順の人（写真のある人を先に）
  const score = (n) => (n.pop || 0) * Math.log2(2 + (n.deg || 0));
  const faceOf = (n) => { const f = n && faces && faces.faces[n.id]; return f ? { sheet: f[0], i: f[1] } : null; };
  function roomPeople(roomId) {
    return data.nodes.filter((n) => n.rooms[0] === roomId && n.since)
      .sort((a, b) => ((faces && faces.faces[b.id]) ? 1 : 0) - ((faces && faces.faces[a.id]) ? 1 : 0) || score(b) - score(a));
  }
  // 教室の先生。世界の学校は docs/data/teachers.json の人（データが更新されても入れ替わらない）。
  // 日本の学校と、書いてある人が graph.json にいないときは、教室でいちばん有名な人
  function teacherFor(roomId) {
    const fixed = data.edition !== "jp" && data.teachers && data.teachers.world && data.teachers.world[roomId];
    if (fixed && byId().has(fixed)) return byId().get(fixed);
    return roomPeople(roomId)[0] || null;
  }
  function showClassroom(roomId) {
    scene = "classroom";
    root.dataset.scene = scene; // 教室の中では廊下のボタン（一覧・日本の学校へ）を隠す
    room.id = roomId;
    resize();
    room.phase = "enter";
    room.t = 0;
    room.zoom = 0;
    room.picked = null;
    root.classList.remove("zooming");
    canvas.style.transform = "";
    // その教室でいちばん有名な人が先生（教壇で黒板に年表を書いている）。
    // 生徒は次に有名な人たちで、前の席ほどデビューが古い人（黒板の年表と同じく、前が昔）
    // 先生は teacherFor で決める（職員室と同じ人。指示書 014）
    const tn = teacherFor(room.id);
    const people = roomPeople(room.id).filter((n) => n !== tn).slice(0, ROWS * COLS - 1);
    room.teacher = tn ? { n: tn, face: faceOf(tn), x: 0, dir: "up", mode: "write", t: 0, p: 0 } : null;
    people.sort((a, b) => a.since - b.since);
    room.seat = { r: ROWS - 1, c: COLS - 1 };
    room.students = [];
    let k = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (r === room.seat.r && c === room.seat.c) continue;
        const n = people[k++];
        if (!n) continue;
        room.students.push({ n, r, c, face: faceOf(n), dir: "up", turnAt: 0.2 + Math.random() * 0.5,
          backAt: 0, hair: ["#2a1d14", "#4a2e1a", "#1a1a1a", "#7a4a22", "#c9a25a"][Math.floor(Math.random() * 5)] });
      }
    }
    // 列ごとのデビュー年（左の壁に小さく書く）
    room.rowYears = [];
    for (let r = 0; r < ROWS; r++) {
      const ys = room.students.filter((q) => q.r === r).map((q) => q.n.since);
      room.rowYears.push(ys.length ? [Math.min(...ys), Math.max(...ys)] : null);
    }
    room.talkT = 1.6;
    room.clock = 0; // 教室に入ってからの時間（ふきだしの時間もこれで数える）
    room.said = new Map(); // 言った文と回数（同じ文は2回まで）
    room.log = []; // 出たふきだし（確認用）
    room.talkN = 0;
    room.types = new Map(); // 話題の種類ごとの回数
    room.pending = null;
    room.firstTurn = true;
    // 黒板の樹形図: 先生から始めて、そのあとは教室の有名な人の順に
    const order = room.students.map((q) => q.n).sort((a, b) => score(b) - score(a));
    room.centers = tn ? [tn, ...order] : order;
    room.treeK = 0;
    room.tree = room.centers.length ? makeTree(room.centers[0]) : null;
    const H = roomH();
    room.me = { x: room.ox + ROOM_W - 8, y: H - 2, tx: room.ox + ROOM_W - 8, ty: H - 2, dir: "up", step: 0, stepT: 0 };
    room.path = [
      { x: room.ox + ROOM_W - 8, y: seatPos(room.seat.r, room.seat.c).y + 4 },
      { x: seatPos(room.seat.r, room.seat.c).x, y: seatPos(room.seat.r, room.seat.c).y + 4 },
    ];
    buildClassroomLabels();
    placeSeatNames();
  }

  // 生徒の名前（いすの下に小さく）と黒板の上の札
  function placeSeatNames() {
    if (!overlay || scene !== "classroom") return;
    for (const el of overlay.querySelectorAll(".seat-name")) {
      const s = room.students[+el.dataset.k];
      if (!s) continue;
      const sp = seatPos(s.r, s.c);
      el.style.left = `${sp.x * scale}px`;
      el.style.top = `${(sp.y + room.oy + 5) * scale}px`;
      el.style.maxWidth = `${(DESK_DX - 2) * scale}px`;
      el.style.fontSize = `${Math.round(Math.min(14, Math.max(10, scale * 2.9)))}px`;
    }
    const cols = faces ? faces.cols : 16;
    for (const s of room.students) {
      if (!s.faceEl) continue;
      const sp = seatPos(s.r, s.c);
      const size = Math.round(13 * scale);
      const st = s.faceEl.style;
      st.width = st.height = `${size}px`;
      st.left = `${Math.round((sp.x - 6.5) * scale)}px`;
      st.top = `${Math.round((sp.y + room.oy - 19.5) * scale)}px`;
      st.backgroundSize = `${cols * size}px auto`;
      st.backgroundPosition = `-${(s.face.i % cols) * size}px -${Math.floor(s.face.i / cols) * size}px`;
    }
    for (const el of overlay.querySelectorAll(".row-era")) {
      const r = +el.dataset.r;
      el.style.left = `${(room.ox + 2) * scale}px`;
      el.style.top = `${(seatPos(r, 0).y + room.oy - 14) * scale}px`;
      el.style.fontSize = `${Math.round(Math.min(15, Math.max(11, scale * 3)))}px`;
    }
    if (room.dutyEl) {
      const st = room.dutyEl.style;
      const f = Math.round(Math.min(15, Math.max(10, scale * 3.2)));
      st.fontSize = `${f}px`;
      st.height = `${Math.round(36 * scale)}px`;
      st.left = `${Math.round((room.ox + ROOM_W - 32) * scale)}px`;
      st.top = `${Math.round((room.oy + 14) * scale)}px`;
      room.dutyW = (room.dutyEl.offsetWidth || 0) / scale + 2;
    }
    const t = overlay.querySelector(".board-title");
    if (t) {
      t.style.left = `${(room.ox + ROOM_W / 2) * scale}px`;
      t.style.top = `${(room.oy + 1) * scale}px`;
      t.style.fontSize = `${Math.round(Math.min(26, scale * 6.5))}px`;
    }
  }

  function buildClassroomLabels() {
    overlay.replaceChildren();
    const title = document.createElement("div");
    title.className = "board-title";
    // 日本の学校では黒板の画面と同じく「日本の〇〇の教室」と書く（世界の学校と見分けがつくように）
    title.textContent = `${data.edition === "jp" ? "日本の" : ""}${data.rooms.find((r) => r.id === room.id).name}の教室`;
    overlay.append(title);
    const skip = document.createElement("button");
    skip.className = "school-skip";
    skip.textContent = "黒板を見る →";
    skip.addEventListener("click", (e) => { e.stopPropagation(); finishToBoard(null); });
    overlay.append(skip);
    const back = document.createElement("button");
    back.className = "school-back";
    back.textContent = "← 廊下";
    back.addEventListener("click", (e) => { e.stopPropagation(); showCorridor(data, faces, room.id, onEnterRoom); });
    overlay.append(back);
    const tag = document.createElement("div");
    tag.className = "name-tag";
    tag.hidden = true;
    overlay.append(tag);
    room.students.forEach((s, k) => {
      const el = document.createElement("div");
      el.className = "seat-name";
      el.dataset.k = k;
      el.textContent = s.n.ja || s.n.name;
      overlay.append(el);
      // 顔は写真をそのままの画質で（ドット絵にしない）
      if (s.face) {
        const fe = document.createElement("div");
        fe.className = "seat-face";
        fe.dataset.k = k;
        fe.style.backgroundImage = `url(${sheetUrl(s.face.sheet)})`;
        overlay.append(fe);
        s.faceEl = fe;
      }
    });
    if (room.teacher && room.teacher.face) {
      const fe = document.createElement("div");
      fe.className = "seat-face";
      fe.style.backgroundImage = `url(${sheetUrl(room.teacher.face.sheet)})`;
      fe.hidden = true;
      overlay.append(fe);
      room.teacher.faceEl = fe;
    }
    if (room.teacher) {
      const tn = document.createElement("div");
      tn.className = "seat-name teacher-name";
      tn.textContent = `先生: ${room.teacher.n.ja || room.teacher.n.name}`;
      overlay.append(tn);
      room.teacher.nameEl = tn;
    }
    room.rowYears.forEach((ys, r) => {
      if (!ys) return;
      const el = document.createElement("div");
      el.className = "row-era";
      el.dataset.r = r;
      el.textContent = ys[0] === ys[1] ? `${ys[0]}年〜` : `${ys[0]}〜${String(ys[1]).slice(2)}年`;
      overlay.append(el);
    });
    for (let k = 0; k < 2; k++) {
      // ふきだしは2つまで同時に出す
      const speech = document.createElement("div");
      speech.className = "speech";
      speech.dataset.slot = k;
      speech.hidden = true;
      overlay.append(speech);
    }
    room.slots = [...overlay.querySelectorAll(".speech")].map((el) => ({ el, until: -1, who: null }));
    // 黒板の右端の日直（縦書き）。タップで名前を変えられる
    const duty = document.createElement("button");
    duty.className = "duty";
    duty.type = "button";
    duty.setAttribute("aria-label", "日直の名前を変える");
    const dh = document.createElement("span");
    dh.className = "duty-h";
    dh.textContent = "日直";
    const dn = document.createElement("span");
    dn.className = "duty-n";
    dn.textContent = dutyName();
    duty.append(dh, dn);
    duty.addEventListener("click", (e) => { e.stopPropagation(); openDutyEdit(); });
    overlay.append(duty);
    room.dutyEl = duty;
    buildTreeLabels();
    const sign = document.createElement("div");
    sign.className = "school-sign" + (data.edition === "jp" ? " jp" : "");
    sign.textContent = data.edition === "jp" ? "日本の学校" : "世界の学校";
    overlay.append(sign);
    const hint = document.createElement("div");
    hint.className = "school-hint";
    hint.textContent = "前の席ほどデビューが古い人。タップで名前、黒板で年表へ";
    overlay.append(hint);
  }

  function classroomTap(p) {
    p = { x: p.x, y: p.y - room.oy };
    // 黒板
    const onTeacher = room.teacher && Math.hypot(p.x - room.teacher.x, p.y - (TEACHER_Y - 14)) < 12;
    if (!onTeacher && p.y < 60 && p.x > room.ox + 30 && p.x < room.ox + ROOM_W - 30) return finishToBoard(room.picked);
    // 生徒
    let best = null;
    for (const s of room.students) {
      const sp = seatPos(s.r, s.c);
      const d = Math.hypot(p.x - sp.x, p.y - (sp.y - 8));
      if (d < 12 && (!best || d < best.d)) best = { s, d };
    }
    if (room.teacher) {
      const d = Math.hypot(p.x - room.teacher.x, p.y - (TEACHER_Y - 14));
      if (d < 14 && (!best || d < best.d)) best = { s: room.teacher, d, teacher: true };
    }
    const tag = overlay.querySelector(".name-tag");
    if (!best) { room.picked = null; tag.hidden = true; return; }
    room.picked = best.s.n.id;
    best.s.wave = 1;
    const sp = best.teacher ? { x: room.teacher.x, y: TEACHER_Y + 16 } : seatPos(best.s.r, best.s.c);
    tag.hidden = false;
    tag.replaceChildren();
    const b = document.createElement("b");
    b.textContent = best.s.n.name;
    const sm = document.createElement("small");
    const al = (best.s.n.albums || []).find((a) => a.t);
    sm.textContent = [best.s.n.since ? `${best.s.n.since}年〜` : "", al ? `『${al.t}』` : ""].filter(Boolean).join(" ");
    const go = document.createElement("button");
    go.textContent = "この人を中心に黒板を見る";
    go.addEventListener("click", (e) => { e.stopPropagation(); finishToBoard(best.s.n.id); });
    if (best.s.face) {
      // 名札には写真をそのまま（ドットにしない）
      const { tile, cols } = faces, f = best.s.face;
      const ph = document.createElement("div");
      ph.className = "tag-face";
      ph.style.backgroundImage = `url(${sheetUrl(f.sheet)})`;
      ph.style.backgroundPosition = `-${(f.i % cols) * tile}px -${Math.floor(f.i / cols) * tile}px`;
      tag.append(ph);
    }
    tag.append(b, sm, go);
    const half = 120;
    tag.style.left = `${Math.max(half, Math.min(root.clientWidth - half, sp.x * scale))}px`;
    tag.style.top = `${(sp.y + room.oy - 21) * scale}px`;
  }

  function finishToBoard(centerId) {
    if (room.phase === "zoom") return;
    room.phase = "zoom";
    room.t = 0;
    room.centerId = centerId;
    // 黒板に寄っていく
    overlay.replaceChildren();
    const ox = (room.ox + ROOM_W / 2) * scale;
    const oy = (room.oy + 32) * scale;
    canvas.style.transformOrigin = `${ox}px ${oy}px`;
    root.classList.add("zooming");
    requestAnimationFrame(() => { canvas.style.transform = "scale(4)"; });
    setTimeout(() => {
      stop();
      root.hidden = true;
      root.classList.remove("zooming");
      canvas.style.transform = "";
      if (onEnterRoom) onEnterRoom(room.id, centerId);
    }, 900);
  }

  function updateClassroom(dt) {
    room.t += dt;
    room.clock += dt;
    const me = room.me;
    if (room.phase === "enter") {
      // ドアから入る → みんながこっちを見る → 席へ歩く
      for (const s of room.students) if (room.t > s.turnAt) s.dir = "down";
      if (room.t > 0.6) {
        if (walk(me, dt)) {
          const nx = room.path.shift();
          if (nx) { me.tx = nx.x; me.ty = nx.y; } else { room.phase = "seated"; room.t = 0; me.dir = "up"; }
        }
      }
    } else if (room.phase === "seated") {
      // 席に着いたら、みんなが黒板の方を向く
      // クラスメイトはずっとこっちを向いている
      for (const s of room.students) s.dir = "down";
      if (room.t > 1.6 && !room.picked && !room.waitTap) room.waitTap = true;
    }
    for (const s of room.students) if (s.wave) s.wave = Math.max(0, s.wave - dt);
    updateTeacher(dt);
    updateTalk(dt);
  }

  // ---- 黒板の樹形図。先生が、真ん中の人の左に影響を受けた人、右に影響を与えた人を、本物のデータで書く
  const TEACHER_Y = 64;
  const NAME_S = 0.8, LINE_S = 0.75, ERASE_S = 2.6, KEEP_S = 15; // 名前を書く・線を引く・消す秒数、書き終えてから消すまで
  const adjCache = new WeakMap(), byIdCache = new WeakMap();
  function byId() {
    let m = byIdCache.get(data);
    if (!m) { m = new Map(data.nodes.map((n) => [n.id, n])); byIdCache.set(data, m); }
    return m;
  }
  // 人ごとのつながり（影響を受けた・与えた、メンバー、似ている）
  function adjOf() {
    let A = adjCache.get(data);
    if (A) return A;
    A = new Map();
    const B = byId();
    const get = (id) => { let a = A.get(id); if (!a) A.set(id, (a = { from: [], to: [], members: [], groups: [], similar: [] })); return a; };
    for (const e of data.edges || []) {
      if (e.type === "influence") { get(e.t).from.push(e.s); get(e.s).to.push(e.t); }
      else if (e.type === "member") {
        // メンバーの線は向きがそろっていないので、人（human）のほうを人、もう一方をバンドとして読む
        const ns = B.get(e.s), nt = B.get(e.t);
        if (!ns || !nt) continue;
        const ps = ns.human === true, pt = nt.human === true;
        if (ps === pt) continue;
        const [person, band] = ps ? [e.s, e.t] : [e.t, e.s];
        get(band).members.push(person); get(person).groups.push(band);
      }
      else if (e.type === "similar") { get(e.s).similar.push(e.t); get(e.t).similar.push(e.s); }
    }
    adjCache.set(data, A);
    return A;
  }
  const rel = (id) => adjOf().get(id) || { from: [], to: [], members: [], groups: [], similar: [] };
  const boardName = (n) => (data.edition === "jp" && n.ja ? n.ja : n.name);
  const talkName = (n) => n.ja || n.name;
  // アルバム名の後ろの「(Pink Floyd album)」のような見分け用の言葉は外す
  const albumTitle = (t) => String(t).replace(/\s*\((?:[^()]*\s)?(?:album|EP|soundtrack|mixtape|アルバム)\)$/i, "");
  function makeTree(n) {
    const B = byId(), a = rel(n.id), used = new Set([n.id]);
    const byPop = (ids) => ids.filter((id) => B.has(id)).sort((p, q) => (B.get(q).pop || 0) - (B.get(p).pop || 0));
    const take = (ids, kind, side, out) => {
      for (const id of byPop(ids)) { if (out.length >= 2) break; if (used.has(id)) continue; used.add(id); out.push({ id, n: B.get(id), kind, side }); }
    };
    const L = [], Rt = [];
    take(a.from, "influence", "L", L);
    take(a.to, "influence", "R", Rt);
    // 影響のつながりが足りないときは、バンドのメンバー（いたバンド）と、似ている人で補う
    take([...a.members, ...a.groups], "member", "L", L);
    take(a.similar, "similar", "L", L);
    take(a.similar, "similar", "R", Rt);
    take([...a.members, ...a.groups], "member", "R", Rt);
    const items = [...L.map((it, i) => ({ ...it, row: i })), ...Rt.map((it, i) => ({ ...it, row: i }))];
    items.sort((p, q) => p.row - q.row || (p.side === "L" ? -1 : 1));
    return { center: n, items, e: 0, total: NAME_S + items.length * (LINE_S + NAME_S), doneT: 0 };
  }
  // 黒板の中の場所（ドット）。右端は日直の分をあける。真ん中の人を上に、その下の左の列に影響を受けた人、右の列に影響を与えた人
  const boardFont = () => Math.round(Math.max(10, Math.min(16, scale * 3.6)));
  function boardGeom() {
    const L = room.ox + 33, Rr = room.ox + ROOM_W - 33 - (room.dutyW || 0), W = Rr - L;
    return { L, Rr, W, cx: L + W / 2, f: boardFont() };
  }
  // 名前の場所（x は真ん中、y は上の端）。高さは書き終えたときの大きさで決める（書いている途中で動かない）
  function layoutTree(G) {
    const tr = room.tree;
    const hc = tr.hc || 5;
    tr.y0 = 15 + hc + 0.8; // 幹の始まり
    const rowH = [0, 1].map((r) => Math.max(0, ...tr.items.filter((it) => it.row === r).map((it) => it.h || 5)));
    const t0 = tr.y0 + 2.2, t1 = t0 + rowH[0] + 1.6;
    for (const it of tr.items) {
      it.x = it.side === "L" ? G.L + G.W * 0.23 : G.L + G.W * 0.77;
      it.y = it.row ? t1 : t0;
    }
  }
  // 枝: 真ん中の人の下から幹をおろし、名前の高さで横へ（左右の列の内側の端まで）
  function branch(G, it) {
    const sg = it.side === "L" ? -1 : 1, tx = G.cx + sg * 2;
    const my = it.y + (it.h || 5) / 2, ex = it.x - sg * ((it.w || 10) / 2 + 1);
    return [[tx, room.tree.y0], [tx, my], [ex, my]];
  }
  function buildTreeLabels() {
    for (const el of overlay.querySelectorAll(".board-name")) el.remove();
    const tr = room.tree;
    if (!tr) return;
    const mk = (n, center) => {
      const el = document.createElement("div");
      el.className = "board-name" + (center ? " center" : "");
      el.dataset.id = n.id;
      el.dataset.full = boardName(n);
      // 書いた字（w）と、まだ書いていない字（r。見えないが場所はとる）
      const w = document.createElement("span"), r = document.createElement("span");
      w.className = "w"; r.className = "r";
      r.textContent = el.dataset.full;
      el.append(w, r);
      overlay.append(el);
      return el;
    };
    tr.el = mk(tr.center, true);
    for (const it of tr.items) it.el = mk(it.n, false);
  }
  // 名前を1文字ずつ書く。消しているときは、黒板消しが通ったところから消える
  function updateTreeLabels(G, sweep) {
    const tr = room.tree;
    if (!tr || !tr.el) return;
    const all = [{ el: tr.el, center: true, t0: 0 }, ...tr.items.map((it, k) => ({ el: it.el, it, t0: NAME_S + k * (LINE_S + NAME_S) + LINE_S }))];
    // 1) 大きさを決める → 2) 高さと幅を測る → 3) 場所を決める
    for (const a of all) {
      const st = a.el.style;
      st.fontSize = `${G.f}px`;
      st.maxWidth = `${Math.round((a.center ? G.W * 0.92 : G.W * 0.42) * scale)}px`;
    }
    for (const a of all) {
      const h = a.el.offsetHeight / scale, w = a.el.offsetWidth / scale;
      if (a.center) { tr.hc = h; tr.wc = w; } else { a.it.h = h; a.it.w = w; }
    }
    layoutTree(G);
    for (const a of all) {
      const x = a.center ? G.cx : a.it.x, y = a.center ? 15 : a.it.y;
      const full = Array.from(a.el.dataset.full);
      const k = Math.max(0, Math.min(full.length, Math.floor(((tr.e - a.t0) / NAME_S) * full.length + 0.001)));
      const gone = x < sweep;
      const text = gone ? "" : full.slice(0, k).join("");
      const rest = gone ? a.el.dataset.full : full.slice(k).join("");
      const [w, r] = a.el.children;
      if (w.textContent !== text) { w.textContent = text; r.textContent = rest; }
      a.el.classList.toggle("written", !!text);
      a.el.style.left = `${Math.round(x * scale)}px`;
      a.el.style.top = `${Math.round((y + room.oy) * scale)}px`;
    }
  }
  function nextTree() {
    room.treeK = (room.treeK + 1) % Math.max(1, room.centers.length);
    room.tree = makeTree(room.centers[room.treeK]);
    buildTreeLabels();
  }

  // 先生: 樹形図を書き、ときどき振り向いて生徒に話し、しばらくしたら消して別の人の樹形図を書く
  function updateTeacher(dt) {
    const T = room.teacher, tr = room.tree;
    if (!T) return;
    T.t += dt;
    if (T.mode === "write") {
      T.dir = "up";
      if (tr) tr.e = Math.min(tr.total, tr.e + dt);
      if (!tr || tr.e >= tr.total) { T.mode = "turn"; T.t = 0; }
    } else if (T.mode === "turn") {
      T.dir = "down";
      if (tr) tr.doneT += dt;
      if (T.t > 3.2) { T.mode = "pause"; T.t = 0; T.spoke = false; }
    } else if (T.mode === "pause") {
      T.dir = "up";
      if (tr) tr.doneT += dt;
      if (T.t > 4) {
        T.t = 0;
        T.mode = tr && tr.doneT > KEEP_S && room.centers.length > 1 ? "erase" : "turn";
      }
    } else if (T.mode === "erase") {
      T.dir = "up";
      if (T.t > ERASE_S) { nextTree(); T.mode = "write"; T.t = 0; }
    }
    if (T.mode === "turn" && !T.spoke) {
      T.spoke = true;
      const line = teacherLine();
      if (line) say(T, line, 3.0);
    }
  }

  // ---- 生徒の雑談。中身は graph.json の事実と、だれが言っても害のない学校の話だけ
  const REGION = { na: "北米", uk: "イギリス", eu: "ヨーロッパ", as: "アジア・オセアニア", la: "中南米・アフリカ" };
  const SCHOOL_TALK = [
    ["消しゴム貸して", "いいよ、はい"], ["次、体育だっけ？", "ううん、音楽だよ"], ["宿題やった？", "これからやる"],
    ["ノート見せて", "いいよ"], ["チャイム、もう鳴った？", "まだだよ"], ["黒板の字、見える？", "うん、見えるよ"],
    ["放課後、どうする？", "音楽室で練習しよう"], ["今日の給食、なんだろう", "カレーだといいな"],
    ["このプリント、後ろに回して", "はーい"], ["日直ってだれ？", () => `${dutyName()}だよ`],
  ];
  const AGREE = ["へえ、そうなんだ", "そうなんだね", "そうらしいよ", "うん、そうみたい"];
  const SINGLE_SCHOOL = ["あと何分で休み時間？", "教科書、忘れちゃった", "このあと音楽室だよね", "ペン、インク切れた"];
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const seen = (t) => room.said.get(t) || 0;
  const fresh = (...ts) => ts.every((t) => seen(t) < 2);
  // かけ合いの2人。答える人（B）を、たずねる人（A）のすぐ後ろの席から選ぶ。
  // 答えは短いので、後ろの人のふきだしは前の人のふきだしの下に収まって重ならない
  function pairOf(pool) {
    const back = pool.filter((b) => pool.some((a) => a.c === b.c && a.r === b.r - 1));
    if (back.length) { const B = pick(back); return [pool.find((a) => a.c === B.c && a.r === B.r - 1), B]; }
    const A = pick(pool);
    const near = pool.filter((q) => q !== A && Math.abs(q.r - A.r) + Math.abs(q.c - A.c) === 1);
    return near.length ? [A, pick(near)] : [A, null];
  }
  // 2人のかけ合い。B が自分のことを答える（事実だけ）。C は教室のほかの人か先生
  function pairLines(A, B) {
    const n = B.n, a = rel(n.id), Bm = byId(), out = [];
    const others = [room.teacher && room.teacher.n, ...room.students.map((q) => q.n)].filter((x) => x && x !== n && x !== A.n);
    const C = others.length ? pick(others) : null;
    const cal = C ? (C.albums || []).filter((x) => x.t && x.y) : [];
    if (cal.length) { const al = pick(cal); out.push([`${talkName(C)}の『${albumTitle(al.t)}』、聴いたことある？`, `もちろん。${al.y}年のだよね`, "album"]); }
    if (n.since && n.since_by === "release") out.push([`${talkName(n)}って、最初のレコードは何年？`, `${n.since}年だよ`, "year"]);
    else if (n.since && (n.since_by === "active" || n.since_by === "formed")) out.push([`${talkName(n)}って、何年から活動してるの？`, `${n.since}年からだよ`, "year"]);
    const fr = a.from.filter((id) => Bm.has(id));
    if (fr.length) out.push(["だれに影響を受けたの？", `${talkName(Bm.get(pick(fr)))}だよ`, "from"]);
    const to = a.to.filter((id) => Bm.has(id));
    if (to.length) out.push([`${talkName(Bm.get(pick(to)))}って、${talkName(n)}の影響を受けてるんだって`, pick(AGREE), "to"]);
    const sim = a.similar.filter((id) => Bm.has(id));
    if (sim.length) out.push([`${talkName(n)}と${talkName(Bm.get(pick(sim)))}って、よく一緒に聴かれるらしいよ`, pick(AGREE), "similar"]);
    const mem = a.members.filter((id) => Bm.has(id));
    if (mem.length >= 2) { const [m1, m2] = mem.slice().sort(() => Math.random() - 0.5); out.push([`${talkName(n)}のメンバーってだれ？`, `${talkName(Bm.get(m1))}や${talkName(Bm.get(m2))}だよ`, "member"]); }
    const grp = a.groups.filter((id) => Bm.has(id));
    if (grp.length) { const g = talkName(Bm.get(pick(grp))); out.push([`${g}にいたんだっけ？`, `うん、${g}のメンバーだよ`, "member"]); }
    if (data.edition !== "jp" && REGION[n.area] && (n.human === true || mem.length)) out.push([n.human === true ? "どこの出身？" : `${talkName(n)}って、どこのバンド？`, `${REGION[n.area]}だよ`, "area"]);
    const tr = room.tree;
    if (tr && tr.e >= tr.total) {
      const it = pick(tr.items);
      if (it && it.kind === "influence") {
        const cn = talkName(tr.center), on = talkName(it.n);
        out.push(it.side === "L" ? [`${cn}って、${on}に影響を受けたんだって`, "黒板に書いてあるね", "board"] : [`${on}は、${cn}の影響を受けたんだね`, "黒板に線が引いてあるね", "board"]);
      }
    }
    const st = pick(SCHOOL_TALK);
    out.push([st[0], typeof st[1] === "function" ? st[1]() : st[1], "school"]);
    return out;
  }
  function studentLine(s) {
    const n = s.n, lines = [];
    const al = (n.albums || []).filter((a) => a.t);
    if (al.length) lines.push([`『${albumTitle(pick(al).t)}』、聴いたことある？`, "album"]);
    if (n.since) lines.push([`${n.since}年から活動してるよ`, "year"]);
    const a = rel(n.id), Bm = byId();
    const fr = a.from.filter((id) => Bm.has(id)), to = a.to.filter((id) => Bm.has(id));
    if (fr.length) lines.push([`${talkName(Bm.get(pick(fr)))}に影響を受けたんだ`, "from"]);
    if (to.length) lines.push([`${talkName(Bm.get(pick(to)))}は、うちらの影響を受けてるらしい`, "to"]);
    lines.push([pick(SINGLE_SCHOOL), "school"]);
    return lines;
  }
  function teacherLine() {
    const rn = data.rooms.find((r) => r.id === room.id).name;
    const duty = dutyName();
    if (room.firstTurn) { room.firstTurn = false; const t = `日直の${duty}、号令！`; if (fresh(t)) return t; }
    const lines = [`今日は${rn}の歴史を黒板に書くぞ`, "前の席ほど、昔から活動している人だ", "黒板をタップすると年表が見られるぞ",
      `日直の${duty}、プリントを配ってくれ`, `日直の${duty}、号令！`];
    const tr = room.tree;
    if (tr && tr.e >= tr.total) {
      const cn = talkName(tr.center);
      const L = tr.items.filter((it) => it.side === "L" && it.kind === "influence"), Rt = tr.items.filter((it) => it.side === "R" && it.kind === "influence");
      if (L.length) lines.push(`${cn}は、${talkName(pick(L).n)}から影響を受けたんだ`);
      if (Rt.length) lines.push(`${cn}の影響を受けたのが、${talkName(pick(Rt).n)}だ`);
      if (tr.items.some((it) => it.kind !== "influence")) lines.push("点線は、似ている人やバンドの仲間だぞ");
    }
    const ok = lines.filter((t) => seen(t) < 2);
    return ok.length ? pick(ok) : null;
  }
  // 話題が偏らないように、まだ言っていない文のうち、使った回数の少ない種類から選ぶ
  function choose(cand, isNew, typeOf) {
    const pool = cand.filter(isNew).length ? cand.filter(isNew) : cand;
    const least = Math.min(...pool.map((c) => room.types.get(typeOf(c)) || 0));
    return pick(pool.filter((c) => (room.types.get(typeOf(c)) || 0) === least));
  }
  // ふきだしの出し方: かけ合い（2人）とひとこと（1人）を、この順にくり返す
  const TALK_PATTERN = ["pair", "one", "pair", "pair", "one"];
  function updateTalk(dt) {
    const now = room.clock;
    for (const sl of room.slots || []) if (!sl.el.hidden && now > sl.until) { sl.el.hidden = true; sl.who = null; }
    if (room.phase === "zoom") return;
    if (room.pending && now >= room.pending.at) {
      const p = room.pending;
      room.pending = null;
      say(p.who, p.text, 2.6, true);
    }
    room.talkT -= dt;
    if (room.talkT > 0 || room.pending) return;
    const free = (room.slots || []).filter((sl) => sl.el.hidden).length;
    const kind = TALK_PATTERN[room.talkN % TALK_PATTERN.length];
    if (free < (kind === "pair" ? 2 : 1)) { room.talkT = 0.3; return; }
    // 先生のふきだしが出ている間は、前の列の人は話さない（ふきだしが重ならないように）
    const busyT = (room.slots || []).some((sl) => !sl.el.hidden && sl.who === room.teacher);
    const pool = room.students.filter((q) => !(busyT && q.r === 0));
    if (!pool.length) { room.talkT = 0.5; return; }
    room.talkN++;
    for (let tries = 0; tries < 8; tries++) {
      if (kind === "pair") {
        const [A, B] = pairOf(pool);
        if (!B) continue;
        const cand = pairLines(A, B).filter(([x, y]) => fresh(x, y));
        if (!cand.length) continue;
        const [x, y, ty] = choose(cand, (c) => !seen(c[0]) && !seen(c[1]), (c) => c[2]);
        room.types.set(ty, (room.types.get(ty) || 0) + 1);
        say(A, x, 3.0);
        room.pending = { who: B, text: y, at: now + 1.3 };
        room.talkT = 3.6 + Math.random() * 1.2;
        return;
      }
      const A = pick(pool);
      const cand = studentLine(A).filter(([t]) => fresh(t));
      if (!cand.length) continue;
      const [t, ty] = choose(cand, (c) => !seen(c[0]), (c) => c[1]);
      room.types.set(ty, (room.types.get(ty) || 0) + 1);
      say(A, t, 2.6);
      room.talkT = 2.4 + Math.random();
      return;
    }
    room.talkT = 1;
  }
  function say(who, text, sec, reply = false) {
    if (!room.slots) return false;
    const sl = room.slots.find((q) => q.el.hidden);
    if (!sl) return false;
    const isT = who === room.teacher;
    // 先生のふきだしは黒板の下（黒板の名前を隠さないように）、生徒は頭の上
    const p = isT ? { x: room.teacher.x, y: 53 } : (() => { const q = seatPos(who.r, who.c); return { x: q.x, y: q.y - 22 }; })();
    sl.el.textContent = text;
    sl.el.hidden = false;
    sl.el.classList.toggle("teacher", isT);
    sl.until = room.clock + sec;
    sl.who = who;
    const half = 110;
    sl.el.style.left = `${Math.max(half, Math.min(root.clientWidth - half, p.x * scale))}px`;
    let top = (p.y + room.oy) * scale;
    sl.el.style.top = `${top}px`;
    // もう1つのふきだしと重なるときは、その上に積む
    const other = room.slots.find((q) => q !== sl && !q.el.hidden);
    if (other) {
      const a = sl.el.getBoundingClientRect(), b = other.el.getBoundingClientRect();
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox > 0 && oy > 0) {
        top -= isT ? 0 : a.bottom - b.top + 4;
        sl.el.style.top = `${Math.max(a.height + 2, top)}px`;
      }
    }
    room.said.set(text, seen(text) + 1);
    room.log.push({ t: +room.clock.toFixed(2), who: isT ? "teacher" : who.n.id, text, reply });
    return true;
  }

  // ---- 日直。名前はこの端末だけに残す（localStorage）。どこにも送らない
  const DUTY_KEY = "school.duty";
  const DUTY_NAMES = [
    "コードエフ・ムリ", "カポ・ドコイッタ", "アンプ・ツケワスレ", "チューニング・マダ", "ゲンキレ・マシタ", "ピック・ナクシタ",
    "ドラム・タタキスギ", "ネオキ・デ・ロック", "シールド・ミジカスギ", "メトロノーム・ムシ", "ハモリ・ハズレ", "フルテン・ダイスキ",
    "スタジオ・チコク", "ソロ・ナガスギ", "ベース・キコエナイ", "カウント・ワスレタ", "リフ・オモイダセナイ", "テンポ・ハシリギミ",
    "ストラップ・ユルユル", "セットリスト・マダ", "ハウリング・オコシタ", "オンプ・ヨメナイ", "イントロ・ナガイ",
  ];
  const DUTY_MAX = 10;
  const clip = (t) => Array.from(String(t || "").trim()).slice(0, DUTY_MAX).join("");
  const store = {
    get() { try { return window.localStorage.getItem(DUTY_KEY); } catch (_) { return null; } },
    set(v) { try { window.localStorage.setItem(DUTY_KEY, v); } catch (_) { /* 保存できなくても動く */ } },
  };
  let dutyMem = null;
  function dutyName() {
    if (dutyMem) return dutyMem;
    const v = clip(store.get());
    dutyMem = v || pick(DUTY_NAMES);
    if (!v) store.set(dutyMem);
    return dutyMem;
  }
  function setDuty(v) {
    const t = clip(v);
    if (!t) return;
    dutyMem = t;
    store.set(t);
    const dn = room.dutyEl && room.dutyEl.querySelector(".duty-n");
    if (dn) dn.textContent = t;
    placeSeatNames();
  }
  function openDutyEdit() {
    if (overlay.querySelector(".duty-edit")) return;
    const box = document.createElement("div");
    box.className = "duty-edit";
    box.setAttribute("role", "dialog");
    const h = document.createElement("label");
    h.textContent = `日直の名前（${DUTY_MAX}文字まで）`;
    const inp = document.createElement("input");
    inp.type = "text";
    inp.maxLength = DUTY_MAX;
    inp.value = dutyName();
    inp.autocomplete = "off";
    h.append(inp);
    const row = document.createElement("div");
    row.className = "duty-buttons";
    const mkb = (label, cls, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = label; b.addEventListener("click", (e) => { e.stopPropagation(); fn(); }); row.append(b); return b; };
    const close = () => box.remove();
    mkb("おまかせ", "duty-auto", () => { const now = inp.value; const c = DUTY_NAMES.filter((x) => x !== now); inp.value = pick(c); });
    mkb("やめる", "duty-cancel", close);
    mkb("決める", "duty-ok", () => { setDuty(inp.value); close(); });
    inp.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { setDuty(inp.value); close(); } else if (e.key === "Escape") close();
    });
    box.addEventListener("pointerdown", (e) => e.stopPropagation());
    box.append(h, row);
    overlay.append(box);
    inp.focus();
    inp.select();
  }

  function drawClassroom() {
    const ox = room.ox;
    const H = roomH();
    px(0, 0, VW, canvas.height, "#2b2219");
    ctx.save();
    ctx.translate(0, room.oy);
    // 壁と床
    px(ox, 0, ROOM_W, 66, C.wall);
    px(ox, 62, ROOM_W, 4, C.wainscot);
    px(ox, 66, ROOM_W, H - 66, C.floor);
    let gap = 5;
    for (let y = 68; y < H; y += gap) { px(ox, y, ROOM_W, 1, C.floorLine); gap += 0.6; }
    // 黒板
    px(ox + 28, 10, ROOM_W - 56, 44, C.doorFrame);
    px(ox + 31, 13, ROOM_W - 62, 38, C.board);
    px(ox + 31, 13, ROOM_W - 62, 2, C.boardDark);
    // チョークの樹形図（先生が書いていく）。似ている人・メンバーは点線
    const T = room.teacher, tr = room.tree;
    const G = boardGeom();
    const erasing = T && T.mode === "erase";
    const sweep = erasing ? G.L - 6 + (G.W + 12) * Math.min(1, T.t / ERASE_S) : -1e9;
    let tip = null;
    if (tr) {
      ctx.fillStyle = C.chalk;
      tr.items.forEach((it, k) => {
        const st = NAME_S + k * (LINE_S + NAME_S);
        const part = Math.max(0, Math.min(1, (tr.e - st) / LINE_S));
        if (part > 0 && it.y != null) {
          // 折れ線を、長さの割合だけ引く
          const pts = branch(G, it);
          let len = 0;
          for (let i = 1; i < pts.length; i++) len += Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]);
          let left = len * part, d = 0;
          for (let i = 1; i < pts.length && left > 0; i++) {
            const [x1, y1] = pts[i - 1], [x2, y2] = pts[i];
            const seg = Math.abs(x2 - x1) + Math.abs(y2 - y1);
            const u = Math.min(1, left / Math.max(0.001, seg));
            const n = Math.max(1, Math.round(seg * u));
            for (let j = 0; j <= n; j++, d++) {
              if (it.kind !== "influence" && d % 3 === 2) continue; // 似ている人・メンバーは点線
              const xx = Math.round(x1 + ((x2 - x1) * u * j) / n), yy = Math.round(y1 + ((y2 - y1) * u * j) / n);
              if (xx >= sweep) ctx.fillRect(xx, yy, 1, 1);
            }
            if (part < 1) tip = { x: x1 + (x2 - x1) * u };
            left -= seg;
          }
        }
        const ns = st + LINE_S;
        if (tr.e > ns && tr.e < ns + NAME_S && it.x != null) tip = { x: it.x };
      });
      if (tr.e < NAME_S) tip = { x: G.cx };
    }
    updateTreeLabels(G, sweep);
    // 黒板消し（消している間は先生が持って動かす）
    if (erasing) px(sweep - 7, 22 + Math.round(Math.sin(T.t * 14) * 6), 14, 4, "#c9b48a");
    else px(ox + ROOM_W - 60, 51, 14, 3, "#c9b48a");
    // 先生（書いている間はチョークの先へ、消している間は黒板消しと一緒に動く。話すときは樹形図の真ん中に立つ）
    if (T) {
      const target = erasing ? Math.max(G.L, Math.min(G.Rr, sweep)) : T.mode === "write" && tip ? tip.x - 6 : G.cx;
      T.x = T.x ? T.x + (target - T.x) * 0.12 : target;
      if (T.nameEl) {
        T.nameEl.style.left = `${T.x * scale}px`;
        T.nameEl.style.top = `${(TEACHER_Y + 8 + room.oy) * scale}px`;
        T.nameEl.style.fontSize = `${Math.round(Math.min(14, Math.max(10, scale * 2.9)))}px`;
      }
      drawPerson(T.x, TEACHER_Y, { dir: T.dir, coat: C.coat, arm: T.mode === "write" || erasing ? "up" : null, face: T.face, hair: "#3a3a3a" });
      if (T.faceEl) {
        const show = T.dir === "down";
        if (T.faceEl.hidden === show) T.faceEl.hidden = !show;
        if (show) {
          const size = Math.round(13 * scale);
          const cols = faces ? faces.cols : 16;
          const st = T.faceEl.style;
          st.width = st.height = `${size}px`;
          st.left = `${Math.round((T.x - 6.5) * scale)}px`;
          st.top = `${Math.round((TEACHER_Y - 26.5 + room.oy) * scale)}px`;
          st.backgroundSize = `${cols * size}px auto`;
          st.backgroundPosition = `-${(T.face.i % cols) * size}px -${Math.floor(T.face.i / cols) * size}px`;
        }
      }
    }
    // 先生の机（先生の手前）
    px(ox + ROOM_W / 2 - 22, 62, 44, 8, C.deskDark);
    px(ox + ROOM_W / 2 - 22, 62, 44, 3, C.desk);
    // ドア（右下）
    px(ox + ROOM_W - 4, H - 40, 4, 40, C.doorFrame);
    // 机と生徒
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const sp = seatPos(r, c);
        const s = room.students.find((q) => q.r === r && q.c === c);
        // いす（後ろ）
        px(sp.x - 6, sp.y - 20, 12, 4, C.chair);
        if (s) {
          const bob = s.wave ? Math.round(Math.sin(s.wave * 20)) : 0;
          drawPerson(sp.x, sp.y + bob, { seated: true, dir: s.dir, face: s.face, hair: s.hair });
          if (s.faceEl) {
            const show = s.dir === "down";
            if (s.faceEl.hidden === show) s.faceEl.hidden = !show;
            s.faceEl.style.transform = bob ? `translateY(${bob * scale}px)` : "";
          }
          if (room.picked === s.n.id) { ctx.strokeStyle = "#f3d86b"; ctx.strokeRect(sp.x - 7.5, sp.y - 20.5, 15, 21); }
        }
        // 机（こっち向きなので手前）
        px(sp.x - 10, sp.y - 1, 20, 6, C.deskDark);
        px(sp.x - 10, sp.y - 1, 20, 2, C.desk);
      }
    }
    // 自分
    const me = room.me;
    const seated = room.phase !== "enter";
    if (seated) {
      const sp = seatPos(room.seat.r, room.seat.c);
      drawPerson(sp.x, sp.y, { seated: true, dir: "up", player: true });
    } else {
      drawPerson(me.x, me.y, { dir: me.dir, step: me.step, player: true });
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- 職員室（指示書 014）
  // 先生だけがいる部屋。先生は自分の机に座っている。押すと「教室へ行く」「黒板で見る」「特別授業」
  let handlers = {}; // app.js から: special(id), classroom(room), board(room, id), lesson(id)
  const staff = { list: [], cols: 5, rows: 2, W: 260, ox: 0, oy: 0, slots: null, log: [], said: new Map(), talkT: 2, clock: 0, pending: null, ring: 0, picked: null };
  const STAFF_DX = 50, STAFF_DY = 46, STAFF_TOP = 74;
  const COATS = { rock: "#5b4a3a", blues: "#2e3a5a", jazz: "#3a2e4a", soul: "#6a3030", hiphop: "#2a2a2a", pop: "#7a3a5a",
    electronic: "#2e4a4a", folk: "#5a5030", reggae: "#2e5a3a", classical: "#1e1e24" };
  function staffLayout(portrait) {
    staff.cols = portrait ? 2 : 5;
    staff.rows = Math.ceil(Math.max(1, staff.list.length) / staff.cols);
    staff.W = 36 + staff.cols * STAFF_DX + 14;
  }
  const staffH = () => STAFF_TOP + staff.rows * STAFF_DY + 6;
  function staffSeat(k) { const c = k % staff.cols, r = Math.floor(k / staff.cols); return { x: staff.ox + 36 + c * STAFF_DX + STAFF_DX / 2 - 4, y: STAFF_TOP + r * STAFF_DY + 18 }; }
  function showStaffRoom(d, f) {
    data = d;
    setup();
    if (f && f !== faces) loadFaces(f);
    root.hidden = false;
    scene = "staff";
    root.dataset.scene = "classroom"; // 廊下のボタンを隠す（教室と同じ）
    canvas.style.transform = "";
    root.classList.remove("zooming");
    // 開いている教室の先生だけ（教室の先生と同じ人）
    staff.list = data.rooms.filter((r) => r.count >= 12).map((r) => ({ room: r, n: teacherFor(r.id) })).filter((q) => q.n)
      .map((q) => ({ ...q, face: faceOf(q.n), wave: 0 }));
    staff.log = []; staff.said = new Map(); staff.types = new Map(); staff.talkT = 1.4; staff.clock = 0; staff.pending = null; staff.ring = 0; staff.picked = null; staff.talkN = 0;
    resize();
    buildStaffLabels();
    placeStaffLabels();
    start();
  }
  function buildStaffLabels() {
    overlay.replaceChildren();
    const title = document.createElement("div");
    title.className = "board-title";
    title.textContent = `${data.edition === "jp" ? "日本の学校の" : ""}職員室`;
    overlay.append(title);
    const back = document.createElement("button");
    back.className = "school-back";
    back.textContent = "← 廊下";
    back.addEventListener("click", (e) => { e.stopPropagation(); if (handlers.special) handlers.special(null); });
    overlay.append(back);
    staff.list.forEach((q, k) => {
      const el = document.createElement("div");
      el.className = "seat-name staff-name";
      el.dataset.k = k;
      const b = document.createElement("b");
      b.textContent = q.n.ja || q.n.name;
      const sm = document.createElement("small");
      sm.textContent = `${q.room.name}の先生`;
      el.append(b, sm);
      overlay.append(el);
      if (q.face) {
        const fe = document.createElement("div");
        fe.className = "seat-face";
        fe.style.backgroundImage = `url(${sheetUrl(q.face.sheet)})`;
        overlay.append(fe);
        q.faceEl = fe;
      }
    });
    for (let k = 0; k < 2; k++) {
      const sp = document.createElement("div");
      sp.className = "speech";
      sp.hidden = true;
      overlay.append(sp);
    }
    staff.slots = [...overlay.querySelectorAll(".speech")].map((el) => ({ el, until: -1, who: null }));
    const menu = document.createElement("div");
    menu.className = "staff-menu";
    menu.hidden = true;
    menu.addEventListener("pointerdown", (e) => e.stopPropagation());
    overlay.append(menu);
    const sign = document.createElement("div");
    sign.className = "school-sign" + (data.edition === "jp" ? " jp" : "");
    sign.textContent = data.edition === "jp" ? "日本の学校" : "世界の学校";
    overlay.append(sign);
    const hint = document.createElement("div");
    hint.className = "school-hint";
    hint.textContent = "先生を押すと、教室・黒板・特別授業へ行けます";
    overlay.append(hint);
  }
  function placeStaffLabels() {
    if (!overlay || scene !== "staff") return;
    const cols = faces ? faces.cols : 16;
    for (const el of overlay.querySelectorAll(".staff-name")) {
      const sp = staffSeat(+el.dataset.k);
      el.style.left = `${sp.x * scale}px`;
      el.style.top = `${(sp.y + staff.oy + 9) * scale}px`;
      el.style.maxWidth = `${(STAFF_DX - 2) * scale}px`;
      el.style.fontSize = `${Math.round(Math.min(14, Math.max(10, scale * 2.9)))}px`;
    }
    staff.list.forEach((q, k) => {
      if (!q.faceEl) return;
      const sp = staffSeat(k), size = Math.round(13 * scale), st = q.faceEl.style;
      st.width = st.height = `${size}px`;
      st.left = `${Math.round((sp.x - 6.5) * scale)}px`;
      st.top = `${Math.round((sp.y + staff.oy - 19.5 + (q.wave ? Math.round(Math.sin(q.wave * 20)) : 0)) * scale)}px`;
      st.backgroundSize = `${cols * size}px auto`;
      st.backgroundPosition = `-${(q.face.i % cols) * size}px -${Math.floor(q.face.i / cols) * size}px`;
    });
    const t = overlay.querySelector(".board-title");
    if (t) {
      t.style.left = `${(staff.ox + staff.W / 2) * scale}px`;
      t.style.top = `${(staff.oy + 1) * scale}px`;
      t.style.fontSize = `${Math.round(Math.min(26, scale * 6.5))}px`;
    }
  }
  // 先生を押したときの選択肢
  function staffTap(p) {
    p = { x: p.x, y: p.y - staff.oy };
    let best = null;
    staff.list.forEach((q, k) => {
      const sp = staffSeat(k);
      const dd = Math.hypot(p.x - sp.x, p.y - (sp.y - 8));
      if (dd < 18 && (!best || dd < best.d)) best = { q, k, d: dd };
    });
    const menu = overlay.querySelector(".staff-menu");
    if (!best) { menu.hidden = true; staff.picked = null; return; }
    openStaffMenu(best.q, best.k);
  }
  function openStaffMenu(q, k) {
    const menu = overlay.querySelector(".staff-menu");
    staff.picked = q.n.id;
    q.wave = 1;
    menu.replaceChildren();
    const b = document.createElement("b");
    b.textContent = q.n.ja || q.n.name;
    const sm = document.createElement("small");
    sm.textContent = `${q.room.name}の教室の先生`;
    menu.append(b, sm);
    const mk = (label, cls, fn) => { const x = document.createElement("button"); x.type = "button"; x.className = cls; x.textContent = label; x.addEventListener("click", (e) => { e.stopPropagation(); fn(); }); menu.append(x); };
    mk("教室へ行く", "to-room", () => handlers.classroom && handlers.classroom(q.room.id));
    mk("黒板で見る", "to-board", () => handlers.board && handlers.board(q.room.id, q.n.id));
    if (data.lessons && data.lessons.includes(q.n.id)) mk("特別授業", "to-lesson", () => handlers.lesson && handlers.lesson(q.n.id));
    mk("閉じる", "close", () => { menu.hidden = true; staff.picked = null; });
    menu.hidden = false;
    const sp = staffSeat(k);
    const half = 120;
    menu.style.left = `${Math.max(half, Math.min(root.clientWidth - half, sp.x * scale))}px`;
    menu.style.top = `${(sp.y + staff.oy - 21) * scale}px`;
  }
  // 先生同士の会話。006 の雑談と同じ決まり（graph.json の事実と、だれが言っても害のない職員室の話だけ）
  const STAFF_TALK = [["お茶、いれましょうか", "ありがとうございます"], ["電話、鳴ってますよ", "あ、出ます"], ["出席簿、どこでしたっけ", "机の上ですよ"],
    ["プリント、刷っておきますね", "助かります"], ["次の授業、何時間目でしたっけ", "3時間目です"], ["今日の日直、だれでしたっけ", () => `${dutyName()}ですよ`]];
  const sseen = (t) => staff.said.get(t) || 0;
  function staffPair(A, B) {
    const out = [], a = rel(A.n.id), nmA = talkName(A.n), nmB = talkName(B.n);
    if (a.from.includes(B.n.id)) out.push([`${nmA}は、${nmB}先生から影響を受けたんですよ`, "黒板にも線が引いてありますね", "inf"]);
    if (a.to.includes(B.n.id)) out.push([`${nmB}先生は、${nmA}の影響を受けたそうですね`, "ええ、そう書いてあります", "inf"]);
    if (a.similar.includes(B.n.id)) out.push([`${nmA}と${nmB}先生、よく一緒に聴かれるらしいですよ`, "そうみたいですね", "sim"]);
    const al = (B.n.albums || []).filter((x) => x.t && x.y);
    if (al.length) { const x = pick(al); out.push([`${nmB}先生の『${albumTitle(x.t)}』は、${x.y}年でしたね`, `ええ、${x.y}年です`, "album"]); }
    out.push([`${nmB}先生の教室は、何組でしたっけ`, `${B.room.count}組です`, "room"]);
    if (B.n.since) out.push([`${nmB}先生は、何年からでしたっけ`, `${B.n.since}年からです`, "year"]);
    const st = pick(STAFF_TALK);
    out.push([st[0], typeof st[1] === "function" ? st[1]() : st[1], "school"]);
    return out.filter(([x, y]) => sseen(x) < 2 && sseen(y) < 2);
  }
  function staffSay(q, text, sec, reply = false) {
    const sl = staff.slots && staff.slots.find((x) => x.el.hidden);
    if (!sl) return false;
    const k = staff.list.indexOf(q), sp = staffSeat(k);
    sl.el.textContent = text;
    sl.el.hidden = false;
    sl.el.classList.remove("teacher");
    sl.until = staff.clock + sec;
    sl.who = q;
    const half = 110;
    sl.el.style.left = `${Math.max(half, Math.min(root.clientWidth - half, sp.x * scale))}px`;
    let top = (sp.y - 22 + staff.oy) * scale;
    sl.el.style.top = `${top}px`;
    const other = staff.slots.find((x) => x !== sl && !x.el.hidden);
    if (other) {
      const a = sl.el.getBoundingClientRect(), b = other.el.getBoundingClientRect();
      if (Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)) {
        top -= a.bottom - b.top + 4;
        sl.el.style.top = `${Math.max(a.height + 2, top)}px`;
      }
    }
    staff.said.set(text, sseen(text) + 1);
    staff.log.push({ t: +staff.clock.toFixed(2), who: q.n.id, text, reply });
    return true;
  }
  function updateStaff(dt) {
    staff.clock += dt;
    for (const q of staff.list) if (q.wave) q.wave = Math.max(0, q.wave - dt);
    // 黒電話は、ときどき鳴りっぱなしになる
    staff.ring = (staff.clock % 14) < 3 ? 1 : 0;
    for (const sl of staff.slots || []) if (!sl.el.hidden && staff.clock > sl.until) { sl.el.hidden = true; sl.who = null; }
    if (staff.pending && staff.clock >= staff.pending.at) { const p = staff.pending; staff.pending = null; staffSay(p.who, p.text, 2.6, true); }
    staff.talkT -= dt;
    if (staff.talkT > 0 || staff.pending || staff.list.length < 2) return;
    if ((staff.slots || []).filter((x) => x.el.hidden).length < 2) { staff.talkT = 0.3; return; }
    for (let tries = 0; tries < 8; tries++) {
      const k = Math.floor(Math.random() * staff.list.length);
      // 隣の机の先生と話す（右か下、なければ左か上）
      const nb = [k + 1, k + staff.cols, k - 1, k - staff.cols].filter((j) => j >= 0 && j < staff.list.length && (j === k + staff.cols || j === k - staff.cols || Math.floor(j / staff.cols) === Math.floor(k / staff.cols)));
      if (!nb.length) continue;
      const A = staff.list[k], B = staff.list[pick(nb)];
      const cand = staffPair(A, B);
      if (!cand.length) continue;
      const fresh2 = cand.filter(([x, y]) => !sseen(x) && !sseen(y));
      const pool = fresh2.length ? fresh2 : cand;
      const least = Math.min(...pool.map((c) => staff.types.get(c[2]) || 0));
      const [x, y, ty] = pick(pool.filter((c) => (staff.types.get(c[2]) || 0) === least));
      staff.types.set(ty, (staff.types.get(ty) || 0) + 1);
      staffSay(A, x, 3.0);
      staff.pending = { who: B, text: y, at: staff.clock + 1.3 };
      staff.talkT = 3.4 + Math.random() * 1.4;
      return;
    }
    staff.talkT = 1;
  }
  // 机の上の、ジャンルに合う散らかり方
  function deskClutter(id, x, y, t) {
    const L = x - 16, Rx = x + 6; // 机の左と右のあたり
    switch (id) {
      case "rock": px(Rx, y - 9, 2, 8, "#6b4a2b"); px(Rx - 2, y - 4, 6, 4, C.guitar); px(Rx + 1, y - 11, 2, 2, "#2a1d14"); px(L + 2, y - 1, 2, 1, "#e2b84a"); px(L + 5, y - 1, 2, 1, "#d8402e"); break;
      case "blues": px(Rx, y - 2, 7, 2, "#9aa0a8"); px(Rx, y - 2, 7, 1, "#c8ccd2"); px(L + 2, y - 4, 2, 4, "#c9b48a"); break;
      case "jazz": px(Rx - 1, y - 3, 8, 2, "#e2b84a"); px(Rx + 6, y - 5, 3, 5, "#e2b84a"); px(Rx + 1, y - 5, 1, 2, "#b8902a"); px(L + 1, y - 2, 6, 2, "#f4f1e6"); break;
      case "soul": px(Rx - 1, y - 2, 9, 2, "#111"); px(Rx + 2, y - 2, 3, 1, "#d8402e"); px(L + 1, y - 2, 6, 2, "#c9a25a"); break;
      case "hiphop": px(Rx, y - 3, 8, 3, "#333"); px(Rx + 2, y - 3, 4, 1, "#111"); px(Rx + 3, y - 2, 2, 1, "#ddd"); px(L + 1, y - 5, 6, 1, "#222"); px(L + 1, y - 5, 1, 4, "#222"); px(L + 6, y - 5, 1, 4, "#222"); break;
      case "pop": px(Rx + 2, y - 9, 2, 8, "#444"); px(Rx + 1, y - 11, 4, 3, "#bbb"); px(L + 1, y - 2, 5, 2, "#ff7ac0"); break;
      case "electronic": px(Rx - 2, y - 3, 11, 3, "#2a2a2a"); for (let k = 0; k < 5; k++) px(Rx - 1 + k * 2, y - 2, 1, 2, "#f4f1e6"); px(Rx + 7, y - 3, 1, 1, ((t / 400) | 0) % 2 ? "#ff4040" : "#40ff60"); break;
      case "folk": px(Rx, y - 2, 6, 2, "#9aa0a8"); px(L, y - 6, 6, 6, "#c08a4a"); px(L + 2, y - 4, 2, 2, "#2a1d14"); break;
      case "reggae": px(Rx, y - 6, 6, 6, "#3a7a3a"); px(Rx, y - 6, 6, 2, "#e2b84a"); px(Rx, y - 2, 6, 2, "#d8402e"); px(L + 1, y - 2, 6, 2, "#2e7a3a"); break;
      case "classical": px(L, y - 2, 8, 2, "#f4f1e6"); for (let k = 0; k < 4; k++) px(L + 1 + k * 2, y - 2, 1, 1, "#222"); px(Rx + 2, y - 7, 5, 7, "#5a3a20"); px(Rx + 4, y - 7 + (((t / 500) | 0) % 2), 1, 5, "#e2b84a"); break;
      default: px(L + 1, y - 2, 6, 2, "#f4f1e6");
    }
    // どの机にも: 湯のみ（湯気つき）と出席簿
    px(x - 2, y - 3, 3, 3, "#5d7757"); px(x - 2, y - 3, 3, 1, "#7d9a77");
    if (((t / 600) | 0) % 2) px(x - 1, y - 5, 1, 1, "#ffffff88");
    px(x + 1, y - 1, 5, 1, "#2e4a8a");
  }
  function drawStaff(now) {
    const ox = staff.ox, H = staffH();
    px(0, 0, VW, canvas.height, "#2b2219");
    ctx.save();
    ctx.translate(0, staff.oy);
    // 壁、窓、予定表、時計、床
    px(ox, 0, staff.W, 60, C.wall);
    px(ox, 56, staff.W, 4, C.wainscot);
    px(ox, 60, staff.W, H - 60, "#a8865a");
    let gap = 5;
    for (let y = 62; y < H; y += gap) { px(ox, y, staff.W, 1, "#8f7048"); gap += 0.6; }
    px(ox + 10, 12, 40, 30, "#f4f1e6"); px(ox + 12, 14, 36, 26, C.sky); px(ox + 29, 14, 2, 26, "#f4f1e6"); px(ox + 12, 26, 36, 2, "#f4f1e6"); // 窓
    const bw = Math.min(110, staff.W - 110);
    px(ox + staff.W / 2 - bw / 2, 12, bw, 32, "#9a9a9a"); px(ox + staff.W / 2 - bw / 2 + 2, 14, bw - 4, 28, "#fbfbf6"); // 予定表（白板）
    for (let k = 0; k < 4; k++) px(ox + staff.W / 2 - bw / 2 + 6, 18 + k * 6, bw - 12, 1, "#9ab0d0");
    px(ox + staff.W - 28, 14, 12, 12, "#3a2716"); px(ox + staff.W - 27, 15, 10, 10, "#f8f6ee"); px(ox + staff.W - 22, 16, 1, 5, "#222"); px(ox + staff.W - 22, 20, 3, 1, "#222"); // 時計
    // 戸棚と黒電話とポット（左の壁ぎわ）
    px(ox + 4, 62, 24, 12, "#7a5230"); px(ox + 4, 62, 24, 2, "#9c6f40");
    const shake = staff.ring ? (((now / 60) | 0) % 2 ? 1 : -1) : 0;
    px(ox + 7 + shake, 56, 10, 6, "#111"); px(ox + 8 + shake, 55, 8, 2, "#222"); px(ox + 10 + shake, 58, 4, 3, "#e0e0e0");
    if (staff.ring) { px(ox + 4, 52, 2, 1, "#222"); px(ox + 18, 52, 2, 1, "#222"); px(ox + 3, 55, 1, 2, "#222"); px(ox + 20, 55, 1, 2, "#222"); }
    px(ox + 20, 55, 6, 7, "#d0d0c8"); px(ox + 21, 54, 4, 1, "#888");
    // 先生と机
    staff.list.forEach((q, k) => {
      const sp = staffSeat(k);
      px(sp.x - 6, sp.y - 20, 12, 4, C.chair);
      const bob = q.wave ? Math.round(Math.sin(q.wave * 20)) : 0;
      drawPerson(sp.x, sp.y + bob, { seated: true, dir: "down", face: q.face, coat: COATS[q.room.id] || C.coat, hair: "#3a3a3a" });
      px(sp.x - 20, sp.y - 1, 40, 7, C.deskDark);
      px(sp.x - 20, sp.y - 1, 40, 2, C.desk);
      deskClutter(q.room.id, sp.x, sp.y - 1, now);
      if (staff.picked === q.n.id) { ctx.strokeStyle = "#f3d86b"; ctx.strokeRect(sp.x - 7.5, sp.y - 20.5, 15, 21); }
    });
    // 入口（右下）
    px(ox + staff.W - 4, H - 40, 4, 40, C.doorFrame);
    ctx.restore();
    placeStaffLabels();
  }

  // ---------------------------------------------------------------- 共通
  function onTap(ev) {
    const p = toVirtual(ev);
    if (scene === "classroom") classroomTap(p); // 廊下は gestureDown〜gestureUp で受ける
    else if (scene === "staff") staffTap(p);
  }

  let timeScale = 1; // 確認用（tests/）に時間を速める
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0) * timeScale;
    last = now;
    if (scene === "corridor") { updateCorridor(dt); drawCorridor(now); }
    else if (scene === "classroom") { updateClassroom(dt); drawClassroom(); }
    else if (scene === "staff") { updateStaff(dt); drawStaff(now); }
    raf = requestAnimationFrame(frame);
  }

  function start() { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(frame); }
  function stop() { cancelAnimationFrame(raf); scene = null; }

  window.School = {
    showCorridor,
    showStaffRoom,
    setHandlers(h) { handlers = h || {}; },
    // 職員室の「教室へ行く」: 廊下を開いてから、その教室にすぐ入る
    enterClassroom(roomId) { if (scene === "corridor" && data.rooms.some((r) => r.id === roomId && r.count >= 12)) showClassroom(roomId); },
    hide() { stop(); if (root) root.hidden = true; },
    // 画面の自動確認（tests/）が廊下の様子を読むためのもの
    _debug() {
      if (scene !== "corridor") return { scene };
      const cam = corridor.camX;
      const r = canvas.getBoundingClientRect();
      const toScreen = (x, y) => ({ x: r.left + (x - cam) * scale, y: r.top + y * scale });
      return {
        scene, K, scale, VW, camX: cam, worldW: worldW(), part: corridor.part, month: corridor.month, gesture: { id: gesture.id, mode: gesture.mode },
        me: { x: corridor.me.x, y: corridor.me.y, tx: corridor.me.tx, ty: corridor.me.ty, dir: corridor.me.dir, step: corridor.me.step },
        spots: hotspots().map((s) => ({ kind: s.kind, label: s.label, touched: s.t >= 0, gone: !!s.gone,
          x: s.hit[0], w: s.hit[2], screen: toScreen(s.hit[0] + s.hit[2] / 2, s.hit[1] + s.hit[3] / 2) })),
        npcs: corridor.npcs.map((n) => ({ x: n.x, y: n.y, dir: n.dir, look: !!n.look, walk: !!n.walk, chat: !!n.chat, carry: n.carry || null })),
        doors: data.rooms.map((rm, i) => ({ id: rm.id, x: doorX(i), ajar: corridor.ajar[i] || 0, open: rm.count >= 12 })),
        specials: SPECIAL_DOORS.map((sp) => ({ id: sp.id, x: specialX(sp) })), // 職員室など（入れるドア）
        windows: data.rooms.slice(0, -1).map((_, i) => (doorX(i) + doorX(i + 1)) / 2).filter((_, i) => i !== 0),
        floorFar: FLOOR_FAR, wallBase: WALL_BASE,
      };
    },
    // 確認用: 景色だけをその場所へ動かす（なぞって見渡したのと同じ）／廊下のドット座標 → 画面の座標
    _look(x) { if (scene !== "corridor") return; corridor.freeCam = true; corridor.camX = clampCam(x - VW / 2); },
    // 確認用: 教室の様子（黒板の樹形図、出たふきだし、先生のいる場所、日直）
    _room() {
      if (scene !== "classroom") return { scene };
      const r = canvas.getBoundingClientRect(), T = room.teacher, tr = room.tree;
      return {
        scene, scale, id: room.id, edition: data.edition, phase: room.phase, clock: room.clock, duty: dutyName(), dutyNames: DUTY_NAMES.slice(),
        teacherId: T ? T.n.id : null,
        board: { x: r.left + (room.ox + 31) * scale, y: r.top + (room.oy + 13) * scale, w: (ROOM_W - 62) * scale, h: 38 * scale },
        tree: tr && { center: tr.center.id, done: tr.e >= tr.total, k: room.treeK, items: tr.items.map((it) => ({ id: it.id, kind: it.kind, side: it.side })) },
        log: room.log.slice(),
        teacher: T && { mode: T.mode, rect: { x: r.left + (T.x - 7) * scale, y: r.top + (TEACHER_Y - 27 + room.oy) * scale, w: 14 * scale, h: 27 * scale } },
      };
    },
    _speed(k) { timeScale = k; },
    // 確認用: 職員室の様子
    _staff() {
      if (scene !== "staff") return { scene };
      return { scene, edition: data.edition, teachers: staff.list.map((q) => ({ room: q.room.id, id: q.n.id })), log: staff.log.slice(),
        lessons: data.lessons || [], screen: staff.list.map((q, k) => { const r = canvas.getBoundingClientRect(), sp = staffSeat(k); return { x: r.left + sp.x * scale, y: r.top + (sp.y - 8 + staff.oy) * scale }; }) };
    },
    // 確認用: 教室の先生の ID（教室に入らずに、職員室と見比べる）
    _teacherOf(roomId) { const n = data && teacherFor(roomId); return n ? n.id : null; },
    _toScreen(x, y) { const r = canvas.getBoundingClientRect(); return { x: r.left + (x - corridor.camX) * scale, y: r.top + y * scale }; },
  };
})();
