
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as authSchema from "./auth-schema";
import * as submissionSchema from "./submission-schema";
import * as paperFileSchema from "./paper-file-schema";
import * as annotationSchema from "./annotation-schema";
import * as reviewAssignmentSchema from "./review-assignment-schema";
import * as reviewSchema from "./review-schema";
import * as chairDecisionSchema from "./chair-decision-schema";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is not configured");
}

export const pool = new Pool({
  connectionString,
});

export const db = drizzle({
  client: pool,
  schema: {
    ...authSchema,
    ...submissionSchema,
    ...paperFileSchema,
    ...annotationSchema,
    ...reviewAssignmentSchema,
    ...reviewSchema,
    ...chairDecisionSchema,
  },
});
