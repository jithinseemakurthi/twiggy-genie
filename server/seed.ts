import { connect } from "./db.ts";
import { seed } from "./import.ts";
const db = await connect(false, true);
try {
  await seed(db);
} finally {
  await db.close();
}
