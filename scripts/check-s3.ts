
import "dotenv/config";

import { randomUUID } from "node:crypto";

import {
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";

import { s3, s3Bucket } from "../src/lib/s3";

async function main() {
  const key = `papers/dev/sdk-check-${randomUUID()}.txt`;
  const content = "Scientific Conference S3 SDK Test";

  let uploaded = false;

  try {
    // Step 1: Upload a test object
    await s3.send(
      new PutObjectCommand({
        Bucket: s3Bucket,
        Key: key,
        Body: content,
        ContentType: "text/plain",
      })
    );

    uploaded = true;
    console.log("UPLOAD OK");

    // Step 2: Download the object
    const result = await s3.send(
      new GetObjectCommand({
        Bucket: s3Bucket,
        Key: key,
      })
    );

    const downloaded = await result.Body?.transformToString();

    if (downloaded !== content) {
      throw new Error("Downloaded content does not match.");
    }

    console.log("DOWNLOAD OK");
    console.log("CONTENT VERIFIED");

  } catch (error) {
    console.error("S3 SDK TEST FAILED:", error);
    process.exitCode = 1;

  } finally {
    // Step 3: Clean up the test object
    if (uploaded) {
      try {
        await s3.send(
          new DeleteObjectCommand({
            Bucket: s3Bucket,
            Key: key,
          })
        );

        console.log("DELETE OK");
      } catch (error) {
        console.error("Cleanup failed:", error);
        process.exitCode = 1;
      }
    }

    s3.destroy();
  }
}

void main();
