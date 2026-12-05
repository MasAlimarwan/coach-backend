// Penyimpanan audio. Dua mode (STORAGE_DRIVER):
//   local = tulis ke folder lokal (untuk pengembangan/demo)
//   s3    = AWS S3 atau layanan yang kompatibel S3 (untuk produksi)
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { config } from '../config';

const useS3 = config.STORAGE_DRIVER === 's3';
const root = path.resolve(config.LOCAL_STORAGE_DIR);

const s3 = useS3
  ? new S3Client({
      region: config.S3_REGION,
      endpoint: config.S3_ENDPOINT || undefined,
      forcePathStyle: !!config.S3_ENDPOINT,
      credentials: { accessKeyId: config.S3_ACCESS_KEY!, secretAccessKey: config.S3_SECRET_KEY! },
    })
  : null;

function localPath(key: string): string {
  const p = path.resolve(root, key);
  if (!p.startsWith(root + path.sep)) throw new Error('Object key tidak valid');
  return p;
}

export async function ensureBucket() {
  if (!s3) {
    await fs.mkdir(root, { recursive: true });
    console.log(`Penyimpanan audio: folder lokal ${root}`);
    return;
  }
  try {
    await s3.send(new HeadBucketCommand({ Bucket: config.S3_BUCKET }));
  } catch {
    try {
      await s3.send(new CreateBucketCommand({ Bucket: config.S3_BUCKET }));
      console.log(`Bucket "${config.S3_BUCKET}" dibuat`);
    } catch (e) {
      console.warn('Tidak bisa memastikan bucket audio (cek konfigurasi S3):', (e as Error).message);
    }
  }
}

export async function putAudio(key: string, body: Buffer, contentType: string) {
  if (!s3) {
    const p = localPath(key);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, body);
    return;
  }
  await s3.send(
    new PutObjectCommand({ Bucket: config.S3_BUCKET, Key: key, Body: body, ContentType: contentType }),
  );
}

export async function deleteAudio(key: string) {
  if (!s3) {
    await fs.rm(localPath(key), { force: true });
    return;
  }
  await s3.send(new DeleteObjectCommand({ Bucket: config.S3_BUCKET, Key: key }));
}

export async function getAudio(key: string): Promise<Buffer> {
  if (!s3) return fs.readFile(localPath(key));
  const r = await s3.send(new GetObjectCommand({ Bucket: config.S3_BUCKET, Key: key }));
  return Buffer.from(await r.Body!.transformToByteArray());
}
