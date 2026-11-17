
import { S3Client } from "@aws-sdk/client-s3";

const region = process.env.AWS_REGION;
const bucket = process.env.AWS_S3_BUCKET;

if (!region || !bucket) {
  throw new Error(
    "AWS_REGION and AWS_S3_BUCKET must be configured."
  );
}

// This file must only be used on the server.
export const s3 = new S3Client({
  region,
  ...(process.env.AWS_PROFILE
    ? { profile: process.env.AWS_PROFILE }
    : {}),
});

export const s3Bucket = bucket;
