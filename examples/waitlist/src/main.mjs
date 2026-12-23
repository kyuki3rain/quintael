import { serve } from "./server.mjs";
import { Waitlist } from "./waitlist.mjs";

const tables = Number(process.env.TABLES ?? 2);
if (!Number.isInteger(tables) || tables < 1) throw new Error("TABLES は 1 以上の整数です");
const port = Number(process.env.PORT ?? 3000);

serve(new Waitlist({ tables })).listen(port, "127.0.0.1", () => {
  console.log(`席 ${tables} つで開店しました: http://localhost:${port}`);
});
