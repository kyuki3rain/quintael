const tests = (n: number) => (n === 1 ? "1 test" : `${n} tests`);

/** What the commands say. This is the one to change first: the other languages have its shape. */
export const en = {
  usage: `quintael <command>

  init [--language <name>] [--skills <dir>] [--renew-skills]
                                put AEL, the skills and the settings in place (what you edited is kept)
  check [model...] [--all]      check the requirements and the models (changes nothing)
  pin                           record the spec as settled, if nothing is wrong with it (ael pin)
  generate [model...]           make tests from the models (replaces those it made before)

  --language <name>   language of what people read, such as en or ja (en if left out)
  --skills <dir>      where the skills go (.claude/skills if left out)
  --renew-skills      replace skills you edited, too
  --all               search models that have not changed, too (for CI)
  --max-steps <n>     for this check, how long one run is
  --max-samples <n>   for this check, how many runs are tried
  --seed <n>          instead of the seed in the settings; random differs each time and tells the one used
                      (with any of these three, check searches models that have not changed, too)`,
  next: (what: string) => `Next: ${what}`,
  name: (ids: string[], def: string) => (ids.length > 0 ? `${ids.join(", ")} (${def})` : def),

  // cli
  noConfig: (file: string) => `there is no ${file} (run quintael init)`,
  unknownCommand: (c: string) => `unknown command: ${c}`,
  unknownFlag: (command: string, flag: string) => `${command} has no --${flag}`,
  noArguments: (command: string, given: string) => `${command} takes no arguments: ${given}`,
  allThere: "Everything is in place",
  badSeed: (v: string) => `--seed must be a number or random: ${v}`,
  badCount: (flag: string, v: string) => `--${flag} must be a whole number of 1 or more: ${v}`,
  noModel: (name: string) => `there is no model ${name}`,
  noModels: (dir: string) => `There are no models in ${dir}`,
  notSettled: "the spec is not settled yet. Run quintael check and do what it says",
  noTestsOfOthers: (model: string) =>
    `${model}: made of other models, so it gets no tests of its own`,
  made: (model: string, n: number, seen: number, kept: number, byHand: number) =>
    `${model}: ${tests(n)} (covering ${kept} of the ${seen} distinct moves found)${byHand > 0 ? `; ${byHand} put there by hand left alone` : ""}`,
  scene: (name: string, n: number, why: string) => `${name}: ${tests(n)}${why && `  <- ${why}`}`,
  raiseKeep: "raise keep",
  neverMade: (traces: string, own: string, steps: string) =>
    `never came up in the runs made. Raise ${traces}, or the length of a test (${own}, or ${steps} if left out)`,
  cleared: (dir: string, n: number) =>
    `${dir}: its model is gone, so what was made from it is removed (${tests(n)})`,
  placed: (dir: string) =>
    `The tests are in ${dir}. Have your product's own tests read and play them`,
  notRecorded: "Nothing was recorded.",
  recorded: "Recorded:",
  nothingNew: "Nothing had changed",
  runGenerate: "run quintael generate",

  // check
  model: (name: string) => `Model ${name}`,
  unchanged: (what: string) => `${what} (not changed, so not searched again)`,
  breaks: (name: string) => `${name} can be broken:`,
  never: (name: string) =>
    `${name} never came about. The search is too small, or the model is wrong`,
  fixSpec: "fix the requirements in AEL (skill quintael-ael)",
  fixModel: [
    "look at the above, and do one of these",
    "  - A link or the notation is wrong: fix the model or verified_by (skill quintael-quint)",
    "  - The requirements say it, and the model does not do it: fix the model (skill quintael-quint)",
    "  - The requirements leave it open, or are what breaks: ask a person, then fix them (skill quintael-ael)",
  ].join("\n"),
  runPin:
    "if only what is listed above was meant to change and the spec is settled, run quintael pin\n  If something else is among it, put that back first",
  writeModel:
    "if any requirement depends on state or order, write a model of it (skill quintael-quint)",

  // spec
  spec: "Requirements (AEL)",
  links: "Links between requirements and models",
  pin: "pin",
  notPinned: "Not pinned yet",
  neverPinned: "nothing has been pinned so far",
  gone: (key: string) => `${key} is no longer there (pin drops it from the record)`,
  unnamed: (key: string, file: string) =>
    `${key} no longer names ${file} (pin drops it from the record)`,
  modelLeft: (file: string, models: string) =>
    `${file} (model ${models} is as it was: make sure it is still right)`,
  badPurpose: (id: string, path: string, invariant: boolean) =>
    `${id}: the second argument of impl.file("${path}") (purpose) must be just the name of ${invariant ? "an invariant" : "an observation"} in the model`,
  gap: (id: string, reason: string) => `Not verified by a model: ${id}: ${reason}`,
  elsewhere: (what: string) => `verified by ${what}`,
  noModelFor: (id: string) =>
    `no model verifies ${id}. Name an invariant of a model in verified_by, or say why there is none in unverified = [impl.Gap { reason = "..." }]`,
  unnamedModel: (file: string) => `no requirement or invariant names ${file} in verified_by`,
  unnamedSpec: (file: string) =>
    `name impl.file("${file}") too, in the verified_by of one of the requirements in ${file}`,
  pinFailed: "ael pin failed:",

  // config
  badShape: (path: string) => `${path}: this is not a list of settings`,
  noTest: (path: string) =>
    `${path}: the setting test is gone. Remove the line, and run your product's tests apart from check`,
  unknownKeys: (path: string, keys: string) => `${path}: unknown settings: ${keys}`,
  notText: (path: string, key: string) => `${path}: ${key} must be text`,
  notCount: (path: string, key: string) => `${path}: ${key} must be a whole number of 1 or more`,
  notSeed: (path: string) => `${path}: seed must be a whole number of 0 or more, or random`,
  noStep: (file: string) => `${file} has no step, and no model imports it`,
  farImport: (path: string, from: string) =>
    `${path}: only a file beside it can be imported ("./name"): ${from}`,
  noImport: (path: string, file: string) => `${path}: it imports ${file}, which is not there`,

  // models
  missing: (name: string) => `${name} is missing`,
  wrongPlace: (id: string, def: string, invariant: boolean) =>
    invariant
      ? `${id} is an Invariant in AEL, but ${def} is an observation. Name ${def} in the verified_by of a Requirement, and an invariant in that of ${id}`
      : `${id} is a Requirement in AEL, but ${def} is an invariant. Name ${def} in the verified_by of an Invariant, and an observation in that of ${id}`,
  badKind: (id: string, def: string, as: string) =>
    `${id} names ${def}: write it as ${as} ${def} = ...`,
  picksInside: (name: string) =>
    `${name} picks a value itself. Make it an argument, and pick it in step`,
  unnamedSet: (name: string) =>
    `in step, pick ${name} from a set that has a name in this file (nondet ${name} = SET.oneOf())`,
  onlyOperations: (found: string) => `step may only pick values and list operations: ${found}`,
  reserved: (op: string) => `an operation cannot be called ${op}`,
  badArguments: (op: string, found: string) =>
    `in step, give ${op} only values picked with nondet, each once: ${found}`,
  twoSets: (op: string) => `step picks for ${op} from two different sets`,
  unreadable: (file: string) => `cannot read ${file}:`,
  oneModule: (name: string) => `${name}.qnt must have one module, called ${name}`,

  // Quint and AEL
  makeLess: (traces: string, n: number, own: string, steps: string, length: number) =>
    `Lower ${traces} (now ${n}), or the length of a test (${own}, or ${steps} if left out; now ${length})`,
  noMemory: (less: string) => `out of memory. ${less}`,
  noReason: (less: string) =>
    `Quint ended without saying why. It may have run out of memory. ${less}`,
  notMade: (model: string, why: string) => `${model}: no runs could be made: ${why}`,
  sameVariable:
    "Two of the imported models seem to have a variable of the same name. Give each variable a name no other model uses",
  oddOutput: "cannot read what Quint said:",
  notInTrace: (name: string) => `${name} is not in the run Quint wrote`,
  noPlace: (kind: string) => `Quint does not tell where the ${kind} is`,
  noQuint:
    "Quint does not run. If something was left half fetched, delete rust-evaluator-* in ~/.quint and run init again. If it says rate limit, set the environment variable GITHUB_TOKEN, or wait a while:",
  noAel: "AEL is not installed (run quintael init)",
  ownAel: (version: string) =>
    `install AEL ${version} yourself, and say where it is in the environment variable QUINTAEL_AEL`,
  noDownload: (status: number, url: string) => `cannot get AEL: ${status} ${url}`,
  badChecksum: (file: string) => `${file} has the wrong checksum, so it was not installed`,
  notOpened: (file: string) => `cannot open ${file}:`,
  noAelIn: (file: string) => `there is no ael in ${file}`,

  // init
  badLanguage: (v: string) => `--language must be a name such as en or ja: ${v}`,
  languageSet: (file: string, set: string) =>
    `the language is already ${set}: change it in ${file}`,
  created: (path: string) => `Created: ${path}`,
  updated: (path: string) => `Updated: ${path}`,
  installed: "Installed: AEL",
  left: (path: string) =>
    `Left as it is: ${path} (you seem to have edited it; --renew-skills replaces it)`,
  notHere: "it cannot be set up here, and nothing was put in place. AEL says:",
  settings: {
    head: "Settings of Quintael. max-steps, max-samples, seed and n-traces are the options of quint run",
    language: "what people read: the commands, and what an AI tells you; en if left out",
    ael: "the requirements in .ael/; en if left out",
    models: "the Quint models (name.qnt)",
    testcases: "the tests generate makes",
    steps: "how long one run is: how deep check looks",
    testSteps: "how long one test is; max-steps if left out",
    samples: "how many runs are tried",
    seed: "for picking runs; random differs each time",
    traces: "how many runs generate makes, for each model",
    keep: "how many of them it keeps as tests",
  },
};

export type Words = typeof en;
