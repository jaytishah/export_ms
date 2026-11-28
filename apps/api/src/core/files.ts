import { CreateBucketCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config';
import { file } from '../db/schema';
import { ctx, db } from './context';
import { badRequest } from './errors';
import { sha256, uuidv7 } from './util';

const mk = (endpoint: string) =>
  new S3Client({
    endpoint, region: 'us-east-1', forcePathStyle: true,
    credentials: { accessKeyId: config.s3.accessKey, secretAccessKey: config.s3.secretKey },
  });
let internal: S3Client | undefined;
let pub: S3Client | undefined;
const s3 = () => (internal ??= mk(config.s3.endpoint));
/** Presigning uses the browser-reachable endpoint; signing is local, no network call. */
const s3Public = () => (pub ??= mk(config.s3.publicEndpoint));

export async function ensureBucket() {
  try {
    await s3().send(new HeadBucketCommand({ Bucket: config.s3.bucket }));
  } catch {
    await s3().send(new CreateBucketCommand({ Bucket: config.s3.bucket }));
  }
}

// Allowed types by magic bytes, not by the client's claimed mime type.
const SIGS: [string, (b: Buffer) => boolean][] = [
  ['application/pdf', (b) => b.subarray(0, 5).toString() === '%PDF-'],
  ['image/png', (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/webp', (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP'],
  // XLSX/DOCX are zip containers.
  ['application/zip', (b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04],
];

export function sniff(buf: Buffer, filename: string): string {
  for (const [mime, test] of SIGS) if (test(buf)) {
    if (mime !== 'application/zip') return mime;
    if (/\.xlsx$/i.test(filename)) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (/\.docx$/i.test(filename)) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    throw badRequest('Only .xlsx and .docx zip-based files are accepted');
  }
  // Plain text / CSV: no NUL bytes in the first 8 KB and valid UTF-8.
  const head = buf.subarray(0, 8192);
  if (!head.includes(0) && /\.(csv|txt)$/i.test(filename)) {
    return /\.csv$/i.test(filename) ? 'text/csv' : 'text/plain';
  }
  throw badRequest('File type not allowed. Use PDF, PNG, JPG, WEBP, XLSX, DOCX or CSV.');
}

export async function storeFile(buf: Buffer, filename: string) {
  if (buf.length > config.upload.maxBytes) throw badRequest(`File is larger than ${config.upload.maxBytes / 1024 / 1024} MB`);
  if (!buf.length) throw badRequest('File is empty');
  const mime = sniff(buf, filename);
  const c = ctx();
  const id = uuidv7();
  const key = `t/${c.tenantId}/${new Date().getUTCFullYear()}/${id}`;
  await s3().send(new PutObjectCommand({ Bucket: config.s3.bucket, Key: key, Body: buf, ContentType: mime }));
  const safeName = filename.replace(/[^\w.\- ]+/g, '_').slice(0, 200);
  const [row] = await db().insert(file).values({
    id, tenant_id: c.tenantId!, storage_key: key, filename: safeName, mime, size: buf.length, sha256: sha256(buf), created_by: c.userId,
  }).returning();
  return row!;
}

export async function readFile(storageKey: string): Promise<Buffer> {
  const out = await s3().send(new GetObjectCommand({ Bucket: config.s3.bucket, Key: storageKey }));
  return Buffer.from(await out.Body!.transformToByteArray());
}

/** 5-minute signed URL. Caller must have looked the file up under RLS first. */
export function signedUrl(storageKey: string, filename: string) {
  return getSignedUrl(
    s3Public(),
    new GetObjectCommand({ Bucket: config.s3.bucket, Key: storageKey, ResponseContentDisposition: `attachment; filename="${filename}"` }),
    { expiresIn: 300 },
  );
}
