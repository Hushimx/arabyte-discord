// `npm run db:migrate`: applies the SQL migrations in ../drizzle to DATABASE_URL.
import { runMigrations } from "./migrate";

runMigrations()
  .then(() => console.log("Database is up to date."))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
