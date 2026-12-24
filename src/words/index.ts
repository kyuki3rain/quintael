import { en, type Words } from "./en.ts";
import { ja } from "./ja.ts";

/** One more language is one more file beside these, and its name here. */
const LANGUAGES: Record<string, Words> = { en, ja };

/** What to say, in the language told last: English until then, and where there is no other. */
export let say: Words = en;
export function speak(language: string): void {
  say = Object.hasOwn(LANGUAGES, language) ? (LANGUAGES[language] ?? en) : en;
}
