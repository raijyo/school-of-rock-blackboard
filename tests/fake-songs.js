// 校長室の確認で使う、曲の番号（principal_songs.json の代わり）。本物の中身は毎日変わるので、確認では決まったものを使う
const fs = require("fs");
const path = require("path");
const S = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "principal_stories.json"), "utf8"));
const albumKey = (a) => `${a.artist_id || a.artist}::${a.title}`;
// どの盤もかけられることにしたもの
const allSongs = () => Object.fromEntries(S.talks.flatMap((t) => t.albums || []).map((a, i) => [albumKey(a), { song: a.song, video_id: `test${String(i).padStart(7, "0")}`, seconds: 180 }]));
const routeSongs = (page, songs = allSongs()) => page.route("**/data/principal_songs.json*", (r) => r.fulfill({ json: { songs } }));
module.exports = { allSongs, routeSongs };
