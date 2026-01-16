import { S3Client } from "@aws-sdk/client-s3";

const S3_GATEWAY_ENDPOINT = process.env.S3_GATEWAY_ENDPOINT || "http://localhost:9000";
const S3_ACCESS_KEY = process.env.S3_ACCESS_KEY || "admin";
const S3_SECRET_KEY = process.env.S3_SECRET_KEY || "password";

export const s3Client = new S3Client({
  endpoint: S3_GATEWAY_ENDPOINT,
  region: "us-east-1",
  credentials: {
    accessKeyId: S3_ACCESS_KEY,
    secretAccessKey: S3_SECRET_KEY,
  },
  forcePathStyle: true,
});

export const BUCKET_NAME = "myjfs2";
