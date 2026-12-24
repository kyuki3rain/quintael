# Quintael

[English](README.md) | 日本語

やりたいことを、確かめられる要件と、どの言語の実装にも流せるテストに変える道具です。

[AEL](https://ael.sh) に要件を、[Quint](https://quint-lang.org) に動きのモデルを書き、モデルから公開の形式 [ITF](https://apalache-mc.org/docs/adr/015adr-trace.html) のテストケースを作ります。書くのは AI（スキルが助けます）、確かめてテストを作るのはコマンドで、コマンドは AI を使いません。

## 始め方

要るのは、Node.js 26 以上、git、tar と、macOS か Linux（glibc）です。まだ npm には出していないので、GitHub から入れます。ほかの環境では、AEL を自分で入れ、環境変数 `QUINTAEL_AEL` で場所を教えてください（動きは確かめていません）。

```sh
npm install -D github:kyuki3rain/quintael
npx quintael init --language ja     # リポジトリの一番上で
```

Quint は npm の依存として一緒に入ります。`init` は AEL を取り（チェックサムを確かめます）、Quint を一度動かして、Quint が要るものを自分で用意するのを済ませます。置いたスキルは Claude Code が読みます。ほかの AI で使うなら、`--skills <場所>` で置き場所を変えてください。あとは AI に「この要件を Quintael で固めて」と頼むか、下の流れを自分で進めます。

まず動かしてみるなら、見本を置きます。

| 見本 | 置く所 |
|---|---|
| [`examples/stock.k`](examples/stock.k)（要件） | `.ael/stock.k` |
| [`examples/stock.qnt`](examples/stock.qnt)（モデル） | `.quintael/models/stock.qnt` |

```sh
npx quintael check      # 要件とモデルを確かめる
npx quintael pin        # この内容で決まり、と記録する
npx quintael generate   # テストケースを作る
```

要件からテストケース、動く製品までを通した見本は、[お店の順番待ち](examples/waitlist/README.ja.md)にあります。

この先の説明では、`npx` を省いて書きます。

Quintael を新しくしたら、もう一度 `init` を実行してください。手で直していないスキルは新しくなり、直したものはそのまま残ります（見分けるための記録が `.quintael/skills.json` です。コミットしてください）。

## 流れ

新しく作るときも、仕様を変えるときも同じです。

```text
要件を AEL に書く → モデルを Quint に書く → quintael check → quintael pin → quintael generate → 人が見てコミット
```

1. 要件を AEL に書く（スキル `quintael-ael`）
2. 状態や順番が絡む所を Quint に書き、AEL と照合する（スキル `quintael-quint`）
3. `quintael check` で、約束が破れる手順を探す。要件が決まっていない所だったら、人に聞いて 1 に戻る
4. 仕様が固まったら `quintael pin` で「この内容で決まり」と記録する
5. `quintael generate` でテストケースを作る
6. 製品のテストに「つなぎ」を書いて、テストケースを流す（[見本](examples/replay.mjs)）。ここからは製品の側の仕事で、`check` は見ません

### もう動いている製品に入れる

製品全体を先に書く必要はありません。次に変える機能から、一つずつ入れます。変える前に、今の動きを要件とモデルに書き起こし（スキル `quintael-capture`。AI に「この機能の今の動きを Quintael で書き起こして」と頼みます）、それだけを一つの PR にしてから、上の流れで変えます。書いた範囲の外は、`check` が全部通っても守られていません。

### 人と AI

人が打っても AI に任せてもかまいません。AI には、スキル `quintael` が全体の手順と、人に聞く所を教えます。

`check` は、何も直していなければ全部通ります。要件かモデルを直すと、**直したものだけがエラーになり**、`pin` まで済むと消えます。途中でコミットしても消えません。穴を探すのは、変わったモデルだけです（AEL の pin と比べます）。`ael pin` を直接打って確認を飛ばしたものも見つけられるように、**CI では `quintael check --all` で全部を調べます**。直すつもりのないものがエラーに出たら、うっかり変えています。

## コマンド

| コマンド | すること |
|---|---|
| `quintael init` | AEL（公式のものを、チェックサムを確かめて `.quintael/bin/` へ）、設定、モデルのフォルダ、スキルを置き、Quint が動くか確かめる。手で直したものは書き換えない |
| `quintael check [モデル…]` | AEL、要件とモデルの対応、モデルの穴、pin を確かめる。テストケースと製品は見ない。何も書き換えない。モデルを書くと、変わっていなくてもそれだけを調べる。`--all` で全部 |
| `quintael pin` | 要件、対応、モデルの穴を確かめ、全部通ったときだけ記録する |
| `quintael generate [モデル…]` | Quint 標準の `quint run --mbt` で手順をたくさん試し、モデルに挙げた場面を通るものと、違う動きをするものを選んでテストケースにする。前のものと置き換える。モデルを名指ししなければ、モデルがもう無いものも消す。pin がまだなら止まる |

`quintael pin` は、確かめたあとに **`ael pin` をそのまま実行するだけ**です。記録されるもの（`.ael/ael.pins`）は、`ael pin` を直接打ったときと同じです。

要件の変更を認めるのは人で、コミットやレビューがその印です。AEL はコミットするまで「承認待ち」（`spec/readonly`）と言いますが、`quintael check` はエラーに数えません。

### CI で流す

`.quintael/bin/` はコミットしないので、CI でも `quintael init` を先に流します。AEL と、Quint が自分で用意するもの（`~/.quint`）をキャッシュすると、取りに行くのは最初の一回と、版が上がったときだけになります。GitHub Actions なら次のとおりです。

```yaml
- uses: actions/checkout@v6
- uses: actions/setup-node@v6
  with: { node-version: 26 }
- uses: actions/cache@v5
  with:
    path: |
      ~/.quint
      .quintael/bin
    key: quintael-${{ runner.os }}-${{ runner.arch }}-${{ hashFiles('package-lock.json') }}
    restore-keys: quintael-${{ runner.os }}-${{ runner.arch }}-
- run: npm ci
- run: npx quintael init
  env: { GITHUB_TOKEN: "${{ github.token }}" }   # Quint が GitHub から取るとき、回数制限で断られないように
- run: npx quintael check --all   # 要件とモデル
- run: npm test                    # 製品（テストケースはここで流れる）
```

### 探し方を変える

探し方は、`check` のフラグで一回だけ変えられます。設定もテストケースも変わりません。付けると、変わっていないモデルも調べます。

```sh
quintael check stock --max-steps 40 --max-samples 200000   # 長い手順を、たくさん
quintael check --seed random                       # 毎回違う手順を。使った種を出すので、--seed <数> で再現できる
```

## 設定

```yaml
# .quintael/config.yml
language: ja         # 人が読むもの（コマンドの表示、AI の説明）の言語。省くと en
ael-language: ja     # 要件（.ael/）に書く言語。省くと en
models: .quintael/models
testcases: .quintael/testcases   # generate が作る、手順と期待する値の JSON
max-steps: 20        # 一つの手順の長さ（check が探す深さ）
test-steps: 10       # generate が作るテスト一本の長さ。省くと max-steps
max-samples: 20000   # 試す手順の数
seed: 1              # random にすると毎回変わり、使った種を出力に出す
n-traces: 1000       # generate が試しに作る手順の数（モデルごと）
keep: 30             # その中から、テストケースに残す数
```

どれも省けます。省くと、言語は二つとも `en` です。`--max-steps`、`--max-samples`、`--seed` は設定より優先です。

- **`language` と `ael-language`**: コマンドの表示は英語と日本語（`ja`）があります。`language` がほかの言語なら、コマンドは英語で出て、AI はその言語で話します。Quint のモデルは名前もコメントもいつも英語で、スキルも英語です。
- **`max-steps`、`max-samples`、`seed`、`n-traces`**: `quint run` の同じ名前のオプションです。
- **`test-steps`**: 画面を通して流すなど、一本に時間がかかるときに短くします。`check` が穴を探す深さは `max-steps` のままです。
- **`keep`**: テストケースをそのまま製品に流すなら、初期値のままで構いません。一本ずつテストコードに書き起こすなら、書ける数まで減らしてください。モデルに挙げた場面（`observation`）を通るものから残ります。

## モデル

一つのモデルは `.qnt` 一つです。普通の Quint で書き、Quintael は次の名前を読みます。例は [examples](examples) にあります。

```quint
action init = ...
// 外からできること。値を名前の付いた集合から選び、操作を並べる
action step = { nondet u = USERS.oneOf() any { order(u), pay(u), wait } }
invariant neverOversold = ...     // いつも成り立つ
observation soldOut = ...         // 一度は起きるはず
```

- `init`、`step`、`invariant`、`observation` は Quint の標準の書き方です。モデルにある `invariant`（いつも成り立つ約束）と `observation`（一度は起きるはずの場面）は、全部確かめます。操作の中では値を選ばず、`step` で選んで渡します。
- Quintael 専用の書き方はありません。
- 隣のファイルを `import ... from "./名前"` で読み込めます。`step` の無いファイルは、読み込まれるだけの部品として扱います。
- 二つのモデルにまたがる約束は、両方を import する小さなモデルに書きます。状態を持つモデルを import したモデルは約束だけを確かめ、テストケースは作りません。

### 要件とモデルの対応

対応は AEL の `verified_by` に書きます。

```python
# .ael/stock.k
impl.Bind(ref.requirement("hold_then_buy")) {
    verified_by = [impl.file(".quintael/models/stock.qnt", "soldOut"), impl.file(".ael/stock.k")]
}
impl.Bind(ref.invariant("never_oversold")) {
    verified_by = [impl.file(".quintael/models/stock.qnt", "neverOversold")]
}
```

- 二つ目の引数（`purpose`）に、モデルの中の名前を書きます。
  - 性質（`Invariant`）には、**いつも成り立つ約束**（`invariant`）の名前。破れる手順があればエラーです。
  - 要件（`Requirement`）には、**一度は起きるはずの場面**（`observation`）の名前。一度も起きなければエラーです。省けます。二つ以上あれば `impl.file` を並べます。
- **要件のファイル自身も、その中のどれか一つに挙げます**（上の `impl.file(".ael/stock.k")`）。AEL が pin するのは `verified_by` に挙げたファイルなので、こうすると、そのファイルのどの要件の文が変わっても気づけます。
- import される共通のファイルも、どこかに挙げます。
- **性質（`Invariant`）は、モデルで確かめるか、確かめない理由を書くかのどちらかです。** どちらも無ければエラーです。理由は `impl.Gap` に書き、`check` が毎回そのまま出します。「状態が絡まない」のか「今は破れている」のかを、あとの人が見分けられるようにするためです。ほかのテストなどを `verified_by` に挙げてもかまいません。要件（`Requirement`）は、モデルが無くてもエラーになりません。

```python
impl.Bind(ref.invariant("price_with_tax")) {
    unverified = [impl.Gap { reason = "一回の計算で決まり、状態が絡まない" }]
}
```

- pin はファイル単位なので、要件のファイルはモデルごとに分けます（`.ael/stock.k` と `stock.qnt`）。

## テストケース

中身は、モデルが許す操作の順番を Quint がランダムに `n-traces` 本作り、その中から Quintael が `keep` 本選んだものです。

- はじめに、モデルに挙げた場面（`observation`）を、どれも一本は通るように選びます。
- 残りは、まだ通っていない動きを多く通るものから選びます。動きは、操作と、その前後の様子です。様子は、集合や列の大きさ、どの場合に当たるか、どの場面かで見分け、名前や数の違いは区別しません。

`generate` は、場面ごとに、それを通るテストの本数を出します。0 本なら、製品のその部分を壊してもテストケースは気づかないので、出てくる案内に従って増やしてください。**大事な場面は `observation` に書いておく**と、テストケースから抜けません。

```text
stock: テスト 30 本（探した中の 268 通りの動きのうち 249 を通る）
    hold_then_buy（soldOut）: 22 本
    hold_then_buy（tooLate）: 21 本
```

同じモデル、設定（`test-steps`、`seed`、`n-traces`、`keep`）、同じ版の Quintael からは、同じテストケースができます。

テストケースは `generate` の成果物で、`check` は見ません。**モデルや設定を変えたら、作り直すのを忘れないでください。**扱い方は二つあります。

- コミットしておく。中身の変化をレビューで見られます。
- コミットせず（`.gitignore` に入れ）、製品のテストの前に毎回 `quintael generate` を流す。古いままになりません。

同じフォルダに、手で書いたテスト（`名前.itf.json`）を足してもかまいません。`generate` が入れ替えるのは自分が作ったものだけです。作ったものかどうかは、ファイル名の末尾（中身のハッシュ）で見分けます。作ったものを直したいときは、別の名前で写してから直してください。

操作は `mbt::actionTaken`、引数は `mbt::nondetPicks` に入ります。引数の名前は、`step` で付けたものではなく、操作の引数の名前です。その操作に無い引数は `{ "tag": "None" }` になります。

テストケースには、モデルの変数が全部入ります。製品で何を比べるかは、テストケースを製品のテストに直すコード（つなぎ）が決めます。

## 言えることと、言えないこと

- テストケースは、モデルの動きの一部を試すもので、全部ではありません。心配なら `keep` や `test-steps` を増やします。
- 穴が見つからないことは、証明ではありません。決めた回数だけ手順を試した結果です。
- モデルに書かなかったこと（時間の長さ、速さ、見た目など）は、テストケースでは守れません。

## 開発

```sh
npm install
npm run typecheck && npm run lint && npm test   # テストは数分
npm run build                                   # dist/ に作る
```

ほかのリポジトリで試すときは、`npm run build` のあと `node <ここの場所>/dist/cli.js init` です。

コマンドの文は [`src/words`](src/words) に、言語ごとに一つのファイルであります。英語が正です。言語を足すには、`en.ts` にあるものを全部書いたファイルを置き、`index.ts` に名前を足します。

## ライセンス

[Apache-2.0](LICENSE)
