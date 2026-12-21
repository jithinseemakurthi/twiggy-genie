import { connect } from "./db.ts";
import { seed } from "./import.ts";
const db = await connect();
try {
  await seed(db);
} finally {
  await db.close();
}
