/* 音楽の学校 — ドット絵の廊下と教室
 *
 * 廊下: 生徒（自分）をタップした場所へ歩かせる。教室のドアをタップすると、歩いて行って中へ入る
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
    guitar: "#c0392b", black: "#000000",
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
    } else {
      scale = Math.max(1, h / VH);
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
  // (x, y) は足元。dir: "down" | "up" | "left" | "right"。face: {sheet, i} があれば写真の顔
  function drawPerson(x, y, o) {
    const { dir = "down", step = 0, seated = false, face = null, player = false, s = 1 } = o;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    if (s !== 1) ctx.scale(s, s);
    const hair = player ? C.playerHair : o.hair || C.hair;
    // 影
    if (!seated) { ctx.fillStyle = "rgba(0,0,0,.22)"; ctx.fillRect(-6, -1, 12, 2); }
    // 足
    if (!seated) {
      const a = step % 2 === 0 ? 0 : 1;
      px(-4, -6 + (dir === "left" || dir === "right" ? a : 0), 3, 5, C.pants);
      px(1, -6 + (dir === "left" || dir === "right" ? 1 - a : 0), 3, 5, C.pants);
      px(-4, -1 - (a && dir !== "up" && dir !== "down" ? 0 : 0), 3, 1, C.shoe);
      px(1, -1, 3, 1, C.shoe);
      if (dir === "up" || dir === "down") { px(a ? -4 : 1, -6, 3, 1, C.uniform); }
    }
    const top = seated ? -15 : -22;
    // ギター（自分だけ。背負っている）
    if (player && dir !== "down") { px(-7, top + 5, 3, 11, C.guitar); px(-6, top + 1, 1, 5, C.doorDark); }
    // 胴（学生服）
    px(-5, top + 8, 10, 9, C.uniform);
    px(-5, top + 8, 10, 1, C.uniformLight); // 詰め襟
    if (dir === "down") { px(0, top + 10, 1, 1, C.button); px(0, top + 13, 1, 1, C.button); px(0, top + 16, 1, 1, C.button); }
    if (dir === "left") px(-2, top + 11, 1, 1, C.button);
    if (dir === "right") px(1, top + 11, 1, 1, C.button);
    // 腕
    px(-6, top + 9, 1, 6, C.uniform);
    px(5, top + 9, 1, 6, C.uniform);
    px(-6, top + 15, 1, 1, C.skin);
    px(5, top + 15, 1, 1, C.skin);
    if (player && dir === "down") { px(4, top + 7, 2, 10, C.guitar); }
    // 頭（8×8。写真の顔は 12×12 で大きく）
    const big = !!(face && dir !== "up");
    const hs = big ? 12 : 8;
    const hx = -hs / 2, hy = top + 8 - hs;
    if (dir === "up") {
      px(hx, hy, 8, 8, hair);
      px(hx + 1, hy + 7, 6, 1, C.skinShade);
    } else if (face && faceImgs[face.sheet] && faceImgs[face.sheet].complete) {
      const { tile, cols } = faces;
      ctx.drawImage(faceImgs[face.sheet], (face.i % cols) * tile, Math.floor(face.i / cols) * tile, tile, tile, hx, hy, hs, hs);
      px(hx, hy - 1, hs, 1, hair);
    } else {
      px(hx, hy, 8, 8, C.skin);
      px(hx, hy, 8, 3, hair);
      if (dir === "left") { px(hx + 5, hy, 3, 6, hair); px(hx + 1, hy + 4, 1, 1, C.black); }
      else if (dir === "right") { px(hx, hy, 3, 6, hair); px(hx + 6, hy + 4, 1, 1, C.black); }
      else { px(hx, hy, 1, 6, hair); px(hx + 7, hy, 1, 6, hair); px(hx + 2, hy + 4, 1, 1, C.black); px(hx + 5, hy + 4, 1, 1, C.black); }
      px(hx + 2, hy + 7, 4, 1, C.skinShade);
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
  };

  function doorX(i) { return 70 + i * DOOR_GAP; }
  function worldW() { return doorX(data.rooms.length - 1) + 90; }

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
    // 教室から戻ってきたら、そのドアの前に立つ
    corridor.me = { x: doorX(i), y: FLOOR_FAR + 14, tx: doorX(i), ty: FLOOR_FAR + 14, dir: "down", step: 0, stepT: 0, s: 1, a: 1 };
    if (!fromRoom) { corridor.me.x = corridor.me.tx = doorX(0) - 30; corridor.me.y = corridor.me.ty = 150; }
    corridor.target = null;
    corridor.entering = 0;
    corridor.openDoor = -1;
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
      el.addEventListener("click", (ev) => { ev.stopPropagation(); goToDoor(i); });
      overlay.append(el);
    });
    const hint = document.createElement("div");
    hint.className = "school-hint";
    hint.textContent = "床をタップすると歩きます。ドアをタップすると教室に入ります";
    overlay.append(hint);
  }

  function goToDoor(i) {
    if (data.rooms[i].count < 12 || corridor.entering) return;
    corridor.target = i;
    corridor.me.tx = doorX(i);
    corridor.me.ty = FLOOR_FAR + 4;
  }

  function corridorTap(p) {
    if (corridor.entering) return;
    const wx = p.x + corridor.camX;
    // ドアをタップ
    for (let i = 0; i < data.rooms.length; i++) {
      const dx = doorX(i);
      if (wx > dx - DOOR_W / 2 - 4 && wx < dx + DOOR_W / 2 + 4 && p.y > WALL_BASE - DOOR_H - 14 && p.y < WALL_BASE + 6) {
        return goToDoor(i);
      }
    }
    // 床をタップ
    corridor.target = null;
    corridor.me.tx = Math.max(16, Math.min(worldW() - 16, wx));
    corridor.me.ty = Math.max(FLOOR_FAR, Math.min(FLOOR_NEAR, p.y));
  }

  function walk(me, dt) {
    const dx = me.tx - me.x;
    const dy = me.ty - me.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.8) { me.x = me.tx; me.y = me.ty; me.step = 0; return true; }
    const v = Math.min(dist, SPEED * dt);
    me.x += (dx / dist) * v;
    me.y += (dy / dist) * v;
    me.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
    me.stepT += dt;
    if (me.stepT > 0.14) { me.stepT = 0; me.step++; }
    return false;
  }

  function updateCorridor(dt) {
    const me = corridor.me;
    // キーボードでも歩ける
    const k = (a, b) => keysHeld.has(a) || keysHeld.has(b);
    if (!corridor.entering && (k("ArrowLeft", "a") || k("ArrowRight", "d") || k("ArrowUp", "w") || k("ArrowDown", "s"))) {
      corridor.target = null;
      me.tx = me.x + (k("ArrowRight", "d") ? 20 : k("ArrowLeft", "a") ? -20 : 0);
      me.ty = Math.max(FLOOR_FAR, Math.min(FLOOR_NEAR, me.y + (k("ArrowDown", "s") ? 20 : k("ArrowUp", "w") ? -20 : 0)));
      me.tx = Math.max(16, Math.min(worldW() - 16, me.tx));
    }
    if (corridor.entering) {
      corridor.entering += dt / 0.9;
      me.y -= dt * 18;
      me.s = Math.max(0.7, 1 - corridor.entering * 0.3);
      me.a = Math.max(0, 1 - corridor.entering * 1.4);
      if (corridor.entering >= 1) {
        const room = data.rooms[corridor.target].id;
        corridor.entering = 0;
        showClassroom(room);
      }
    } else {
      const arrived = walk(me, dt);
      if (arrived && corridor.target != null && Math.abs(me.x - doorX(corridor.target)) < 1) {
        me.dir = "up";
        corridor.openDoor = corridor.target;
        corridor.entering = 0.001;
      } else if (arrived && keysHeld.has("Enter")) {
        const i = data.rooms.findIndex((r, j) => Math.abs(doorX(j) - me.x) < DOOR_W);
        if (i >= 0) goToDoor(i);
      }
    }
    // カメラ
    const want = clampCam(me.x - VW / 2);
    corridor.camX += (want - corridor.camX) * Math.min(1, dt * 5);
  }

  function drawCorridor(t) {
    const cam = Math.round(corridor.camX);
    // 天井
    px(0, 0, VW, 10, C.ceiling);
    for (let x = -cam % 64; x < VW; x += 64) { px(x + 20, 3, 24, 3, C.light); }
    // 壁
    px(0, 10, VW, WALL_BASE - 10, C.wall);
    px(0, 10, VW, 2, C.wallShade);
    px(0, WALL_BASE - 22, VW, 22, C.wainscot);
    px(0, WALL_BASE - 22, VW, 2, C.wainscotDark);
    px(0, WALL_BASE - 2, VW, 2, C.wainscotDark);
    // 窓と掲示物（ドアの間）
    for (let i = 0; i < data.rooms.length - 1; i++) {
      const mx = doorX(i) + DOOR_GAP / 2 - cam;
      if (mx < -40 || mx > VW + 40) continue;
      px(mx - 14, 20, 28, 28, C.frame);
      px(mx - 12, 22, 24, 24, C.sky);
      px(mx - 12, 22, 24, 8, C.skyLight);
      const cx = ((t / 400 + i * 7) % 30) - 6;
      px(mx - 12 + cx, 27, 7, 2, C.cloud);
      px(mx - 11 + cx, 26, 4, 1, C.cloud);
      px(mx - 1, 22, 2, 24, C.frame);
      px(mx - 12, 33, 24, 2, C.frame);
      // ポスター
      px(mx - 9, 56, 18, 13, C.plate);
      px(mx - 7, 58, 14, 2, "#c0392b");
      px(mx - 7, 62, 10, 1, "#7f8c8d");
      px(mx - 7, 64, 12, 1, "#7f8c8d");
    }
    // ドア
    data.rooms.forEach((r, i) => {
      const dx = doorX(i) - cam;
      if (dx < -40 || dx > VW + 40) return;
      const x0 = dx - DOOR_W / 2;
      const y0 = WALL_BASE - DOOR_H;
      px(x0 - 3, y0 - 3, DOOR_W + 6, DOOR_H + 3, C.doorFrame);
      if (corridor.openDoor === i) {
        px(x0, y0, DOOR_W, DOOR_H, "#14261c");
        px(x0 + 3, y0 + 6, DOOR_W - 6, 10, C.board); // 中の黒板がちらっと
        px(x0 + DOOR_W - 6, y0, 6, DOOR_H, C.door); // 開いた戸
      } else {
        px(x0, y0, DOOR_W, DOOR_H, r.count < 12 ? "#6e5a48" : C.door);
        px(x0 + 1, y0 + 1, DOOR_W - 2, 1, "#8e6640");
        px(x0 + 5, y0 + 8, DOOR_W - 10, 14, C.doorFrame);
        px(x0 + 6, y0 + 9, DOOR_W - 12, 12, r.count < 12 ? "#3b3b3b" : C.board);
        // 窓から見える黒板のチョーク
        if (r.count >= 12) { px(x0 + 8, y0 + 12, 6, 1, C.chalk); px(x0 + 9, y0 + 15, 9, 1, C.chalk); }
        px(x0 + DOOR_W - 6, y0 + 28, 3, 2, C.knob);
      }
      // 名札
      px(dx - 20, y0 - 15, 40, 10, C.plate);
      px(dx - 20, y0 - 6, 40, 1, C.wallShade);
    });
    // 床（遠近）
    px(0, WALL_BASE, VW, VH - WALL_BASE, C.floor);
    let gap = 4;
    for (let y = WALL_BASE + 3; y < VH; y += gap) { px(0, y, VW, 1, C.floorLine); gap += 1.2; }
    const vx = VW / 2;
    for (let wx = -(cam % 24) - 24; wx < VW + 24; wx += 24) {
      // 壁際の x から手前に広がる線
      for (let y = WALL_BASE; y < VH; y += 2) {
        const f = 1 + (y - WALL_BASE) / 70;
        px(vx + (wx - vx) * f, y, 1, 1, C.floorLine);
      }
    }
    px(0, WALL_BASE, VW, 2, C.wainscotDark);
    // 窓の光が床に
    ctx.fillStyle = "rgba(255,255,230,.12)";
    for (let i = 0; i < data.rooms.length - 1; i++) {
      const mx = doorX(i) + DOOR_GAP / 2 - cam;
      ctx.beginPath(); ctx.moveTo(mx - 12, WALL_BASE + 2); ctx.lineTo(mx + 12, WALL_BASE + 2);
      ctx.lineTo(mx + 30, VH); ctx.lineTo(mx - 6, VH); ctx.fill();
    }
    // ロッカー（廊下の端）
    px(10 - cam, WALL_BASE - 40, 22, 40, C.locker);
    for (let k = 0; k < 3; k++) px(11 - cam + k * 7, WALL_BASE - 38, 6, 36, C.lockerDark);
    // 自分
    const me = corridor.me;
    ctx.globalAlpha = me.a;
    drawPerson(me.x - cam, me.y, { dir: me.dir, step: me.step, player: true, s: (0.75 + 0.35 * (me.y - FLOOR_FAR) / (FLOOR_NEAR - FLOOR_FAR)) * me.s });
    ctx.globalAlpha = 1;
    // 行き先の印
    if (!corridor.entering && (Math.abs(me.tx - me.x) > 2 || Math.abs(me.ty - me.y) > 2)) {
      const mx = me.tx - cam;
      ctx.strokeStyle = "rgba(255,255,255,.7)";
      ctx.strokeRect(Math.round(mx) - 3.5, Math.round(me.ty) - 1.5, 7, 3);
    }
    // 名札の文字（HTML）を位置合わせ
    for (const el of overlay.querySelectorAll(".plate-label")) {
      const i = +el.dataset.i;
      const x = (doorX(i) - cam) * scale;
      const y = (WALL_BASE - DOOR_H - 15) * scale;
      el.style.transform = `translate(${x}px, ${y}px) translateX(-50%)`;
      el.style.fontSize = `${Math.max(10, scale * 4.2)}px`;
      el.style.width = `${40 * scale}px`;
      el.style.height = `${10 * scale}px`;
    }
    // 入るときの暗転
    if (corridor.entering > 0.4) {
      ctx.fillStyle = `rgba(0,0,0,${Math.min(1, (corridor.entering - 0.4) / 0.6)})`;
      ctx.fillRect(0, 0, VW, VH);
    }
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
    // その教室の有名な人から順に座ってもらう（顔写真がある人を優先）
    // 有名さ × つながりの多さ（黒板に線がたくさん出る人）
    const score = (n) => (n.pop || 0) * Math.log2(2 + (n.deg || 0));
    const people = data.nodes.filter((n) => n.rooms[0] === room.id && n.since)
      .sort((a, b) => ((faces && faces.faces[b.id]) ? 1 : 0) - ((faces && faces.faces[a.id]) ? 1 : 0) || score(b) - score(a))
      .slice(0, ROWS * COLS - 1);
    // 前の列から有名な順に座る（いちばん前の左が一番有名）
    room.seat = { r: ROWS - 1, c: COLS - 1 };
    room.students = [];
    let k = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (r === room.seat.r && c === room.seat.c) continue;
        const n = people[k++];
        if (!n) continue;
        const f = faces && faces.faces[n.id];
        room.students.push({ n, r, c, face: f ? { sheet: f[0], i: f[1] } : null, dir: "up", turnAt: 0.2 + Math.random() * 0.5,
          backAt: 0, hair: ["#2a1d14", "#4a2e1a", "#1a1a1a", "#7a4a22", "#c9a25a"][Math.floor(Math.random() * 5)] });
      }
    }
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
    const hint = document.createElement("div");
    hint.className = "school-hint";
    hint.textContent = "生徒をタップで名前、黒板をタップで年表へ";
    overlay.append(hint);
  }

  function classroomTap(p) {
    p = { x: p.x, y: p.y - room.oy };
    // 黒板
    if (p.y < 60 && p.x > room.ox + 30 && p.x < room.ox + ROOM_W - 30) return finishToBoard(room.picked);
    // 生徒
    let best = null;
    for (const s of room.students) {
      const sp = seatPos(s.r, s.c);
      const d = Math.hypot(p.x - sp.x, p.y - (sp.y - 8));
      if (d < 12 && (!best || d < best.d)) best = { s, d };
    }
    const tag = overlay.querySelector(".name-tag");
    if (!best) { room.picked = null; tag.hidden = true; return; }
    room.picked = best.s.n.id;
    best.s.wave = 1;
    const sp = seatPos(best.s.r, best.s.c);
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
    // チョークの樹形図（ちいさく）
    const bx = ox + 40;
    const kx = (ROOM_W - 80) / 150;
    const lines = [[0, 34, 20, 26], [20, 26, 44, 20], [20, 26, 44, 32], [44, 20, 70, 16], [44, 20, 70, 24], [44, 32, 70, 34],
      [70, 16, 100, 14], [70, 24, 100, 22], [70, 34, 100, 30], [100, 22, 130, 20], [100, 30, 130, 34], [130, 20, 150, 18]];
    ctx.fillStyle = C.chalk;
    for (const [x1, y1, x2, y2] of lines) {
      const a = x1 * kx, b = x2 * kx;
      const n = Math.max(Math.abs(b - a), Math.abs(y2 - y1));
      for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(bx + a + ((b - a) * i) / n), Math.round(y1 + ((y2 - y1) * i) / n), 1, 1);
      px(bx + b - 1, y2 - 1, 3, 3, C.chalk);
    }
    px(ox + 40, 48, 10, 2, C.chalk); // チョーク置き
    px(ox + ROOM_W - 60, 51, 14, 3, "#c9b48a");
    // 先生の机
    px(ox + ROOM_W / 2 - 22, 58, 44, 10, C.deskDark);
    px(ox + ROOM_W / 2 - 22, 58, 44, 3, C.desk);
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

  // ---------------------------------------------------------------- 共通
  function onTap(ev) {
    const p = toVirtual(ev);
    if (scene === "corridor") corridorTap(p);
    else if (scene === "classroom") classroomTap(p);
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    if (scene === "corridor") { updateCorridor(dt); drawCorridor(now); }
    else if (scene === "classroom") { updateClassroom(dt); drawClassroom(); }
    raf = requestAnimationFrame(frame);
  }

  function start() { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(frame); }
  function stop() { cancelAnimationFrame(raf); scene = null; }

  window.School = {
    showCorridor,
    hide() { stop(); if (root) root.hidden = true; },
  };
})();
