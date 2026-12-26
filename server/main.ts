import { connect } from "./db.ts";
import { app } from "./app.ts";
import { warmupCloudModel } from "./cloud-reply-model.ts";
const db = await connect();
const port = Number(process.env.PORT || 4317);
const host = process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1";
app(db).listen(port, host, () => {
  console.log("Twiggy Genie http://" + host + ":" + port);
  if (process.env.GENIE_CLOUD_DISABLED !== "1") void warmupCloudModel();
});
