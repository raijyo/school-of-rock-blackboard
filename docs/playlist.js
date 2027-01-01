/* 教室のプレイリスト（指示書 002） */
(() => {
  "use strict";

  let generation = 0;
  let root, button, modal, cur = null, chs = {};

  function close() {
    if (modal) modal.remove();
    modal = null;
  }

  function link(text, href) {
    const a = document.createElement("a");
    a.textContent = text;
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener";
    return a;
  }

  function open(roomId, roomName, songs, channels) {
    close();
    modal = document.createElement("div");
    modal.className = "playlist-backdrop";
    modal.addEventListener("pointerdown", (event) => event.stopPropagation());
    modal.addEventListener("click", (event) => { if (event.target === modal) close(); });

    const panel = document.createElement("section");
    panel.className = "playlist-window";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "playlist-heading");
    const header = document.createElement("header");
    header.className = "playlist-header";
    const heading = document.createElement("h2");
    heading.id = "playlist-heading";
    heading.textContent = `${roomName}のプレイリスト（${songs.length}曲）`;
    const x = document.createElement("button");
    x.type = "button";
    x.className = "playlist-close";
    x.setAttribute("aria-label", "閉じる");
    x.textContent = "✕";
    x.addEventListener("click", close);
    header.append(heading, x);

    const all = document.createElement("p");
    all.className = "playlist-all";
    const playlistId = channels && channels[roomId];
    const ids = songs.map((song) => song.video_id).filter(Boolean).slice(0, 50);
    const destination = playlistId
      ? `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`
      : `https://www.youtube.com/watch_videos?video_ids=${ids.map(encodeURIComponent).join(",")}`;
    all.append(link("▶ YouTube で全部聴く", destination));

    const list = document.createElement("ol");
    list.className = "playlist-list";
    for (const song of songs) {
      const item = document.createElement("li");
      item.dataset.vid = song.video_id || "";
      const details = document.createElement("div");
      details.className = "playlist-details";
      const title = document.createElement("strong");
      title.textContent = `${song.year || "年不明"}年　${song.artist || ""} — ${song.title || ""}`;
      const why = document.createElement("p");
      why.textContent = song.why || "";
      details.append(title);
      if (song.why) details.append(why);
      // その場でかける（指示書 110。docs/roomplayer.js は押したときに読む）
      const listen = document.createElement("button");
      listen.type = "button";
      listen.className = "playlist-listen";
      listen.textContent = "▶ 聴く";
      const i = list.children.length;
      listen.addEventListener("click", () => play(roomId, roomName, songs, i));
      const yt = link("YouTube ↗", `https://www.youtube.com/watch?v=${encodeURIComponent(song.video_id)}`);
      yt.className = "playlist-yt";
      // この端末で動画の側の理由でかからなかった曲（3日）は、「▶ 聴く」を出さず、「YouTube ↗」だけ（指示書 112。記録は docs/office.js）
      if (window.Office && window.Office.ytBlocked && window.Office.ytBlocked(song.video_id)) {
        listen.hidden = true;
        const m = document.createElement("small");
        m.className = "playlist-blocked";
        m.textContent = "ここではかけられません";
        details.append(m);
      }
      item.append(details, listen, yt);
      list.append(item);
    }
    panel.append(header, all, list);
    modal.append(panel);
    document.body.append(modal); // 右下の地図と持ち物のボタンより手前に出す
    if (window.RoomPlayer) window.RoomPlayer.mark();
    x.focus();
  }
  // docs/roomplayer.js を読む（一覧の「▶ 聴く」と、名札の「▶ 1曲聴く」。指示書 114）
  let rp = null;
  function player() {
    if (window.RoomPlayer) return Promise.resolve(window.RoomPlayer);
    return rp || (rp = window.loadFresh("roomplayer.js").then((code) => { if (!window.RoomPlayer) { const sc = document.createElement("script"); sc.textContent = `${code}\n//# sourceURL=roomplayer.js`; document.body.append(sc); } return window.RoomPlayer; }).catch(() => { rp = null; return null; }));
  }
  function play(roomId, roomName, songs, i) {
    player().then((P) => P && P.start(roomId, roomName, songs, i));
  }

  async function showRoom(roomId, edition, roomName) {
    const requestId = ++generation;
    cur = roomId;
    if (button) button.remove();
    button = null;
    close();
    // 名札の曲を選ぶためのデータを、教室に入ったところで読んでおく（廊下では読まない）
    player().then((P) => P && P.prep());
    if (edition === "jp") return;
    try {
      const [playlistResponse, channelResponse] = await Promise.all([
        fetch("data/playlists.json", { cache: "no-cache" }),
        fetch("data/playlist_channels.json", { cache: "no-cache" }).catch(() => null),
      ]);
      if (!playlistResponse.ok) return;
      const playlists = await playlistResponse.json();
      const channels = chs = channelResponse && channelResponse.ok ? await channelResponse.json() : {};
      const songs = Array.isArray(playlists[roomId]) ? playlists[roomId].slice().sort((a, b) => {
        const ay = Number(a.year) || 9999, by = Number(b.year) || 9999;
        return ay - by || String(a.artist || "").localeCompare(String(b.artist || ""), "ja");
      }) : [];
      if (requestId !== generation || !songs.length || !root || root.hidden || root.dataset.place !== "classroom") return;
      button = document.createElement("button");
      button.type = "button";
      button.className = "playlist-open";
      button.textContent = "🎧 この教室のプレイリスト";
      // スマホは「← 廊下」の右の空き、PC は学校の札の下（教室の名前に重ねない）
      const back = root.querySelector(".school-back"), sign = root.querySelector(".school-sign");
      if (window.innerWidth <= 700 && back) button.style.top = `${Math.round(back.getBoundingClientRect().top)}px`;
      else button.style.top = `${Math.ceil(sign ? sign.getBoundingClientRect().bottom + 8 : 64)}px`;
      button.addEventListener("pointerdown", (event) => event.stopPropagation());
      button.addEventListener("click", (event) => { event.stopPropagation(); open(roomId, roomName, songs, channels); });
      root.append(button);
    } catch (_) {
      // データが読めない場合は案内を出さない。
    }
  }

  function hide() {
    generation++;
    if (button) button.remove();
    button = null;
    close();
  }

  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && modal) close(); });
  root = document.getElementById("school");
  // 教室から廊下・職員室・黒板などへどう移っても、ボタンと窓を片付ける
  if (root) new MutationObserver(() => { if (root.hidden || root.dataset.place !== "classroom") hide(); })
    .observe(root, { attributes: true, attributeFilter: ["hidden", "data-place"] });
  window.PlaylistButton = { showRoom, hide, player, room: () => cur, openList: (r, n, s) => open(r, n, s, chs) };
})();
