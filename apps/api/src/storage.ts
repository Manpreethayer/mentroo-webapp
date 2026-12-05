import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Config } from './config';

/**
 * Object storage over the S3 protocol: real S3 when hosted, Supabase Storage's S3 endpoint
 * locally. Objects are private; browsers get short-lived signed URLs.
 */
export interface Storage {
  put(bucket: string, key: string, body: Uint8Array, contentType: string): Promise<void>;
  signedUrl(bucket: string, key: string, expiresInSeconds?: number): Promise<string>;
  deletePrefix(bucket: string, prefix: string): Promise<void>;
  /** A URL a browser can PUT exactly `bytes` bytes of `contentType` to, for a while. */
  uploadUrl(
    bucket: string,
    key: string,
    contentType: string,
    bytes: number,
    expiresInSeconds?: number,
  ): Promise<string>;
  /** The object's size and first bytes, or null if there's nothing there. */
  peek(bucket: string, key: string, first: number): Promise<{ bytes: number; head: Buffer } | null>;
  delete(bucket: string, key: string): Promise<void>;
}

export function createStorage(config: Config): Storage {
  const client = new S3Client({
    region: config.S3_REGION,
    ...(config.S3_ENDPOINT && { endpoint: config.S3_ENDPOINT }),
    ...(config.S3_FORCE_PATH_STYLE !== undefined && { forcePathStyle: config.S3_FORCE_PATH_STYLE }),
    ...(config.S3_ACCESS_KEY_ID &&
      config.S3_SECRET_ACCESS_KEY && {
        credentials: {
          accessKeyId: config.S3_ACCESS_KEY_ID,
          secretAccessKey: config.S3_SECRET_ACCESS_KEY,
        },
      }),
  });
  return {
    async put(bucket, key, body, contentType) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          // Opened directly, a stored file downloads instead of rendering: an uploaded SVG (or
          // anything mislabelled) can't run script on the storage domain. The app fetches
          // the bytes, so this changes nothing for it.
          ContentDisposition: 'attachment',
        }),
      );
    },
    signedUrl(bucket, key, expiresIn = 3600) {
      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          ResponseContentDisposition: 'attachment',
        }),
        {
          expiresIn,
        },
      );
    },
    uploadUrl(bucket, key, contentType, bytes, expiresIn = 3600) {
      return getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          ContentType: contentType,
          ContentLength: bytes,
        }),
        // Signed, so storage refuses anything but this size and type.
        {
          expiresIn,
          signableHeaders: new Set(['content-type', 'content-length']),
        },
      );
    },
    async peek(bucket, key, first) {
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        const res = await client.send(
          new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=0-${first - 1}` }),
        );
        const bytes = (await res.Body?.transformToByteArray()) ?? new Uint8Array();
        return { bytes: head.ContentLength ?? 0, head: Buffer.from(bytes) };
      } catch (err) {
        const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata
          ?.httpStatusCode;
        if (status === 404 || (err as Error).name === 'NotFound') return null;
        throw err;
      }
    },
    async delete(bucket, key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async deletePrefix(bucket, prefix) {
      let token: string | undefined;
      do {
        const page = await client.send(
          new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }),
        );
        const keys = (page.Contents ?? []).flatMap((o) => (o.Key ? [{ Key: o.Key }] : []));
        if (keys.length)
          await client.send(
            new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys } }),
          );
        token = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (token);
    },
  };
}
