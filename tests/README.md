# 画面の自動確認

黒板アプリ（`docs/`）を Playwright で開き、スマホ（360×740、タッチ）と PC（1280×800、マウス）の両方で、今の仕様どおりに動くかを確かめます。
GitHub Actions の「画面の自動確認」（`.github/workflows/screen-check.yml`）が、`duet/**` への push と main へのプルリクエストのうち、`docs/`・`tests/`・このワークフローが変わったときに動きます。スクリーンショットは実行結果の artifact「screens」に入ります。

## 手元で動かす

Node.js 20 以降と Python 3 が要ります。

```
cd tests
npm ci
npx playwright install chromium
npx playwright test
```

- `docs/` は `python3 -m http.server 8000 -d ../docs` で自動的に開きます（すでに 8000 番で開いていればそれを使います）
- スマホだけ: `npx playwright test --project=スマホ`、PC だけ: `npx playwright test --project=PC`
- ブラウザを見ながら: `npx playwright test --headed`
- スクリーンショットは `tests/screens/スマホ/` と `tests/screens/PC/` にできます

## 確かめていること

| 確認 | スマホ | PC |
|---|---|---|
| 廊下が開く | ○ | ○ |
| ロック・クラシック・日本のロックの教室が開き、人が表示される | ○ | ○ |
| JavaScript のエラーが出ない、横にはみ出さない | ○ | ○ |
| 人をタップすると真ん中に来て、左右に「影響を受けた」「影響を与えた」の列が出る | ○ | ○ |
| 何もないところをタップすると、選択が外れて列が消える | ○ | ○ |
| 黒板を動かすと、列がしまわれる | ○ | ○ |
| 1本指の縦スワイプで黒板が動く | ○ | |
| 2本指のピンチで拡大・縮小する | ○ | |
| 0.5秒の長押しでメニューが出る | ○ | |
| 人の写真の上からでも、マウスのドラッグで黒板が動く | | ○ |
| ホイールで拡大・縮小する | | ○ |
| 右クリックでメニューが出る | | ○ |
| 検索窓で「Queen」を探すと、その人へ移る | ○ | ○ |

スマホの指の操作は、Chrome の DevTools の命令（`Input.dispatchTouchEvent`）で本物のタッチとして送っています。
