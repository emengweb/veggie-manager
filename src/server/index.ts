import { getDb } from "./db";
import { createApp } from "./app";
import { startReminderScheduler } from "./notifications";

const port = Number(process.env.PORT || 3000);
const db = getDb();
const app = createApp(db);

startReminderScheduler(db);

console.log(`🌱 Veggie Manager running on http://0.0.0.0:${port}`);

export default {
  port,
  fetch: app.fetch,
};
