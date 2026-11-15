
import "dotenv/config";
import { sql } from "drizzle-orm";
import { db, pool } from "../src/db";

async function main() {
  try {
    const result = await db.execute(sql`
      SELECT current_database() AS database,
             current_user AS db_user
    `);

    console.log("Database connection successful!");
    console.table(result.rows);
  } catch (error) {
    console.error("Database connection failed:", error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

void main();
