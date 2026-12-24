# Example: a waiting list for a shop

English | [日本語](README.ja.md)

A small web app: take a numbered ticket, be called in order when a table is free, and sit down if you come within 5 minutes. It goes the whole way with Quintael, from settling the requirements to playing the test cases made from the model on the product.

The app and its requirements are in Japanese (`language` and `ael-language` are `ja` in the [settings](.quintael/config.yml)). The model is in English.

```sh
npm start        # http://localhost:3000 (TABLES sets the number of tables, PORT the port)
npm test         # the test cases, and tests about time
```

It has no dependencies. State is kept in memory only, and is gone when it stops. People are told apart by name alone, so it is not for use in a real shop as it is.

| What | Where |
|---|---|
| Requirements | [`.ael/waitlist.k`](.ael/waitlist.k) |
| Model | [`.quintael/models/waitlist.qnt`](.quintael/models/waitlist.qnt) |
| Test cases (made by `generate`) | `.quintael/testcases/waitlist/` |
| Adapter (plays the test cases over HTTP) | [`test/suite.test.mjs`](test/suite.test.mjs) |
| Product | [`src/waitlist.mjs`](src/waitlist.mjs) (the rules), [`src/server.mjs`](src/server.mjs), [`src/index.html`](src/index.html) |

To check it with Quintael, run `npm install` at the top of the repository, then these here:

```sh
node ../../dist/cli.js init --skills ../../skills
node ../../dist/cli.js check --all
```

## What we learned from making it

- **How you divide time decides which mistakes you can see.** At first `wait` meant "5 minutes pass", so everyone who had been called ran out of time at once. In the requirements, each person has 5 minutes of their own. Another AI found this by comparing the requirements with the model, and `wait` became 2 and a half minutes.
- **Which tests matters more than how many.** At first there were 100 random runs, some 180,000 lines. Even so, they sometimes missed a product broken to call later arrivals first. After comparing on products broken on purpose, Quintael now tries many longer runs and keeps those that differ. There are 30 now.
- **An adapter can hide mistakes.** This one looks at the shop after every operation, so the test cases do not notice an operation that forgets to clear out those whose time is up. The tests about time make up for that.
- **What does not go into the model needs other tests.** [`test/time.test.mjs`](test/time.test.mjs) checks the edge at exactly 5 minutes, and how time is counted when people run out one after another while nobody touches the app.
- **Not in the model:** looks and wording of the page, the limit on the length of names, and whether people are who they say.
