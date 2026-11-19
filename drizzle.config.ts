
import "dotenv/config";
import { defineConfig } from "drizzle-kit";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not configured");
}

export default defineConfig({
  schema: [
    "./src/db/auth-schema.ts",
    "./src/db/submission-schema.ts",
    "./src/db/paper-file-schema.ts",
    "./src/db/annotation-schema.ts",
    "./src/db/review-assignment-schema.ts",
    "./src/db/review-schema.ts",
    "./src/db/chair-decision-schema.ts",
  ],

  out: "./drizzle",
  dialect: "postgresql",

  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
});
