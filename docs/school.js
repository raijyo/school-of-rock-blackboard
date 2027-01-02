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
  const PANEL_GAP = 4; // 配電盤（謎解き 第2章。指示書 065）は、窓のあいだ4番目の壁
  // 額の壁（ホールの正面。指示書 069 で 1.5 倍）の大きさ（半ドット）。y は札の上
  const FR = { FW: 30, FH: 39, STEP: 33, top: 82 };
  const PLATE = { w: 156, h: 17, y: 82 + 39 + 3 };
  const SPEED = 70; // ドット/秒

  // 年表の年の種類（指示書 012）。graph.json の since_by: release=最初のレコード、formed=結成、active=活動を始めた年、guess=見当
  // since_by のない古いデータは、今までどおり「1962〜」
  function sinceLabel(n) {
    if (!n || !n.since) return "";
    const y = n.since;
    return { formed: `結成 ${y}`, active: `活動 ${y}〜`, guess: `${y}ごろ` }[n.since_by] || `${y}〜`;
  }
  // 生徒や先生が自分の年を話すとき
  function sinceSay(n, style = "plain") {
    const y = n.since, k = n.since_by;
    if (style === "polite") return { release: `${y}年のデビューです`, formed: `${y}年の結成です`, guess: `${y}年ごろからです` }[k] || `${y}年からです`;
    if (style === "past") return { release: `${y}年にデビューした`, formed: `${y}年に結成した`, guess: `${y}年ごろに活動を始めた` }[k] || `${y}年に活動を始めた`;
    return { release: `${y}年にデビューしたよ`, formed: `${y}年に結成したよ`, guess: `${y}年ごろから活動してるよ` }[k] || `${y}年から活動してるよ`;
  }
  // 年を言って話せる作品（指示書 018）: 亡くなった年より後に出た録音や編集盤は、本人の作品として話さない。
  // 亡くなった年がデータにないときは、クラシックの教室の人の作品の年は使わない（ほとんどが没後の録音のため）
  function datedAlbums(n) {
    const al = ((n && n.albums) || []).filter((a) => a.t && a.y);
    const died = n && (n.died || n.death);
    if (died) return al.filter((a) => a.y <= died);
    if (((n && n.rooms) || []).includes("classical")) return [];
    return al;
  }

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
  let blocked = false; // 検索を開いている間は、床のタップ・押し続け・キーで歩かない（指示書 022）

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
    // 押せるもの（指示書 023）: 押した瞬間の輪と、PC でマウスを乗せたときの札
    root.addEventListener("pointerdown", touchDown, true);
    root.addEventListener("pointermove", touchHover);
    root.addEventListener("pointerleave", () => { touch.hover = null; root.classList.remove("tap-hover"); });
    window.addEventListener("resize", resize);
    // 文字を打っているときと、検索を開いているとき（指示書 022）は、矢印キーで歩かない
    window.addEventListener("keydown", (e) => {
      if (root.hidden || blocked || (e.target && e.target.closest && e.target.closest("input, textarea, select, [contenteditable='true']"))) return;
      // 窓（持ち物・ノートなど）が開いている間は、後ろで歩いたり選んだりしない（指示書 109）
      if (window.Touch && window.Touch.windowOpen && window.Touch.windowOpen()) { keysHeld.clear(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Enter・スペース: 選んでいる物を調べる（ボタンなどを選んでいるときは、そのボタンが押される）
      if ((e.key === "Enter" || e.key === " ") && !onControl(e.target) && kbActivate()) { e.preventDefault(); return; }
      // 教室と職員室（歩かない所）: 矢印で、押せる物を選ぶ
      if ((scene === "classroom" || scene === "staff") && /^Arrow/.test(e.key) && !onControl(e.target)) { e.preventDefault(); kbMove(e.key); return; }
      if (e.key === " " && scene === "corridor" && !onControl(e.target)) e.preventDefault(); // 画面が下へ送られないように
      if ((e.key === "Enter" || e.key === " ") && onControl(e.target)) return; // ボタンを押した Enter で、ドアにまで入らない
      keysHeld.add(e.key);
    });
    window.addEventListener("keyup", (e) => keysHeld.delete(e.key));
    resize();
  }

  function resize() {
    if (!canvas) return;
    const w = root.clientWidth || window.innerWidth;
    const h = root.clientHeight || window.innerHeight;
    let vh = VH;
    if (scene === "classroom" || scene === "staff") {
      // 教室と職員室は全体が画面に収まるように（縦長の画面では列を減らす）。
      // 1ドットを画面の画素の整数倍（なるべく偶数。半ドットも整数の画素になる）にして、ドットの大きさをそろえ、にじませない
      // 曲のプレーヤー（指示書 110）のぶん空ける。縦長の画面では、上と下のボタンを1行ずつに詰めて（roomplayer.js）、
      // その間に教室を描く。机の間を少し広げて、絵の幅を240以上にする（指示書 111）
      // 小さくしたプレーヤー（指示書 122。どのプレーヤーでも、曲をかけた所を離れたとき）も同じく空ける。横長では右下の幅だけ
      const away = document.body.classList.contains("dk-away");
      const dock = scene === "classroom" && (document.body.classList.contains("rp-dock") || away), dockTall = dock && w < h;
      const dkEl = dock && document.getElementById("rp-dock"), DW = dock && w >= h && !away ? (dkEl && dkEl.offsetWidth ? dkEl.offsetWidth + 14 : 228) : 0, DT = dockTall ? 58 : 0, DB = dockTall ? 56 : 44;
      if (scene === "classroom") layoutRoom(w < h, dockTall); else staffLayout(w < h);
      const RW = scene === "classroom" ? ROOM_W : staff.W, RH = scene === "classroom" ? roomH() : staffH();
      DPR = window.devicePixelRatio || 1;
      const avail = Math.min(((w - DW) * DPR) / RW, ((h - DT - DB) * DPR) / RH);
      let D = Math.floor(avail / 2) * 2;
      if (D < 2) D = Math.max(1, Math.floor(avail));
      else if (D < avail * 0.8 && Math.floor(avail) > D) D = Math.floor(avail);
      DOT = D;
      scale = D / DPR;
      VW = Math.ceil(w / scale);
      vh = Math.ceil(h / scale);
      canvas.width = VW * D;
      canvas.height = vh * D;
      canvas.style.width = `${canvas.width / DPR}px`;
      canvas.style.height = `${canvas.height / DPR}px`;
      ctx.imageSmoothingEnabled = false;
      if (scene === "classroom") {
        // 絵の大きさや場所が変わると、出ている吹き出しは元の所に残り、ボタンに重なることがある（プレーヤーが出たときなど）。今の言葉はここで終わりにする
        for (const sl of room.slots || []) if (!sl.el.hidden) { sl.el.hidden = true; sl.who = null; }
        if (room.slots) markRoomTalking();
        room.ox = Math.round((VW - DW / scale - ROOM_W) / 2);
        room.oy = Math.max(0, Math.round(DT / scale + (vh - (DT + DB) / scale - roomH()) / 2));
        room.layers = null;
        placeSeatNames();
      } else {
        staff.ox = Math.round((VW - staff.W) / 2);
        staff.oy = Math.max(0, Math.round((vh - 44 / scale - staffH()) / 2));
        staff.layers = null;
        placeStaffLabels();
      }
      return;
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
  }

  // 写真のシートのアドレス。app.js が faces.json から作った版番号を付ける（古いシートを使わないように）
  // 教室ごとの小さなまとまり（指示書 088）は "r:world-rock" のような名前。それ以外は大きなまとまりの番号
  // 絵の名前は中身から決めてある（faces.json の names。指示書 132）。前の形の faces.json のときだけ版番号を付ける
  const sheetUrl = (i) => { const n = faces && faces.names && faces.names[String(i)]; return n ? `img/${n}` : `img/${typeof i === "string" && i.startsWith("r:") ? `room-${i.slice(2)}` : `faces-${i}`}.jpg${faces && faces.v ? `?v=${faces.v}` : ""}`; };
  // シートは、そのシートの顔を描くときに初めて読み込む（10枚とも最初に読むと重いため。指示書 004）
  let roomFaces = new Map(); // "world|rock" → Map(人の id → まとまりの中の番号)
  function loadFaces(f) {
    faces = f;
    faceImgs = [];
    roomFaces = new Map(Object.entries((f && f.rooms) || {}).map(([k, ids]) => [k, new Map(ids.map((id, i) => [id, i]))]));
  }
  function sheetImg(i) {
    if (!faces) return null;
    if (!faceImgs[i]) { const img = new Image(); img.src = sheetUrl(i); faceImgs[i] = img; }
    return faceImgs[i];
  }

  // 画面のドット座標 → 仮想ドット座標
  function toVirtual(ev) {
    const r = canvas.getBoundingClientRect();
    return { x: (ev.clientX - r.left) / scale, y: (ev.clientY - r.top) / scale };
  }

  const px = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); };

  // ---------------------------------------------------------------- 人（ドット絵）
  // ギター（赤いボディに茶色のネック）。front: 抱えている（体の前で斜め）、back: 背負っている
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
  // ---------------------------------------------------------------- 廊下
  const corridor = {
    me: { x: 60, y: 140, tx: 60, ty: 140, dir: "down", step: 0, stepT: 0, s: 1, a: 1 },
    camX: 0,
    target: null, // 入ろうとしているドア
    pending: null, // 近くへ歩いてから反応させる物や生徒 { id, npc, x, y, at }（指示書 048）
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

  // 廊下の左の余白。第2章（指示書 065）を始めた人だけ、左の端に放送室の扉を置く分だけ広げる
  const LEFT_PAD = () => (window.Mystery2 && window.Mystery2.started() ? 130 : 70);
  function doorX(i) { return LEFT_PAD() + slotOfRoom(i) * DOOR_GAP; }
  // 校舎の並び（指示書 069 の2回目）: 教室棟 → 渡り廊下 → ホール → 渡り廊下 → 職員棟。1本の廊下のまま続けて歩ける
  const BRIDGE_W = 84; // 渡り廊下（スマホの画面1つ分まで）
  const HALL_BOARD = 114; // ロックの街めぐりの板書のために広げたぶん（柱3本）
  const HALL_W = 340 + HALL_BOARD; // ホール（校内News・「今年で○年」の掲示板・ロックの街めぐりの板書・額の壁）
  const classEnd = () => doorX(data.rooms.length - 1) + DOOR_GAP / 2;
  const hallA = () => classEnd() + BRIDGE_W;
  const hallB = () => hallA() + HALL_W;
  const staffA = () => hallB() + BRIDGE_W;
  const hallX = (f) => hallA() + 340 * f + (f > 0.45 ? HALL_BOARD : 0); // 板書より右の物は、広げたぶんだけ右へ
  const endDoors = () => SPECIAL_DOORS.filter((q) => q.at === "end");
  function worldW() { return staffA() + DOOR_GAP / 2 + (endDoors().length - 1) * DOOR_GAP + 90; }
  // 場所の区切り（ドット）。地図と絵で使う
  function zones() {
    const c = classEnd(), h0 = hallA(), h1 = hallB(), s0 = staffA();
    return [{ id: "class", a: 0, b: c }, { id: "bridge", a: c, b: h0 }, { id: "hall", a: h0, b: h1 }, { id: "bridge", a: h1, b: s0 }, { id: "staff", a: s0, b: worldW() }];
  }
  const zoneAt = (x) => zones().find((z) => x >= z.a && x < z.b) || zones()[4];

  // ---------------------------------------------------------------- 立体の校内マップ（指示書 100）
  // 1つの敷地に世界の棟・日本の棟・ホール・職員棟と渡り廊下。目盛りは模型の大きさ（1目 = 約1m）
  // 大きな地図の模型は campus3d.js（地図を開くときに読む）。右下の小さな地図はここで描く
  const CAMPUS = {
    blds: [
      { id: "world", name: "世界の棟", x: 0, z: 0, w: 128, d: 72, h: 22, cols: 4, rows: 3, roof: "flat", wall: "#c99a68", roofC: "#5e6470", winC: "#2a3a52" },
      { id: "jp", name: "日本の棟", x: 4, z: -120, w: 124, d: 72, h: 18, cols: 4, rows: 3, roof: "gable", rh: 12, tiles: true, wall: "#ece4d0", roofC: "#3e4a5a", winC: "#5a4028", cell: "#f0e6cc" },
      { id: "hall", name: "ホール", x: 146, z: 4, w: 48, d: 52, h: 30, cols: 2, rows: 2, roof: "gable", rh: 14, wall: "#d8bf86", roofC: "#8a3a2a" },
      { id: "staff", name: "職員棟", x: 212, z: 8, w: 66, d: 44, h: 20, cols: 3, rows: 2, roof: "flat", wall: "#7f9c88", roofC: "#4a5a50" },
    ],
    bridges: [
      { x: 128, z: 30, w: 18, d: 10, h: 8, wall: "#b8b0a0", roofC: "#7a7468", win: false },
      { x: 194, z: 25, w: 18, d: 10, h: 8, wall: "#b8b0a0", roofC: "#7a7468", win: false },
      { x: 59, z: -48, w: 10, d: 48, h: 8, wall: "#b8b0a0", roofC: "#7a7468", win: false },
    ],
    yard: { x: 150, z: 76, w: 128, d: 64 },
    ground: { x: -46, z: -146, w: 360, d: 336 },
    paths: [{ x: 56, z: 72, w: 12, d: 104 }, { x: 68, z: 168, w: 196, d: 8 }],
    trees: [[-22, 20], [-24, -82], [-20, -40], [142, -64], [190, -40], [250, -26], [298, 22], [298, 66], [140, 162], [20, 112], [-14, 152], [100, 124], [232, 162], [134, -114]],
    gate: { x: 50, z: 180, w: 24 },
    mid: [125, 10],
  };
  function campusGeo() {
    const m = new Date().getMonth() + 1;
    return { ...CAMPUS, leaf: m >= 3 && m <= 5 ? "#e8a8bc" : m >= 9 && m <= 11 ? "#c8642a" : m === 12 || m <= 2 ? "#5a7a5a" : "#4f8a4a", grass: m === 12 || m <= 2 ? "#6a7a58" : "#5f8a4a" };
  }
  const wingOf = (ed) => (ed === "jp" ? "jp" : "world");
  // 今いる建物と部屋（key）
  function hereSpot() {
    const sc = curContext();
    if (!sc || !data) return null;
    const wing = wingOf(data.edition);
    if (sc === "classroom") return { bld: wing, key: `room:${room.id}` };
    if (sc !== "corridor") { const sp = SPECIAL_DOORS.find((q) => q.id === sc); return { bld: "staff", key: sp ? `sp:${sp.id}` : null }; }
    const x = corridor.me.x, z = zoneAt(x).id;
    if (z === "class") { const k = hereKey(); return { bld: wing, key: k && typeof k.door === "number" ? `room:${data.rooms[k.door].id}` : null }; }
    if (z === "hall") return { bld: "hall", key: null };
    if (z === "staff") { const k = hereKey(); return { bld: "staff", key: k && typeof k.door === "object" ? `sp:${k.door.id}` : null }; }
    return { bld: x < hallA() ? wing : x < staffA() - BRIDGE_W / 2 ? "hall" : "staff", key: null }; // 渡り廊下は、近いほうの建物
  }
  // 建物ごとの部屋（見つけていない場所は、今の地図と同じ条件で出さない）
  function campusRooms() {
    const here = hereSpot() || {}, wing = wingOf(data.edition), other = wing === "jp" ? "world" : "jp";
    const mk = (key, name, closed) => ({ key, name, closed: !!closed, here: here.key === key });
    const out = CAMPUS.blds.map((b) => ({ id: b.id, name: b.name, rooms: [], here: here.bld === b.id }));
    const B = (id) => out.find((b) => b.id === id);
    B(wing).rooms = data.rooms.map((r) => mk(`room:${r.id}`, r.name, r.count < 12 && !data.lite));
    const others = (handlers.otherRooms && handlers.otherRooms()) || data.rooms.map((r) => ({ id: r.id, name: r.name, count: 99 }));
    B(other).rooms = others.map((r) => ({ ...mk(`room:${r.id}`, r.name, r.count < 12), here: false }));
    for (const sp of SPECIAL_DOORS) B("staff").rooms.push(mk(`sp:${sp.id}`, sp.name));
    for (const sc of SHORTCUTS) {
      const btn = mapNav && mapNav.querySelector(`.map-go[data-go="${sc.id}"]`);
      if (!btn || btn.hidden) continue;
      const t = touchById(sc.id), zx = t && t.rect ? t.rect[0] + t.rect[2] / 2 : null;
      if (zx == null) continue;
      const z = zoneAt(zx).id, bid = z === "hall" ? "hall" : z === "staff" ? "staff" : z === "class" ? wing : zx < hallA() + HALL_W / 2 ? "hall" : "staff";
      B(bid).rooms.push(mk(`go:${sc.id}`, sc.name));
    }
    return out;
  }
  // 模型で選んだ行き先へ（もう一方の棟なら、棟を移る動きのあと、その部屋の前に着く）
  function campusGo(bld, key) {
    const wing = wingOf(data.edition);
    const [kind, id] = key.split(":");
    if (kind === "room" && bld !== wing) { crossWing({ room: id }); return; }
    if (kind === "room") { const i = data.rooms.findIndex((r) => r.id === id); if (i >= 0) mapTravel({ door: i }); return; }
    if (kind === "sp") { const sp = SPECIAL_DOORS.find((q) => q.id === id); if (sp) mapTravel({ door: sp }); return; }
    if (kind === "go") mapTravel({ go: id });
  }
  function campusGoBuilding(bld) {
    const wing = wingOf(data.edition);
    if (bld === "world" || bld === "jp") { if (bld !== wing) crossWing({ x: "start" }); else mapTravel({ x: LEFT_PAD() - 10 }); return; }
    mapTravel({ x: bld === "hall" ? hallA() + 24 : staffA() + 12 });
  }
  function crossWing(dest) {
    closeMap();
    pendingTravel = dest.x === "start" ? null : dest;
    crossAt = performance.now();
    const b = document.getElementById("school-edition");
    if (b) b.click(); else location.hash = data.edition === "jp" ? "#/" : "#/jp/";
  }
  let crossAt = -Infinity, c3Loading = null; // 模型から隣の棟の部屋を選んだ時刻
  function loadCampus() {
    if (window.Campus3D) return Promise.resolve(window.Campus3D);
    if (!c3Loading) {
      const add = (code) => { const sc = document.createElement("script"); sc.textContent = `${code}\n//# sourceURL=campus3d.js`; document.body.append(sc); return window.Campus3D; };
      c3Loading = (window.loadFresh ? window.loadFresh("campus3d.js") : fetch("campus3d.js").then((r) => r.text())).then(add).catch(() => { c3Loading = null; return null; });
    }
    return c3Loading;
  }
  function openCampus() {
    const wrap = bigmap.querySelector(".c3-wrap");
    const ctx = { geo: campusGeo, buildings: campusRooms, go: campusGo, goBuilding: campusGoBuilding, reduce: reduceMotion };
    if (window.Campus3D) { wrap.classList.add("model"); window.Campus3D.open(wrap, ctx); return; }
    drawPlan(); // 読みこむまでは、平らな図
    loadCampus().then((C) => {
      if (!(C && mapOpen())) return;
      wrap.classList.add("model"); C.open(wrap, ctx);
      // 読みこむ前にキーで開いていたときは、読みこめたところで、いまいる棟の名札を選ぶ
      const a = document.activeElement;
      if (kbKeys() && (!a || a === document.body || a.classList.contains("bigmap-view"))) { const t = hereTag(); if (t) t.focus({ preventScroll: true }); }
    });
  }
  // 右下の小さな地図: 同じ模型を小さく（回さない）。今いる建物を明るく
  // 小さな地図の模型は一度描いて取っておき、光る点だけを描き足す（軽くするため）
  let miniCache = null;
  function drawMiniModel(g, w, h) {
    const here = hereSpot();
    const key = `${w}x${h}|${here ? here.bld : ""}|${data && data.edition}`;
    if (!miniCache || miniCache.key !== key) {
      const cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      miniCache = { key, cv, P: paintMiniModel(cv.getContext("2d"), w, h, here) };
    }
    g.clearRect(0, 0, w, h);
    g.drawImage(miniCache.cv, 0, 0);
    if (here) {
      const G = campusGeo(), b = G.blds.find((q) => q.id === here.bld), p = miniCache.P(b.x + b.w / 2, b.h + 4, b.z + b.d / 2), t = performance.now() / 1000;
      const r = 4 * (reduceMotion() ? 1 : 1 + 0.25 * Math.sin(t * 5));
      g.fillStyle = "rgba(255,217,90,.35)"; g.beginPath(); g.arc(p[0], p[1], r * 2, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#ffd95a"; g.beginPath(); g.arc(p[0], p[1], r, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#2b2219"; g.lineWidth = 2; g.stroke();
    }
  }
  function paintMiniModel(g, w, h, here) {
    const G = campusGeo(), yaw = 0.5, E3 = 0.95, se = Math.sin(E3), ce = Math.cos(E3), c = Math.cos(yaw), sn = Math.sin(yaw);
    const pts = [];
    for (const b of G.blds) for (const [x, z] of [[b.x, b.z], [b.x + b.w, b.z + b.d], [b.x + b.w, b.z], [b.x, b.z + b.d]]) pts.push([x, 0, z], [x, b.h + (b.rh || 0), z]);
    const pr = (x, y, z) => { const dx = x - G.mid[0], dz = z - G.mid[1]; return [dx * c - dz * sn, (dx * sn + dz * c) * se - y * ce]; };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { const q = pr(...p); x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
    const s = Math.min((w - 8) / (x1 - x0), (h - 8) / (y1 - y0)), ox = w / 2 - ((x0 + x1) / 2) * s, oy = h / 2 - ((y0 + y1) / 2) * s;
    const P = (x, y, z) => { const q = pr(x, y, z); return [ox + q[0] * s, oy + q[1] * s]; };
    const poly = (a, col) => { g.fillStyle = col; g.beginPath(); a.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill(); };
    g.clearRect(0, 0, w, h);
    g.fillStyle = "rgba(20,26,18,.88)"; g.fillRect(0, 0, w, h);
    const list = [...G.bridges.map((b) => ({ b, br: true })), ...G.blds.map((b) => ({ b }))].sort((A, B) => (A.b.x + A.b.w / 2) * sn + (A.b.z + A.b.d / 2) * c - ((B.b.x + B.b.w / 2) * sn + (B.b.z + B.b.d / 2) * c));
    for (const { b, br } of list) {
      const on = !br && here && here.bld === b.id, k = br || on ? 1 : 0.55;
      const C = [[b.x, b.z], [b.x + b.w, b.z], [b.x + b.w, b.z + b.d], [b.x, b.z + b.d]], N = [[0, -1], [1, 0], [0, 1], [-1, 0]];
      const tint = (hex, f) => { const n = parseInt(hex.slice(1), 16), v = (q) => Math.round(q * f * k); return `rgb(${v(n >> 16)},${v((n >> 8) & 255)},${v(n & 255)})`; };
      for (let i = 0; i < 4; i++) { if (N[i][0] * sn + N[i][1] * c <= 0) continue; const a = C[i], q = C[(i + 1) % 4]; poly([P(a[0], 0, a[1]), P(q[0], 0, q[1]), P(q[0], b.h, q[1]), P(a[0], b.h, a[1])], tint(b.wall, i % 2 ? 0.8 : 1)); }
      poly(C.map(([x, z]) => P(x, b.h, z)), tint(b.roofC, 1));
      if (b.rh) { const zm = b.z + b.d / 2; g.strokeStyle = tint(b.roofC, 0.6); g.lineWidth = 1; g.beginPath(); const a = P(b.x, b.h, zm), q = P(b.x + b.w, b.h, zm); g.moveTo(a[0], a[1]); g.lineTo(q[0], q[1]); g.stroke(); }
    }
    return P;
  }

  // ---------------------------------------------------------------- 全体マップ（指示書 069）
  // 右下の小さな地図（校舎の形と、自分のいる所の光る点）。押すと大きな全体マップが開き、部屋や物を押すと、その前へ2秒以内に着く。
  // 遠いときは途中を省く（走り出し → 短く暗くする → 着く手前から走る）。廊下のほか、教室・職員室・音楽室・進路相談室の中にも出す
  let bigmap = null, mapNav = null, mini = null, pendingTravel = null, miniAt = 0;
  const MAP_AREAS = [
    { id: "class", name: "教室棟" },
    { id: "hall", name: "ホール" },
    { id: "staffwing", name: "職員棟" },
    { id: "other", name: "ほかの場所" },
  ];
  // どのボタンをどの場所に並べるか（今の廊下のまま。校舎の並びは 069 の2回目で変える）
  function areaOf(b) {
    if (b.classList.contains("map-room") && !b.classList.contains("special")) return "class";
    if (b.classList.contains("special")) return "staffwing";
    if (b.dataset.go === "news" || b.dataset.go === "spot-frames") return "hall";
    if (b.dataset.go === "spot-principal") return "staffwing";
    return "other";
  }
  function ensureBigmap() {
    if (bigmap) return bigmap;
    bigmap = document.createElement("div");
    bigmap.id = "school-bigmap";
    bigmap.className = "bigmap";
    bigmap.hidden = true;
    bigmap.setAttribute("role", "dialog");
    bigmap.setAttribute("aria-modal", "true");
    bigmap.setAttribute("aria-label", "校内マップ");
    bigmap.innerHTML = `<div class="bigmap-dim"></div><div class="bigmap-box"><div class="bigmap-head"><b>校内マップ</b><span class="bigmap-here"></span><button type="button" class="bigmap-view">一覧で見る</button></div><div class="c3-wrap"><canvas class="bigmap-plan" aria-hidden="true"></canvas><div class="c3-layer"></div><button type="button" class="c3-reset">向きを戻す</button></div><div class="bigmap-slot"></div><div class="bigmap-foot"></div></div>`;
    bigmap.querySelector(".bigmap-dim").addEventListener("click", (e) => { e.stopPropagation(); closeMap(); });
    bigmap.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); closeMap(true); return; }
      // 模型のとき、上や下のボタンを選んでいる矢印は、棟の名札へ移る（指示書 109 への回答）
      if (/^Arrow/.test(e.key) && bigmap.dataset.view === "model" && !e.target.closest(".c3-layer, input, select, textarea")) {
        const t = hereTag();
        if (t) { e.preventDefault(); t.focus({ preventScroll: true }); }
      }
    });
    for (const ev of ["pointerdown", "click"]) bigmap.querySelector(".bigmap-box").addEventListener(ev, (e) => e.stopPropagation());
    bigmap.dataset.view = "model";
    // 模型 ⇄ 一覧（指示書 100）。一覧はキーボードと読み上げでも全部の部屋へ行ける
    bigmap.querySelector(".bigmap-view").addEventListener("click", (e) => { e.stopPropagation(); setMapView(bigmap.dataset.view === "model" ? "list" : "model", true); });
    document.body.append(bigmap);
    if (window.Touch && TC().closeX) TC().closeX(bigmap.querySelector(".bigmap-box"), () => closeMap(true));
    // 世界の学校 ⇄ 日本の学校（今のメニューの入口と同じ動き）
    const ed = document.createElement("button");
    ed.type = "button";
    ed.className = "chip bigmap-edition";
    ed.addEventListener("click", (e) => { e.stopPropagation(); closeMap(); const m = document.getElementById("school-edition"); if (m) m.click(); });
    bigmap.querySelector(".bigmap-foot").append(ed);
    return bigmap;
  }
  function mountMap(nav) {
    ensureBigmap();
    // 場所ごとにまとめる（ボタンの動きと出し方は今の案内図のまま）
    const btns = [...nav.children];
    nav.replaceChildren();
    for (const a of MAP_AREAS) {
      const list = btns.filter((b) => areaOf(b) === a.id);
      if (!list.length) continue;
      const sec = document.createElement("section");
      sec.className = `map-area map-area-${a.id}`;
      const h = document.createElement("h3");
      h.textContent = a.id === "class" ? (data && data.edition === "jp" ? "日本の棟" : "世界の棟") : a.name;
      const grid = document.createElement("div");
      grid.className = "map-grid";
      grid.append(...list);
      sec.append(h, grid);
      nav.append(sec);
    }
    // もう一方の棟の教室（指示書 100）。押すと棟を移り、その教室の前に着く
    const others = handlers.otherRooms && handlers.otherRooms();
    if (others && others.length) {
      const sec = document.createElement("details"); // 一覧が長くならないよう、押すと開く
      sec.className = "map-area map-area-other-wing";
      const h = document.createElement("summary");
      h.textContent = data && data.edition === "jp" ? "世界の棟" : "日本の棟";
      const grid = document.createElement("div");
      grid.className = "map-grid";
      for (const r of others) {
        const b = document.createElement("button");
        const closed = r.count < 12;
        b.className = "map-wing" + (closed ? " closed" : ""); // 今の棟の教室（.map-room）とは分ける
        b.dataset.room = r.id;
        b.disabled = closed;
        const nm = document.createElement("span");
        nm.textContent = r.name;
        b.append(nm);
        if (closed) { const sm = document.createElement("small"); sm.textContent = "準備中"; b.append(sm); }
        b.setAttribute("aria-label", closed ? `${h.textContent}の${r.name}（準備中）` : `${h.textContent}の${r.name}の教室へ`);
        b.addEventListener("click", (ev) => { ev.stopPropagation(); crossWing({ room: r.id }); });
        grid.append(b);
      }
      sec.append(h, grid);
      nav.append(sec);
    }
    bigmap.querySelector(".bigmap-slot").replaceChildren(nav);
    mapNav = nav;
    ensureMini();
  }
  const mapOpen = () => !!(bigmap && !bigmap.hidden);
  function setMapView(v, focus) {
    bigmap.dataset.view = v;
    bigmap.querySelector(".bigmap-view").textContent = v === "model" ? "一覧で見る" : "模型で見る";
    if (v === "model") openCampus(); else if (window.Campus3D) window.Campus3D.close();
    if (focus) bigmap.querySelector(".bigmap-view").focus({ preventScroll: true });
  }
  let mapFrom = null;
  function openMap() {
    if (!mapNav) { pendingTravel = { open: true }; toCorridorFromHere(); return; }
    ensureBigmap();
    mapFrom = document.activeElement;
    const ed = bigmap.querySelector(".bigmap-edition");
    ed.textContent = data && data.edition === "jp" ? "🌏 世界の棟へ行く" : "🗾 日本の棟へ行く";
    bigmap.querySelector(".bigmap-here").textContent = `いまここ: ${hereName()}`;
    bigmap.hidden = false;
    markHere();
    setMapView(bigmap.dataset.view || "model");
    const f = bigmap.dataset.view === "model" ? (kbKeys() && hereTag()) || bigmap.querySelector(".bigmap-view") : mapNav.querySelector(".here") || mapNav.querySelector("button:not([disabled]):not([hidden])");
    if (f) f.focus({ preventScroll: true });
  }
  // キーで地図を開いたとき（指示書 109 への回答）は、いまいる棟の名札を選ぶ
  const kbKeys = () => !!(window.Touch && TC().kbMode && TC().kbMode());
  function hereTag() {
    const b = campusRooms().find((q) => q.here);
    const L = bigmap && bigmap.querySelector(".c3-layer");
    return L && ((b && L.querySelector(`.c3-bld[data-bld="${b.id}"]`)) || L.querySelector(".c3-bld"));
  }
  function closeMap(back) {
    if (!bigmap || bigmap.hidden) return;
    bigmap.hidden = true;
    if (window.Campus3D) window.Campus3D.close();
    if (back && mapFrom && mapFrom.isConnected) mapFrom.focus({ preventScroll: true });
  }
  // いまいる所（廊下ではいちばん近いドア、部屋の中ではその部屋）
  function hereKey() {
    const sc = curContext();
    if (sc === "corridor") {
      const me = corridor.me;
      let best = null;
      data.rooms.forEach((r, i) => { const d = Math.abs(doorX(i) - me.x); if (!best || d < best.d) best = { d, key: { door: i } }; });
      for (const sp of SPECIAL_DOORS) { const d = Math.abs(specialX(sp) - me.x); if (d < best.d) best = { d, key: { door: sp } }; }
      return best ? best.key : null;
    }
    if (sc === "classroom") { const i = data.rooms.findIndex((r) => r.id === room.id); return i >= 0 ? { door: i } : null; }
    const sp = SPECIAL_DOORS.find((q) => q.id === sc);
    return sp ? { door: sp } : null;
  }
  function hereName() {
    const k = hereKey();
    if (!k) return "";
    const sc = curContext();
    const nm = typeof k.door === "object" ? k.door.name : `${data.rooms[k.door].name}の教室`;
    return sc === "corridor" ? `廊下（${nm}の前）` : nm;
  }
  function markHere() {
    if (!mapNav) return;
    const k = hereKey();
    for (const b of mapNav.querySelectorAll(".map-room")) {
      const on = !!k && (typeof k.door === "object" ? b.dataset.special === k.door.id : +b.dataset.i === k.door && !b.dataset.special);
      b.classList.toggle("here", on);
      if (on) b.setAttribute("aria-current", "location"); else b.removeAttribute("aria-current");
    }
  }
  // 今どこにいるか: corridor / classroom / staff / music / career / null（黒板・解説・校内News などでは地図を出さない）
  function curContext() {
    const vis = (id) => { const e = document.getElementById(id); return e && !e.hidden; };
    if (root && !root.hidden && scene && !root.classList.contains("zooming")) return scene === "corridor" || scene === "classroom" || scene === "staff" ? scene : null;
    if (vis("music")) return "music";
    if (vis("career")) return "career";
    return null;
  }
  function toCorridorFromHere() {
    const sc = curContext();
    if (sc === "classroom") { showCorridor(data, faces, room.id, onEnterRoom); return; }
    if (sc === "staff" && handlers.special) { handlers.special(null); return; }
    location.hash = data && data.edition === "jp" ? "#/jp/" : "#/";
  }
  // 地図で選んだ所へ行く
  function mapTravel(dest) {
    closeMap();
    if (curContext() === "corridor") { arrive(dest); return; }
    pendingTravel = dest;
    const sc = curContext();
    // 教室の中からは、行き先のドアの前（物なら、今の教室のドアの前）に出てから
    if (sc === "classroom") { const id = typeof dest.door === "number" ? data.rooms[dest.door].id : dest.door ? dest.door.id : room.id; showCorridor(data, faces, id, onEnterRoom); return; }
    toCorridorFromHere();
  }
  // 廊下で、その前へ。遠いときは短く暗くして、着く手前から走る
  function arrive(dest) {
    if (dest.open) { openMap(); return; }
    if (scene !== "corridor" || corridor.entering) return;
    if (dest.room) { const i = data.rooms.findIndex((r) => r.id === dest.room); if (i < 0) return; dest = { door: i }; } // 隣の棟の部屋（指示書 100）
    if (dest.x != null) { const me0 = corridor.me; if (Math.abs(dest.x - me0.x) > Math.max(160, VW * 0.8) && !reduceMotion()) warpTo(dest.x); walkTo(dest.x, FLOOR_FAR + 14); return; } // 建物の入り口へ
    const me = corridor.me;
    let x;
    if (dest.go) { const t = touchById(dest.go); if (!t || !t.rect) return; x = t.rect[0] + t.rect[2] / 2; }
    else x = targetX(dest.door);
    const far = Math.abs(x - me.x) > Math.max(160, VW * 0.8);
    corridor.atDoor = null; // 前に止まったドアは、走り出したら消す（stopAt は、走っている間にもう一度押すとすぐ着くのに使う）
    const go = () => { if (dest.go) goShortcut(dest.go); else goNearDoor(dest.door, true); };
    if (!far || reduceMotion()) { if (far) warpTo(x); go(); return; }
    // 走り出し → 暗く → 手前に出る → 走って着く
    me.dir = x > me.x ? "right" : "left";
    root.classList.add("warp");
    corridor.warping = true;
    setTimeout(() => {
      warpTo(x);
      root.classList.remove("warp");
      corridor.warping = false;
      go();
    }, 220);
  }
  function warpTo(x) {
    const me = corridor.me, side = me.x < x ? -1 : 1;
    me.x = me.tx = Math.max(16, Math.min(worldW() - 16, x + side * 70));
    corridor.camX = clampCam(me.x - VW / 2);
    corridor.freeCam = false;
  }
  // ---- 右下の小さな地図
  function ensureMini() {
    if (mini) return mini;
    mini = document.createElement("button");
    mini.type = "button";
    mini.id = "mini-map";
    mini.className = "mini-map";
    mini.setAttribute("aria-label", "校内マップを開く");
    mini.setAttribute("aria-haspopup", "dialog");
    mini.hidden = true;
    const cv = document.createElement("canvas");
    cv.width = 240; cv.height = 96;
    const lb = document.createElement("span");
    lb.className = "mini-map-label";
    lb.textContent = "地図";
    mini.append(cv, lb);
    for (const ev of ["pointerdown", "pointerup"]) mini.addEventListener(ev, (e) => e.stopPropagation());
    mini.addEventListener("click", (e) => { e.stopPropagation(); openMap(); });
    document.body.append(mini);
    setInterval(placeMini, 300);
    return mini;
  }
  function placeMini() {
    if (!mini) return;
    const sc = data ? curContext() : null;
    const show = !!sc;
    if (mini.hidden === show) { mini.hidden = !show; room.hintAt = 0; } // 地図が出たり消えたりしたら、教室の下の案内の文をすぐ置き直す
    document.body.classList.toggle("mini-on", show); // 教室の「黒板を見る」を地図の上へ
    mini.dataset.ctx = sc || "";
    if (show) drawMini();
  }
  // 地図の絵: 校舎の形（場所ごとに色を変えた帯）、ドアの印、自分の点
  function mapShape(w, h) {
    const W = worldW(), pad = 8, y = h * 0.34, bh = h * 0.38;
    const X = (wx) => pad + (wx / W) * (w - pad * 2);
    const C = { class: ["#a8743f", "教室棟"], bridge: ["#8a8474", ""], hall: ["#c9a45a", "ホール"], staff: ["#5f7a68", "職員棟"] };
    // 校舎の形（069 の2回目）: 教室棟・ホール・職員棟は太く、渡り廊下は細く
    return { X, y, bh, pad, segs: zones().map((z) => ({ a: z.a, b: z.b, c: C[z.id][0], label: C[z.id][1], thin: z.id === "bridge" })) };
  }
  function meWorldX() {
    const sc = curContext();
    if (sc === "corridor") return corridor.me.x;
    const k = hereKey();
    return k ? targetX(k.door) : 0;
  }
  function drawShape(g, w, h, opts = {}) {
    const S = mapShape(w, h);
    g.clearRect(0, 0, w, h);
    g.fillStyle = "rgba(20,16,10,.82)";
    g.fillRect(0, 0, w, h);
    for (const sg of S.segs) {
      const a = S.X(sg.a), b = S.X(sg.b);
      if (b - a < 1) continue;
      g.fillStyle = sg.c;
      if (sg.thin) g.fillRect(a, S.y + S.bh * 0.3, b - a, S.bh * 0.4); else g.fillRect(a, S.y, b - a, S.bh);
      if (opts.labels && sg.label) { g.fillStyle = "#f4f1e6"; g.font = `${Math.round(h * 0.16)}px sans-serif`; g.textAlign = "center"; g.fillText(sg.label, (a + b) / 2, S.y - h * 0.08); }
    }
    g.fillStyle = "#2b2219";
    data.rooms.forEach((r, i) => g.fillRect(S.X(doorX(i)) - 1, S.y, 2, S.bh * 0.45));
    for (const sp of SPECIAL_DOORS) g.fillRect(S.X(specialX(sp)) - 1, S.y, 2, S.bh * 0.45);
    const mx = S.X(meWorldX()), my = S.y + S.bh * 0.7, t = performance.now() / 1000;
    const r = h * 0.09 * (reduceMotion() ? 1 : 1 + 0.25 * Math.sin(t * 5));
    g.fillStyle = "rgba(255,217,90,.35)";
    g.beginPath(); g.arc(mx, my, r * 2, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#ffd95a";
    g.beginPath(); g.arc(mx, my, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#2b2219"; g.lineWidth = 2; g.stroke();
  }
  function drawMini() {
    const now = performance.now();
    if (now - miniAt < 120) return;
    miniAt = now;
    const cv = mini.querySelector("canvas");
    const g = cv.getContext("2d");
    if (g && data) drawMiniModel(g, cv.width, cv.height);
  }
  function drawPlan() {
    const cv = bigmap.querySelector(".bigmap-plan");
    const w = Math.max(240, Math.round(cv.clientWidth || 300)), h = Math.round(w * 0.22);
    cv.width = w * 2; cv.height = h * 2;
    const g = cv.getContext("2d");
    if (!g) return;
    // 069 の3回目: 2つの校舎を並べ、間の道でつなぐ（日本の学校は右、世界の学校は左）
    const jp = data && data.edition === "jp", mw = Math.round(w * 0.74), ow = w - mw - 6, ox = jp ? 0 : mw + 6;
    g.setTransform(2, 0, 0, 2, jp ? (ow + 6) * 2 : 0, 0);
    drawShape(g, mw, h, { labels: true });
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.fillStyle = "rgba(20,16,10,.82)"; g.fillRect(ox, 0, ow, h);
    const by = h * 0.34, bh = h * 0.38;
    g.fillStyle = "#8a8474"; g.fillRect(jp ? ow - 2 : mw - 2, by + bh * 0.35, 10, bh * 0.3); // 間の道
    g.fillStyle = jp ? "#a0522d" : "#c9c0a8"; g.fillRect(ox + 6, by, ow - 12, bh);
    g.fillStyle = jp ? "#6a3018" : "#3a3a44"; g.fillRect(ox + 4, by - 4, ow - 8, 4); // 屋根
    g.fillStyle = "#f4f1e6"; g.font = `${Math.round(h * 0.16)}px sans-serif`; g.textAlign = "center";
    g.fillText(jp ? "世界の棟" : "日本の棟", ox + ow / 2, by - h * 0.08);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  // 最初に開いたとき（指示書 087）は、黒板のデータ（graph.json）を待たずに、教室の名前だけの d（d.lite）で廊下を出す。
  // データが届いたら、同じ廊下のまま（立っている所・見ている所・歩いている先はそのまま）入れ替える。人数の文字と、
  // 窓からのぞく人・掲示板・名言などは、そのときに出る。データが届く前にドアの前に着いたら、届くまで待って入る
  let liteDone = null, liteEnter = null; // liteEnter: データが届く前に頼まれた教室（enterClassroom）
  function showCorridor(d, f, fromRoom, enter) {
    PM("showCorridor");
    const upgrade = !!(d && !d.lite && data && data.lite && scene === "corridor" && root && !root.hidden && !fromRoom);
    const keep = upgrade ? { me: corridor.me, camX: corridor.camX, target: corridor.target, freeCam: corridor.freeCam, stopAt: corridor.stopAt, atDoor: corridor.atDoor } : null;
    if (!d.lite) loadQuotes(); // 名言は、データが届いてから（最初の読み込みの通り道をあける）
    data = d;
    onEnterRoom = enter;
    setup();
    if (f && f !== faces) loadFaces(f);
    root.hidden = false;
    scene = "corridor";
    root.dataset.scene = scene;
    root.dataset.place = "corridor"; // 右上のボタンの出し分け（指示書 022）
    if (window.PlaylistButton) window.PlaylistButton.hide();
    resize();
    const i = Math.max(0, data.rooms.findIndex((r) => r.id === fromRoom));
    const spFrom = SPECIAL_DOORS.find((q) => q.id === fromRoom);
    const fx = fromRoom === "office" ? worldW() - 40 : spFrom ? specialX(spFrom) : doorX(i); // 校長室（指示書 074）から戻ったら、校長室の扉の前
    // 教室から戻ってきたら、そのドアの前に立つ
    corridor.me = { x: fx, y: FLOOR_FAR + 14, tx: fx, ty: FLOOR_FAR + 14, dir: "down", step: 0, stepT: 0, s: 1, a: 1 };
    if (!fromRoom) { corridor.me.x = corridor.me.tx = doorX(0) - 30; corridor.me.y = corridor.me.ty = 150; }
    buildCorridorLabels();
    corridor.me.y = corridor.me.ty = Math.min(corridor.me.y, floorNear()); // 案内図に隠れないところに立つ
    corridor.target = null;
    corridor.stopAt = corridor.atDoor = null;
    corridor.entering = 0;
    corridor.openDoor = -1;
    corridor.freeCam = false;
    corridor.here = -1;
    corridor.spots = null;
    corridor.ajar = [];
    corridor.peek = null; // 窓からのぞく人（指示書 053）は、廊下に着くたびに数え直す
    corridor.npcs = makeNPCs();
    corridor.left = LEFT_PAD();
    gesture.id = null;
    corridor.camX = clampCam(corridor.me.x - VW / 2);
    if (keep) { Object.assign(corridor, keep); if (liteDone) { liteDone(); liteDone = null; } }
    // 名札などは上で一度作った（同じデータでもう一度作ると、画面の組み立てがやり直しになり、遅いスマホで開くのが遅れる）。
    // 大きさと位置も、最初の絵を描く前に合わせておく（最初の絵のあとで組み立て直さないように）
    placeCorridorLabels(corridor.me);
    PM("showCorridor/labels");
    start();
    if (keep && liteEnter) { const id = liteEnter; liteEnter = null; if (data.rooms.some((r) => r.id === id && r.count >= 12)) { showClassroom(id); return; } }
    // 部屋の中の地図で選んだ行き先（指示書 069）: 廊下に出たら、すぐその前へ
    if (pendingTravel) { const d = pendingTravel; pendingTravel = null; requestAnimationFrame(() => arrive(d)); }
  }

  // 最初に押して離されたあと（または ms ミリ秒たったら）、1回だけ fn を呼ぶ
  function afterFirstPress(fn, ms) {
    let done = false;
    const go = () => { if (done) return; done = true; clearTimeout(tm); window.removeEventListener("pointerup", up, true); fn(); };
    const up = () => setTimeout(go, 0);
    const tm = setTimeout(go, ms);
    window.addEventListener("pointerup", up, true);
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
      el.querySelector("small").textContent = data.lite ? "…" : r.count < 12 ? "準備中" : `${r.count}組`; // 人数はデータが届いてから（指示書 087）
      // 押した指は #school が受け持つ（なぞりを拾うため）ので、軽く押して離したら gestureUp からも呼ぶ
      el._act = () => fireTouch(touchById(`door-${r.id}`));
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
      el._act = () => fireTouch(touchById(`door-${sp.id}`));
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
      b.addEventListener("click", (ev) => { ev.stopPropagation(); mapTravel({ door: i }); });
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
      b.addEventListener("click", (ev) => { ev.stopPropagation(); mapTravel({ door: sp }); });
      map.append(b);
    }
    // 近道（指示書 062）: 教室ではない物の前まで走り、着いたら物を押したときと同じように反応する
    for (const sc of SHORTCUTS) {
      const b = document.createElement("button");
      b.className = "map-go";
      b.dataset.go = sc.id;
      if (sc.kind) { b.dataset.kind = sc.kind; b.hidden = true; } // 謎解きのしかけは、出ているときだけ（毎コマ見直す）
      const ic = document.createElement("span");
      ic.className = "map-go-ic";
      ic.setAttribute("aria-hidden", "true");
      ic.textContent = sc.icon;
      const nm = document.createElement("span");
      nm.textContent = sc.name;
      b.append(ic, nm);
      b.setAttribute("aria-label", `${sc.name}へ`);
      b.addEventListener("click", (ev) => { ev.stopPropagation(); mapTravel({ go: sc.id }); });
      map.append(b);
    }
    mountMap(map); // 大きな全体マップの中に入れる（指示書 069。下の帯はやめ、右下の小さな地図から開く）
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
      nb._act = () => { const t = touchById("notice"); if (t) approach(t); }; // 掲示板の前まで歩いてから開く（指示書 048）
      nb._go = () => {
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
    // 校内News の掲示板（指示書 050）。近づいて押すと #/news。新しい記事が増えていたら「NEW」
    const nw = document.createElement("button");
    nw.className = "news-obj";
    nw.setAttribute("aria-label", "校内Newsの掲示板: 押すと校内Newsを読む");
    nw.innerHTML = `<span class="news-obj-title">校内News</span><span class="news-obj-paper"><b>新しい記事</b></span><span class="news-obj-new" hidden>NEW</span>`;
    nw._act = () => { const t = touchById("news"); if (t) approach(t); };
    nw.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (performance.now() - gesture.panned < 400) return;
      actOnce(nw);
    });
    overlay.append(nw);
    fillNewsBoard(nw);
    // 今日の時間割の紙（指示書 125）。「今年で○年」の掲示板の左の壁に貼る（今ある物は動かさない）。近づいて押すと #/today/
    const tp = document.createElement("button");
    tp.className = "tt-paper";
    tp._act = () => { const t = touchById("today"); if (t) approach(t); };
    tp.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (performance.now() - gesture.panned < 400) return;
      actOnce(tp);
    });
    overlay.append(tp);
    fillTodayPaper(tp);
    // ロックの街めぐりの板書。近づいて押すと #/rock/
    const rk = document.createElement("button");
    rk.className = "rock-board";
    rk.setAttribute("aria-label", "ロックの街めぐりの板書: 押すと大きく見る");
    rk._act = () => { const t = touchById("rock"); if (t) approach(t); };
    rk.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (performance.now() - gesture.panned < 400) return;
      actOnce(rk);
    });
    { const b = document.createElement("b"); b.textContent = "ロックの街めぐり"; const cv = document.createElement("canvas"); rk.append(b, cv); if (window.loadJS) window.loadJS("rockmap.js", "RockMap").then((R) => { if (R) R.mini(cv); }).catch(() => {}); }
    overlay.append(rk);
    // 額の壁の札（指示書 064）。字は HTML で重ね、全部読めるように。札の板は廊下の絵が描く
    const fp = document.createElement("div");
    fp.className = "frames-plate";
    fp.textContent = "教えた者から、教わった者へ";
    fp.hidden = true;
    overlay.prepend(fp);
    const sign = document.createElement("div");
    sign.className = "school-sign" + (data.edition === "jp" ? " jp" : "");
    sign.textContent = data.edition === "jp" ? "日本の棟" : "世界の棟";
    overlay.append(sign);
    const hint = document.createElement("div");
    hint.className = "school-hint walk";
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
    cancelApproach();
    const me = corridor.me;
    corridor.stopAt = corridor.atDoor = null;
    corridor.target = sp;
    corridor.freeCam = false;
    gesture.mode = gesture.mode === "hold" ? null : gesture.mode;
    me.tx = specialX(sp);
    me.ty = FLOOR_FAR + 4;
    const dist = Math.hypot(me.tx - me.x, me.ty - me.y);
    me.speed = dist > RUN_FROM ? Math.max(SPEED, dist / RUN_TIME) : SPEED;
  }
  // 案内図の近道（指示書 062）。kind があるものは、その物が廊下に出ているときだけボタンを出す
  const SHORTCUTS = [{ id: "news", name: "校内News", icon: "📰" }, { id: "spot-principal", name: "校長室", icon: "🚪", kind: "principal" },
    { id: "spot-frames", name: "額の壁", icon: "🖼", kind: "frames" }, { id: "spot-broadcast", name: "放送室", icon: "📻", kind: "broadcast" }];
  // 近道のボタン: 物の前まで走り、着いたら押したときと同じ反応（吹き出し）。走っている間にもう一度押すと、すぐ着く
  function goShortcut(id) {
    if (corridor.entering) return;
    const me = corridor.me, pd = corridor.pending;
    if (pd && pd.id === id && pd.map) { me.x = me.tx = pd.x; me.y = me.ty = pd.y; arriveApproach(); return; }
    const t = touchById(id);
    if (!t) return;
    approach(t);
    const p = corridor.pending;
    if (!p) return; // もう前にいて、すぐ反応した
    p.map = true;
    corridor.freeCam = false; // 案内図から行くときは、画面が自分についていく
    const dist = Math.hypot(me.tx - me.x, me.ty - me.y);
    me.speed = Math.max(SPEED, dist / APPROACH_TIME);
  }
  // 校内案内図のボタン: ドアの前まで歩いて（遠ければ走って）止まる。自動では入らない（指示書 038）。
  // 着いたら「○○: ドアを押すと入ります」を出し、ドアの目印を光らせる。ドアか名札を押すと入る
  function goNearDoor(key, fast) {
    if (corridor.entering) return;
    if (typeof key === "number" && data.rooms[key].count < 12) return;
    const me = corridor.me;
    // 走っている間に同じボタンをもう一度押すと、すぐ着く（指示書 062）
    if (corridor.stopAt === key && Math.hypot(me.tx - me.x, me.ty - me.y) > 1) { me.x = me.tx; me.y = me.ty; return; }
    cancelApproach();
    const x = targetX(key);
    corridor.target = null;
    corridor.freeCam = false;
    gesture.mode = gesture.mode === "hold" ? null : gesture.mode;
    if (Math.abs(me.x - x) < 1 && Math.abs(me.y - (FLOOR_FAR + 4)) < 1) { corridor.stopAt = null; corridor.atDoor = key; me.dir = "up"; touch.syncAt = 0; return; }
    corridor.atDoor = null;
    corridor.stopAt = key;
    me.tx = x;
    me.ty = FLOOR_FAR + 4;
    const dist = Math.hypot(me.tx - me.x, me.ty - me.y);
    // 地図から（指示書 069）は2秒以内に着くように、少し速く走る
    me.speed = dist > RUN_FROM ? Math.max(SPEED, dist / (fast ? 1.4 : RUN_TIME)) : fast ? Math.max(SPEED, dist / 1.4) : SPEED;
  }
  const doorName = (key) => (typeof key === "object" ? key.name : `${data.rooms[key].name}の教室`);
  const doorTouchId = (key) => (typeof key === "object" ? `door-${key.id}` : `door-${data.rooms[key].id}`);
  function goToDoor(i) {
    if (data.rooms[i].count < 12 || corridor.entering) return;
    cancelApproach();
    const me = corridor.me;
    corridor.stopAt = corridor.atDoor = null;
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
    // 押せるもの（登録したもの。指示書 023）。触ると反応するものは、反応しながら、いつもどおりそこへ歩く
    let t = touchAtPx(p.x * scale, p.y * scale);
    // 指が触れたときに生徒がいたら、離すまでに少し動いても、その生徒に話しかける
    const d = touch.downNpc;
    touch.downNpc = null;
    if (d && performance.now() - d.at < 1000 && Math.hypot(d.x - p.x * scale, d.y - p.y * scale) < 14 && (!t || !t.id.startsWith("npc-"))) {
      t = touchables().find((q) => q.id === d.id) || t;
    }
    if (t) {
      // 物・生徒・掲示板は、近くへ歩いて向き合ってから反応する（指示書 048）。ドアは今までどおり（前まで歩いて入る）
      if (t.spot || t.id.startsWith("npc-") || t.id.startsWith("peek-") || t.id === "notice" || t.id === "news" || t.id === "today" || t.id === "rock" || t.id === "reqbox") approach(t);
      else { fireTouch(t); keepView(); }
      return;
    }
    // 床をタップ: そこまで自動で歩く。遠ければ走る。なぞって先を見ていたら、画面はその場所のまま、端のすぐ外から入ってくる
    // （前は画面が自分の所へ戻り、そこからゆっくり歩いていた。raijyo さん 2026-12-31「長い距離の移動がだるい」）
    const looking = corridor.freeCam, me = corridor.me;
    walkTo(p.x + corridor.camX, p.y);
    const dist = Math.hypot(me.tx - me.x, me.ty - me.y);
    if (dist > RUN_FROM) me.speed = Math.max(SPEED, dist / 1.2);
    if (looking) keepView();
  }

  // ---- 近くへ歩いてから、話す・触る（指示書 048）
  // 押した物の手前（生徒なら隣の、近いほうの横）まで歩き、向きを合わせてから fireTouch する。
  // 歩いている間に床や別の物を押したり、矢印キーで歩いたりしたら、前の物はやめる（cancelApproach）
  const APPROACH_TIME = 1.1; // 遠くても、この秒数ほどで着く速さで走る（押してから始まるまで1.5秒ほどに収める）
  function approach(t) {
    cancelApproach();
    const me = corridor.me;
    let x, y, npc = null;
    if (t.id.startsWith("npc-")) {
      npc = corridor.npcs[+t.id.slice(4)];
      if (!npc) return;
      npc.talk = 99; // 着くまで待っていてもらう
      // 隣の、近いほうの横（重ならない距離）
      const side = me.x <= npc.x ? -1 : 1;
      x = npc.x + side * 15;
      if (x < 16 || x > worldW() - 16) x = npc.x - side * 15;
      y = npc.y;
    } else {
      const r = t.rect;
      x = r[0] + r[2] / 2;
      // 物の手前の床（壁の物は壁ぎわ、床の物はその少し手前）
      y = r[1] + r[3] + 3;
    }
    x = Math.max(16, Math.min(worldW() - 16, x));
    y = Math.max(FLOOR_FAR, Math.min(floorNear(), y));
    corridor.target = null;
    corridor.stopAt = corridor.atDoor = null;
    corridor.freeCam = false;
    gesture.mode = gesture.mode === "hold" ? null : gesture.mode;
    corridor.pending = { id: t.id, npc, x, y, at: performance.now() };
    me.tx = x;
    me.ty = y;
    keepView(); // 画面の外にいるときは、画面の端から入ってくる（指示書 047）
    const dist = Math.hypot(me.tx - me.x, me.ty - me.y);
    me.speed = Math.max(SPEED, dist / APPROACH_TIME);
    if (dist < 0.8) arriveApproach();
  }
  function cancelApproach() {
    const pd = corridor.pending;
    if (!pd) return;
    corridor.pending = null;
    if (pd.npc && pd.npc.talk > 5) pd.npc.talk = 0.6; // 待ってもらっていた生徒は、また歩き出す
  }
  // 着いた: 向きを合わせてから反応させる
  function arriveApproach() {
    const pd = corridor.pending, me = corridor.me;
    corridor.pending = null;
    const t = touchById(pd.id);
    if (!t) { if (pd.npc) pd.npc.talk = 0.6; return; }
    if (pd.npc) {
      // 2人で顔を見合わせる（相手の向きは updateNPCs が、話しかけられている間こちらへ向ける）
      me.dir = pd.npc.x > me.x ? "right" : "left";
      pd.npc.dir = pd.npc.x > me.x ? "left" : "right";
    } else {
      const r = t.rect, cx = r[0] + r[2] / 2;
      me.dir = Math.abs(cx - me.x) > 10 ? (cx > me.x ? "right" : "left") : "up";
    }
    me.step = 0;
    const res = fireTouch(t) || {};
    // 吹き出しが消えるまで向き合ったまま。消えたら相手はまた歩き出す
    if (pd.npc) pd.npc.talk = res.text ? sayLength(res) + 0.3 : 1.5;
  }
  // 吹き出しが出ている秒数（fireTouch の say と同じ決め方）
  const sayLength = (r) => Math.max(r.sec || (r.img || (r.buttons && r.buttons.length) ? 5 : 3.2), (r.text || "").length / 8);

  // 押した物を画面に残す（指示書 047）。廊下で物を押したら、画面はその場所に止めたままにする。
  // 自分の生徒が画面の外にいて、そこへ歩くときは、画面の外の道のりを省き、画面の端のすぐ外から歩いて入ってくる
  function keepView() {
    if (scene !== "corridor" || corridor.entering) return;
    const me = corridor.me, L = corridor.camX, R = corridor.camX + VW;
    corridor.freeCam = true;
    const walking = Math.hypot(me.tx - me.x, me.ty - me.y) > 1;
    if (!walking || (me.x >= L - 2 && me.x <= R + 2)) return;
    me.x = me.x < L ? L - 12 : R + 12;
    me.y = Math.max(FLOOR_FAR, Math.min(floorNear(), me.y));
    const dist = Math.hypot(me.tx - me.x, me.ty - me.y);
    me.speed = dist > RUN_FROM ? Math.max(SPEED, dist / RUN_TIME) : SPEED;
  }

  function walkTo(wx, y) {
    cancelApproach();
    corridor.target = null;
    corridor.stopAt = corridor.atDoor = null;
    corridor.freeCam = false;
    corridor.me.speed = SPEED;
    corridor.me.tx = Math.max(16, Math.min(worldW() - 16, wx));
    corridor.me.ty = Math.max(FLOOR_FAR, Math.min(floorNear(), y));
  }

  // 歩ける手前の端。校内案内図に隠れるところへは行かない
  function floorNear() {
    // 右下の小さな地図（指示書 069）に、自分の生徒が隠れないところまで
    const map = mini && !mini.hidden && mini.getClientRects().length ? mini : null;
    if (!map || !canvas) return FLOOR_NEAR;
    const top = (map.getBoundingClientRect().top - canvas.getBoundingClientRect().top) / scale - 2;
    return Math.max(FLOOR_FAR + 20, Math.min(FLOOR_NEAR, top));
  }

  // 廊下の指（マウス）の操作。短く押すとそこへ歩く、押し続けると指のほうへ歩き続けて離すと止まる、
  // 横になぞると景色が動く（自分は動かない）
  function gestureDown(ev) {
    if (blocked || scene !== "corridor" || gesture.id != null || corridor.entering) return;
    if (ev.button > 0) return;
    // 案内図やボタンの上では何もしない（それぞれのボタンが受ける）
    if (ev.target.closest && ev.target.closest(".school-map, .chip, .school-back, .school-skip")) return;
    gesture.id = ev.pointerId;
    gesture.mode = "tap";
    gesture.t0 = performance.now();
    gesture.x0 = gesture.x = ev.clientX;
    gesture.y0 = gesture.y = ev.clientY;
    gesture.cam0 = corridor.camX;
    gesture.v = 0;
    gesture.lastX = ev.clientX;
    gesture.lastT = ev.timeStamp; // 速さは指が動いた時刻で測る（画面が混んで知らせが遅れても、はらった速さが変わらないように）
    // すべっている景色は、触れたら止まる（止めるために触れただけなら、歩かない）
    if (Math.abs(corridor.fling || 0) > 60) gesture.mode = "stop";
    corridor.fling = 0;
    gesture.plate = (ev.target.closest && ev.target.closest(".plate-label, .notice-board, .news-obj, .tt-paper, .rock-board")) || null;
    gesture.onPlate = !!gesture.plate;
    try { root.setPointerCapture(ev.pointerId); } catch (e) { /* 取れなくてもよい */ }
  }

  function gestureMove(ev) {
    if (ev.pointerId !== gesture.id) return;
    gesture.x = ev.clientX;
    gesture.y = ev.clientY;
    const dx = gesture.x - gesture.x0, dy = gesture.y - gesture.y0;
    if ((gesture.mode === "tap" || gesture.mode === "stop") && Math.abs(dx) > PAN_PX && Math.abs(dx) > Math.abs(dy)) gesture.mode = "pan";
    if (gesture.mode === "pan") {
      corridor.freeCam = true;
      corridor.camX = clampCam(gesture.cam0 - dx / scale);
      const now = ev.timeStamp, ms = now - gesture.lastT;
      gesture.panned = performance.now();
      if (ms > 8) { gesture.v = gesture.v * 0.4 + ((gesture.lastX - gesture.x) / scale / ms) * 1000 * 0.6; gesture.lastX = gesture.x; gesture.lastT = now; }
    }
  }

  function gestureUp(ev) {
    if (ev.pointerId !== gesture.id) return;
    const mode = gesture.mode;
    gesture.id = null;
    gesture.mode = null;
    if (scene !== "corridor") return;
    // 指ではらうと、離したあとも景色がすべって進み、だんだん止まる（スマホで長い廊下を見渡しやすく）
    if (mode === "pan" && ev.type === "pointerup" && ev.pointerType === "touch" && !reduceMotion() && ev.timeStamp - gesture.lastT < 80 && Math.abs(gesture.v) > 60) {
      corridor.fling = Math.max(-1600, Math.min(1600, gesture.v * 1.9));
    }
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

  // 左の余白が変わったら（第2章を始めた。指示書 065）、人と景色も同じだけずらす（ドアとの位置はそのまま）
  function syncLeftPad() {
    const L = LEFT_PAD();
    if (corridor.left == null) { corridor.left = L; return; }
    const d = L - corridor.left;
    if (!d) return;
    corridor.left = L;
    const me = corridor.me;
    me.x += d; me.tx += d;
    for (const n of corridor.npcs) { n.x += d; n.from += d; n.to += d; }
    if (corridor.pending) corridor.pending.x += d;
    corridor.camX = clampCam(corridor.camX + d);
  }
  function updateCorridor(dt) {
    syncLeftPad();
    const me = corridor.me;
    updatePeeks(dt);
    // キーボードでも歩ける
    const k = (a, b) => keysHeld.has(a) || keysHeld.has(b);
    updateHold();
    if (!corridor.entering && (k("ArrowLeft", "a") || k("ArrowRight", "d") || k("ArrowUp", "w") || k("ArrowDown", "s"))) {
      cancelApproach();
      corridor.target = null;
      corridor.stopAt = corridor.atDoor = null;
      corridor.freeCam = false;
      me.speed = SPEED;
      me.tx = me.x + (k("ArrowRight", "d") ? 20 : k("ArrowLeft", "a") ? -20 : 0);
      me.ty = Math.max(FLOOR_FAR, Math.min(floorNear(), me.y + (k("ArrowDown", "s") ? 20 : k("ArrowUp", "w") ? -20 : 0)));
      me.tx = Math.max(16, Math.min(worldW() - 16, me.tx));
    }
    updateNPCs(dt);
    for (const s of hotspots()) if (s.t >= 0) s.t += dt;
    // 入りかけたところで行き先がなくなったら、入るのをやめて廊下に戻る（行き先なしで入ろうとして画面が止まることがあった）
    if (corridor.entering && corridor.target == null) { corridor.entering = 0; corridor.openDoor = -1; me.a = 1; me.y = me.ty = Math.max(FLOOR_FAR, me.y); }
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
      if (arrived && corridor.pending && Math.hypot(me.x - corridor.pending.x, me.y - corridor.pending.y) < 1) arriveApproach();
      else if (arrived && corridor.target != null && Math.abs(me.x - targetX(corridor.target)) < 1 && data.lite) {
        // 黒板のデータがまだ届いていない（指示書 087）: ドアの前で待つ。届いたら、次のコマからそのまま入る
        me.dir = "up";
        if (!liteDone) TC().loading(new Promise((ok) => { liteDone = ok; }));
      } else if (arrived && corridor.target != null && Math.abs(me.x - targetX(corridor.target)) < 1) {
        me.dir = "up";
        corridor.openDoor = typeof corridor.target === "object" ? -1 : corridor.target;
        corridor.entering = 0.001;
      } else if (arrived && corridor.stopAt != null && Math.abs(me.x - targetX(corridor.stopAt)) < 1) {
        me.dir = "up";
        corridor.atDoor = corridor.stopAt;
        corridor.stopAt = null;
        touch.syncAt = 0;
      } else if (arrived && keysHeld.has("Enter")) {
        const i = data.rooms.findIndex((r, j) => Math.abs(doorX(j) - me.x) < DOOR_W);
        if (i >= 0) goToDoor(i);
      }
    }
    if (corridor.fling && corridor.freeCam && !corridor.entering) {
      const c = clampCam(corridor.camX + corridor.fling * dt);
      if (c === corridor.camX) corridor.fling = 0; // 端まで来た
      corridor.camX = c;
      corridor.fling *= Math.exp(-dt * 1.4);
      if (Math.abs(corridor.fling) < 12) corridor.fling = 0;
    } else corridor.fling = 0;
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
  let stat = null; // { cv, key, clip } 動かない絵（clip: まだ一部だけ描いたとき、描いた幅）
  let statPainted = false; // このページで、動かない絵を描いたことがあるか
  let fb = null, fctx = null; // 画面1枚分の下書き（半ドット）
  let mid = null, mctx = null; // 触れるものと人の板（夕方と夜に暗くするため）
  const reduceMotion = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // 決まった並びの乱数（毎回同じ木目・傷・ステッカーになるように）
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  // 廊下の最初の1枚を一部だけ描くとき（buildStatic の clip）は、その幅に入らない四角を置かない（置いても切り取られて見えない。開くのを速くするため）
  let cull = null; // { g, x0, x1 }
  const R = (g, x, y, w, h, c) => {
    if (cull && g === cull.g && w >= 0 && (x > cull.x1 || x + w < cull.x0)) return;
    g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };

  // 開くまでの時間の内わけ（確認用。window.__pm があるときだけ、[名前, 時刻] を足す）
  const PM = (k) => { if (window.__pm) window.__pm.push([k, Math.round(performance.now())]); };
  // 日本時間の時と月（Date を偽の時刻にした確認でも同じように動く）。
  // 日本には夏時間がない（1952年から）ので、世界の標準時に9時間を足すだけで、端末の時刻の設定によらず同じになる。
  // 時刻の書き方（Intl.DateTimeFormat）で地域の時刻を調べると、遅いスマホでは開いてすぐの廊下で0.1秒近くかかるため、使わない
  function jst() {
    const t = new Date(new Date().getTime() + 9 * 3600e3);
    return { hour: t.getUTCHours(), month: t.getUTCMonth() + 1 };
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
  // 進路相談室（指示書 024）は職員室のとなり
  // 音楽室（指示書 010）は、教室のドアのすぐあと
  // 図書室（指示書 092）は職員室の奥（校長室の手前）。前からある物の場所を動かさないよう、いちばん後ろに足す
  const SPECIAL_DOORS = [{ id: "music", at: "end", name: "音楽室", sub: "楽器の名手" }, { id: "career", at: "end", name: "進路相談室", sub: "次の1枚" }, { id: "staff", at: "end", name: "職員室", sub: "先生たち" }, { id: "library", at: "end", name: "図書室", sub: "深い解説" }];
  function slotOfSpecial(sp) {
    const st = SPECIAL_DOORS.filter((q) => q.at === "start"), mid = SPECIAL_DOORS.filter((q) => q.at === "middle"), end = SPECIAL_DOORS.filter((q) => q.at === "end");
    if (sp.at === "start") return st.indexOf(sp);
    if (sp.at === "middle") return st.length + Math.ceil(data.rooms.length / 2) + mid.indexOf(sp);
    return st.length + mid.length + data.rooms.length + end.indexOf(sp);
  }
  // 職員棟（069）: 渡り廊下のあとに、音楽室・進路相談室・職員室。いちばん奥に校長室
  function specialX(sp) { return sp.at === "end" ? staffA() + DOOR_GAP / 2 + endDoors().indexOf(sp) * DOOR_GAP : LEFT_PAD() + slotOfSpecial(sp) * DOOR_GAP; }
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
    // 下の板は、上と左が明るく、下と右が暗い面取り（明かりは上から。指示書 084）
    R(g, x0 + 8, y0 + 54, DW - 16, 36, dark);
    R(g, x0 + 10, y0 + 56, DW - 20, 32, c);
    R(g, x0 + 10, y0 + 56, DW - 20, 1, light); R(g, x0 + 10, y0 + 56, 1, 32, light);
    R(g, x0 + 10, y0 + 87, DW - 20, 1, dark); R(g, x0 + DW - 11, y0 + 56, 1, 32, dark);
  }
  // 職員棟のドア（指示書 085）: 中の部屋の明かりが、戸の下のすき間と窓からもれて、床に落ちる
  function doorSpill(g, x0, y0, c, a = 0.14) {
    const WB = WALL_BASE * U;
    R(g, x0 + 2, WB - 1, DW - 4, 1, c);
    g.fillStyle = c; g.globalAlpha = a;
    g.beginPath(); g.moveTo(x0 + 2, WB); g.lineTo(x0 + DW - 2, WB); g.lineTo(x0 + DW + 18, WB + 34); g.lineTo(x0 - 18, WB + 34); g.closePath(); g.fill();
    g.globalAlpha = 1;
  }
  // どのドアにも: ちょうつがい、下の蹴り板とすり傷、戸の右の影（指示書 084）
  function doorFinish(g, x0, y0, double) {
    for (const hy of [y0 + 10, y0 + DH - 18]) { R(g, x0 - 1, hy, 3, 6, "#8a8a80"); R(g, x0 - 1, hy, 1, 6, "#c8c8be"); }
    R(g, x0 + 2, y0 + DH - 8, DW - 5, 6, "#00000030"); R(g, x0 + 2, y0 + DH - 8, DW - 5, 1, "#ffffff22");
    for (let k = 0; k < 4; k++) { g.globalAlpha = 0.35; scuff(g, x0 + 4 + Math.floor(Pixel.hash(x0 + k) * (DW - 16)), y0 + DH - 7 + (k % 3), 4 + (k % 3) * 2, (k % 2 ? 0.2 : -0.15), "#000", null); g.globalAlpha = 1; }
    if (double) R(g, x0 + DW / 2 - 1, y0 + DH - 8, 2, 6, "#00000030");
    g.globalAlpha = 0.18; R(g, x0 + DW, y0, 2, DH, "#000"); g.globalAlpha = 1;
  }
  function knob(g, x, y, c = "#e2b84a") { R(g, x, y, 5, 4, "#5a4020"); R(g, x, y, 4, 3, c); R(g, x + 1, y, 1, 1, "#fff3c0"); }
  function amp(g, x, y, w, h) {
    R(g, x, y, w, h, "#1b1b1f"); R(g, x + 2, y + 4, w - 4, h - 6, "#2c2c33");
    // 前の網（布の織り目）と、上のつまみの板、角の金具、左の照り、すり切れた角（指示書 084）
    for (let yy = y + 6; yy < y + h - 3; yy += 2) for (let xx = x + 3 + ((yy >> 1) % 2); xx < x + w - 3; xx += 2) R(g, xx, yy, 1, 1, "#3d3d46");
    R(g, x + 1, y + 1, w - 2, 3, "#2a2a30"); for (let k = 0; k < Math.floor((w - 6) / 4); k++) R(g, x + 3 + k * 4, y + 2, 2, 1, "#c9c9c9");
    for (const [a, b] of [[0, 0], [w - 2, 0], [0, h - 2], [w - 2, h - 2]]) R(g, x + a, y + b, 2, 2, "#8a8a92");
    R(g, x, y + 2, 1, h - 4, "#45454e"); R(g, x + w - 1, y + 2, 1, h - 4, "#0e0e12");
    R(g, x + 3, y + h - 3, 4, 1, "#55555f"); R(g, x + w - 6, y + h - 5, 3, 2, "#c9c9c9");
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
        footShadow(g, fx + 14, base, 16);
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
        footShadow(g, x0 - 16, base, 12); footShadow(g, x0 + DW + 13, base, 8);
        R(g, x0 - 26, base - 16, 18, 16, "#8a6a3a"); R(g, x0 - 26, base - 16, 18, 2, "#a8844c");
        R(g, x0 - 26, base - 9, 18, 1, "#5a4020");
        g.globalAlpha = 0.5; grain(g, x0 - 25, base - 15, 16, 6, "#6a4a22", 21, 2); grain(g, x0 - 25, base - 8, 16, 6, "#6a4a22", 23, 2); g.globalAlpha = 1; // 板の木目
        for (const [a, b] of [[1, 2], [15, 2], [1, 10], [15, 10]]) R(g, x0 - 26 + a, base - 16 + b, 1, 1, "#3a2a14"); // 釘
        R(g, x0 - 9, base - 16, 1, 16, "#5a4020"); R(g, x0 - 26, base - 1, 18, 1, "#4a3018");
        R(g, x0 - 20, base - 13, 6, 2, "#c0c0c0"); R(g, x0 - 20, base - 13, 6, 1, "#f0f0f0"); for (let k = 0; k < 3; k++) R(g, x0 - 19 + k * 2, base - 12, 1, 1, "#555"); // ハーモニカ
        R(g, x0 + DW + 6, base - 14, 12, 3, "#5a3a20"); R(g, x0 + DW + 6, base - 14, 12, 1, "#7a5a3a"); R(g, x0 + DW + 7, base - 11, 2, 11, "#5a3a20"); R(g, x0 + DW + 15, base - 11, 2, 11, "#4a2e18"); R(g, x0 + DW + 8, base - 5, 8, 1, "#4a2e18");
      },
    },
    jazz: {
      glow: "#ffb34a",
      art(g, x0, y0) {
        panelDoor(g, x0, y0, "#5a1a1e", "#3a0c10", "#7a2a2e");
        // 下の板のひし形の飾りと、真鍮の蹴り板（指示書 084）
        for (let k = 0; k < 5; k++) { const cx = x0 + DW / 2, cy = y0 + 72; R(g, cx - k, cy - 5 + k, k * 2 + 1, 1, "#7a2a2e"); R(g, cx - k, cy + 5 - k, k * 2 + 1, 1, "#7a2a2e"); }
        R(g, x0 + 4, y0 + DH - 12, DW - 8, 10, "#c9a24a"); R(g, x0 + 4, y0 + DH - 12, DW - 8, 1, "#f0d48a"); R(g, x0 + 4, y0 + DH - 3, DW - 8, 1, "#8a6a2a");
        for (let k = 0; k < 3; k++) R(g, x0 + 10 + k * 16, y0 + DH - 8, 6, 1, "#a8843a");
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
        // 下の板に、金色のレコードの飾り（指示書 084）
        disc(g, x0 + DW / 2, y0 + 72, 9, "#c9a24a"); disc(g, x0 + DW / 2, y0 + 72, 8, "#1e0e2a"); disc(g, x0 + DW / 2, y0 + 72, 3, "#e6c35a"); R(g, x0 + DW / 2, y0 + 72, 1, 1, "#1e0e2a");
        for (let k = 0; k < 2; k++) R(g, x0 + DW / 2 - 6 + k * 2, y0 + 66 + k, 3, 1, "#ffffff28");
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
        // シャッターのさびと、はったステッカー、取っ手（指示書 084）
        for (let k = 0; k < 6; k++) { g.globalAlpha = 0.35; R(g, x0 + 4 + Math.floor(Pixel.hash(k + 40) * (DW - 10)), y0 + 50 + Math.floor(Pixel.hash(k + 50) * 44), 2 + (k % 3), 1, "#8a5a3a"); g.globalAlpha = 1; }
        R(g, x0 + 8, y0 + 58, 12, 8, "#f3d86b"); R(g, x0 + 9, y0 + 60, 10, 1, "#1a1a1a"); R(g, x0 + 9, y0 + 63, 6, 1, "#1a1a1a");
        R(g, x0 + DW - 18, y0 + 76, 10, 10, "#f05a8a"); R(g, x0 + DW - 16, y0 + 78, 6, 6, "#ffffff"); R(g, x0 + DW - 15, y0 + 79, 4, 4, "#f05a8a");
        R(g, x0 + DW / 2 - 6, y0 + DH - 8, 12, 4, "#3a3d42"); R(g, x0 + DW / 2 - 6, y0 + DH - 8, 12, 1, "#5a5f66");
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
        footShadow(g, tx + 10, base, 12);
        R(g, tx, base - 22, 20, 22, "#2a2a2e"); R(g, tx + 2, base - 20, 2, 18, "#3a3a40"); R(g, tx + 16, base - 20, 2, 18, "#3a3a40");
        R(g, tx - 2, base - 28, 24, 6, "#3a3a40"); R(g, tx + 2, base - 27, 12, 4, "#111"); R(g, tx + 7, base - 26, 2, 2, "#e8443a");
        R(g, tx + 17, base - 28, 1, 4, "#c0c0c0"); R(g, tx + 3, base - 27, 3, 1, "#ffffff30"); R(g, tx - 2, base - 28, 24, 1, "#55555c"); // レコードの照りと台のふち
      },
    },
    pop: {
      glow: "#ff7ac0",
      art(g, x0, y0) {
        panelDoor(g, x0, y0, "#f07aaa", "#c4507e", "#ffb0d0");
        // 星のシール（指示書 084）
        for (const [a, b, c] of [[8, 50, "#ffe66a"], [DW - 14, 54, "#7ad8ff"], [12, 82, "#b48aff"]]) { R(g, x0 + a + 2, y0 + b, 1, 5, c); R(g, x0 + a, y0 + b + 2, 5, 1, c); R(g, x0 + a + 1, y0 + b + 1, 3, 3, c); }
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
        footShadow(g, x0 + DW + 15, base, 13); footShadow(g, x0 - 13, base, 10);
        R(g, x0 + DW + 4, base - 18, 22, 18, "#1e2430"); R(g, x0 + DW + 4, base - 18, 22, 2, "#3a4458"); R(g, x0 + DW + 25, base - 16, 1, 16, "#0c0f14");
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
        footShadow(g, x0 - 17, base, 15); footShadow(g, x0 + DW + 13, base, 8);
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
        footShadow(g, x0 - 17, base, 15); footShadow(g, x0 + DW + 15, base, 9);
        for (let k = 0; k < 3; k++) {
          const sy = base - 20 * (k + 1), sx = x0 - 30;
          R(g, sx, sy, 24, 20, "#1c1c1c"); R(g, sx + 2, sy + 2, 20, 16, "#2a2a2a");
          disc(g, sx + 12, sy + 10, 6, "#111"); disc(g, sx + 12, sy + 10, 3, "#3a3a3a"); R(g, sx + 11, sy + 9, 2, 2, "#666"); R(g, sx + 8, sy + 6, 2, 1, "#ffffff30"); // 丸いスピーカーと照り
          R(g, sx, sy, 1, 20, "#3a3a3a"); R(g, sx + 23, sy, 1, 20, "#080808");
        }
        // ヤシの鉢
        const px0 = x0 + DW + 6;
        R(g, px0 + 2, base - 12, 14, 12, "#b8643a"); R(g, px0 + 2, base - 12, 14, 2, "#d8845a"); R(g, px0 + 12, base - 10, 4, 10, "#8a4a2a"); R(g, px0 + 3, base - 10, 1, 9, "#d8845a");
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
        footShadow(g, sx + 10, base, 8);
        R(g, sx + 9, base - 34, 2, 34, "#2a2a2a"); R(g, sx + 9, base - 34, 1, 34, "#4a4a4a"); R(g, sx + 3, base - 2, 14, 2, "#2a2a2a");
        R(g, sx, base - 46, 20, 13, "#2a2a2a"); R(g, sx + 2, base - 44, 16, 9, "#f4f1e6");
        for (let k = 0; k < 4; k++) R(g, sx + 3, base - 43 + k * 2, 14, 1, "#9a9a9a");
      },
      double: true,
    },
  };
  const FALLBACK_DOOR = { glow: "#fff0c8", art(g, x0, y0) { panelDoor(g, x0, y0, "#7a5230", "#5a3a20", "#8e6640"); }, props() {} };

  // 069 の2回目から、校内News の掲示板はホールの左、「今年で○年」の掲示板はホールの右、額の壁はホールの正面の中央
  const newsX = () => hallX(0.3);
  const noticeX = () => hallX(0.16);
  const framesX = () => hallX(0.58);
  const rockX = () => hallA() + 195; // ロックの街めぐりの板書（校内News と額の壁の間）
  const FS = 1.5; // ホールの額の壁の大きさ（今までの額の何倍か）
  // ---- 触ると反応するもの（ドットの座標。hit は触れる範囲、kind で動きを変える）
  function hotspots() {
    if (corridor.spots && corridor.spots.n === data.rooms.length && corridor.spots.left === LEFT_PAD()) return corridor.spots.list;
    const d = (i) => doorX(Math.min(i, data.rooms.length - 1));
    const gap = (i) => (d(i) + d(i + 1)) / 2;
    const ends = endDoors(), sgap = (k) => (specialX(ends[Math.min(k, ends.length - 2)]) + specialX(ends[Math.min(k, ends.length - 2) + 1])) / 2;
    const list = [
      { kind: "locker", x: 21, hit: [9, 54, 25, 44], label: data.edition === "jp" ? "下駄箱" : "ロッカー" },
      { kind: "board", x: noticeX(), hit: [noticeX() - 19, 18, 38, 30], label: "掲示板" },
      { kind: "cowbell", x: d(1) + 22, hit: [d(1) + 19.5, 55, 9, 17], label: "非常ベル" },
      { kind: "clock", x: d(2), hit: [d(2) - 8, 12, 16, 16], label: "時計" },
      { kind: "trophy", x: d(5) - 28, hit: [d(5) - 35, 50, 13, 46], label: "トロフィー棚" },
      { kind: "pick", x: d(5) + 16, hit: [d(5) + 9, 110, 15, 16], label: "ピック" },
      { kind: "plant", x: d(3) - 22, hit: [d(3) - 28, 62, 9, 34], label: "鉢植え" },
      // ホールの奥の自動販売機（069）
      { kind: "vending", x: hallX(0.93), hit: [hallX(0.93) - 10, 58, 20, 38], label: "自動販売機" },
      { kind: "metronome", x: sgap(1), hit: [sgap(1) - 6, 58, 11, 38], label: "メトロノーム" },
      // 謎解きを始める前の額の壁の布（069）。日誌や校長室の扉より先に並べる
      { kind: "cloth", x: framesX(), hit: [framesX() - 28 * FS, 51 - 8, 56 * FS, 24 * FS], label: "布のかかった額" },
      // 謎解き（指示書 042）: 廊下の端の校長室の扉と、足もとの日誌。額の壁は謎解きを始めてから出る
      { kind: "diary", x: worldW() - 66, hit: [worldW() - 74, 106, 16, 14], label: "日誌", mystery: "corridor:diary" },
      { kind: "principal", x: worldW() - 40, hit: [worldW() - 40 - DOOR_W / 2 - 4, WALL_BASE - DOOR_H - 15, DOOR_W + 8, DOOR_H + 21], label: "校長室の扉", mystery: "corridor:door" },
      // 額の壁は窓の下の目の高さに、大きめの額を5つ（指示書 062）
      // 069: ホールの正面の中央に大きく。謎解きを始める前は、布がかかっている
      { kind: "frames", x: framesX(), hit: [framesX() - 28 * FS, 51 - 8, 56 * FS, 24 * FS], label: "額の壁", mystery: "corridor:frames" },
      // 謎解き 第2章（指示書 065）: 校長室と反対の端の放送室の扉と、壁の配電盤。始めてから出る
      { kind: "broadcast", x: 70, hit: [70 - DOOR_W / 2 - 4, WALL_BASE - DOOR_H - 15, DOOR_W + 8, DOOR_H + 21], label: "放送室の扉", mystery: "corridor:broadcast" },
      { kind: "panel", x: gap(PANEL_GAP), hit: [gap(PANEL_GAP) - 16, 49, 32, 28], label: "配電盤", mystery: "corridor:panel" },
      // 第2章の始まり（指示書 074 で移した）。第1章を解いた人だけに出る
      { kind: "radio", x: hallX(0.78), hit: [hallX(0.78) - 14, WALL_BASE - 30, 28, 30], label: "棚のラジオ", mystery: "corridor:radio" },
    ];
    for (const s of list) s.t = -10; // 触ってからの秒数（-10 は触っていない）
    // 前に拾ったピックは、床にない（持ち物に残っている。指示書 041）
    const pk = list.find((s) => s.kind === "pick");
    if (pk && window.Items && window.Items.has("pick")) pk.gone = true;
    corridor.spots = { n: data.rooms.length, left: LEFT_PAD(), list };
    return list;
  }
  // 謎解きのしかけは、その時に出ているものだけ（始める前は扉と日誌だけ。指示書 042）
  const MY = () => window.Mystery;
  const spotShown = (s) => (s.kind === "cloth" ? !(MY() && MY().ready() && MY().spotLive("corridor:frames")) : !s.mystery || !!(MY() && MY().ready() && MY().spotLive(s.mystery)));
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
      // 069: 鍵を持った生徒はホール、ケースを持った生徒は職員棟
      { x: 380, y: FLOOR_FAR + 8, from: 380, to: 380, hair: "#c9a25a", skin: "#e8b890", dir: "right", step: 0, stepT: 0, chat: 1 },
      { x: 400, y: FLOOR_FAR + 8, from: 400, to: 400, hair: "#4a2e1a", skin: "#f2c9a0", dir: "left", step: 0, stepT: 0, chat: 2 },
      { x: staffA() + 60, y: FLOOR_FAR + 18, from: staffA() + 20, to: Math.min(W - 70, staffA() + 200), speed: 16, hair: "#7a4a22", skin: "#d9a07a", dir: "left", step: 0, stepT: 0, carry: "case", walk: true },
      { x: hallX(0.4), y: FLOOR_FAR + 44, from: hallX(0.25), to: hallX(0.75), speed: 14, hair: "#2a1d14", skin: "#f2c9a0", dir: "right", step: 0, stepT: 0, carry: "keys", walk: true },
    ];
  }
  function updateNPCs(dt) {
    const me = corridor.me;
    for (const n of corridor.npcs) {
      // 話しかけられた生徒は、しばらく立ち止まってこちらを向く（指示書 039）
      if (n.talk > 0) n.talk -= dt;
      const near = (Math.abs(me.x - n.x) < 36 && Math.abs(me.y - n.y) < 40) || n.talk > 0;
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
  // 見つけたときの自分の生徒（指示書 072。find.js が _react で知らせる）: bang = 驚いて「!」と跳ねる、cheer = 両手を上げる
  let meReact = null;
  function meReactNow() {
    if (!meReact) return { on: false, hop: 0, bang: false, cheer: false };
    const e = performance.now() - meReact.at;
    if (e > 4500) { meReact = null; return { on: false, hop: 0, bang: false, cheer: false }; }
    const bang = meReact.k === "bang", cheer = meReact.k === "cheer";
    const hop = bang && e < 420 && !reduceMotion() ? Math.sin((Math.PI * e) / 420) * 5 : 0;
    return { on: true, hop, bang, cheer };
  }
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
    // 見つけたとき（指示書 072）: 頭の上の「!」と、両手を上げる
    if (o.cheer) {
      for (const ax of [x - 14, x + 10]) { R(g, ax, top - 6, 4, 24, out); R(g, ax + 1, top - 5, 2, 22, ax < x ? cloth : clothD); R(g, ax, top - 9, 4, 4, skin); }
    }
    if (o.bang) {
      R(g, x - 5, top - 24, 10, 16, out); R(g, x - 4, top - 23, 8, 14, "#fffbea");
      R(g, x - 1, top - 21, 2, 7, "#c0392b"); R(g, x - 1, top - 12, 2, 2, "#c0392b");
    }
    g.globalAlpha = 1;
  }

  // ---- 動かない絵を描く
  // 額の壁が出ているか（謎解きを始めてから）
  const spotOn = (kind) => { const s = hotspots().find((q) => q.kind === kind); return !!s && spotShown(s); };
  const framesOn = () => spotOn("frames");
  // 渡り廊下・ホール・職員棟の壁と床（069 の2回目）。教室棟は今の廊下のまま
  // 季節（渡り廊下の外の木と校庭。指示書 085）
  const seasonOf = (m) => (m >= 3 && m <= 5 ? "spring" : m >= 6 && m <= 8 ? "summer" : m >= 9 && m <= 11 ? "autumn" : "winter");
  // 外の木。世界の学校は背の高い木、日本の学校は丸い桜やもみじ。冬は葉のない枝
  function outTree(g, x, base, h, season, jp, k) {
    const trunk = "#5a4232";
    if (k % 3 === 1) {
      // 冬でも緑の木: 世界の学校は先のとがった木、日本の学校は横に広がる松
      R(g, x - 1, base - h * 0.3, 2, h * 0.3, trunk);
      if (jp) for (let q = 0; q < 3; q++) { const yy = base - h * (0.4 + q * 0.17), ww = Math.round(h * (0.36 - q * 0.08)); ellipse(g, x + (q % 2 ? 3 : -3), yy, ww, 3, "#2e5a34"); ellipse(g, x + (q % 2 ? 3 : -3), yy - 1, ww - 2, 1, "#4a7a4a"); }
      else for (let q = 0; q < Math.round(h * 0.8); q++) R(g, x - Math.floor(q / 4), base - h + q, Math.floor(q / 4) * 2 + 1, 1, q % 6 < 2 ? "#3a6a40" : "#2a5030");
      return;
    }
    R(g, x - 1, base - h * 0.45, 3, h * 0.45, trunk); R(g, x - 1, base - h * 0.45, 1, h * 0.45, "#7a5e48");
    if (season === "winter") {
      for (let b = 0; b < 5; b++) { const dir = b % 2 ? 1 : -1, y = base - h * (0.45 + b * 0.1); for (let q = 0; q < 6 - b; q++) R(g, x + dir * q, y - q, 1, 1, trunk); }
      R(g, x, base - h * 0.95, 1, h * 0.5, trunk);
      return;
    }
    const C = jp
      ? { spring: ["#f4b6c8", "#f7c9d6", "#e8a0b8"], summer: ["#3f8a46", "#5aa85a", "#2e6a38"], autumn: ["#d8402e", "#e8683a", "#b83020"] }[season]
      : { spring: ["#7ab86a", "#9ad08a", "#5a9a52"], summer: ["#3f7a3a", "#5a9a4a", "#2e5e2e"], autumn: ["#d8902a", "#e8b04a", "#c0582a"] }[season];
    if (jp) { const r = Math.round(h * 0.32); disc(g, x, base - h * 0.62, r, C[0]); disc(g, x - r * 0.4, base - h * 0.58, r * 0.6, C[1]); disc(g, x + r * 0.45, base - h * 0.7, r * 0.5, C[2]); R(g, x - r * 0.5, base - h * 0.82, 2, 1, "#ffffff80"); }
    else { for (let q = 0; q < 5; q++) { const rr = Math.round(h * (0.12 + q * 0.035)); disc(g, x, base - h * (0.95 - q * 0.12), rr, C[q % 2]); } R(g, x - 2, base - h * 0.8, 2, 1, "#ffffff60"); R(g, x + 2, base - h * 0.55, 3, 2, C[2]); }
  }
  // 日本の学校の窓の外の木（指示書 089 の回答）: 桜は3月の終わり〜4月だけ。5〜8月は緑、9月は黄みどり、10〜11月はもみじ、
  // 12〜2月は葉のない枝（1・2月は枝に雪）。3月はつぼみ（茶色の枝に小さな桃色）
  function jpWindowTree(g, tx, ty, tr, month, dim, ground) {
    R(g, tx - 1, ty + 2, 2, ground - ty - 2, "#5a3a2a");
    g.globalAlpha = dim;
    if (month === 12 || month <= 2) {
      for (let b = 0; b < 4; b++) { const d = b % 2 ? 1 : -1, y = ty + 2 - b * 2; for (let q = 0; q < tr - b; q++) R(g, tx + d * q, y - q, 1, 1, "#5a3a2a"); }
      R(g, tx, ty - tr, 1, tr + 2, "#5a3a2a");
      if (month <= 2) for (const [a, b] of [[-3, -2], [2, -4], [-1, -6], [4, 0]]) R(g, tx + a, ty + b, 2, 1, "#ffffff");
    } else {
      const C = { 3: ["#8a6a5a", "#f7c9d6", "#a07a68"], 4: ["#f4b6c8", "#f7c9d6", "#e8a0b8"], 5: ["#7ac06a", "#9ad08a", "#5aa050"], 6: ["#5aa85a", "#7ac06a", "#3f8a46"],
        7: ["#3f8a46", "#5aa85a", "#2e6a38"], 8: ["#3f8a46", "#5aa85a", "#2e6a38"], 9: ["#8ab04a", "#b0c060", "#6a9040"], 10: ["#e8683a", "#f08a3a", "#c0392b"], 11: ["#d8402e", "#e8683a", "#b83020"] }[month];
      disc(g, tx, ty, tr, C[0]); disc(g, tx - 3, ty + 1, Math.max(1, tr - 2), C[1]); disc(g, tx + 3, ty - 1, Math.max(1, tr - 3), C[2]);
      if (month === 3) for (const [a, b] of [[-3, -2], [2, -3], [0, 1], [3, 2], [-2, 3]]) R(g, tx + a, ty + b, 1, 1, "#f4a0b8"); // つぼみ
      if (month === 4) { R(g, tx - 2, ty - 3, 2, 1, "#fff0f4"); R(g, tx + 2, ty + 2, 1, 1, "#fff0f4"); }
    }
    g.globalAlpha = 1;
  }
  function paintZones(g, W, sky, part, jp, month = 12) {
    const WB = WALL_BASE * U, TOP = 20, H = g.canvas.height;
    const zs = zones();
    for (const z of zs) {
      if (z.id === "class") continue;
      const A = Math.round(z.a * U), B = Math.min(W, Math.round(z.b * U)), w = B - A;
      if (w <= 0) continue;
      if (z.id === "bridge") {
        // 渡り廊下（指示書 085）: 天井は低く平らで丸い明かり。壁は全部が窓で、外の校庭と木と空が見える
        const season = seasonOf(month), night = part === "night";
        R(g, A, 0, w, TOP, "#b9b3a2"); R(g, A, TOP - 2, w, 2, "#9e9886"); R(g, A, 0, w, 1, "#d0cab8");
        for (let x = A + 24; x < B - 16; x += 56) { disc(g, x, 10, 4, "#e8e4d4"); disc(g, x, 10, 3, night ? "#fff4c8" : "#f8f6ee"); }
        R(g, A, TOP, w, WB - TOP, "#d9d4c4");
        const y0 = TOP + 10, y1 = WB - 18, hh = y1 - y0;
        sky.bands.forEach((c, k) => R(g, A + 6, y0 + (k * hh) / 4, w - 12, hh / 4 + 1, c));
        // 太陽・月（教室棟の窓と同じ形）
        g.save(); g.beginPath(); g.rect(A + 6, y0, w - 12, hh); g.clip();
        skyBody(g, A + Math.round(w * 0.55), y0 + 4, 40, part, sky, 1);
        // 遠い山（2つの重なり）と、その手前の校舎の屋根
        for (let x = 0; x < w - 12; x++) { const t2 = 14 + Math.round(9 * Math.sin((x + A) / 17) + 4 * Math.sin((x + A) / 6)); R(g, A + 6 + x, y0 + hh * 0.6 - t2, 1, t2 + 8, sky.far); }
        for (let x = 0; x < w - 12; x++) { const t2 = 6 + Math.round(6 * Math.abs(Math.sin((x + A) / 11))); R(g, A + 6 + x, y0 + hh * 0.66 - t2, 1, t2 + 6, sky.hill); }
        const gy = Math.round(y0 + hh * 0.66); // 校庭の奥の端
        const sch = night ? "#2a2e44" : part === "evening" ? "#8a6a6a" : "#d8d0bc";
        R(g, A + 20, gy - 14, 46, 14, sch); R(g, A + 18, gy - 16, 50, 3, night ? "#1a1e30" : "#a85a4a"); // 向こうの校舎
        for (let k = 0; k < 5; k++) R(g, A + 24 + k * 9, gy - 10, 5, 4, night ? (k % 2 ? "#ffd98a" : "#3a3e54") : "#8aa0b0");
        // 校庭（土の色、白いトラックの線、奥のフェンス）
        const soil = night ? "#3a3428" : part === "evening" ? "#a8805a" : season === "winter" ? "#cbbd9e" : "#c8ac7a";
        R(g, A + 6, gy, w - 12, y1 - gy, soil);
        for (let k = 0; k < 14; k++) R(g, A + 6 + Math.floor(Pixel.hash(k + A) * (w - 14)), gy + 4 + Math.floor(Pixel.hash(k * 3 + A) * (y1 - gy - 6)), 2, 1, "#00000018");
        g.globalAlpha = night ? 0.25 : 0.7;
        for (const [ry, rx] of [[0.55, 0.42], [0.8, 0.5]]) { const cy = gy + (y1 - gy) * ry, cx = A + w / 2; for (let x = -rx * w; x < rx * w; x++) { const yy = cy - Math.sqrt(Math.max(0, 1 - (x / (rx * w)) ** 2)) * (y1 - gy) * 0.35; R(g, cx + x, yy, 1, 1, "#f8f6ee"); } }
        g.globalAlpha = 1;
        for (let x = A + 8; x < B - 6; x += 6) R(g, x, gy - 7, 1, 8, "#7a7a72"); R(g, A + 6, gy - 7, w - 12, 1, "#8a8a82"); R(g, A + 6, gy - 4, w - 12, 1, "#8a8a8280"); // フェンス
        for (let x = A + 10, k = 0; x < B - 10; x += 14, k++) { ellipse(g, x, gy - 2, 8, 4, k % 2 ? "#3a6a3a" : "#2e5a30"); R(g, x - 4, gy - 5, 3, 1, "#5a8a50"); } // フェンスの前の植え込み
        // 外の木（季節の色）と街灯
        for (let x = A + 16, k = 0; x < B - 10; x += 38, k++) outTree(g, x + Math.round(Pixel.hash(k + A) * 8), gy + 2 + (k % 2) * 6, 46 + (k % 3) * 8, season, jp, k);
        for (const lx of [A + Math.round(w * 0.3), A + Math.round(w * 0.78)]) { R(g, lx, gy - 30, 1, 32, "#4a4a4a"); R(g, lx - 2, gy - 32, 5, 2, "#4a4a4a"); if (night || part === "evening") { g.globalAlpha = 0.35; disc(g, lx, gy - 29, 6, "#ffe8a0"); g.globalAlpha = 1; R(g, lx - 1, gy - 30, 3, 2, "#fff4c8"); } }
        if (night) { g.fillStyle = "rgba(10,14,40,.35)"; g.fillRect(A + 6, gy - 20, w - 12, y1 - gy + 20); }
        // ガラスの照り（窓ごとに斜めの光）
        g.globalAlpha = night ? 0.07 : 0.16;
        for (let x = A + 14; x < B - 20; x += 40) for (let k = 0; k < 26; k++) { R(g, x + k, y0 + 40 - k, 2, 1, "#ffffff"); R(g, x + 8 + k, y0 + 44 - k, 1, 1, "#ffffff"); }
        g.globalAlpha = 1;
        g.restore();
        // 窓枠（縦の桟と横の桟。左から光が入るので、桟の右に影）
        for (let x = A + 4; x <= B - 4; x += Math.max(24, Math.floor((w - 8) / 4))) { R(g, x, y0 - 2, 3, hh + 4, "#f4f1e6"); R(g, x + 3, y0, 1, hh, "#b8b2a0"); }
        R(g, A + 4, y0 - 3, w - 8, 3, "#f4f1e6"); R(g, A + 4, y1, w - 8, 4, "#f4f1e6"); R(g, A + 4, y0 + Math.round(hh / 2), w - 8, 2, "#f4f1e6"); R(g, A + 4, y0 + Math.round(hh / 2) + 2, w - 8, 1, "#b8b2a0");
        R(g, A + 2, y1 + 4, w - 4, 2, "#e8e2d0"); R(g, A + 2, y1 + 6, w - 4, 1, "#9a947f"); // 窓の台
        R(g, A + 4, y1 + 7, w - 8, WB - y1 - 7, "#bdb6a2");
        // 床（コンクリートのタイル。1枚ずつ少し色が違う）と、窓から落ちる光（夜は暗く青い）
        R(g, A, WB, w, H - WB, "#a9a393");
        for (let y = WB + 8, k = 0; y < H; y += 10 + k * 2, k++) {
          R(g, A, y, w, 1, "#958f80");
          for (let x = A + ((k * 16) % 32); x < B - 1; x += 32) { const v = Pixel.hash(x * 7 + y); if (v < 0.25 || v > 0.8) { g.globalAlpha = 0.08; R(g, x + 1, y + 1, Math.min(31, B - x - 1), Math.min(9 + k * 2, H - y - 1), v < 0.25 ? "#000" : "#fff"); g.globalAlpha = 1; } }
        }
        for (let x = A; x < B; x += 32) R(g, x, WB, 1, H - WB, "#958f80");
        if (!night) {
          g.fillStyle = sky.pool;
          for (let x = A + 8; x < B - 20; x += Math.max(24, Math.floor((w - 8) / 4))) { g.beginPath(); g.moveTo(x, WB + 3); g.lineTo(x + 30, WB + 3); g.lineTo(x + 58, H); g.lineTo(x + 22, H); g.closePath(); g.fill(); }
          g.fillStyle = sky.pool; g.fillRect(A + 6, WB + 2, w - 12, H - WB - 2);
        }
        R(g, A, WB, w, 3, "#8a8474");
        if (sky.dark) { g.fillStyle = `rgba(12,16,40,${sky.dark * 0.7})`; g.fillRect(A, WB, w, H - WB); }
        // 教室棟とホールの境目: 床の金具の帯と、柱
        for (const x of [A, B - 6]) { R(g, x, 0, 6, WB, "#8a8474"); R(g, x + 1, 0, 1, WB, "#a8a292"); R(g, x + 5, 0, 1, WB, "#6a6456"); R(g, x - 2, WB, 10, H - WB, "#8e887a"); R(g, x - 2, WB, 1, H - WB, "#c8c2b0"); }
        continue;
      }
      if (z.id === "hall") {
        // 天井が高い（梁も蛍光灯もない、明かり取りの窓と吊りランプ）。壁は石、床は市松のタイル。教室のドアは置かない
        R(g, A, 0, w, WB, jp ? "#e9e3d2" : "#efe6d4");
        // 奥の壁（指示書 085）: 柱と柱の間は、アーチの形にくぼんだ奥の壁と、奥に並ぶ細い柱。上ほど明るい
        for (let x = A + 8; x < B - 20; x += 76) {
          const nx = x + 16, nw = 44, ny = 34;
          R(g, nx, ny, nw, WB - 14 - ny, jp ? "#ddd5c0" : "#e4d8c0"); disc(g, nx + nw / 2, ny, nw / 2, jp ? "#ddd5c0" : "#e4d8c0");
          R(g, nx, WB - 20, nw, 6, jp ? "#d2c8b0" : "#d8cbb0");
          for (const px of [nx + 6, nx + nw - 10]) { R(g, px, ny + 6, 4, WB - 20 - ny - 6, jp ? "#eae4d2" : "#f0e8d6"); R(g, px + 3, ny + 6, 1, WB - 20 - ny - 6, "#c8bca0"); }
          R(g, nx + nw / 2 - 6, ny - 18, 12, 2, "#c8bca0"); // アーチのかなめ石
        }
        R(g, A, 0, w, 10, jp ? "#c9c0a8" : "#d8cbb0");
        for (let x = A; x < B; x += 6) R(g, x, 8, 3, 2, jp ? "#b0a68c" : "#c0b294"); // 天井の下のふちの飾り
        R(g, A, 10, w, 1, "#a89c7e");
        for (let x = A + 30; x < B - 30; x += 60) { R(g, x, 2, 26, 6, sky.bands[1]); R(g, x, 2, 26, 1, "#ffffff"); R(g, x + 12, 2, 2, 6, "#d8cbb0"); } // 明かり取り
        for (let x = A + 60; x < B - 40; x += 120) {
          R(g, x, 10, 1, 18, "#6a5a3a"); R(g, x - 8, 28, 17, 6, "#c9a24a"); R(g, x - 8, 28, 17, 1, "#f0d48a"); R(g, x - 6, 34, 13, 3, "#fff2c0"); // 吊りランプ
          g.globalAlpha = 0.12 + sky.lamp * 0.12; disc(g, x, 38, 14, "#fff2c0"); g.globalAlpha = 1; // ランプのまわりの明かり
        }
        // 舞台のたれ幕: 天井の下に、柱ごとに垂れた赤い幕と金の房
        for (let x = A + 8; x < B - 20; x += 76) {
          const cx = x + 38;
          for (let k = -36; k <= 36; k++) { const d = Math.round(8 * (1 - (k / 36) ** 2)); R(g, cx + k, 11, 1, 3 + d, "#8a2a24"); R(g, cx + k, 13 + d, 1, 1, k % 3 ? "#c9a24a" : "#e8c86a"); if (k % 9 === 0) R(g, cx + k, 11, 1, 3 + d, "#6a1a18"); }
          R(g, x + 3, 11, 4, 16, "#8a2a24"); R(g, x + 3, 27, 4, 2, "#c9a24a"); // 柱の前のたれ
        }
        const pil = jp ? "#cfc3a6" : "#d9ccb0";
        for (let x = A + 8; x < B; x += 76) {
          R(g, x, 12, 10, WB - 12, pil); R(g, x + 1, 12, 2, WB - 12, "#f8f2e2"); R(g, x + 8, 12, 2, WB - 12, "#b8aa8c"); // 柱（左が明るく、右に影）
          for (let k = 0; k < 3; k++) R(g, x + 4 + k * 2, 18, 1, WB - 34, "#c8bca0"); // 縦のみぞ
          R(g, x - 2, 12, 14, 4, "#bfb294"); R(g, x - 2, 12, 14, 1, "#e8dcc0"); R(g, x - 2, WB - 12, 14, 12, "#bfb294"); R(g, x - 2, WB - 12, 14, 1, "#e8dcc0");
          g.globalAlpha = 0.12; R(g, x + 10, 16, 4, WB - 28, "#000"); g.globalAlpha = 1; // 柱の右の壁に落ちる影
        } // 柱
        R(g, A, WB - 14, w, 14, jp ? "#8a7a5a" : "#7a5a3a"); R(g, A, WB - 15, w, 1, "#c9a24a"); // 石の腰
        // 床: 市松のタイル（奥ほど細い）
        R(g, A, WB, w, H - WB, jp ? "#e6dcc6" : "#ece2cc");
        let yy = WB, hh2 = 6, row = 0;
        while (yy < H) {
          for (let x = A + (row % 2) * 16, k = 0; x < B; x += 32, k++) R(g, x, yy, Math.min(16, B - x), Math.ceil(hh2), "#3a2f28");
          R(g, A, yy, w, 1, "#00000020");
          yy += Math.ceil(hh2); hh2 += 1.5; row++;
        }
        for (let y = WB; y < H; y++) { const a2 = 0.5 - (y - WB) / (H - WB) * 0.5; g.fillStyle = `rgba(232,220,196,${a2 * 0.5})`; g.fillRect(A, y, w, 1); }
        // 床の映りこみ: 柱とランプが、みがいたタイルに逆さにうすく映る（指示書 085）
        for (let x = A + 8; x < B; x += 76) for (let y = 0; y < 34; y += 2) { g.globalAlpha = 0.16 * (1 - y / 34); R(g, x, WB + 3 + y, 10, 2, pil); R(g, x + 1, WB + 3 + y, 2, 2, "#ffffff"); }
        for (let x = A + 60; x < B - 40; x += 120) { g.globalAlpha = 0.1 + sky.lamp * 0.1; ellipse(g, x, WB + 22, 18, 4, "#fff2c0"); }
        g.globalAlpha = 1;
        R(g, A, WB, w, 3, "#5a4a3a");
        // 赤いじゅうたん（額の壁の前）
        const cx = Math.round(framesX() * U);
        g.fillStyle = "#8a2a24"; g.beginPath(); g.moveTo(cx - 70, WB + 4); g.lineTo(cx + 70, WB + 4); g.lineTo(cx + 120, H); g.lineTo(cx - 120, H); g.closePath(); g.fill();
        R(g, cx - 70, WB + 4, 140, 2, "#c9a24a");
        if (sky.dark) { g.fillStyle = `rgba(12,16,40,${sky.dark * 0.6})`; g.fillRect(A, 0, w, H); }
        // 校内News の掲示板（緑の木の枠のコルク）。見出しの紙と写真は HTML で重ねる（指示書 050）
        let mx = Math.round(newsX() * U);
        R(g, mx - 37, 33, 78, 68, "#00000026"); // 壁に落ちる影
        R(g, mx - 38, 32, 76, 66, "#2e4a3a"); R(g, mx - 38, 32, 76, 1, "#4e6a5a"); R(g, mx - 38, 32, 1, 66, "#4e6a5a"); R(g, mx + 37, 32, 1, 66, "#1e3328");
        R(g, mx - 35, 35, 70, 60, "#c9935a"); R(g, mx - 35, 35, 70, 2, "#dcab70");
        let rr = rng(57);
        for (let k = 0; k < 160; k++) R(g, mx - 35 + Math.floor(rr() * 70), 35 + Math.floor(rr() * 60), 1, 1, k % 3 ? "#a8743e" : "#dcab70"); // コルクの粒
        for (let k = 0; k < 6; k++) R(g, mx - 30 + Math.floor(rr() * 60), 38 + Math.floor(rr() * 54), 1, 1, "#5a3a20"); // ピンの穴
        R(g, mx - 38, 98, 76, 3, "#1e3328"); R(g, mx - 36, 101, 72, 2, "#3e5a4a"); // 下のチョーク置き
        // 「今年で○年」の掲示板（コルク）。貼り紙の文字は HTML で重ねる。下に「リクエスト箱」（指示書 051）
        mx = Math.round(noticeX() * U);
        R(g, mx - 38, 34, 76, 62, "#6b4a2b"); R(g, mx - 35, 37, 70, 56, "#c9935a");
        rr = rng(41);
        for (let k = 0; k < 80; k++) R(g, mx - 35 + Math.floor(rr() * 70), 37 + Math.floor(rr() * 56), 1, 1, "#a8743e");
        R(g, mx - 35, 37, 70, 2, "#dcab70");
        R(g, mx - 19, 112, 38, 40, "#3e2814"); R(g, mx - 17, 114, 34, 36, "#a8743e"); R(g, mx - 17, 114, 34, 3, "#c9935a");
        R(g, mx - 11, 121, 22, 3, "#1d1712");
        R(g, mx - 14, 129, 28, 16, "#f4f1e6"); R(g, mx - 14, 129, 28, 3, "#c0392b");
        for (let k = 0; k < 3; k++) R(g, mx - 11, 135 + k * 3, 22 - k * 6, 1, "#5a4a3a");
        R(g, mx - 3, 108, 6, 4, "#5a4a3a");
        continue;
      }
      // 職員棟: 壁と床を少し落ち着いた色に
      R(g, A, TOP, w, WB - TOP, jp ? "#e2e4d8" : "#dcd8c8");
      const wy = WB - 44;
      R(g, A, wy, w, 44, jp ? "#6a7a64" : "#6e6252"); R(g, A, wy - 3, w, 4, "#4e4638"); R(g, A, wy - 3, w, 1, "#8a7e6a"); R(g, A, WB - 4, w, 4, "#4e4638");
      for (let x = A; x < B; x += 48) { R(g, x, wy + 4, 1, 36, "#4e4638"); R(g, x + 1, wy + 4, 1, 36, jp ? "#7e8e78" : "#82766a"); g.globalAlpha = 0.5; grain(g, x + 3, wy + 6, 44, 30, "#4e4638", x + 5, 3); g.globalAlpha = 1; } // 腰の板の木目（指示書 085）
      for (let k = 0; k < w / 40; k++) { g.globalAlpha = 0.3; scuff(g, A + Math.floor(Pixel.hash(k + A) * w), wy + 28 + Math.floor(Pixel.hash(k * 5 + A) * 10), 4 + (k % 5), (k % 2 ? 0.2 : -0.15), "#000", null); g.globalAlpha = 1; }
      R(g, A, TOP + 2, w, 2, jp ? "#c8cabc" : "#c4bfae"); // 天井の下のふち
      g.fillStyle = "rgba(40,36,30,.18)"; g.fillRect(A, WB, w, H - WB);
      R(g, A, TOP, 3, WB - TOP, "#00000030");
    }
  }
  // ---- 廊下の絵の部品（指示書 084）。どれも動かない絵の板に一度だけ描く
  // 月の満ち欠け（0 = 新月、0.5 = 満月）。日本時間の今日の月齢から決める。新月の前後でも細い三日月は見せる
  function moonPhase() {
    const days = (Date.now() - Date.UTC(2000, 0, 6, 18, 14)) / 86400e3;
    let f = ((days / 29.530589) % 1 + 1) % 1;
    if (f < 0.1) f = 0.1; else if (f > 0.9) f = 0.9;
    return f;
  }
  // 丸いもの（太陽・月）。半ドットの横線で描くので、角ばらない
  // 塗りつぶした多角形（半ドットにそろえる）
  function P2(g, pts, c) { g.fillStyle = c; g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) g.lineTo(p[0], p[1]); g.closePath(); g.fill(); }
  function disc(g, cx, cy, r, c) {
    g.fillStyle = c;
    for (let y = -r; y <= r; y++) { const w = Math.round(Math.sqrt(Math.max(0, r * r - y * y))); g.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2 + 1, 1); }
  }
  // 窓の空の太陽と月（朝は低く、昼は高く、夕方は山の近くで大きく赤く。夜は月）
  function skyBody(g, wx, wy0, ww, part, sky, i) {
    if (part === "night") {
      const f = moonPhase(), r = 6, cx = wx + 12 + (i % 2) * 2, cy = wy0 + 12, k = Math.cos(f * Math.PI * 2); // 窓の桟にかからない所
      g.globalAlpha = 0.18; disc(g, cx, cy, r + 4, "#c8d4ff"); g.globalAlpha = 1; // 月のまわりのうすい光
      g.globalAlpha = 0.22; disc(g, cx, cy, r, "#3a4a80"); g.globalAlpha = 1; // 欠けている所（空より少しだけ明るい）
      g.fillStyle = sky.sun;
      for (let y = -r; y <= r; y++) {
        const w = Math.sqrt(Math.max(0, r * r - y * y));
        const a = f < 0.5 ? k * w : -w, b = f < 0.5 ? w : -k * w; // 満ちていく月は右が、欠けていく月は左が光る
        if (b - a >= 0.5) g.fillRect(Math.round(cx + a), Math.round(cy + y), Math.max(1, Math.round(b - a) + 1), 1);
      }
      if (Math.abs(f - 0.5) < 0.18) { R(g, cx - 2, cy - 2, 2, 2, "#d8d2b0"); R(g, cx + 2, cy + 1, 2, 1, "#d8d2b0"); R(g, cx - 1, cy + 3, 1, 1, "#d8d2b0"); } // 満月に近い日は、うさぎの模様
      return;
    }
    // 朝は右の窓の低い所、昼は右の窓の高い所、夕方は左の窓で山に沈みかける（窓の桟にかからない所）
    const cx = part === "evening" ? wx + 12 + (i % 2) * 3 : wx + ww - 13 - (i % 2) * 3, cy = wy0 + (part === "evening" ? 33 : part === "morning" ? 17 : 10), r = part === "evening" ? 6 : 5;
    g.globalAlpha = part === "day" ? 0.25 : 0.3; disc(g, cx, cy, r + 4, part === "evening" ? "#ffb070" : "#fff4c8"); g.globalAlpha = 1;
    disc(g, cx, cy, r, part === "evening" ? "#ffb35a" : sky.sun);
    R(g, cx - 2, cy - r + 1, 3, 1, "#ffffff90");
  }
  // 窓の外の景色: 遠い山・近い丘・町（屋根と窓。夕方と夜は窓に明かり）。桜（日本）は今のまま
  const TOWN = {
    morning: { roof: ["#a8786a", "#8a8a9a", "#9a6a5a"], wall: "#d8cbb8", win: "#8aa0b0", tree: "#6a8a6a" },
    day: { roof: ["#a85a4a", "#5a6a8a", "#8a5a3a"], wall: "#e8dcc8", win: "#6a8aa8", tree: "#4a7a4a" },
    evening: { roof: ["#5a3a4a", "#4a3a5a", "#6a3a3a"], wall: "#8a6a6a", win: "#ffd27a", tree: "#3a2a3a" },
    night: { roof: ["#141a2c", "#1a2034", "#10162a"], wall: "#1c2236", win: "#ffd98a", tree: "#0a0e1a" },
  };
  function windowView(g, wx, wy0, ww, wh, part, sky, i) {
    const T = TOWN[part], H = Pixel.hash;
    // 遠い山（2つの峰が重なる。遠いほど空の色）
    for (let x = 0; x < ww; x++) {
      const h = 10 + Math.round(4 * Math.sin((x + i * 17) / 8) + 2 * Math.sin((x + i * 5) / 3.3));
      R(g, wx + x, wy0 + wh - 14 - h, 1, h + 14, sky.far);
    }
    // 近い丘と木
    for (let x = 0; x < ww; x++) {
      const h = 4 + Math.round(3 * Math.abs(Math.sin((x + i * 13) / 7)));
      R(g, wx + x, wy0 + wh - 10 - h, 1, h + 10, sky.hill);
    }
    for (let k = 0; k < 4; k++) { const tx = wx + 3 + Math.floor(H(i * 7 + k) * (ww - 6)), ty = wy0 + wh - 15 - Math.floor(H(i * 3 + k) * 3); R(g, tx - 1, ty, 3, 3, T.tree); R(g, tx, ty - 1, 1, 1, T.tree); R(g, tx, ty + 3, 1, 2, T.tree); }
    // 町: 家の屋根と壁、窓。夜と夕方は、ところどころの窓に明かり
    let x = wx - Math.floor(H(i) * 4);
    for (let k = 0; x < wx + ww; k++) {
      const bw = 5 + Math.floor(H(i * 31 + k) * 5), bh = 4 + Math.floor(H(i * 17 + k) * 5), by = wy0 + wh - bh;
      const roof = T.roof[k % 3];
      R(g, x, by, bw, bh, part === "night" ? T.wall : T.wall);
      R(g, x, by - 1, bw, 2, roof); R(g, x + 1, by - 2, bw - 2, 1, roof);
      for (let wy = by + 2; wy < wy0 + wh - 1; wy += 2) for (let wx2 = x + 1; wx2 < x + bw - 1; wx2 += 2) {
        const lit = part === "night" || part === "evening" ? H(k * 101 + wy * 7 + wx2) < (part === "night" ? 0.45 : 0.25) : true;
        if (lit) R(g, wx2, wy, 1, 1, part === "night" || part === "evening" ? T.win : T.win);
      }
      x += bw + (H(i * 11 + k) < 0.3 ? 1 : 0);
    }
  }
  // 掲示の紙（教室ごとに違う絵。字は読めなくてよい線）。世界の学校は横長に押しピン、日本の学校は縦長にセロハンテープ
  const NOTICE = {
    rock: { paper: "#f4f1e6", head: "#c0392b", icon: "guitar", tabs: true }, // 部員募集（下に切り取りの札）
    blues: { paper: "#dfe8f2", head: "#2e5a9a", icon: "harmonica" },
    jazz: { paper: "#1e2438", head: "#c9a24a", icon: "trumpet", light: true }, // 音楽会のお知らせ
    soul: { paper: "#f6dce8", head: "#7a2a6a", icon: "record" },
    hiphop: { paper: "#e8e4dc", head: "#2a2a2a", icon: "mic", drip: true },
    pop: { paper: "#fff3a8", head: "#e8508a", icon: "star" },
    electronic: { paper: "#14203a", head: "#3ae8ff", icon: "wave", light: true },
    folk: { paper: "#d8bc8a", head: "#6a4a2a", icon: "mountain" },
    reggae: { paper: "#f4f1e6", head: "#2e8a3e", icon: "sun", stripes: true },
    classical: { paper: "#f6f0dc", head: "#6a4a2a", icon: "score", border: true },
  };
  function noticeIcon(g, kind, x, y, c) {
    switch (kind) {
      case "guitar": R(g, x + 6, y, 2, 7, "#6b4a2b"); R(g, x + 5, y - 1, 4, 2, "#2a1a10"); disc(g, x + 6, y + 9, 3, c); disc(g, x + 7, y + 6, 2, c); R(g, x + 6, y + 8, 2, 1, "#2a1a10"); break;
      case "harmonica": R(g, x + 1, y + 3, 12, 5, "#b8bcc4"); R(g, x + 1, y + 3, 12, 1, "#e8ecf0"); for (let k = 0; k < 5; k++) R(g, x + 2 + k * 2, y + 5, 1, 2, "#3a3e48"); break;
      case "trumpet": R(g, x, y + 5, 9, 2, c); R(g, x + 9, y + 3, 2, 6, c); R(g, x + 11, y + 2, 2, 8, c); for (let k = 0; k < 3; k++) R(g, x + 2 + k * 2, y + 3, 1, 2, c); break;
      case "record": disc(g, x + 6, y + 6, 5, "#1a1a1a"); disc(g, x + 6, y + 6, 2, c); R(g, x + 6, y + 6, 1, 1, "#f4f1e6"); R(g, x + 3, y + 3, 2, 1, "#ffffff40"); break;
      case "mic": disc(g, x + 6, y + 3, 3, "#7a7a7a"); R(g, x + 5, y + 6, 3, 6, "#2a2a2a"); R(g, x + 4, y + 2, 1, 1, "#d0d0d0"); break;
      case "star": for (let k = 0; k < 5; k++) { R(g, x + 6 - k, y + 2 + k, k * 2 + 1, 1, c); } R(g, x + 1, y + 4, 11, 2, c); R(g, x + 3, y + 7, 2, 3, c); R(g, x + 8, y + 7, 2, 3, c); break;
      case "wave": for (let k = 0; k < 7; k++) { const h = 2 + Math.round(Math.abs(Math.sin(k * 1.3)) * 7); R(g, x + k * 2, y + 10 - h, 1, h, c); } break;
      case "mountain": for (let k = 0; k < 6; k++) R(g, x + 6 - k, y + 3 + k, k * 2 + 1, 1, "#4a6a4a"); R(g, x + 6, y + 3, 1, 1, "#f4f1e6"); R(g, x + 9, y + 6, 4, 3, "#a8743e"); break;
      case "sun": disc(g, x + 6, y + 6, 3, "#e8c83a"); for (const [a, b] of [[0, -5], [0, 5], [-5, 0], [5, 0], [-4, -4], [4, 4], [4, -4], [-4, 4]]) R(g, x + 6 + a, y + 6 + b, 1, 1, "#e8c83a"); break;
      case "score": for (let k = 0; k < 5; k++) R(g, x, y + 2 + k * 2, 13, 1, "#7a6a5a"); R(g, x + 3, y + 5, 2, 2, "#2a2219"); R(g, x + 5, y + 1, 1, 5, "#2a2219"); R(g, x + 8, y + 7, 2, 2, "#2a2219"); R(g, x + 10, y + 3, 1, 5, "#2a2219"); break;
      default: break;
    }
  }
  function drawNotice(g, mx, py, id, jp, i) {
    const N = NOTICE[id] || NOTICE.rock, H = Pixel.hash, line = N.light ? "#c8c8d0" : "#8a8478";
    const w = jp ? 24 : 36, h = jp ? 34 : 26, x0 = mx - w / 2;
    R(g, x0 + 1, py + 1, w, h, "#00000030"); // 紙の影（右下）
    R(g, x0, py, w, h, N.paper); R(g, x0, py, w, 1, "#ffffff50");
    if (N.border) { R(g, x0 + 1, py + 1, w - 2, 1, N.head); R(g, x0 + 1, py + h - 2, w - 2, 1, N.head); R(g, x0 + 1, py + 1, 1, h - 2, N.head); R(g, x0 + w - 2, py + 1, 1, h - 2, N.head); }
    if (N.stripes) for (const [c, k] of [["#2e8a3e", 0], ["#e8c83a", 1], ["#c8382e", 2]]) R(g, x0, py + (jp ? h - 6 : h - 6) + k * 2, w, 2, c);
    if (jp) {
      // 縦書き: 上に絵、右から左へ縦の線（題は太く）
      noticeIcon(g, N.icon, x0 + 5, py + 3, N.head);
      R(g, x0 + w - 5, py + 3, 2, 16, N.head);
      for (let k = 0; k < 4; k++) R(g, x0 + w - 9 - k * 3, py + 16 + (k % 2), 1, 8 + Math.floor(H(i * 9 + k) * 6), line);
      R(g, x0 + 3, py + h - 9, 5, 5, "#c0392b"); R(g, x0 + 4, py + h - 8, 3, 3, N.paper); // はんこ
      // セロハンテープ（上の両角）
      g.globalAlpha = 0.45; R(g, x0 - 2, py - 2, 7, 4, "#f4f0d8"); R(g, x0 + w - 5, py - 2, 7, 4, "#f4f0d8"); g.globalAlpha = 1;
    } else {
      R(g, x0 + 3, py + 3, w - 6, 5, N.head); // 題の帯
      for (let k = 0; k < 4; k++) R(g, x0 + 5 + k * 6, py + 5, 4, 1, N.light ? "#14203a" : N.paper); // 題の字（線）
      noticeIcon(g, N.icon, x0 + 3, py + 10, N.head);
      for (let k = 0; k < 3; k++) R(g, x0 + 18, py + 11 + k * 3, 9 + Math.floor(H(i * 5 + k) * 7), 1, line);
      if (N.tabs) for (let k = 0; k < 6; k++) { R(g, x0 + 2 + k * 6, py + h, 4, 5, N.paper); R(g, x0 + 3 + k * 6, py + h + 1, 1, 3, line); } // 切り取りの札
      if (N.drip) for (const [a, l] of [[6, 3], [14, 5], [25, 2]]) R(g, x0 + a, py + 8, 1, l, N.head);
      R(g, x0 + w / 2 - 1, py - 1, 3, 3, "#8a1a14"); R(g, x0 + w / 2 - 1, py - 1, 2, 2, "#e8443a"); // 押しピン
      R(g, x0 + w - 4, py + h - 3, 4, 3, "#00000018"); // 角のめくれ
    }
  }
  // 木目（波打つ細い線）と、こすれた跡（短い斜めの線。四角に見えないように1画素ずつ）
  function grain(g, x0, y0, w, h, c, seed, n = 3) {
    for (let k = 0; k < n; k++) {
      const yy = y0 + Math.round(((k + 0.5) * h) / n), ph = Pixel.hash(seed + k) * 9;
      for (let x = 0; x < w; x++) if ((x + seed) % 7 !== 0) R(g, x0 + x, yy + Math.round(Math.sin(x / 6 + ph) * 1.4), 1, 1, c);
    }
  }
  function scuff(g, x, y, len, slope, dark, light) {
    for (let k = 0; k < len; k++) { const yy = y + Math.round(k * slope); R(g, x + k, yy, 1, 1, dark); if (light && k % 2) R(g, x + k, yy - 1, 1, 1, light); }
  }
  // 床に落ちる影（物の足もとの、だ円の影）
  function footShadow(g, cx, base, rx, a = 0.22) { g.globalAlpha = a; ellipse(g, cx, base + 1, rx, 2, "#000"); g.globalAlpha = 1; }

  function buildStatic(key, part, month, clip) {
    const b0 = performance.now();
    PM("buildStatic");
    try { buildStatic0(key, part, month, clip); } finally { cull = null; }
    PM("buildStatic/done");
    CORR_PERF.build += performance.now() - b0; CORR_PERF.builds++;
  }
  // clip（半ドットの x0〜x1）があるときは、その幅の中だけに色を置く（描く手順は全部同じなので、置いた所の見た目は全体を描いたときと同じ）
  function buildStatic0(key, part, month, clip) {
    const jp = data.edition === "jp";
    const W = (worldW() + 8) * U;
    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = H2;
    const g = cv.getContext("2d");
    cull = clip ? { g, x0: clip.x0 - 2, x1: clip.x1 + 2 } : null;
    if (clip) { g.save(); g.beginPath(); g.rect(clip.x0, 0, clip.x1 - clip.x0, H2); g.clip(); }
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
    for (let x = 0; x < W; x += 48) {
      // 板ごとに少しずつ色が違い、木目は波打つ細い線（指示書 084）
      const v = Pixel.hash(x * 3 + 1);
      if (v < 0.3) { g.globalAlpha = 0.12; R(g, x + 2, wy + 4, 46, 36, "#000"); g.globalAlpha = 1; } else if (v > 0.75) { g.globalAlpha = 0.1; R(g, x + 2, wy + 4, 46, 36, "#fff"); g.globalAlpha = 1; }
      R(g, x, wy + 4, 1, 36, P.wainD); R(g, x + 1, wy + 4, 1, 36, P.wainL);
      g.globalAlpha = 0.55; grain(g, x + 3, wy + 6, 44, 30, P.wainD, x, 3); g.globalAlpha = 1;
      if (Pixel.hash(x + 7) < 0.25) { const kx = x + 10 + Math.floor(Pixel.hash(x + 9) * 26), ky = wy + 12 + Math.floor(Pixel.hash(x + 11) * 18); ellipse(g, kx, ky, 2, 1, P.wainD); } // 節
    }
    // 腰の板の下のほうの、靴やかばんでこすれた跡（短い斜めの線）
    for (let k = 0; k < W / 40; k++) { const sx = Math.floor(r() * W), sy = wy + 26 + Math.floor(r() * 12); g.globalAlpha = 0.35; scuff(g, sx, sy, 4 + Math.floor(r() * 7), (r() - 0.5) * 0.5, "#000", null); g.globalAlpha = 1; }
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
    // 床の傷: 細い斜めの線と、明るいすり跡（四角を置いたように見せない）。歩く所はすり減って少し明るい
    for (let k = 0; k < W / 26; k++) { const fx = Math.floor(r() * W), fy = WB + 10 + Math.floor(r() * (H2 - WB - 14)); g.globalAlpha = 0.16; scuff(g, fx, fy, 3 + Math.floor(r() * 9), (r() - 0.5) * 0.6, "#000", null); g.globalAlpha = 0.1; scuff(g, fx + 1, fy - 1, 2 + Math.floor(r() * 4), 0, "#fff", null); g.globalAlpha = 1; }
    for (let k = 0; k < W / 90; k++) { const fx = Math.floor(r() * W), fy = WB + 14 + Math.floor(r() * (H2 - WB - 20)); g.globalAlpha = 0.14; R(g, fx, fy, 1, 1, "#000"); R(g, fx + 30, fy, 1, 1, "#000"); g.globalAlpha = 1; } // 釘の頭
    { const y0 = WB + Math.round((H2 - WB) * 0.38), hh = Math.round((H2 - WB) * 0.34); for (let y = 0; y < hh; y += 2) { g.globalAlpha = 0.05 * Math.sin((y / hh) * Math.PI); R(g, 0, y0 + y, W, 2, "#fff"); } g.globalAlpha = 1; }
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
    // 場所ごとの壁と床（069 の2回目）: 渡り廊下は大きな窓、ホールは天井の高い石の壁とタイルの床、職員棟は落ち着いた色
    paintZones(g, W, sky, part, jp, month);
    // 窓（教室棟のドアの間）
    NOTICE_SHOWN.length = 0;
    const nGap = slotCount() - 1;
    for (let i = 0; i < nGap && i < data.rooms.length - 1; i++) {
      const mx = Math.round((doorX(i) + doorX(i + 1)) / 2) * U;
      const wx = mx - 28, wy0 = 40, ww = 56, wh = 56;
      R(g, wx - 3, wy0 - 3, ww + 6, wh + 6, "#f4f1e6"); R(g, wx - 3, wy0 + wh + 1, ww + 6, 3, "#cfc6ae");
      sky.bands.forEach((c, k) => R(g, wx, wy0 + (k * wh) / 4, ww, wh / 4 + 1, c));
      // 太陽・月、遠い山・丘・町（指示書 084）
      skyBody(g, wx, wy0, ww, part, sky, i);
      windowView(g, wx, wy0, ww, wh, part, sky, i);
      if (jp) {
        // 外の木（桜は3月の終わり〜4月だけ。夜は暗く）
        const dim = part === "night" ? 0.45 : part === "evening" ? 0.8 : 1;
        for (const [tx, ty, tr] of [[wx + 9, wy0 + 44, 6], [wx + 46, wy0 + 46, 5]]) jpWindowTree(g, tx, ty, tr, month, dim, wy0 + wh);
      }
      // 窓枠（左から光が入るので、枠の右と下に影。ガラスの照り）
      R(g, mx - 1, wy0, 3, wh, "#f4f1e6"); R(g, mx + 1, wy0, 1, wh, "#c9c2ac"); R(g, wx, wy0 + 26, ww, 3, "#f4f1e6"); R(g, wx, wy0 + 28, ww, 1, "#c9c2ac");
      R(g, wx, wy0, ww, 1, "#ffffff80");
      g.globalAlpha = part === "night" ? 0.08 : 0.18;
      for (const [ox, oy] of [[4, 2], [ww / 2 + 4, 2]]) for (let k = 0; k < 10; k++) R(g, wx + ox + k, wy0 + oy + 12 - k, 2, 1, "#ffffff");
      g.globalAlpha = 1;
      R(g, wx - 4, wy0 + wh + 1, ww + 8, 2, "#e8e2cc"); R(g, wx - 4, wy0 + wh + 3, ww + 8, 1, "#a89c80"); // 窓の下の台
      // 床に落ちる窓の光
      g.fillStyle = sky.pool;
      g.beginPath(); g.moveTo(mx - 24, WB + 4); g.lineTo(mx + 24, WB + 4); g.lineTo(mx + 64, H2); g.lineTo(mx - 8, H2); g.closePath(); g.fill();
      // 窓の下の貼り紙（自販機の前は貼らない。額の壁が出ている所も貼らない。指示書 064）
      if (!(i === PANEL_GAP && spotOn("panel"))) {
        const py = 104;
        drawNotice(g, mx, py, data.rooms[i].id, jp, i); // 教室ごとに違う貼り紙（指示書 084）
        NOTICE_SHOWN.push(data.rooms[i].id);
      }
    }
    // 季節の飾り（月ごと）
    drawSeason(g, W, month, jp);
    // 日本の学校: 天井の提灯
    if (jp) {
      for (let x = 30; x < W; x += 70) {
        if (zoneAt(x / U).id === "bridge") continue; // 渡り廊下には吊るさない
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
        for (const w of doorWindow(rm, x0, y0, jp)) R(g, w[0], w[1], w[2], w[3], "#3a2716");
      } else {
        th.art(g, x0, y0);
      }
      // 戸の窓（中の光と人影は動く絵で描く）
      const win = doorWindow(rm, x0, y0, jp);
      for (const w of win) R(g, w[0] - 2, w[1] - 2, w[2] + 4, w[3] + 4, "#2a1a0e");
      if (!th.double) knob(g, x0 + DW - 10, y0 + 58);
      doorFinish(g, x0, y0, th.double || jp);
      if (rm.count < 12) { g.fillStyle = "rgba(60,60,60,.45)"; g.fillRect(x0, y0, DW, DH); }
      // 名札の板
      R(g, dx - 40, y0 - 30, 80, 20, "#f4f1e6"); R(g, dx - 40, y0 - 12, 80, 2, "#cfc6ae"); R(g, dx - 40, y0 - 30, 80, 1, "#ffffff");
    });
    // 特別教室のドア（職員室: 灰緑色の引き戸に、すりガラスの窓。横に先生の「在室」の札）
    for (const sp of SPECIAL_DOORS) {
      const dx = specialX(sp) * U, x0 = dx - DW / 2, y0 = WB - DH;
      if (sp.id === "music") {
        // 音楽室: 防音の厚い両開きの戸に、丸い窓と音符。横に、譜面台と小さなドラム
        R(g, x0 - 6, y0 - 6, DW + 12, DH + 6, "#2a2a30"); R(g, x0 - 4, y0 - 4, DW + 8, 1, "#4a4a55");
        R(g, x0, y0, DW, DH, "#5a4a7a"); R(g, x0 + DW / 2 - 1, y0, 2, DH, "#3a2e52");
        R(g, x0 + 2, y0 + 2, DW - 4, 2, "#7a6aa0");
        for (const cx of [x0 + DW / 4, x0 + (DW * 3) / 4]) {
          g.globalAlpha = 0.25; disc(g, cx, y0 + 26, 12, "#f3d86b"); g.globalAlpha = 1; // 丸い窓からもれる、あたたかい明かり（指示書 085）
          ellipse(g, cx, y0 + 26, 9, 9, "#2a2240"); disc(g, cx, y0 + 26, 8, "#8a8a92"); disc(g, cx, y0 + 26, 7, "#f3d86b"); R(g, cx - 4, y0 + 21, 3, 1, "#fff8d8"); // 金具の縁とガラスの照り
          R(g, cx - 1, y0 + 20, 1, 9, "#2a2240"); R(g, cx - 4, y0 + 28, 4, 3, "#2a2240"); // 音符
          for (let k = 0; k < 5; k++) { R(g, cx - 6, y0 + 44 + k * 6, 12, 2, "#4a3c66"); R(g, cx - 6, y0 + 44 + k * 6, 12, 1, "#6a5a8a"); for (const bx of [cx - 6, cx + 5]) R(g, bx, y0 + 46 + k * 6, 1, 1, "#c9a24a"); } // 防音のふくらみと鋲
        }
        R(g, x0 + DW / 2 - 6, y0 + 58, 4, 8, "#c9c9c9"); R(g, x0 + DW / 2 + 2, y0 + 58, 4, 8, "#c9c9c9"); R(g, x0 + DW / 2 - 6, y0 + 58, 1, 8, "#ffffff"); R(g, x0 + DW / 2 + 2, y0 + 58, 1, 8, "#ffffff"); // 取っ手
        doorFinish(g, x0, y0, true); doorSpill(g, x0, y0, "#f3d86b");
        const bx = x0 + DW + 12;
        R(g, bx + 12, y0 + 30, 2, 40, "#4a4a4a"); R(g, bx + 2, y0 + 26, 22, 14, "#2b2b2b"); R(g, bx + 4, y0 + 28, 18, 10, "#f4f1e6");
        for (let k = 0; k < 3; k++) R(g, bx + 6, y0 + 30 + k * 3, 14, 1, "#9a9a8a");
        ellipse(g, bx + 12, y0 + DH - 8, 12, 7, "#c0392b"); ellipse(g, bx + 12, y0 + DH - 10, 10, 3, "#f4f1e6");
        R(g, dx - 40, y0 - 30, 80, 20, "#f4f1e6"); R(g, dx - 40, y0 - 12, 80, 2, "#cfc6ae"); R(g, dx - 40, y0 - 30, 80, 1, "#ffffff");
        continue;
      }
      if (sp.id === "career") {
        // 進路相談室: 木の開き戸に「進路相談」の貼り紙。横に、レコードの入った小さな本棚
        R(g, x0 - 6, y0 - 6, DW + 12, DH + 6, "#4a3020"); R(g, x0 - 4, y0 - 4, DW + 8, 1, "#6a4a30");
        panelDoor(g, x0, y0, "#9a6a3e", "#6a4424", "#b88a5a");
        g.globalAlpha = 0.45; grain(g, x0 + 3, y0 + 4, DW - 6, 48, "#7a5030", 61, 5); grain(g, x0 + 11, y0 + 58, DW - 22, 28, "#7a5030", 63, 3); g.globalAlpha = 1; // 木目（指示書 085）
        R(g, x0 + 12, y0 + 12, DW - 24, 34, "#5a3a20"); R(g, x0 + 13, y0 + 13, DW - 26, 32, "#fbf8ee");
        R(g, x0 + DW / 2 - 2, y0 + 10, 4, 4, "#d8402e");
        for (let k = 0; k < 4; k++) R(g, x0 + 17, y0 + 19 + k * 6, DW - 34, 2, k === 0 ? "#2b2219" : "#9a9a8a"); // 貼り紙の字（線で見せる）
        knob(g, x0 + DW - 10, y0 + 58);
        const bx = x0 + DW + 12;
        R(g, bx - 1, y0 + 30, 30, 34, "#6a4424"); R(g, bx, y0 + 31, 28, 32, "#4a2e18");
        const cols = ["#d8402e", "#2f6fd0", "#e2b84a", "#3aa05a", "#8a4ad0", "#f4f1e6"];
        for (let r = 0; r < 2; r++) { R(g, bx, y0 + 46 + r * 16, 28, 2, "#6a4424"); for (let i = 0; i < 9; i++) { R(g, bx + 2 + i * 3, y0 + 33 + r * 16, 2, 12, cols[(i + r * 2) % cols.length]); R(g, bx + 2 + i * 3, y0 + 33 + r * 16, 1, 12, "#ffffff30"); } }
        doorFinish(g, x0, y0, false); doorSpill(g, x0, y0, "#ffc888");
        R(g, dx - 40, y0 - 30, 80, 20, "#f4f1e6"); R(g, dx - 40, y0 - 12, 80, 2, "#cfc6ae"); R(g, dx - 40, y0 - 30, 80, 1, "#ffffff");
        continue;
      }
      if (sp.id === "library") {
        // 図書室: 深い緑の木の戸に、本棚の見える細長い窓と「図書」の札。横に、本の返却台
        R(g, x0 - 6, y0 - 6, DW + 12, DH + 6, "#2a3a2e"); R(g, x0 - 4, y0 - 4, DW + 8, 1, "#4a5a4c");
        panelDoor(g, x0, y0, "#3e5e48", "#2a4232", "#5a7e62");
        g.globalAlpha = 0.35; grain(g, x0 + 3, y0 + 4, DW - 6, 48, "#2a4232", 71, 5); g.globalAlpha = 1;
        R(g, x0 + 9, y0 + 8, DW - 18, 34, "#2a1a10"); R(g, x0 + 10, y0 + 9, DW - 20, 32, "#3a2616"); // 窓の中の本棚
        const bk = ["#8a2e2a", "#2e4a7a", "#3a6a3a", "#e2b84a", "#5a3a7a", "#d8cfb8"];
        for (let r = 0; r < 3; r++) { R(g, x0 + 10, y0 + 19 + r * 10, DW - 20, 1, "#6a4428"); for (let i = 0; i < Math.floor((DW - 22) / 3); i++) R(g, x0 + 11 + i * 3, y0 + 11 + r * 10 + ((i * 7 + r) % 3), 2, 8 - ((i * 7 + r) % 3), bk[(i + r * 2) % bk.length]); }
        g.globalAlpha = 0.18; R(g, x0 + 10, y0 + 9, DW - 20, 32, "#fff4c8"); g.globalAlpha = 1; // 窓からもれる、あたたかい明かり
        R(g, x0 + DW / 2 - 9, y0 + 46, 18, 9, "#f4efe0"); R(g, x0 + DW / 2 - 9, y0 + 46, 18, 1, "#ffffff"); R(g, x0 + DW / 2 - 6, y0 + 49, 12, 1, "#2b2219"); R(g, x0 + DW / 2 - 6, y0 + 52, 12, 1, "#2b2219"); // 「図書」の札（線で見せる）
        knob(g, x0 + DW - 10, y0 + 62);
        doorFinish(g, x0, y0, false); doorSpill(g, x0, y0, "#ffe2a8");
        // 返却台: 木の台に、立てた本と寝かせた本
        const bx = x0 + DW + 12;
        R(g, bx, y0 + 44, 28, 4, "#7a5232"); R(g, bx, y0 + 44, 28, 1, "#9a6a42"); R(g, bx + 2, y0 + 48, 3, DH - 48, "#5a3820"); R(g, bx + 23, y0 + 48, 3, DH - 48, "#5a3820");
        for (let i = 0; i < 5; i++) R(g, bx + 2 + i * 4, y0 + 30 + (i % 2) * 3, 3, 14 - (i % 2) * 3, bk[i % bk.length]);
        R(g, bx + 1, y0 + 41, 24, 3, "#2e4a7a"); R(g, bx + 1, y0 + 41, 24, 1, "#5a7aaa");
        // 新しい本が入ったら返却台に本を積む（096）
        if (libNew()) {
          const pile = ["#d8402e", "#e2b84a", "#3a6a3a", "#2f6fd0", "#8a4ad0", "#f4efe0"];
          for (let i = 0; i < 6; i++) { const w = 22 - (i % 3) * 2, o = (i % 2) * 2; R(g, bx + 2 + o, y0 + 38 - i * 3, w, 3, pile[i]); R(g, bx + 2 + o, y0 + 38 - i * 3, w, 1, "#ffffff55"); R(g, bx + 2 + o + w - 2, y0 + 39 - i * 3, 2, 2, "#f4efe0"); }
        }
        R(g, dx - 40, y0 - 30, 80, 20, "#f4f1e6"); R(g, dx - 40, y0 - 12, 80, 2, "#cfc6ae"); R(g, dx - 40, y0 - 30, 80, 1, "#ffffff");
        continue;
      }
      R(g, x0 - 6, y0 - 6, DW + 12, DH + 6, "#3a3e38"); R(g, x0 - 4, y0 - 4, DW + 8, 1, "#5a6058");
      R(g, x0, y0, DW, DH, "#7d8c7e"); R(g, x0 + DW / 2 - 1, y0, 2, DH, "#4a554c");
      R(g, x0 + 2, y0 + 2, DW - 4, 2, "#9fae9f");
      for (const lx of [x0 + 5, x0 + DW / 2 + 4]) {
        R(g, lx - 1, y0 + 9, DW / 2 - 8, 34, "#3a3e38"); R(g, lx, y0 + 10, DW / 2 - 10, 32, "#dfe9e4");
        for (let k = 0; k < 8; k++) R(g, lx + (k * 5) % (DW / 2 - 12), y0 + 12 + k * 4, 2, 1, "#c4d2cc"); // すりガラスの模様
        R(g, lx + 2, y0 + 58, 6, 2, "#2e322c"); R(g, lx + 2, y0 + 58, 6, 1, "#8a9088"); // 引き手
        g.globalAlpha = 0.22; R(g, lx, y0 + 10, DW / 2 - 10, 32, "#f8fcff"); g.globalAlpha = 1; // すりガラスごしの白い明かり（指示書 085）
        R(g, lx + 2, y0 + 12, 2, 10, "#ffffff80");
      }
      doorFinish(g, x0, y0, true); doorSpill(g, x0, y0, "#e8f2ff", 0.12);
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
    cull = null;
    if (clip) g.restore();
    stat = { cv, key, clip: clip || null, part, month };
  }

  // だ円（半ドットの横線を重ねる）
  function ellipse(g, cx, cy, rx, ry, c) {
    g.fillStyle = c;
    for (let y = -ry; y <= ry; y += 1) { const w = Math.round(rx * Math.sqrt(1 - (y / ry) ** 2)); g.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2, 1); }
  }

  // 戸の窓（半ドットの矩形の一覧）
  function doorWindow(rm, x0, y0, jp) {
    const th = DOORS[rm.id] || FALLBACK_DOOR;
    // 窓からのぞく写真の顔が入る大きさ（指示書 062。パソコンで直径 44px）
    // 指示書 064: パソコン（半ドット2画素）で直径 56px の丸が入るよう、窓は幅・高さとも半ドット30
    if (jp) return [[x0 + 1, y0 + 10, DW / 2 - 2, 32], [x0 + DW / 2 + 1, y0 + 10, DW / 2 - 2, 32]];
    if (th.double) return [[x0 + 1, y0 + 6, DW / 2 - 2, 36], [x0 + DW / 2 + 1, y0 + 6, DW / 2 - 2, 36]];
    return [[x0 + 10, y0 + 12, DW - 20, 30]];
  }

  // 1月の飾り（指示書 089）。日本の学校は門松・しめ飾り・鏡餅、世界の学校は新年の時計・風船・とんがり帽子。
  // 天井の下は、日本は紅白の紙飾り、世界は色紙のテープと星。明かりは左（窓の側）から、影は右下
  function seasonJan(g, W, jp, TOP, base) {
    // 天井の下の飾り
    if (jp) {
      for (let x = 4; x < W; x += 16) {
        const sag = Math.round(Math.sin(((x % 128) / 128) * Math.PI) * 7);
        R(g, x, TOP + 2 + sag, 16, 1, "#b8963a"); // 金の糸
        for (let k = 0; k < 4; k++) { const c = (k + (x >> 4)) % 2 ? "#f4f1e6" : "#d8402e", y = TOP + 3 + sag + k * 2; R(g, x + 4 + (k % 2 ? 1 : 0), y, 7, 2, c); R(g, x + 4 + (k % 2 ? 1 : 0), y + 1, 7, 1, shade(c, -0.18)); } // 紅白の折った紙
        R(g, x + 7, TOP + 11 + sag, 2, 3, "#e2b84a"); // 金の房
      }
    } else {
      const C = ["#e2b84a", "#c9ccd1", "#4a7cff", "#e04ad0", "#3ac8a0"];
      for (let x = 2; x < W; x += 10) {
        const sag = Math.round(Math.sin(((x % 120) / 120) * Math.PI) * 7), c = C[(x / 10) % C.length | 0];
        R(g, x, TOP + 2 + sag, 10, 1, "#8a8a8a");
        for (let k = 0; k < 6; k++) R(g, x + 3 + (k % 2 ? 2 : 0), TOP + 3 + sag + k * 2, 2, 2, k % 3 === 2 ? shade(c, -0.25) : c); // くるくるの色紙テープ
        if ((x / 10 | 0) % 4 === 1) { const sx = x + 6, sy = TOP + 6 + sag; R(g, sx - 2, sy, 5, 1, "#f3d86b"); R(g, sx, sy - 2, 1, 5, "#f3d86b"); R(g, sx, sy, 1, 1, "#ffffff"); } // 小さな星
      }
    }
    // 大きな飾り: 床の物は下駄箱・ロッカーと、最初のドアの前の置き物のあいだ（半ドットで 68〜86）。
    // 小物は下駄箱・ロッカーの上（上の面は base - 86）と、その右の壁
    const x = 74, top0 = base - 86; // 床の飾りは、下駄箱・ロッカー（〜68）と、最初のドアの前の置き物（80〜）のあいだに収める
    if (jp) {
      // 門松: わらを巻いた台、斜めに切った竹3本、松の枝、梅
      footShadow(g, x + 1, base - 1, 7, 0.28);
      for (const [dx, h] of [[-3, 34], [0, 44], [3, 28]]) {
        const top = base - 11 - h;
        R(g, x + dx - 1, top, 3, h, "#5a9a4a"); R(g, x + dx - 1, top, 1, h, "#8ac07a"); R(g, x + dx + 1, top, 1, h, "#3a7a3a");
        for (let k = 1; k < h / 12; k++) R(g, x + dx - 1, top + k * 12, 3, 1, "#3a7a3a"); // 節
        for (let k = 0; k < 3; k++) R(g, x + dx - 1 + k, top + 2 - k, 1, k + 1, k < 2 ? "#e8e0b0" : "#d8d0a0"); // 斜めに切った口
      }
      for (const [dx, dy] of [[-4, -15], [-3, -20], [4, -17], [4, -13], [-1, -13], [2, -14]]) { disc(g, x + dx, base + dy, 2, "#2e6a3a"); R(g, x + dx - 1, base + dy - 2, 2, 1, "#4a8a4a"); } // 松
      for (const [dx, dy] of [[-5, -23], [4, -21]]) { R(g, x + dx, base + dy, 2, 2, "#e85a7a"); R(g, x + dx, base + dy, 1, 1, "#ffc0d0"); } // 梅
      R(g, x - 5, base - 11, 11, 11, "#c8a05a"); R(g, x - 5, base - 11, 2, 11, "#e0c080"); R(g, x + 4, base - 11, 2, 11, "#9a7a3a"); // わらの台
      for (const yy of [base - 9, base - 4]) R(g, x - 5, yy, 11, 1, "#8a6a3a"); // 縄
      for (let k = 0; k < 3; k++) R(g, x - 3 + k * 3, base - 8, 1, 7, "#b8904a");
      // 鏡餅（下駄箱の上）: 白い台（三方）の上に、2段の餅と橙
      const kx = 43; base = top0;
      footShadow(g, kx + 1, base - 1, 7, 0.25);
      R(g, kx - 5, base - 6, 10, 6, "#e8dcc0"); R(g, kx - 5, base - 6, 10, 1, "#ffffff"); R(g, kx + 4, base - 6, 1, 6, "#b8ac90"); R(g, kx - 2, base - 4, 4, 2, "#c8bca0");
      R(g, kx - 6, base - 8, 12, 2, "#f4f1e6");
      ellipse(g, kx, base - 11, 6, 3, "#f8f6ee"); R(g, kx - 4, base - 13, 3, 1, "#ffffff"); ellipse(g, kx, base - 15, 4, 2, "#f8f6ee");
      disc(g, kx, base - 19, 2, "#f08a2a"); R(g, kx - 1, base - 20, 1, 1, "#ffc06a"); R(g, kx, base - 22, 2, 1, "#4a8a3a");
      // しめ飾り（壁の上のほう）: 縄の輪、扇の形の白い紙、橙、葉
      const sx = 60, sy = 64;
      for (let a = 0; a < 24; a++) { const t = (a / 24) * Math.PI * 2; R(g, Math.round(sx + Math.cos(t) * 9), Math.round(sy + Math.sin(t) * 7), 2, 2, a % 3 ? "#c8a05a" : "#9a7a3a"); }
      for (let k = 0; k < 5; k++) R(g, sx - 4 + k * 2, sy + 7, 1, 8 + (k % 2) * 2, "#d8b870"); // わらの房
      P2(g, [[sx - 7, sy - 2], [sx, sy - 9], [sx + 7, sy - 2], [sx, sy + 1]], "#ffffff"); R(g, sx - 1, sy - 8, 2, 8, "#e8e4d8");
      disc(g, sx, sy + 3, 2, "#f08a2a"); R(g, sx - 1, sy + 2, 1, 1, "#ffc06a");
      for (const d of [-1, 1]) { R(g, sx + d * 4, sy + 1, 3, 2, "#3a8a4a"); R(g, sx + d * 6, sy + 2, 2, 2, "#2e6a3a"); }
      R(g, sx - 4, sy + 5, 8, 1, "#d8402e"); // 水引の赤
    } else {
      // 新年の時計: 金の枠、針は12時の少し前、まわりに光
      const cx = 60, cy = 62;
      disc(g, cx + 1, cy + 1, 12, "#00000033");
      disc(g, cx, cy, 12, "#b8963a"); disc(g, cx, cy, 11, "#e2b84a"); disc(g, cx, cy, 9, "#fbf6e6"); R(g, cx - 8, cy - 9, 5, 1, "#fff6c0");
      for (let k = 0; k < 12; k++) { const t = (k / 12) * Math.PI * 2; R(g, Math.round(cx + Math.sin(t) * 7), Math.round(cy - Math.cos(t) * 7), 1, 1, k % 3 ? "#8a8a80" : "#2a2a2a"); }
      for (let k = 0; k <= 6; k++) R(g, cx, cy - k, 1, 1, "#2a2a2a"); // 長い針（12時）
      for (let k = 0; k <= 4; k++) R(g, cx - Math.round(k * 0.3), cy - k, 1, 1, "#2a2a2a"); // 短い針（12時の少し前）
      R(g, cx, cy, 1, 1, "#c0392b");
      for (const [dx, dy] of [[-17, -10], [16, -12], [-15, 10], [17, 8], [0, -17]]) { R(g, cx + dx - 2, cy + dy, 5, 1, "#f3d86b"); R(g, cx + dx, cy + dy - 2, 1, 5, "#f3d86b"); R(g, cx + dx, cy + dy, 1, 1, "#ffffff"); }
      // 床の風船（糸は床のおもりへ。ロッカーと、ドアの前の置き物のあいだ）
      footShadow(g, 76, base - 1, 5, 0.25);
      R(g, 74, base - 4, 5, 4, "#5a5a6a"); R(g, 74, base - 4, 5, 1, "#8a8a9a");
      for (const [bx, by, c] of [[70, base - 44, "#e2b84a"], [74, base - 52, "#4a7cff"], [78, base - 38, "#c9ccd1"]]) {
        for (let y = by + 6; y < base - 4; y += 2) R(g, Math.round(74 + ((bx - 74) * (base - 4 - y)) / (base - 4 - by - 6)), y, 1, 1, "#888");
        ellipse(g, bx, by, 4, 5, c); R(g, bx - 2, by - 3, 1, 2, "#ffffff"); R(g, bx + 2, by + 1, 1, 2, shade(c, -0.3)); R(g, bx, by + 5, 1, 1, shade(c, -0.3));
      }
      // とんがり帽子と、ふくと伸びる笛（ロッカーの上に置いてある）
      const hx = 34, hb = top0;
      footShadow(g, hx, hb - 1, 6, 0.25);
      for (let k = 0; k < 12; k++) { const w = Math.round(k * 0.55); R(g, hx - w, hb - 13 + k, w * 2 + 1, 1, (k >> 2) % 2 ? "#f4f1e6" : "#e04ad0"); }
      R(g, hx - 1, hb - 15, 3, 2, "#f3d86b"); R(g, hx - 6, hb - 1, 13, 1, "#a02a90");
      R(g, hx + 10, hb - 3, 8, 2, "#4a7cff"); R(g, hx + 17, hb - 5, 2, 2, "#f3d86b"); R(g, hx + 10, hb - 3, 8, 1, "#7a9cff");
    }
  }
  // 天井の下の飾り（ガーランド）。月ごとの形（指示書 089）。kind: tri 三角の旗、heart ハート、flower 花、drop しずく、star 星、
  // leaf 葉、snow 雪の結晶、strip 短冊、fish 小さな魚、bat こうもり
  function garland(g, W, TOP, kind, cols, step = 12) {
    for (let x = 4, k = 0; x < W; x += step, k++) {
      const sag = Math.round(Math.sin(((x % (step * 8)) / (step * 8)) * Math.PI) * 7), c = cols[k % cols.length], d = shade(c, -0.25), l = shade(c, 0.3);
      R(g, x, TOP + 2 + sag, step, 1, "#6a6a6a");
      const cx = x + step / 2, cy = TOP + 3 + sag;
      switch (kind) {
        case "tri": for (let r = 0; r < 7; r++) R(g, cx - 3 + Math.floor(r / 2), cy + r, 7 - Math.floor(r / 2) * 2, 1, r === 0 ? l : c); R(g, cx + 2, cy, 1, 3, d); break;
        case "heart": disc(g, cx - 2, cy + 2, 2, c); disc(g, cx + 2, cy + 2, 2, c); for (let r = 0; r < 4; r++) R(g, cx - 4 + r, cy + 3 + r, 9 - r * 2, 1, c); R(g, cx - 3, cy + 1, 1, 1, l); break;
        case "flower": for (const [a, b] of [[0, -2], [2, 0], [0, 2], [-2, 0]]) disc(g, cx + a, cy + 3 + b, 1.5, c); R(g, cx, cy + 3, 1, 1, "#f3d86b"); R(g, cx, cy, 1, 1, "#4a8a3a"); break;
        case "drop": for (let r = 0; r < 7; r++) { const w = r < 3 ? r : Math.max(1, 6 - r); R(g, cx - w + 1, cy + r, w * 2, 1, r < 2 ? l : c); } R(g, cx - 1, cy + 3, 1, 2, "#ffffff"); break;
        case "star": R(g, cx - 3, cy + 3, 7, 1, c); R(g, cx, cy, 1, 7, c); R(g, cx - 1, cy + 2, 3, 3, c); R(g, cx - 2, cy + 1, 1, 1, l); R(g, cx + 2, cy + 5, 1, 1, l); R(g, cx, cy + 3, 1, 1, "#ffffff"); break;
        case "leaf": R(g, cx, cy, 1, 2, "#6b4a2b"); ellipse(g, cx, cy + 5, 3, 3, c); R(g, cx, cy + 3, 1, 5, d); R(g, cx - 2, cy + 4, 1, 1, l); break;
        case "snow": R(g, cx - 3, cy + 3, 7, 1, c); R(g, cx, cy, 1, 7, c); for (let r = -2; r <= 2; r++) { R(g, cx + r, cy + 3 + r, 1, 1, c); R(g, cx + r, cy + 3 - r, 1, 1, c); } R(g, cx, cy + 3, 1, 1, "#ffffff"); break;
        case "strip": R(g, cx - 1, cy, 3, 9, c); R(g, cx - 1, cy, 3, 1, l); R(g, cx + 1, cy + 1, 1, 8, d); break;
        case "fish": ellipse(g, cx, cy + 4, 3, 2, c); for (let r = 0; r < 3; r++) R(g, cx + 3 + r, cy + 3 - r, 1, 3 + r * 2, d); R(g, cx - 2, cy + 3, 1, 1, "#222"); break;
        case "bat": R(g, cx - 1, cy + 2, 3, 3, c); for (const sgn of [-1, 1]) { R(g, cx + sgn * 2, cy + 1, 1, 3, c); R(g, cx + sgn * 3, cy, 1, 4, c); R(g, cx + sgn * 4, cy + 1, 1, 2, c); } R(g, cx, cy + 3, 1, 1, "#f3d86b"); break;
      }
    }
  }
  // 月ごとの天井の下の飾り（日本・世界）。日本の学校の提灯は、このあとに今までどおり吊るす
  const GARLAND = {
    2: [["flower", ["#f08ab0", "#f4f1e6", "#e8506a"]], ["heart", ["#e8443a", "#f08ab0", "#f4f1e6"]]],
    3: [["flower", ["#f6a8c8", "#f4f1e6", "#9be564"]], ["flower", ["#f3d86b", "#9be564", "#f4f1e6"], 10]],
    4: [["flower", ["#f7c9d6", "#f4b6c8", "#ffffff"], 9], ["drop", ["#7ac0f0", "#4aa8e8"]]],
    5: [["fish", ["#e8443a", "#4a7cff", "#f08ab0"]], ["flower", ["#f3d86b", "#e85aa0", "#7ac0f0"]]],
    6: [["drop", ["#8ab4e8", "#c8a0e0", "#a0d0f0"]], ["tri", ["#4aa8e8", "#f4f1e6", "#f3d86b"]]],
    7: [["strip", ["#e8443a", "#f3d86b", "#4aa8e8", "#9be564", "#c8a0e0"], 9], ["tri", ["#e8443a", "#f3d86b", "#4aa8e8", "#9be564"]]],
    8: [["star", ["#f3d86b", "#e8443a", "#4ae0c8"]], ["fish", ["#4ae0c8", "#f3a83a", "#4aa8e8"]]],
    9: [["leaf", ["#e0c070", "#c8b070", "#a8c070"]], ["leaf", ["#c0392b", "#e08a3a", "#a8c070"]]],
    10: [["leaf", ["#c0392b", "#e8603a", "#d8802a"]], ["bat", ["#2a1a2a", "#f08a2a", "#4a2a5a"]]],
    11: [["leaf", ["#e8c03a", "#f0d050", "#c8a030"]], ["leaf", ["#a8501e", "#d8802a", "#8a6a30"]]],
    12: [["snow", ["#f4f1e6", "#bfe6f8", "#ffffff"]], ["star", ["#e2b84a", "#c0392b", "#2e8a3e"]]],
  };
  function drawSeason(g, W, month, jp) {
    const TOP = 20, base = WALL_BASE * U;
    if (month === 1) return seasonJan(g, W, jp, TOP, base);
    const gl = GARLAND[month] && GARLAND[month][jp ? 0 : 1];
    if (gl) garland(g, W, TOP, gl[0], gl[1], gl[2] || 12);
    // 置く場所（半ドット）: 床は下駄箱・ロッカーと、最初のドアの前の置き物のあいだ（x 68〜86）。
    // 小物は下駄箱・ロッカーの上（上の面は base - 86、x 24〜64）と、その上の壁（中心 60, 62。右の 96 から先は教室の名札と矢印なので空ける）。明かりは左から、影は右下
    const FX = 74, LT = base - 86, WX = 60, WY = 62; // 床は下駄箱・ロッカー（〜68）と、最初のドアの前の置き物（80〜）のあいだ
    const sh = (x, y, rx) => footShadow(g, x, y - 1, rx, 0.25);
    const pot = (x, w, h, c) => { sh(x + 1, base, w / 2 + 2); R(g, x - w / 2, base - h, w, h, c); R(g, x - w / 2, base - h, 1, h, shade(c, 0.25)); R(g, x + w / 2 - 1, base - h, 1, h, shade(c, -0.3)); R(g, x - w / 2 - 1, base - h, w + 2, 2, shade(c, -0.15)); };
    const frame = (cx, cy, w, h, bg) => { R(g, cx - w / 2 + 1, cy - h / 2 + 1, w, h, "#00000030"); R(g, cx - w / 2, cy - h / 2, w, h, "#6b4a2b"); R(g, cx - w / 2 + 1, cy - h / 2 + 1, w - 2, h - 2, bg); };
    const T = (a) => a; // 読みやすさのため
    switch (month * 10 + (jp ? 1 : 0)) {
      // ---- 2月
      case 21: { // 節分: 鬼のお面（壁）、豆の升（下駄箱の上）、梅の鉢（床）
        const cx = WX, cy = WY;
        R(g, cx - 9, cy - 8, 18, 18, "#00000030"); disc(g, cx, cy, 9, "#d8402e"); R(g, cx - 6, cy - 7, 3, 2, "#f06a4a");
        for (const d of [-1, 1]) { for (let k = 0; k < 6; k++) R(g, cx + d * 5 - (d > 0 ? 0 : 1), cy - 9 - k, 2, 1, k < 4 ? "#f4f1e6" : "#e8e0c0"); }
        R(g, cx - 5, cy - 2, 3, 2, "#ffffff"); R(g, cx + 2, cy - 2, 3, 2, "#ffffff"); R(g, cx - 4, cy - 2, 1, 1, "#222"); R(g, cx + 3, cy - 2, 1, 1, "#222");
        R(g, cx - 4, cy + 4, 8, 2, "#7a1a14"); R(g, cx - 3, cy + 4, 1, 1, "#ffffff"); R(g, cx + 2, cy + 4, 1, 1, "#ffffff");
        R(g, cx - 9, cy - 6, 3, 8, "#3a2a1a"); R(g, cx + 6, cy - 6, 3, 8, "#3a2a1a"); // 髪
        sh(46, LT, 7); R(g, 40, LT - 8, 12, 8, "#c8a05a"); R(g, 40, LT - 8, 12, 1, "#e0c080"); R(g, 51, LT - 8, 1, 8, "#9a7a3a");
        for (let k = 0; k < 9; k++) R(g, 41 + (k * 3) % 10, LT - 10 + (k % 2), 2, 2, "#e8d8a0");
        pot(FX, 9, 9, "#8a5a3a"); R(g, FX, base - 40, 1, 31, "#5a3a2a"); R(g, FX - 4, base - 34, 4, 1, "#5a3a2a"); R(g, FX + 1, base - 28, 4, 1, "#5a3a2a");
        for (const [a, b] of [[-4, -35], [1, -41], [4, -29], [-3, -25], [3, -36]]) { disc(g, FX + a, base + b, 2, "#e85a7a"); R(g, FX + a, base + b, 1, 1, "#ffe0e8"); }
        break; }
      case 20: { // バレンタイン: 壁のハート、ロッカーの上のチョコの箱、床のリボンの付いた贈り物
        const cx = WX, cy = WY;
        disc(g, cx - 4 + 1, cy - 2 + 1, 6, "#00000025"); disc(g, cx + 4 + 1, cy - 2 + 1, 6, "#00000025");
        disc(g, cx - 4, cy - 2, 6, "#e8443a"); disc(g, cx + 4, cy - 2, 6, "#e8443a"); for (let r = 0; r < 9; r++) R(g, cx - 9 + r, cy + 1 + r, 19 - r * 2, 1, "#e8443a");
        R(g, cx - 7, cy - 6, 3, 2, "#ff8a7a"); disc(g, cx + 12, cy - 9, 2, "#f08ab0"); disc(g, cx - 13, cy + 6, 2, "#f08ab0");
        sh(44, LT, 9); R(g, 36, LT - 7, 16, 7, "#7a3a1a"); R(g, 36, LT - 7, 16, 1, "#a85a2a"); for (let k = 0; k < 4; k++) disc(g, 39 + k * 3.5, LT - 4, 1, "#4a2010");
        R(g, 34, LT - 9, 20, 2, "#e8443a");
        sh(FX + 1, base, 6); R(g, FX - 5, base - 14, 10, 14, "#f4b6c8"); R(g, FX - 5, base - 14, 1, 14, "#ffd0e0"); R(g, FX + 4, base - 14, 1, 14, "#c88aa0");
        R(g, FX - 1, base - 14, 2, 14, "#e8443a"); R(g, FX - 5, base - 9, 10, 2, "#e8443a"); disc(g, FX - 3, base - 17, 2, "#e8443a"); disc(g, FX + 3, base - 17, 2, "#e8443a");
        break; }
      // ---- 3月
      case 31: { // ひなまつり: 下駄箱の上のお内裏様とお雛様、床の桃の花、壁のつるし飾り
        sh(44, LT, 12); R(g, 32, LT - 3, 26, 3, "#c0392b"); R(g, 32, LT - 3, 26, 1, "#e85a4a");
        for (const [x, c] of [[38, "#2a2a5a"], [50, "#c0392b"]]) { R(g, x - 4, LT - 12, 8, 9, c); R(g, x - 4, LT - 12, 1, 9, shade(c, 0.3)); R(g, x - 3, LT - 9, 6, 1, "#e2b84a"); disc(g, x, LT - 15, 3, "#f8eee0"); R(g, x - 3, LT - 18, 6, 2, "#1a1a1a"); }
        R(g, 37, LT - 21, 2, 3, "#1a1a1a"); R(g, 48, LT - 20, 4, 1, "#e2b84a");
        pot(FX, 10, 10, "#e8e4d8"); R(g, FX, base - 42, 1, 32, "#6b4a2b"); R(g, FX - 5, base - 34, 5, 1, "#6b4a2b"); R(g, FX + 1, base - 26, 5, 1, "#6b4a2b");
        for (const [a, b] of [[-4, -36], [1, -43], [4, -28], [-3, -29], [3, -38], [0, -32]]) { disc(g, FX + a, base + b, 2, "#f6a8c8"); R(g, FX + a, base + b, 1, 1, "#ffffff"); }
        R(g, WX - 7, WY - 18, 14, 2, "#c0392b"); for (const [dx, n] of [[-5, 4], [0, 5], [5, 4]]) { R(g, WX + dx, WY - 16, 1, n * 7, "#e2b84a"); for (let k = 0; k < n; k++) { const c = ["#f6a8c8", "#e8443a", "#f3d86b", "#9be564"][(k + dx) & 3]; disc(g, WX + dx, WY - 12 + k * 7, 2, c); } }
        break; }
      case 30: { // 春の花: 床のチューリップの鉢、ロッカーの上のじょうろ、壁の凧
        pot(FX, 10, 9, "#c86a3a"); for (const [dx, c, h] of [[-3, "#e8443a", 22], [0, "#f3d86b", 27], [3, "#e85aa0", 19]]) { R(g, FX + dx, base - 9 - h, 1, h, "#4a8a3a"); R(g, FX + dx - 2, base - 13 - h, 5, 5, c); R(g, FX + dx - 2, base - 15 - h, 1, 2, c); R(g, FX + dx + 2, base - 15 - h, 1, 2, c); R(g, FX + dx - 1, base - 12 - h, 1, 2, shade(c, 0.35)); }
        R(g, FX - 5, base - 20, 3, 2, "#5a9a4a"); R(g, FX + 3, base - 17, 3, 2, "#5a9a4a");
        sh(46, LT, 8); R(g, 40, LT - 9, 11, 9, "#4aa8e8"); R(g, 40, LT - 9, 11, 1, "#7ac0f0"); R(g, 50, LT - 8, 6, 2, "#4aa8e8"); R(g, 56, LT - 10, 2, 3, "#3a8ac8"); R(g, 42, LT - 12, 7, 1, "#3a8ac8"); R(g, 42, LT - 12, 1, 3, "#3a8ac8"); R(g, 48, LT - 12, 1, 3, "#3a8ac8");
        P2(g, [[WX, WY - 14], [WX + 9, WY - 2], [WX, WY + 10], [WX - 9, WY - 2]], "#e85a4a"); P2(g, [[WX, WY - 14], [WX + 9, WY - 2], [WX, WY - 2]], "#f3d86b"); P2(g, [[WX - 9, WY - 2], [WX, WY + 10], [WX, WY - 2]], "#4aa8e8");
        R(g, WX, WY - 14, 1, 24, "#6b4a2b"); for (let k = 0; k < 5; k++) { R(g, WX - 1 + (k % 2) * 2, WY + 10 + k * 3, 2, 2, ["#e8443a", "#f3d86b"][k % 2]); }
        break; }
      // ---- 4月
      case 41: { // 入学: 床の桜の枝の花びん、下駄箱の上の赤いランドセル、壁の紙の花
        pot(FX, 9, 13, "#3a6a8a"); for (const [x0, y0, x1, y1] of [[0, -13, -4, -40], [0, -13, 3, -46], [0, -13, 4, -30]]) { const n = Math.abs(y1 - y0); for (let k = 0; k < n; k++) R(g, FX + Math.round(x0 + ((x1 - x0) * k) / n), base + y0 - k, 1, 1, "#5a3a2a"); }
        for (const [a, b] of [[-4, -41], [-3, -36], [3, -47], [2, -42], [4, -31], [3, -35], [-1, -30]]) { disc(g, FX + a, base + b, 2, "#f7c9d6"); R(g, FX + a, base + b, 1, 1, "#ffffff"); }
        sh(44, LT, 8); R(g, 37, LT - 14, 14, 14, "#c0392b"); R(g, 37, LT - 14, 14, 3, "#e8543e"); R(g, 37, LT - 14, 1, 14, "#e8543e"); R(g, 50, LT - 14, 1, 14, "#8a2a1e"); R(g, 42, LT - 8, 4, 2, "#e2b84a"); R(g, 38, LT - 17, 12, 3, "#8a2a1e");
        for (const [dx, dy, c] of [[-7, -6, "#f08ab0"], [5, -9, "#f4f1e6"], [0, 5, "#f3d86b"], [-9, 7, "#f4f1e6"], [9, 4, "#f08ab0"]]) { for (let r = 3; r > 0; r--) disc(g, WX + dx, WY + dy, r + 1, r % 2 ? c : shade(c, -0.12)); R(g, WX + dx, WY + dy + 4, 1, 4, "#4a8a3a"); }
        break; }
      case 40: { // 春の雨: 床の傘とながぐつ、壁の虹の絵、ロッカーの上の巣箱
        sh(FX + 1, base, 6); R(g, FX + 2, base - 36, 1, 36, "#4a4a4a"); P2(g, [[FX - 3, base - 28], [FX + 2, base - 37], [FX + 7, base - 28]], "#e8443a"); R(g, FX - 3, base - 28, 11, 1, "#a8302a");
        for (const x of [FX - 5, FX - 1]) { R(g, x, base - 10, 3, 10, "#f3d86b"); R(g, x, base - 2, 5, 2, "#f3d86b"); R(g, x, base - 10, 1, 10, "#fff0a0"); R(g, x, base - 10, 3, 1, "#c8a030"); }
        frame(WX, WY, 26, 22, "#e8f4fc"); const cols = ["#e8443a", "#f3a83a", "#f3d86b", "#5ac85a", "#4aa8e8", "#8a5ae8"];
        cols.forEach((c, k) => { for (let a = 0; a <= 20; a++) { const t = Math.PI * (a / 20), r = 10 - k; R(g, Math.round(WX + Math.cos(t) * r), Math.round(WY + 5 - Math.sin(t) * r), 1, 1, c); } });
        R(g, WX - 11, WY + 4, 5, 3, "#ffffff"); R(g, WX + 6, WY + 4, 5, 3, "#ffffff");
        sh(46, LT, 6); R(g, 41, LT - 11, 10, 11, "#a87a44"); P2(g, [[39, LT - 11], [46, LT - 17], [53, LT - 11]], "#c0392b"); disc(g, 46, LT - 6, 2, "#3a2a1a"); R(g, 45, LT - 3, 3, 1, "#6b4a2b");
        break; }
      // ---- 5月
      case 51: { // こどもの日: こいのぼり（床からさお）、下駄箱の上の柏餅、壁ぎわの菖蒲
        sh(FX - 3, base, 4); R(g, FX - 4, base - 100, 2, 100, "#c8a05a"); R(g, FX - 4, base - 100, 1, 100, "#e0c080"); disc(g, FX - 3, base - 102, 2, "#e2b84a");
        for (const [k, c] of [[0, "#3a4a8a"], [1, "#e8443a"], [2, "#4aa8e8"]]) {
          const y = base - 94 + k * 13, L = 22 - k * 3;
          R(g, FX - 2, y, L, 9, c); R(g, FX - 2, y, L, 2, shade(c, 0.3)); for (let s2 = 2; s2 < L - 4; s2 += 4) R(g, FX + s2, y + 3, 3, 1, shade(c, -0.25)); P2(g, [[FX - 2 + L, y], [FX - 2 + L + 5, y + 4.5], [FX - 2 + L, y + 9]], c);
          disc(g, FX + 2, y + 4, 2, "#ffffff"); R(g, FX + 2, y + 4, 1, 1, "#222");
        }
        sh(44, LT, 8); for (const x of [38, 48]) { ellipse(g, x, LT - 4, 5, 4, "#5a8a3a"); R(g, x - 4, LT - 4, 9, 1, "#3a6a2a"); R(g, x + 2, LT - 7, 2, 2, "#f4f1e6"); }
        // 菖蒲の鉢はドアの前の置き物に隠れるので置かない
        break; }
      case 50: { // 花の5月: 壁の花の輪、床のメイポール（リボンの柱）、ロッカーの上の花束
        for (let a = 0; a < 16; a++) { const t = (a / 16) * Math.PI * 2; const x = WX + Math.cos(t) * 10, y = WY + Math.sin(t) * 10; disc(g, x, y, 2.5, "#4a8a3a"); if (a % 2 === 0) { disc(g, x, y, 2, ["#f08ab0", "#f3d86b", "#ffffff", "#c8a0e0"][(a / 2) & 3]); R(g, x, y, 1, 1, "#f3a83a"); } }
        R(g, WX - 2, WY + 9, 4, 6, "#e8443a"); R(g, WX - 3, WY + 14, 2, 4, "#e8443a"); R(g, WX + 1, WY + 14, 2, 4, "#e8443a");
        sh(FX + 1, base, 8); R(g, FX, base - 56, 2, 56, "#c8a05a"); R(g, FX, base - 56, 1, 56, "#e0c080"); disc(g, FX + 1, base - 58, 3, "#f3d86b");
        for (const [c, dx] of [["#e8443a", -5], ["#4aa8e8", -2], ["#f3d86b", 3], ["#e85aa0", 5]]) { const n = 40; for (let k = 0; k < n; k++) R(g, FX + 1 + Math.round((dx * k) / n), base - 56 + k, 1, 1, c); }
        sh(46, LT, 6); P2(g, [[42, LT], [50, LT], [47, LT - 8], [45, LT - 8]], "#f4f1e6"); R(g, 44, LT - 6, 4, 1, "#e8443a");
        for (const [a, b, c] of [[-3, -12, "#f08ab0"], [2, -13, "#f3d86b"], [0, -16, "#ffffff"], [-1, -10, "#c8a0e0"], [3, -9, "#f08ab0"]]) { disc(g, 46 + a, LT + b, 2, c); R(g, 46 + a, LT + b, 1, 1, "#f3a83a"); }
        break; }
      // ---- 6月
      case 61: { // 梅雨: 壁のてるてる坊主、床の傘立て、下駄箱の上のあじさい
        for (const dx of [-7, 7]) { const x = WX + dx; R(g, x, WY - 16, 1, 6, "#888"); disc(g, x, WY - 6, 4, "#f8f6ee"); R(g, x - 2, WY - 7, 1, 1, "#222"); R(g, x + 2, WY - 7, 1, 1, "#222"); R(g, x - 1, WY - 5, 3, 1, "#d8402e"); R(g, x - 4, WY - 2, 9, 1, "#d8402e"); P2(g, [[x - 4, WY - 1], [x + 5, WY - 1], [x + 7, WY + 10], [x - 6, WY + 10]], "#f8f6ee"); R(g, x - 3, WY + 4, 1, 5, "#d8d4c0"); R(g, x + 3, WY + 4, 1, 5, "#d8d4c0"); }
        sh(FX + 1, base, 8); R(g, FX - 5, base - 16, 10, 16, "#5a6a7a"); R(g, FX - 5, base - 16, 10, 2, "#7a8a9a"); R(g, FX - 5, base - 16, 1, 16, "#8a9aaa");
        for (const [dx, c, h] of [[-3, "#4aa8e8", 18], [0, "#e8443a", 22], [3, "#f3d86b", 15]]) { R(g, FX + dx, base - 16 - h, 1, h, "#3a3a3a"); R(g, FX + dx - 1, base - 16 - h + 4, 3, h - 6, c); R(g, FX + dx - 1, base - 18 - h, 2, 2, "#3a3a3a"); }
        sh(46, LT, 8); R(g, 42, LT - 5, 9, 5, "#a86a3a"); for (const [a, b, c] of [[-4, -9, "#8ab4e8"], [1, -11, "#c8a0e0"], [5, -8, "#8ab4e8"], [-1, -7, "#a0c8f0"], [3, -6, "#c8a0e0"]]) { disc(g, 46 + a, LT + b, 3, c); for (let q = 0; q < 3; q++) R(g, 45 + a + (q % 2) * 2, LT + b - 1 + q, 1, 1, shade(c, 0.35)); }
        R(g, 39, LT - 7, 3, 2, "#4a8a3a"); R(g, 51, LT - 6, 3, 2, "#4a8a3a");
        break; }
      case 60: { // 卒業: 壁の角帽、ロッカーの上の卒業証書、床のひまわり
        R(g, WX - 9, WY - 4, 19, 3, "#1a1a2a"); R(g, WX - 11, WY - 7, 23, 3, "#2a2a3a"); R(g, WX - 11, WY - 7, 23, 1, "#4a4a5a"); R(g, WX - 6, WY - 1, 13, 5, "#1a1a2a"); R(g, WX, WY - 6, 1, 1, "#e2b84a");
        for (let k = 0; k < 8; k++) R(g, WX + 1 + Math.round(k * 0.6), WY - 6 + k, 1, 1, "#e2b84a"); R(g, WX + 4, WY + 2, 3, 4, "#e2b84a"); disc(g, WX - 14, WY - 12, 1.5, "#f3d86b"); disc(g, WX + 15, WY - 10, 1.5, "#f3d86b");
        sh(46, LT, 8); R(g, 38, LT - 6, 17, 5, "#f4f1e6"); R(g, 38, LT - 6, 17, 1, "#ffffff"); R(g, 38, LT - 2, 17, 1, "#d8d4c0"); R(g, 44, LT - 7, 4, 7, "#c0392b"); R(g, 45, LT - 1, 2, 3, "#c0392b");
        pot(FX, 10, 9, "#c86a3a"); R(g, FX, base - 48, 1, 39, "#4a8a3a"); R(g, FX - 5, base - 30, 5, 3, "#5a9a4a"); R(g, FX + 1, base - 24, 5, 3, "#5a9a4a");
        for (let a = 0; a < 12; a++) { const t = (a / 12) * Math.PI * 2; disc(g, FX + Math.cos(t) * 5, base - 50 + Math.sin(t) * 5, 2, "#f3c83a"); } disc(g, FX, base - 50, 3, "#6b3a14"); R(g, FX - 2, base - 52, 1, 1, "#8a5a2a");
        break; }
      // ---- 7月
      case 71: { // 七夕: 床から笹と短冊、壁の風鈴、下駄箱の上のすいか
        sh(FX, base, 6); R(g, FX - 1, base - 104, 3, 104, "#5a9a4a"); R(g, FX - 1, base - 104, 1, 104, "#8ac07a"); for (let k = 1; k < 9; k++) R(g, FX - 1, base - k * 12, 3, 1, "#3a7a3a");
        for (let k = 0; k < 7; k++) { const y = base - 98 + k * 11, d = k % 2 ? 1 : -1; R(g, FX + (d > 0 ? 2 : -7), y, 6, 2, "#5a9a4a"); R(g, FX + (d > 0 ? 3 : -6), y - 1, 4, 1, "#8ac07a"); R(g, FX + (d > 0 ? 4 : -6), y + 2, 3, 8, ["#e8443a", "#f3d86b", "#4aa8e8", "#f08ab0", "#9be564"][k % 5]); R(g, FX + (d > 0 ? 4 : -6), y + 2, 3, 1, "#ffffff80"); }
        R(g, WX + 8, WY - 16, 1, 6, "#888"); ellipse(g, WX + 8, WY - 7, 4, 4, "#dff2fa"); R(g, WX + 5, WY - 9, 2, 2, "#4aa8e8"); R(g, WX + 10, WY - 7, 2, 2, "#e8443a"); R(g, WX + 4, WY - 3, 9, 1, "#bfdce8"); R(g, WX + 8, WY - 3, 1, 4, "#666"); R(g, WX + 6, WY + 1, 5, 7, "#f4f1e6"); R(g, WX + 6, WY + 1, 5, 1, "#e8443a");
        sh(44, LT, 8); for (let r = 0; r < 7; r++) R(g, 44 - 7 + r, LT - 7 + r, 15 - r * 2, 1, r === 0 ? "#2e7a3e" : r === 1 ? "#f4f1e6" : "#e8443a"); for (const [a, b] of [[-3, 3], [0, 4], [3, 3]]) R(g, 44 + a, LT - 7 + b, 1, 1, "#1a1a1a");
        break; }
      case 70: { // 夏の音楽祭: 壁のポスター（星と音符）、床のビーチボール、ロッカーの上のサングラス
        frame(WX, WY, 22, 28, "#2a3a6a"); for (const [a, b] of [[-6, -9], [5, -7], [-3, 6], [6, 8]]) { R(g, WX + a - 1, WY + b, 3, 1, "#f3d86b"); R(g, WX + a, WY + b - 1, 1, 3, "#f3d86b"); }
        R(g, WX - 2, WY - 4, 2, 9, "#f4f1e6"); R(g, WX + 3, WY - 6, 2, 9, "#f4f1e6"); R(g, WX - 1, WY - 6, 6, 2, "#f4f1e6"); disc(g, WX - 3, WY + 5, 2, "#f4f1e6"); disc(g, WX + 2, WY + 3, 2, "#f4f1e6");
        R(g, WX - 9, WY + 10, 18, 2, "#e8443a");
        sh(FX + 1, base, 5); disc(g, FX, base - 5, 5, "#f4f1e6"); for (const [c, a0] of [["#e8443a", 0], ["#4aa8e8", 2.1], ["#f3d86b", 4.2]]) for (let r = 1; r < 5; r++) for (let q = 0; q < 6; q++) { const t = a0 + q * 0.17; R(g, Math.round(FX + Math.cos(t) * r), Math.round(base - 5 + Math.sin(t) * r), 1, 1, c); }
        R(g, FX - 2, base - 8, 2, 2, "#ffffff");
        sh(46, LT, 7); R(g, 39, LT - 4, 6, 4, "#1a1a1a"); R(g, 47, LT - 4, 6, 4, "#1a1a1a"); R(g, 45, LT - 4, 2, 1, "#1a1a1a"); R(g, 40, LT - 4, 2, 1, "#5a8aba"); R(g, 48, LT - 4, 2, 1, "#5a8aba"); R(g, 37, LT - 4, 2, 1, "#1a1a1a"); R(g, 53, LT - 4, 2, 1, "#1a1a1a");
        break; }
      // ---- 8月
      case 81: { // 夏休み: 床の朝顔の鉢、壁のうちわ2枚、下駄箱の上の金魚鉢
        pot(FX, 10, 10, "#3a6a8a"); R(g, FX - 5, base - 46, 1, 36, "#a87a44"); R(g, FX + 5, base - 46, 1, 36, "#a87a44"); R(g, FX - 5, base - 46, 11, 1, "#a87a44");
        for (let k = 0; k < 36; k++) R(g, FX + Math.round(Math.sin(k / 4) * 4), base - 10 - k, 1, 1, "#4a8a3a");
        for (const [a, b, c] of [[-3, -40, "#4a6ae8"], [3, -30, "#c85ae8"], [-2, -22, "#4a6ae8"], [3, -16, "#e85aa0"]]) { disc(g, FX + a, base + b, 3, c); R(g, FX + a, base + b, 1, 1, "#ffffff"); }
        for (const [dx, c] of [[-6, "#4aa8e8"], [7, "#f08ab0"]]) { const x = WX + dx; disc(g, x + 1, WY - 3, 7, "#00000020"); disc(g, x, WY - 4, 7, c); for (let k = -6; k <= 6; k += 3) R(g, x + k, WY - 10, 1, 12, shade(c, 0.25)); R(g, x, WY + 3, 1, 9, "#a87a44"); }
        R(g, WX + 4, WY - 6, 4, 3, "#e8443a"); // 金魚の絵
        sh(46, LT, 8); ellipse(g, 46, LT - 6, 7, 6, "#cfeaf6"); R(g, 40, LT - 12, 13, 1, "#e8f6fc"); R(g, 41, LT - 4, 11, 3, "#7ac0e0"); R(g, 43, LT - 8, 3, 2, "#e8443a"); R(g, 46, LT - 8, 1, 1, "#e8443a"); R(g, 48, LT - 6, 2, 2, "#f3a83a"); R(g, 42, LT - 10, 1, 2, "#ffffff");
        break; }
      case 80: { // 海: 床のサーフボード、壁の太陽の絵、ロッカーの上の貝とヒトデ
        sh(FX + 2, base, 6); ellipse(g, FX, base - 26, 5, 26, "#4ae0c8"); for (let y = -50; y < -2; y++) R(g, FX, base + y, 1, 1, "#e8443a"); R(g, FX - 4, base - 40, 1, 20, "#8af0e0");
        frame(WX, WY, 24, 22, "#bfe6f8"); disc(g, WX, WY - 1, 5, "#f3c83a"); for (let a = 0; a < 8; a++) { const t = (a / 8) * Math.PI * 2; R(g, Math.round(WX + Math.cos(t) * 8), Math.round(WY - 1 + Math.sin(t) * 7), 1, 1, "#f3a83a"); }
        R(g, WX - 11, WY + 6, 22, 4, "#4aa8e8"); R(g, WX - 11, WY + 6, 22, 1, "#8ad0f8");
        sh(46, LT, 8); for (let a = 0; a < 5; a++) { const t = (a / 5) * Math.PI * 2 - Math.PI / 2; for (let r = 0; r < 5; r++) R(g, Math.round(40 + Math.cos(t) * r), Math.round(LT - 5 + Math.sin(t) * r), 2, 2, "#f3804a"); }
        for (let r = 0; r < 5; r++) R(g, 49 + r, LT - 6 + r, 9 - r * 2 + 2, 1, r % 2 ? "#f4e0d0" : "#e8c0a8");
        break; }
      // ---- 9月
      case 91: { // お月見: 下駄箱の上の月見団子、床のすすき、壁の満月と、うさぎの影
        sh(44, LT, 8); R(g, 37, LT - 4, 14, 4, "#c8a05a"); R(g, 37, LT - 4, 14, 1, "#e0c080"); for (const [a, b] of [[-4, -7], [0, -7], [4, -7], [-2, -11], [2, -11], [0, -15]]) { disc(g, 44 + a, LT + b, 2, "#f8f6ee"); R(g, 43 + a, LT + b - 1, 1, 1, "#ffffff"); }
        pot(FX, 8, 12, "#6b4a2b"); for (const [dx, h, lean] of [[-3, 40, -3], [0, 48, 1], [3, 36, 3]]) { for (let k = 0; k < h; k++) R(g, FX + dx + Math.round((lean * k) / h), base - 12 - k, 1, 1, "#a8a060"); for (let k = 0; k < 8; k++) R(g, FX + dx + lean + (k % 2), base - 12 - h + k, 2, 1, "#d8c890"); }
        disc(g, WX + 1, WY + 1, 11, "#00000025"); disc(g, WX, WY, 11, "#f4eec0"); disc(g, WX + 3, WY - 2, 2, "#e0d8a0"); disc(g, WX - 4, WY + 3, 1.5, "#e0d8a0");
        R(g, WX - 6, WY + 2, 5, 3, "#b8b080"); R(g, WX - 6, WY - 1, 1, 3, "#b8b080"); R(g, WX - 4, WY - 2, 1, 4, "#b8b080");
        break; }
      case 90: { // 新学期: 床のリュック、ロッカーの上のりんごと鉛筆、壁の小さな黒板（ABC の字ではなく図）
        sh(FX + 1, base, 8); R(g, FX - 5, base - 18, 10, 18, "#4a7cff"); R(g, FX - 5, base - 18, 10, 3, "#7a9cff"); R(g, FX - 5, base - 18, 1, 18, "#7a9cff"); R(g, FX - 3, base - 10, 6, 7, "#3a6ae8"); R(g, FX - 3, base - 10, 6, 1, "#f3d86b"); R(g, FX - 2, base - 21, 4, 3, "#2a4a9a");
        sh(46, LT, 8); disc(g, 41, LT - 4, 4, "#e8443a"); R(g, 41, LT - 9, 1, 2, "#6b4a2b"); R(g, 42, LT - 9, 3, 2, "#5a9a4a"); R(g, 39, LT - 6, 1, 2, "#ff8a7a");
        for (const [y, c] of [[-2, "#f3d86b"], [-4, "#4aa8e8"]]) { R(g, 47, LT + y, 10, 2, c); R(g, 57, LT + y, 2, 2, "#f0d0a0"); R(g, 46, LT + y, 1, 2, "#e8a0a0"); }
        frame(WX, WY, 26, 20, "#2e4a38"); R(g, WX - 8, WY - 4, 6, 1, "#f4f1e6"); R(g, WX - 8, WY, 10, 1, "#f4f1e6"); disc(g, WX + 6, WY - 1, 3, "#f4f1e6"); disc(g, WX + 6, WY - 1, 2, "#2e4a38"); R(g, WX - 13, WY + 10, 26, 2, "#8a6a4a"); R(g, WX - 8, WY + 9, 4, 1, "#f4f1e6");
        break; }
      // ---- 10月
      case 101: { // 秋: 壁のもみじの枝、下駄箱の上の柿と栗、床の本の山（読書の秋）
        for (let k = 0; k < 24; k++) R(g, WX - 12 + k, WY - 6 + Math.round(k * 0.3), 1, 1, "#5a3a2a");
        for (const [a, b, c] of [[-10, -9, "#c0392b"], [-4, -3, "#e8603a"], [2, -6, "#d8402e"], [7, 0, "#f08a2a"], [-7, 3, "#e8603a"], [10, -4, "#c0392b"]]) { for (let q = 0; q < 5; q++) { const t = -Math.PI / 2 + (q - 2) * 0.6; R(g, Math.round(WX + a + Math.cos(t) * 3), Math.round(WY + b + Math.sin(t) * 3), 2, 2, c); } R(g, WX + a, WY + b, 2, 2, c); }
        sh(44, LT, 9); for (const x of [38, 45]) { disc(g, x, LT - 4, 3.5, "#f08a2a"); R(g, x - 1, LT - 8, 3, 1, "#4a6a2a"); R(g, x - 2, LT - 5, 1, 1, "#ffb06a"); } for (const x of [51, 55]) { P2(g, [[x - 2, LT], [x + 2, LT], [x + 2, LT - 3], [x, LT - 5], [x - 2, LT - 3]], "#7a4a24"); R(g, x - 2, LT - 1, 4, 1, "#c8a070"); }
        sh(FX + 1, base, 9); for (const [k, c] of [[0, "#3a6a8a"], [1, "#c0392b"], [2, "#5a8a3a"], [3, "#e2b84a"]]) { const w = 11 - k * 2; R(g, FX - Math.floor(w / 2) + (k % 2), base - 4 - k * 4, w, 4, c); R(g, FX - Math.floor(w / 2) + (k % 2), base - 4 - k * 4, w, 1, shade(c, 0.3)); R(g, FX + Math.floor(w / 2) - 2 + (k % 2), base - 3 - k * 4, 1, 2, "#f4f1e6"); }
        break; }
      case 100: { // ハロウィン: 床のかぼちゃのランタン、壁のこうもり、ロッカーの上のお菓子のかご
        sh(FX + 1, base, 6); ellipse(g, FX, base - 8, 6, 8, "#f08a2a"); for (const d of [-3, 0, 3]) R(g, FX + d, base - 15, 1, 14, "#d8702a"); R(g, FX - 4, base - 14, 2, 6, "#ffaa4a"); R(g, FX - 1, base - 18, 2, 4, "#4a8a3a");
        P2(g, [[FX - 4, base - 10], [FX - 2, base - 13], [FX - 1, base - 10]], "#2a1a0a"); P2(g, [[FX + 1, base - 10], [FX + 2, base - 13], [FX + 4, base - 10]], "#2a1a0a"); for (let k = 0; k < 7; k++) R(g, FX - 3 + k, base - 6 + (k % 2), 1, 2, "#2a1a0a");
        for (const [dx, dy, sc] of [[-6, -6, 1], [6, 2, 0.8], [-1, 10, 0.7]]) { const x = WX + dx, y = WY + dy; R(g, x - 1, y, 3, 3, "#2a1a2a"); for (const sgn of [-1, 1]) { R(g, x + sgn * 2, y - 1, 1, 3, "#2a1a2a"); R(g, x + sgn * 3, y - 2, 1, 4, "#2a1a2a"); R(g, x + sgn * Math.round(5 * sc), y - 1, 2, 2, "#2a1a2a"); } R(g, x - 1, y + 1, 1, 1, "#f3d86b"); R(g, x + 1, y + 1, 1, 1, "#f3d86b"); }
        disc(g, WX + 9, WY - 10, 4, "#f4eec0"); disc(g, WX + 11, WY - 11, 3, "#e8e0c8");
        sh(46, LT, 8); R(g, 40, LT - 7, 13, 7, "#8a5ae8"); R(g, 40, LT - 7, 13, 1, "#a87af8"); for (let k = 0; k < 13; k++) R(g, 40 + k, LT - 13 + Math.round(Math.abs(k - 6) * 0.8), 1, 1, "#6a3ac8");
        for (const [a, c] of [[42, "#e8443a"], [45, "#f3d86b"], [48, "#4ae0c8"], [51, "#f08ab0"]]) { R(g, a, LT - 9, 2, 2, c); R(g, a - 1, LT - 9, 1, 1, shade(c, 0.3)); R(g, a + 2, LT - 9, 1, 1, shade(c, 0.3)); }
        break; }
      // ---- 11月
      case 111: { // 落ち葉: 床の落ち葉とほうき、壁のいちょうの枝、下駄箱の上のどんぐりときのこ
        sh(FX + 1, base, 10); for (let k = 0; k < 16; k++) { const x = FX - 6 + ((k * 7) % 11), y = base - 2 - ((k * 3) % 6); R(g, x, y, 3, 2, ["#e8c03a", "#d8802a", "#c0392b", "#a8501e"][k % 4]); }
        R(g, FX + 2, base - 50, 1, 42, "#a87a44"); P2(g, [[FX - 1, base - 8], [FX + 5, base - 8], [FX + 6, base], [FX - 2, base]], "#c8a05a"); for (let k = 0; k < 4; k++) R(g, FX - 1 + k * 2, base - 7, 1, 7, "#9a7a3a");
        for (let k = 0; k < 22; k++) R(g, WX - 11 + k, WY - 8 + Math.round(Math.sin(k / 5) * 2), 1, 1, "#6b4a2b");
        for (const [a, b] of [[-9, -5], [-4, -10], [1, -4], [6, -9], [10, -3], [-2, 2], [5, 3]]) { for (let r = 0; r < 4; r++) R(g, WX + a - r, WY + b - r, r * 2 + 1, 1, r === 0 ? "#c8a030" : "#f0d050"); R(g, WX + a, WY + b, 1, 2, "#8a6a30"); }
        sh(44, LT, 8); for (const x of [38, 42]) { ellipse(g, x, LT - 3, 2, 3, "#8a5a2a"); R(g, x - 2, LT - 6, 5, 2, "#5a3a1a"); R(g, x, LT - 7, 1, 1, "#5a3a1a"); }
        for (const [x, c] of [[49, "#c0392b"], [54, "#d8a060"]]) { R(g, x - 1, LT - 5, 3, 5, "#f4eee0"); ellipse(g, x, LT - 6, 4, 2, c); R(g, x - 2, LT - 7, 1, 1, "#ffffff"); R(g, x + 1, LT - 6, 1, 1, "#ffffff"); }
        break; }
      case 110: { // 収穫: 壁の秋の葉の輪、床のとうもろこしの束、ロッカーの上のパイ
        for (let a = 0; a < 18; a++) { const t = (a / 18) * Math.PI * 2; const x = WX + Math.cos(t) * 10, y = WY + Math.sin(t) * 10; disc(g, x, y, 2.5, ["#c0392b", "#e8a03a", "#a8501e", "#d8c040"][a % 4]); }
        disc(g, WX - 9, WY + 8, 2, "#8a5a2a"); disc(g, WX + 8, WY + 9, 2, "#f08a2a"); R(g, WX - 3, WY + 9, 6, 3, "#c0392b");
        sh(FX + 1, base, 8); for (const [dx, lean] of [[-3, -2], [0, 0], [3, 2]]) { for (let k = 0; k < 30; k++) R(g, FX + dx + Math.round((lean * k) / 30), base - 4 - k, 2, 1, k < 20 ? "#e8c040" : "#c8b070"); for (let k = 0; k < 20; k += 3) R(g, FX + dx + Math.round((lean * k) / 30), base - 4 - k, 1, 1, "#c8a020"); }
        R(g, FX - 5, base - 14, 11, 3, "#8a6a3a"); for (let k = 0; k < 8; k++) R(g, FX - 4 + Math.round(Math.sin(k) * 1) + k, base - 3 - (k % 3), 1, 3, "#a8a060");
        sh(46, LT, 9); ellipse(g, 46, LT - 3, 8, 3, "#c8904a"); ellipse(g, 46, LT - 4, 7, 2, "#a8501e"); for (let k = 0; k < 4; k++) R(g, 40 + k * 4, LT - 5, 3, 1, "#e0b070"); R(g, 38, LT - 2, 16, 2, "#e0e0e0");
        break; }
      // ---- 12月
      case 121: { // 冬休み: 床の雪だるま、壁のほうきとちりとり（大掃除）、下駄箱の上のみかん
        sh(FX + 1, base, 6); disc(g, FX, base - 6, 5, "#f8f8f8"); disc(g, FX, base - 16, 4, "#f8f8f8"); R(g, FX - 4, base - 8, 1, 3, "#d8e0e8"); R(g, FX - 3, base - 18, 1, 3, "#d8e0e8");
        R(g, FX - 2, base - 18, 1, 1, "#222"); R(g, FX + 1, base - 18, 1, 1, "#222"); R(g, FX, base - 16, 3, 1, "#f08a2a"); R(g, FX - 4, base - 12, 9, 2, "#c0392b"); R(g, FX + 2, base - 11, 2, 4, "#c0392b");
        R(g, FX - 3, base - 22, 7, 2, "#3a5a8a"); R(g, FX - 2, base - 26, 5, 4, "#3a5a8a"); for (const y of [-8, -4]) R(g, FX, base + y, 1, 1, "#444");
        R(g, WX - 6, WY - 18, 1, 32, "#a87a44"); P2(g, [[WX - 10, WY + 14], [WX - 2, WY + 14], [WX - 1, WY + 22], [WX - 11, WY + 22]], "#c8a05a"); for (let k = 0; k < 5; k++) R(g, WX - 10 + k * 2, WY + 15, 1, 7, "#9a7a3a");
        R(g, WX + 4, WY + 8, 10, 2, "#4a7cff"); P2(g, [[WX + 4, WY + 10], [WX + 14, WY + 10], [WX + 12, WY + 18], [WX + 6, WY + 18]], "#4a7cff"); R(g, WX + 8, WY + 2, 2, 6, "#3a3a3a");
        sh(44, LT, 8); for (const [a, b] of [[-4, -3], [1, -3], [6, -3], [-1, -7], [4, -7]]) { disc(g, 42 + a, LT + b, 2.5, "#f08a2a"); R(g, 41 + a, LT + b - 1, 1, 1, "#ffb06a"); R(g, 42 + a, LT + b - 3, 1, 1, "#4a6a2a"); }
        break; }
      case 120: { // ホリデー: 床のツリー、壁の雪の結晶、ロッカーの上の贈り物の箱
        sh(FX + 1, base, 9); const tri2 = (cx, ty, h, c, c2) => { for (let k = 0; k < h; k++) { const w = Math.floor(k * 0.24); R(g, cx - w, ty + k, w * 2 + 1, 1, c); R(g, cx - w, ty + k, 1, 1, c2); } };
        tri2(FX, base - 52, 22, "#2e7a3e", "#4a9a5a"); tri2(FX, base - 40, 26, "#2e7a3e", "#4a9a5a"); tri2(FX, base - 26, 22, "#256a34", "#3a8a4a"); R(g, FX - 2, base - 5, 5, 5, "#6b4a2b");
        for (let k = 0; k < 4; k++) R(g, FX - 2, base - 54 + k, 5, 1, "#f3d86b"); R(g, FX - 1, base - 56, 3, 7, "#f3d86b");
        for (const [a, b, c] of [[-3, -40, "#e8443a"], [2, -33, "#4aa8e8"], [-5, -22, "#f3d86b"], [4, -14, "#e8443a"], [-2, -12, "#f4f1e6"], [1, -46, "#f4f1e6"]]) { R(g, FX + a, base + b, 2, 2, c); R(g, FX + a, base + b, 1, 1, "#ffffff"); }
        for (const [dx, dy, r] of [[-7, -6, 5], [7, 3, 4], [-2, 12, 3]]) { const x = WX + dx, y = WY + dy; R(g, x - r, y, r * 2 + 1, 1, "#bfe6f8"); R(g, x, y - r, 1, r * 2 + 1, "#bfe6f8"); for (let q = -r + 1; q < r; q++) { R(g, x + q, y + q, 1, 1, "#e8f6fc"); R(g, x + q, y - q, 1, 1, "#e8f6fc"); } R(g, x, y, 1, 1, "#ffffff"); }
        sh(46, LT, 10); for (const [x, w, h, c, rib] of [[37, 10, 9, "#c0392b", "#f3d86b"], [48, 9, 7, "#2e8a3e", "#f4f1e6"]]) { R(g, x, LT - h, w, h, c); R(g, x, LT - h, w, 1, shade(c, 0.3)); R(g, x + w / 2 - 1, LT - h, 2, h, rib); R(g, x, LT - h + 3, w, 1, rib); R(g, x + w / 2 - 3, LT - h - 2, 2, 2, rib); R(g, x + w / 2 + 1, LT - h - 2, 2, 2, rib); }
        break; }
      default: break;
    }
    void T;
  }

  // 触れる物の、動かないときの絵は一度だけ描いておく（指示書 084）
  const SPR = new Map();
  function sprite(key, w, h, fn) { let c = SPR.get(key); if (!c) { c = Pixel.layer(w, h); fn(c.getContext("2d")); SPR.set(key, c); } return c; }
  // ロッカー（世界）と下駄箱（日本）。原点はロッカーの左上から (-2, -2)
  function lockerArt(g, jp) {
    const x0 = 2, y0 = 2;
    if (jp) {
      R(g, x0 - 2, y0 - 2, 48, 86, "#5a3a20"); R(g, x0, y0, 44, 82, "#8a6440"); R(g, x0, y0, 1, 82, "#a8805a"); R(g, x0 + 43, y0, 1, 82, "#5a3a20");
      const toe = ["#3a6ad0", "#d8402e", "#3aa05a"];
      for (let k = 0; k < 6; k++) {
        R(g, x0, y0 + 12 + k * 12, 44, 2, "#5a3a20"); R(g, x0, y0 + 14 + k * 12, 44, 1, "#a8805a");
        R(g, x0 + 1, y0 + 2 + k * 12, 42, 3, "#6a4a2a"); // 棚の奥の暗がり
        for (let m = 0; m < 4; m++) {
          const sx = x0 + 3 + m * 10, sy = y0 + 6 + k * 12, c = m % 2 ? "#f4f1e6" : "#e8e4d0";
          R(g, sx, sy, 8, 5, c); R(g, sx, sy + 4, 8, 1, "#b8b4a0"); R(g, sx + 5, sy + 1, 3, 3, toe[(k + m) % 3]); R(g, sx + 1, sy, 3, 1, "#ffffff"); // 上履き（つま先の色は学年）
        }
      }
    } else {
      for (let k = 0; k < 3; k++) {
        const lx = x0 + k * 15;
        R(g, lx, y0, 14, 82, "#5e6f82"); R(g, lx + 1, y0 + 1, 12, 80, "#7d8fa3");
        R(g, lx + 1, y0 + 1, 1, 80, "#9aaabb"); R(g, lx + 12, y0 + 1, 1, 80, "#62748a"); // 左の照り、右の影
        for (let v = 0; v < 4; v++) { R(g, lx + 3, y0 + 6 + v * 3, 8, 1, "#4e5f72"); R(g, lx + 3, y0 + 7 + v * 3, 8, 1, "#a8b8c8"); } // 通気口
        R(g, lx + 4, y0 + 22, 6, 3, "#f4f1e6"); R(g, lx + 4, y0 + 22, 6, 1, "#c8c4b0"); // 名札
        R(g, lx + 10, y0 + 40, 2, 5, "#c9d2dc"); R(g, lx + 10, y0 + 40, 1, 2, "#ffffff"); // 取っ手
        R(g, lx + 1, y0 + 74, 12, 7, "#6a7a8e"); // 下の蹴られる所
        g.globalAlpha = 0.4; scuff(g, lx + 3, y0 + 76 + (k % 2), 5 + k, 0.2, "#3a4450", null); scuff(g, lx + 5, y0 + 52 + k * 5, 3, -0.3, "#4e5f72", "#b8c8d8"); g.globalAlpha = 1; // すり傷とへこみ
      }
      R(g, x0, y0 - 1, 44, 1, "#9aaabb");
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
          footShadow(g, x0 + 22, WB - 2, 26, 0.25);
          g.drawImage(sprite(`locker|${jp ? "jp" : "w"}`, 48, 88, (q) => lockerArt(q, jp)), x0 - 2, y0 - 2);
          if (age >= 0 && age < 3) {
            if (jp) R(g, x0 + 1, y0 + 26, 42, 10, "#6a4a2a"); // 上履きを出した段
            else { const lx = x0 + 15; R(g, lx + 1, y0 + 1, 12, 80, "#2a3440"); R(g, lx - 10, y0, 10, 82, "#9aaabb"); R(g, lx - 10, y0, 1, 82, "#c8d4e0"); R(g, lx + 2, y0 + 20, 10, 2, "#555"); }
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
        case "principal": { // 校長室の重い扉（指示書 042）。はめたレコードの数だけ、くぼみが光る
          if (!spotShown(s)) break;
          const x0 = sx - DW / 2, y0 = WB - DH, M = MY(), mm = M && M.ready() ? M.peek() : null, open = !!(M && M.opened());
          R(g, x0 - 8, y0 - 10, DW + 16, DH + 10, "#2a1608"); R(g, x0 - 4, y0 - 6, DW + 8, 6, "#c9a24a");
          if (open) { R(g, x0, y0, DW, DH, "#120a06"); R(g, x0 + DW - 10, y0, 10, DH, "#5a2e14"); }
          else {
            R(g, x0, y0, DW, DH, "#5a2e14"); R(g, x0 + DW / 2 - 1, y0, 2, DH, "#2a1608");
            for (const lx of [x0 + 4, x0 + DW / 2 + 4]) { R(g, lx, y0 + 6, DW / 2 - 8, 36, "#6e3a1a"); R(g, lx, y0 + 50, DW / 2 - 8, 40, "#6e3a1a"); }
            R(g, x0 + DW / 2 - 6, y0 + 52, 3, 8, "#e2b84a"); R(g, x0 + DW / 2 + 3, y0 + 52, 3, 8, "#e2b84a");
            const placed = mm ? mm.placed.length : 0;
            for (let k = 0; k < 3; k++) {
              const cx = x0 + 12 + k * 18, cy = y0 + 26;
              R(g, cx - 5, cy - 5, 10, 10, "#2a1608"); R(g, cx - 4, cy - 4, 8, 8, k < placed ? "#e2b84a" : "#3a1f0c");
            }
          }
          // 札「校長室」
          R(g, x0 + 8, y0 - 22, DW - 16, 12, "#e9e1c8"); R(g, x0 + 8, y0 - 22, DW - 16, 1, "#c9a24a");
          g.fillStyle = "#2b2219"; g.font = "bold 9px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
          g.fillText("校長室", x0 + DW / 2, y0 - 16);
          g.textAlign = "left"; g.textBaseline = "alphabetic";
          break;
        }
        case "broadcast": { // 放送室の扉（指示書 065）。差した線の数だけ、差し込み口が光る
          if (!spotShown(s)) break;
          const x0 = sx - DW / 2, y0 = WB - DH, M2 = window.Mystery2, mm = M2 ? M2.peek() : null;
          const plugged = mm ? mm.plugged : [];
          R(g, x0 - 6, y0 - 6, DW + 12, DH + 6, "#2a2a30"); R(g, x0 - 4, y0 - 4, DW + 8, 1, "#4a4a55");
          R(g, x0, y0, DW, DH, "#4a5560"); R(g, x0 + 2, y0 + 2, DW - 4, 2, "#6a7884");
          R(g, x0 + 8, y0 + 10, DW - 16, 26, "#2a3038"); R(g, x0 + 10, y0 + 12, DW - 20, 22, "#1a2028"); // 小窓（中は暗い）
          [["w-red", "#d8402e"], ["w-blue", "#3a7ad8"], ["w-yellow", "#e8c43a"]].forEach(([w, c], k) => {
            const cx = x0 + 14 + k * 16, cy = y0 + 50;
            R(g, cx - 5, cy - 5, 10, 10, "#1a1a20"); R(g, cx - 3, cy - 3, 6, 6, plugged.includes(w) ? c : "#3a3a44");
          });
          R(g, x0 + DW - 10, y0 + 60, 4, 8, "#c9c9d0"); // 取っ手
          // 札「放送室」と、「放送中」の明かり（3本差すとつく）
          R(g, x0 + 8, y0 - 22, DW - 16, 12, "#e9e1c8"); R(g, x0 + 8, y0 - 22, DW - 16, 1, "#3a7ad8");
          g.fillStyle = "#2b2219"; g.font = "bold 9px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
          g.fillText("放送室", x0 + DW / 2, y0 - 16);
          g.textAlign = "left"; g.textBaseline = "alphabetic";
          R(g, x0 + DW + 2, y0 - 22, 10, 6, plugged.length >= 3 ? "#e8443a" : "#5a2a2a");
          break;
        }
        case "panel": { // 廊下の配電盤（指示書 065）。線が6本
          if (!spotShown(s)) break;
          const M2 = window.Mystery2, done = !!(M2 && M2.solved("panel"));
          const x0 = sx - 30, y0 = 100;
          R(g, x0 - 2, y0 - 2, 64, 56, "#3a3a40"); R(g, x0, y0, 60, 52, "#8a9098"); R(g, x0, y0, 60, 2, "#b0b6be");
          for (let k = 0; k < 6; k++) {
            const yy = y0 + 6 + k * 8, c = ["#d8402e", "#3a7ad8", "#e8c43a", "#3f9a5a", "#e87a2a", "#9a5ad8"][k];
            R(g, x0 + 6, yy, 4, 4, "#2a2a30"); R(g, x0 + 50, yy, 4, 4, "#2a2a30");
            if (!(done && k === 3)) R(g, x0 + 10, yy + 1, 40, 2, c);
          }
          R(g, x0 + 22, y0 - 10, 16, 8, "#e8c43a"); R(g, x0 + 28, y0 - 9, 4, 6, "#2a2a30"); // 「高電圧」の札
          break;
        }
        case "diary": {
          if (!spotShown(s)) break;
          const x0 = sx - 8, y0 = 216 + shake;
          R(g, x0, y0, 16, 11, "#5a1a1a"); R(g, x0 + 1, y0 + 1, 14, 9, "#8a2a2a"); R(g, x0 + 2, y0 + 9, 13, 2, "#f4f1e6");
          if (!still && Math.floor(t / 700) % 3 === 0) R(g, x0 + 12, y0 - 2, 2, 2, "#ffffff");
          break;
        }
        case "frames": { // 額の壁（謎解きを始めてから。指示書 042。069 からホールに大きく）
          if (!spotShown(s)) break;
          const M = MY(), ids = frameList();
          const ok = !!(M && M.solved("frames")), { FW, FH, STEP, top } = FR, left = sx - (5 * STEP - (STEP - FW)) / 2;
          R(g, left - 3, top - 8, 5 * STEP + 2, 3, "#5a4a3a"); // 額を掛ける横木
          for (let k = 0; k < 5; k++) {
            const fx = left + k * STEP, cx = fx + FW / 2;
            R(g, cx, top - 5, 1, 5, "#5a4a3a");
            if (!ids[k]) { // 掛かっていない所は、うすい跡
              R(g, fx + 1, top, FW - 2, 1, "#00000026"); R(g, fx + 1, top + FH - 1, FW - 2, 1, "#00000026");
              R(g, fx, top + 1, 1, FH - 2, "#00000026"); R(g, fx + FW - 1, top + 1, 1, FH - 2, "#00000026");
              continue;
            }
            R(g, fx + 1, top + 1, FW, FH, "#00000030"); // 額の影（指示書 085）
            R(g, fx, top, FW, FH, "#6e4420"); R(g, fx + 1, top + 1, FW - 2, 1, "#a8743e"); R(g, fx + 1, top + 1, 1, FH - 2, "#a8743e");
            R(g, fx + 2, top + 2, FW - 4, FH - 4, ok ? "#f3d86b" : "#e2d9bc");
            R(g, fx + 8, top + 7, FW - 16, 10, "#7a6a5a"); R(g, fx + 7, top + 17, FW - 14, 9, "#7a6a5a"); // 肖像（写真があれば HTML で重ねる）
            R(g, fx + 5, top + FH - 8, FW - 10, 1, "#9a8a6a");
          }
          // 札「教えた者から、教わった者へ」。字は HTML（.frames-plate）で重ねる（指示書 064）
          R(g, sx - PLATE.w / 2, PLATE.y, PLATE.w, PLATE.h, "#e9e1c8"); R(g, sx - PLATE.w / 2, PLATE.y, PLATE.w, 1, "#c9a24a");
          R(g, sx - PLATE.w / 2, PLATE.y + PLATE.h - 1, PLATE.w, 1, "#b8ad90");
          break;
        }
        case "cloth": { // 謎解きを始める前の額の壁: 大きな布がかかっている（069）
          if (!spotShown(s)) break;
          const w2 = 5 * FR.STEP + 8, x0 = sx - w2 / 2, y0 = FR.top - 10, h2 = FR.FH + 26, sway = still ? 0 : Math.round(Math.sin(t / 900) * 1) + shake;
          R(g, x0 - 2, y0 - 3, w2 + 4, 4, "#5a4a3a"); // 横木
          R(g, x0, y0, w2, h2, "#7a2a34");
          for (let k = 0; k < 9; k++) { const fx = x0 + 6 + k * Math.floor((w2 - 12) / 8); R(g, fx + sway, y0 + 2, 3, h2 - 4, "#5e1e28"); R(g, fx + 3 + sway, y0 + 2, 1, h2 - 4, "#9a3a46"); } // ひだ
          for (let x = 0; x < w2; x += 4) R(g, x0 + x, y0 + h2 - 1 + (x % 8 ? 0 : 1), 4, 2, "#c9a24a"); // すその房
          break;
        }
        case "cowbell": {
          const x0 = sx - 8, y0 = 114 + shake;
          R(g, x0 - 2, y0 - 2, 20, 26, "#7a1a14"); R(g, x0, y0, 16, 22, "#d8402e"); R(g, x0 + 1, y0 + 1, 14, 2, "#f06a50");
          // カウベル（台形）
          for (let k = 0; k < 10; k++) R(g, x0 + 5 - Math.floor(k / 3), y0 + 5 + k, 6 + Math.floor(k / 3) * 2, 1, k < 2 ? "#e8d080" : "#b8a050");
          R(g, x0 + 7, y0 + 3, 2, 2, "#6a5a2a");
          R(g, x0 + 4, y0 + 15, 8, 1, "#fff3c0"); R(g, x0 + 1, y0 + 20, 14, 1, "#a82a20"); for (const [a, b] of [[0, 0], [14, 0], [0, 20], [14, 20]]) R(g, x0 + a, y0 + b, 2, 2, "#f06a50"); // 照りと、四すみのねじ
          if (!still && age >= 0 && age < 1.2) {
            for (const [a, b] of [[-8, -6], [20, -6], [-10, 8], [22, 8]]) R(g, x0 + a, y0 + b, 4, 2, "#f3d86b");
            R(g, x0 + 6, y0 - 12 - Math.round(age * 10), 2, 6, "#f3d86b");
          }
          break;
        }
        case "clock": {
          const cx = sx, cy = 40;
          disc(g, cx + 1, cy + 1, 13, "#00000030"); disc(g, cx, cy, 13, "#3a2716"); disc(g, cx, cy, 11, "#f8f6ee"); R(g, cx - 8, cy - 10, 6, 1, "#ffffff"); R(g, cx - 9, cy - 12, 5, 1, "#6a4a2e"); // 丸い枠と照り（指示書 084）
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
          for (let k = 0; k < 18; k++) R(g, x0 + 6 + Math.round(k * 0.9), y0 + 4 + k * 4, 1, 3, "#ffffff28"); // ガラスの斜めの照り（指示書 084）
          R(g, x0 + 26, y0 - 2, 2, 90, "#3a2410"); footShadow(g, sx + 2, WB - 1, 16);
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
          footShadow(g, x0 + 2, base - 1, 11);
          R(g, x0 - 9, base - 18, 18, 18, "#b8643a"); R(g, x0 - 10, base - 18, 20, 3, "#d8845a"); R(g, x0 - 10, base - 18, 20, 1, "#f0a07a"); R(g, x0 - 7, base - 4, 14, 2, "#8a4a2a");
          R(g, x0 + 4, base - 15, 5, 13, "#9a4e2c"); R(g, x0 - 8, base - 15, 1, 12, "#d8845a"); R(g, x0 - 8, base - 17, 16, 1, "#4a3020"); // 鉢の右の影、照り、土
          R(g, x0 - 1, base - 40, 2, 22, "#4a8a3a"); R(g, x0, base - 40, 1, 22, "#6aaa5a");
          for (let k = 0; k < 7; k++) {
            const ly = base - 60 + k * 6, lx = x0 + (k % 2 ? 2 : -12) + sway, c = k % 3 ? "#3a9a4a" : "#5ab85a";
            R(g, lx + 1, ly, 8, 5, c); R(g, lx, ly + 1, 10, 3, c); R(g, lx + (k % 2 ? 0 : 9), ly + 2, 1, 1, "#4a8a3a"); // 角を丸めた葉
            R(g, lx + 2, ly + 2, 6, 1, "#8ad87a"); R(g, lx + 1, ly + 4, 8, 1, "#2a7a38"); // 葉の筋と下の影
            if (k === 2 || k === 5) R(g, lx + 6, ly + 1, 2, 1, "#8a7a3a"); // 少し枯れた先
          }
          break;
        }
        case "vending": {
          const x0 = sx - 18, y0 = WB - 76;
          const drinks = ["#e8443a", "#f3d86b", "#4ae0c8", "#f08a2a", "#9be564", "#f39ac2"];
          footShadow(g, sx, WB - 1, 22);
          // 動かない所は一度だけ描いておく（指示書 085）: 箱の照りと影、ガラスの照り、缶の形、ボタン、硬貨の口、取り出し口
          g.drawImage(sprite("vending", 42, 80, (q) => {
            const X = 3, Y = 3;
            R(q, X - 2, Y - 2, 40, 78, "#1a3a6a"); R(q, X, Y, 36, 74, "#2a5a9a"); R(q, X + 2, Y + 2, 32, 2, "#5a8aca"); R(q, X, Y + 2, 1, 70, "#4a7aba"); R(q, X + 35, Y + 2, 1, 70, "#1a3a6a");
            R(q, X + 3, Y + 6, 22, 40, "#d8eef8"); R(q, X + 3, Y + 6, 22, 1, "#ffffff");
            for (let k = 0; k < 12; k++) { const cx = X + 5 + (k % 4) * 5, cy = Y + 9 + Math.floor(k / 4) * 13, c = drinks[k % 6]; R(q, cx, cy, 3, 8, c); R(q, cx, cy, 3, 1, "#d0d0d0"); R(q, cx, cy + 1, 1, 6, "#ffffff60"); R(q, cx + 2, cy + 1, 1, 7, "#00000030"); R(q, cx, cy + 10, 3, 1, "#3a5a8a"); }
            for (let k = 0; k < 3; k++) R(q, X + 5, Y + 18 + k * 13, 18, 1, "#8aa0b0");
            for (let k = 0; k < 14; k++) R(q, X + 6 + k, Y + 40 - k * 2, 1, 2, "#ffffff40"); // ガラスの斜めの照り
            R(q, X + 27, Y + 8, 6, 3, "#111"); R(q, X + 28, Y + 9, 4, 1, "#3ae0ff"); // 値段の表示
            R(q, X + 27, Y + 14, 6, 6, "#e8e8e8"); R(q, X + 29, Y + 16, 2, 2, "#555"); // 硬貨の口
            R(q, X + 4, Y + 54, 28, 12, "#111"); R(q, X + 4, Y + 54, 28, 1, "#4a4a4a"); R(q, X + 4, Y + 66, 28, 2, "#4a7aba"); // 取り出し口
            g.globalAlpha = 1; R(q, X + 1, Y + 70, 34, 3, "#1a3a6a");
          }), x0 - 3, y0 - 3);
          const lit = !still && Math.floor(t / 700) % 2;
          for (let k = 0; k < 4; k++) R(g, x0 + 28, y0 + 24 + k * 4, 4, 2, lit && k === 0 ? "#ff6a4a" : "#6a2a2a");
          if (age >= 0 && age < 2.5) {
            const dy = Math.min(8, age * 30);
            R(g, x0 + 14, y0 + 52 + dy, 4, 6, drinks[s.n % 6]);
          }
          break;
        }
        case "radio": { // 棚のラジオ（指示書 074）。ザーと鳴っている
          if (!spotShown(s)) break;
          const x0 = sx - 26, y0 = WB - 30 + shake;
          R(g, x0, y0, 52, 30, "#6a3a1a"); R(g, x0, y0, 52, 3, "#8a5028"); R(g, x0 + 4, y0 + 8, 44, 18, "#4a2810"); R(g, x0 + 24, y0 + 8, 2, 18, "#6a3a1a");
          R(g, x0, y0 + 3, 1, 27, "#8a5028"); R(g, x0 + 51, y0 + 3, 1, 27, "#4a2810"); R(g, x0 + 4, y0 + 8, 44, 1, "#2a1608"); // 棚の照りと影（指示書 085）
          const ry = y0 - 22;
          R(g, x0 + 8, ry, 36, 22, "#3a2a1a"); R(g, x0 + 10, ry + 2, 32, 18, "#c9a46a");
          for (let k = 0; k < 4; k++) R(g, x0 + 12, ry + 5 + k * 4, 14, 2, "#7a5a3a"); // スピーカーの網
          R(g, x0 + 10, ry + 2, 32, 1, "#e8c890"); R(g, x0 + 41, ry + 2, 1, 18, "#9a7a4a"); // 箱の照りと影
          R(g, x0 + 30, ry + 5, 10, 6, "#f4f1e6"); R(g, x0 + 32 + (still ? 2 : Math.floor(t / 400) % 6), ry + 6, 1, 4, "#c0392b"); // 目盛り
          R(g, x0 + 32, ry + 13, 6, 5, "#2a1a10");
          for (let k = 0; k < 10; k++) R(g, x0 + 40 - k, ry - 2 - k * 2, 1, 2, "#999"); // アンテナ
          if (!still && Math.floor(t / 500) % 2) { R(g, x0 + 2, ry + 4, 2, 2, "#f4f1e6"); R(g, x0 - 2, ry + 2, 2, 2, "#f4f1e6"); }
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
      const pk = corridor.peek && corridor.peek.list.find((p) => p.i === i);
      doorWindow(rm, x0, y0, jp).forEach(([wx, wy, ww, wh], wi) => {
        const pulse = th.bulbs ? ["#ff7ac0", "#ffd36a", "#7ad8ff", "#b48aff"][Math.floor(ts * 2) % 4] : th.glow;
        R(g, wx, wy, ww, wh, open ? pulse : "#3b3b3b");
        if (!open) return;
        R(g, wx, wy, ww, Math.round(wh / 3), "#ffffff30");
        if (th.curtain) { R(g, wx, wy, 6, wh, "#9a1e26"); R(g, wx + ww - 6, wy, 6, wh, "#9a1e26"); }
        if (pk && wi === 0) drawPeek(g, pk, wx, wy, ww, wh); // のぞいている人（指示書 053）
        else drawSilhouette(g, rm.id, wx + ww / 2, wy + wh, ts, i);
      });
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
  // ---- 教室の窓から、アーティストがたまに顔をのぞかせる（指示書 053）
  // ドアの窓に、その教室の人（席と同じドット絵）が下からひょいと出て見回し、数秒で引っ込む。
  // 1つの窓はだいたい10〜25秒おき、画面の中で同時に2人まで。着いて5秒以内に1人は出る。押されそうな間は出たまま
  const PEEK_UP = 0.45, PEEK_HOLD = [2.6, 4.2], PEEK_GAP = [10, 25], PEEK_MAX = 2;
  const peekRnd = (a, b) => a + Math.random() * (b - a);
  function peekReset() { corridor.peek = { list: [], next: new Map(), used: new Map(), wait: new Map(), first: 2.5 + Math.random(), seen: [] }; }
  // 写真の顔（指示書 062）: 黒板や席と同じ faces のシート。読み終わる前は出さない（その窓は少し待つ）
  const sheetReady = (img) => !!(img && img.complete && img.naturalWidth > 0);
  const peekFace = (n) => faceIn(n, n.rooms && n.rooms[0]);
  const peekFaceReady = (n) => { const f = peekFace(n); return !f || sheetReady(sheetImg(f.sheet)); };
  // その教室の、有名な人を中心に毎回違う人（日本の学校では日本の人。data はその学校の人だけ）
  function peekPick(rm) {
    const P = corridor.peek;
    const all = data.nodes.filter((n) => n.rooms && n.rooms[0] === rm.id);
    // 写真のある人だけ（その教室に1人もいなければ、今までどおりドット絵の人。指示書 062）
    // 1人の写真の人を先に。バンドの集合写真は顔が分からないので、1人の人がいない教室だけ（指示書 064）
    const withFace = all.filter((n) => faceOf(n));
    const solo = withFace.filter((n) => n.human === true);
    const pool = (solo.length ? solo : withFace.length ? withFace : all).sort((a, b) => (b.pop || 0) - (a.pop || 0)).slice(0, 40);
    if (!pool.length) return null;
    const used = P.used.get(rm.id) || [];
    const fresh = pool.filter((n) => !used.includes(n.id));
    const from = fresh.length ? fresh : pool;
    // 上のほうの人ほど出やすいが、下の人も出る
    const n = from[Math.min(from.length - 1, Math.floor(Math.pow(Math.random(), 1.6) * from.length))];
    used.push(n.id);
    if (used.length > Math.min(12, pool.length - 1)) used.shift();
    P.used.set(rm.id, used);
    return n;
  }
  const peekOnScreen = (i) => { const x = doorX(i); return x > corridor.camX - 10 && x < corridor.camX + VW + 10; };
  function updatePeeks(dt) {
    if (!corridor.peek) peekReset();
    const P = corridor.peek;
    const holdId = corridor.pending && corridor.pending.id;
    for (const p of P.list) {
      const held = holdId === `peek-${p.i}` || (touch.downPeek && touch.downPeek.i === p.i && performance.now() - touch.downPeek.at < 1500) || corridor.hoverPeek === p.i;
      p.t += dt;
      if (held && p.t > PEEK_UP && p.t < p.dur - PEEK_UP) p.t = Math.min(p.t, p.dur - PEEK_UP - 0.01);
      else if (held && p.t >= p.dur - PEEK_UP) p.t = p.dur - PEEK_UP - 0.01;
    }
    for (const p of P.list) if (p.t >= p.dur) P.next.set(p.i, peekRnd(PEEK_GAP[0], PEEK_GAP[1]));
    P.list = P.list.filter((p) => p.t < p.dur);
    if (corridor.entering) return;
    const live = (i) => P.list.some((p) => p.i === i);
    // 着いて5秒以内に、画面の中のどこかで1人
    if (P.first != null) {
      P.first -= dt;
      const cand = () => data.rooms.map((rm, i) => ({ rm, i })).filter(({ rm, i }) => rm.count >= 12 && peekOnScreen(i) && !live(i))
        .sort((a, b) => Math.abs(doorX(a.i) - corridor.me.x) - Math.abs(doorX(b.i) - corridor.me.x))[0];
      // 最初の人は少し前に決めて、写真のシートを読み始めておく（廊下を開いた直後の速さは変えない）
      if (P.first <= 1.2 && !P.warm) {
        P.warm = true;
        const c = cand();
        if (c && !P.wait.has(c.i)) { const n = peekPick(c.rm); if (n) { P.wait.set(c.i, n); peekFaceReady(n); } }
      }
      if (P.first <= 0) {
        const c = cand();
        if (!c || startPeek(c.i, c.rm)) P.first = null;
        else P.first = 0.3; // 写真がまだ読めていない
      }
    }
    data.rooms.forEach((rm, i) => {
      if (rm.count < 12 || live(i)) return;
      if (!P.next.has(i)) P.next.set(i, peekRnd(3, PEEK_GAP[1])); // 窓ごとに、はじめの間合いもばらばら
      const left = P.next.get(i) - dt;
      if (left > 0) { P.next.set(i, left); return; }
      if (peekOnScreen(i) && P.list.filter((p) => peekOnScreen(p.i)).length >= PEEK_MAX) { P.next.set(i, peekRnd(2, 5)); return; }
      startPeek(i, rm);
    });
  }
  function startPeek(i, rm) {
    const P = corridor.peek;
    const n = P.wait.get(i) || peekPick(rm);
    if (!n) return false;
    // 写真のシートが読めるまでは出さない。同じ人のまま、少しあとでもう一度
    if (!peekFaceReady(n)) { P.wait.set(i, n); P.next.set(i, 0.4); return false; }
    P.wait.delete(i);
    P.list.push({ i, n, face: peekFace(n), look: lookOf(n.id), t: 0, dur: PEEK_UP * 2 + peekRnd(PEEK_HOLD[0], PEEK_HOLD[1]) });
    P.seen.push({ room: rm.id, id: n.id, at: performance.now() });
    if (P.seen.length > 300) P.seen.shift();
    P.next.set(i, peekRnd(PEEK_GAP[0], PEEK_GAP[1]));
    return true;
  }
  // 窓の中に描く。下から出て、左・前・右と見回し、引っ込む。動きを減らす設定では、出入りせず薄く入れ替わる
  function drawPeek(g, p, wx, wy, ww, wh) {
    const up = PEEK_UP, t = p.t, still = reduceMotion();
    let rise = 1, alpha = 1;
    if (still) alpha = t < up ? t / up : t > p.dur - up ? Math.max(0, (p.dur - t) / up) : 1;
    else rise = t < up ? t / up : t > p.dur - up ? Math.max(0, (p.dur - t) / up) : 1;
    const ease = 1 - Math.pow(1 - rise, 2);
    const mid = (t - up) / Math.max(0.1, p.dur - up * 2);
    const dir = still ? "down" : mid < 0.3 ? "left" : mid < 0.66 ? "down" : "right";
    g.save();
    g.beginPath(); g.rect(wx, wy, ww, wh); g.clip();
    g.globalAlpha = alpha;
    const img = p.face && sheetImg(p.face.sheet);
    if (p.face && sheetReady(img)) {
      // 写真の顔は、画面の細かさのまま HTML で重ねる（指示書 064。教室の席の写真と同じ）。ここでは位置だけ決める
      // 大きさはパソコンで直径 56px、スマホで 40px 以上。窓（半ドット30）に入るだけ
      const pxh = K / (window.devicePixelRatio || 1);
      const want = window.innerWidth < 640 ? 40 : 56;
      const dpx = Math.min(want, ww * pxh, wh * pxh);
      const d = dpx / pxh;
      const off = (1 - ease) * (d + 4);
      // 左右を見回す動きは、顔が窓の横にはみ出さない分だけ（窓いっぱいの顔なら動かさない）
      const room = Math.min(2, Math.max(0, (ww - d) / 2));
      const look = dir === "left" ? -room : dir === "right" ? room : 0;
      p.shown = { off: Math.round(off), alpha, dir, face: true, d: Math.round(d), px: Math.round(dpx) };
      p.css = { x: wx * pxh, y: wy * pxh, w: ww * pxh, h: wh * pxh, d: dpx, fx: (ww / 2 + look) * pxh - dpx / 2, fy: (wh - 1 + off) * pxh - dpx, alpha };
    } else {
      const off = Math.round((1 - ease) * 34);
      p.shown = { off, alpha, dir, face: false }; // 確認用（指示書 053）: いま描いた位置のずれと薄さ
      drawKid(g, wx + ww / 2, wy + wh + 22 + off, { dir, look: p.look });
    }
    g.restore();
    g.globalAlpha = 1;
  }

  // ドアの窓の人影（指示書 084）: 教室ごとの楽器と姿勢が分かる形。動き方は今までどおり
  const SIL_KIND = { rock: "エレキギター", blues: "座ってギター", jazz: "トランペット", soul: "スタンドのマイク", hiphop: "ターンテーブル", pop: "マイクを持ってはねる", electronic: "シンセサイザー", folk: "アコースティックギターと帽子", reggae: "ベースと長い髪", classical: "指揮棒" };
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
    const body = (h, top) => { R(g, x - 5, b - h, 10, h, c); R(g, x - 6, b - h + 2, 12, 4, c); R(g, x - 3, top, 7, 7, c); R(g, x - 1, top + 7, 3, 2, c); }; // 胴・肩・頭・首
    switch (id) {
      case "rock": { // エレキギターを低く構えて頭を振る
        body(14 + dy, b - 23 - dy);
        R(g, x - 3, b - 26 - dy, 7, 3, c); // 振り乱した髪
        R(g, x - 9, b - 8, 9, 6, c); R(g, x - 10, b - 7, 2, 4, c); R(g, x - 1, b - 9, 3, 3, c); // ギターの胴（2つのふくらみ）
        for (let k = 0; k < 10; k++) R(g, x + 1 + k, b - 10 - Math.round(k * 0.6), 2, 1, c); // 首（右上へ）
        R(g, x + 10, b - 18, 3, 2, c); // ヘッド
        break;
      }
      case "blues": { // いすに座ってギター。帽子
        R(g, x - 5, b - 12, 10, 8, c); R(g, x - 6, b - 11, 12, 3, c); R(g, x - 3, b - 20, 7, 7, c); R(g, x - 5, b - 21, 11, 2, c); R(g, x - 3, b - 24, 7, 3, c); // 胴・頭・帽子
        R(g, x - 7, b - 4, 14, 2, c); R(g, x - 6, b - 2, 2, 2, c); R(g, x + 5, b - 2, 2, 2, c); // ひざといす
        R(g, x + 1, b - 10, 9, 6, c); R(g, x + 2, b - 12, 6, 2, c); // ひざの上のギターの胴（右）
        for (let k = 0; k < 10; k++) R(g, x - 1 - k, b - 10 - Math.round(k * 0.7), 2, 1, c); // 首は左上へ
        R(g, x - 12, b - 19, 3, 3, c); // ヘッド
        break;
      }
      case "jazz": { // トランペットを上へ吹く
        body(14, b - 22);
        const a = arm * 3;
        for (let k = 0; k < 9; k++) R(g, x + 3 + k, b - 18 - Math.round((k * a) / 9), 1, 2, c); // 管
        R(g, x + 11, b - 21 - a, 2, 6, c); R(g, x + 13, b - 22 - a, 1, 8, c); // 開いた先（ベル）
        R(g, x + 5, b - 20 - Math.round(a / 3), 1, 2, c); R(g, x + 7, b - 20 - Math.round(a / 2), 1, 2, c); // 押す所
        R(g, x + 3, b - 14, 5, 2, c); // ささえる腕
        break;
      }
      case "soul": { // スタンドのマイクの前で歌う
        body(14, b - 22);
        R(g, x + 9 - dx, b - 18, 1, 18, c); R(g, x + 6 - dx, b - 1, 7, 1, c); R(g, x + 7 - dx, b - 19, 3, 3, c); // スタンドとマイク
        R(g, x + 4, b - 16, 5, 2, c); // マイクに添えた手
        break;
      }
      case "hiphop": { // ヘッドホンでターンテーブル
        body(12 + dy, b - 22 - dy);
        R(g, x - 5, b - 21 - dy, 2, 4, c); R(g, x + 4, b - 21 - dy, 2, 4, c); R(g, x - 4, b - 23 - dy, 9, 1, c); // ヘッドホン
        R(g, x - 13, b - 6, 26, 6, c); // 台
        R(g, x - 11, b - 8, 10, 2, c); R(g, x + 2, b - 8, 10, 2, c); // 2枚のレコード
        R(g, x + 4 + arm, b - 12 - arm, 4, 2, c); R(g, x - 8, b - 10, 4, 2, c); // こする手と、つまみの手
        break;
      }
      case "pop": { // マイクを持ってはねる。ポニーテール
        body(14 + dy, b - 22 - dy);
        R(g, x + 4, b - 22 - dy, 3, 2, c); R(g, x + 6, b - 21 - dy, 2, 5, c); // ポニーテール
        const up = dy > 2;
        R(g, x - 8, b - (up ? 22 : 14) - dy, 3, up ? 8 : 4, c); // 上げた手
        R(g, x - 9, b - (up ? 24 : 16) - dy, 2, 3, c); // マイク
        if (up) R(g, x + 5, b - 20 - dy, 3, 6, c);
        break;
      }
      case "electronic": { // 前に置いたシンセサイザーを弾く
        body(12, b - 22);
        R(g, x - 12, b - 7, 24, 3, c); R(g, x - 10, b - 4, 1, 4, c); R(g, x + 9, b - 4, 1, 4, c); // 鍵盤の台とスタンド
        R(g, x - 8, b - 10 - arm * 2, 3, 4, c); R(g, x + 5, b - 10 - (3 - arm) * 2, 3, 4, c); // 左右の手
        break;
      }
      case "folk": { // つばの広い帽子と、丸い胴のアコースティックギター
        body(14, b - 22);
        R(g, x - 6, b - 23, 13, 2, c); R(g, x - 3, b - 26, 7, 3, c); // 帽子
        R(g, x - 8, b - 10, 9, 8, c); R(g, x - 9, b - 8, 11, 5, c); R(g, x - 7, b - 12, 6, 2, c); // 丸い胴
        for (let k = 0; k < 8; k++) R(g, x + 1 + k, b - 11 - Math.round(k * 0.5), 2, 1, c);
        break;
      }
      case "reggae": { // 長い髪を揺らしてベース
        body(14, b - 22 - dy);
        for (const ox of [-4, -2, 3, 5]) R(g, x + ox, b - 18 - dy, 1, 6 + (ox % 3 ? 1 : 0), c); // 長い髪
        R(g, x - 10, b - 9, 10, 6, c); // ベースの胴
        for (let k = 0; k < 13; k++) R(g, x + k, b - 11 - Math.round(k * 0.55), 2, 1, c); // 長い首
        break;
      }
      case "classical": { // 指揮棒を振る。燕尾服のすそ
        body(14, b - 22);
        R(g, x - 6, b - 4, 3, 4, c); R(g, x + 4, b - 4, 3, 4, c); // すそ
        R(g, x + 4, b - 16 - arm * 2, 2, 6, c); R(g, x + 5, b - 22 - arm * 2, 1, 6, "#f4f1e6"); // 指揮棒
        R(g, x - 7, b - 18 + arm, 2, 5, c); // 左の手
        break;
      }
      default: body(14, b - 22);
    }
  }

  function drawSkyLive(g, cam, t, still) {
    const part = corridor.part;
    const ts = still ? 0 : t / 1000;
    // 渡り廊下の大きな窓にも、雲（夜は星）が流れる（069）
    for (const z of zones()) {
      if (z.id !== "bridge") continue;
      const A = Math.round(z.a * U) - cam + 6, w = Math.round((z.b - z.a) * U) - 12, y0 = 30, h = Math.round((WALL_BASE * U - 18 - 30) * 0.55);
      if (A + w < -40 || A > g.canvas.width + 40) continue;
      g.save(); g.beginPath(); g.rect(A, y0, w, h); g.clip();
      if (part === "night") { const r = rng(z.a | 0); for (let k = 0; k < 12; k++) { const on = still || Math.floor(ts * 2 + k) % 3 !== 0; if (on) R(g, A + Math.floor(r() * w), y0 + 2 + Math.floor(r() * h), 1, 1, "#ffffe0"); } }
      else for (let k = 0; k < 3; k++) { const cx = ((ts * (3 + k) + k * 53 + z.a) % (w + 40)) - 20; R(g, A + cx, y0 + 10 + k * 14, 16, 4, "#ffffffd0"); R(g, A + cx + 4, y0 + 7 + k * 14, 8, 3, "#ffffffd0"); }
      g.restore();
    }
    for (let i = 0; i < data.rooms.length - 1; i++) {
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
  // 前に図書室に来たあとに本が入ったか（096）
  function libNew() {
    const sn = data && data.teachers && data.teachers.stories_new;
    const ed = data && data.edition === "jp" ? "jp" : "world";
    const d = sn && sn[ed];
    if (!d) return false;
    let seen = null;
    try { seen = localStorage.getItem(`library.seen.${ed}`); } catch (_) { seen = null; }
    return !!seen && d > seen;
  }
  const EDGE = 48; // 最初の1枚で、画面の左右に余分に描く幅（半ドット。少し歩いたり、なぞり始めたりしても、すぐには全体を描かなくてよいように）
  function drawCorridor(t) {
    const still = reduceMotion();
    const { hour, month } = jst();
    const part = partOfDay(hour);
    corridor.part = part; corridor.month = month;
    const key = `${data.edition}|${data.rooms.map((r) => r.id + (r.count >= 12 ? "o" : "c")).join(",")}|${H2}|${part}|${month}|${framesOn() ? "f" : ""}${spotOn("panel") ? "p" : ""}|${LEFT_PAD()}|${libNew() ? "n" : ""}`;
    // 開いて最初の1枚は、見えている画面1枚分と、その左右の端に出る分（EDGE）だけを描き、全体はあとで描き直す（開いてすぐ歩けるように。指示書 106）。
    // 描き直す前に、描いていない所が見えそうになったら（歩いた・なぞった）、その場で全体を描く
    const camU = Math.round(corridor.camX * U), fw0 = Math.ceil(canvas.width / K);
    if (!stat || stat.key !== key) {
      const firstPaint = !statPainted;
      statPainted = true;
      buildStatic(key, part, month, firstPaint ? { x0: camU - EDGE, x1: camU + fw0 + EDGE } : null);
      if (firstPaint) {
        const full = () => { if (stat && stat.key === key && stat.clip) buildStatic(key, part, month, null); };
        // 全体の描き直しは、最初に押されて歩き出したあと（押されなければ3秒あと）の、手が空いたときに。
        // 開いてすぐに走ると、最初に押したことが届くのが遅れるため
        const later = () => { if (window.requestIdleCallback) requestIdleCallback(full, { timeout: 400 }); else setTimeout(full, 100); };
        if (window.__noIdleRebuild) { /* 確認用: 手が空いたときの描き直しをしない（描いていない所が見えそうになったときの描き直しを確かめる） */ } else afterFirstPress(later, 3000);
      }
    } else if (stat.clip && (camU < stat.clip.x0 || camU + fw0 > stat.clip.x1)) buildStatic(key, part, month, null);
    CORR_PERF.view = stat.clip ? [camU, camU + fw0, stat.clip.x0, stat.clip.x1] : null; // 確認用: このコマで見せる幅と、描いてある幅（一部だけのとき）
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
    people.push({ y: me.y, draw: () => { const rx = meReactNow(); drawHD(m, me.x * U - cam, me.y * U - rx.hop * U, { dir: rx.on ? "down" : me.dir, frame: me.step, moving: !rx.on && (Math.abs(me.tx - me.x) > 0.8 || Math.abs(me.ty - me.y) > 0.8), guitar: true, alpha: me.a, bang: rx.bang, cheer: rx.cheer }); } });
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
  // 窓からのぞく写真の顔（指示書 064）: drawPeek が決めた位置に、faces のシートを背景にした丸を置く。窓の外は切る
  const peekEls = new Map();
  function placePeeks() {
    const list = (corridor.peek && corridor.peek.list) || [];
    const live = new Set();
    const fade = corridor.entering > 0.4 ? Math.max(0, 1 - (corridor.entering - 0.4) / 0.6) : 1;
    const cols = faces ? faces.cols : 16;
    for (const p of list) {
      const c = p.css;
      p.css = null; // 次の絵で描かれなかったら（画面の外など）、隠す
      if (!c || !p.face) continue;
      live.add(p.i);
      let e = peekEls.get(p.i);
      if (!e || !e.win.isConnected) {
        const win = document.createElement("div");
        win.className = "peek-win";
        win.dataset.i = p.i;
        const face = document.createElement("div");
        face.className = "peek-face";
        win.append(face);
        overlay.prepend(win); // 名札や吹き出しより後ろ
        e = { win, face, key: "" };
        peekEls.set(p.i, e);
      }
      const ws = e.win.style, fs = e.face.style;
      ws.transform = `translate(${c.x}px, ${c.y}px)`;
      ws.width = `${c.w}px`; ws.height = `${c.h}px`;
      ws.opacity = String(c.alpha * fade);
      fs.width = fs.height = `${c.d}px`;
      fs.transform = `translate(${c.fx}px, ${c.fy}px)`;
      const key = `${p.n.id}|${c.d}`;
      if (e.key !== key) {
        e.key = key;
        fs.backgroundImage = `url(${sheetUrl(p.face.sheet)})`;
        fs.backgroundSize = `${cols * c.d}px auto`;
        fs.backgroundPosition = `-${(p.face.i % cols) * c.d}px -${Math.floor(p.face.i / cols) * c.d}px`;
        e.face.dataset.id = p.n.id;
      }
      if (e.win.hidden) e.win.hidden = false;
    }
    for (const [i, e] of peekEls) if (!live.has(i)) { e.win.remove(); peekEls.delete(i); }
  }
  // 額の壁の写真（069。064 と同じく HTML で重ねる）: 掛かっている額の肖像の所に、その人の顔
  const frameFaceEls = [];
  // 今の額の並び（まだ触っていなければ、始めの並び。謎解きのデータから）
  function frameList() {
    const M = MY(), mm = M && M.peek();
    if (mm && Array.isArray(mm.frames) && mm.frames.length === 5) return mm.frames;
    const P = M && M.data && M.data() && M.data().puzzles && M.data().puzzles.frames;
    return P ? P.start.map((id) => (P.missing && P.missing[id] ? null : id)) : [1, 1, null, 1, null];
  }
  function placeFrameFaces(cam) {
    const s = hotspots().find((q) => q.kind === "frames"), on = !!s && spotShown(s) && scene === "corridor";
    const ids = on ? frameList() : [];
    const hs = scale / U, cols = faces ? faces.cols : 16;
    const left = -(5 * FR.STEP - (FR.STEP - FR.FW)) / 2;
    for (let k = 0; k < 5; k++) {
      let e = frameFaceEls[k];
      const f = on && ids[k] && faceOf({ id: ids[k] });
      if (!f) { if (e && !e.hidden) e.hidden = true; continue; }
      if (!e || !e.isConnected) {
        e = document.createElement("div");
        e.className = "frame-face";
        e.setAttribute("aria-hidden", "true");
        overlay.prepend(e);
        frameFaceEls[k] = e;
      }
      const d = (FR.FW - 8) * hs;
      const x = (s.x - cam) * scale + (left + k * FR.STEP + 4) * hs, y = (FR.top + 6) * hs;
      e.style.transform = `translate(${x}px, ${y}px)`;
      e.style.width = e.style.height = `${d}px`;
      const key = `${ids[k]}|${Math.round(d)}`;
      if (e.dataset.key !== key) {
        e.dataset.key = key; e.dataset.id = ids[k];
        e.style.backgroundImage = `url(${sheetUrl(f.sheet)})`;
        e.style.backgroundSize = `${cols * d}px auto`;
        e.style.backgroundPosition = `-${(f.i % cols) * d}px -${Math.floor(f.i / cols) * d}px`;
      }
      if (e.hidden) e.hidden = false;
    }
  }
  function placeCorridorLabels(me) {
    placePeeks();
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
    placeFrameFaces(cam);
    const fp = overlay.querySelector(".frames-plate");
    if (fp) {
      const s = hotspots().find((q) => q.kind === "frames"), on = !!s && spotShown(s);
      if (fp.hidden === on) fp.hidden = !on;
      if (on) {
        const hs = scale / U; // 半ドット1つの CSS px
        fp.style.transform = `translate(${(s.x - cam) * scale - (PLATE.w / 2) * hs}px, ${(PLATE.y + 1) * hs}px)`;
        fp.style.width = `${PLATE.w * hs}px`;
        fp.style.height = `${(PLATE.h - 1) * hs}px`;
        fp.style.fontSize = `${Math.max(9, Math.min((PLATE.h - 3) * hs, (PLATE.w * hs) / 14.5))}px`;
      }
    }
    const tp = overlay.querySelector(".tt-paper");
    if (tp) {
      tp.style.transform = `translate(${(TT_PAPER.x() - cam) * scale}px, ${TT_PAPER.y * scale}px) translateX(-50%)`;
      tp.style.width = `${TT_PAPER.w * scale}px`;
      tp.style.height = `${TT_PAPER.h * scale}px`;
      tp.style.fontSize = `${Math.max(9, Math.min(12, scale * 2.2))}px`;
    }
    const rk = overlay.querySelector(".rock-board");
    if (rk) {
      rk.style.transform = `translate(${(rockX() - cam) * scale}px, ${ROCK.y * scale}px) translateX(-50%)`;
      rk.style.width = `${ROCK.w * scale}px`;
      rk.style.height = `${ROCK.h * scale}px`;
      rk.style.fontSize = `${Math.max(11, scale * 4.4)}px`;
    }
    const nw = overlay.querySelector(".news-obj");
    if (nw) {
      nw.style.transform = `translate(${(newsX() - cam) * scale}px, ${17 * scale}px) translateX(-50%)`;
      nw.style.width = `${34 * scale}px`;
      nw.style.height = `${31 * scale}px`;
      nw.style.fontSize = `${Math.max(9, Math.min(13, scale * 2.5))}px`;
    }
    // 近道の「額の壁」「校長室」は、その物が出ているときだけ（謎解きを始めたその場で増える。指示書 062）
    for (const b of mapNav ? mapNav.querySelectorAll(".map-go[data-kind]") : []) {
      const s = hotspots().find((q) => q.kind === b.dataset.kind), on = !!s && spotShown(s);
      if (b.hidden === on) b.hidden = !on;
    }
    let here = 0;
    for (let i = 1; i < data.rooms.length; i++) if (Math.abs(doorX(i) - me.x) < Math.abs(doorX(here) - me.x)) here = i;
    if (here !== corridor.here) {
      corridor.here = here;
      for (const b of mapNav ? mapNav.querySelectorAll(".map-room") : []) {
        const on = +b.dataset.i === here;
        b.classList.toggle("here", on);
        if (on) b.setAttribute("aria-current", "location"); else b.removeAttribute("aria-current");
      }
    }
  }

  // ---- 校内News の入口（指示書 050）。廊下の掲示板と職員室の新聞。いちばん新しい記事の見出しと写真を小さく貼る
  const NEWS_SEEN = "news.seen";
  let newsInfoP = null;
  function newsInfo() {
    if (!newsInfoP) newsInfoP = fetch("data/news.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => {
      const arts = (j && Array.isArray(j.articles) ? j.articles : []).slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
      const top = arts[0] || null, withPic = arts.find((a) => a.pic && a.pic.board) || null;
      return { latest: top ? top.date : "", headline: top ? top.headline : "", pic: withPic ? withPic.pic.src : "" };
    });
    return newsInfoP;
  }
  const newsSeen = () => { try { return localStorage.getItem(NEWS_SEEN) || ""; } catch (_) { return ""; } };
  function fillNewsBoard(el) {
    newsInfo().then((info) => {
      if (!info || !el.isConnected) return;
      const paper = el.querySelector(".news-obj-paper");
      paper.replaceChildren();
      if (info.pic) { const im = document.createElement("img"); im.src = info.pic; im.alt = ""; im.loading = "lazy"; im.onerror = () => im.remove(); paper.append(im); }
      const b = document.createElement("b"); b.textContent = info.headline || "校内News"; paper.append(b);
      const fresh = !!info.latest && info.latest > newsSeen();
      el.querySelector(".news-obj-new").hidden = !fresh;
      el.classList.toggle("fresh", fresh);
      el.setAttribute("aria-label", `校内Newsの掲示板${fresh ? "（新しい記事あり）" : ""}: ${info.headline || ""}。押すと校内Newsを読む`);
    });
  }
  // 今日の時間割の紙（指示書 125）: 掲示板（幅38）の左の壁。日付は日本時間（変わったら、次に廊下へ来たときに書きかわる）
  const TT_PAPER = { x: () => noticeX() - 33, y: 22, w: 20, h: 24 };
  function fillTodayPaper(el) {
    const d = window.__ttDay || todayJST();
    const [, m, dd] = d.split("-").map(Number);
    el.replaceChildren();
    const b = document.createElement("b"); b.textContent = "今日の時間割";
    const sm = document.createElement("small"); sm.textContent = `${m}月${dd}日`;
    el.append(b, sm);
    el.dataset.day = d;
    el.setAttribute("aria-label", `今日の時間割（${m}月${dd}日）: 押すと時間割を見る`);
  }
  const ROCK = { y: 19, w: 86, h: 52 };
  function openRock() {
    stop();
    root.hidden = true;
    location.hash = data.edition === "jp" ? "#/jp/rock/" : "#/rock/";
  }
  function openToday() {
    stop();
    root.hidden = true;
    location.hash = data.edition === "jp" ? "#/jp/today/" : "#/today/";
  }
  function openNews() {
    stop();
    root.hidden = true;
    location.hash = "#/news";
  }
  // 掲示板: graph.json のアルバムから「今年で○年」を選ぶ（開くたびに変わる）
  function pickNotice() {
    const year = new Date().getFullYear();
    const nice = [10, 20, 25, 30, 40, 50, 60, 70];
    const cands = [];
    for (const n of data.nodes) {
      if (!n.rooms || !n.rooms.length) continue;
      for (const a of datedAlbums(n)) if (nice.includes(year - a.y)) cands.push({ n, a, age: year - a.y });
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
  let DESK_DY = 31, DESK_TOP = 80;
  function layoutRoom(portrait, wide) {
    // 横長（PC）は列の間を少しつめて、1ドット4画素で収まるようにする（指示書 007）。
    // 縦長で曲をかけている間は、列の間を少し広げる（1ドット1.5倍で絵の幅が240以上になるように。指示書 111）
    if (portrait) { ROWS = 5; COLS = 3; DESK_DX = wide ? 42 : 40; DESK_DY = 31; DESK_TOP = 80; } else { ROWS = 4; COLS = 5; DESK_DX = 38; DESK_DY = 28; DESK_TOP = 76; }
    ROOM_W = 42 + (COLS - 1) * DESK_DX + 36;
  }
  function roomH() { return DESK_TOP + (ROWS - 1) * DESK_DY + 18 + 10; }

  function seatPos(r, c) { return { x: room.ox + 30 + c * DESK_DX + 12, y: DESK_TOP + r * DESK_DY + 18 }; }

  // その教室で有名な順の人（写真のある人を先に）
  const score = (n) => (n.pop || 0) * Math.log2(2 + (n.deg || 0));
  const faceOf = (n) => { const f = n && faces && faces.faces[n.id]; return f ? { sheet: f[0], i: f[1] } : null; };
  // 教室と、その教室の窓からのぞく顔は、教室ごとの小さなまとまりから（指示書 088）。入っていない人は今までの大きなまとまりから
  function faceIn(n, roomId) {
    const ed = data && data.edition === "jp" ? "jp" : data && data.edition === "world" ? "world" : null;
    const m = ed && roomFaces.get(`${ed}|${roomId}`), i = m && n ? m.get(n.id) : undefined;
    return i !== undefined && faceOf(n) ? { sheet: `r:${ed}-${roomId}`, i } : faceOf(n);
  }
  function roomPeople(roomId) {
    return data.nodes.filter((n) => n.rooms[0] === roomId && n.since)
      .sort((a, b) => ((faces && faces.faces[b.id]) ? 1 : 0) - ((faces && faces.faces[a.id]) ? 1 : 0) || score(b) - score(a));
  }
  // 教室の先生。docs/data/teachers.json の人（世界は world、日本は jp。データが更新されても入れ替わらない。指示書 014・036）。
  // 書いてある人が graph.json にいないときは、その教室が本業（rooms[0]）の人でいちばん有名な人。いなければ先生なし
  function teacherFor(roomId) {
    const list = data.teachers && data.teachers[data.edition === "jp" ? "jp" : "world"];
    const fixed = list && list[roomId];
    if (fixed && byId().has(fixed)) return byId().get(fixed);
    return roomPeople(roomId)[0] || null;
  }
  function showClassroom(roomId) {
    scene = "classroom";
    root.dataset.scene = scene; // 教室の中では廊下のボタン（一覧・日本の学校へ）を隠す
    root.dataset.place = "classroom";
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
    room.teacher = tn ? { n: tn, face: faceIn(tn, room.id), x: 0, dir: "up", mode: "write", t: 0, p: 0 } : null;
    people.sort((a, b) => a.since - b.since);
    room.seat = { r: ROWS - 1, c: COLS - 1 };
    room.students = [];
    let k = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (r === room.seat.r && c === room.seat.c) continue;
        const n = people[k++];
        if (!n) continue;
        room.students.push({ n, r, c, face: faceIn(n, room.id), dir: "up", turnAt: 0.2 + Math.random() * 0.5,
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
    // 教室に入ったら、先生はまず振り向いて黒板に注目するように言う（指示書 068）。黒板の縁が光るのは、その教室の最初の3回まで
    room.attnN = attnCount(room.id);
    room.glowUntil = 0;
    if (room.teacher) { room.teacher.mode = "attn"; room.teacher.dir = "down"; room.teacher.attnSaid = false; room.talkT = 4.2; }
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
    if (window.PlaylistButton) window.PlaylistButton.showRoom(room.id, data.edition, data.rooms.find((r) => r.id === room.id).name);
  }

  // 曲がかかっている人の席に小さな音符（指示書 114。置き方は docs/roomplayer.js）
  function seatNote() {
    const R = window.RoomPlayer;
    if (!R || !R.seatNote) return;
    const id = R.playingId(), T = room.teacher, s = id && room.students.find((q) => q.n.id === id);
    const at = s ? seatPos(s.r, s.c) : id && T && T.n.id === id && T.faceEl && !T.faceEl.hidden ? { x: T.x, y: TEACHER_Y - 7 } : null;
    R.seatNote(overlay, root, at && { x: at.x * scale, y: (at.y + room.oy) * scale, u: scale, id });
  }
  // 生徒の名前（いすの下に小さく）と黒板の上の札
  function placeSeatNames() {
    if (!overlay || scene !== "classroom") return;
    for (const el of overlay.querySelectorAll(".seat-name")) {
      const s = room.students[+el.dataset.k];
      if (!s) continue;
      const sp = seatPos(s.r, s.c);
      el.style.left = `${sp.x * scale}px`;
      el.style.top = `${(sp.y + room.oy + (DESK_DY < 30 ? 4 : 5)) * scale}px`; // 横長（PC）は後ろの段の顔にかからない高さ（指示書 083）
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
      // 小さく描くとき（指示書 110）は、顔に重ならないよう絵の左の外へ
      if (!el.dataset.t) el.dataset.t = el.textContent;
      el.textContent = scale < 2 ? el.dataset.t.replace(/年$/, "") : el.dataset.t;
      if (scale < 2) { el.style.fontSize = "10px"; const w = el.offsetWidth; if (room.ox * scale >= w + 4) el.style.left = `${room.ox * scale - w - 3}px`; }
    }
    if (room.dutyEl) {
      const st = room.dutyEl.style;
      let f = Math.round(Math.min(15, Math.max(10, scale * 3.2)));
      st.height = `${Math.round(36 * scale)}px`;
      st.left = `${Math.round((room.ox + ROOM_W - 32) * scale)}px`;
      st.top = `${Math.round((room.oy + 14) * scale)}px`;
      // 長い名前は途中で切らない: 字を小さくし（9px まで）、それでも入らなければ2行（縦書きなので2列）にする
      const dn = room.dutyEl.querySelector(".duty-n");
      for (;;) {
        st.fontSize = `${f}px`;
        const cols = dn ? dn.offsetWidth / (f * 1.15) : 1;
        if (cols <= 2.2 || f <= 9) break;
        f--;
      }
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
    // 黒板の右端の日直（縦書き）。タップで名前とグループ名が出て、名前を変えることもできる
    const duty = document.createElement("button");
    duty.className = "duty";
    duty.type = "button";
    duty.setAttribute("aria-label", "今日の日直");
    const dh = document.createElement("span");
    dh.className = "duty-h";
    dh.textContent = "日直";
    const dn = document.createElement("span");
    dn.className = "duty-n";
    dn.textContent = dutyName();
    duty.append(dh, dn);
    duty.addEventListener("click", (e) => { e.stopPropagation(); fireTouch(touchById("duty")); });
    overlay.append(duty);
    room.dutyEl = duty;
    buildTreeLabels();
    const sign = document.createElement("div");
    sign.className = "school-sign" + (data.edition === "jp" ? " jp" : "");
    sign.textContent = data.edition === "jp" ? "日本の棟" : "世界の棟";
    overlay.append(sign);
    const hint = document.createElement("div");
    hint.className = "school-hint";
    hint.textContent = "前の席ほどデビューが古い人。タップで名前、黒板で年表へ";
    hint.style.visibility = "hidden"; // 置き場所を決めてから見せる（ボタンや地図に重なった所に一瞬出ないように）
    overlay.append(hint);
    room.hintEl = hint; room.hintAt = 0;
  }
  // 教室の下の案内の文（指示書 086）: 持ち物・ノート・地図・「黒板を見る」・「？」に重なるときは、
  // それらの上（席の名札や顔にもかからない所）へ上げる。どこにも入らないときは、上の題の札の下へ
  function placeHint() {
    const el = room.hintEl;
    if (!el || !el.isConnected) return;
    const rb = root.getBoundingClientRect();
    const rect = (e) => { const r = e.getBoundingClientRect(); return r.width && r.height ? { l: r.left - rb.left - 3, t: r.top - rb.top - 3, r: r.right - rb.left + 3, b: r.bottom - rb.top + 3 } : null; };
    const shown = (e) => !e.hidden && e.getClientRects().length && getComputedStyle(e).display !== "none";
    const low = [...document.querySelectorAll("#items-open, .mys-note-open, #mini-map, .school-skip, .tap-help")].filter(shown).map(rect).filter(Boolean);
    const top = [...overlay.querySelectorAll(".school-back, .school-sign")].filter(shown).map(rect).filter(Boolean);
    for (const e of root.querySelectorAll(":scope > button, .school-top button, #school-top button")) if (shown(e)) { const q = rect(e); if (q) top.push(q); }
    const inRoom = [...overlay.querySelectorAll(".seat-name, .seat-face:not([hidden]), .row-era, .board-title, .board-name, .teacher-name")].map(rect).filter(Boolean);
    // 吹き出しは、止まったあとの四角でよける（出る動きの間は、高さの1割だけ下にあるので、その分も空ける）
    for (const e of overlay.querySelectorAll(".speech:not([hidden])")) { const q = speechBox(e); if (q.r > q.l) inRoom.push({ l: q.l - 3, t: q.t - 3, r: q.r + 3, b: q.b + 3 + (q.b - q.t) * 0.1 }); }
    const blocks = [...low, ...top, ...inRoom];
    const R0 = room.oy * scale, R1 = (room.oy + roomH()) * scale; // 教室の絵の上と下の端
    const ok = () => { const q = rect(el); return q && !blocks.some((b) => q.l < b.r && b.l < q.r && q.t < b.b && b.t < q.b) && (q.b <= R0 + 6 || q.t >= R1 - 6 || (!el.style.top)); };
    const H = root.clientHeight;
    el.style.visibility = "";
    for (const tight of [false, true]) {
      el.classList.toggle("tight", tight);
      el.style.top = ""; el.style.bottom = "";
      if (ok()) return;
      const h = el.offsetHeight;
      const lowTop = Math.min(H, ...low.map((b) => b.t)), topB = Math.max(0, ...top.map((b) => b.b));
      // 下のボタンの上（教室の絵の下の端より下）→ 上の札の下（教室の絵の上の端より上）
      for (const y of [lowTop - h - 2, lowTop - h - 6, topB + 2, topB + 6]) { el.style.bottom = "auto"; el.style.top = `${Math.round(y)}px`; if (ok()) return; }
    }
    // どこにも入らない間（生徒の吹き出しが上下の空きをふさいでいるときなど）は隠す。吹き出しが消えると、次の見直しでまた出る
    // （前は元の所に戻していたので、地図のボタンや吹き出しに重なることがあった。指示書 108 の確認で見つけた）
    el.style.top = ""; el.style.bottom = "";
    el.style.visibility = "hidden";
  }


  function classroomTap(p) {
    // 置き物・窓・時計・ポスター（登録したもの。指示書 023）は先に
    const t = touchAtPx(p.x * scale, p.y * scale);
    if (t && !t.person && t.id !== "board") return fireTouch(t);
    p = { x: p.x, y: p.y - room.oy };
    // 黒板
    const onTeacher = room.teacher && Math.hypot(p.x - room.teacher.x, p.y - (TEACHER_Y - 14)) < 12;
    if (!onTeacher && p.y < 60 && p.x > room.ox + 30 && p.x < room.ox + ROOM_W - 30) return fireTouch(touchById("board"));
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
    fireTouch(touchById(best.teacher ? "teacher" : `p-${best.s.n.id}`));
  }
  // 名札（写真、名前、デビューの年と1枚、黒板へのボタン）
  function showNameTag(s, teacher) {
    const tag = overlay.querySelector(".name-tag");
    room.picked = s.n.id;
    s.wave = 1;
    const sp = teacher ? { x: room.teacher.x, y: TEACHER_Y + 16 } : seatPos(s.r, s.c);
    tag.hidden = false;
    for (const k of ["width", "maxWidth", "maxHeight", "overflowY", "boxSizing"]) tag.style[k] = ""; // fitNow が広げた分を戻す
    tag.replaceChildren();
    const b = document.createElement("b");
    b.textContent = s.n.name;
    const sm = document.createElement("small");
    const al = (s.n.albums || []).find((a) => a.t);
    sm.textContent = [sinceLabel(s.n), al ? `『${al.t}』` : ""].filter(Boolean).join(" ");
    const go = document.createElement("button");
    go.textContent = "この人を中心に黒板を見る";
    // 名札が指の下に開いたとき、指を離した「クリック」で黒板へ飛ばない（開いてすぐの押しは受けない）
    const openedAt = performance.now();
    go.addEventListener("click", (e) => { e.stopPropagation(); if (performance.now() - openedAt < 450) return; finishToBoard(s.n.id); });
    if (s.face) {
      // 名札には写真をそのまま（ドットにしない）
      const { tile, cols } = faces, f = s.face;
      const ph = document.createElement("div");
      ph.className = "tag-face";
      ph.style.backgroundImage = `url(${sheetUrl(f.sheet)})`;
      ph.style.backgroundPosition = `-${(f.i % cols) * tile}px -${Math.floor(f.i / cols) * tile}px`;
      tag.append(ph);
    }
    tag.append(b, sm);
    const oq = ownQuoteBlock(s.n.id); // その人自身の言葉があれば（指示書 039）
    if (oq) tag.append(oq);
    tag.append(go);
    // その人の1曲（指示書 114。曲の選び方とプレーヤーは docs/roomplayer.js。曲のない人には出ない）
    const PB = window.PlaylistButton;
    if (PB && PB.player) PB.player().then((P) => P && P.tagButton(tag, go, s.n, room.id, openedAt, () => {
      fitInside(tag);
      // かけたら名札は閉じる（席の音符が見えるように。名札の「×」がプレーヤーの下に入らないように）
      const b = tag.querySelector(".tag-listen");
      if (b) b.addEventListener("click", () => { if (performance.now() - openedAt < 450) return; tag.hidden = true; room.picked = null; });
    }));
    TC().closeX(tag, () => { tag.hidden = true; room.picked = null; }); // 右上の「×」（指示書 054）
    const half = 120;
    tag.style.left = `${Math.max(half, Math.min(root.clientWidth - half, sp.x * scale))}px`;
    // 先生の名札は先生の下に出す（上に出すと先生を覆い、指を離した所が名札のボタンになるため）
    tag.classList.toggle("below", !!teacher);
    tag.style.top = `${(teacher ? TEACHER_Y + 2 + room.oy : sp.y + room.oy - 21) * scale}px`;
    fitInside(tag);
  }
  // 名札とメニューが画面からはみ出さないように寄せる（言葉が入って大きくなったとき。指示書 039）。
  // 寄せた先が指の下になることがあるので、開いてすぐの押しは受けない。顔の写真が読み込まれて大きくなったら、もう一度寄せる
  function fitInside(el) {
    el.style.pointerEvents = "none";
    clearTimeout(el._pe);
    el._pe = setTimeout(() => { el.style.pointerEvents = ""; }, 450);
    fitNow(el);
    requestAnimationFrame(() => fitNow(el));
    setTimeout(() => fitNow(el), 300);
  }
  function fitNow(el) {
    if (el.hidden) return;
    // 見えている画面（ビューポート）の中に収める
    let W = window.innerWidth, H = window.innerHeight;
    const dk = document.querySelector("#rp-dock, .dk.mini"); // 曲のプレーヤー（PC は右上、スマホの縦は下。小さくしたプレーヤーも: 指示書 122）の下に入れない
    if (dk) { const d = dk.getBoundingClientRect(); if (dk.classList.contains("tall")) H = d.top; else W = d.left; }
    let r = el.getBoundingClientRect();
    // その人の言葉などで縦に長く、入りきらないときは、幅を広げる（それでも入らなければ、中をスクロール）。
    // プレーヤーがないときも同じ（画面の端の人は札が細くなり、いちばん長い言葉で画面の下に切れていた。指示書 117）
    if (r.height > H - 8 && !el.style.width) {
      el.style.width = `${Math.min(W - 16, 320)}px`; el.style.maxWidth = "none";
      if (el.offsetHeight > H - 8) { el.style.maxHeight = `${Math.round(H - 8)}px`; el.style.overflowY = "auto"; el.style.boxSizing = "border-box"; }
      r = el.getBoundingClientRect();
    }
    const left = r.left, top = r.top;
    let dx = 0, dy = 0;
    if (left < 4) dx = 4 - left; else if (left + r.width > W - 4) dx = W - 4 - (left + r.width);
    if (top < 4) dy = 4 - top; else if (top + r.height > H - 4) dy = H - 4 - (top + r.height);
    if (dx) el.style.left = `${parseFloat(el.style.left) + dx}px`;
    if (dy) el.style.top = `${parseFloat(el.style.top) + dy}px`;
  }

  function finishToBoard(centerId) {
    if (room.phase === "zoom") return;
    room.phase = "zoom";
    room.t = 0;
    room.centerId = centerId;
    // 黒板に寄っていく（押した輪は残し、目印と札は消す。指示書 023）
    overlay.replaceChildren(...overlay.querySelectorAll(":scope > .touch-layer"));
    for (const el of overlay.querySelectorAll(".tap-mark, .tap-tag, .tap-say")) el.remove();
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
    if (room.hintEl && performance.now() - (room.hintAt || 0) > 250) { room.hintAt = performance.now(); placeHint(); } // 下の案内の文を、ボタンに重ならない所へ（指示書 086）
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
    for (const s of room.students) {
      if (s.wave) s.wave = Math.max(0, s.wave - dt);
      if (s.hand) s.hand = Math.max(0, s.hand - dt);
      // 振り向くときは、横を向いたコマをはさむ
      if (s.shown === undefined) s.shown = s.dir;
      if (s.dir !== s.shown && !(s.sideT > 0)) s.sideT = 0.18;
      if (s.sideT > 0) { s.sideT -= dt; if (s.sideT <= 0) { s.sideT = 0; s.shown = s.dir; } }
    }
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
  // 本当に重要な人の順（docs/app.js の年表で、引いて見たときに残す順と同じ計算。ハートは入れない）
  const impCache = new WeakMap();
  function importanceOf(id) {
    let M = impCache.get(data);
    if (!M) {
      const infl = new Map();
      for (const e of data.edges || []) if (e.type === "influence") infl.set(e.s, (infl.get(e.s) || 0) + 1);
      const jp = data.edition === "jp", base = new Map();
      for (const n of data.nodes) {
        const f = 1 + Math.log2(1 + (infl.get(n.id) || 0));
        base.set(n.id, jp ? Math.sqrt(n.pop || 5) * f * Math.pow(n.deg || 1, 0.7) : (n.pop || 5) * f * Math.log2(2 + (n.deg || 0)));
      }
      M = new Map();
      const B = byId();
      for (const n of data.nodes) {
        let v = base.get(n.id);
        if (n.canon) v = jp ? (v + 50) * 6 : v * 1.5;
        if (n.aa) v *= 2.5;
        if (n.human) for (const gid of rel(n.id).groups) { const gn = B.get(gid); if (gn && !gn.human && base.get(gid) >= v * 0.6) { v *= 0.3; break; } }
        M.set(n.id, v);
      }
      impCache.set(data, M);
    }
    return M.get(id) || 0;
  }
  // 樹形図に出す人を選ぶ（指示書 007）。左は影響を受けた人、右は影響を与えた人。
  // 同じ教室の人を先にし、その中で、左は真ん中の人より古い人、右は新しい人を先に、重要度の高い順。
  // 影響の線（実線）を先にし、メンバーと似ている人（点線）で補う。同じ教室に足りなければほかの教室の人。PC（横長）は左右3人ずつ、スマホは2人ずつ
  const treeMax = () => (COLS >= 5 ? 3 : 2);
  function makeTree(n) {
    const B = byId(), a = rel(n.id), used = new Set([n.id]), max = treeMax();
    const inRoom = (m) => (m.rooms || []).includes(room.id) ? 1 : 0;
    const t0 = n.since || n.year || 0;
    const age = (side, m) => (side === "L" ? ((m.since || 9999) < t0 ? 1 : 0) : ((m.since || 0) > t0 ? 1 : 0));
    // 候補: 影響の線（実線）と、メンバー・似ている人（点線）。同じ教室 → 実線 → 年の順 → 重要度
    const cands = (side) => {
      const out = new Map();
      const add = (ids, kind) => { for (const id of ids) if (B.has(id) && !out.has(id)) out.set(id, kind); };
      add(side === "L" ? a.from : a.to, "influence");
      if (side === "L") { add([...a.members, ...a.groups], "member"); add(a.similar, "similar"); }
      else { add(a.similar, "similar"); add([...a.members, ...a.groups], "member"); }
      return [...out].map(([id, kind]) => ({ id, kind, n: B.get(id) }))
        .sort((p, q) => inRoom(q.n) - inRoom(p.n) || (p.kind === "influence" ? 0 : 1) - (q.kind === "influence" ? 0 : 1) || age(side, q.n) - age(side, p.n) || importanceOf(q.id) - importanceOf(p.id));
    };
    const take = (side, out) => { for (const c of cands(side)) { if (out.length >= max) break; if (used.has(c.id)) continue; used.add(c.id); out.push({ id: c.id, n: c.n, kind: c.kind, side }); } };
    const L = [], Rt = [];
    take("L", L);
    take("R", Rt);
    const items = [...L.map((it, i) => ({ ...it, row: i })), ...Rt.map((it, i) => ({ ...it, row: i }))];
    items.sort((p, q) => p.row - q.row || (p.side === "L" ? -1 : 1));
    return { center: n, items, e: 0, total: NAME_S + items.length * (LINE_S + NAME_S), doneT: 0 };
  }
  // 黒板の中の場所（ドット）。右端は日直の分をあける。真ん中の人を上に、その下の左の列に影響を受けた人、右の列に影響を与えた人
  // 縦長で曲をかけている小さな画面（1ドット1倍。指示書 111）では、名前が黒板からあふれないよう、もう少し小さくまで
  const boardFont = () => Math.round(COLS >= 5 ? Math.max(12, Math.min(18, scale * 4.2)) : Math.max(scale < 1.5 ? 8 : 10, Math.min(16, scale * 3.6)));
  function boardGeom() {
    const L = room.ox + 33, Rr = room.ox + ROOM_W - 33 - (room.dutyW || 0), W = Rr - L;
    return { L, Rr, W, cx: L + W / 2, f: boardFont() };
  }
  // 名前の場所（x は真ん中、y は上の端）。高さは書き終えたときの大きさで決める（書いている途中で動かない）
  function layoutTree(G) {
    const tr = room.tree;
    const hc = tr.hc || 5;
    tr.y0 = 15 + hc + 0.8; // 幹の始まり
    const nr = 1 + Math.max(0, ...tr.items.map((it) => it.row));
    const rowH = [...Array(nr).keys()].map((r) => Math.max(0, ...tr.items.filter((it) => it.row === r).map((it) => it.h || 5)));
    const gap = COLS >= 5 ? 2.4 : 1.6, ys = [tr.y0 + 2.2];
    for (let r = 1; r < nr; r++) ys.push(ys[r - 1] + rowH[r - 1] + gap);
    for (const it of tr.items) {
      it.x = it.side === "L" ? G.L + G.W * 0.23 : G.L + G.W * 0.77;
      it.y = ys[it.row];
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
      a.el.classList.toggle("tight", scale < 1.5); // 小さな黒板では折り返さず、入らない分は「…」（指示書 111）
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
    if (T.mode === "attn") {
      // 振り向いて黒板を指し、黒板に注目するように言う。言い終わったら書き始める
      T.dir = "down";
      T.arm = "up";
      if (!T.attnSaid && T.t > 0.4) {
        const line = room.attnN <= 1 ? ATTN_LINES[0] : pick(ATTN_LINES);
        if (say(T, line, 3.0)) {
          T.attnSaid = true;
          room.attnLine = line;
          if (room.attnN <= 3) room.glowUntil = room.clock + 3.4;
        }
      }
      if (T.t > 3.6) { T.mode = "write"; T.t = 0; T.arm = null; }
      return;
    }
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
      // ふきだしが2つともふさがっていたら、振り向いている間に言い直す（最初の「号令！」を落とさない）
      if (line && !say(T, line, 3.0)) T.spoke = false;
      else {
        if (line && room.firstTurn) room.firstTurn = false;
        // 先生が話すと、だれか1人が手を上げる
        const q = room.students[Math.floor(Math.random() * room.students.length)];
        if (q) q.hand = 1.8;
      }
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
    const cal = C ? datedAlbums(C) : [];
    if (cal.length) { const al = pick(cal); out.push([`${talkName(C)}の『${albumTitle(al.t)}』、聴いたことある？`, `もちろん。${al.y}年のだよね`, "album"]); }
    if (n.since && n.since_by === "release") out.push([`${talkName(n)}って、最初のレコードは何年？`, `${n.since}年だよ`, "year"]);
    else if (n.since && n.since_by === "formed") out.push([`${talkName(n)}って、何年に結成したの？`, `${n.since}年だよ`, "year"]);
    else if (n.since && (n.since_by === "active" || n.since_by === "guess")) out.push([`${talkName(n)}って、何年から活動してるの？`, `${n.since}年${n.since_by === "guess" ? "ごろ" : ""}からだよ`, "year"]);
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
    if (n.since) lines.push([sinceSay(n), "year"]);
    const a = rel(n.id), Bm = byId();
    const fr = a.from.filter((id) => Bm.has(id)), to = a.to.filter((id) => Bm.has(id));
    if (fr.length) lines.push([`${talkName(Bm.get(pick(fr)))}に影響を受けたんだ`, "from"]);
    if (to.length) lines.push([`${talkName(Bm.get(pick(to)))}は、うちらの影響を受けてるらしい`, "to"]);
    lines.push([pick(SINGLE_SCHOOL), "school"]);
    return lines;
  }
  // 黒板に注目させる一言（指示書 068）。先生の名前で話すが、本人の発言や口ぐせに見える言い方はしない
  const ATTN_LINES = ["さあ、黒板に注目！", "みんな、黒板を見て。ここに歴史が全部つながっているよ", "黒板を押すと、近くで見られるよ",
    "授業は黒板から。前を見て", "黒板の線をたどると、だれがだれに影響を与えたか分かるよ"];
  function attnCount(roomId) {
    let m = {};
    try { m = JSON.parse(localStorage.getItem("school.attn") || "{}") || {}; } catch (_) { m = {}; }
    const n = (m[roomId] || 0) + 1;
    m[roomId] = n;
    try { localStorage.setItem("school.attn", JSON.stringify(m)); } catch (_) { /* 残せなくても動く */ }
    return n;
  }
  function teacherLine() {
    const rn = data.rooms.find((r) => r.id === room.id).name;
    const duty = dutyName();
    if (room.firstTurn) { const t = `日直の${duty}、号令！`; if (fresh(t)) return t; room.firstTurn = false; }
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
    let gone = false;
    for (const sl of room.slots || []) if (!sl.el.hidden && now > sl.until) { sl.el.hidden = true; sl.who = null; gone = true; }
    if (gone) markRoomTalking();
    if (room.phase === "zoom") return;
    if (room.pending && now >= room.pending.at) {
      const p = room.pending;
      room.pending = null;
      // 返事のふきだしが顔や名札にかかって出せないときは、少し待ってもう一度（2回まで。指示書 086）
      if (!say(p.who, p.text, 2.6, true) && (p.retry || 0) < 2) room.pending = { ...p, at: now + 0.4, retry: (p.retry || 0) + 1 };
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
    let failed = 0; // 吹き出しを出せなかった回数（顔や名札にかかって）。2回出せなければ、少しあとでまた
    for (let tries = 0; tries < 8 && failed < 2; tries++) {
      if (kind === "pair") {
        const [A, B] = pairOf(pool);
        if (!B) continue;
        const cand = pairLines(A, B).filter(([x, y]) => fresh(x, y));
        if (!cand.length) continue;
        const [x, y, ty] = choose(cand, (c) => !seen(c[0]) && !seen(c[1]), (c) => c[2]);
        if (!say(A, x, 3.0)) { failed++; continue; } // 顔や名札にかかって出せない人のときは、別の2人にする（指示書 086）
        room.types.set(ty, (room.types.get(ty) || 0) + 1);
        room.pending = { who: B, text: y, at: now + 1.3 };
        room.talkT = 3.6 + Math.random() * 1.2;
        return;
      }
      const A = pick(pool);
      const cand = studentLine(A).filter(([t]) => fresh(t));
      if (!cand.length) continue;
      const [t, ty] = choose(cand, (c) => !seen(c[0]), (c) => c[1]);
      if (!say(A, t, 2.6)) { failed++; continue; }
      room.types.set(ty, (room.types.get(ty) || 0) + 1);
      room.talkT = 2.4 + Math.random();
      return;
    }
    room.talkT = 0.4;
  }
  function say(who, text, sec, reply = false) {
    if (!room.slots) return false;
    const sl = room.slots.find((q) => q.el.hidden);
    if (!sl) return false;
    const isT = who === room.teacher;
    // 先生のふきだしは黒板の下（黒板の名前を隠さないように）、生徒は頭の上
    const p = isT ? { x: room.teacher.x, y: 53 } : (() => { const q = seatPos(who.r, who.c); return { x: q.x, y: q.y - 22 }; })();
    sl.el.textContent = text;
    sl.el.style.width = "";
    sl.el.hidden = false;
    sl.el.classList.toggle("teacher", isT);
    sl.el.classList.remove("wall", "away");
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
    // 先生と生徒のふきだしが名札や顔にかかるときは、左右へずらす（指示書 083。生徒は 086）
    {
      const rb = root.getBoundingClientRect(), W = root.clientWidth;
      const blocks = [...overlay.querySelectorAll(".seat-name, .seat-face:not([hidden]), .board-name, .board-title, .name-tag:not([hidden]), .speech:not([hidden]), .seat-note:not([hidden])")].filter((e) => e !== sl.el)
        .map((e) => e.getBoundingClientRect()).filter((r) => r.width).map((r) => ({ l: r.left - rb.left - 2, t: r.top - rb.top - 2, r: r.right - rb.left + 2, b: r.bottom - rb.top + 2 }));
      const dk = document.querySelector("#rp-dock, .dk.mini"); // 曲のプレーヤー（指示書 110。小さくしたのも: 122）にもかけない
      if (dk) { const r = dk.getBoundingClientRect(); blocks.push({ l: r.left - rb.left - 4, t: r.top - rb.top - 4, r: r.right - rb.left + 4, b: r.bottom - rb.top + 4 }); }
      // 教室のすぐ上と下のボタンの行にもかけない（曲をかけている間はボタンを詰めるので特に近い。指示書 111）
      for (const e of document.querySelectorAll("#school > button, #school .school-top button, #school .school-back, #school .school-skip, #school .school-sign, #school-overlay > .tap-help, #items-open, .mys-note-open, #mini-map")) {
        if (e.hidden || !e.getClientRects().length) continue;
        const r = e.getBoundingClientRect(); blocks.push({ l: r.left - rb.left - 2, t: r.top - rb.top - 2, r: r.right - rb.left + 2, b: r.bottom - rb.top + 2 });
      }
      // 先生は前を歩くので、先生の名札と顔は、通る横一列の帯ごとよける（指示書 086）
      const ob = overlay.getBoundingClientRect();
      if (!isT && room.teacher) for (const e of [room.teacher.nameEl, room.teacher.faceEl]) {
        if (!e) continue;
        const t = parseFloat(e.style.top) + ob.top - rb.top, h = e.offsetHeight || parseFloat(e.style.height) || 0;
        if (h > 0 && t === t) blocks.push({ l: -9999, t: t - 2, r: 9999, b: t + h + 2 });
      }
      // まだ写真が読めていない席の顔も、あとで出るので、その場所をよける
      for (const e of overlay.querySelectorAll(".seat-face[hidden]")) {
        const l = parseFloat(e.style.left), t = parseFloat(e.style.top), w = parseFloat(e.style.width);
        if (w > 0) blocks.push({ l: ob.left - rb.left + l - 2, t: ob.top - rb.top + t - 2, r: ob.left - rb.left + l + w + 2, b: ob.top - rb.top + t + w + 2 });
      }
      // 右や左の端へずらしても細長く折り返さないよう、幅は真ん中に出したときのままにする
      { const lx = sl.el.style.left; sl.el.style.left = "0px"; const w = Math.min(sl.el.offsetWidth, W - 8); sl.el.style.left = lx; sl.el.style.width = `${w}px`; }
      // 大きさは1回だけ測り、置く場所の候補はずらした分を足して調べる（候補ごとに測り直すと、そのたびに画面の計算が走って重い。指示書 086）
      const x0 = parseFloat(sl.el.style.left), y0 = parseFloat(sl.el.style.top), b0 = speechBox(sl.el);
      const freeAt = (dx, dy) => { const q0 = { l: b0.l + dx, t: b0.t + dy, r: b0.r + dx, b: b0.b + dy }; return q0.l >= 2 && q0.r <= W - 2 && q0.t >= 0 && !blocks.some((q) => q0.l < q.r && q.l < q0.r && q0.t < q.b && q.t < q0.b); };
      if (!freeAt(0, 0)) {
        const xs = [0];
        for (let d = 12; d < W; d += 12) xs.push(d, -d);
        // 黒板の下の左右 → それでもなければ、少し上（黒板の下の端の上）へ
        let ok = false;
        for (let dy = 0; dy >= -96 && !ok; dy -= 12) {
          const dx = xs.find((x) => freeAt(x, dy));
          if (dx !== undefined) { ok = true; sl.el.style.left = `${Math.round(x0 + dx)}px`; sl.el.style.top = `${Math.round(y0 + dy)}px`; }
        }
        // 生徒の頭の上のどこにも空きがないとき（スマホの縦の画面など）は、教室の絵の上か下の空いた所に、名前を付けて出す。
        // 話している人の名札が光る（職員室 083 と同じ）
        if (!ok && !isT) ok = sayAway(sl, who, text, blocks, W);
        // どこに出しても顔や名札にかかるときは、今は話さない（少しあとで別の言葉を話す）
        if (!ok) { sl.el.hidden = true; sl.who = null; sl.el.classList.remove("teacher"); sl.el.style.width = ""; return false; }
      }
    }
    touch.syncAt = 0; // 押せる印を、すぐ吹き出しをよけた所へ置き直す
    if (room.hintEl) { room.hintAt = performance.now(); placeHint(); } // 下の案内の文も、次の見直し（0.25秒ごと）を待たずによける
    room.said.set(text, seen(text) + 1);
    room.log.push({ t: +room.clock.toFixed(2), who: isT ? "teacher" : who.n.id, text, reply });
    return true;
  }

  function sayAway(sl, who, text, blocks, W) {
    const rb = root.getBoundingClientRect();
    const rect = (e) => { const r = e.getBoundingClientRect(); return r.width && r.height ? { l: r.left - rb.left - 2, t: r.top - rb.top - 2, r: r.right - rb.left + 2, b: r.bottom - rb.top + 2 } : null; };
    const shown = (e) => !e.hidden && e.getClientRects().length && getComputedStyle(e).display !== "none";
    const more = [...document.querySelectorAll("#items-open, .mys-note-open, #mini-map, .school-skip, .tap-help, #rp-dock, .dk.mini"), ...overlay.querySelectorAll(".school-back, .school-sign, .school-hint"),
      ...root.querySelectorAll(":scope > button, .school-top button, #school-top button")].filter(shown).map(rect).filter(Boolean);
    const all = blocks.concat(more);
    sl.el.textContent = "";
    const nm = document.createElement("b");
    nm.className = "speech-who";
    nm.textContent = `${who.n.ja || who.n.name}: `;
    sl.el.append(nm, document.createTextNode(text));
    sl.el.classList.add("wall", "away");
    sl.el.style.width = ""; sl.el.style.left = `${Math.round(W / 2)}px`; sl.el.style.top = "0px";
    { const w = Math.min(sl.el.offsetWidth, W - 8); sl.el.style.width = `${w}px`; }
    const b0 = speechBox(sl.el), h = b0.b - b0.t;
    const R0 = room.oy * scale, R1 = (room.oy + roomH()) * scale, H = root.clientHeight;
    // 教室の絵の上と下の空き → それでもなければ、顔・名札・黒板の名前にかからない所（黒板の空いた所など）のうち、話す人に近い所
    const near = (seatPos(who.r, who.c).y + room.oy) * scale;
    const tops = [];
    for (let y = R0 - 4 - h; y >= 0; y -= 8) tops.push(y);
    for (let y = R1 + 4; y + h <= H; y += 8) tops.push(y);
    const inside = [];
    for (let y = Math.max(0, R0); y + h <= Math.min(H, R1); y += 12) inside.push(y);
    const dist = (p, q) => Math.abs(p + h / 2 - near) - Math.abs(q + h / 2 - near);
    inside.sort(dist);
    tops.push(...inside);
    // 曲をかけている間（指示書 111）は、絵の上や下の空きより、話している人に近い所を先に
    if (document.body.classList.contains("rp-dock") || document.body.classList.contains("dk-away")) tops.sort(dist);
    const xs = [0];
    for (let d = 12; d < W; d += 12) xs.push(d, -d);
    for (const ty of tops) {
      // その高さに重なる物だけを先に選んでから、左右を調べる（軽くするため）
      const row = all.filter((q) => ty < q.b && q.t < ty + h);
      const dy = ty - b0.t, dx = xs.find((x) => { const l = b0.l + x, r = b0.r + x; return l >= 2 && r <= W - 2 && !row.some((q) => l < q.r && q.l < r); });
      if (dx !== undefined) { sl.el.style.left = `${Math.round(W / 2 + dx)}px`; sl.el.style.top = `${Math.round(dy)}px`; markRoomTalking(); return true; }
    }
    sl.el.classList.remove("wall", "away");
    return false;
  }
  // 教室の絵の外に出した吹き出しの、話している人の名札を光らせる
  function markRoomTalking() {
    const on = new Set((room.slots || []).filter((x) => !x.el.hidden && x.who && x.el.classList.contains("wall")).map((x) => room.students.indexOf(x.who)));
    for (const e of overlay.querySelectorAll(".seat-name[data-k]")) e.classList.toggle("talking", on.has(+e.dataset.k));
  }

  // ---- 日直（指示書 021）。実在のバンドやグループのメンバーから、教室ごとに1日（日本時間）1人。
  // 3日に1日ほどは、その教室のジャンルのあるあるを名前にした日直（実在の人ではない）。
  // 自分で変えた名前だけを、この端末に残す（localStorage）。どこにも送らない
  const DUTY_KEY = "school.duty";
  // 前の作り名（指示書 006）。端末に残っていたら、自分で変えた名前とは見なさず消す
  const OLD_DUTY_NAMES = [
    "コードエフ・ムリ", "カポ・ドコイッタ", "アンプ・ツケワスレ", "チューニング・マダ", "ゲンキレ・マシタ", "ピック・ナクシタ",
    "ドラム・タタキスギ", "ネオキ・デ・ロック", "シールド・ミジカスギ", "メトロノーム・ムシ", "ハモリ・ハズレ", "フルテン・ダイスキ",
    "スタジオ・チコク", "ソロ・ナガスギ", "ベース・キコエナイ", "カウント・ワスレタ", "リフ・オモイダセナイ", "テンポ・ハシリギミ",
    "ストラップ・ユルユル", "セットリスト・マダ", "ハウリング・オコシタ", "オンプ・ヨメナイ", "イントロ・ナガイ",
  ];
  // ジャンルのあるある（音楽の決まりごとや、よくある光景だけ。人や国、見た目などはからかわない）
  const SATIRE = {
    rock: ["ソロ・ナガスギ", "アンコール・マエテイ", "シールド・ミジカスギ", "フルテン・ダイスキ", "ハウリング・オコシタ", "リフ・オモイダセナイ", "ドラム・タタキスギ", "ベース・キコエナイ", "ジャンプ・シスギ", "ピック・ナゲスギ"],
    blues: ["ケサモ・フラレタ", "コード・ミッツダケ", "ジュウニ・ショウセツ", "ハーモニカ・ナクシタ", "チョーキング・ナガイ", "ヨアケ・マデブルース", "ナミダ・ギター", "イツモ・アメフリ"],
    jazz: ["テーマ・ドコイッタ", "アドリブ・オワラン", "ハクシュ・ソロゴト", "スタンダード・マタカ", "ジャム・アサマデ", "コード・ムズスギ", "ブラシ・サッササ", "ソロ・マワリスギ"],
    soul: ["ベイビー・イイスギ", "フェイク・モリスギ", "コブシ・マワシスギ", "テビョウシ・ズット", "ホーン・ニギヤカ", "ベース・ハネスギ", "シャウト・ナガイ", "ダンス・トマラン"],
    hiphop: ["ジマン・バッカリ", "フィーチャ・オオスギ", "スクラッチ・シスギ", "サンプル・ワカルカ", "フロウ・ハヤスギ", "ベース・ズンズン", "マイク・ハナサナイ", "ライム・フミスギ"],
    pop: ["サビ・サンカイメ", "テンチョウ・マタカ", "ミミ・ハナレナイ", "リミックス・オオスギ", "コーラス・カサネスギ", "ラブソング・マタカ", "ケロケロ・ボイス", "ダンス・オボエテネ"],
    electronic: ["ドロップ・マダカ", "ズット・ヨツウチ", "ノブ・マワシスギ", "ビルドアップ・ナガイ", "ベース・ユラシスギ", "シンセ・ナラベスギ", "ループ・オワラン", "ハイハット・キザミ"],
    folk: ["カポ・ツケッパナシ", "ハナシ・ナガイネ", "カポ・ドコイッタ", "ハーモニカ・クビカケ", "タビ・ツヅケスギ", "ギター・イッポンダケ", "ウタゴエ・ミンナデ", "ヨンバンマデ・アル"],
    reggae: ["ウラウチ・ダケ", "テンポ・ユルスギ", "エコー・カケスギ", "ベース・ヒクスギ", "ダブ・ナガスギ", "スカンク・ズット", "オフビート・イノチ", "リバーブ・フカスギ"],
    classical: ["ガクショウ・ナガイ", "ハクシュ・マダダメ", "リピート・マタカ", "フェルマータ・ナガイ", "タクト・オトシタ", "チューニング・マダ", "カデンツァ・オワラン", "ページ・メクリワスレ"],
  };
  // 日本の学校だけに足す、日本の音楽のあるある
  const SATIRE_JP = ["タイトル・ナガスギ", "ギター・ソロトバス", "サビ・イキナリ", "テンチョウ・オオスギ", "オチサビ・ナガイ", "カラオケ・ムズスギ", "タイアップ・マタカ", "サイゴ・ハンオンアゲ"];
  const DUTY_MAX = 10;
  const DUTY_CANDS = 30; // 教室ごとの候補の人数
  const clip = (t) => Array.from(String(t || "").trim()).slice(0, DUTY_MAX).join("");
  const store = {
    get() { try { return window.localStorage.getItem(DUTY_KEY); } catch (_) { return null; } },
    set(v) { try { window.localStorage.setItem(DUTY_KEY, v); } catch (_) { /* 保存できなくても動く */ } },
    del() { try { window.localStorage.removeItem(DUTY_KEY); } catch (_) { /* ignore */ } },
  };
  // 足りない教室の分（docs/data/duty.json。名前・グループ名・出典）
  let dutyExtra = null;
  try {
    fetch("data/duty.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      dutyExtra = j && Array.isArray(j.members) ? j.members : [];
      dutyCandCache.clear();
      refreshDuty();
    }).catch(() => { dutyExtra = []; });
  } catch (_) { dutyExtra = []; }
  // 日本時間の今日（"2026-12-24"）と、その日の通し番号
  let dutyDayOverride = null; // 確認用
  const todayJST = () => dutyDayOverride || new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const dayNo = (key) => { const [y, m, d] = key.split("-").map(Number); return Math.floor(Date.UTC(y, m - 1, d) / 86400000); };
  const dayKey = (no) => new Date(no * 86400000).toISOString().slice(0, 10);
  // バンドとメンバーの線（graph.json の member。人のほうだけを使う）。日本の学校では、メンバーは世界のデータから探す
  const memberCache = new WeakMap();
  function memberMap() {
    const full = data.full || data;
    let M = memberCache.get(full);
    if (!M) {
      const FB = new Map(full.nodes.map((n) => [n.id, n]));
      const bands = new Map();
      for (const e of full.edges || []) {
        if (e.type !== "member") continue;
        const a = FB.get(e.s), b = FB.get(e.t);
        if (!a || !b) continue;
        for (const [band, p] of [[a, b], [b, a]]) {
          if (band.human || !p.human) continue;
          if (!bands.has(band.id)) bands.set(band.id, []);
          if (!bands.get(band.id).includes(p)) bands.get(band.id).push(p);
        }
      }
      M = { bands, FB };
      memberCache.set(full, M);
    }
    return M;
  }
  const jname = (n) => n.ja || n.name;
  const dutyCandCache = new Map();
  // その教室の日直の候補: その教室が本籍（最初の教室）のバンドを重要な順に並べ、そのメンバーを30人まで
  function dutyCands(roomId, borrow = true) {
    const key = `${data.edition}|${roomId}|${borrow}|${dutyExtra ? dutyExtra.length : -1}`;
    if (dutyCandCache.has(key)) return dutyCandCache.get(key);
    const { bands } = memberMap();
    const B = byId();
    const out = [], seen = new Set();
    // 黒板の縦書きで読めない右から左の文字（ヘブライ文字・アラビア文字）だけの名前は使わない
    const push = (x) => { if (!x.name || seen.has(x.name) || /[\u0590-\u08ff]/.test(x.name)) return; seen.add(x.name); out.push(x); };
    // その教室が本籍（最初の教室）のバンドだけ。2番目の教室まで広げると、クラシックの教室にロックのレインボー、
    // 日本のソウル・ファンクの教室にポップの嵐が入るなど、ジャンルの合わない人が日直になったため
    const list = data.nodes.filter((n) => !n.human && bands.has(n.id) && (n.rooms || [])[0] === roomId)
      .sort((p, q) => importanceOf(q.id) - importanceOf(p.id));
    for (const band of list) {
      for (const p of bands.get(band.id)) {
        if (out.length >= DUTY_CANDS) break;
        push({ name: jname(p), group: jname(band), bandRoom: (band.rooms || [])[0], id: B.has(p.id) ? p.id : null, room: B.has(p.id) ? (B.get(p.id).rooms || [])[0] : null });
      }
      if (out.length >= DUTY_CANDS) break;
    }
    for (const x of dutyExtra || []) {
      if (x.room === roomId && x.edition === data.edition) push({ name: x.ja || x.name, group: x.group_ja || x.group, id: null, room: null, extra: true });
    }
    // どうしても足りない日本の教室は、日本のロックとポップのメンバーから借りる
    if (borrow && out.length < 8 && data.edition === "jp" && roomId !== "rock" && roomId !== "pop") {
      for (const r of ["rock", "pop"]) for (const x of dutyCands(r, false)) if (out.length < 8) push({ ...x, borrowed: true });
    }
    dutyCandCache.set(key, out);
    return out;
  }
  function satireList(roomId) {
    return [...(SATIRE[roomId] || SATIRE.rock), ...(data.edition === "jp" ? SATIRE_JP : [])];
  }
  // その教室の、その日の日直。日付と教室で決まり、同じ日に何度入っても同じ人
  function dutyOn(roomId, key = todayJST()) {
    const day = dayNo(key);
    const ids = data.rooms.map((r) => r.id);
    const ri = Math.max(0, ids.indexOf(roomId));
    const cands = dutyCands(roomId);
    const ed = data.edition;
    // 3日に1日は、あるあるの名前（教室ごとにずらすので、全部の教室が同じ日にそろうことはない）
    const isSat = (d) => (d + ri) % 3 === 0 || !cands.length;
    const L = satireList(roomId);
    // 前の日（あるあるの名前は3日前）と同じにならないよう、同じなら1つずらす
    const satIdx = (d, depth) => {
      let i = hash(`${dayKey(d)}|${roomId}|${ed}|s`) % L.length;
      if (depth > 0 && L.length > 1 && i === satIdx(d - 3, depth - 1)) i = (i + 1) % L.length;
      return i;
    };
    const perIdx = (d, depth) => {
      let i = hash(`${dayKey(d)}|${roomId}|${ed}`) % cands.length;
      if (depth > 0 && cands.length > 1 && !isSat(d - 1) && i === perIdx(d - 1, depth - 1)) i = (i + 1) % cands.length;
      return i;
    };
    if (isSat(day)) return { name: L[satIdx(day, 6)], satire: true };
    return { ...cands[perIdx(day, 6)], satire: false };
  }
  // 自分で変えた名前（前の作り名や、あるあるの名前が残っていたら消す）
  function customDuty() {
    const v = clip(store.get());
    if (!v) return null;
    const auto = new Set([...OLD_DUTY_NAMES, ...Object.values(SATIRE).flat(), ...SATIRE_JP]);
    if (auto.has(v)) { store.del(); return null; }
    return v;
  }
  function dutyName(roomId = room.id) {
    return customDuty() || dutyOn(roomId).name;
  }
  // 黒板の右端の日直の字を今の名前にする（長い名前は字を小さくし、それでも入らなければ2行に）
  function refreshDuty() {
    const dn = room && room.dutyEl && room.dutyEl.querySelector(".duty-n");
    if (!dn || scene !== "classroom") return;
    dn.textContent = dutyName();
    placeSeatNames();
  }
  function setDuty(v) {
    const t = clip(v);
    if (!t) return;
    store.set(t);
    refreshDuty();
  }
  function closeDutyBoxes() { for (const b of overlay.querySelectorAll(".duty-edit, .duty-info")) b.remove(); }
  // 日直を押したとき: 名前とグループ名（あるあるの日は「本日の日直（このクラスのあるある）」）
  function openDutyInfo() {
    if (overlay.querySelector(".duty-info, .duty-edit")) return closeDutyBoxes();
    const box = document.createElement("div");
    box.className = "duty-info";
    box.setAttribute("role", "dialog");
    const own = customDuty();
    const d = dutyOn(room.id);
    const name = document.createElement("b");
    name.className = "duty-info-name";
    name.textContent = own || d.name;
    const sub = document.createElement("small");
    sub.className = "duty-info-sub";
    sub.textContent = own ? "自分で決めた日直の名前" : d.satire ? "本日の日直（このクラスのあるある）" : `（${d.group}）`;
    box.append(name, sub);
    const row = document.createElement("div");
    row.className = "duty-buttons";
    const mkb = (label, cls, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = label; b.addEventListener("click", (e) => { e.stopPropagation(); fn(); }); row.append(b); return b; };
    if (!own && !d.satire && d.id && handlers.board) mkb("黒板で見る", "duty-board", () => { closeDutyBoxes(); handlers.board(d.room || room.id, d.id); });
    mkb("名前を変える", "duty-change", () => { closeDutyBoxes(); openDutyEdit(); });
    box.append(row);
    TC().closeX(box, closeDutyBoxes).classList.add("duty-cancel"); // 「閉じる」は右上の同じ形の「×」にそろえた（指示書 054）
    box.addEventListener("pointerdown", (e) => e.stopPropagation());
    overlay.append(box);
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
    inp.value = clip(dutyName());
    inp.autocomplete = "off";
    h.append(inp);
    const row = document.createElement("div");
    row.className = "duty-buttons";
    const mkb = (label, cls, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = label; b.addEventListener("click", (e) => { e.stopPropagation(); fn(); }); row.append(b); return b; };
    const close = () => box.remove();
    // おまかせ: 自分で変えた名前をやめて、今日の日直に戻す
    mkb("おまかせ", "duty-auto", () => { store.del(); refreshDuty(); close(); });
    mkb("やめる", "duty-cancel", close);
    mkb("決める", "duty-ok", () => { setDuty(inp.value); close(); });
    inp.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { setDuty(inp.value); close(); } else if (e.key === "Escape") close();
    });
    box.addEventListener("pointerdown", (e) => e.stopPropagation());
    box.append(h, row);
    TC().closeX(box, close); // 右上の「×」（指示書 054。「やめる」もそのまま）
    overlay.append(box);
    inp.focus();
    inp.select();
  }

  // ---------------------------------------------------------------- 教室と職員室の絵（指示書 007。半ドット）
  // 教室と職員室は、画面の画素の整数倍の「ドット」（DOT 画素）で描き、細かいところは半ドット（DOT/2 画素）で描く。
  // 動かない絵（壁、床、黒板、いす、机）は下書き（画面と同じ大きさのキャンバス）に1回だけ描いておき、毎回は写すだけにする
  let DOT = 4; // 1ドットが画面の何画素か
  let DPR = 1;
  const hash = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  // 下書き用のキャンバス（半ドットの座標で描けるようにしておく）
  function layer() {
    const cv = document.createElement("canvas");
    cv.width = canvas.width; cv.height = canvas.height;
    const g = cv.getContext("2d");
    g.imageSmoothingEnabled = false;
    g.setTransform(DOT / 2, 0, 0, DOT / 2, 0, 0);
    return { cv, g };
  }

  // ---- 人の見た目の種類（髪型、髪の色、肌、制服の着方）
  const HAIR_COLORS = ["#1c1712", "#2a1d14", "#3b2616", "#1a1a22", "#5a3a22", "#7a4a22", "#8a5a30", "#4a2a1a", "#b07a3a"];
  const HAIR_STYLES = ["short", "buzz", "long", "pony", "bob", "spiky", "part"];
  const SKINS = ["#f2c9a0", "#ebbd92", "#e0aa7c", "#c98e5e", "#a8703f", "#f6d6b8"];
  const OUTFITS = ["gaku", "gakuOpen", "blazer", "sailor", "vest", "parka"];
  function lookOf(id) {
    const h = hash(id);
    return {
      hair: HAIR_COLORS[h % HAIR_COLORS.length], style: HAIR_STYLES[(h >>> 4) % HAIR_STYLES.length],
      skin: SKINS[(h >>> 8) % SKINS.length], outfit: OUTFITS[(h >>> 12) % OUTFITS.length],
    };
  }
  const shade = (c, k) => { // 色を明るく（k>0）・暗く（k<0）
    const n = parseInt(c.slice(1, 7), 16), f = (v) => Math.max(0, Math.min(255, Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k))));
    return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => f(v).toString(16).padStart(2, "0")).join("")}`;
  };
  const OUT = "#14110d";

  // 頭（16×16 半ドット）。dir: up 後ろ、down 前、left / right 横
  function drawHead(g, hx, top, dir, L) {
    const hair = L.hair, hl = shade(hair, 0.22), hd = shade(hair, -0.3), skin = L.skin, sk2 = shade(skin, -0.14);
    const st = L.style;
    // 後ろに垂れる髪（頭より先に描く）
    if (st === "long" && dir !== "down") R(g, hx - 1, top + 6, 18, 16, hair);
    if (st === "long" && dir === "down") { R(g, hx - 2, top + 4, 3, 17, hair); R(g, hx + 15, top + 4, 3, 17, hair); }
    if (st === "pony" && dir === "up") { R(g, hx + 5, top + 13, 6, 10, OUT); R(g, hx + 6, top + 13, 4, 9, hair); R(g, hx + 6, top + 13, 4, 2, "#d8402e"); }
    if (st === "pony" && (dir === "left" || dir === "right")) { const sx = dir === "right" ? hx - 4 : hx + 16; R(g, sx, top + 5, 4, 11, hair); R(g, sx + (dir === "right" ? 3 : 0), top + 5, 1, 2, "#d8402e"); }
    R(g, hx - 1, top - 1, 18, 18, OUT);
    if (dir === "up") {
      R(g, hx, top, 16, 16, hair);
      if (st === "buzz") { R(g, hx, top + 10, 16, 6, shade(hair, 0.35)); R(g, hx + 2, top + 14, 12, 2, sk2); }
      else if (st === "bob") { R(g, hx - 1, top + 12, 18, 3, hair); R(g, hx, top + 15, 16, 1, hd); }
      else R(g, hx + 2, top + 14, 12, 2, sk2); // うなじ
      R(g, hx + 3, top + 2, 5, 2, hl); R(g, hx + 9, top + 3, 3, 1, hl);
      if (st === "part") R(g, hx + 6, top, 1, 6, hd);
      if (st === "spiky") for (const k of [1, 6, 11]) { R(g, hx + k, top - 3, 4, 3, OUT); R(g, hx + k + 1, top - 3, 2, 3, hair); }
      return;
    }
    const side = dir === "left" || dir === "right", fl = dir === "left" ? -1 : 1;
    R(g, hx, top, 16, 16, skin);
    R(g, hx, top + 14, 16, 2, sk2); // あごの影
    if (side) {
      const back = fl > 0 ? hx : hx + 9; // 後頭部の側
      R(g, hx, top, 16, st === "buzz" ? 4 : 6, hair);
      R(g, back, top, 7, st === "buzz" ? 9 : st === "bob" || st === "long" ? 15 : 13, hair);
      if (st === "spiky") for (const k of [2, 7, 12]) { R(g, hx + k, top - 3, 3, 3, OUT); R(g, hx + k, top - 2, 2, 2, hair); }
      const ex = fl > 0 ? hx + 11 : hx + 3;
      R(g, ex, top + 8, 2, 3, "#1a1a1a");
      R(g, fl > 0 ? hx + 15 : hx - 1, top + 10, 2, 2, sk2); // 鼻
      R(g, fl > 0 ? hx + 10 : hx + 4, top + 12, 2, 1, C.cheek);
      R(g, fl > 0 ? hx + 6 : hx + 8, top + 8, 2, 3, sk2); // 耳
      R(g, hx + 3, top + 1, 5, 1, hl);
      return;
    }
    // 前向き
    if (st === "buzz") { R(g, hx, top, 16, 3, hair); R(g, hx, top, 1, 6, hair); R(g, hx + 15, top, 1, 6, hair); }
    else if (st === "bob") { R(g, hx - 1, top, 18, 6, hair); R(g, hx - 1, top, 3, 14, hair); R(g, hx + 14, top, 3, 14, hair); R(g, hx + 2, top + 6, 12, 1, hd); }
    else if (st === "part") { R(g, hx, top, 16, 4, hair); R(g, hx, top, 9, 7, hair); R(g, hx, top, 2, 11, hair); R(g, hx + 14, top, 2, 11, hair); R(g, hx + 9, top + 1, 1, 3, hd); }
    else if (st === "spiky") { R(g, hx, top, 16, 5, hair); R(g, hx, top, 2, 10, hair); R(g, hx + 14, top, 2, 10, hair); for (const k of [1, 6, 11]) { R(g, hx + k, top - 3, 4, 3, OUT); R(g, hx + k + 1, top - 3, 2, 3, hair); } R(g, hx + 4, top + 5, 2, 1, hair); R(g, hx + 10, top + 5, 2, 1, hair); }
    else { R(g, hx, top, 16, 5, hair); R(g, hx, top, 2, 12, hair); R(g, hx + 14, top, 2, 12, hair); R(g, hx + 5, top + 4, 3, 2, hair); }
    if (st === "pony") { R(g, hx + 15, top + 3, 3, 5, hair); }
    R(g, hx + 3, top + 1, 5, 1, hl);
    R(g, hx + 4, top + 8, 2, 3, "#1a1a1a"); R(g, hx + 10, top + 8, 2, 3, "#1a1a1a");
    R(g, hx + 4, top + 8, 1, 1, "#ffffff"); R(g, hx + 10, top + 8, 1, 1, "#ffffff");
    R(g, hx + 2, top + 12, 2, 1, C.cheek); R(g, hx + 12, top + 12, 2, 1, C.cheek);
    R(g, hx + 6, top + 13, 4, 1, sk2);
  }

  // 胴（20×20 半ドット）。制服の着方を描き分ける
  // 先生の服（指示書 086）: 職員室（082）の TEACHER_WEAR と同じ種類と色。胴（20×20 半ドット）の上に描く
  function teacherWear(g, x, by, dir, w, col, dk, lt) {
    const side = dir === "left" || dir === "right";
    const V = (c) => { for (let k = 0; k < 8; k++) R(g, x - 4 + Math.floor(k / 2), by + 1 + k, 8 - Math.floor(k / 2) * 2, 1, c); };
    const lapels = () => { for (let k = 0; k < 9; k++) { R(g, x - 5 + Math.floor(k / 2), by + 1 + k, 1, 1, shade(col, -0.25)); R(g, x + 4 - Math.floor(k / 2), by + 1 + k, 1, 1, shade(col, -0.45)); } };
    if (w.kind === "check") { for (let yy = by + 3; yy < by + 19; yy += 4) R(g, x - 9, yy, 18, 1, w.inner); for (let xx = x - 8; xx < x + 9; xx += 4) R(g, xx, by + 1, 1, 18, w.inner); }
    if (w.kind === "stripe") { R(g, x - 9, by + 5, 18, 2, w.hi); R(g, x - 9, by + 9, 18, 2, w.inner); R(g, x - 9, by + 13, 18, 2, w.hi); }
    if (w.kind === "sparkle") for (let k = 0; k < 6; k++) R(g, x - 8 + Math.floor(PX().hash(k * 7 + 3) * 16), by + 2 + Math.floor(PX().hash(k * 3 + 1) * 15), 1, 1, "#fff0f8");
    if (dir === "up") {
      if (w.kind === "hoodie") { R(g, x - 6, by, 12, 6, shade(col, -0.15)); R(g, x - 5, by + 1, 10, 4, dk); }
      if (w.kind === "tails") { R(g, x - 1, by + 10, 2, 9, dk); R(g, x - 9, by + 17, 7, 2, col); R(g, x + 2, by + 17, 7, 2, col); }
      if (w.kind === "suit" || w.kind === "bow" || w.kind === "leather") R(g, x - 1, by + 12, 2, 7, dk);
      if (w.kind === "turtle") R(g, x - 4, by - 1, 8, 2, shade(col, 0.15));
      return;
    }
    if (side) { if (w.kind === "turtle") R(g, x - 3, by - 1, 6, 2, shade(col, 0.15)); if (w.kind === "hoodie") R(g, x - 6, by - 1, 6, 5, shade(col, -0.15)); return; }
    switch (w.kind) {
      case "leather": V(w.inner); R(g, x - 7, by + 1, 3, 4, w.hi); R(g, x + 4, by + 1, 3, 4, w.hi); R(g, x + 1, by + 6, 1, 13, "#c9ccd1"); R(g, x + 1, by + 8, 2, 1, "#ffffff"); break; // 革のジャンパーと、ファスナー
      case "suit": V(w.inner); lapels(); R(g, x - 1, by + 2, 2, 9, w.tie || "#1a1a2a"); R(g, x - 1, by + 2, 2, 1, shade(w.tie || "#1a1a2a", 0.3)); break; // 背広とネクタイ
      case "bow": case "tails": V(w.inner); lapels(); R(g, x - 3, by + 1, 2, 3, w.tie); R(g, x + 1, by + 1, 2, 3, w.tie); R(g, x - 1, by + 2, 2, 1, shade(w.tie, -0.2)); if (w.kind === "tails") { R(g, x - 1, by + 8, 1, 1, "#9a9a9a"); R(g, x - 1, by + 12, 1, 1, "#9a9a9a"); } break; // 蝶ネクタイ（燕尾服は白）
      case "collar": V(w.inner); for (let k = 0; k < 5; k++) { R(g, x - 4 - k, by + 1 + k, 2, 1, w.inner); R(g, x + 3 + k, by + 1 + k, 2, 1, shade(w.inner, -0.15)); } break; // 大きな襟のシャツ
      case "hoodie": R(g, x - 6, by - 1, 12, 4, shade(col, -0.15)); R(g, x - 3, by + 3, 1, 6, "#e8e8e8"); R(g, x + 2, by + 3, 1, 5, "#e8e8e8"); R(g, x - 6, by + 12, 12, 5, dk); R(g, x - 5, by + 12, 10, 1, lt); break; // フード・ひも・ポケット
      case "sparkle": V(w.inner); break;
      case "turtle": R(g, x - 4, by - 2, 8, 3, shade(col, 0.15)); R(g, x - 4, by + 1, 8, 1, shade(col, -0.3)); break; // タートルネック
      case "check": R(g, x - 1, by + 1, 2, 18, shade(col, -0.25)); for (let k = 0; k < 3; k++) R(g, x, by + 4 + k * 5, 1, 1, "#e8e4d8"); break; // チェックのシャツとボタン
      case "stripe": R(g, x - 3, by, 6, 2, w.inner); break; // しまのセーター
    }
  }
  function drawTorso(g, x, by, dir, L) {
    const o = L.outfit, side = dir === "left" || dir === "right", fl = dir === "left" ? -1 : 1;
    const col = { gaku: "#1d2030", gakuOpen: "#1d2030", blazer: "#2e3b5e", sailor: "#1f2a4a", vest: "#c9b48a", parka: "#5a7a8a", teacher: L.coat || "#5b4a3a" }[o] || "#1d2030";
    const lt = shade(col, 0.18), dk = shade(col, -0.35);
    R(g, x - 10, by, 20, 20, OUT);
    R(g, x - 9, by + 1, 18, 18, col);
    R(g, x + 3, by + 2, 6, 17, dk); // 右の影
    R(g, x - 9, by + 1, 18, 2, lt); // 肩の光
    if (o === "teacher" && L.wear) { teacherWear(g, x, by, dir, L.wear, col, dk, lt); return; }
    // 服のしわ（脇とおなかのあたり）と、前のすその影（指示書 086）
    R(g, x - 7, by + 11, 3, 1, dk); R(g, x + 3, by + 14, 3, 1, dk); R(g, x - 9, by + 18, 18, 1, shade(col, -0.2));
    if (dir === "up") {
      R(g, x, by + 3, 1, 15, dk);
      if (o === "sailor") { R(g, x - 9, by + 1, 18, 8, "#1a2440"); R(g, x - 8, by + 7, 16, 1, "#f4f1e6"); R(g, x - 8, by + 5, 16, 1, "#f4f1e6"); }
      if (o === "parka") { R(g, x - 6, by, 12, 5, shade(col, -0.15)); R(g, x - 5, by + 1, 10, 3, dk); }
      if (o === "vest") { R(g, x - 9, by + 1, 3, 18, "#f4f1e6"); R(g, x + 6, by + 1, 3, 18, "#e4e0d4"); }
      if (o === "teacher" || o === "blazer") R(g, x - 1, by + 12, 2, 7, dk); // 背中の切れ目
      return;
    }
    if (side) {
      R(g, x + fl * 5, by + 6, 2, 2, o === "gaku" || o === "gakuOpen" ? C.button : dk);
      if (o === "sailor") { R(g, x - fl * 9 + (fl > 0 ? 0 : -6), by + 1, 7, 7, "#1a2440"); R(g, x + fl * 3, by + 4, 3, 4, "#d8402e"); }
      if (o === "vest") R(g, x - 2, by + 1, 4, 18, "#f4f1e6");
      if (o === "parka") R(g, x - fl * 9 + (fl > 0 ? 0 : -4), by - 1, 5, 6, shade(col, -0.15));
      return;
    }
    // 前向き
    if (o === "gaku") {
      R(g, x - 4, by - 1, 8, 3, dk); R(g, x - 3, by, 6, 3, lt); R(g, x - 3, by, 6, 1, "#f4f1e6"); // 立てえりと白いカラー
      for (let k = 0; k < 3; k++) { R(g, x - 1, by + 5 + k * 5, 2, 2, C.button); R(g, x - 1, by + 5 + k * 5, 1, 1, "#fff3c0"); } // ボタンと照り
    } else if (o === "gakuOpen") {
      R(g, x - 3, by + 1, 6, 18, "#f4f1e6"); R(g, x - 3, by + 1, 1, 18, "#cfc9b8"); R(g, x + 2, by + 1, 1, 18, "#cfc9b8");
      R(g, x - 5, by + 1, 2, 18, dk); R(g, x + 3, by + 1, 2, 18, dk);
    } else if (o === "blazer" || o === "teacher") {
      // えりの V、シャツ、ネクタイ
      for (let k = 0; k < 7; k++) R(g, x - 4 + Math.floor(k / 2), by + 1 + k, 8 - Math.floor(k / 2) * 2, 1, "#f4f1e6");
      R(g, x - 1, by + 2, 2, 9, o === "teacher" ? "#a03a2a" : "#c0392b"); R(g, x - 1, by + 2, 2, 1, shade("#c0392b", -0.3));
      for (let k = 0; k < 8; k++) { R(g, x - 5 + Math.floor(k / 2), by + 1 + k, 1, 1, dk); R(g, x + 4 - Math.floor(k / 2), by + 1 + k, 1, 1, dk); }
      R(g, x - 1, by + 14, 2, 2, o === "teacher" ? "#c9b48a" : "#e2b84a");
    } else if (o === "sailor") {
      // セーラー服: 白い線の入ったえりと赤いスカーフ
      R(g, x - 9, by + 1, 18, 3, "#1a2440");
      for (let k = 0; k < 6; k++) R(g, x - 5 + k, by + 3 + k, 10 - k * 2, 1, "#f4f1e6");
      R(g, x - 8, by + 3, 1, 5, "#f4f1e6"); R(g, x + 7, by + 3, 1, 5, "#f4f1e6");
      R(g, x - 3, by + 8, 6, 3, "#d8402e"); R(g, x - 2, by + 11, 2, 4, "#d8402e"); R(g, x + 1, by + 11, 1, 3, "#b83020");
    } else if (o === "vest") {
      R(g, x - 9, by + 1, 3, 18, "#f4f1e6"); R(g, x + 6, by + 1, 3, 18, "#e4e0d4"); // シャツのそで
      for (let k = 0; k < 6; k++) R(g, x - 3 + Math.floor(k / 2), by + 1 + k, 6 - Math.floor(k / 2) * 2, 1, "#f4f1e6");
      R(g, x - 1, by + 2, 2, 8, "#2e5a9a");
      for (let k = 0; k < 3; k++) R(g, x - 6, by + 10 + k * 3, 12, 1, shade(col, -0.12)); // 編み目
    } else if (o === "parka") {
      R(g, x - 6, by, 12, 4, shade(col, -0.2)); // フード
      R(g, x - 3, by + 4, 1, 6, "#f4f1e6"); R(g, x + 2, by + 4, 1, 6, "#f4f1e6"); // ひも
      R(g, x - 6, by + 12, 12, 5, dk); R(g, x - 5, by + 12, 10, 1, lt); // ポケット
    }
  }

  // 人を描く（半ドット）。(X, Y) は、立っているときは足元、座っているときは座面の高さ。
  // o: dir、pose（"stand" | "seat"）、frame と moving（歩く4コマ）、arm（"up" 手を上げる・書く）、look（lookOf の形）、shadow
  function drawKid(g, X, Y, o) {
    const { dir = "down", pose = "stand", frame = 0, moving = false, arm = null, look } = o;
    const L = look || { hair: "#2a1d14", style: "short", skin: C.skin, outfit: "gaku" };
    X = Math.round(X); Y = Math.round(Y);
    const seat = pose === "seat";
    const f = moving ? frame % 4 : 0;
    const bob = moving && (f === 1 || f === 3) ? -1 : 0;
    const side = dir === "left" || dir === "right", fl = dir === "left" ? -1 : 1;
    const top = (seat ? Y - 30 : Y - 50) + bob, by = top + 16;
    const skin = L.skin;
    const legC = L.outfit === "teacher" ? shade(L.coat || "#3a3a3a", -0.45) : C.pants;
    if (!seat) {
      R(g, X - 10, Y - 2, 20, 3, "rgba(0,0,0,.22)");
      const skirt = L.outfit === "sailor";
      if (side) {
        const sp = f === 0 ? 4 : f === 2 ? -4 : 0;
        for (const [dx, c] of [[-sp, shade(legC, -0.3)], [sp, legC]]) {
          R(g, X - 3 + dx * fl, Y - 15 + bob, 6, 13, skirt ? skin : c);
          R(g, X - 3 + dx * fl + (fl > 0 ? 0 : -2), Y - 3, 8, 3, C.shoe);
        }
        if (skirt) R(g, X - 8, Y - 17 + bob, 16, 7, "#1f2a4a");
      } else {
        const lift = f === 0 ? 2 : f === 2 ? -2 : 0;
        R(g, X - 7, Y - 15 + bob, 6, 13 - Math.max(0, lift), skirt ? skin : legC);
        R(g, X + 1, Y - 15 + bob, 6, 13 - Math.max(0, -lift), skirt ? shade(skin, -0.1) : shade(legC, -0.3));
        if (skirt) { R(g, X - 10, Y - 17 + bob, 20, 8, "#1f2a4a"); for (let k = 0; k < 5; k++) R(g, X - 8 + k * 4, Y - 16 + bob, 1, 7, "#141c34"); R(g, X - 7, Y - 6, 6, 3, "#f4f1e6"); R(g, X + 1, Y - 6, 6, 3, "#f4f1e6"); }
        R(g, X - 8, Y - 3 - Math.max(0, lift), 7, 3, C.shoe);
        R(g, X + 1, Y - 3 - Math.max(0, -lift), 7, 3, C.shoe);
        R(g, X - 8, Y - 3 - Math.max(0, lift), 7, 1, "#7a5a3a");
      }
    }
    const sleeve = L.outfit === "vest" ? "#f4f1e6" : L.outfit === "teacher" ? (L.coat || "#5b4a3a") : L.outfit === "parka" ? "#5a7a8a" : L.outfit === "blazer" ? "#2e3b5e" : "#1d2030";
    const sd = shade(sleeve, -0.3);
    // 上げた腕は胴の後ろから
    const up = arm === "up";
    const upX = X + 9; // 画面の右側の腕
    if (up) { R(g, upX - 1, top - 8, 5, by - top + 12, OUT); R(g, upX, top - 7, 3, by - top + 10, sleeve); R(g, upX, top - 9, 3, 3, skin); }
    drawTorso(g, X, by, dir, L);
    // 腕
    const swing = moving && side ? (f === 0 ? 3 : f === 2 ? -3 : 0) : 0;
    if (side) {
      R(g, X - 2 + swing * fl, by + 3, 5, 14, OUT); R(g, X - 1 + swing * fl, by + 3, 3, 13, shade(sleeve, 0.1));
      R(g, X - 1 + swing * fl, by + 16, 3, 3, skin);
    } else if (seat && dir === "down") {
      // 机に手をのせる
      R(g, X - 13, by + 2, 4, 12, OUT); R(g, X - 12, by + 2, 3, 11, sleeve); R(g, X - 12, by + 13, 6, 3, skin);
      if (!up) { R(g, X + 9, by + 2, 4, 12, OUT); R(g, X + 9, by + 2, 3, 11, sd); R(g, X + 6, by + 13, 6, 3, skin); }
    } else {
      const sw = moving ? (f === 0 ? 1 : f === 2 ? -1 : 0) : 0;
      { R(g, X - 13, by + 2 + sw, 4, 15, OUT); R(g, X - 12, by + 2 + sw, 3, 14, sleeve); R(g, X - 12, by + 16 + sw, 3, 3, skin); }
      if (!up) { R(g, X + 9, by + 2 - sw, 4, 15, OUT); R(g, X + 9, by + 2 - sw, 3, 14, sd); R(g, X + 9, by + 16 - sw, 3, 3, skin); }
    }
    drawHead(g, X - 8, top, dir, L);
  }

  // ---- 教室の見た目（ジャンルごと）。壁、腰壁、床、目立つ色。廊下のドアの色と光にそろえる
  const ROOM_LOOK = {
    rock: { wall: "#5a4a4e", wain: "#2a2328", floor: "#7a5a40", accent: "#ff5a3a", curtain: "#8a1e1e" },
    blues: { wall: "#3e5478", wain: "#22304a", floor: "#7a5a3a", accent: "#4a7cff", curtain: "#1e2e5a" },
    jazz: { wall: "#6a2a34", wain: "#3e161c", floor: "#5a3a26", accent: "#ffb34a", curtain: "#b01e2a" },
    soul: { wall: "#c0703a", wain: "#6a3a1e", floor: "#8a5a34", accent: "#e04ad0", curtain: "#e2b84a" },
    hiphop: { wall: "#8a8c90", wain: "#4a4c52", floor: "#6a6058", accent: "#9be564", curtain: "#2a2a2a" },
    pop: { wall: "#f4c4d8", wain: "#d07aa0", floor: "#c9a27a", accent: "#ff7ac0", curtain: "#ffffff" },
    electronic: { wall: "#1e2a44", wain: "#0e1424", floor: "#3a3e4a", accent: "#3ae8ff", curtain: "#2a2a3a" },
    folk: { wall: "#b08a5a", wain: "#6a4a2a", floor: "#8a6a42", accent: "#ffd47a", curtain: "#c86a3a" },
    reggae: { wall: "#e6d070", wain: "#2e7a3a", floor: "#9a7444", accent: "#6ae06a", curtain: "#2e7a3a" },
    classical: { wall: "#efe6d0", wain: "#8a7050", floor: "#a87c4e", accent: "#c9a25a", curtain: "#6a1e2a" },
  };
  const FALLBACK_LOOK = { wall: "#e8dcc0", wain: "#8a6440", floor: "#b5844f", accent: "#fff0c8", curtain: "#7a5230" };
  // 教室の高さの決まり（ドット）
  const BOARD_Y = 10, BOARD_B = 54, WAIN_Y = 58, FLOOR_Y = 66;

  // 壁の模様（半ドット）。x0〜x1、y0〜y1
  function wallPattern(g, id, x0, y0, w, h, P) {
    const r = rng(hash(id) + 7), d = shade(P.wall, -0.14), l = shade(P.wall, 0.12);
    R(g, x0, y0, w, h, P.wall);
    switch (id) {
      case "rock": // れんが
        for (let y = y0, k = 0; y < y0 + h; y += 8, k++) {
          R(g, x0, y, w, 1, d);
          for (let x = x0 + (k % 2) * 10; x < x0 + w; x += 20) R(g, x, y, 1, 8, d);
          for (let x = x0 + (k % 2) * 10 + 2; x < x0 + w; x += 20) if (r() < 0.4) R(g, x, y + 2, 8 + Math.floor(r() * 6), 1, l);
        }
        break;
      case "blues": // 縦の板（青く塗った）
        for (let x = x0; x < x0 + w; x += 12) { R(g, x, y0, 1, h, d); R(g, x + 1, y0, 1, h, l); }
        for (let k = 0; k < w / 4; k++) R(g, x0 + Math.floor(r() * w), y0 + Math.floor(r() * h), 1, 2 + Math.floor(r() * 4), d);
        break;
      case "jazz": // ひし形の壁紙
        for (let y = y0 + 4, k = 0; y < y0 + h; y += 10, k++) for (let x = x0 + 4 + (k % 2) * 8; x < x0 + w; x += 16) { R(g, x, y - 1, 1, 3, l); R(g, x - 1, y, 3, 1, l); }
        break;
      case "soul": // 70年代の横じま
        for (let y = y0 + 10; y < y0 + h; y += 22) { R(g, x0, y, w, 4, "#e2b84a"); R(g, x0, y + 4, w, 3, "#8a3a1e"); R(g, x0, y + 7, w, 2, "#f4e0b0"); }
        break;
      case "hiphop": // コンクリートブロックと落書き
        for (let y = y0; y < y0 + h; y += 16) { R(g, x0, y, w, 1, d); for (let x = x0 + ((y / 16) % 2) * 16; x < x0 + w; x += 32) R(g, x, y, 1, 16, d); }
        for (let k = 0; k < w; k += 3) R(g, x0 + Math.floor(r() * w), y0 + Math.floor(r() * h), 1, 1, l);
        // 落書き（字ではない、ふくらんだ形と矢印）。黒板の左の壁
        for (const [bx, byy, c] of [[x0 + 4, y0 + 76, "#9be564"], [x0 + 18, y0 + 80, "#e04ad0"], [x0 + 32, y0 + 75, "#3ae8ff"]]) {
          R(g, bx - 1, byy - 1, 14, 12, "#1a1a1a"); R(g, bx, byy, 12, 10, c); R(g, bx + 2, byy + 2, 4, 3, "#ffffff80");
        }
        for (let k = 0; k < 16; k++) R(g, x0 + 6 + k * 2, y0 + 92 - Math.round(Math.sin(k / 3) * 2), 2, 2, "#f2c230");
        R(g, x0 + 38, y0 + 89, 4, 4, "#f2c230");
        break;
      case "pop": // 水玉と星
        for (let y = y0 + 6, k = 0; y < y0 + h; y += 12, k++) for (let x = x0 + 6 + (k % 2) * 9; x < x0 + w; x += 18) R(g, x, y, 2, 2, "#ffe4ef");
        break;
      case "electronic": // ネオンの方眼
        for (let y = y0 + 8; y < y0 + h; y += 12) R(g, x0, y, w, 1, "#2a4a6a");
        for (let x = x0 + 8; x < x0 + w; x += 12) R(g, x, y0, 1, h, "#2a4a6a");
        break;
      case "folk": // 横に積んだ丸太の板
        for (let y = y0; y < y0 + h; y += 9) { R(g, x0, y, w, 1, d); R(g, x0, y + 1, w, 1, l); for (let k = 0; k < w / 30; k++) { const gx = x0 + Math.floor(r() * w); R(g, gx, y + 4, 3, 2, d); } }
        break;
      case "reggae": // 赤・黄・緑の帯
        R(g, x0, y0 + h - 22, w, 4, "#d8402e"); R(g, x0, y0 + h - 18, w, 4, "#f2c230"); R(g, x0, y0 + h - 14, w, 4, "#2e9a4a");
        for (let k = 0; k < w / 3; k++) R(g, x0 + Math.floor(r() * w), y0 + Math.floor(r() * (h - 24)), 1, 1, d);
        break;
      case "classical": // 柱と額ぶち
        for (let x = x0 + 8; x < x0 + w; x += 60) { R(g, x, y0, 8, h, l); R(g, x + 7, y0, 1, h, d); R(g, x, y0, 8, 3, d); }
        break;
      default:
        for (let k = 0; k < w / 3; k++) R(g, x0 + Math.floor(r() * w), y0 + Math.floor(r() * h), 1, 1, d);
    }
  }

  // 窓（半ドット）。空は日本時間の時間帯、日本の学校は月ごとの外の木
  function roomWindow(g, x, y, w, h, P, jp, part) {
    const sky = SKY[part];
    R(g, x - 3, y - 3, w + 6, h + 6, "#f4f1e6"); R(g, x - 3, y + h + 1, w + 6, 3, "#cfc6ae");
    sky.bands.forEach((c, k) => R(g, x, y + Math.floor((k * h) / 4), w, Math.ceil(h / 4) + 1, c));
    // 外は廊下（084）と同じ空・山・町（月はその日の満ち欠け）
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    skyBody(g, x - 2, y - 2, w + 4, part, sky, 0);
    windowView(g, x, y + 2, w, h - 2, part, sky, 3);
    if (jp) for (const [tx, ty, tr] of [[x + 6, y + h - 12, 5], [x + w - 6, y + h - 9, 4]]) jpWindowTree(g, tx, ty, tr, jst().month, part === "night" ? 0.45 : 1, y + h); // 外の木（月ごと）
    g.globalAlpha = part === "night" ? 0.07 : 0.16; for (let k = 0; k < 10; k++) R(g, x + 3 + k, y + 18 - k, 2, 1, "#ffffff"); g.globalAlpha = 1; // ガラスの照り
    g.restore();
    R(g, x + Math.floor(w / 2) - 1, y, 3, h, "#f4f1e6"); R(g, x + Math.floor(w / 2) + 1, y, 1, h, "#c9c2ac"); R(g, x, y + Math.floor(h / 2) - 1, w, 3, "#f4f1e6"); R(g, x, y + Math.floor(h / 2) + 1, w, 1, "#c9c2ac");
    R(g, x, y, w, 1, "#ffffff80");
    // カーテン（両わき）: ひだの明るい所と暗い所、すそ、たばねるひも
    for (const cx of [x - 8, x + w + 2]) {
      R(g, cx, y - 6, 7, h + 14, P.curtain);
      for (let k = 1; k < 7; k += 3) { R(g, cx + k, y - 6, 1, h + 14, shade(P.curtain, -0.25)); R(g, cx + k + 1, y - 6, 1, h + 14, shade(P.curtain, 0.15)); }
      R(g, cx, y + h + 7, 7, 1, shade(P.curtain, -0.35));
      R(g, cx - 1, y + Math.floor(h * 0.6), 9, 2, shade(P.curtain, -0.4)); R(g, cx - 1, y + Math.floor(h * 0.6), 9, 1, "#e2b84a");
    }
    R(g, x - 10, y - 8, w + 20, 3, "#6a4a30"); R(g, x - 10, y - 8, w + 20, 1, "#8a6a4a"); disc(g, x - 10, y - 7, 2, "#c9a24a"); disc(g, x + w + 10, y - 7, 2, "#c9a24a"); // カーテンレールと端の飾り
  }

  // 黒板の上の時計の文字盤（針は動く絵）
  function clockFace(g, cx, cy) {
    disc(g, cx + 1, cy + 1, 9, "#00000030"); // 壁に落ちる影
    ellipse(g, cx, cy, 9, 9, "#3a2716"); ellipse(g, cx, cy, 8, 8, "#f8f6ee"); R(g, cx - 5, cy - 7, 4, 1, "#ffffff"); R(g, cx - 6, cy - 9, 4, 1, "#6a4a2e"); // 枠の照り
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; R(g, cx + Math.round(Math.sin(a) * 6), cy - Math.round(Math.cos(a) * 6), 1, 1, "#555"); }
  }

  // 教室ごとの置き物（半ドット）。left: 前の左の床、right: 前の右の床、wall: 右の壁の貼り物、hang: 天井からつるす物
  function roomProps(g, id, X0, WW, jp) {
    const fy = FLOOR_Y * 2; // 床の上端
    const Lx = X0 + 6, Rx = X0 + WW - 52; // 左右の置き場の左端
    const by = fy + 26; // 置き物の足元
    const pole = (x, y0, y1, c = "#3a3a3a") => R(g, x, y0, 2, y1 - y0, c);
    const shadow = (x, w) => R(g, x, by - 1, w, 3, "rgba(0,0,0,.25)");
    switch (id) {
      case "rock": {
        // アンプを2段に重ねたもの
        shadow(Lx, 34);
        for (const [yy, hh] of [[by - 40, 18], [by - 21, 21]]) { amp(g, Lx, yy, 34, hh); }
        R(g, Lx + 4, by - 38, 26, 2, "#c9c9c9");
        // スタンドに立てた赤いギター
        shadow(Rx + 14, 20);
        pole(Rx + 22, by - 18, by); R(g, Rx + 16, by - 2, 14, 2, "#3a3a3a");
        slungGuitar((a, b, w, h, c) => R(g, a, b, w, h, c), Rx + 23, by - 14, Rx + 23, by - 52, 1);
        break;
      }
      case "blues": {
        // 木の箱とハーモニカ
        shadow(Lx, 28);
        R(g, Lx, by - 20, 28, 20, "#7a5a32"); R(g, Lx + 1, by - 19, 26, 18, "#9a7442");
        for (let k = 0; k < 3; k++) R(g, Lx + 1, by - 16 + k * 6, 26, 1, "#6a4a22");
        R(g, Lx + 6, by - 23, 14, 3, "#c0c0c0"); R(g, Lx + 6, by - 23, 14, 1, "#e8e8e8"); for (let k = 0; k < 6; k++) R(g, Lx + 7 + k * 2, by - 21, 1, 1, "#555");
        // 丸いすと、立てかけたアコースティックギター
        shadow(Rx + 4, 30);
        R(g, Rx + 4, by - 18, 22, 4, "#5a3a20"); R(g, Rx + 4, by - 18, 22, 1, "#7a5230");
        pole(Rx + 6, by - 14, by, "#4a3020"); pole(Rx + 22, by - 14, by, "#4a3020");
        acoustic(g, Rx + 34, by, "#c08a4a");
        break;
      }
      case "jazz": {
        // アップライトピアノ
        shadow(Lx, 44);
        R(g, Lx, by - 40, 44, 40, "#1a1210"); R(g, Lx + 2, by - 38, 40, 36, "#2a1e1a");
        R(g, Lx + 2, by - 38, 40, 2, "#4a3a34");
        R(g, Lx - 2, by - 22, 48, 5, "#1a1210"); R(g, Lx, by - 21, 44, 3, "#f4f1e6");
        for (let k = 0; k < 11; k++) R(g, Lx + 2 + k * 4, by - 21, 2, 2, "#1a1a1a");
        R(g, Lx + 4, by - 10, 4, 10, "#1a1210"); R(g, Lx + 36, by - 10, 4, 10, "#1a1210");
        // トランペットのスタンド
        shadow(Rx + 12, 24);
        pole(Rx + 22, by - 20, by); R(g, Rx + 14, by - 2, 18, 2, "#3a3a3a");
        R(g, Rx + 12, by - 26, 18, 3, "#e2b84a"); R(g, Rx + 28, by - 30, 6, 10, "#e2b84a"); R(g, Rx + 29, by - 28, 4, 6, "#f6d27a");
        R(g, Rx + 16, by - 30, 2, 4, "#b8902a"); R(g, Rx + 19, by - 30, 2, 4, "#b8902a"); R(g, Rx + 22, by - 30, 2, 4, "#b8902a");
        break;
      }
      case "soul": {
        // レコードの箱
        shadow(Lx, 32);
        R(g, Lx, by - 18, 32, 18, "#6a3a1e"); R(g, Lx + 1, by - 17, 30, 16, "#8a4a26");
        for (let k = 0; k < 5; k++) { R(g, Lx + 3 + k * 5, by - 30 + (k % 2) * 2, 4, 14, ["#e04ad0", "#1a1a1a", "#e2b84a", "#2e6ad0", "#1a1a1a"][k]); }
        // 床置きのスピーカー
        shadow(Rx + 8, 30);
        R(g, Rx + 8, by - 36, 30, 36, "#1b1b1f"); R(g, Rx + 10, by - 34, 26, 32, "#2c2c33");
        ellipse(g, Rx + 23, by - 12, 8, 8, "#111"); ellipse(g, Rx + 23, by - 12, 3, 3, "#444"); ellipse(g, Rx + 23, by - 27, 4, 4, "#111");
        break;
      }
      case "hiphop": {
        // ターンテーブル
        shadow(Lx, 40);
        R(g, Lx, by - 20, 40, 4, "#2a2a2a"); pole(Lx + 2, by - 16, by, "#555"); pole(Lx + 36, by - 16, by, "#555");
        R(g, Lx + 2, by - 26, 36, 6, "#333"); ellipse(g, Lx + 14, by - 27, 9, 2, "#111"); R(g, Lx + 13, by - 28, 2, 1, "#d8402e");
        R(g, Lx + 28, by - 30, 2, 6, "#bbb"); R(g, Lx + 24, by - 30, 6, 1, "#bbb");
        // ラジカセ
        shadow(Rx + 4, 40);
        R(g, Rx + 4, by - 22, 40, 22, "#3a3a40"); R(g, Rx + 5, by - 21, 38, 1, "#5a5a64");
        ellipse(g, Rx + 13, by - 10, 6, 6, "#111"); ellipse(g, Rx + 35, by - 10, 6, 6, "#111");
        R(g, Rx + 19, by - 18, 10, 6, "#9be564"); R(g, Rx + 8, by - 28, 32, 2, "#888"); pole(Rx + 8, by - 28, by - 22, "#888"); pole(Rx + 38, by - 28, by - 22, "#888");
        break;
      }
      case "pop": {
        // マイクスタンド
        shadow(Lx + 8, 24);
        pole(Lx + 18, by - 46, by); R(g, Lx + 10, by - 2, 18, 2, "#3a3a3a");
        R(g, Lx + 16, by - 54, 6, 8, "#bbb"); R(g, Lx + 17, by - 53, 4, 3, "#eee");
        // 風船（ハート）
        for (const [hx, hy, c] of [[Rx + 14, by - 58, "#ff7ac0"], [Rx + 28, by - 50, "#ffd0e4"], [Rx + 22, by - 66, "#e04a8a"]]) {
          R(g, hx, hy, 4, 3, c); R(g, hx + 5, hy, 4, 3, c); R(g, hx - 1, hy + 2, 11, 3, c); R(g, hx + 1, hy + 5, 7, 2, c); R(g, hx + 3, hy + 7, 3, 2, c);
          R(g, hx + 4, hy + 9, 1, by - hy - 13, "#bbbbbb");
        }
        R(g, Rx + 18, by - 6, 14, 6, "#e2e2e2");
        break;
      }
      case "electronic": {
        // シンセサイザー（台の上）
        shadow(Lx, 44);
        R(g, Lx, by - 22, 44, 3, "#3a3a3a"); pole(Lx + 4, by - 19, by); pole(Lx + 38, by - 19, by);
        R(g, Lx - 2, by - 32, 48, 10, "#2a2a2a"); R(g, Lx, by - 27, 44, 4, "#f4f1e6");
        for (let k = 0; k < 11; k++) R(g, Lx + 1 + k * 4, by - 27, 2, 2, "#1a1a1a");
        for (let k = 0; k < 6; k++) R(g, Lx + 2 + k * 7, by - 31, 3, 2, "#666");
        // つまみとケーブルの箱
        shadow(Rx + 6, 36);
        R(g, Rx + 6, by - 40, 36, 40, "#22262e"); R(g, Rx + 7, by - 39, 34, 1, "#3a4050");
        for (let k = 0; k < 12; k++) R(g, Rx + 10 + (k % 4) * 8, by - 34 + Math.floor(k / 4) * 10, 3, 3, "#8a8a9a");
        for (const [a, b, c] of [[Rx + 11, by - 30, "#ff4040"], [Rx + 27, by - 20, "#3ae8ff"], [Rx + 19, by - 10, "#e2b84a"]]) { for (let k = 0; k < 8; k++) R(g, a + k, b + Math.round(Math.sin(k / 2) * 3), 1, 1, c); }
        break;
      }
      case "folk": {
        // 干し草
        shadow(Lx, 40);
        R(g, Lx, by - 20, 40, 20, "#c9a24a"); R(g, Lx, by - 20, 40, 2, "#e2c46a");
        for (let k = 0; k < 18; k++) R(g, Lx + (k * 7) % 38, by - 18 + (k * 5) % 16, 3, 1, "#a8842e");
        R(g, Lx + 8, by - 20, 2, 20, "#8a6a2a"); R(g, Lx + 30, by - 20, 2, 20, "#8a6a2a");
        // ランタンと、立てかけたギター
        shadow(Rx + 4, 40);
        R(g, Rx + 6, by - 14, 10, 14, "#3a3a3a"); R(g, Rx + 7, by - 12, 8, 10, "#ffd47a"); R(g, Rx + 9, by - 18, 4, 4, "#3a3a3a");
        acoustic(g, Rx + 34, by, "#b07a3a");
        break;
      }
      case "reggae": {
        // 積んだスピーカー
        shadow(Lx, 36);
        for (const yy of [by - 22, by - 42]) { R(g, Lx, yy, 36, 20, "#1b1b1f"); R(g, Lx + 2, yy + 2, 32, 16, "#2c2c33"); ellipse(g, Lx + 18, yy + 10, 6, 6, "#111"); }
        R(g, Lx, by - 44, 36, 2, "#d8402e");
        // ヤシの鉢
        shadow(Rx + 14, 22);
        R(g, Rx + 16, by - 14, 18, 14, "#b0603a"); R(g, Rx + 15, by - 15, 20, 3, "#c87a4a");
        pole(Rx + 24, by - 40, by - 14, "#7a5a2a");
        for (const [dx, dy, w] of [[-14, -44, 14], [2, -46, 14], [-10, -50, 10], [0, -52, 12], [-6, -40, 8], [4, -40, 10]]) R(g, Rx + 25 + dx, by + dy, w, 2, "#2e8a3a");
        break;
      }
      case "classical": {
        // 譜面台
        shadow(Lx + 6, 24);
        pole(Lx + 17, by - 32, by); R(g, Lx + 8, by - 2, 20, 2, "#3a3a3a");
        R(g, Lx + 6, by - 46, 24, 16, "#2a2a2a"); R(g, Lx + 8, by - 45, 20, 13, "#f4f1e6");
        for (let k = 0; k < 4; k++) { R(g, Lx + 9, by - 43 + k * 3, 18, 1, "#888"); R(g, Lx + 10 + k * 4, by - 44 + k * 3, 2, 2, "#222"); }
        // チェロ
        shadow(Rx + 14, 22);
        R(g, Rx + 22, by - 64, 2, 22, "#2a1d14"); R(g, Rx + 20, by - 66, 6, 4, "#2a1d14");
        R(g, Rx + 14, by - 44, 18, 14, "#8a3a1a"); R(g, Rx + 16, by - 30, 14, 4, "#8a3a1a"); R(g, Rx + 12, by - 26, 22, 18, "#8a3a1a");
        R(g, Rx + 15, by - 42, 3, 1, "#b85a2a"); R(g, Rx + 20, by - 22, 1, 4, "#1a1a1a"); R(g, Rx + 25, by - 22, 1, 4, "#1a1a1a");
        R(g, Rx + 22, by - 8, 2, 8, "#555");
        break;
      }
    }
    roomExtras(g, id, Lx, Rx, by, shadow, pole);
    // 右の壁の貼り物（ジャンルの印のポスター）
    const px0 = X0 + WW - 46, py0 = 52;
    R(g, px0 + 1, py0 + 1, 30, 40, "#00000030"); // 壁に落ちる影（明かりは左の窓から）
    R(g, px0 - 1, py0 - 1, 30, 40, "#2a1a0e"); R(g, px0, py0, 28, 38, "#f4f1e6"); R(g, px0 + 24, py0 + 34, 4, 4, "#d8d2c0"); // 角のめくれ
    const A = (ROOM_LOOK[id] || FALLBACK_LOOK).accent;
    R(g, px0 + 2, py0 + 2, 24, 24, shade(A, -0.2));
    switch (id) {
      case "rock": for (let k = 0; k < 10; k++) R(g, px0 + 16 - k + (k > 5 ? 6 : 0), py0 + 4 + k * 2, 4, 2, "#f2e030"); break; // いなずま
      case "blues": ellipse(g, px0 + 14, py0 + 13, 7, 7, "#f4f1e6"); ellipse(g, px0 + 17, py0 + 11, 6, 6, shade(A, -0.2)); break; // 月
      case "jazz": R(g, px0 + 10, py0 + 6, 3, 14, "#1a1a1a"); ellipse(g, px0 + 8, py0 + 20, 4, 3, "#1a1a1a"); R(g, px0 + 13, py0 + 6, 6, 3, "#1a1a1a"); break; // 音符
      case "soul": ellipse(g, px0 + 14, py0 + 14, 10, 10, "#1a1a1a"); ellipse(g, px0 + 14, py0 + 14, 3, 3, "#e2b84a"); break; // レコード
      case "hiphop": R(g, px0 + 5, py0 + 9, 18, 10, "#2a2a2a"); ellipse(g, px0 + 9, py0 + 14, 3, 3, "#9be564"); ellipse(g, px0 + 19, py0 + 14, 3, 3, "#9be564"); break;
      case "pop": for (let k = 0; k < 7; k++) R(g, px0 + 14 - k, py0 + 6 + k * 2, k * 2 + 1, 2, "#fff4a0"); break; // 星
      case "electronic": for (let k = 0; k < 22; k++) R(g, px0 + 3 + k, py0 + 14 + Math.round(Math.sin(k / 2) * 6), 1, 2, "#3ae8ff"); break; // 波
      case "folk": for (let k = 0; k < 10; k++) R(g, px0 + 14 - k, py0 + 8 + k * 1.6, k * 2, 2, "#5a7a4a"); break; // 山
      case "reggae": ellipse(g, px0 + 14, py0 + 14, 7, 7, "#f2c230"); for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; R(g, px0 + 13 + Math.round(Math.cos(a) * 10), py0 + 13 + Math.round(Math.sin(a) * 10), 2, 2, "#f2c230"); } break; // 太陽
      case "classical": for (let k = 0; k < 5; k++) R(g, px0 + 5, py0 + 6 + k * 4, 18, 1, "#f4f1e6"); R(g, px0 + 9, py0 + 12, 3, 3, "#f4f1e6"); R(g, px0 + 16, py0 + 16, 3, 3, "#f4f1e6"); break; // 五線
    }
    R(g, px0 + 3, py0 + 29, 22, 2, "#7f8c8d"); R(g, px0 + 3, py0 + 33, 16, 2, "#7f8c8d");
    R(g, px0 + 13, py0 - 2, 3, 3, "#8a1a14"); R(g, px0 + 13, py0 - 2, 2, 2, "#e8443a");
  }
  // 教室ごとに足した小物（1教室に2つまで。指示書 086）と、今ある楽器の照り。どれも置き物の上か、その足もと
  function roomExtras(g, id, Lx, Rx, by, shadow, pole) {
    const pn = PX().pen(g), { P, O, Ln } = pn;
    switch (id) {
      case "rock": // アンプの上のドラムスティック2本、床に巻いたケーブル
        Ln(Lx + 6, by - 42, Lx + 26, by - 45, "#e8c88a", 2); Ln(Lx + 8, by - 45, Lx + 28, by - 41, "#d8b070", 2); R(g, Lx + 26, by - 45, 2, 2, "#f4e0b0");
        for (const r0 of [6, 4]) { O(Lx + 52, by - 2, r0, 2, "#111"); O(Lx + 52, by - 2, r0 - 1, 1, "#3a3a3a"); }
        R(g, Lx + 4, by - 39, 26, 1, "#55555f"); break;
      case "blues": // 丸いすの上の中折れ帽、木の箱の上の金属のスライド（指にはめる管）
        R(g, Rx + 6, by - 21, 18, 2, "#3a2a1e"); R(g, Rx + 9, by - 26, 12, 5, "#4a3626"); R(g, Rx + 9, by - 23, 12, 1, "#8a2a24"); R(g, Rx + 10, by - 26, 4, 1, "#6a5040");
        R(g, Lx + 22, by - 24, 3, 4, "#c9ccd1"); R(g, Lx + 22, by - 24, 1, 4, "#ffffff"); break;
      case "jazz": // ピアノの上のメトロノームと、譜面台の楽譜
        P([[Lx + 32, by - 40], [Lx + 40, by - 40], [Lx + 37, by - 52], [Lx + 35, by - 52]], "#5a3a20"); R(g, Lx + 36, by - 50, 1, 9, "#e2c06a"); R(g, Lx + 33, by - 41, 6, 1, "#8a5a3a");
        R(g, Lx + 8, by - 34, 18, 10, "#f4f1e6"); for (let k = 0; k < 3; k++) R(g, Lx + 9, by - 32 + k * 3, 16, 1, "#8a8a80"); R(g, Lx + 12, by - 31, 2, 2, "#222"); R(g, Lx + 19, by - 28, 2, 2, "#222");
        R(g, Lx + 2, by - 37, 18, 1, "#5a4a44"); break; // ピアノのふたの照り
      case "soul": // 床の舞台用ライトと、レコード箱の上のタンバリン
        shadow(Lx + 44, 12); R(g, Lx + 46, by - 6, 2, 6, "#3a3a3a"); P([[Lx + 42, by - 14], [Lx + 52, by - 16], [Lx + 53, by - 8], [Lx + 43, by - 6]], "#2a2a2a"); O(Lx + 52, by - 12, 2, 3, "#fff2c0");
        O(Lx + 24, by - 20, 7, 2, "#c9975a"); O(Lx + 24, by - 20, 5, 1, "#e8d8b0"); for (const dx of [-6, -2, 2, 6]) R(g, Lx + 24 + dx, by - 21, 1, 2, "#e2b84a"); break;
      case "hiphop": // スプレーの缶3本と、ラジカセの前のスニーカー
        for (const [k, c] of [[0, "#9be564"], [1, "#e04ad0"], [2, "#3ae8ff"]]) { const x = Lx + 44 + k * 4; R(g, x, by - 10, 3, 10, c); R(g, x, by - 12, 3, 2, "#c9c9c9"); R(g, x, by - 10, 1, 10, shade(c, 0.3)); }
        for (const x of [Rx + 10, Rx + 24]) { R(g, x, by - 4, 11, 4, "#f4f1e6"); R(g, x, by - 6, 6, 2, "#f4f1e6"); R(g, x, by - 1, 11, 1, "#d8402e"); R(g, x + 2, by - 5, 2, 1, "#2a2a2a"); }
        break;
      case "pop": // 床のペンライト2本と、マイクスタンドのリボン
        for (const [x, c] of [[Lx + 36, "#ff7ac0"], [Lx + 42, "#7ad8ff"]]) { R(g, x, by - 3, 8, 2, "#e8e8e8"); R(g, x + 8, by - 3, 4, 2, c); g.globalAlpha = 0.35; O(x + 10, by - 2, 4, 3, c); g.globalAlpha = 1; }
        R(g, Lx + 15, by - 44, 4, 3, "#ff7ac0"); R(g, Lx + 21, by - 44, 4, 3, "#ff7ac0"); R(g, Lx + 18, by - 43, 3, 2, "#e04a8a"); R(g, Lx + 18, by - 41, 1, 5, "#ff7ac0"); R(g, Lx + 21, by - 41, 1, 4, "#ff7ac0"); break;
      case "electronic": // シンセの台にかけたヘッドホンと、箱の上の小さなパッド
        R(g, Lx + 40, by - 20, 2, 6, "#2a2a2a"); R(g, Lx + 44, by - 20, 2, 6, "#2a2a2a"); R(g, Lx + 40, by - 22, 6, 2, "#2a2a2a"); R(g, Lx + 38, by - 16, 4, 5, "#1a1a1a"); R(g, Lx + 44, by - 16, 4, 5, "#1a1a1a"); R(g, Lx + 39, by - 15, 1, 3, "#3ae8ff");
        R(g, Rx + 10, by - 46, 22, 6, "#2a2e38"); for (let k = 0; k < 8; k++) R(g, Rx + 11 + (k % 4) * 5, by - 45 + Math.floor(k / 4) * 3, 4, 2, k % 3 ? "#4a5060" : "#e2b84a"); break;
      case "folk": // 干し草の上の麦わら帽子と、ハーモニカ
        O(Lx + 20, by - 21, 11, 2, "#e8c870"); O(Lx + 20, by - 23, 6, 3, "#e8c870"); R(g, Lx + 14, by - 22, 12, 1, "#8a2a24"); R(g, Lx + 15, by - 25, 4, 1, "#f8e0a0");
        R(g, Lx + 30, by - 23, 9, 3, "#c0c0c0"); R(g, Lx + 30, by - 23, 9, 1, "#e8e8e8"); break;
      case "reggae": // 床のボンゴと、スピーカーの上の3色の毛糸の帽子
        for (const [x, r0] of [[Lx + 44, 5], [Lx + 54, 4]]) { R(g, x - r0, by - 10, r0 * 2, 10, "#8a5a30"); R(g, x - r0, by - 10, 1, 10, "#a87a44"); O(x, by - 10, r0, 1.5, "#e8dcc0"); R(g, x - r0, by - 6, r0 * 2, 1, "#c9a24a"); }
        for (const [k, c] of [[0, "#2e8a3e"], [1, "#e8c83a"], [2, "#c8382e"]]) R(g, Lx + 10, by - 50 + k * 2, 16, 2, c); O(Lx + 18, by - 51, 7, 2, "#2e8a3e"); break;
      case "classical": // ケースの上のバイオリンと、譜面台の足もとのメトロノーム
        shadow(Rx - 14, 22); R(g, Rx - 16, by - 6, 24, 6, "#2a1a14"); R(g, Rx - 16, by - 6, 24, 1, "#4a3020"); O(Rx - 8, by - 9, 5, 3, "#a8501e"); O(Rx - 1, by - 9, 4, 3, "#a8501e"); R(g, Rx + 2, by - 10, 8, 2, "#2a1d14"); R(g, Rx - 9, by - 11, 2, 1, "#e8a05a");
        P([[Lx + 34, by], [Lx + 42, by], [Lx + 39, by - 12], [Lx + 37, by - 12]], "#5a3a20"); R(g, Lx + 38, by - 11, 1, 9, "#e2c06a");
        R(g, Rx + 15, by - 42, 2, 1, "#c87a3a"); R(g, Rx + 13, by - 24, 2, 1, "#c87a3a"); break; // チェロの照り
    }
  }
  // 立てかけたアコースティックギター（半ドット）。(x, by) はギターの下の端
  function acoustic(g, x, by, c) {
    const d = shade(c, -0.3);
    R(g, x - 9, by - 18, 18, 16, OUT); R(g, x - 8, by - 17, 16, 14, c);
    R(g, x - 7, by - 28, 14, 11, OUT); R(g, x - 6, by - 27, 12, 10, c);
    ellipse(g, x, by - 17, 3, 3, "#2a1d14");
    R(g, x - 1, by - 50, 3, 23, "#5a3a20"); R(g, x - 2, by - 56, 5, 6, "#2a1d14");
    R(g, x - 4, by - 9, 8, 2, d); R(g, x - 7, by - 16, 2, 10, shade(c, 0.2));
  }

  // 動かない絵を下書きにする: bg（壁・黒板・床・置き物）、chairs（いす。生徒の後ろ）、desks（机と教卓。生徒の前）
  function buildRoomLayers() {
    const jp = data.edition === "jp";
    const part = partOfDay(jst().hour);
    const key = [room.id, data.edition, canvas.width, canvas.height, DOT, ROWS, COLS, room.ox, room.oy, part].join("|");
    if (room.layers && room.layers.key === key) return room.layers;
    const t0 = performance.now();
    try { return buildRoomLayers0(jp, part, key); } finally { ROOM_PERF.build += performance.now() - t0; ROOM_PERF.builds++; }
  }
  function buildRoomLayers0(jp, part, key) {
    const P = ROOM_LOOK[room.id] || FALLBACK_LOOK;
    const X0 = room.ox * 2, WW = ROOM_W * 2, HH = roomH() * 2, Y0 = room.oy * 2;
    const bg = layer(), ch = layer(), dk = layer();
    // ---- 背景
    let g = bg.g;
    R(g, 0, 0, canvas.width, canvas.height, "#2b2219");
    g.translate(0, Y0);
    // 上の壁（題の札の後ろ）と回り縁
    R(g, X0, 0, WW, BOARD_Y * 2, "#efe6cf"); R(g, X0, BOARD_Y * 2 - 4, WW, 2, "#d8caa8"); R(g, X0, BOARD_Y * 2 - 2, WW, 2, "#8a6a4a");
    // 壁
    wallPattern(g, room.id, X0, BOARD_Y * 2, WW, (WAIN_Y - BOARD_Y) * 2, P);
    // 腰壁（日本の学校は緑）
    const wain = jp ? "#7f9a78" : P.wain, wD = shade(wain, -0.25), wL = shade(wain, 0.2);
    const wy = WAIN_Y * 2;
    R(g, X0, wy, WW, (FLOOR_Y - WAIN_Y) * 2, wain);
    R(g, X0, wy, WW, 2, wL); R(g, X0, wy + 2, WW, 1, wD);
    for (let x = X0 + 10; x < X0 + WW; x += 40) { R(g, x, wy + 4, 1, 10, wD); R(g, x + 1, wy + 4, 1, 10, wL); g.globalAlpha = 0.45; grain(g, x + 2, wy + 4, 38, 10, wD, x + hash(room.id), 2); g.globalAlpha = 1; }
    { const r0 = rng(hash(room.id) + 3); for (let k = 0; k < WW / 50; k++) { g.globalAlpha = 0.3; scuff(g, X0 + Math.floor(r0() * WW), wy + 9 + Math.floor(r0() * 5), 3 + Math.floor(r0() * 5), (r0() - 0.5) * 0.5, "#000", null); g.globalAlpha = 1; } } // こすれた跡
    R(g, X0, FLOOR_Y * 2 - 2, WW, 2, wD);
    // 床（板張り。手前ほど板が太い）
    const fy = FLOOR_Y * 2, fl = P.floor, flD = shade(fl, -0.2), flL = shade(fl, 0.14);
    R(g, X0, fy, WW, HH - fy, fl);
    let gp = 6, row = 0;
    for (let y = fy + 3; y < HH; y += Math.round(gp), row++) {
      R(g, X0, y, WW, 1, flD); R(g, X0, y + 1, WW, 1, flL + "90");
      const off = (row * 41) % 70;
      for (let x = X0 + off; x < X0 + WW; x += 70 + (row % 3) * 10) R(g, x, y - Math.round(gp) + 1, 1, Math.round(gp) - 1, flD);
      gp += 0.9;
    }
    const r = rng(hash(room.id));
    // 床の傷: 細い斜めの線と明るいすり跡（四角に見えないように。指示書 086）、板の色むら
    for (let k = 0; k < WW / 16; k++) { const fx = X0 + Math.floor(r() * WW), fy2 = fy + 6 + Math.floor(r() * (HH - fy - 8)); g.globalAlpha = 0.16; scuff(g, fx, fy2, 3 + Math.floor(r() * 8), (r() - 0.5) * 0.6, "#000", null); g.globalAlpha = 0.08; scuff(g, fx + 1, fy2 - 1, 2 + Math.floor(r() * 4), 0, "#fff", null); g.globalAlpha = 1; }
    // 窓から床に落ちる光
    g.fillStyle = SKY[part].pool;
    g.beginPath(); g.moveTo(X0, fy + 4); g.lineTo(X0 + 40, fy + 4); g.lineTo(X0 + 110, HH); g.lineTo(X0, HH); g.closePath(); g.fill();
    // 窓（左の壁）と、右の壁の時計
    roomWindow(g, X0 + 12, 30, 30, 58, P, jp, part);
    clockFace(g, X0 + WW - 30, 34);
    // 黒板（木の枠、緑の面、チョークの粉のあと、チョーク受け）
    const bx0 = X0 + 56, bx1 = X0 + WW - 56, byT = BOARD_Y * 2, byB = BOARD_B * 2;
    R(g, bx0 - 2, byT - 2, bx1 - bx0 + 4, byB - byT + 4, "#2a1a0e");
    R(g, bx0, byT, bx1 - bx0, byB - byT, "#6b4a2b"); R(g, bx0, byT, bx1 - bx0, 2, "#8e6640"); R(g, bx0, byB - 2, bx1 - bx0, 2, "#4a321c");
    g.globalAlpha = 0.5; grain(g, bx0 + 2, byT + 1, bx1 - bx0 - 4, 4, "#4a321c", 31, 2); grain(g, bx0 + 2, byB - 6, bx1 - bx0 - 4, 4, "#4a321c", 37, 1); g.globalAlpha = 1; // 枠の木目
    R(g, bx0 + 1, byT + 2, 1, byB - byT - 4, "#8e6640"); R(g, bx1 - 2, byT + 2, 1, byB - byT - 4, "#4a321c"); // 枠の左は明るく、右は暗く
    const sx0 = bx0 + 6, sx1 = bx1 - 6, sy0 = byT + 6, sy1 = byB - 6;
    R(g, sx0, sy0, sx1 - sx0, sy1 - sy0, C.board);
    R(g, sx0, sy0, sx1 - sx0, 3, C.boardDark);
    const rr = rng(77 + hash(room.id));
    for (let k = 0; k < 18; k++) { const w = 10 + Math.floor(rr() * 30); R(g, sx0 + Math.floor(rr() * (sx1 - sx0 - w)), sy0 + 4 + Math.floor(rr() * (sy1 - sy0 - 8)), w, 1 + Math.floor(rr() * 2), "rgba(255,255,255,.035)"); }
    // 黒板消しで消したあと（横に弧を描くようにうすく残る）
    for (let k = 0; k < 6; k++) { const cx0 = sx0 + 20 + Math.floor(rr() * (sx1 - sx0 - 60)), cy0 = sy0 + 10 + Math.floor(rr() * (sy1 - sy0 - 24)), ww = 26 + Math.floor(rr() * 20); for (let q = 0; q < ww; q++) R(g, cx0 + q, cy0 + Math.round(Math.sin((q / ww) * Math.PI) * -3), 1, 4, "rgba(255,255,255,.03)"); }
    R(g, bx0 - 4, byB - 4, bx1 - bx0 + 8, 4, "#4a321c"); R(g, bx0 - 4, byB - 4, bx1 - bx0 + 8, 1, "#8e6640");
    for (const [cx, c] of [[bx0 + 20, "#f4f1e6"], [bx0 + 28, "#f4f1e6"], [bx0 + 36, "#e85a4a"], [bx0 + 44, "#f2d24a"]]) { R(g, cx, byB - 6, 6, 2, c); R(g, cx, byB - 6, 6, 1, shade(c, 0.3)); }
    for (let k = 0; k < 14; k++) R(g, bx0 + 8 + Math.floor(rr() * (bx1 - bx0 - 16)), byB - 3, 1, 1, "#f4f1e6aa"); // 粉受けのチョークの粉
    // 教壇（先生が立つ段）
    R(g, bx0 - 8, 120, bx1 - bx0 + 16, 10, "#a87a4a"); R(g, bx0 - 8, 120, bx1 - bx0 + 16, 2, "#c9975a");
    R(g, bx0 - 8, 130, bx1 - bx0 + 16, 8, "#7a5230"); R(g, bx0 - 8, 137, bx1 - bx0 + 16, 1, "#4a321c");
    for (let x = bx0; x < bx1; x += 50) { R(g, x, 120, 1, 10, "#8a5a30"); g.globalAlpha = 0.4; grain(g, x + 2, 122, 46, 7, "#8a5a30", x, 2); g.globalAlpha = 1; }
    // 右の壁のドア（入口）
    const dx = X0 + WW - 8;
    R(g, dx, HH - 84, 8, 84, "#4a321c"); R(g, dx + 2, HH - 80, 6, 80, "#7a5230"); R(g, dx + 2, HH - 80, 1, 80, "#9a7250"); R(g, dx + 3, HH - 70, 4, 24, "#bfe6f8"); R(g, dx + 3, HH - 70, 1, 24, "#ffffff"); R(g, dx + 3, HH - 30, 2, 6, "#e2b84a"); R(g, dx + 3, HH - 30, 1, 2, "#fff3c0");
    R(g, dx + 2, HH - 10, 6, 8, "#5a3a20"); g.globalAlpha = 0.3; scuff(g, dx + 3, HH - 7, 4, 0.2, "#000", null); g.globalAlpha = 1; // 下の蹴り板
    // 置き物と貼り物
    roomProps(g, room.id, X0, WW, jp);
    // 日本の学校: 腰壁の上に書道の半紙（筆で円を描いたもの。字ではない）を2枚
    if (jp) {
      for (const sx of [X0 + 6, X0 + 30]) {
        R(g, sx, 98, 20, 18, "#f8f6ee"); R(g, sx, 98, 20, 1, "#d8d2c0");
        // 円を一筆で描いた形（円相）
        for (let k = 0; k < 26; k++) { const a = -1.2 + (k / 26) * Math.PI * 1.8, w = k < 20 ? 2 : 1; R(g, sx + 10 + Math.round(Math.cos(a) * 6), 107 + Math.round(Math.sin(a) * 6), w, w, "#1a1a1a"); }
        R(g, sx + 3, 113, 3, 2, "#c0392b");
      }
    }
    // 夕方と夜は少し暗く
    const dark = SKY[part].dark;
    if (dark) { g.fillStyle = `rgba(12,16,40,${dark * 0.5})`; g.fillRect(X0, 0, WW, HH); }
    // ---- いす（生徒の後ろ）と机（生徒の前）
    for (let rr2 = 0; rr2 < ROWS; rr2++) for (let c = 0; c < COLS; c++) {
      const sp = seatPos(rr2, c), X = sp.x * 2, Y = sp.y * 2;
      g = ch.g; g.setTransform(DOT / 2, 0, 0, DOT / 2, 0, Y0 * DOT / 2);
      // いすの背もたれ（肩の後ろから両わきがのぞく）と、パイプの脚
      g.globalAlpha = 0.22; ellipse(g, X + 3, Y + 17, 22, 2, "#000"); g.globalAlpha = 1; // 机といすの床の影（右へ少しずれる）
      R(g, X - 18, Y - 36, 36, 12, OUT); R(g, X - 17, Y - 35, 34, 10, "#9c6f40"); R(g, X - 17, Y - 35, 34, 2, "#c9975a"); R(g, X - 17, Y - 27, 34, 2, "#7a5230");
      g.globalAlpha = 0.5; grain(g, X - 16, Y - 33, 32, 6, "#7a5230", X + Y, 2); g.globalAlpha = 1; // 背もたれの木目
      R(g, X - 17, Y - 24, 2, 20, "#7a7f86"); R(g, X + 15, Y - 24, 2, 20, "#7a7f86"); R(g, X - 17, Y - 24, 1, 20, "#a0a6ae"); R(g, X + 16, Y - 24, 1, 20, "#5a5f66");
      g = dk.g; g.setTransform(DOT / 2, 0, 0, DOT / 2, 0, Y0 * DOT / 2);
      R(g, X - 21, Y - 2, 42, 14, OUT);
      R(g, X - 20, Y - 1, 40, 4, "#d6a56a"); R(g, X - 20, Y - 1, 40, 1, "#e8c08a"); // 天板
      g.globalAlpha = 0.35; grain(g, X - 19, Y, 38, 3, "#a87a44", X * 3 + Y, 1); g.globalAlpha = 1; R(g, X - 18, Y, 8, 1, "#f4d8a8"); // 天板の木目と、左からの照り
      if (hash(`${rr2}|${c}|${room.id}`) % 4 === 0) { g.globalAlpha = 0.5; scuff(g, X + 2 + (hash(`${c}${rr2}`) % 10), Y + 1, 5, 0.2, "#7a5230", null); g.globalAlpha = 1; } // 使い込んだ傷
      R(g, X - 20, Y + 3, 40, 8, "#9c6f40"); R(g, X - 16, Y + 4, 32, 4, "#6b4a2b"); R(g, X - 16, Y + 4, 32, 1, "#4a321c"); // 前の板と物入れ
      R(g, X - 19, Y + 11, 3, 5, "#7a7f86"); R(g, X + 16, Y + 11, 3, 5, "#7a7f86"); R(g, X - 19, Y + 11, 1, 5, "#a0a6ae"); R(g, X + 18, Y + 11, 1, 5, "#5a5f66");
      R(g, X - 20, Y + 15, 40, 2, "rgba(0,0,0,.18)");
    }
    // 教卓
    g = dk.g; g.setTransform(DOT / 2, 0, 0, DOT / 2, 0, Y0 * DOT / 2);
    const cx = X0 + WW / 2;
    R(g, cx - 46, 110, 92, 28, OUT); R(g, cx - 45, 111, 90, 5, "#c9975a"); R(g, cx - 45, 111, 90, 1, "#e0b37a");
    R(g, cx - 45, 116, 90, 21, "#8a5a30"); R(g, cx - 38, 119, 76, 15, "#7a4a24"); R(g, cx - 38, 119, 76, 1, "#5a3418");
    // 教卓の木目、左の照りと右の影、前の板の飾りの溝（指示書 086）
    g.globalAlpha = 0.45; grain(g, cx - 44, 112, 88, 3, "#a87a44", 91, 1); grain(g, cx - 37, 121, 74, 12, "#5a3418", 93, 3); g.globalAlpha = 1;
    R(g, cx - 45, 116, 2, 21, "#a8783e"); R(g, cx + 42, 116, 3, 21, "#5a3418");
    R(g, cx - 38, 133, 76, 1, "#9a6a3a"); R(g, cx - 2, 121, 4, 2, "#c9a24a"); // 前の板の下のふちと、取っ手
    R(g, cx - 30, 106, 22, 5, "#2e4a8a"); R(g, cx - 30, 106, 22, 1, "#4a6aaa"); // 出席簿
    R(g, cx + 14, 107, 14, 4, "#f4f1e6"); R(g, cx + 16, 105, 3, 2, "#f4f1e6"); R(g, cx + 21, 105, 3, 2, "#e85a4a"); // チョークの箱
    R(g, cx - 30, 106, 1, 5, "#1e3a6a"); R(g, cx - 9, 107, 1, 4, "#1e3a6a"); R(g, cx - 28, 108, 18, 1, "#f4f1e6"); // 出席簿の背と紙の端
    R(g, cx - 2, 108, 10, 3, "#e8c06a"); R(g, cx - 2, 108, 10, 1, "#f8e0a0"); R(g, cx + 6, 107, 3, 1, "#d8402e"); // 鉛筆
    room.layers = { key, bg: bg.cv, chairs: ch.cv, desks: dk.cv };
    return room.layers;
  }

  // 動く絵: 時計の針、置き物の光
  function roomLive(g, t) {
    const X0 = room.ox * 2, WW = ROOM_W * 2;
    const { hour } = jst(), m = new Date().getMinutes();
    const cx = X0 + WW - 30, cy = 34;
    const hand = (a, len, c) => { for (let k = 0; k <= len; k++) R(g, cx + Math.round(Math.sin(a) * k), cy - Math.round(Math.cos(a) * k), 1, 1, c); };
    hand(((hour % 12) + m / 60) / 12 * Math.PI * 2, 4, "#222"); hand((m / 60) * Math.PI * 2, 6, "#222");
    const fy = FLOOR_Y * 2, by = fy + 26, Lx = X0 + 6, Rx = X0 + WW - 52;
    const blink = ((t / 400) | 0) % 2;
    switch (room.id) {
      case "electronic":
        for (let k = 0; k < 4; k++) R(g, Rx + 10 + k * 8, by - 4, 2, 2, (blink + k) % 2 ? "#40ff60" : "#1a3a1a");
        R(g, Lx + 40, by - 31, 2, 2, blink ? "#ff4040" : "#40ff60");
        break;
      case "soul": {
        // 天井のミラーボールと光の粒
        const mx = X0 + 30, my = 14;
        R(g, mx, 0, 1, my - 6, "#555"); ellipse(g, mx, my, 6, 6, "#c8ccd2");
        for (let k = 0; k < 6; k++) R(g, mx - 4 + ((k * 3) % 8), my - 4 + ((k * 5) % 8), 2, 2, (k + blink) % 2 ? "#ffffff" : "#8a8e96");
        for (let k = 0; k < 10; k++) { const a = t / 1500 + k * 0.63; R(g, X0 + 20 + ((Math.sin(a) + 1) / 2) * (WW - 40), 24 + ((k * 37) % 90), 2, 2, ["#e04ad0", "#ffffff", "#e2b84a"][k % 3] + "aa"); }
        break;
      }
      case "blues": {
        const mx = X0 + 30;
        R(g, mx, 0, 1, 10, "#333"); R(g, mx - 3, 10, 7, 7, "#4a7cff"); R(g, mx - 2, 11, 5, 5, blink ? "#9ab8ff" : "#7a9cff");
        break;
      }
      case "pop": {
        const a = (Math.sin(t / 1200) + 1) / 2;
        g.fillStyle = "rgba(255,240,200,.08)"; g.beginPath(); g.moveTo(Lx + 18, by - 54); g.lineTo(X0 + 60 + a * 120, 26); g.lineTo(X0 + 90 + a * 120, 26); g.closePath(); g.fill();
        break;
      }
      case "folk": R(g, Rx + 8, by - 10, 6, 6, blink ? "#fff0a0" : "#ffd47a"); break;
      case "classical": {
        // 天井のシャンデリア
        const mx = X0 + 30;
        R(g, mx, 0, 1, 8, "#8a7050"); R(g, mx - 8, 8, 17, 2, "#c9a25a");
        for (const k of [-8, -3, 2, 7]) { R(g, mx + k, 4, 1, 4, "#c9a25a"); R(g, mx + k, 2, 1, 2, blink && k % 2 ? "#fff4c0" : "#ffe08a"); }
        break;
      }
    }
  }

  // 黒板の線をチョークらしく（半ドットの細い線。ところどころかすれる）
  function chalkDot(g, x, y, k) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(k + 1, 2246822519)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; h = ((h ^ (h >>> 16)) >>> 0) % 100;
    if (h < 4) return;
    g.fillStyle = h < 22 ? "rgba(244,241,230,.6)" : "rgba(244,241,230,.95)";
    g.fillRect(x, y, 1, 1);
  }

  function drawClassroom(now) {
    const ox = room.ox;
    const Ls = buildRoomLayers();
    let pt = performance.now();
    const D = DOT, oyPx = room.oy * D;
    const toDot = () => ctx.setTransform(D, 0, 0, D, 0, oyPx); // ドットの座標
    const toHalf = () => ctx.setTransform(D / 2, 0, 0, D / 2, 0, oyPx); // 半ドットの座標
    const toPx = () => ctx.setTransform(1, 0, 0, 1, 0, 0);
    toPx();
    ctx.drawImage(Ls.bg, 0, 0);
    toHalf();
    roomLive(ctx, now);
    // 先生が黒板に注目させている間は、黒板の縁が光る（指示書 068）
    if (room.glowUntil > room.clock) {
      const bx0 = ox * 2 + 56, bx1 = ox * 2 + ROOM_W * 2 - 56, a = 0.55 + 0.35 * Math.sin(room.clock * 6);
      ctx.fillStyle = `rgba(255,217,90,${a.toFixed(2)})`;
      for (const [x, y, w, h] of [[bx0 - 5, 15, bx1 - bx0 + 10, 3], [bx0 - 5, 106, bx1 - bx0 + 10, 3], [bx0 - 5, 15, 3, 94], [bx1 + 2, 15, 3, 94]]) ctx.fillRect(x, y, w, h);
    }
    pt = roomPart("bg", pt);
    // チョークの樹形図（先生が書いていく）。似ている人・メンバーは点線
    const T = room.teacher, tr = room.tree;
    const G = boardGeom();
    const erasing = T && T.mode === "erase";
    const sweep = erasing ? G.L - 6 + (G.W + 12) * Math.min(1, T.t / ERASE_S) : -1e9;
    let tip = null;
    if (tr) {
      tr.items.forEach((it, k) => {
        const st = NAME_S + k * (LINE_S + NAME_S);
        const part = Math.max(0, Math.min(1, (tr.e - st) / LINE_S));
        if (part > 0 && it.y != null) {
          // 折れ線を、長さの割合だけ引く（半ドットずつ）
          const pts = branch(G, it).map(([x, y]) => [Math.round(x * 2), Math.round(y * 2)]);
          let len = 0;
          for (let i = 1; i < pts.length; i++) len += Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]);
          let left = len * part, d = 0;
          for (let i = 1; i < pts.length && left > 0; i++) {
            const [x1, y1] = pts[i - 1], [x2, y2] = pts[i];
            const seg = Math.abs(x2 - x1) + Math.abs(y2 - y1);
            const u = Math.min(1, left / Math.max(0.001, seg));
            const n = Math.max(1, Math.round(seg * u));
            for (let j = 0; j <= n; j++, d++) {
              if (it.kind !== "influence" && d % 6 >= 4) continue; // 似ている人・メンバーは点線
              const xx = Math.round(x1 + ((x2 - x1) * u * j) / n), yy = Math.round(y1 + ((y2 - y1) * u * j) / n);
              if (xx / 2 >= sweep) chalkDot(ctx, xx, yy, k);
            }
            if (part < 1) tip = { x: (x1 + (x2 - x1) * u) / 2 };
            left -= seg;
          }
        }
        const ns = st + LINE_S;
        if (tr.e > ns && tr.e < ns + NAME_S && it.x != null) tip = { x: it.x };
      });
      if (tr.e < NAME_S) tip = { x: G.cx };
    }
    pt = roomPart("tree", pt);
    updateTreeLabels(G, sweep);
    pt = roomPart("labels", pt);
    // 黒板消し（消している間は先生が持って動かす）
    toHalf();
    const er = (x, y) => { R(ctx, x, y, 28, 8, OUT); R(ctx, x + 1, y + 1, 26, 3, "#3a5a9a"); R(ctx, x + 1, y + 4, 26, 3, "#d8c8a0"); R(ctx, x + 1, y + 6, 26, 1, "#ffffff55"); };
    if (erasing) er(Math.round(sweep * 2) - 14, 44 + Math.round(Math.sin(T.t * 14) * 12));
    else er((ox + ROOM_W) * 2 - 120, 100);
    // 先生（書いている間はチョークの先へ、消している間は黒板消しと一緒に動く。話すときは樹形図の真ん中に立つ）
    if (T) {
      const target = room.holdT && T.x ? T.x : erasing ? Math.max(G.L, Math.min(G.Rr, sweep)) : T.mode === "write" && tip ? tip.x - 6 : G.cx;
      const px0 = T.x || target;
      T.x = T.x ? T.x + (target - T.x) * 0.12 : target;
      const moving = Math.abs(T.x - px0) > 0.08;
      if (moving) { T.stepT = (T.stepT || 0) + 1; if (T.stepT > 6) { T.stepT = 0; T.step = (T.step || 0) + 1; } }
      if (T.nameEl) {
        T.nameEl.style.left = `${T.x * scale}px`;
        T.nameEl.style.top = `${(TEACHER_Y + (DESK_DY < 30 ? 6 : 8) + room.oy) * scale}px`; // 横長（PC）は前の段の顔にかからない高さ（指示書 083）
        T.nameEl.style.fontSize = `${Math.round(Math.min(14, Math.max(10, scale * 2.9)))}px`;
      }
      // 服は、職員室（082）のその教室の先生と同じ（指示書 086）
      if (!T.look) { const w = TEACHER_WEAR[room.id]; T.look = { ...lookOf(T.n.id), outfit: "teacher", coat: (w && w.coat) || COATS[room.id] || C.coat, wear: w || null, hair: "#3a3a3a" }; }
      drawKid(ctx, T.x * 2, TEACHER_Y * 2, { dir: T.dir, look: T.look, arm: T.mode === "write" || T.mode === "attn" || erasing ? "up" : null, moving, frame: T.step || 0 });
      if (T.mode === "write" || erasing) R(ctx, Math.round(T.x * 2) + 10, TEACHER_Y * 2 - 61, 1, 2, C.chalk); // チョーク
      if (T.faceEl) {
        const show = T.dir === "down";
        if (T.faceEl.hidden === show) { T.faceEl.hidden = !show; touch.syncAt = 0; } // 顔が出たら、目印と札をすぐよけ直す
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
    pt = roomPart("teacher", pt);
    // いす（生徒の後ろ）→ 生徒 → 机（生徒の前）
    toPx(); ctx.drawImage(Ls.chairs, 0, 0); toHalf();
    for (const s of room.students) {
      const sp = seatPos(s.r, s.c);
      if (!s.look) s.look = lookOf(s.n.id);
      const shown = s.sideT > 0 ? (s.c % 2 ? "left" : "right") : s.shown || s.dir;
      drawKid(ctx, sp.x * 2, sp.y * 2, { pose: "seat", dir: shown, look: s.look, arm: s.wave > 0 || s.hand > 0 ? "up" : null });
      if (s.faceEl) {
        const show = shown === "down";
        if (s.faceEl.hidden === show) { s.faceEl.hidden = !show; touch.syncAt = 0; }
        if (s.faceEl.style.transform) s.faceEl.style.transform = "";
      }
    }
    const me = room.me;
    const seated = room.phase !== "enter";
    if (seated) {
      const sp = seatPos(room.seat.r, room.seat.c);
      drawKid(ctx, sp.x * 2, sp.y * 2, { pose: "seat", dir: "up", look: { hair: C.playerHair, style: "short", skin: C.skin, outfit: "gaku" } });
      slungGuitar((a, b, w, h, c) => R(ctx, a, b, w, h, c), sp.x * 2 + 14, sp.y * 2 - 2, sp.x * 2 - 14, sp.y * 2 - 34, 1); // 背中のギター
    }
    seatNote();
    toPx(); ctx.drawImage(Ls.desks, 0, 0); toHalf();
    for (const s of room.students) if (room.picked === s.n.id) {
      const sp = seatPos(s.r, s.c);
      ctx.strokeStyle = "#f3d86b"; ctx.lineWidth = 1; ctx.strokeRect(sp.x * 2 - 15.5, sp.y * 2 - 41.5, 31, 43);
    }
    // 歩いている自分（廊下と同じ絵。ギターを背負う）
    if (!seated) { const rx = meReactNow(); drawHD(ctx, me.x * 2, me.y * 2 - rx.hop * 2, { dir: rx.on ? "down" : me.dir, frame: me.step, moving: !rx.on && (Math.abs(me.tx - me.x) > 0.8 || Math.abs(me.ty - me.y) > 0.8), guitar: true, bang: rx.bang, cheer: rx.cheer }); }
    toPx();
    roomPart("kids", pt);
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
    loadQuotes();
    data = d;
    setup();
    if (f && f !== faces) loadFaces(f);
    root.hidden = false;
    scene = "staff";
    root.dataset.scene = "classroom"; // 廊下のボタンを隠す（教室と同じ）
    root.dataset.place = "staff"; // 職員室では検索だけ出す（指示書 022）
    canvas.style.transform = "";
    root.classList.remove("zooming");
    // 開いている教室の先生だけ（教室の先生と同じ人）
    staff.list = data.rooms.filter((r) => r.count >= 12).map((r) => ({ room: r, n: teacherFor(r.id) })).filter((q) => q.n)
      .map((q) => ({ ...q, face: faceOf(q.n), wave: 0 }));
    staff.log = []; staff.said = new Map(); staff.types = new Map(); staff.talkT = 1.4; staff.clock = 0; staff.pending = null; staff.ring = 0; staff.tapRing = 0; staff.picked = null; staff.talkN = 0;
    resize();
    buildStaffLabels();
    placeStaffLabels();
    start();
  }
  // 「新しい授業」の印を出す先生（指示書 080）。授業の枚数（lessons/index.json の counts）が、前に開いたとき（なければ、初めて職員室に来たとき）より多い先生。
  // 初めて来た人には出さない（そのときの枚数を覚えるだけ）。開いたときの枚数は app.js の lessonSeen が覚える
  const LESSON_SEEN = "lessons.seen.v1";
  function newLessons() {
    const counts = data.lessonCounts || {}, ids = data.lessons || [];
    let m = null;
    try { m = JSON.parse(localStorage.getItem(LESSON_SEEN) || "null"); } catch (_) { m = null; }
    if (!m || typeof m !== "object") {
      try { localStorage.setItem(LESSON_SEEN, JSON.stringify({ base: { ...counts }, seen: {} })); } catch (_) { /* 覚えられなくてもよい */ }
      return new Set();
    }
    const out = new Set();
    for (const id of ids) {
      const n = counts[id];
      if (!n) continue;
      const seen = (m.seen || {})[id], base = (m.base || {})[id];
      if (n > (seen != null ? seen : base != null ? base : 0)) out.add(id);
    }
    return out;
  }
  function buildStaffLabels() {
    overlay.replaceChildren();
    const title = document.createElement("div");
    title.className = "board-title";
    title.textContent = `${data.edition === "jp" ? "日本の棟の" : ""}職員室`;
    overlay.append(title);
    const back = document.createElement("button");
    back.className = "school-back";
    back.textContent = "← 廊下";
    back.addEventListener("click", (e) => { e.stopPropagation(); if (handlers.special) handlers.special(null); });
    overlay.append(back);
    const fresh = newLessons();
    staff.list.forEach((q, k) => {
      // 前に見たときより授業の枚数が増えた先生に、小さな印（指示書 080）
      if (fresh.has(q.n.id)) { const nb = document.createElement("i"); nb.className = "staff-new"; nb.dataset.k = k; nb.textContent = "新しい授業"; overlay.append(nb); }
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
    sign.textContent = data.edition === "jp" ? "日本の棟" : "世界の棟";
    overlay.append(sign);
    const hint = document.createElement("div");
    hint.className = "school-hint";
    hint.textContent = "先生を押すと、教室・黒板・特別授業へ行けます";
    overlay.append(hint);
  }
  function placeStaffLabels() {
    if (!overlay || scene !== "staff") return;
    const cols = faces ? faces.cols : 16;
    for (const el of overlay.querySelectorAll(".staff-new")) {
      const sp = staffSeat(+el.dataset.k);
      el.style.left = `${sp.x * scale}px`;
      el.style.top = `${(sp.y + staff.oy - 22) * scale}px`;
      el.style.fontSize = `${Math.round(Math.min(12, Math.max(9, scale * 2.4)))}px`;
    }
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
    // 窓・予定表・黒電話など（登録したもの。指示書 023）は先に
    const t = touchAtPx(p.x * scale, p.y * scale);
    if (t && !t.person) return fireTouch(t);
    p = { x: p.x, y: p.y - staff.oy };
    let best = null;
    staff.list.forEach((q, k) => {
      const sp = staffSeat(k);
      const dd = Math.hypot(p.x - sp.x, p.y - (sp.y - 8));
      if (dd < 18 && (!best || dd < best.d)) best = { q, k, d: dd };
    });
    const menu = overlay.querySelector(".staff-menu");
    if (!best) { menu.hidden = true; staff.picked = null; return; }
    fireTouch(touchById(`t-${best.q.room.id}`));
  }
  function openStaffMenu(q, k) {
    const menu = overlay.querySelector(".staff-menu");
    staff.picked = q.n.id;
    q.wave = 1;
    for (const k of ["width", "maxWidth", "maxHeight", "overflowY", "boxSizing"]) menu.style[k] = ""; // fitNow が広げた分を戻す
    menu.replaceChildren();
    const b = document.createElement("b");
    b.textContent = q.n.ja || q.n.name;
    const sm = document.createElement("small");
    sm.textContent = `${q.room.name}の教室の先生`;
    menu.append(b, sm);
    const oq = ownQuoteBlock(q.n.id); // 先生自身の言葉があれば（指示書 039）
    if (oq) menu.append(oq);
    const mk = (label, cls, fn) => { const x = document.createElement("button"); x.type = "button"; x.className = cls; x.textContent = label; x.addEventListener("click", (e) => { e.stopPropagation(); fn(); }); menu.append(x); };
    mk("教室へ行く", "to-room", () => handlers.classroom && handlers.classroom(q.room.id));
    mk("黒板で見る", "to-board", () => handlers.board && handlers.board(q.room.id, q.n.id));
    if (data.lessons && data.lessons.includes(q.n.id)) mk(newLessons().has(q.n.id) ? "特別授業（新しい授業）" : "特別授業", "to-lesson", () => handlers.lesson && handlers.lesson(q.n.id));
    mk("この人で進路相談", "to-career", () => handlers.career && handlers.career(q.n.id)); // 指示書 024
    TC().closeX(menu, () => { menu.hidden = true; staff.picked = null; }).classList.add("close"); // 下の「閉じる」は、右上の同じ形の「×」にそろえた（指示書 054）
    menu.hidden = false;
    const sp = staffSeat(k);
    const half = 120;
    menu.style.left = `${Math.max(half, Math.min(root.clientWidth - half, sp.x * scale))}px`;
    menu.style.top = `${(sp.y + staff.oy - 21) * scale}px`;
    fitInside(menu);
  }
  // 先生同士の会話。006 の雑談と同じ決まり（graph.json の事実と、だれが言っても害のない職員室の話だけ）
  const STAFF_TALK = [["お茶、いれましょうか", "ありがとうございます"], ["電話、鳴ってますよ", "あ、出ます"], ["出席簿、どこでしたっけ", "机の上ですよ"],
    ["プリント、刷っておきますね", "助かります"], ["次の授業、何時間目でしたっけ", "3時間目です"], ["今日の日直、だれでしたっけ", (A, B) => `${B.room.name}の教室は、${dutyName(B.room.id)}ですよ`]];
  const sseen = (t) => staff.said.get(t) || 0;
  function staffPair(A, B) {
    const out = [], a = rel(A.n.id), nmA = talkName(A.n), nmB = talkName(B.n);
    if (a.from.includes(B.n.id)) out.push([`${nmA}は、${nmB}先生から影響を受けたんですよ`, "黒板にも線が引いてありますね", "inf"]);
    if (a.to.includes(B.n.id)) out.push([`${nmB}先生は、${nmA}の影響を受けたそうですね`, "ええ、そう書いてあります", "inf"]);
    if (a.similar.includes(B.n.id)) out.push([`${nmA}と${nmB}先生、よく一緒に聴かれるらしいですよ`, "そうみたいですね", "sim"]);
    const al = datedAlbums(B.n);
    if (al.length) { const x = pick(al); out.push([`${nmB}先生の『${albumTitle(x.t)}』は、${x.y}年でしたね`, `ええ、${x.y}年です`, "album"]); }
    out.push([`${nmB}先生の教室は、何組でしたっけ`, `${B.room.count}組です`, "room"]);
    if (B.n.since) out.push([`${nmB}先生は、何年からでしたっけ`, sinceSay(B.n, "polite"), "year"]);
    const st = pick(STAFF_TALK);
    out.push([st[0], typeof st[1] === "function" ? st[1](A, B) : st[1], "school"]);
    return out.filter(([x, y]) => sseen(x) < 2 && sseen(y) < 2);
  }
  // 吹き出しを置く（指示書 083）: 先生の顔・名札・印・画面のボタン・もう1つの吹き出しにかからない所。
  // まず話す先生の頭の上。かかるときは、上の壁の側（先生の顔の段より上）に出し、話している先生の名札を光らせる
  const staffPhone = () => staff.cols <= 2;
  // 吹き出しの、出る動き（speech-in）が終わったあとの四角（root の中の画素）。動きの途中の四角で空きを判断しないため
  function speechBox(el) {
    const rb = root.getBoundingClientRect(), op = el.offsetParent ? el.offsetParent.getBoundingClientRect() : rb;
    const w = el.offsetWidth, h = el.offsetHeight, down = el.classList.contains("wall") || el.classList.contains("teacher");
    const l = op.left - rb.left + el.offsetLeft - w / 2, t = op.top - rb.top + el.offsetTop - (down ? 0 : h);
    return { l, t, r: l + w, b: t + h };
  }
  function staffBlockers(sl, k) {
    const rb = root.getBoundingClientRect(), out = [];
    const add = (e) => { const r = e.getBoundingClientRect(); if (r.width && r.height) out.push({ l: r.left - rb.left - 2, t: r.top - rb.top - 2, r: r.right - rb.left + 2, b: r.bottom - rb.top + 2 }); };
    for (const e of overlay.querySelectorAll(".staff-name, .staff-new, .seat-face:not([hidden]), .staff-menu:not([hidden]), .speech:not([hidden])")) if (e !== sl.el) add(e);
    for (const e of root.querySelectorAll(".school-back, .school-sign, .school-top button, #school-top button, .tap-help")) if (getComputedStyle(e).display !== "none") add(e);
    for (const sel of ["#items-open", ".mys-note-open", "#mini-map"]) { const e = document.querySelector(sel); if (e && !e.hidden && e.getClientRects().length) add(e); }
    return out;
  }
  function placeStaffSpeech(sl, k) {
    const el = sl.el, sp = staffSeat(k), W = root.clientWidth, half = Math.min(110, W / 2 - 6);
    const cx = Math.max(half, Math.min(W - half, sp.x * scale));
    const blocks = staffBlockers(sl, k);
    const free = () => { const a = speechBox(el);
      return a.t >= 0 && !blocks.some((q) => a.l < q.r && q.l < a.r && a.t < q.b && q.t < a.b); };
    const at = (x, y, wall) => { el.classList.toggle("wall", wall); el.style.left = `${Math.round(x)}px`; el.style.top = `${Math.round(y)}px`; return free(); };
    // 1. 頭の上（スマホは上の段の先生にかかるので使わない）
    if (!staffPhone() && at(cx, (sp.y - 22 + staff.oy) * scale, false)) return;
    // 2. 上の壁の側。顔の段（いちばん上の段の顔の上の端）より上で、上から順に空いている所
    const top0 = (staff.oy + 10) * scale; // 部屋の上の端（題の帯）の下から
    const lim = (STAFF_TOP + 18 - 19.5 + staff.oy) * scale; // いちばん上の段の顔の上の端
    for (let y = top0; y + 20 < lim; y += 6) for (const x of [cx, W / 2, half, W - half]) if (at(x, y, true)) return;
    at(cx, (sp.y - 22 + staff.oy) * scale, false); // どこも空いていなければ、今までどおり頭の上
  }
  // 吹き出しが壁の側に出ている間は、話している先生の名札を光らせる
  function markTalking() {
    const on = new Set((staff.slots || []).filter((x) => !x.el.hidden && x.who && x.el.classList.contains("wall")).map((x) => staff.list.indexOf(x.who)));
    for (const e of overlay.querySelectorAll(".staff-name")) e.classList.toggle("talking", on.has(+e.dataset.k));
  }
  function staffSay(q, text, sec, reply = false) {
    const sl = staff.slots && staff.slots.find((x) => x.el.hidden);
    if (!sl) return false;
    const k = staff.list.indexOf(q);
    // スマホでは1つずつ出す（前の吹き出しは消す）
    if (staffPhone()) for (const o of staff.slots) if (o !== sl && !o.el.hidden) { o.el.hidden = true; o.who = null; }
    sl.el.textContent = text;
    sl.el.hidden = false;
    sl.el.classList.remove("teacher");
    sl.until = staff.clock + sec;
    sl.who = q;
    placeStaffSpeech(sl, k);
    markTalking();
    touch.syncAt = 0; // 押せる印を、すぐ吹き出しをよけた所へ置き直す
    staff.said.set(text, sseen(text) + 1);
    staff.log.push({ t: +staff.clock.toFixed(2), who: q.n.id, text, reply });
    return true;
  }
  function updateStaff(dt) {
    staff.clock += dt;
    for (const q of staff.list) if (q.wave) q.wave = Math.max(0, q.wave - dt);
    // 黒電話は、ときどき鳴りっぱなしになる
    staff.ring = (staff.clock % 14) < 3 || staff.clock < (staff.tapRing || 0) ? 1 : 0; // 押したときも少し鳴る
    let gone = false;
    for (const sl of staff.slots || []) if (!sl.el.hidden && staff.clock > sl.until) { sl.el.hidden = true; sl.who = null; gone = true; }
    if (gone) { markTalking(); touch.syncAt = 0; }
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
      // スマホは1つずつなので、答えは前の吹き出しが消えてから
      staff.pending = { who: B, text: y, at: staff.clock + (staffPhone() ? 3.1 : 1.3) };
      staff.talkT = (staffPhone() ? 6.2 : 3.4) + Math.random() * 1.4;
      return;
    }
    staff.talkT = 1;
  }
  // ---- 職員室の絵（半ドット。指示書 082 で細かくした。点の道具は校長室・音楽室と同じ docs/pixel.js）
  // 明かりは左の窓から。影はどれも右へ落ちる。押せる物（予定表・時計・戸棚など）の場所と大きさは今までと同じ
  const PX = () => window.Pixel;
  // 先生の服（ジャンルごと）。顔は写真のまま。体と服だけを描く
  const TEACHER_WEAR = {
    rock: { coat: "#2a2a2c", hi: "#4a4a50", inner: "#c0392b", kind: "leather" },
    blues: { coat: "#2e3a5a", hi: "#46557a", inner: "#f4f1e6", tie: "#1a1a2a", kind: "suit" },
    jazz: { coat: "#2a2530", hi: "#433b4c", inner: "#f4f1e6", tie: "#b01e2a", kind: "bow" },
    soul: { coat: "#6a3a20", hi: "#8a5230", inner: "#e2a03a", kind: "collar" },
    hiphop: { coat: "#5a5c62", hi: "#7a7c84", inner: "#3a3c42", kind: "hoodie" },
    pop: { coat: "#c2477e", hi: "#e06aa0", inner: "#f4f1e6", kind: "sparkle" },
    electronic: { coat: "#1c1e26", hi: "#30343e", inner: "#1c1e26", kind: "turtle" },
    folk: { coat: "#8a2a24", hi: "#a83a30", inner: "#2a1a14", kind: "check" },
    reggae: { coat: "#2e7a3a", hi: "#e2b84a", inner: "#c0392b", kind: "stripe" },
    classical: { coat: "#141418", hi: "#2a2a32", inner: "#f4f1e6", tie: "#f4f1e6", kind: "tails" },
  };
  // 机の向こうに座った先生の上半身（肩から机の天板まで）と、机にのせた手。(X, Y) は席の点（半ドット）
  function teacherBody(g, X, Y, roomId, bob, wave) {
    const pn = PX().pen(g), { P, O } = pn, w = TEACHER_WEAR[roomId] || { coat: "#5b4a3a", hi: "#7a6650", inner: "#f4f1e6", kind: "suit" };
    const top = Y - 15 + bob, base = Y - 3;
    R(g, X - 3, top - 2, 6, 4, C.skin); R(g, X - 3, top + 1, 6, 1, shade(C.skin, -0.2)); // 首
    // 肩と胴（丸い肩。光は左から）
    P([[X - 15, base], [X - 15, top + 5], [X - 12, top + 1], [X - 4, top - 1], [X + 4, top - 1], [X + 12, top + 1], [X + 15, top + 5], [X + 15, base]], OUT);
    P([[X - 14, base], [X - 14, top + 5], [X - 11, top + 2], [X - 4, top], [X + 4, top], [X + 11, top + 2], [X + 14, top + 5], [X + 14, base]], w.coat);
    R(g, X - 13, top + 3, 6, 1, w.hi); R(g, X - 14, top + 5, 1, base - top - 5, w.hi); R(g, X + 9, top + 4, 5, base - top - 4, shade(w.coat, -0.3)); // 光と影
    const V = (c) => P([[X - 4, top], [X + 4, top], [X + 1, base], [X - 1, base]], c);
    switch (w.kind) {
      case "leather": V(w.inner); R(g, X - 6, top, 3, 4, w.hi); R(g, X + 3, top, 3, 4, w.hi); R(g, X + 2, top + 2, 1, base - top - 2, "#c9ccd1"); R(g, X + 2, top + 5, 2, 1, "#e8e8e8"); break; // 革のジャンパー・襟・ファスナー
      case "suit": case "bow": case "tails":
        V(w.inner);
        P([[X - 4, top], [X - 1, base - 2], [X - 6, top + 4]], shade(w.coat, -0.2)); P([[X + 4, top], [X + 1, base - 2], [X + 6, top + 4]], shade(w.coat, -0.35)); // 襟（えり）
        if (w.kind === "suit") { R(g, X - 1, top + 1, 2, 2, w.tie); P([[X - 1, top + 3], [X + 1, top + 3], [X + 2, base], [X - 2, base]], w.tie); }
        else { R(g, X - 3, top, 2, 3, w.tie); R(g, X + 1, top, 2, 3, w.tie); R(g, X - 1, top + 1, 2, 1, shade(w.tie, -0.2)); if (w.kind === "tails") { R(g, X - 1, top + 5, 1, 1, "#9a9a9a"); R(g, X - 1, top + 8, 1, 1, "#9a9a9a"); } }
        break;
      case "collar": V(w.inner); P([[X - 4, top], [X - 9, top + 6], [X - 3, top + 4]], w.inner); P([[X + 4, top], [X + 9, top + 6], [X + 3, top + 4]], shade(w.inner, -0.15)); break; // 大きな襟のシャツ
      case "hoodie": R(g, X - 7, top - 1, 14, 4, shade(w.coat, -0.15)); R(g, X - 2, top + 3, 1, 6, "#e8e8e8"); R(g, X + 2, top + 3, 1, 5, "#e8e8e8"); for (let k = 0; k < 4; k++) R(g, X - 5 + k * 3, base - 3 + (k % 2), 2, 1, "#e2b84a"); break; // フードとひもと鎖
      case "sparkle": V(w.inner); for (let k = 0; k < 7; k++) R(g, X - 12 + Math.floor(PX().hash(k * 7 + 3) * 24), top + 3 + Math.floor(PX().hash(k * 3 + 1) * 6), 1, 1, "#fff0f8"); break; // きらきらの上着
      case "turtle": R(g, X - 4, top - 2, 8, 3, shade(w.coat, 0.15)); R(g, X - 4, top + 1, 8, 1, shade(w.coat, -0.3)); break; // タートルネック
      case "check": for (let yy = top + 2; yy < base; yy += 3) R(g, X - 14, yy, 28, 1, w.inner); for (let xx = X - 13; xx < X + 14; xx += 4) R(g, xx, top + 2, 1, base - top - 2, w.inner); R(g, X - 1, top, 2, base - top, shade(w.coat, -0.25)); break; // チェックのシャツ
      case "stripe": R(g, X - 14, top + 4, 28, 2, w.hi); R(g, X - 14, top + 7, 28, 2, w.inner); R(g, X - 14, top + 10, 28, 2, w.hi); break; // しまのセーター
    }
    // 腕（肘を机について、手は天板の上）
    if (!wave) { R(g, X - 17, top + 4, 4, base - top - 3, OUT); R(g, X - 16, top + 4, 3, base - top - 4, shade(w.coat, 0.05)); }
    R(g, X + 13, top + 4, 4, base - top - 3, OUT); R(g, X + 13, top + 4, 3, base - top - 4, shade(w.coat, -0.25));
    if (wave) { R(g, X - 18, top - 14, 5, 19, OUT); R(g, X - 17, top - 13, 3, 17, w.coat); R(g, X - 17, top - 16, 3, 3, C.skin); } // 手をふる（写真に重ならない左の腕）
  }
  function teacherHands(g, X, Y, wave) {
    if (!wave) { R(g, X - 16, Y - 3, 6, 3, C.skin); R(g, X - 16, Y - 1, 6, 1, shade(C.skin, -0.2)); }
    R(g, X + 10, Y - 3, 6, 3, C.skin); R(g, X + 10, Y - 1, 6, 1, shade(C.skin, -0.2));
  }

  // 机の上の物（半ドット）。(X, Y) は机の天板の上の端の真ん中。左 X-36〜X-18、右 X+18〜X+38 に置き、まん中は手と湯のみ
  // 今までの持ち物を細かく描き直し、その先生の楽器や仕事に合う小物を2つまで足した（指示書 082）
  function deskStatic(g, id, X, Y, jp) {
    const pn = PX().pen(g), { P, O, Ln } = pn;
    const L = X - 36, Rx = X + 18;
    const paper = (x, y, w, h, lines = 3, tilt = 0) => { P([[x, y + h], [x + w, y + h - tilt], [x + w + 1, y - tilt], [x + 1, y]], "#f4f1e6"); for (let k = 1; k <= lines; k++) R(g, x + 2, y + Math.round((k * h) / (lines + 1)), w - 4, 1, "#a8a8a0"); };
    const record = (x, y, r, label) => { O(x, y, r, Math.max(1.5, r * 0.3), "#111"); O(x, y, r - 2, Math.max(1, r * 0.3 - 0.6), "#262626"); O(x, y, Math.max(1.5, r * 0.3), 1, label); };
    const phones = (x, y, c) => { R(g, x, y - 7, 2, 6, c); R(g, x + 10, y - 7, 2, 6, c); R(g, x + 1, y - 9, 10, 2, c); R(g, x - 1, y - 4, 4, 4, shade(c, -0.3)); R(g, x + 9, y - 4, 4, 4, shade(c, -0.3)); R(g, x, y - 3, 2, 2, "#555"); }; // ヘッドホン
    switch (id) {
      case "rock": // ギター（スタンドなしで机に立てかける）・ピック3枚・セットリスト・弦の袋
        slungGuitar((a, b, w, h, c) => R(g, a, b, w, h, c), Rx + 12, Y - 6, Rx + 18, Y - 32, 1);
        for (const [k, c] of [[0, "#e2b84a"], [1, "#d8402e"], [2, "#2e6ad0"]]) P([[L + 2 + k * 5, Y - 3], [L + 6 + k * 5, Y - 3], [L + 4 + k * 5, Y]], c);
        paper(L + 18, Y - 4, 10, 4, 2); R(g, Rx, Y - 3, 8, 3, "#3a3a3a"); R(g, Rx + 1, Y - 3, 6, 1, "#c9c9c9");
        break;
      case "blues": // ハーモニカ・ガラスのスライド・7インチの盤
        R(g, Rx + 6, Y - 4, 16, 4, "#9aa0a8"); R(g, Rx + 6, Y - 4, 16, 1, "#e0e4ea"); for (let k = 0; k < 7; k++) R(g, Rx + 7 + k * 2, Y - 2, 1, 1, "#444");
        R(g, L + 4, Y - 9, 3, 9, "rgba(200,230,240,.75)"); R(g, L + 4, Y - 9, 1, 9, "#ffffff"); // スライド
        record(L + 20, Y - 2, 7, "#e2b84a");
        break;
      case "jazz": // トランペット・譜面・LP のジャケット・ミュート
        R(g, Rx + 2, Y - 6, 18, 2, "#e2b84a"); R(g, Rx + 4, Y - 4, 12, 2, "#c99a3a"); P([[Rx + 20, Y - 7], [Rx + 26, Y - 11], [Rx + 26, Y], [Rx + 20, Y - 3]], "#e2b84a"); R(g, Rx + 25, Y - 11, 1, 11, "#f6dc8a");
        for (let k = 0; k < 3; k++) R(g, Rx + 8 + k * 3, Y - 10, 2, 4, "#b8902a");
        paper(L, Y - 5, 14, 5, 4); R(g, L + 16, Y - 12, 12, 12, "#1d3a6a"); R(g, L + 17, Y - 11, 10, 10, "#2e5a9a"); O(L + 22, Y - 6, 3, 3, "#f4f1e6"); // LP のジャケット（無地の形）
        break;
      case "soul": // 盤とジャケット・ヘッドホン・カセット
        record(Rx + 12, Y - 2, 10, "#d8402e"); R(g, L, Y - 12, 12, 12, "#c9a25a"); R(g, L + 1, Y - 11, 10, 10, "#e2c48a"); R(g, L + 3, Y - 9, 6, 6, "#a8742a");
        phones(L + 15, Y, "#5a3a20"); R(g, Rx + 24, Y - 4, 10, 4, "#2a2a2a"); R(g, Rx + 25, Y - 4, 8, 2, "#e8e4d8"); R(g, Rx + 26, Y - 3, 2, 1, "#2a2a2a"); R(g, Rx + 30, Y - 3, 2, 1, "#2a2a2a");
        break;
      case "hiphop": // ラジカセ・ヘッドホン・小さなターンテーブル・韻のノート
        R(g, Rx, Y - 10, 20, 10, "#333"); R(g, Rx, Y - 10, 20, 1, "#555"); O(Rx + 5, Y - 5, 3.5, 3.5, "#111"); O(Rx + 15, Y - 5, 3.5, 3.5, "#111"); O(Rx + 5, Y - 5, 1.5, 1.5, "#666"); O(Rx + 15, Y - 5, 1.5, 1.5, "#666"); R(g, Rx + 8, Y - 9, 4, 2, "#9be564"); R(g, Rx + 4, Y - 13, 12, 2, "#555");
        phones(L, Y, "#222");
        R(g, L + 15, Y - 3, 14, 3, "#2a2a2a"); O(L + 21, Y - 3, 5, 1.5, "#111"); R(g, L + 26, Y - 4, 2, 1, "#c9ccd1"); // ターンテーブル
        P([[Rx + 22, Y], [Rx + 34, Y - 1], [Rx + 34, Y - 4], [Rx + 22, Y - 3]], "#f4f1e6"); R(g, Rx + 22, Y - 3, 1, 3, "#2e6ad0");
        break;
      case "pop": // マイク・ハートの手帳・CD・ヘッドホン
        R(g, Rx + 4, Y - 16, 2, 14, "#444"); R(g, Rx + 1, Y - 2, 8, 2, "#333"); O(Rx + 5, Y - 19, 3, 4, "#bbb"); O(Rx + 5, Y - 20, 2, 2.5, "#e8e8e8");
        R(g, L + 2, Y - 5, 12, 5, "#ff7ac0"); R(g, L + 5, Y - 4, 2, 2, "#fff0f8"); R(g, L + 8, Y - 4, 2, 2, "#fff0f8"); R(g, L + 6, Y - 3, 3, 2, "#fff0f8");
        O(Rx + 18, Y - 2, 6, 2, "#d8dce8"); O(Rx + 16, Y - 2.5, 2, 1, "#ffffff"); O(Rx + 18, Y - 2, 1.5, 0.8, "#9aa0b0"); // CD
        phones(L + 16, Y, "#e06aa0");
        break;
      case "electronic": // 小さな鍵盤・光る箱・ヘッドホン・つなぐ線
        R(g, Rx - 2, Y - 7, 26, 7, "#2a2a2a"); PX().keyboard((a, b, w, h, c) => R(g, a, b, w, h, c), Rx, Y - 5, 8, 3, 5, "#f4f1e6", "#1a1a1a", 3); for (let k = 0; k < 4; k++) O(Rx + 2 + k * 5, Y - 6.5, 0.8, 0.8, "#c9c9c9");
        R(g, L + 2, Y - 4, 13, 4, "#3a4050"); R(g, L + 3, Y - 4, 11, 1, "#4a5266"); for (let k = 0; k < 3; k++) O(L + 5 + k * 4, Y - 2, 1, 1, "#9aa0b0");
        phones(L + 18, Y, "#1a1a1a"); Ln(L + 15, Y - 2, L + 17, Y - 1, "#ff6ad0"); Ln(L + 17, Y - 1, Rx - 2, Y - 2, "#ff6ad0");
        break;
      case "folk": // ハーモニカ・ギターの絵の箱・サボテン・歌詞の紙
        R(g, Rx + 10, Y - 4, 14, 4, "#9aa0a8"); R(g, Rx + 10, Y - 4, 14, 1, "#e0e4ea");
        R(g, L, Y - 12, 12, 12, "#c08a4a"); R(g, L + 1, Y - 11, 10, 10, "#d8a060"); O(L + 6, Y - 5, 3, 3, "#6a3a1a"); R(g, L + 5, Y - 11, 2, 5, "#6a3a1a");
        R(g, Rx + 26, Y - 4, 7, 4, "#b0603a"); R(g, Rx + 26, Y - 4, 7, 1, "#c97a4a"); R(g, Rx + 28, Y - 12, 3, 8, "#3a8a3a"); R(g, Rx + 26, Y - 9, 2, 4, "#3a8a3a"); R(g, Rx + 31, Y - 10, 2, 4, "#3a8a3a"); R(g, Rx + 29, Y - 12, 1, 8, "#5aaa5a"); // サボテン
        paper(L + 14, Y - 4, 10, 4, 3, 1);
        break;
      case "reggae": // 太鼓・鉢植え・盤・三色の毛糸の帽子
        R(g, Rx + 10, Y - 12, 12, 12, "#3a7a3a"); R(g, Rx + 10, Y - 12, 12, 4, "#e2b84a"); R(g, Rx + 10, Y - 4, 12, 4, "#d8402e"); O(Rx + 16, Y - 12, 6, 1.5, "#e8dcc0");
        R(g, L + 2, Y - 8, 6, 8, "#b0603a"); R(g, L + 1, Y - 14, 2, 6, "#2e8a3a"); R(g, L + 6, Y - 16, 2, 8, "#2e8a3a"); R(g, L + 3, Y - 12, 2, 4, "#4aaa4a");
        record(Rx + 30, Y - 2, 6, "#e2b84a");
        O(L + 18, Y - 3, 6, 3, "#2e7a3a"); R(g, L + 12, Y - 3, 12, 3, "#2e7a3a"); R(g, L + 12, Y - 4, 12, 1, "#e2b84a"); R(g, L + 12, Y - 2, 12, 1, "#d8402e"); // 帽子
        break;
      case "classical": // 楽譜・メトロノーム（振り子は毎コマ）・指揮棒・音叉
        paper(L, Y - 5, 18, 5, 5); for (let k = 0; k < 4; k++) O(L + 4 + k * 4, Y - 3 + (k % 2), 1, 0.8, "#222");
        P([[Rx + 8, Y], [Rx + 20, Y], [Rx + 16, Y - 16], [Rx + 12, Y - 16]], "#5a3a20"); R(g, Rx + 13, Y - 13, 2, 9, "#3a2410"); R(g, Rx + 11, Y - 3, 10, 1, "#7a5230");
        Ln(L + 20, Y - 1, L + 32, Y - 3, "#f4f1e6"); R(g, L + 19, Y - 2, 3, 2, "#3a2410"); // 指揮棒
        R(g, Rx + 24, Y - 2, 8, 1, "#c9ccd1"); R(g, Rx + 32, Y - 3, 4, 1, "#c9ccd1"); R(g, Rx + 32, Y - 1, 4, 1, "#c9ccd1"); // 音叉
        break;
      default: paper(L + 2, Y - 4, 12, 4);
    }
    // どの机にも: 湯のみ（日本の学校）かマグカップ（世界の学校）と、出席簿
    if (jp) { R(g, X - 4, Y - 7, 7, 7, OUT); R(g, X - 3, Y - 6, 5, 6, "#5d7757"); R(g, X - 3, Y - 6, 5, 1, "#9ab492"); R(g, X - 3, Y - 3, 5, 1, "#4a6046"); }
    else { R(g, X - 4, Y - 7, 7, 7, OUT); R(g, X - 3, Y - 6, 5, 6, "#e8e4d8"); R(g, X - 3, Y - 6, 5, 1, "#6a4a2a"); R(g, X + 3, Y - 5, 2, 3, OUT); R(g, X + 3, Y - 4, 1, 1, "#e8e4d8"); }
    R(g, X + 6, Y - 2, 10, 2, "#2e4a8a"); R(g, X + 6, Y - 2, 10, 1, "#4a6aaa"); R(g, X + 15, Y - 2, 1, 2, "#e8e4d8");
  }
  // 毎コマ変わる所: 湯気、電子音楽の先生の箱の灯り、クラシックの先生のメトロノームの振り子
  function deskLive(g, id, X, Y, t) {
    const st = ((t / 600) | 0) % 3;
    R(g, X - 2 + (st === 1 ? 1 : 0), Y - 10 - st, 1, 2, "#ffffff88"); R(g, X + (st === 2 ? -1 : 0), Y - 12 - st, 1, 1, "#ffffff55");
    if (id === "electronic") R(g, X - 21, Y - 4, 2, 1, ((t / 400) | 0) % 2 ? "#ff4040" : "#40ff60");
    if (id === "classical") { const a = Math.sin(t / 380) * 0.45, cx = X + 32, cy = Y - 4; for (let k = 0; k < 11; k++) R(g, Math.round(cx + Math.sin(a) * k), Math.round(cy - Math.cos(a) * k), 1, 1, "#e2b84a"); R(g, Math.round(cx + Math.sin(a) * 7) - 1, Math.round(cy - Math.cos(a) * 7), 3, 2, "#c9ccd1"); }
  }
  const STAFF_FLOOR = 60;
  // 職員室の動かない絵（壁、窓、予定表、戸棚、床、机と机の上の物）。指示書 082 で細かくした（置き場所と大きさは今までと同じ）
  function buildStaffLayers() {
    const jp = data.edition === "jp";
    const part = partOfDay(jst().hour);
    const key = [data.edition, canvas.width, canvas.height, DOT, staff.cols, staff.list.length, staff.ox, staff.oy, part, staff.list.map((q) => q.room.id).join(",")].join("|");
    if (staff.layers && staff.layers.key === key) return staff.layers;
    const X0 = staff.ox * 2, WW = staff.W * 2, HH = staffH() * 2, Y0 = staff.oy * 2;
    const bg = layer(), dk = layer();
    let g = bg.g;
    R(g, 0, 0, canvas.width, canvas.height, "#2b2219");
    g.translate(0, Y0);
    const pn = PX().pen(g), { P, O, Ln } = pn, hs = PX().hash;
    const fy = STAFF_FLOOR * 2;
    pn.floorAt(fy);
    // 上の壁（題の後ろ）と、天井の回り縁
    R(g, X0, 0, WW, 18, "#efe6cf"); R(g, X0, 14, WW, 2, "#d8ceb4"); R(g, X0, 16, WW, 2, "#8a8a80");
    // 壁（うすい灰緑。事務の壁）。窓の近くは明るい
    const wy = (STAFF_FLOOR - 9) * 2;
    R(g, X0, 18, WW, wy - 18, "#d6dccf");
    for (let x = X0 + 36; x < X0 + WW; x += 48) R(g, x, 18, 1, wy - 18, "#cbd2c3"); // 壁の板の継ぎ目
    const r = rng(jp ? 31 : 29);
    for (let k = 0; k < WW / 3; k++) R(g, X0 + Math.floor(r() * WW), 20 + Math.floor(r() * 80), 1, 1, "#c8cfc0");
    { const gl = g.createLinearGradient(X0, 0, X0 + Math.min(WW, 260), 0); gl.addColorStop(0, "rgba(255,250,230,.22)"); gl.addColorStop(1, "rgba(255,250,230,0)"); g.fillStyle = gl; g.fillRect(X0, 18, Math.min(WW, 260), wy - 18); }
    // 腰の高さの板（日本の学校は緑）。縦の板目と、上の見切り
    const wain = jp ? "#7f9a78" : "#8a8a80";
    R(g, X0, wy, WW, 18, wain); R(g, X0, wy, WW, 2, shade(wain, 0.2)); R(g, X0, wy + 16, WW, 2, shade(wain, -0.3));
    for (let x = X0 + 4; x < X0 + WW; x += 10) R(g, x, wy + 3, 1, 12, shade(wain, -0.12));
    // 床（灰色と緑のタイル。目地と、すり減ったところ）
    R(g, X0, fy, WW, HH - fy, "#9aa294");
    for (let y = fy, k = 0; y < HH; y += 12, k++) for (let x = X0 + (k % 2) * 12; x < X0 + WW; x += 24) R(g, x, y, Math.min(12, X0 + WW - x), Math.min(12, HH - y), "#8a9284");
    for (let y = fy; y < HH; y += 12) R(g, X0, y, WW, 1, "#7a8274");
    for (let x = X0; x < X0 + WW; x += 12) R(g, x, fy, 1, HH - fy, "rgba(122,130,116,.55)");
    for (let k = 0; k < WW / 4; k++) R(g, X0 + Math.floor(hs(k * 17 + 3) * WW), fy + Math.floor(hs(k * 5 + 1) * (HH - fy)), 2, 1, "rgba(255,255,255,.08)");
    g.fillStyle = SKY[part].pool;
    g.beginPath(); g.moveTo(X0 + 10, fy); g.lineTo(X0 + 90, fy); g.lineTo(X0 + 150, HH); g.lineTo(X0 + 10, HH); g.closePath(); g.fill();
    // 窓（アルミの枠・窓台・ブラインド・ひも）
    const wx = X0 + 20, wy0 = 26, ww = 60, wh = 52, sky = SKY[part];
    R(g, wx - 4, wy0 - 4, ww + 8, wh + 8, "#b8bcb4"); R(g, wx - 3, wy0 - 3, ww + 6, wh + 6, "#f4f1e6"); R(g, wx - 3, wy0 - 3, ww + 6, 1, "#ffffff");
    sky.bands.forEach((c, k) => R(g, wx, wy0 + Math.floor((k * wh) / 4), ww, Math.ceil(wh / 4) + 1, c));
    for (let k = 0; k < 9; k++) { const bw = 5 + Math.floor(hs(k * 3 + 11) * 6), bh = 6 + Math.floor(hs(k * 7 + 5) * 9); R(g, wx + k * 7, wy0 + wh - bh, bw, bh, sky.far); } // 遠くの建物
    R(g, wx, wy0 + wh - 4, ww, 4, shade(sky.far, -0.15));
    if (jp) { O(wx + 10, wy0 + wh - 10, 9, 5, "#f4b6c8"); O(wx + 48, wy0 + wh - 7, 9, 5, "#f4b6c8"); O(wx + 12, wy0 + wh - 12, 4, 2, "#fbd4de"); }
    for (let y = wy0; y < wy0 + 22; y += 3) { R(g, wx, y, ww, 2, "#e8e8e0"); R(g, wx, y + 1, ww, 1, "#c8c8c0"); } // 上げかけのブラインド
    R(g, wx, wy0 + 22, ww, 2, "#b8b8b0"); R(g, wx + ww / 2 - 1, wy0, 2, wh, "#f4f1e6"); R(g, wx + ww / 2 + 1, wy0, 1, wh, "#c8c8c0");
    R(g, wx + ww - 6, wy0, 1, 34, "#9a9a92"); R(g, wx + ww - 7, wy0 + 34, 3, 3, "#9a9a92"); // ひも
    R(g, wx - 6, wy0 + wh + 3, ww + 12, 4, "#e8e4d8"); R(g, wx - 6, wy0 + wh + 6, ww + 12, 1, "#a8a89c"); // 窓台
    // 予定表（白板。アルミの枠、曜日の列、マーカーの線、磁石、受け皿）
    const bw = Math.min(220, WW - 240), bx = X0 + WW / 2 - bw / 2;
    g.globalAlpha = 0.18; R(g, bx + 1, 24, bw + 4, 66, "#000"); g.globalAlpha = 1;
    R(g, bx - 2, 22, bw + 4, 66, "#8a8e92"); R(g, bx - 2, 22, bw + 4, 1, "#d8dce0"); R(g, bx, 24, bw, 62, "#fbfbf6");
    R(g, bx, 24, bw, 5, "#e4ecf6");
    for (let k = 0; k < 6; k++) R(g, bx + 4, 30 + k * 9, bw - 8, 1, "#c0cce0");
    for (let k = 1; k < 6; k++) R(g, bx + (k * bw) / 6, 26, 1, 58, "#d8dee8");
    for (let k = 0; k < 6; k++) R(g, bx + (k * bw) / 6 + 4, 25, 8, 2, "#7a8aa8"); // 曜日
    const rr = rng(53);
    for (let k = 0; k < 14; k++) R(g, bx + 6 + Math.floor(rr() * (bw - 30)), 31 + Math.floor(rr() * 6) * 9, 8 + Math.floor(rr() * 16), 2, ["#2e6ad0", "#d8402e", "#1a1a1a"][k % 3]);
    for (let k = 0; k < 4; k++) { O(bx + 12 + k * Math.floor(bw / 4), 28, 2, 2, ["#d8402e", "#2e6ad0", "#e2b84a", "#3aa05a"][k]); O(bx + 11 + k * Math.floor(bw / 4), 27, 0.6, 0.6, "#ffffff"); }
    R(g, bx + 6, 86, bw - 12, 3, "#7a7a7a"); R(g, bx + 6, 86, bw - 12, 1, "#a8a8a8"); R(g, bx + 10, 85, 8, 2, "#2e6ad0"); R(g, bx + 20, 85, 8, 2, "#d8402e"); R(g, bx + bw - 26, 84, 12, 3, "#3a3a3a"); R(g, bx + bw - 26, 84, 12, 1, "#5a5a5a");
    // 校内News の新聞（予定表の右に画びょうでとめる。指示書 050）
    const nx = bx + bw + 14;
    R(g, nx + 2, 28, 30, 44, "rgba(0,0,0,.22)"); R(g, nx, 26, 30, 44, "#f4f1e6"); R(g, nx, 26, 30, 7, "#c0392b"); R(g, nx, 47, 30, 1, "#e0dccc");
    for (let k = 0; k < 6; k++) R(g, nx + 3, 37 + k * 5, k < 2 ? 14 : 24, 2, "#8a8a80");
    R(g, nx + 19, 36, 8, 9, "#8a7a62"); R(g, nx + 20, 37, 6, 4, "#c9b38a");
    R(g, nx + 13, 23, 4, 4, "#d8402e"); R(g, nx + 13, 23, 2, 2, "#ff8a8a");
    // 予定表の右下の「リクエスト箱」（指示書 051）
    { const qx = bx + bw + 16;
      g.globalAlpha = 0.2; R(g, qx + 2, 78, 24, 24, "#000"); g.globalAlpha = 1;
      R(g, qx, 76, 24, 24, "#3e2814"); R(g, qx + 1, 77, 22, 22, "#a8743e"); R(g, qx + 1, 77, 22, 2, "#c9935a"); R(g, qx + 1, 79, 1, 20, "#c9935a");
      R(g, qx + 5, 81, 14, 2, "#1d1712"); R(g, qx + 5, 83, 14, 1, "#6a4a2a"); R(g, qx + 3, 86, 18, 10, "#f4f1e6"); R(g, qx + 3, 86, 18, 2, "#c0392b");
      R(g, qx + 5, 90, 12, 1, "#5a4a3a"); R(g, qx + 5, 93, 8, 1, "#5a4a3a"); }
    // 時計（縁・目盛り。針は毎コマ）とカレンダー（くぎにかけ、2つの輪）
    clockFace(g, X0 + WW - 40, 34);
    for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2; R(g, X0 + WW - 40 + Math.round(Math.sin(a) * 5), 34 - Math.round(Math.cos(a) * 5), 1, 1, "#222"); } // 3・6・9・12 の目盛りは太く
    R(g, X0 + WW - 46, 28, 3, 1, "#ffffff");
    g.globalAlpha = 0.18; R(g, X0 + WW - 54, 52, 32, 30, "#000"); g.globalAlpha = 1;
    R(g, X0 + WW - 56, 50, 32, 30, "#f8f6ee"); R(g, X0 + WW - 56, 50, 32, 6, "#d8402e"); R(g, X0 + WW - 41, 47, 2, 2, "#5a5a5a");
    R(g, X0 + WW - 50, 49, 2, 3, "#9a9a9a"); R(g, X0 + WW - 32, 49, 2, 3, "#9a9a9a");
    for (let k = 0; k < 15; k++) R(g, X0 + WW - 53 + (k % 5) * 6, 59 + Math.floor(k / 5) * 6, 3, 3, k === 8 ? "#d8402e" : (k % 5 === 4 ? "#2e6ad0" : "#555"));
    // 書類の棚（左の窓の右。ガラスの戸、背に札のあるファイル、取っ手）
    const sh = X0 + 92;
    if (WW > 360) {
      g.globalAlpha = 0.2; R(g, sh + 3, 32, 40, 72, "#000"); g.globalAlpha = 1;
      R(g, sh, 30, 40, 72, "#7a7f86"); R(g, sh, 30, 40, 1, "#a8aeb6"); R(g, sh + 2, 32, 36, 68, "#5a5f66");
      for (let y = 34; y < 100; y += 22) {
        R(g, sh + 2, y + 18, 36, 2, "#7a7f86");
        for (let k = 0; k < 6; k++) { const c = ["#2e6ad0", "#d8402e", "#e2b84a", "#3aa05a", "#8a4ad0", "#f4f1e6"][(k + y) % 6], h = 18 - (k % 3 === 1 ? 2 : 0); R(g, sh + 4 + k * 6, y + 18 - h, 5, h, c); R(g, sh + 4 + k * 6, y + 18 - h, 1, h, "rgba(255,255,255,.25)"); R(g, sh + 5 + k * 6, y + 18 - h + 3, 3, 3, "#f4f1e6"); }
      }
      g.globalAlpha = 0.14; P([[sh + 4, 32], [sh + 14, 32], [sh + 30, 100], [sh + 20, 100]], "#ffffff"); g.globalAlpha = 1; // ガラスの照り
      R(g, sh + 19, 32, 2, 68, "#8a8f96"); R(g, sh + 16, 64, 2, 6, "#c9ccd1"); R(g, sh + 22, 64, 2, 6, "#c9ccd1");
    }
    // 左の壁ぎわの戸棚（木目・2つの戸・つまみ。上にポット。黒電話は毎コマ）
    pn.Sh(X0 + 8, X0 + 56, -10, 0.22);
    R(g, X0 + 8, fy + 4, 48, 24, OUT); R(g, X0 + 9, fy + 5, 46, 22, "#7a5230"); R(g, X0 + 9, fy + 5, 46, 3, "#9c6f40");
    for (let k = 0; k < 5; k++) R(g, X0 + 12 + Math.floor(hs(k * 9 + 2) * 36), fy + 10 + (k % 3) * 5, 6 + (k % 3) * 2, 1, "#6a4426");
    R(g, X0 + 31, fy + 9, 1, 17, "#5a3a20"); R(g, X0 + 11, fy + 9, 19, 16, "rgba(0,0,0,.06)"); R(g, X0 + 26, fy + 15, 3, 2, "#e2b84a"); R(g, X0 + 34, fy + 15, 3, 2, "#e2b84a");
    R(g, X0 + 40, fy - 10, 12, 14, "#d0d0c8"); R(g, X0 + 41, fy - 9, 10, 12, "#e8e8e0"); R(g, X0 + 41, fy - 9, 2, 12, "#ffffff"); R(g, X0 + 42, fy - 12, 8, 2, "#888"); R(g, X0 + 44, fy - 13, 4, 1, "#666"); R(g, X0 + 50, fy - 6, 3, 6, "#888"); R(g, X0 + 44, fy - 4, 3, 2, "#d8402e"); // ポット
    // 鉢植え（右の壁ぎわ。素焼きの鉢の縁、重なった葉）
    pn.Sh(X0 + WW - 24, X0 + WW - 10, -8, 0.22);
    R(g, X0 + WW - 24, fy + 6, 14, 14, "#b0603a"); R(g, X0 + WW - 25, fy + 5, 16, 3, "#c97a4a"); R(g, X0 + WW - 23, fy + 9, 3, 10, "#c97a4a");
    for (const [dx, dy, w, c] of [[-6, -6, 10, "#2e7a32"], [4, -10, 8, "#3a8a3a"], [-2, -14, 8, "#3a8a3a"], [6, -4, 8, "#2e7a32"], [0, -18, 6, "#4aa04a"], [-8, -12, 7, "#4aa04a"]]) { O(X0 + WW - 18 + dx + w / 2, fy + 6 + dy + 1, w / 2, 1.8, c); R(g, X0 + WW - 18 + dx + 1, fy + 6 + dy, w - 3, 1, "#6ac06a"); }
    R(g, X0 + WW - 18, fy - 12, 1, 18, "#2e5a2a");
    // 入口（右下。枠・すりガラス・取っ手・けり板）
    R(g, X0 + WW - 8, HH - 80, 8, 80, "#4a321c"); R(g, X0 + WW - 6, HH - 76, 6, 76, "#7d8c7e"); R(g, X0 + WW - 5, HH - 66, 4, 22, "#dfe9e4"); R(g, X0 + WW - 5, HH - 66, 1, 22, "#ffffff");
    R(g, X0 + WW - 6, HH - 12, 6, 10, "#9aa8a0"); R(g, X0 + WW - 6, HH - 36, 2, 5, "#c9ccd1");
    if (SKY[part].dark) { g.fillStyle = `rgba(12,16,40,${SKY[part].dark * 0.5})`; g.fillRect(X0, 0, WW, HH); }
    // いす（先生の後ろ。背もたれの縫い目と、床の影）
    staff.list.forEach((q, k) => {
      const sp = staffSeat(k), X = sp.x * 2, Y = sp.y * 2;
      R(g, X - 20, Y - 34, 40, 18, OUT); R(g, X - 19, Y - 33, 38, 16, "#2e3a4a"); R(g, X - 19, Y - 33, 38, 2, "#4a5a6a"); R(g, X - 19, Y - 19, 38, 2, "#222a36");
      for (let s = -12; s <= 12; s += 12) R(g, X + s, Y - 30, 1, 10, "#263040");
      R(g, X - 19, Y - 33, 2, 16, "#3e4c5e");
    });
    // 机（先生の前）。灰色の事務机に緑のマット、引き出しの取っ手、床の影。机の上の物もここで描く（毎コマ変わる所は drawStaff）
    g = dk.g; g.setTransform(DOT / 2, 0, 0, DOT / 2, 0, Y0 * DOT / 2);
    const pd = PX().pen(g);
    staff.list.forEach((q, k) => {
      const sp = staffSeat(k), X = sp.x * 2, Y = sp.y * 2;
      pd.floorAt(Y + 15); pd.Sh(X - 40, X + 40, -10, 0.18);
      R(g, X - 41, Y - 4, 82, 20, OUT);
      R(g, X - 40, Y - 3, 80, 5, "#b8bcc0"); R(g, X - 40, Y - 3, 80, 1, "#d8dce0"); R(g, X - 34, Y - 3, 68, 3, "#4a7a5a"); R(g, X - 34, Y - 3, 68, 1, "#6a9a7a"); R(g, X - 30, Y - 2, 14, 1, "rgba(255,255,255,.18)"); // 天板とマット
      R(g, X - 40, Y + 2, 80, 13, "#8a9098"); R(g, X - 40, Y + 2, 80, 1, "#a8aeb6"); R(g, X - 40, Y + 2, 2, 13, "#9aa0a8");
      R(g, X + 8, Y + 4, 30, 4, "#7a8088"); R(g, X + 8, Y + 9, 30, 4, "#7a8088"); R(g, X + 8, Y + 4, 30, 1, "#9aa0a8"); R(g, X + 8, Y + 9, 30, 1, "#9aa0a8");
      R(g, X + 20, Y + 5, 6, 1, "#c8ccd0"); R(g, X + 20, Y + 10, 6, 1, "#c8ccd0"); R(g, X + 34, Y + 5, 1, 1, "#3a3a3a"); // 引き出し・取っ手・鍵穴
      R(g, X - 36, Y + 4, 20, 9, "#828890"); R(g, X - 36, Y + 4, 20, 1, "#9aa0a8"); R(g, X - 28, Y + 8, 4, 1, "#c8ccd0");
      R(g, X - 40, Y + 15, 80, 2, "rgba(0,0,0,.2)");
      deskStatic(g, q.room.id, X, Y - 4, jp);
    });
    staff.layers = { key, bg: bg.cv, desks: dk.cv };
    return staff.layers;
  }
  const STAFF_PERF = { n: 0, sum: 0, last: 0 }; // 1コマを描く時間（確認用。指示書 082）
  const ROOM_PERF = { n: 0, sum: 0, max: 0, build: 0, builds: 0, parts: {} }; // 教室の1コマ（動かす・描く）の時間（確認用。指示書 086）。止まった絵を作り直した時間（build）は別に数える
  const roomPart = (k, t0) => { ROOM_PERF.parts[k] = (ROOM_PERF.parts[k] || 0) + performance.now() - t0; return performance.now(); };
  const NOTICE_SHOWN = []; // 貼った紙の種類（確認用。指示書 084）
  const CORR_PERF = { n: 0, sum: 0, max: 0, build: 0, builds: 0 }; // 廊下の1コマ（動かす・描く）の時間と、動かない絵を描いた時間（確認用。指示書 084）
  function drawStaff(now) {
    const t0 = performance.now();
    const Ls = buildStaffLayers();
    const D = DOT, oyPx = staff.oy * D;
    const toHalf = () => ctx.setTransform(D / 2, 0, 0, D / 2, 0, oyPx);
    const toDot = () => ctx.setTransform(D, 0, 0, D, 0, oyPx);
    const toPx = () => ctx.setTransform(1, 0, 0, 1, 0, 0);
    toPx(); ctx.drawImage(Ls.bg, 0, 0); toHalf();
    const X0 = staff.ox * 2, WW = staff.W * 2, fy = STAFF_FLOOR * 2;
    // 時計の針
    const { hour } = jst(), m = new Date().getMinutes(), ccx = X0 + WW - 40, ccy = 34;
    const hand = (a, len) => { for (let k = 0; k <= len; k++) R(ctx, ccx + Math.round(Math.sin(a) * k), ccy - Math.round(Math.cos(a) * k), 1, 1, "#222"); };
    hand(((hour % 12) + m / 60) / 12 * Math.PI * 2, 4); hand((m / 60) * Math.PI * 2, 6);
    // 黒電話（鳴っているときはゆれて、ベルの線が出る）
    const shake = staff.ring ? (((now / 60) | 0) % 2 ? 1 : -1) : 0;
    const px0 = X0 + 14 + shake;
    R(ctx, px0, fy - 8, 22, 12, OUT); R(ctx, px0 + 1, fy - 7, 20, 10, "#1a1a1a"); R(ctx, px0 + 2, fy - 12, 18, 5, "#222"); R(ctx, px0 + 1, fy - 13, 4, 3, "#222"); R(ctx, px0 + 17, fy - 13, 4, 3, "#222");
    ellipse(ctx, px0 + 11, fy - 2, 4, 4, "#e0e0e0"); ellipse(ctx, px0 + 11, fy - 2, 1, 1, "#1a1a1a");
    for (let k = 0; k < 8; k++) { const a = -2.4 + k * 0.6; R(ctx, px0 + 11 + Math.round(Math.cos(a) * 3), fy - 2 + Math.round(Math.sin(a) * 3), 1, 1, "#6a6a6a"); } // ダイヤルの穴（指示書 082）
    R(ctx, px0 + 2, fy - 12, 18, 1, "#4a4a4a"); R(ctx, px0 + 21, fy - 6, 1, 4, "#1a1a1a"); R(ctx, px0 + 22, fy - 3, 2, 1, "#1a1a1a"); R(ctx, px0 + 24, fy - 2, 1, 3, "#1a1a1a"); // 受話器の照りと、くるくるのコード
    // レコードプレーヤー（指示書 041。半ドット）
    const rpx = X0 + WW - 72, rpy = fy - 14;
    R(ctx, rpx, rpy + 6, 32, 10, OUT); R(ctx, rpx + 1, rpy + 7, 30, 8, "#8a5a32"); R(ctx, rpx + 1, rpy + 7, 30, 2, "#a8743f");
    ellipse(ctx, rpx + 12, rpy + 6, 9, 3, "#1d1d1d"); ellipse(ctx, rpx + 12, rpy + 6, 7, 2, "#2a2a2a"); ellipse(ctx, rpx + 12, rpy + 6, 3, 1, "#d8463c"); R(ctx, rpx + 4, rpy + 5, 4, 1, "rgba(255,255,255,.25)");
    R(ctx, rpx + 25, rpy, 2, 7, "#c9ccd1"); R(ctx, rpx + 20, rpy, 6, 2, "#c9ccd1");
    // 鍵のかかった引き出し（謎解き。指示書 042。始めてから出る）
    if (MY() && MY().started()) {
      const dx = rpx, dy = fy + 6, op = MY().solved("lock");
      R(ctx, dx, dy, 32, 18, OUT); R(ctx, dx + 1, dy + 1, 30, 16, "#6e4626"); R(ctx, dx + 3, dy + 3, 26, 12, op ? "#2a1a0c" : "#8a5a32");
      R(ctx, dx + 13, dy + 7, 6, 3, "#e2b84a"); if (!op) R(ctx, dx + 24, dy + 6, 3, 5, "#c9ccd1");
    }
    if (staff.ring) { R(ctx, X0 + 8, fy - 18, 4, 2, "#222"); R(ctx, X0 + 38, fy - 18, 4, 2, "#222"); R(ctx, X0 + 6, fy - 12, 2, 4, "#222"); R(ctx, X0 + 42, fy - 12, 2, 4, "#222"); }
    // 先生（机に座ってこちらを向く。顔は写真）
    staff.list.forEach((q, k) => {
      const sp = staffSeat(k);
      const bob = q.wave ? Math.round(Math.sin(q.wave * 20)) : 0;
      teacherBody(ctx, sp.x * 2, sp.y * 2, q.room.id, bob, q.wave > 0); // 体と服（指示書 082）。顔は写真
      if (q.face && sheetReady(sheetImg(q.face.sheet))) { // 読めなかった絵（前の回の消えた絵など）は描かない（指示書 132）
        const { tile, cols } = faces, hs = 24, hx = sp.x * 2 - 12, hy = sp.y * 2 - 38 + bob;
        R(ctx, hx - 2, hy - 2, hs + 4, hs + 4, OUT);
        ctx.drawImage(sheetImg(q.face.sheet), (q.face.i % cols) * tile, Math.floor(q.face.i / cols) * tile, tile, tile, hx, hy, hs, hs);
      }
    });
    toPx(); ctx.drawImage(Ls.desks, 0, 0); toHalf();
    staff.list.forEach((q, k) => {
      const sp = staffSeat(k);
      teacherHands(ctx, sp.x * 2, sp.y * 2, q.wave > 0);
      deskLive(ctx, q.room.id, sp.x * 2, sp.y * 2 - 4, now);
      if (staff.picked === q.n.id) { ctx.strokeStyle = "#f3d86b"; ctx.lineWidth = 1; ctx.strokeRect(sp.x * 2 - 15.5, sp.y * 2 - 41.5, 31, 43); }
    });
    toPx();
    placeStaffLabels();
    const ms = performance.now() - t0;
    STAFF_PERF.n++; STAFF_PERF.sum += ms; STAFF_PERF.last = ms;
  }

  // ---------------------------------------------------------------- 押せるもの（指示書 023）
  // 画面ごとに、押せるものをここに登録する。目印・札・押したときの反応は touch.js（window.Touch）の共通の部品を使う。
  // 1つ: { id, kind: "go"（どこかへ移る・画面が開く）| "act"（その場で何か起きる）, name, verb（押すと起きること）,
  //        rect: [x, y, w, h]（ドット。廊下は世界の座標、教室と職員室は画面の座標）または el（ボタン）, act(n) → 結果 }
  // act の結果: { text（起きたことの言葉）, buttons, result: "say" | "go" | "tag" | "menu" | "dialog" }
  // 新しく押せるものを足すときは、ここに登録する（目印・札・反応・自動の確認が、それだけで付く）
  const touch = { log: [], n: new Map(), focus: null, hover: null, glowUntil: 0, tour: null, syncAt: 0, lastScene: null };
  const TC = () => window.Touch;
  const nm = (n) => n.ja || n.name; // 学校の名札と同じく、日本語の名前があればそれ
  const inRect = (r, x, y) => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3];
  const firstAlbum = (n) => datedAlbums(n)[0];
  function hm() {
    const t = new Date(Date.now() + 9 * 3600e3);
    return `${t.getUTCHours()}時${String(t.getUTCMinutes()).padStart(2, "0")}分`;
  }
  // 「N年前の今年」に出たアルバム（graph.json の事実だけ）。roomId を渡すとその教室の人から
  function albumYearsAgo(roomId) {
    const year = new Date().getFullYear();
    const cands = [];
    for (const n of data.nodes) {
      if (!n.rooms || !n.rooms.length || (roomId && n.rooms[0] !== roomId)) continue;
      for (const a of datedAlbums(n)) if (year - a.y >= 5 && (year - a.y) % 5 === 0) cands.push({ n, a, age: year - a.y });
    }
    if (!cands.length) return roomId ? albumYearsAgo(null) : null;
    cands.sort((p, q) => (q.n.pop || 0) - (p.n.pop || 0));
    const top = cands.slice(0, 40);
    return top[Math.floor(Math.random() * top.length)];
  }
  // 自動販売機などで出す1枚（よく知られた人から選ぶ）
  function randomAlbum(roomId) {
    const list = data.nodes.filter((n) => n.rooms && n.rooms.length && (!roomId || n.rooms[0] === roomId) && firstAlbum(n))
      .sort((p, q) => (q.pop || 0) - (p.pop || 0)).slice(0, 80);
    if (!list.length) return roomId ? randomAlbum(null) : null;
    const n = list[Math.floor(Math.random() * list.length)];
    const al = datedAlbums(n);
    return { n, a: al[Math.floor(Math.random() * al.length)] };
  }
  // その教室で、影響を与えた人の数が多い順
  // ---- 教室のポスター（指示書 072）。古い人・新しい人・影響の多い人の3種類。中身は今の吹き出しの言葉と同じ
  const POSTER_KINDS = ["old", "new", "top"];
  function posterOf(roomId, kind) {
    if (!data) return null;
    const rm = data.rooms.find((r) => r.id === roomId);
    const ppl = data.nodes.filter((q) => q.rooms && q.rooms[0] === roomId && q.since).sort((p, q) => p.since - q.since);
    if (kind === "old" && ppl[0]) return { n: ppl[0], head: "この教室で いちばん古い", sub: sinceLabel(ppl[0]) };
    if (kind === "new" && ppl.length) { const x = ppl[ppl.length - 1]; return { n: x, head: "この教室で いちばん新しい", sub: sinceLabel(x) }; }
    const top = influencers(roomId)[0];
    if (kind === "top" && top) return { n: top.n, head: "いちばん多くの人に 影響を与えた", sub: `${rm ? rm.count : ppl.length}組のうち ${top.k}組へ` };
    return null;
  }
  function posterPhoto(n, size) {
    const f = faceOf(n), im = f && sheetImg(f.sheet);
    const d = document.createElement("div");
    d.className = "fp-photo";
    if (!f || !im) { d.textContent = nm(n).slice(0, 1); d.classList.add("none"); return d; }
    const { tile, cols } = faces;
    d.style.backgroundImage = `url(${im.src})`;
    d.style.backgroundSize = `${cols * size}px auto`;
    d.style.backgroundPosition = `${-(f.i % cols) * size}px ${-Math.floor(f.i / cols) * size}px`;
    d.dataset.tile = String(tile);
    return d;
  }
  // from: 画面の上の四角（壁のポスターの所）。ない（生徒手帳から開いた）ときは真ん中から
  function openPoster(roomId, kind, from) {
    const p = posterOf(roomId, kind);
    if (!p) return false;
    const rm = data.rooms.find((r) => r.id === roomId);
    const credit = faces && faces.files && faces.files[p.n.id];
    window.Find.poster({
      key: `${data.edition || "world"}:${roomId}:${kind}`, edition: data.edition || "world", room: roomId, roomName: rm ? rm.name : roomId, kind,
      head: p.head, name: nm(p.n), en: p.n.ja && p.n.name !== p.n.ja ? p.n.name : "", sub: p.sub, photo: (size) => posterPhoto(p.n, size),
      credit: credit ? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(credit.replace(/ /g, "_"))}` : "",
      school: data.edition === "jp" ? "日本の棟" : "世界の棟",
      from: from && performance.now() - (from.at || 0) < 2000 ? from : null,
      board: () => goBoard(p.n),
    });
    return true;
  }
  function influencers(roomId) {
    return data.nodes.filter((n) => n.rooms && n.rooms[0] === roomId).map((n) => ({ n, k: rel(n.id).to.length }))
      .filter((x) => x.k > 0).sort((p, q) => q.k - p.k);
  }
  function goBoard(n) {
    if (handlers.board) handlers.board(n.rooms[0], n.id);
    else if (onEnterRoom) { stop(); root.hidden = true; onEnterRoom(n.rooms[0], n.id); }
  }
  const toBoardBtn = (n) => [{ label: "黒板で見る", act: () => goBoard(n) }];
  const albumLine = (x) => `${nm(x.n)}『${albumTitle(x.a.t)}』（${x.a.y}年）`;
  const pickN = (arr, n) => arr[(n - 1) % arr.length];
  const PART_JA = { morning: "朝", day: "昼", evening: "夕方", night: "夜" };

  // ---- 廊下
  const SPOT_VERB = { diary: "拾う", principal: "調べる", frames: "並べ替える", broadcast: "調べる", panel: "開けてみる", locker: "開けてみる", board: "見る", cowbell: "スティックで叩く", clock: "今の時刻", trophy: "いちばんの人", pick: "拾う",
    plant: "かげを見る", vending: "1枚出てくる", metronome: "ネジを巻く", cloth: "見る", radio: "聴く" };
  const SPOT_TARGET = { cowbell: "cowbell", metronome: "metronome" }; // 使い先（指示書 041）
  // 押したあとに実在の人・曲・作品が1つ分からない、動くだけのしかけ（指示書 038）。絵と置き場所は残す
  // 041 で、ピックと鉢植えは拾う場所、非常ベルとメトロノームは使い先になった
  const QUIET_SPOTS = new Set([]);
  function spotReact(s, n) {
    if (s.kind === "pick" && s.gone) return { text: "ピックはもう持ち物の中。弦のあるものに使えそう" };
    touchSpot(s);
    switch (s.kind) {
      case "locker": {
        // 押すたびに、間にはさまっていた実在の1枚（指示書 038）。
        // クラシックの教室の人は作品の年を話さない（指示書 018）ので、ほかの教室の1枚から選ぶ
        const x = randomAlbum("classical") || randomAlbum(null);
        // 奥にドラムのスティック（初めて開けたとき。指示書 041）
        return withItem(x ? { text: `楽譜がなだれ落ちた！ 間にはさまっていたのは${albumLine(x)}`, buttons: toBoardBtn(x.n) } : { text: "楽譜がなだれ落ちた！" }, "sticks");
      }
      case "cowbell": return useTarget("cowbell"); // スティックで叩くとトリビア（指示書 041）
      case "diary": case "principal": case "frames": case "broadcast": case "panel": case "radio": { // 謎解き（指示書 042・065・074）
        const r = MY() && MY().spot(s.mystery);
        return r || { text: s.kind === "principal" ? "校長室の扉。いまは開かない" : "" };
      }
      case "clock": {
        const x = albumYearsAgo(null);
        return x ? { text: `今は${hm()}。${x.age}年前の今年、${albumLine(x)}が出た`, buttons: toBoardBtn(x.n) } : { text: `今は${hm()}` };
      }
      case "trophy": {
        const rm = data.rooms[Math.min(5, data.rooms.length - 1)];
        const list = influencers(rm.id);
        const k = (n - 1) % Math.max(1, Math.min(3, list.length));
        const x = list[k];
        if (!x) return { text: "トロフィー棚がきらりと光った" };
        return { text: `${rm.name}の教室で${k ? `${k + 1}番目に` : "いちばん"}多くの人に影響を与えたのは${nm(x.n)}（${x.k}組）`, buttons: toBoardBtn(x.n) };
      }
      case "pick": return withItem(null, "pick", "ピックはもう拾った");
      case "plant": return withItem(null, "memo", "鉢植えのかげは、もう探した"); // かげに電話番号のメモ（指示書 041）
      case "vending": {
        const x = randomAlbum(null);
        // おつりの口に6ペンス硬貨（初めて押したとき。指示書 041）
        return withItem(x ? { text: `ガコン！ ${albumLine(x)}が出てきた`, buttons: [{ label: "この人の黒板へ", act: () => goBoard(x.n) }] } : { text: "ガコン！" }, "sixpence");
      }
      case "metronome": return useTarget("metronome"); // ネジを巻く鍵で動かすとトリビア（指示書 041）
      case "board": return { text: "掲示板: 今日は貼り紙がない" };
      case "cloth": return { text: "まだ布がかかっている" }; // 謎解きを始める前の額の壁（069）
      default: return { text: `${s.label}がゆれた` };
    }
  }
  // ---- 名言（指示書 039）。docs/data/quotes.json の、本人が言ったと出典で確かめた言葉だけ
  let quotes = null, quotesAsked = false;
  const quoteOrder = new Map(); // 教室ごとの、まだ出していない言葉の順番（一巡するまで同じ言葉を出さない）
  // 学校の画面（廊下・教室・職員室）を開いたときに読む。黒板だけを開いたときは読まない（スマホで最初に読む量を減らす。指示書 004）
  function loadQuotes() {
    if (quotesAsked) return;
    quotesAsked = true;
    try {
      fetch("data/quotes.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : [])).then((j) => { quotes = Array.isArray(j) ? j : []; })
        .catch(() => { quotes = []; });
    } catch (_) { quotes = []; }
  }
  // 前の ID（別名 alt。指示書 037）で書いた言葉も、その人の言葉として出す
  const nodeById = (id) => data && (data.nodes.find((x) => x.id === id) || data.nodes.find((x) => (x.alt || []).includes(id)));
  const roomOfNode = (id) => { const x = nodeById(id); return x && x.rooms ? x.rooms[0] : null; };
  // だれの言葉か（バンドの名前で載せた言葉は、話したメンバーの名前も）
  function quoteWho(q) {
    const n = nodeById(q.id);
    const name = n ? nm(n) : q.name;
    return q.speaker ? `${name}の${q.speaker}` : name;
  }
  const quoteWhen = (q) => `${q.where}、${String(q.date).slice(0, 4)}年`;
  function quoteButtons(q) {
    const n = nodeById(q.id);
    const out = [{ label: "出典 ↗", act: () => window.open(q.url, "_blank", "noopener") }];
    if (n) out.push({ label: "この人の黒板へ", act: () => goBoard(n) });
    return out;
  }
  // 廊下で、その場所にいちばん近い教室
  function roomNearX(x) {
    let best = null, d = Infinity;
    data.rooms.forEach((r, i) => { const k = Math.abs(doorX(i) - x); if (k < d) { d = k; best = r.id; } });
    return best;
  }
  function nextQuote(roomId) {
    if (!quotes || !quotes.length) return null;
    const jp = data.edition === "jp";
    // その学校の黒板にいる人の言葉だけ（「この人の黒板へ」で移れるように）
    const mine = quotes.filter((q) => !!q.jp === jp && nodeById(q.id));
    let pool = mine.filter((q) => roomOfNode(q.id) === roomId);
    let key = `${jp ? "jp" : "w"}:${roomId}`;
    if (!pool.length) { pool = mine; key = `${jp ? "jp" : "w"}:*`; }
    if (!pool.length) return null;
    let st = quoteOrder.get(key);
    if (!st || st.i >= st.list.length) {
      const list = pool.slice();
      for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      // 一巡したあとの最初の言葉が、前の最後の言葉と同じにならないように
      if (st && list.length > 1 && list[0] === st.list[st.list.length - 1]) list.push(list.shift());
      st = { list, i: 0 };
      quoteOrder.set(key, st);
    }
    return st.list[st.i++];
  }
  let npcTalks = 0;
  // 6回に1回は、名言の代わりにアイテムのうわさ（名言とは形を変える。指示書 041）
  function npcRumor() {
    const I = IT(), D = I && I.data();
    if (!D) return null;
    const tg = D.targets.filter((t) => I.itemsFor(t.id).some((x) => !I.has(x)));
    if (!tg.length) return null;
    const t = tg[Math.floor(Math.random() * tg.length)];
    const iid = I.itemsFor(t.id).find((x) => !I.has(x)), it = I.item(iid);
    const place = t.scene === "staff" ? "職員室の" : t.scene === "corridor" ? "廊下の" : `${(data.rooms.find((r) => `classroom:${r.id}` === t.scene) || { name: "" }).name}の教室の`;
    return { text: `うわさ: ${place}${t.name}、${it.name}があれば何か分かるらしいよ（${it.where}にあるとか）`, cls: "rumor", sec: 6 };
  }
  function npcQuote(n) {
    n.talk = 6;
    npcTalks++;
    if (npcTalks % 6 === 0) { const r = npcRumor(); if (r) return r; }
    const q = nextQuote(roomNearX(n.x));
    if (!q) return { text: quotes ? "こんにちは！" : "こんにちは！（名言を読み込み中）" };
    return { text: `「${q.ja}」って、${quoteWho(q)}が言ってたよ\n${quoteWhen(q)}`, buttons: quoteButtons(q), cls: "quote", sec: 7 };
  }
  // 名札とメニューに出す、その人自身の言葉（ほかの人の言葉は出さない）
  const ownQuotes = (id) => { loadQuotes(); const alt = ((nodeById(id) || {}).alt) || []; return (quotes || []).filter((q) => q.id === id || alt.includes(q.id)); };
  const ownSeen = new Map();
  function ownQuoteBlock(id) {
    const list = ownQuotes(id);
    if (!list.length) return null;
    const k = ownSeen.get(id) || 0;
    ownSeen.set(id, k + 1);
    const q = list[k % list.length];
    const box = document.createElement("div");
    box.className = "own-quote";
    const h = document.createElement("small");
    h.textContent = q.speaker ? `メンバーの言葉（${q.speaker}）` : "この人の言葉";
    const p = document.createElement("p");
    p.textContent = `「${q.ja}」`;
    const w = document.createElement("small");
    w.textContent = quoteWhen(q);
    const a = document.createElement("a");
    a.href = q.url; a.target = "_blank"; a.rel = "noopener"; a.textContent = "出典 ↗";
    a.addEventListener("click", (e) => e.stopPropagation());
    a.addEventListener("pointerdown", (e) => e.stopPropagation());
    w.append(" ", a);
    box.append(h, p, w);
    return box;
  }
  // 説明の最初の1文（見つけたときの札。指示書 072）
  const firstLine = (t) => { const m = String(t || "").match(/^[^。！？!?]*[。！？!?]?/); return m ? m[0] : ""; };
  // ---- アイテムとトリビア（指示書 041）。持ち物とデータは items.js（window.Items）
  const IT = () => (window.Items && window.Items.ready() ? window.Items : null);
  // 拾った言葉（初めての1つには、使い方を1回だけ添える）。拾えなかったら ""
  function gotItem(id) {
    const I = IT();
    if (!I) return null;
    const r = I.give(id);
    if (!r) return null;
    const it = I.item(id);
    touch.log.push({ id: `item-${id}`, result: "item", text: it.name, at: performance.now() });
    // 手に入れたときのお祝い（指示書 049）。全部そろったときは少し豪華に
    const D = I.data(), all = D && D.items && I.have().length >= D.items.length;
    const left = D && D.items ? Math.max(0, D.items.length - I.have().length) : null;
    if (TC() && TC().celebrate) TC().celebrate({ kind: "item", id, name: it.name, img: I.artURL(id, 8), big: !!all, text: all ? `${it.name}を手に入れた！ これで全部そろった` : "",
      desc: firstLine(it.hint), first: true, left, count: I.have().length });
    return { text: `${it.name}を手に入れた。${it.hint}${r === "first" ? "\n使えそうなものを探して押してみよう（持ち物は「🎒 持ち物」）" : ""}`, img: I.artURL(id, 5) };
  }
  // 拾える場所の言葉。base（今までの中身）があれば先に、なければアイテムの言葉だけ
  function withItem(base, id, already) {
    const g = gotItem(id);
    if (!g) {
      if (base) return base;
      const I = IT(), it = I && I.item(id);
      return { text: it ? `${already || "ここはもう探した"}。${it.name}は持ち物の中` : already || "何もなかった" };
    }
    return { ...(base || {}), text: [base && base.text, g.text].filter(Boolean).join("\n"), img: g.img };
  }
  // 使い先の札の言葉（「メトロノーム: ネジを巻く」）
  const targetVerb = (tid, fallback) => { const I = IT(), t = I && I.target(tid); return t ? t.verb : fallback; };
  // 使い先を押したとき。合うアイテムを選んでいれば、すぐにトリビア。持っていれば「○○を使う」のボタン。
  // 持っていなければ、どこを探せばよいか。合わないアイテムを選んでいたら、何が合いそうか
  function useTarget(tid, base) {
    const I = IT(), tg = I && I.target(tid);
    if (!tg) return base || { text: "" };
    const p = I.plan(tid);
    if (p.use) return triviaResult(tid, p.use);
    const it = (id) => I.item(id);
    const names = p.need.map((x) => it(x).name);
    let add = null;
    if (p.wrong) add = `${it(p.wrong).name}は、${it(p.wrong).hint}。${tg.name}には${names.join("か")}が合いそう`;
    else if (!p.held.length && p.need.length) add = `${names[0]}があれば、${tg.name}で何か分かりそう。${it(p.need[0]).where}で見つかるかも`;
    const buttons = p.held.map((iid) => ({ label: `${it(iid).name}を使う`, act: () => sayTrivia(tid, iid) }));
    return { text: [base && base.text, add].filter(Boolean).join("\n") || `${tg.name}に${names.join("か")}を使えそう`, buttons: [...buttons, ...((base && base.buttons) || [])] };
  }
  function triviaResult(tid, iid) {
    const I = IT();
    const r = I && I.triviaFor(iid, tid, data.edition);
    if (!r) return { text: "まだ話が見つからない" };
    const t = r.t, n = nodeById(t.id);
    touch.log.push({ id: `use-${tid}`, result: "trivia", text: t.tid, at: performance.now() });
    const notes = [];
    if (r.itemDone) notes.push(`${I.item(iid).name}の話は全部聞いた`);
    if (r.complete) notes.push("トリビアを全部聞いた！ 学校のすみずみまで、ありがとう");
    const buttons = [];
    if (n) buttons.push({ label: "この人の黒板へ", act: () => goBoard(n) });
    // 曲があれば「▶ 聴く」（YouTube Music で、その曲を探す。今までの「▶ 聴く」と同じ）
    if (t.work) buttons.push({ label: "▶ 聴く", act: () => window.open(`https://music.youtube.com/search?q=${encodeURIComponent(`${t.work} ${t.name}`)}`, "_blank", "noopener") });
    buttons.push({ label: "出典 ↗", act: () => window.open(t.url, "_blank", "noopener") });
    return { text: `${I.item(iid).name}を使った。\n【${t.title}】${t.body}${notes.length ? `\n${notes.join("。")}` : ""}`, buttons, cls: "quote trivia", sec: 10, tid: t.tid };
  }
  // 「○○を使う」のボタンを押したとき（言葉は使い先の上に出す）
  function sayTrivia(tid, iid) {
    const r = triviaResult(tid, iid);
    const t = touchables().find((x) => x.target === tid);
    const box = (t && touchBox(t)) || { x: root.clientWidth / 2, y: root.clientHeight / 2, w: 0, h: 0 };
    if (t) TC().pulse(overlay, box);
    TC().say(overlay, box.x + box.w / 2, box.y, r.text, { buttons: r.buttons || [], id: `use-${tid}`, cls: r.cls || "", sec: r.sec || 3.2 });
  }
  // 合うアイテムを持っている使い先（目印を少し目立たせる）
  function readyTouchIds(all) {
    const I = IT();
    if (!I) return [];
    return all.filter((t) => t.target && I.itemsFor(t.target).some((x) => I.has(x))).map((t) => t.id);
  }
  // 教室の前の左右の置き物が、拾う場所か使い先か（trivia.json の scene と spot）
  function roomItemAt(side) {
    const I = IT(), D = I && I.data();
    if (!D) return {};
    const spot = side === 0 ? "prop-left" : "prop-right", sc = `classroom:${room.id}`;
    const it = D.items.find((x) => x.scene === sc && x.spot === spot), tg = D.targets.find((x) => x.scene === sc && x.spot === spot);
    return { item: it ? it.id : null, target: tg ? tg.id : null };
  }
  // リクエスト箱（指示書 051）。係の端末では名前を入れる欄と一覧、ほかの端末では案内と「探す」
  function requestBox() {
    const R = window.Requests;
    if (R && R.isOn() && R.openBox()) return { result: "dialog" };
    return { text: "リクエストは係だけが送れます。黒板にいる人は「探す」で見つかります",
      buttons: [{ label: "🔍 探す", act: () => { const b = document.getElementById("school-search-open"); if (b) b.click(); } }] };
  }
  function corridorTouchables() {
    const list = [];
    { const bx = noticeX(); list.push({ id: "reqbox", kind: "go", name: "リクエスト箱", verb: "リクエストする", rect: [bx - 10, 54, 20, 22], act: requestBox }); }
    // 窓からのぞいている人（指示書 053）。目印は付けない。出ていないときは、窓は押せるものにしない
    if (corridor.peek) for (const p of corridor.peek.list) {
      const rm = data.rooms[p.i];
      if (!rm || p.t > p.dur - PEEK_UP * 0.5) continue;
      const [wx, wy, ww, wh] = doorWindow(rm, doorX(p.i) * U - DW / 2, WALL_BASE * U - DH, data.edition === "jp")[0];
      const n = p.n, i = p.i;
      list.push({ id: `peek-${i}`, kind: "go", name: nm(n), verb: "", mark: false, rect: [wx / U - 1, wy / U - 1, ww / U + 2, wh / U + 2],
        act: () => ({ text: `${nm(n)}がのぞいている（${rm.name}の教室）`, buttons: [{ label: "この人の黒板へ", act: () => goBoard(n) }, { label: "教室に入る", act: () => goToDoor(i) }] }) });
    }
    // 自分の生徒を押すと生徒手帳（指示書 052）。目印も札も付けない（いつも光っていると邪魔なので）
    if (!corridor.entering) {
      const m = corridor.me;
      list.push({ id: "me", kind: "act", name: "自分", verb: "", mark: false, rect: [m.x - 7, m.y - 27, 14, 28],
        act: () => { window.dispatchEvent(new CustomEvent("school:me")); return { result: "dialog" }; } });
    }
    const nb = overlay.querySelector(".notice-board");
    const nw = overlay.querySelector(".news-obj");
    if (nw) list.push({ id: "news", kind: "go", name: "校内News", verb: "読む", rect: [newsX() - 19, 16, 38, 34], el: nw, act: () => { openNews(); return { result: "go" }; } });
    const tpe = overlay.querySelector(".tt-paper");
    if (tpe) list.push({ id: "today", kind: "go", name: "今日の時間割", verb: "見る", rect: [TT_PAPER.x() - TT_PAPER.w / 2, TT_PAPER.y, TT_PAPER.w, TT_PAPER.h], el: tpe, act: () => { openToday(); return { result: "go" }; } });
    const rke = overlay.querySelector(".rock-board");
    if (rke) list.push({ id: "rock", kind: "go", name: "ロックの街めぐり", verb: "見る", rect: [rockX() - ROCK.w / 2, ROCK.y, ROCK.w, ROCK.h], el: rke, act: () => { openRock(); return { result: "go" }; } });
    for (const s of hotspots()) {
      if (s.kind === "board" && nb) continue; // 貼り紙（ボタン）が受け持つ
      if (QUIET_SPOTS.has(s.kind)) continue; // 動くだけのしかけは、押せるものにしない（指示書 038。絵は残し、041 で使う）
      if (!spotShown(s)) continue; // 謎解きのしかけは、出ているときだけ（指示書 042）
      list.push({ id: `spot-${s.kind}`, kind: "act", name: s.label, verb: s.kind === "pick" && s.gone ? "拾った" : SPOT_VERB[s.kind] || "さわる",
        rect: s.hit, spot: s, target: SPOT_TARGET[s.kind] || null, act: (n) => spotReact(s, n) });
    }
    const doorRect = (x) => [x - DOOR_W / 2 - 4, WALL_BASE - DOOR_H - 15, DOOR_W + 8, DOOR_H + 21]; // 前からのドアの当たりと同じ広さ
    data.rooms.forEach((r, i) => {
      const closed = r.count < 12;
      list.push({ id: `door-${r.id}`, kind: "go", name: `${r.name}の教室`, verb: closed ? "準備中" : "入る", mark: !closed,
        rect: doorRect(doorX(i)), el: overlay.querySelector(`.plate-label[data-i="${i}"]`),
        act: () => {
          if (closed) return { text: `${r.name}の教室は準備中です` };
          if (corridor.entering) return { text: "いま教室に入るところです" };
          goToDoor(i);
          return { result: "go" };
        } });
    });
    for (const sp of SPECIAL_DOORS) {
      list.push({ id: `door-${sp.id}`, kind: "go", name: sp.name, verb: "入る", rect: doorRect(specialX(sp)),
        el: overlay.querySelector(`.plate-label[data-special="${sp.id}"]`),
        act: () => { if (corridor.entering) return { text: "いま入るところです" }; goToSpecial(sp); return { result: "go" }; } });
    }
    // 廊下の生徒: 話しかけると、近くの教室の人の名言を紹介する（指示書 039）。歩いていても押せるように、体より少し広く当たる
    corridor.npcs.forEach((n, i) => {
      list.push({ id: `npc-${i}`, kind: "act", name: "生徒", verb: "話しかける", rect: [n.x - 9, n.y - 28, 18, 29], person: true,
        act: () => npcQuote(n) });
    });
    if (nb) {
      const s = hotspots().find((q) => q.kind === "board");
      list.push({ id: "notice", kind: "go", name: "掲示板", verb: "この人の黒板へ", rect: s.hit, el: nb, act: () => { nb._go(); return { result: "go" }; } });
    }
    return list;
  }

  // ---- 教室
  const PROPS = {
    rock: [["アンプ", "ギャーン！"], ["赤いギター", "ジャーン！"]], blues: [["ハーモニカの箱", "ファ〜"], ["アコースティックギター", "ポロン"]],
    jazz: [["ピアノ", "ポロロン"], ["トランペット", "パッパラー"]], soul: [["レコードの箱", "レコードがずらり"], ["スピーカー", "ズン、ズン"]],
    hiphop: [["ターンテーブル", "キュキュッ"], ["ラジカセ", "ズンチャッ"]], pop: [["マイクスタンド", "あー、あー、マイクテスト"], ["風船", "ふわっ"]],
    electronic: [["シンセサイザー", "ピコピコ"], ["つまみの箱", "ビヨーン"]], folk: [["干し草", "ふかふか"], ["ランタンとギター", "ランタンがともった"]],
    reggae: [["スピーカー", "ズンチャ、ズンチャ"], ["ヤシの鉢", "ゆらゆら"]], classical: [["譜面台", "譜面をめくった"], ["チェロ", "ボーン"]],
  };
  function propReact(side, n) {
    // 拾う場所か使い先（指示書 041）なら、今までの1枚に、アイテムの言葉かトリビアを添える
    const at = roomItemAt(side);
    const base = propBase(side, n);
    let r = at.target ? useTarget(at.target, base) : at.item ? withItem(base, at.item) : base;
    // 謎解き（指示書 042）を始めていれば、ここで見つかるもの（破れた紙、額、切り抜き）を添える
    const m = MY() && MY().spot(`classroom:${room.id}:${side}`);
    if (m) r = { ...r, text: [r.text, m.text].filter(Boolean).join("\n"), img: m.img || r.img };
    return r;
  }
  function propBase(side, n) {
    const [name, sound] = (PROPS[room.id] || [["置き物", "ことん"], ["置き物", "ことん"]])[side];
    // 押すたびに、先生か生徒の実在の1枚（指示書 038。音の字だけの回はなくした）
    const who = side === 0 && n % 2 === 1 && room.teacher ? room.teacher.n : null;
    const pool = who ? [who] : room.students.map((s) => s.n).filter((x) => firstAlbum(x) || x.since);
    const p = pool[Math.floor(Math.random() * pool.length)];
    const a = p && firstAlbum(p);
    // クラシックの教室など、年を言える作品がない人は、活動を始めた年を話す（指示書 018）
    if (!a && p && p.since) return { text: `${name}: ${sound} この教室の${nm(p)}は${sinceSay(p, "past")}`, buttons: toBoardBtn(p) };
    if (!a) return { text: `${name}: ${sound}` };
    return { text: `${name}: ${sound} この教室の${nm(p)}は${a.y}年に『${albumTitle(a.t)}』を出した`, buttons: toBoardBtn(p) };
  }
  // 置き物の札: 使い先なら使い方、ほかは「鳴らしてみる」。見つかる物があるかは札で言わない（指示書 049）
  function propVerb(side) {
    const at = roomItemAt(side);
    if (at.target) return targetVerb(at.target, "鳴らしてみる");
    return "鳴らしてみる";
  }
  function personTouch(s, k, teacher) {
    const sp = teacher ? { x: room.teacher.x, y: TEACHER_Y } : seatPos(s.r, s.c);
    const rect = teacher ? [sp.x - 7, TEACHER_Y - 27 + room.oy, 14, 27] : [sp.x - 8, sp.y - 20 + room.oy, 16, 20];
    return { id: teacher ? "teacher" : `p-${s.n.id}`, kind: "go", name: teacher ? `${nm(s.n)}先生` : nm(s.n), verb: "名前と黒板へ", rect, person: true,
      act: () => { showNameTag(s, teacher); return { result: "tag" }; } };
  }
  function classroomTouchables() {
    const ox = room.ox, oy = room.oy, W = ROOM_W, part = partOfDay(jst().hour), jp = data.edition === "jp";
    const rm = data.rooms.find((r) => r.id === room.id);
    const list = [
      { id: "board", kind: "go", name: "黒板", verb: "年表を見る", rect: [ox + 28, BOARD_Y + oy, W - 56, BOARD_B - BOARD_Y],
        act: () => { finishToBoard(room.picked); return { result: "go" }; } },
      { id: "clock", kind: "act", name: "時計", verb: "今の時刻", rect: [ox + W - 20, 12 + oy, 10, 10],
        act: () => { const x = albumYearsAgo(room.id); return x ? { text: `今は${hm()}。${x.age}年前の今年、${albumLine(x)}が出た`, buttons: toBoardBtn(x.n) } : { text: `今は${hm()}` }; } },
      { id: "poster", kind: "act", name: "ポスター", verb: "読む", rect: [ox + W - 23, 26 + oy, 14, 19],
        act: (n) => {
          // 壁からはがれて大きな1枚になる（指示書 072）。押すたびに3種類が順に変わる
          const kind = POSTER_KINDS[(n - 1) % 3];
          if (window.Find && window.Find.poster && openPoster(room.id, kind, touch.lastBox)) return { result: "poster" };
          const ppl = data.nodes.filter((q) => q.rooms && q.rooms[0] === room.id && q.since).sort((p, q) => p.since - q.since);
          const old = ppl[0], neu = ppl[ppl.length - 1];
          // 1回目から実在の人を出す。組数だけの一言は出さない（指示書 038）
          const top = influencers(room.id)[0];
          if (n % 3 === 1 && old) return { text: `この教室でいちばん古いのは${nm(old)}（${sinceLabel(old)}）`, buttons: toBoardBtn(old) };
          if (n % 3 === 2 && neu) return { text: `この教室でいちばん新しいのは${nm(neu)}（${sinceLabel(neu)}）`, buttons: toBoardBtn(neu) };
          if (top) return { text: `この教室の${rm ? rm.count : ppl.length}組で、いちばん多くの人に影響を与えたのは${nm(top.n)}（${top.k}組）`, buttons: toBoardBtn(top.n) };
          return old ? { text: `この教室でいちばん古いのは${nm(old)}（${sinceLabel(old)}）`, buttons: toBoardBtn(old) } : { text: `${rm ? rm.name : ""}の教室のポスター` };
        } },
      { id: "prop-left", kind: "act", name: (PROPS[room.id] || [["置き物"]])[0][0], verb: propVerb(0), target: roomItemAt(0).target, rect: [ox + 3, FLOOR_Y + 13 - 30 + oy, 24, 30], act: (n) => propReact(0, n) },
      { id: "prop-right", kind: "act", name: (PROPS[room.id] || [0, ["置き物"]])[1][0], verb: propVerb(1), target: roomItemAt(1).target, rect: [ox + W - 26, FLOOR_Y + 13 - 33 + oy, 24, 33], act: (n) => propReact(1, n) },
    ];
    if (room.dutyEl) list.push({ id: "duty", kind: "go", name: "日直", verb: "名前を見る・変える", el: room.dutyEl, act: () => { openDutyInfo(); return { result: "dialog" }; } });
    if (room.teacher) list.push(personTouch(room.teacher, -1, true));
    room.students.forEach((s, k) => list.push(personTouch(s, k, false)));
    return list;
  }

  // ---- 職員室
  function staffTouchables() {
    const ox = staff.ox, oy = staff.oy, W = staff.W, fy = STAFF_FLOOR, part = partOfDay(jst().hour);
    const bw = Math.min(220, W * 2 - 240) / 2, bx = ox + W / 2 - bw / 2;
    const list = [
      { id: "s-whiteboard", kind: "act", name: "予定表", verb: "読む", rect: [bx, 11 + oy, bw, 33],
        act: (n) => {
          // 押すたびに、実在の先生の名前（指示書 038。人数だけの一言は出さない）
          const les = staff.list.filter((q) => data.lessons && data.lessons.includes(q.n.id));
          if (n % 2 === 1 && les.length) return { text: `予定表: 特別授業があるのは${les.map((q) => `${nm(q.n)}先生`).join("、")}` };
          return { text: `予定表: 担任は${staff.list.map((q) => `${q.room.name}の${nm(q.n)}先生`).slice(0, 4).join("、")}${staff.list.length > 4 ? "ほか" : ""}` };
        } },
      { id: "s-news", kind: "go", name: "校内News", verb: "読む", rect: [bx + bw + 6, 12 + oy, 17, 24], act: () => { openNews(); return { result: "go" }; } },
      { id: "s-reqbox", kind: "go", name: "リクエスト箱", verb: "リクエストする", rect: [bx + bw + 7, 37 + oy, 14, 14], act: requestBox },
      { id: "s-clock", kind: "act", name: "時計", verb: "今の時刻", rect: [ox + W - 25, 12 + oy, 10, 10],
        act: () => { const x = albumYearsAgo(null); return x ? { text: `今は${hm()}。${x.age}年前の今年、${albumLine(x)}が出た`, buttons: toBoardBtn(x.n) } : { text: `今は${hm()}` }; } },
      { id: "s-calendar", kind: "act", name: "カレンダー", verb: "今日は何の日", rect: [ox + W - 28, 25 + oy, 16, 15],
        act: () => {
          const d = todayJST().split("-").map(Number), x = albumYearsAgo(null);
          const head = `今日は${d[1]}月${d[2]}日`;
          return x ? { text: `${head}。今年で${x.age}年: ${albumLine(x)}`, buttons: toBoardBtn(x.n) } : { text: head };
        } },
    ];
    // 拾う場所と使い先（指示書 041）。動くだけだった戸棚・書類の棚・鉢植え・黒電話に中身を付け、レコードプレーヤーを置いた
    list.push(
      { id: "s-cupboard", kind: "act", name: "戸棚", verb: "開けてみる", rect: [ox + 4, fy + 3 + oy, 24, 11], act: () => withItem(null, "key", "戸棚の中は、もう探した") },
      { id: "s-shelf", kind: "act", name: "書類の棚", verb: "奥を見る", rect: [ox + 46, 15 + oy, 20, 36], act: () => withItem(null, "cable", "棚の奥は、もう探した") },
      { id: "s-plant", kind: "act", name: "鉢植え", verb: "かげを見る", rect: [ox + W - 17, fy - 3 + oy, 12, 14], act: () => withItem(null, "staffpaper", "鉢植えのかげは、もう探した") },
      { id: "s-phone", kind: "act", name: "黒電話", verb: targetVerb("phone", "電話をかける"), target: "phone", rect: [ox + 6, fy - 8 + oy, 12, 10], act: () => phoneReact() },
      { id: "s-player", kind: "act", name: "レコードプレーヤー", verb: targetVerb("record-player", "針を落とす"), target: "record-player", rect: [ox + W - 36, fy - 7 + oy, 16, 9], act: () => useTarget("record-player") },
    );
    // 謎解き（指示書 042）: レコードプレーヤーの下の、鍵のかかった引き出し
    if (MY() && MY().spotLive("staff:drawer")) list.push({ id: "s-drawer", kind: "act", name: "引き出し", verb: "番号を回す", rect: [ox + W - 36, fy + 3 + oy, 16, 9], act: () => MY().spot("staff:drawer") || { text: "" } });
    staff.list.forEach((q, k) => {
      const sp = staffSeat(k);
      list.push({ id: `t-${q.room.id}`, kind: "go", name: `${nm(q.n)}先生`, verb: "教室・黒板・特別授業へ", rect: [sp.x - 8, sp.y - 20 + oy, 16, 22], person: true,
        act: () => { openStaffMenu(q, k); return { result: "menu" }; } });
    });
    return list;
  }

  // 黒電話: 今までのトリビアの電話に、謎解き 第2章の間だけ「番号を回す」を添える（指示書 065）
  function phoneReact() {
    const r = useTarget("phone");
    const m = MY() && MY().spotLive("staff:phone") ? MY().spot("staff:phone") : null;
    if (!m) return r;
    return { ...r, text: [r && r.text, m.text].filter(Boolean).join("\n"), buttons: [...((r && r.buttons) || []), ...(m.buttons || [])] };
  }
  // ---------------------------------------------------------------- キーボード（指示書 109）
  // 廊下: 矢印・WASD で歩き、札の出ているいちばん近い物（枠が付く）を Enter・スペースで調べる。近くに札の出ている物がないときは、
  // 立っている所の物を調べる（指で押すのと同じ。押せる印のない物は、枠でも札でも示さない）。
  // 教室と職員室: 矢印で押せる印のある物を選び（枠が付く）、Enter・スペースで調べる
  const kb = { sel: null, best: null };
  // 選んでいるボタンなど（消えた画面に残った選択は数えない。教室に入ったあとの、廊下の名札など）
  const onControl = (t) => !!(t && t.closest && t !== document.body && t.isConnected && t.getClientRects().length && !t.closest("[hidden]") && t.closest("button, a[href], summary, [role='button'], [tabindex]:not([tabindex='-1']), input, textarea, select"));
  function kbItems() {
    const list = [];
    for (const t of touchables()) {
      if (t.mark === false) continue; // 押せる印のない物（見つける場所など）は選ばない
      const b = touchBox(t);
      if (b && b.w > 0 && b.x + b.w > 0 && b.y + b.h > 0 && b.x < root.clientWidth && b.y < root.clientHeight) list.push({ t, b, cx: b.x + b.w / 2, cy: b.y + b.h / 2 });
    }
    return list;
  }
  function kbMove(key) {
    const list = kbItems();
    if (!list.length) return;
    const cur = list.find((x) => x.t.id === kb.sel);
    if (!cur) { const c = { x: root.clientWidth / 2, y: root.clientHeight / 2 }; kb.sel = list.sort((a, b) => Math.hypot(a.cx - c.x, a.cy - c.y) - Math.hypot(b.cx - c.x, b.cy - c.y))[0].t.id; touch.syncAt = 0; return; }
    const dx = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0, dy = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
    let best = null;
    for (const x of list) {
      if (x === cur) continue;
      const vx = x.cx - cur.cx, vy = x.cy - cur.cy, along = vx * dx + vy * dy;
      if (along <= 2) continue; // その向きにない
      const side = Math.abs(vx * dy) + Math.abs(vy * dx);
      const score = along + side * 2;
      if (!best || score < best.score) best = { x, score };
    }
    if (best) { kb.sel = best.x.t.id; touch.syncAt = 0; }
  }
  function kbActivate() {
    if (scene === "corridor") {
      if (corridor.entering) return true;
      const t = kb.best ? touchById(kb.best) : null;
      if (t) { keyTap(t); return true; }
      // 近くに札の出ている物がないとき: 目の前の物（押せる印のない物も。指でその物を押したのと同じで、枠も札も出さない）
      const me = corridor.me;
      let near = null;
      for (const q of touchables()) {
        if (!q.rect || q.id === "me") continue;
        const d = Math.hypot(q.rect[0] + q.rect[2] / 2 - me.x, Math.max(0, q.rect[1] + q.rect[3] - me.y + 6) * 0.3);
        if (d < 24 && (!near || d < near.d)) near = { q, d };
      }
      if (near) { keyTap(near.q); return true; }
      return false; // ドアの前では、今までどおり Enter で入る
    }
    if (scene === "classroom" || scene === "staff") {
      const t = kb.sel ? touchById(kb.sel) : null;
      if (!t) { kbMove("ArrowDown"); return true; } // まだ何も選んでいないときは、まず選ぶ
      fireTouch(t);
      return true;
    }
    return false;
  }
  // 廊下で押したのと同じ（物・生徒・掲示板へは歩いて向き合ってから。ドアはドアの前へ）
  function keyTap(t) {
    if (t.spot || t.id.startsWith("npc-") || t.id.startsWith("peek-") || t.id === "notice" || t.id === "news" || t.id === "today" || t.id === "rock" || t.id === "reqbox") approach(t);
    else { fireTouch(t); keepView(); }
  }

  function touchables() {
    if (!data || !overlay) return [];
    const list = scene === "corridor" ? corridorTouchables() : scene === "classroom" ? (room.phase === "zoom" ? [] : classroomTouchables()) : scene === "staff" ? staffTouchables() : [];
    // アイテムや謎解きの文書・部品が見つかる場所には、拾う前も拾ったあとも、目印も札も付けない（指示書 049）。
    // 押せば今までどおり手に入る（押せるものの登録は残す。「？」でも光らない）
    for (const t of list) if (findSpot(t)) { t.mark = false; t.verb = ""; t.find = true; }
    return list;
  }
  // その押せるものが、アイテムか謎解きの文書・部品の見つかる場所か（trivia.json の items と、謎解きの見つかる場所）
  // 使い先（アイテムを使う所）を兼ねる置き物は、使い先として目印を残す（使い先の目印は、そこで見つかる物を示さない）
  function findSpot(t) {
    if (t.target) return false;
    const I = IT(), D = I && I.data(), finds = (MY() && MY().finds && MY().finds()) || [];
    const at = (sc, spot) => !!(D && D.items.some((x) => x.scene === sc && x.spot === spot));
    if (scene === "corridor") return !!t.spot && (at("corridor", t.spot.kind) || finds.includes(t.spot.mystery));
    if (scene === "staff") return at("staff", t.id);
    if (scene === "classroom" && (t.id === "prop-left" || t.id === "prop-right")) {
      const side = t.id === "prop-left" ? 0 : 1;
      return at(`classroom:${room.id}`, t.id) || finds.includes(`classroom:${room.id}:${side}`);
    }
    return false;
  }
  const touchById = (id) => touchables().find((t) => t.id === id);
  // 押せるものの、#school の中の画素の四角
  function touchBox(t) {
    if (t.el && t.el.isConnected) {
      const a = t.el.getBoundingClientRect(), b = root.getBoundingClientRect();
      if (a.width) return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height };
    }
    if (!t.rect) return null;
    const cam = scene === "corridor" ? corridor.camX : 0;
    return { x: (t.rect[0] - cam) * scale, y: t.rect[1] * scale, w: t.rect[2] * scale, h: t.rect[3] * scale };
  }
  // 画面の点（#school の中の画素）にある押せるもの（キャンバスに描いたものだけ。ボタンはボタンが受ける）
  function touchAtPx(x, y) {
    const list = touchables();
    const wx = scene === "corridor" ? x / scale + corridor.camX : x / scale, wy = y / scale;
    // 人は丸く当たる（教室・職員室の決まりのまま）ので、物を先に、人はあとで見る
    const hit = (f) => list.find((t) => t.rect && f(t) && inRect(t.rect, wx, wy));
    // 廊下の生徒は、ドアや物の手前に立っているので、先に見る（指示書 039）
    // 生徒どうしが重なっているときは、押した場所にいちばん近い生徒
    const npcs = list.filter((t) => t.rect && t.id.startsWith("npc-") && inRect(t.rect, wx, wy));
    const near = npcs.sort((a, b) => Math.hypot(a.rect[0] + a.rect[2] / 2 - wx, a.rect[1] + a.rect[3] / 2 - wy) - Math.hypot(b.rect[0] + b.rect[2] / 2 - wx, b.rect[1] + b.rect[3] / 2 - wy))[0];
    // 自分の生徒（生徒手帳。指示書 052）は、物・生徒・人のどれにも当たらないときだけ
    return near || hit((t) => !t.person && t.id !== "board" && t.id !== "me") || hit((t) => t.person) || hit((t) => t.id === "board") || hit((t) => t.id === "me") || null;
  }
  // 押したものを動かし、起きたことを言葉で出す
  function fireTouch(t) {
    if (!t) return null;
    const n = (touch.n.get(t.id) || 0) + 1;
    touch.n.set(t.id, n);
    // 押したものの、画面の上の四角（見つけたときに、そこから絵が飛び出す。指示書 072）
    const b0 = touchBox(t);
    if (b0 && root) { const rr = root.getBoundingClientRect(); touch.lastBox = { x: rr.left + b0.x, y: rr.top + b0.y, w: b0.w, h: b0.h, at: performance.now() }; }
    const r = t.act(n) || {};
    keepView();
    const result = r.result || (r.text ? "say" : "go");
    const box = touchBox(t);
    if (box && window.Touch && scene) {
      if (t.kind === "act") TC().pulse(overlay, box);
      if (r.text) TC().say(overlay, box.x + box.w / 2, box.y, r.text, { buttons: r.buttons || [], id: t.id, cls: r.cls || (r.img ? "quote" : ""), sec: Math.max(r.sec || (r.img || (r.buttons && r.buttons.length) ? 5 : 3.2), r.text.length / 8), img: r.img || "" });
    }
    touch.log.push({ id: t.id, result, text: r.text || "", at: performance.now() });
    if (touch.log.length > 200) touch.log.shift();
    return r;
  }
  // 押した瞬間（指が触れたとき）に、その場所に輪を出す
  function touchDown(ev) {
    if (blocked || !scene || !window.Touch) return;
    const b = root.getBoundingClientRect();
    const x = ev.clientX - b.left, y = ev.clientY - b.top;
    if (scene !== "corridor") touch.focus = { x, y };
    const tgt = ev.target;
    if (tgt.closest && tgt.closest(".tap-say, .name-tag, .staff-menu, .duty-info, .duty-edit")) return;
    const btn = tgt.closest && tgt.closest(".plate-label, .notice-board, .news-obj, .tt-paper, .rock-board, .duty");
    const hit = !btn && tgt === canvas ? touchAtPx(x, y) : null;
    // 廊下の生徒は、指が触れた瞬間に立ち止まる（指を離すまでに歩いて行ってしまわないように。指示書 039）
    touch.downNpc = null;
    touch.downPeek = hit && hit.id.startsWith("peek-") ? { i: +hit.id.slice(5), at: performance.now() } : null; // 指が触れている間は引っ込まない（指示書 053）
    if (hit && hit.id.startsWith("npc-")) {
      const n = corridor.npcs[+hit.id.slice(4)];
      if (n) n.talk = Math.max(n.talk || 0, 1.5);
      touch.downNpc = { id: hit.id, x, y, at: performance.now() };
    }
    if (btn || hit) TC().press(overlay, x, y);
  }
  // PC: マウスを乗せたものに札を出し、カーソルを指の形にする
  function touchHover(ev) {
    if (!scene || ev.pointerType !== "mouse") return;
    const b = root.getBoundingClientRect();
    const x = ev.clientX - b.left, y = ev.clientY - b.top;
    let t = null;
    if (ev.target === canvas) t = touchAtPx(x, y);
    else if (ev.target.closest) { const el = ev.target.closest(".plate-label, .notice-board, .news-obj, .tt-paper, .rock-board, .duty"); if (el) t = touchables().find((q) => q.el === el) || null; }
    const id = t ? t.id : null;
    if (id !== touch.hover) { touch.hover = id; touch.syncAt = 0; }
    root.classList.toggle("tap-hover", !!t);
  }
  // 重ねてはいけないもの（顔、名札、黒板の字、ボタン、ふきだし）
  function avoidRects() {
    const b = root.getBoundingClientRect(), out = [];
    const sel = ".seat-face:not([hidden]), .seat-note:not([hidden]), .seat-name, .staff-name, .board-name, .board-title, .plate-label, .notice-board, .news-obj, .tt-paper, .rock-board, .duty, .row-era, .school-back, .school-skip, .school-sign, .school-hint, .school-map, .tap-help, .speech:not([hidden]), .name-tag:not([hidden]), .staff-menu:not([hidden]), .duty-info, .duty-edit";
    for (const el of overlay.querySelectorAll(sel)) {
      // 吹き出しは、出てくる動きの途中でも、止まったときの場所でよける（指示書 086）
      if (el.classList.contains("speech")) { const q = speechBox(el); if (q.r > q.l) out.push({ x: q.l - 2, y: q.t - 2, w: q.r - q.l + 4, h: q.b - q.t + 4 }); continue; }
      const a = el.getBoundingClientRect();
      if (a.width && a.height) out.push({ x: a.left - b.left - 2, y: a.top - b.top - 2, w: a.width + 4, h: a.height + 4 });
    }
    for (const el of root.querySelectorAll(":scope > button, .school-top button, .school-menu:not([hidden]) button")) {
      const a = el.getBoundingClientRect();
      if (a.width && a.height && getComputedStyle(el).display !== "none") out.push({ x: a.left - b.left - 2, y: a.top - b.top - 2, w: a.width + 4, h: a.height + 4 });
    }
    return out;
  }
  const TOUR_KEY = { corridor: "corridor", classroom: "classroom", staff: "staff" };
  // 右上のボタン（探す・リクエスト・メニュー）が「世界の学校」「日本の学校」の札に重なるときは、札を下へずらす（指示書 038）
  function fitSign() {
    const sign = overlay && overlay.querySelector(".school-sign"), top = document.getElementById("school-top");
    if (!sign || !top) return;
    root.classList.remove("sign-low");
    const a = sign.getBoundingClientRect(), b = top.getBoundingClientRect();
    const hit = b.width && a.width && a.right + 4 > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
    root.classList.toggle("sign-low", !!hit);
  }
  function syncTouch(now) {
    if (!window.Touch || !overlay || !scene) return;
    if (scene !== "classroom" && now - touch.syncAt >= 120) fitSign();
    if (scene === "classroom" && room.phase === "zoom") return;
    if (scene !== touch.lastScene) {
      touch.lastScene = scene;
      touch.focus = null; touch.hover = null; touch.glowUntil = 0;
      touch.tour = TC().tourDone(TOUR_KEY[scene]) ? null : { at: now + 700 };
    }
    if (now - touch.syncAt < 120) return;
    touch.syncAt = now;
    TC().helpButton(overlay, () => {
      touch.glowUntil = performance.now() + 3000; touch.syncAt = 0; touch.log.push({ id: "help", result: "glow", text: "", at: performance.now() });
      // PC では、使えるキーも短く（指示書 109。スマホには出さない）
      if (!(window.matchMedia && window.matchMedia("(hover: none), (pointer: coarse)").matches)) {
        TC().banner(overlay, scene === "corridor" ? "キー: 矢印か WASD で歩く・Enter かスペースで枠の物を調べる・Tab でボタン・Esc で窓を閉じる"
          : "キー: 矢印で物を選ぶ・Enter かスペースで調べる・Tab でボタン・Esc で窓を閉じる", 5);
      }
    });
    const all = touchables();
    const items = [];
    for (const t of all) {
      if (t.mark === false) continue;
      const box = touchBox(t);
      if (box) items.push({ id: t.id, kind: t.kind, name: t.name, verb: t.verb, box, person: !!t.person });
    }
    let focus = touch.focus, tagIds = [];
    if (scene === "corridor") {
      const me = corridor.me;
      focus = { x: (me.x - corridor.camX) * scale, y: (me.y - 10) * scale };
      // いちばん近いもの（ドット40以内）に札を出す
      let best = null;
      for (const t of all) {
        if (!t.rect || t.mark === false) continue;
        const d = Math.hypot(t.rect[0] + t.rect[2] / 2 - me.x, Math.max(0, t.rect[1] + t.rect[3] - me.y + 6) * 0.3);
        if (d < 40 && (!best || d < best.d)) best = { id: t.id, d };
      }
      if (best && !corridor.entering) tagIds.push(best.id);
    } else if (!focus) focus = { x: root.clientWidth / 2, y: root.clientHeight / 2 };
    if (touch.hover && !tagIds.includes(touch.hover)) tagIds.push(touch.hover);
    // 初めての人への案内（1回だけ）と「？」
    let glow = now < touch.glowUntil, seq = false;
    // 黒板のデータが届く前の廊下（指示書 087）では、初めの案内を出さない（届いてから、ツアーの案内と順番に出す）
    if (touch.tour && now >= touch.tour.at && !(scene === "corridor" && data && data.lite)) {
      // ツアー（指示書 068）が話しかけている間は待たせ、終わってから出す。ツアーを見た画面では、もう出さない
      // （もう出した案内は、あとからツアーが話しかけても、光り終わるまで続ける）
      if (touch.tour.shown) { /* 下で光らせる */ }
      else if (TC().held && TC().held()) touch.tour.at = now + 700;
      else if (TC().tourDone(TOUR_KEY[scene])) touch.tour = null;
      else { touch.tour.shown = true; TC().banner(overlay, `光っているものは押せます（「？」でもう一度見られます）。気になる物は、近づいて押してみよう${scene === "corridor" ? "。自分を押すと生徒手帳" : ""}`, 5); TC().markTour(TOUR_KEY[scene]); }
      if (touch.tour && touch.tour.shown) { if (now < touch.tour.at + 3800) { glow = true; seq = true; } else touch.tour = null; }
    }
    // 案内図のボタンでドアの前に着いたら、そのドアの目印を光らせる（指示書 038）
    const hot = scene === "corridor" && corridor.atDoor != null && !corridor.entering ? [doorTouchId(corridor.atDoor)] : [];
    // キーボードで選んでいる物（指示書 109）。廊下は、札を出しているいちばん近い物。教室と職員室は、矢印で選んだ物
    kb.best = scene === "corridor" ? (tagIds[0] || null) : null;
    const kbId = TC().kbMode && TC().kbMode() && !glow ? (scene === "corridor" ? kb.best : items.some((it) => it.id === kb.sel) ? kb.sel : null) : null;
    TC().sync(overlay, items, { focus, avoid: avoidRects(), tagIds: glow ? [] : tagIds.filter((id) => !hot.includes(id)), glow, seq, hot, ready: readyTouchIds(all), kb: kbId });
    // 歩いてドアへ向かっている間は、行き先に「向かっています」。案内図のボタンで着いたら「ドアを押すと入ります」
    const goal = scene === "corridor" && !corridor.entering ? (corridor.target != null ? corridor.target : corridor.stopAt != null ? corridor.stopAt : corridor.atDoor) : null;
    const pend = scene === "corridor" && corridor.pending ? touchById(corridor.pending.id) : null;
    if (pend && touchBox(pend)) {
      // 物や生徒へ歩いている間も、行き先に「向かっています」（指示書 048）
      const b = touchBox(pend);
      TC().going(overlay, b.x + b.w / 2, b.y, "向かっています",
        { avoid: [document.getElementById("school-top"), overlay.querySelector(":scope > .tap-help"), overlay.querySelector(".school-sign"), document.getElementById("items-open")] });
    } else if (goal != null) {
      const x = (targetX(goal) - corridor.camX) * scale, y = (WALL_BASE - DOOR_H - 22) * scale;
      TC().going(overlay, x, y, corridor.atDoor != null && goal === corridor.atDoor ? `${doorName(goal)}: ドアを押すと入ります` : "向かっています",
        { avoid: [document.getElementById("school-top"), overlay.querySelector(":scope > .tap-help"), overlay.querySelector(".school-sign"), document.getElementById("items-open")] });
    } else TC().clearGoing(overlay);
  }

  // ---------------------------------------------------------------- 共通
  function onTap(ev) {
    if (blocked) return;
    const p = toVirtual(ev);
    if (scene === "classroom") classroomTap(p); // 廊下は gestureDown〜gestureUp で受ける
    else if (scene === "staff") staffTap(p);
  }

  let timeScale = 1; // 確認用（tests/）に時間を速める
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0) * timeScale;
    last = now;
    if (scene === "corridor") { const first = !CORR_PERF.n; if (first) PM("frame1"); const c0 = performance.now(); updateCorridor(dt); drawCorridor(now); const ms = performance.now() - c0; CORR_PERF.n++; CORR_PERF.sum += ms; CORR_PERF.max = Math.max(CORR_PERF.max, ms); if (first) PM("frame1/drawn"); }
    else if (scene === "classroom") { const c0 = performance.now(); updateClassroom(dt); roomPart("update", c0); const b0 = ROOM_PERF.build; drawClassroom(now); const ms = performance.now() - c0 - (ROOM_PERF.build - b0); ROOM_PERF.n++; ROOM_PERF.sum += ms; ROOM_PERF.max = Math.max(ROOM_PERF.max, ms); }
    else if (scene === "staff") { updateStaff(dt); drawStaff(now); }
    // 押せるものの光と札を、景色と一緒に動かす（置き場所の計算は syncTouch が0.12秒ごと）
    if (window.Touch && overlay && scene) TC().follow(overlay, scene === "corridor" ? corridor.camX * scale : 0);
    // 開いて最初の廊下の1コマでは、押せるものの光と札の計算を次のコマに回す（最初の絵を早く出し、その間に押されても受けられるように）
    if (!(scene === "corridor" && CORR_PERF.n === 1 && !frame.touchedOnce)) { syncTouch(now); if (scene === "corridor" && !frame.touchedOnce) { frame.touchedOnce = true; PM("frame1/touch"); } }
    raf = requestAnimationFrame(frame);
  }

  function start() { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(frame); }
  function stop() { cancelAnimationFrame(raf); scene = null; }

  window.School = {
    // 見つけたときの見せ場（指示書 072）: 自分の生徒の動きと、いま押したものの画面の上の四角
    _react(k) { meReact = k ? { k, at: performance.now() } : null; },
    // 全体マップ（指示書 069）
    sky: () => { const part = partOfDay(jst().hour); return { ...SKY[part], part, month: jst().month }; }, // 学校の行き来の場面の空（069）
    openMap, closeMap, mapOpen, _meTo(x) { if (scene === "corridor") { const me = corridor.me; me.x = me.tx = Math.max(16, Math.min(worldW() - 16, x)); corridor.camX = clampCam(me.x - VW / 2); corridor.atDoor = corridor.stopAt = null; } },
    _mapCross: () => performance.now() - crossAt < 10000, // 模型から隣の棟の部屋を選んだ直後か
    _campus: () => ({ here: data ? hereSpot() : null, rooms: data ? campusRooms() : [] }),
    _walkTo(x) { if (scene === "corridor") { const me = corridor.me; me.tx = Math.max(16, Math.min(worldW() - 16, x)); me.ty = me.y; corridor.freeCam = false; corridor.target = null; } }, // 確認用: 歩いてそこへ（069）
    _worldW: () => (data ? worldW() : 0), _miniRect: () => (mini && !mini.hidden ? mini.getBoundingClientRect().toJSON() : null),
    // 生徒手帳のポスター帳から開き直す（今の学校の教室だけ）
    posterOpen(edition, roomId, kind) { if (!data || (data.edition || "world") !== edition || !window.Find) return false; return openPoster(roomId, kind, null); },
    posterAll() { return data ? data.rooms.filter((r) => r.count >= 12).flatMap((r) => POSTER_KINDS.filter((k) => posterOf(r.id, k)).map((k) => ({ key: `${data.edition || "world"}:${r.id}:${k}`, room: r.id, roomName: r.name, kind: k }))) : []; },
    edition() { return data ? data.edition || "world" : null; },
    _lastTouchRect() {
      const l = touch.lastBox;
      return l && performance.now() - l.at < 2000 ? { x: l.x, y: l.y, w: l.w, h: l.h } : null;
    },
    showCorridor,
    showStaffRoom,
    setHandlers(h) { handlers = h || {}; },
    // 職員室の「教室へ行く」: 廊下を開いてから、その教室にすぐ入る
    enterClassroom(roomId) { if (scene === "corridor" && data.lite) { liteEnter = roomId; return; } if (scene === "corridor" && data.rooms.some((r) => r.id === roomId && r.count >= 12)) showClassroom(roomId); },
    hide() { stop(); if (root) root.hidden = true; },
    // ツアー（指示書 068）が使うもの: 案内係の生徒の絵、近道のボタンと同じ動き、教室のドアの前へ、黒板を見る
    // 自分の姿（学校の行き来の場面でも、廊下と同じ姿で走る）。足元が (x, y)
    drawMe(g, x, y, scale, o) {
      g.save();
      g.translate(Math.round(x), Math.round(y));
      g.scale(scale, scale);
      drawHD(g, 0, 0, { guitar: true, moving: true, ...o });
      g.restore();
    },
    guideArt(k = 3) {
      const cv = document.createElement("canvas");
      cv.width = 30 * k; cv.height = 62 * k;
      const g = cv.getContext("2d");
      if (!g) return "";
      g.imageSmoothingEnabled = false;
      g.setTransform(k, 0, 0, k, 0, 0);
      drawKid(g, 15, 58, { dir: "down", arm: "up", look: { hair: HAIR_COLORS[1], style: HAIR_STYLES[2], skin: SKINS[1], outfit: OUTFITS[2] } });
      return cv.toDataURL();
    },
    goShortcut(id) { if (scene === "corridor") goShortcut(id); },
    goDoor(id) { if (scene !== "corridor") return; const sp = SPECIAL_DOORS.find((q) => q.id === id); const i = data.rooms.findIndex((r) => r.id === id); if (sp) goNearDoor(sp); else if (i >= 0) goNearDoor(i); },
    toBoard() { if (scene === "classroom") finishToBoard(null); },
    attnLine: () => (scene === "classroom" ? room.attnLine || null : null),
    // 検索を開いている間は歩かない（指示書 022）
    block(on) { blocked = !!on; if (blocked) { keysHeld.clear(); gesture.id = null; gesture.mode = null; } },
    // 画面の自動確認（tests/）が廊下の様子を読むためのもの
    _debug() {
      // 教室は、絵の大きさと置いた場所も返す（画面の px。指示書 111 の確認に使う）
      if (scene === "classroom") return { scene, room: { w: ROOM_W * scale, h: roomH() * scale, left: room.ox * scale, top: room.oy * scale, scale } };
      if (scene !== "corridor") return { scene };
      const cam = corridor.camX;
      const r = canvas.getBoundingClientRect();
      const toScreen = (x, y) => ({ x: r.left + (x - cam) * scale, y: r.top + y * scale });
      // 黒板のデータが届く前の廊下（指示書 087）は "corridor-lite"。廊下の確認は、データが届いてから進む
      return {
        scene: data && data.lite ? "corridor-lite" : scene, K, scale, VW, camX: cam, worldW: worldW(), part: corridor.part, month: corridor.month, gesture: { id: gesture.id, mode: gesture.mode },
        me: { x: corridor.me.x, y: corridor.me.y, tx: corridor.me.tx, ty: corridor.me.ty, dir: corridor.me.dir, step: corridor.me.step },
        rock: { x: rockX() - ROCK.w / 2, w: ROCK.w }, // ロックの街めぐりの板書
        spots: hotspots().map((s) => ({ kind: s.kind, label: s.label, touched: s.t >= 0, gone: !!s.gone, shown: spotShown(s),
          x: s.hit[0], w: s.hit[2], screen: toScreen(s.hit[0] + s.hit[2] / 2, s.hit[1] + s.hit[3] / 2) })),
        npcs: corridor.npcs.map((n) => ({ x: n.x, y: n.y, dir: n.dir, look: !!n.look, walk: !!n.walk, chat: !!n.chat, carry: n.carry || null,
          talk: n.talk > 0, screen: toScreen(n.x, n.y - 14) })),
        quotes: quotes ? quotes.length : null, // 読み込んだ名言の数（指示書 039）
        doors: data.rooms.map((rm, i) => ({ id: rm.id, x: doorX(i), ajar: corridor.ajar[i] || 0, open: rm.count >= 12 })),
        specials: SPECIAL_DOORS.map((sp) => ({ id: sp.id, x: specialX(sp) })), // 職員室など（入れるドア）
        windows: data.rooms.slice(0, -1).map((_, i) => (doorX(i) + doorX(i + 1)) / 2).concat(zones().filter((z) => z.id === "bridge").map((z) => (z.a + z.b) / 2)),
        zones: zones(), // 場所の区切り（指示書 069）
        edition: data.edition || "world",
        libNew: libNew(), // 096
        floorFar: FLOOR_FAR, wallBase: WALL_BASE,
        pending: corridor.pending ? corridor.pending.id : null, // 近くへ歩いている途中の物（指示書 048・062）
        entering: corridor.entering,
        atDoor: corridor.atDoor == null ? null : doorTouchId(corridor.atDoor), stopAt: corridor.stopAt == null ? null : doorTouchId(corridor.stopAt), // 案内図のボタンで止まったドア（指示書 038）
      };
    },
    // 確認用: 景色だけをその場所へ動かす（なぞって見渡したのと同じ）／廊下のドット座標 → 画面の座標
    _look(x) { if (scene !== "corridor") return; corridor.freeCam = true; corridor.camX = clampCam(x - VW / 2); },
    // 確認用: 教室の様子（黒板の樹形図、出たふきだし、先生のいる場所、日直）
    _room() {
      if (scene !== "classroom") return { scene };
      const r = canvas.getBoundingClientRect(), T = room.teacher, tr = room.tree;
      return {
        scene, scale, dot: DOT, dpr: DPR, canvasW: canvas.width, cssW: canvas.getBoundingClientRect().width, id: room.id, edition: data.edition, phase: room.phase, clock: room.clock, duty: dutyName(), dutyToday: dutyOn(room.id), dutyCands: dutyCands(room.id), satire: satireList(room.id), oldDutyNames: OLD_DUTY_NAMES.slice(),
        teacherId: T ? T.n.id : null,
        board: { x: r.left + (room.ox + 31) * scale, y: r.top + (room.oy + 13) * scale, w: (ROOM_W - 62) * scale, h: 38 * scale },
        tree: tr && { center: tr.center.id, done: tr.e >= tr.total, k: room.treeK, items: tr.items.map((it) => ({ id: it.id, kind: it.kind, side: it.side })) },
        log: room.log.slice(),
        teacher: T && { mode: T.mode, rect: { x: r.left + (T.x - 7) * scale, y: r.top + (TEACHER_Y - 27 + room.oy) * scale, w: 14 * scale, h: 27 * scale } },
      };
    },
    _speed(k) { timeScale = k; },
    // 確認用（指示書 053）: いまのぞいている人と、これまでに出た人
    _peeks() {
      const P = corridor.peek;
      if (!P) return { now: [], seen: [] };
      return { now: P.list.map((p) => ({ i: p.i, room: data.rooms[p.i].id, id: p.n.id, name: nm(p.n), t: p.t, dur: p.dur, jp: !!p.n.jp, rooms: p.n.rooms, shown: p.shown || null, face: p.face || null })), seen: P.seen.slice() };
    },
    // 確認用（指示書 023）: 登録した押せるもの（画面の中心の座標）、押したときの記録、名札などを閉じる、歩くのを止める、先生を止める
    _touchables() {
      const b = root.getBoundingClientRect();
      return touchables().map((t) => {
        const box = touchBox(t);
        return { id: t.id, kind: t.kind, name: t.name, verb: t.verb, mark: t.mark !== false, find: !!t.find, el: !!t.el, person: !!t.person,
          world: scene === "corridor" && t.rect ? t.rect[0] + t.rect[2] / 2 : null,
          x: box ? b.left + box.x + box.w / 2 : null, y: box ? b.top + box.y + box.h / 2 : null, w: box ? box.w : 0, h: box ? box.h : 0 };
      });
    },
    _touchLog() { return touch.log.slice(); },
    // 確認用: 押せるものを id で押す（指を使わずに。指示書 041 の、全部拾って全部使う確認）
    _fire(id) { const t = touchById(id); if (!t) return null; const r = fireTouch(t) || {}; return { text: r.text || "", buttons: (r.buttons || []).map((b) => b.label) }; },
    _yearTexts(x) { const n = typeof x === "object" ? x : data && data.nodes.find((q) => q.id === x); return n ? { label: sinceLabel(n), say: n.since ? sinceSay(n) : "", polite: n.since ? sinceSay(n, "polite") : "" } : null; },
    _datedAlbums(id) { const n = data && data.nodes.find((x) => x.id === id); return n ? datedAlbums(n) : null; },
    _resetTouch() {
      if (!overlay) return;
      for (const el of overlay.querySelectorAll(".name-tag, .staff-menu")) el.hidden = true;
      for (const el of overlay.querySelectorAll(".tap-say, .duty-info, .duty-edit")) el.remove();
      room.picked = null; staff.picked = null;
    },
    _stopWalk() { if (scene === "corridor") { corridor.target = null; corridor.me.tx = corridor.me.x; corridor.me.ty = corridor.me.y; } },
    _holdTeacher(on) { room.holdT = !!on; },
    // 確認用（指示書 021）: 日直の日を決める（null で今日に戻す）／開いている教室の日直を days 日分
    _dutyDay(key) { dutyDayOverride = key || null; refreshDuty(); },
    _dutyPlan(days = 30, from = todayJST()) {
      const d0 = dayNo(from), open = data.rooms.filter((r) => r.count >= 12);
      return open.map((r) => ({ id: r.id, name: r.name, cands: dutyCands(r.id).map((x) => `${x.name}（${x.group}）${x.extra ? "＊" : ""}${x.borrowed ? "＋" : ""}`), bandRooms: dutyCands(r.id).map((x) => (x.extra ? "extra" : x.borrowed ? "borrowed" : x.bandRoom)), satire: satireList(r.id),
        days: Array.from({ length: days }, (_, i) => { const k = dayKey(d0 + i), x = dutyOn(r.id, k); return { day: k, name: x.name, group: x.group || null, satire: x.satire }; }) }));
    },
    _dutyReady() { return dutyExtra !== null; },
    // 確認用: 職員室の様子
    _corrPerf() { return { ...CORR_PERF }; },
    // 確認用: 動かない絵のうち、まだ描いていない幅（全部描いてあれば null）と、x0〜x1（半ドット）の色の指紋
    _statClip() { return stat ? stat.clip : undefined; },
    _statPrint(x0, x1) {
      if (!stat) return null;
      const w = Math.max(1, Math.min(stat.cv.width, x1) - Math.max(0, x0));
      const d = stat.cv.getContext("2d").getImageData(Math.max(0, x0), 0, w, stat.cv.height).data;
      let h = 2166136261;
      for (let i = 0; i < d.length; i += 4) { h ^= d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24); h = Math.imul(h, 16777619); }
      return (h >>> 0).toString(16);
    },
    _camU() { return Math.round(corridor.camX * U); },
    // 確認用: 今の廊下の動かない絵を、見えている所と左右1画面分だけ描いたものと、全体を描いたもので、その幅の色の指紋を比べる
    _statCheck() {
      if (!stat) return null;
      const { key, part, month } = stat, camU = Math.round(corridor.camX * U), fw0 = Math.ceil(canvas.width / K);
      const clip = { x0: camU - fw0, x1: camU + 2 * fw0 };
      const px = () => { const x0 = Math.max(0, clip.x0), w = Math.min(stat.cv.width, clip.x1) - x0; return stat.cv.getContext("2d").getImageData(x0, 0, w, stat.cv.height).data; };
      buildStatic0(key, part, month, clip);
      const a = this._statPrint(clip.x0, clip.x1), pa = px();
      buildStatic0(key, part, month, null);
      const b = this._statPrint(clip.x0, clip.x1), pb = px();
      // 色がちがう点の数と、いちばん大きいちがい（0〜255）
      let n = 0, max = 0;
      for (let i = 0; i < pa.length; i += 4) { const d = Math.max(Math.abs(pa[i] - pb[i]), Math.abs(pa[i + 1] - pb[i + 1]), Math.abs(pa[i + 2] - pb[i + 2]), Math.abs(pa[i + 3] - pb[i + 3])); if (d) { n++; if (d > max) max = d; } }
      return { clip, part: a, whole: b, diff: n, max, px: pa.length / 4 };
    },
    _roomPerf() { return { ...ROOM_PERF }; },
    _roomPerfReset() { Object.assign(ROOM_PERF, { n: 0, sum: 0, max: 0, parts: {} }); },
    _corrArt() { return { notices: NOTICE_SHOWN.slice(), silhouettes: data.rooms.filter((r) => r.count >= 12).map((r) => SIL_KIND[r.id] || "人"), moon: moonPhase() }; },
    _corrPerfReset() { Object.assign(CORR_PERF, { n: 0, sum: 0, max: 0 }); }, // 動かない絵の時間（build）は、開いたときの分を残す
    _staffPerf() { return { ...STAFF_PERF }; },
    _staffPerfReset() { STAFF_PERF.n = 0; STAFF_PERF.sum = 0; STAFF_PERF.last = 0; },
    _staff() {
      if (scene !== "staff") return { scene };
      return { scene, edition: data.edition, teachers: staff.list.map((q) => ({ room: q.room.id, id: q.n.id })), log: staff.log.slice(),
        lessons: data.lessons || [], fresh: [...overlay.querySelectorAll(".staff-new")].map((e) => staff.list[+e.dataset.k].n.id), screen: staff.list.map((q, k) => { const r = canvas.getBoundingClientRect(), sp = staffSeat(k); return { x: r.left + sp.x * scale, y: r.top + (sp.y - 8 + staff.oy) * scale }; }) };
    },
    // 確認用: 教室の先生の ID（教室に入らずに、職員室と見比べる）
    _teacherOf(roomId) { const n = data && teacherFor(roomId); return n ? n.id : null; },
    // 確認用: 人の絵の見本（髪型・制服・向き・歩くコマ・座る・手を上げる）。半ドットを k 画素で描いた画像の data URL
    // 生徒手帳に出す、自分の生徒の絵（指示書 052）。k 画素で1半ドット
    meArt(k = 4) {
      const cv = document.createElement("canvas");
      cv.width = 30 * k; cv.height = 62 * k;
      const g = cv.getContext("2d");
      if (!g) return "";
      g.imageSmoothingEnabled = false;
      g.setTransform(k, 0, 0, k, 0, 0);
      drawHD(g, 15, 58, { dir: "down", guitar: true });
      return cv.toDataURL();
    },
    _peopleSheet(k = 4) {
      const cols = 12, cw = 30, chh = 64, rows = 5;
      const cv = document.createElement("canvas");
      cv.width = cols * cw * k; cv.height = rows * chh * k;
      const g = cv.getContext("2d");
      g.imageSmoothingEnabled = false;
      g.fillStyle = "#c9975a"; g.fillRect(0, 0, cv.width, cv.height);
      g.setTransform(k, 0, 0, k, 0, 0);
      const looks = HAIR_STYLES.map((st, i) => ({ hair: HAIR_COLORS[(i * 2) % HAIR_COLORS.length], style: st, skin: SKINS[i % SKINS.length], outfit: OUTFITS[i % OUTFITS.length] }));
      const cell = (c, r, o) => drawKid(g, c * cw + cw / 2, r * chh + (o.pose === "seat" ? 40 : 58), o);
      // 1行目: 7つの髪型（前向き）と、6つの制服（座って前向き）の一部
      looks.forEach((L, i) => cell(i, 0, { dir: "down", look: L }));
      OUTFITS.slice(1).forEach((o, i) => cell(7 + i, 0, { pose: "seat", dir: "down", look: { ...looks[0], outfit: o } }));
      // 2行目: 7つの髪型（後ろ向き）と、横向き
      looks.forEach((L, i) => cell(i, 1, { dir: "up", look: L }));
      looks.slice(0, 5).forEach((L, i) => cell(7 + i, 1, { dir: i % 2 ? "left" : "right", look: L }));
      // 3行目: 歩く4コマ（前・横）
      for (let f = 0; f < 4; f++) { cell(f, 2, { dir: "down", moving: true, frame: f, look: looks[3] }); cell(4 + f, 2, { dir: "right", moving: true, frame: f, look: looks[3] }); }
      for (let f = 0; f < 4; f++) cell(8 + f, 2, { dir: "left", moving: true, frame: f, look: looks[2] });
      // 4行目: 座る（前・後ろ・振り向く途中）、手を上げる、先生（書く・前）
      cell(0, 3, { pose: "seat", dir: "down", look: looks[1] }); cell(1, 3, { pose: "seat", dir: "up", look: looks[1] }); cell(2, 3, { pose: "seat", dir: "right", look: looks[1] });
      cell(3, 3, { pose: "seat", dir: "down", arm: "up", look: looks[4] }); cell(4, 3, { pose: "seat", dir: "up", arm: "up", look: looks[4] });
      const tl = { hair: "#3a3a3a", style: "part", skin: SKINS[0], outfit: "teacher", coat: "#5b4a3a" };
      cell(5, 3, { dir: "up", arm: "up", look: tl }); cell(6, 3, { dir: "down", look: tl }); cell(7, 3, { dir: "down", look: { ...tl, coat: "#2e5a3a", style: "short" } });
      for (let f = 0; f < 4; f++) cell(8 + f, 3, { dir: "up", moving: true, frame: f, arm: "up", look: tl });
      // 5行目: 制服6種（立って前・後ろ）
      OUTFITS.forEach((o, i) => { cell(i * 2, 4, { dir: "down", look: { ...looks[i], outfit: o } }); cell(i * 2 + 1, 4, { dir: "up", look: { ...looks[i], outfit: o } }); });
      return cv.toDataURL("image/png");
    },
    _toScreen(x, y) { const r = canvas.getBoundingClientRect(); return { x: r.left + (x - corridor.camX) * scale, y: r.top + y * scale }; },
  };
})();
