import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { Readable } from 'stream';
import { config } from './config';

const { endpoint, region, accessKey, secretKey, bucket } = config.s3;

const s3 = new S3Client({
  endpoint,
  region,
  forcePathStyle: true,
  credentials: { accessKeyId: accessKey, secretAccessKey: secretKey },
});

export async function getObject(key: string): Promise<{ stream: Readable; size: number }> {
  const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  return { stream: res.Body as Readable, size: res.ContentLength ?? 0 };
}

/** Streams `body` to S3 as a multipart upload; resolves once the object is fully stored. */
export function startUpload(key: string, body: Readable): Promise<unknown> {
  return new Upload({
    client: s3,
    params: { Bucket: bucket, Key: key, Body: body, ContentType: 'text/csv' },
  }).done();
}
