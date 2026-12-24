# Quintael

English | [日本語](README.ja.md)

Quintael turns what you want into requirements that can be checked, and into tests that an implementation in any language can run.

You write the requirements in [AEL](https://ael.sh) and a model of the behavior in [Quint](https://quint-lang.org). From the model, Quintael makes test cases in an open format, [ITF](https://apalache-mc.org/docs/adr/015adr-trace.html). An AI does the writing, helped by skills. Commands do the checking and make the tests, and they use no AI.

## Getting started

You need Node.js 26 or later, git, tar, and macOS or Linux (glibc). Quintael is not on npm yet, so install it from GitHub. On other systems, install AEL yourself and say where it is in the environment variable `QUINTAEL_AEL` (this has not been tried).

```sh
npm install -D github:kyuki3rain/quintael
npx quintael init     # at the top of your repository
```

For Japanese, use `npx quintael init --language ja`.

Quint comes along as an npm dependency. `init` gets AEL and verifies its checksum, then runs Quint once so that Quint can fetch what it needs. Claude Code reads the skills it puts in place. For another AI, choose where they go with `--skills <dir>`. Then ask your AI to "settle these requirements with Quintael", or follow the steps below yourself.

To see it run first, copy the example:

| Example | Copy it to |
|---|---|
| [`examples/stock.k`](examples/stock.k) (requirements) | `.ael/stock.k` |
| [`examples/stock.qnt`](examples/stock.qnt) (model) | `.quintael/models/stock.qnt` |

```sh
npx quintael check      # check the requirements and the model
npx quintael pin        # record that this is what was decided
npx quintael generate   # make the test cases
```

For an example that goes all the way from requirements to a working product, see the [waiting list for a shop](examples/waitlist). Its requirements are in Japanese.

The rest of this page leaves out `npx`.

After updating Quintael, run `init` again. Skills you have not edited are updated, and those you have are left alone. `.quintael/skills.json` records which is which, so commit it.

## How it goes

The steps are the same for something new and for a change.

```text
requirements in AEL -> model in Quint -> quintael check -> quintael pin -> quintael generate -> a person looks, and commits
```

1. Write the requirements in AEL (skill `quintael-ael`).
2. Model in Quint what depends on state or order, and compare the model with AEL (skill `quintael-quint`).
3. Run `quintael check` to look for steps that break what must always hold. If the requirements turn out to leave something open, ask a person and go back to 1.
4. Once the spec is settled, record it with `quintael pin`.
5. Make the test cases with `quintael generate`.
6. Write an adapter in your product's own tests that plays the test cases ([example](examples/replay.mjs)). From here on it is up to the product: `check` does not look at it.

### In a product that already runs

You do not have to write down the whole product first. Bring Quintael in one feature at a time, starting with the next one you will change. Before the change, write down how it behaves today: ask your AI to "write down how this feature behaves today with Quintael" (skill `quintael-capture`). Make that a pull request of its own, then make the change with the steps above. Nothing outside of what you wrote down is protected, even when `check` passes.

### People and AI

You can run the commands yourself or leave them to an AI. The skill `quintael` tells the AI the whole procedure, and when to ask a person.

`check` passes as long as nothing has changed. When you change a requirement or a model, **only what you changed becomes an error**, until it is pinned. Committing halfway does not make the error go away. Only models that have changed are searched, going by the pins of AEL. **In CI, run `quintael check --all` to search every model**: that also catches a change that was pinned directly with `ael pin` and never checked. If something you did not mean to change is listed, you changed it by accident.

## Commands

| Command | What it does |
|---|---|
| `quintael init` | Puts in place AEL (the official build, checksum verified, in `.quintael/bin/`), the settings, the directory for models, and the skills, and makes sure that Quint runs. Leaves alone what you edited |
| `quintael check [model...]` | Checks the requirements in AEL, their links to the models, whether a model can break what must hold, and the pins. Does not look at the test cases or the product. Changes nothing. With model names, searches just those, changed or not. `--all` searches every model |
| `quintael pin` | Checks the requirements, the links and the models, and records them only if all is well |
| `quintael generate [model...]` | Makes many runs with Quint's own `quint run --mbt`, and keeps as test cases those that show the scenes the model names, and those that differ most. Replaces the ones it made before. Without model names, also removes those whose model is gone. Stops if the spec is not pinned |

After checking, `quintael pin` does nothing but **run `ael pin`**. What it records (`.ael/ael.pins`) is the same as if you had run that yourself.

It is a person who approves a change to the requirements, by a commit or a review. AEL calls a change "waiting for approval" (`spec/readonly`) until it is committed. `quintael check` does not count that as an error.

### In CI

`.quintael/bin/` is not committed, so CI has to run `quintael init` first. Cache AEL and what Quint fetches for itself (`~/.quint`), and they are downloaded only the first time and when a version changes. With GitHub Actions:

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
  env: { GITHUB_TOKEN: "${{ github.token }}" }   # so that GitHub does not refuse Quint for too many requests
- run: npx quintael check --all   # requirements and models
- run: npm test                   # the product, which plays the test cases
```

### Searching differently

Flags of `check` change the search for that one time. The settings and the test cases stay as they are. With any of these flags, models that have not changed are searched too.

```sh
quintael check stock --max-steps 40 --max-samples 200000   # many long runs
quintael check --seed random                       # different runs each time; repeat one with --seed <n>, using the seed it tells
```

## Settings

```yaml
# .quintael/config.yml
language: en         # what people read: the commands, and what an AI tells you
ael-language: en     # the requirements in .ael/
models: .quintael/models
testcases: .quintael/testcases   # the steps and expected values that generate makes, in JSON
max-steps: 20        # how long one run is: how deep check looks
test-steps: 10       # how long one test is; max-steps if left out
max-samples: 20000   # how many runs are tried
seed: 1              # random differs each time, and the output tells the one used
n-traces: 1000       # how many runs generate makes, for each model
keep: 30             # how many of them it keeps as test cases
```

All of them can be left out; both languages are then `en`. `--max-steps`, `--max-samples` and `--seed` take precedence over the settings.

- **`language` and `ael-language`**: the commands speak English and Japanese (`ja`). With any other `language` they speak English, while an AI still talks to you in the language you set. Quint models are always in English, including names and comments, and so are the skills.
- **`max-steps`, `max-samples`, `seed`, `n-traces`**: the options of `quint run` with the same names.
- **`test-steps`**: make it shorter if each test takes long, as when playing them on a screen. `check` still looks as deep as `max-steps`.
- **`keep`**: the default is fine if your tests play the test cases as they are. If you write out each one as test code, lower it to as many as you can write. Those that show the scenes named in the model (`observation`) are kept first.

## Models

One `.qnt` file is one model. Write ordinary Quint; Quintael reads these names. There are examples in [examples](examples).

```quint
action init = ...
// What can be done from outside: picks values from sets that have a name, and lists operations
action step = { nondet u = USERS.oneOf() any { order(u), pay(u), wait } }
invariant neverOversold = ...     // always holds
observation soldOut = ...         // must come about at least once
```

- `init`, `step`, `invariant` and `observation` are standard Quint. Every `invariant` (what always holds) and every `observation` (a scene that must come about at least once) in a model is checked. Do not pick values inside operations: pick them in `step` and pass them in.
- There is no syntax that only Quintael knows.
- A file beside the model can be read with `import ... from "./name"`. A file without a `step` is taken for a part that others import.
- To state something that spans two models, write a small model that imports both. A model that imports another with state of its own is only checked, and gets no test cases.

### Linking requirements and models

The links are written in AEL, in `verified_by`.

```python
# .ael/stock.k
impl.Bind(ref.requirement("hold_then_buy")) {
    verified_by = [impl.file(".quintael/models/stock.qnt", "soldOut"), impl.file(".ael/stock.k")]
}
impl.Bind(ref.invariant("never_oversold")) {
    verified_by = [impl.file(".quintael/models/stock.qnt", "neverOversold")]
}
```

- The second argument (`purpose`) is a name in the model.
  - For an `Invariant`, the name of an **`invariant`**. It is an error if any steps break it.
  - For a `Requirement`, the name of an **`observation`**. It is an error if it never comes about. It can be left out, and there can be several `impl.file`.
- **Name the file of requirements itself in one of its entries, too** (`impl.file(".ael/stock.k")` above). AEL pins the files that `verified_by` names, so this way a change to the text of any requirement in the file is noticed.
- Name shared files that are imported somewhere, too.
- Whole files are pinned, so keep one file of requirements for each model (`.ael/stock.k` and `stock.qnt`).
- **Every `Invariant` needs either a model that checks it or a reason why there is none.** Having neither is an error. Write the reason in an `impl.Gap`, and `check` shows it each time, so that others can tell "no state is involved" from "broken for now". You can also name something else that verifies it, such as another test, in `verified_by`. A `Requirement` without a model is not an error.

```python
impl.Bind(ref.invariant("price_with_tax")) {
    unverified = [impl.Gap { reason = "Settled by one calculation; no state is involved" }]
}
```

## Test cases

Quint makes `n-traces` random runs that the model allows, and Quintael keeps `keep` of them.

- First it picks runs so that every scene named in the model (`observation`) is in at least one.
- Then it picks those with the most moves not covered yet. A move is an operation with what things were like before and after it: how large sets and lists are, which case applies, and which scene it is. Different names or numbers do not make a different move.

`generate` tells how many tests each scene is in. If it is 0, the test cases will not notice when that part of the product breaks, so do what the message says. **Name the scenes that matter as an `observation`**, and they stay in the test cases.

```text
stock: 30 tests (covering 249 of the 268 distinct moves found)
    hold_then_buy (soldOut): 22 tests
    hold_then_buy (tooLate): 21 tests
```

The same model, settings (`test-steps`, `seed`, `n-traces`, `keep`) and version of Quintael give the same test cases.

Test cases are the output of `generate`, and `check` does not look at them. **Remember to make them again after changing a model or a setting.** There are two ways to handle them:

- Commit them. Reviews then show how they change.
- Do not commit them (put them in `.gitignore`), and run `quintael generate` before your product's tests each time. They are then never out of date.

You may add tests of your own (`name.itf.json`) to the same directory. `generate` replaces only those it made, which it tells by the end of the file name, a hash of what is in the file. To change one it made, copy it under another name first.

The operation is in `mbt::actionTaken`, and its arguments are in `mbt::nondetPicks`. Arguments go by the names the operation gives them, not by those in `step`. One that the operation does not have is `{ "tag": "None" }`.

A test case has every variable of the model. Which of them to compare with the product is up to the adapter that plays it.

## What this does and does not tell you

- The test cases try part of what the model does, not all of it. If you are worried, raise `keep` or `test-steps`.
- That nothing broke is not a proof. It is the result of trying a set number of runs.
- What is not in the model, such as lengths of time, speed and looks, is not protected by the test cases.

## Development

```sh
npm install
npm run typecheck && npm run lint && npm test
npm run build                                   # into dist/
```

To try it in another repository, run `npm run build`, then `node <path to this repository>/dist/cli.js init` there.

What the commands say is in [`src/words`](src/words), one file for each language. English comes first: to add a language, write a file with everything that `en.ts` has, and name it in `index.ts`.

## License

[Apache-2.0](LICENSE)
