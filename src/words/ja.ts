import type { Words } from "./en.ts";

/** What follows a name in Latin letters is set apart from it; what follows a bracket is not. */
const apart = (name: string) => (name.endsWith("）") ? name : `${name} `);

export const ja: Words = {
  usage: `quintael <command>

  init [--language <言語>] [--skills <場所>] [--renew-skills]
                              AEL とスキルと設定を置く（手で直したものは書き換えない）
  check [モデル…] [--all]     要件とモデルを確かめる（書き換えない）
  pin                         要件・対応・モデルの穴が無ければ、今の内容で決まりと記録する（ael pin）
  generate [モデル…]          モデルからテストを作る（前に作ったものは置き換える）

  --language <言語>  人が読むものの言語。en や ja（省くと en）
  --skills <場所>    スキルの場所（省くと .claude/skills）
  --renew-skills     手で直したスキルも、新しいもので上書きする
  --all              変わっていないモデルも、もう一度調べる（CI 向け）
  --max-steps <数>   check で、一つの手順の長さを設定の代わりに使う
  --max-samples <数> check で、試す手順の数を設定の代わりに使う
  --seed <数>        設定の seed の代わりに使う。random なら毎回変え、使った種を出す
                     （check にこの三つのどれかを付けると、変わっていないモデルも調べる）`,
  next: (what) => `次: ${what}`,
  name: (ids, def) => (ids.length > 0 ? `${ids.join(", ")}（${def}）` : def),

  noConfig: (file) => `${file} がありません（quintael init）`,
  unknownCommand: (c) => `知らないコマンド: ${c}`,
  unknownFlag: (command, flag) => `${command} に --${flag} はありません`,
  noArguments: (command, given) => `${command} に引数はありません: ${given}`,
  allThere: "もう揃っています",
  badSeed: (v) => `--seed は数か random です: ${v}`,
  badCount: (flag, v) => `--${flag} は 1 以上の整数です: ${v}`,
  noModel: (name) => `モデル ${name} がありません`,
  noModels: (dir) => `${dir} にモデルがありません`,
  notSettled: "仕様がまだ固まっていません。quintael check を実行し、その案内に従ってください",
  noTestsOfOthers: (model) => `${model}: ほかのモデルを組み合わせたものなので、テストは作りません`,
  made: (model, n, seen, kept, byHand) =>
    `${model}: テスト ${n} 本（探した中の ${seen} 通りの動きのうち ${kept} を通る）${byHand > 0 ? `。ほかに、手で置いた ${byHand} 本はそのまま` : ""}`,
  scene: (name, n, why) => `${name}: ${n} 本${why && `  ← ${why}`}`,
  raiseKeep: "keep を増やしてください",
  neverMade: (traces, own, steps) =>
    `作った手順に一度も出てきません。${traces} か、テスト一本の長さ（${own}。省くと ${steps}）を増やしてください`,
  cleared: (dir, n) => `${dir}: モデルがもう無いので、作ったテスト ${n} 本を消しました`,
  placed: (dir) => `${dir} に置きました。製品のテストから読んで流してください`,
  notRecorded: "記録しませんでした。",
  recorded: "記録しました:",
  nothingNew: "変わったものはありません",
  runGenerate: "quintael generate を実行してください",

  model: (name) => `モデル ${name}`,
  unchanged: (what) => `${what}（変わっていないので、調べ直していません）`,
  breaks: (name) => `${apart(name)}が破れる手順:`,
  never: (name) => `${apart(name)}の場面が一度も起きませんでした。探し足りないか、モデルが違います`,
  fixSpec: "要件（AEL）を修正してください（スキル quintael-ael）",
  fixModel: [
    "上を見て、どれかをしてください",
    "  - 対応や書き方が違う: モデルか verified_by を直す（スキル quintael-quint）",
    "  - 要件に書いてあるのに、モデルがそう動かない: モデルを直す（スキル quintael-quint）",
    "  - 要件が決まっていない、要件どおりでも破れる: 人に聞いて、要件を直す（スキル quintael-ael）",
  ].join("\n"),
  runPin:
    "変えたのが上に挙げたものだけで、仕様が固まったなら、quintael pin を実行してください\n  頼まれていないものが混じっていたら、先に元へ戻してください",
  writeModel: "状態や順番が絡む要件があれば、モデルを書いてください（スキル quintael-quint）",

  spec: "要件（AEL）",
  links: "要件とモデルの対応",
  pin: "pin",
  notPinned: "pin がまだ",
  neverPinned: "まだ一度も pin していません",
  gone: (key) => `${key} はもう無い（pin で記録から外れる）`,
  unnamed: (key, file) => `${key} は ${file} をもう挙げていない（pin で記録から外れる）`,
  modelLeft: (file, models) =>
    `${file}（モデル ${models} は前のまま。見直して、直す所が無いか確かめてください）`,
  badPurpose: (id, path, invariant) =>
    `${id}: impl.file("${path}") の二つ目の引数（purpose）には、モデルでの${invariant ? "約束" : "場面"}の名前だけを書いてください`,
  gap: (id, reason) => `モデルで確かめない: ${id}: ${reason}`,
  elsewhere: (what) => `${what} で確かめる`,
  noModelFor: (id) =>
    `${id} を確かめるモデルがありません。モデルの約束を verified_by に挙げるか、モデルにしない理由を unverified = [impl.Gap { reason = "..." }] に書いてください`,
  unnamedModel: (file) => `${file} を verified_by に挙げている要件も性質もありません`,
  unnamedSpec: (file) =>
    `${file} の要件のどれか一つの verified_by に、impl.file("${file}") も挙げてください`,
  pinFailed: "ael pin が失敗しました:",

  badShape: (path) => `${path}: 形が違います`,
  noTest: (path) =>
    `${path}: test は無くなりました。この行を消し、製品のテストは check とは別に流してください`,
  unknownKeys: (path, keys) => `${path}: 知らない項目です: ${keys}`,
  notText: (path, key) => `${path}: ${key} は文字です`,
  notCount: (path, key) => `${path}: ${key} は 1 以上の整数です`,
  notSeed: (path) => `${path}: seed は 0 以上の整数か random です`,
  noStep: (file) => `${file} に step が無く、import しているモデルもありません`,
  farImport: (path, from) => `${path}: import できるのは、隣のファイル（"./名前"）です: ${from}`,
  noImport: (path, file) => `${path}: import する ${file} がありません`,

  missing: (name) => `${name} がありません`,
  wrongPlace: (id, def, invariant) =>
    invariant
      ? `${id} は AEL の Invariant ですが、${def} は observation です。${def} は Requirement の verified_by に挙げ、${id} には invariant を挙げてください`
      : `${id} は AEL の Requirement ですが、${def} は invariant です。${def} は Invariant の verified_by に挙げ、${id} には observation を挙げてください`,
  badKind: (id, def, as) => `${id} が指す ${def} は、${as} ${def} = ... の形で書いてください`,
  picksInside: (name) =>
    `${name} の中で値を選んでいます。外から渡す引数にし、step で選んでください`,
  unnamedSet: (name) =>
    `step の ${name} は、このファイルで名前を付けた集合から選んでください（nondet ${name} = 集合.oneOf()）`,
  onlyOperations: (found) => `step には、値の選び方と操作だけを並べてください: ${found}`,
  reserved: (op) => `操作の名前に使えません: ${op}`,
  badArguments: (op, found) =>
    `step で ${op} に渡すものは、nondet で一つずつ選んだ値にしてください: ${found}`,
  twoSets: (op) => `step の ${op} が、二通りの集合から選んでいます`,
  unreadable: (file) => `${file} を読めません:`,
  oneModule: (name) => `${name}.qnt にはモジュール ${name} を一つだけ書きます`,

  makeLess: (traces, n, own, steps, length) =>
    `${traces}（今は ${n}）か、テスト一本の長さ（${own}。省くと ${steps}。今は ${length}）を減らしてください`,
  noMemory: (less) => `メモリが足りません。${less}`,
  noReason: (less) =>
    `Quint が理由を出さずに終わりました。メモリが足りないのかもしれません。${less}`,
  notMade: (model, why) => `${model}: 手順を作れませんでした: ${why}`,
  sameVariable:
    "同じ名前の変数が、import した二つのモデルにあるようです。変数の名前は、モデルをまたいで変えてください",
  oddOutput: "Quint の出力を読めません:",
  notInTrace: (name) => `${name} が Quint の出した手順にありません`,
  noPlace: (kind) => `Quint が ${kind} の場所を教えません`,
  noQuint:
    "Quint を動かせません。取りかけのものが残っているなら、~/.quint の rust-evaluator-* を消して、もう一度 init してください。rate limit と出ていたら、環境変数 GITHUB_TOKEN を渡すか、時間をおいてください:",
  noAel: "AEL が入っていません（quintael init）",
  ownAel: (version) =>
    `AEL ${version} を自分で入れて、環境変数 QUINTAEL_AEL で場所を教えてください`,
  noDownload: (status, url) => `AEL を取れません: ${status} ${url}`,
  badChecksum: (file) => `${file} のチェックサムが違うので、入れるのをやめました`,
  notOpened: (file) => `${file} を開けません:`,
  noAelIn: (file) => `${file} に ael がありません`,

  badLanguage: (v) => `--language は en や ja のような名前です: ${v}`,
  languageSet: (file, set) => `言語はもう ${set} に決まっています。${file} で変えてください`,
  created: (path) => `作成: ${path}`,
  updated: (path) => `更新: ${path}`,
  installed: "導入: AEL",
  left: (path) => `そのまま: ${path}（手で直したもののようです。新しくするなら --renew-skills）`,
  notHere: "ここには導入できません。何も置いていません。AEL の答え:",
  settings: {
    head: "Quintael の設定。max-steps、max-samples、seed、n-traces は quint run の同じ名前のオプション",
    language: "人が読むもの（コマンドの表示、AI の説明）の言語。省くと en",
    ael: "要件（.ael/）に書く言語。省くと en",
    models: "Quint のモデル（名前.qnt）",
    testcases: "generate が作るテスト",
    steps: "一つの手順の長さ（check が探す深さ）",
    testSteps: "generate が作るテスト一本の長さ。省くと max-steps",
    samples: "試す手順の数",
    seed: "手順を探す乱数の種。random にすると毎回変わる",
    traces: "generate が試しに作る手順の数（モデルごと）",
    keep: "その中から、テストに残す数",
  },
};
