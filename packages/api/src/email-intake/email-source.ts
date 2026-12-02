/**
 * Where the email-intake job reads a raw email (EP-29-S2): the S3 object the SES receipt rule
 * wrote. `s3EmailSource` uses the AWS SDK default credential chain (the api's IAM role in
 * production; no access key variable); `memoryEmailSource` holds objects in memory for tests.
 */
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
export interface EmailSource {
  fetchRaw(bucket: string, key: string): Promise<Buffer>;
}
export function s3EmailSource(region: string): EmailSource {
  const client = new S3Client({ region });
  return {
    async fetchRaw(bucket, key) {
      const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!res.Body) throw new Error(`The email object ${key} has no body`);
      return Buffer.from(await res.Body.transformToByteArray());
    },
  };
}
export function memoryEmailSource(): EmailSource & { put(bucket: string, key: string, raw: Buffer | string): void } {
  const objects = new Map<string, Buffer>();
  const id = (bucket: string, key: string) => `${bucket}/${key}`;
  return {
    put(bucket, key, raw) {
      objects.set(id(bucket, key), Buffer.isBuffer(raw) ? raw : Buffer.from(raw));
    },
    async fetchRaw(bucket, key) {
      const raw = objects.get(id(bucket, key));
      if (!raw) throw new Error(`No email object ${key} in ${bucket}`);
      return raw;
    },
  };
}
