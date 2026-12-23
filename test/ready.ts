// Before the test files run side by side, so that they do not get what Quint needs all at once.
import { readyQuint } from "../src/quint.ts";

await readyQuint();
