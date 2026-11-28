import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile as fsRead, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { CreateBucketCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config';
import { file } from '../db/schema';
import { ctx, db } from './context';
import { badRequest } from './errors';
import { sha256, uuidv7 } from './util';

/** Object storage behind one interface: local folder (dev, D-42) or any S3-compatible store. */
interface FileStore {
  ensure(): Promise<void>;
  put(key: string, body: Buffer, mime: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  /** Browser-usable URL valid for 5 minutes. Caller must have looked the file up under RLS first. */
  url(key: string, fileId: string, filename: string): Promise<string>;
}

const TTL_SECONDS = 300;

/** HMAC-signed, expiring token for local downloads (stands in for an S3 presigned URL). */
export function signDownload(fileId: string, exp: number): string {
  return createHmac('sha256', Buffer.from(config.appKey, 'hex')).update(`${fileId}.${exp}`).digest('base64url');
}
export function verifyDownload(fileId: string, exp: number, sig: string): boolean {
  if (!Number.isSafeInteger(exp) || exp <= Date.now() / 1000) return false;
  const want = Buffer.from(signDownload(fileId, exp));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

class LocalStore implements FileStore {
  private root = resolve(config.dataDir, 'files');
  private path(key: string) {
    const p = resolve(this.root, key);
    if (!p.startsWith(this.root + sep)) throw badRequest('Invalid storage key');
    return p;
  }
  async ensure() { await mkdir(this.root, { recursive: true }); }
  async put(key: string, body: Buffer) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body, { flag: 'wx' });
  }
  get(key: string) { return fsRead(this.path(key)); }
  async url(_key: string, fileId: string) {
    const exp = Math.floor(Date.now() / 1000) + TTL_SECONDS;
    return `/api/v1/files/${fileId}/download?exp=${exp}&sig=${signDownload(fileId, exp)}`;
  }
}

class S3Store implements FileStore {
  private mk = (endpoint: string) => new S3Client({
    endpoint, region: 'us-east-1', forcePathStyle: true,
    credentials: { accessKeyId: config.s3.accessKey, secretAccessKey: config.s3.secretKey },
  });
  private internal = this.mk(config.s3.endpoint);
  private pub = this.mk(config.s3.publicEndpoint);
  async ensure() {
    try { await this.internal.send(new HeadBucketCommand({ Bucket: config.s3.bucket })); }
    catch { await this.internal.send(new CreateBucketCommand({ Bucket: config.s3.bucket })); }
  }
  async put(key: string, body: Buffer, mime: string) {
    await this.internal.send(new PutObjectCommand({ Bucket: config.s3.bucket, Key: key, Body: body, ContentType: mime }));
  }
  async get(key: string) {
    const out = await this.internal.send(new GetObjectCommand({ Bucket: config.s3.bucket, Key: key }));
    return Buffer.from(await out.Body!.transformToByteArray());
  }
  url(key: string, _fileId: string, filename: string) {
    return getSignedUrl(this.pub, new GetObjectCommand({
      Bucket: config.s3.bucket, Key: key, ResponseContentDisposition: `attachment; filename="${filename}"`,
    }), { expiresIn: TTL_SECONDS });
  }
}

let store: FileStore | undefined;
const fileStore = () => (store ??= config.storage === 's3' ? new S3Store() : new LocalStore());
export const ensureStorage = () => fileStore().ensure();
export const readFile = (key: string) => fileStore().get(key);
export const signedUrl = (key: string, fileId: string, filename: string) => fileStore().url(key, fileId, filename);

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
  // Plain text / CSV: no NUL bytes in the first 8 KB.
  if (!buf.subarray(0, 8192).includes(0) && /\.(csv|txt)$/i.test(filename)) return /\.csv$/i.test(filename) ? 'text/csv' : 'text/plain';
  throw badRequest('File type not allowed. Use PDF, PNG, JPG, WEBP, XLSX, DOCX or CSV.');
}

export async function storeFile(buf: Buffer, filename: string) {
  if (buf.length > config.upload.maxBytes) throw badRequest(`File is larger than ${config.upload.maxBytes / 1024 / 1024} MB`);
  if (!buf.length) throw badRequest('File is empty');
  const mime = sniff(buf, filename);
  const c = ctx();
  const id = uuidv7();
  const key = `t/${c.tenantId}/${new Date().getUTCFullYear()}/${id}`;
  await fileStore().put(key, buf, mime);
  const safeName = filename.replace(/[^\w.\- ]+/g, '_').slice(0, 200);
  const [row] = await db().insert(file).values({
    id, tenant_id: c.tenantId!, storage_key: key, filename: safeName, mime, size: buf.length, sha256: sha256(buf), created_by: c.userId,
  }).returning();
  return row!;
}
