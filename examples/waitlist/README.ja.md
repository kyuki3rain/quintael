# 見本: お店の順番待ち

[English](README.md) | 日本語

整理券を取り、席が空くと番号順に呼ばれ、5 分たつ前に来れば席に着ける、小さな Web アプリです。Quintael で要件を固め、モデルから作ったテストケースを製品に流す所までを通しています。

```sh
npm start        # http://localhost:3000（席の数は TABLES、ポートは PORT で変えられる）
npm test         # テストケースと、時間のテスト
```

依存はありません。状態はメモリにだけあり、止めると消えます。名前だけで人を見分けるので、そのまま実際の店で使うものではありません。

| 何 | どこ |
|---|---|
| 要件 | [`.ael/waitlist.k`](.ael/waitlist.k) |
| モデル | [`.quintael/models/waitlist.qnt`](.quintael/models/waitlist.qnt) |
| テストケース（`generate` が作る） | `.quintael/testcases/waitlist/` |
| つなぎ（テストケースを HTTP から流す） | [`test/suite.test.mjs`](test/suite.test.mjs) |
| 製品 | [`src/waitlist.mjs`](src/waitlist.mjs)（決まり）、[`src/server.mjs`](src/server.mjs)、[`src/index.html`](src/index.html) |

Quintael で確かめるには、リポジトリの一番上で `npm install` を済ませてから、ここで次を実行します。

```sh
node ../../dist/cli.js init --skills ../../skills
node ../../dist/cli.js check --all
```

## 作っていて分かったこと

- **時間の刻み方で、見える間違いが変わる。** はじめは `wait` を「5 分たつ」にしていて、呼ばれた全員が一斉に時間切れになっていました。要件の 5 分は人ごとです。要件とモデルを別の AI に照合させて見つかり、2 分 30 秒刻みに直しました。
- **数より選び方。** はじめはランダムな手順 100 本で、約 18 万行ありました。それでも「あとから並んだ人を先に呼ぶ」ように壊した製品を見逃すことがありました。製品をわざと壊して比べ、Quintael を、長めの手順をたくさん試して違う場面を通るものだけ残すように変えました。今は 30 本です。
- **つなぎが間違いを隠すことがある。** つなぎは操作のたびに店の様子を見るので、時間切れの片付けを忘れた操作があっても、テストケースでは見つかりません。これは時間のテストで補いました。
- **モデルに入らないことは、別のテストで守る。** ちょうど 5 分の境目と、誰も触らない間に続けて時間切れになるときの数え方は、[`test/time.test.mjs`](test/time.test.mjs) で確かめています。
- **モデルにしていないこと。** 画面の見た目と文言、名前の長さの制限、本人かどうかの確認。
