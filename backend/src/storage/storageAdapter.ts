import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import fs from 'fs/promises';
import path from 'path';
import { env } from '../config/env';
import { AppError, BadRequestError, NotFoundError } from '../utils/errors';

export interface StoragePutInput {
  storageKey: string;
  buffer: Buffer;
  mimeType: string;
}

export interface StorageAdapter {
  readonly provider: 'local' | 's3';
  putObject(input: StoragePutInput): Promise<void>;
  getObjectBuffer(storageKey: string): Promise<Buffer>;
  deleteObject(storageKey: string): Promise<void>;
  getSignedAccessUrl?(params: {
    storageKey: string;
    fileName: string;
    mimeType: string;
    disposition: 'inline' | 'attachment';
    expiresInSeconds?: number;
  }): Promise<string | null>;
}

const SAFE_KEY_REGEX = /^[a-zA-Z0-9/_-]+\.[a-z0-9]+$/;

export function assertSafeStorageKey(storageKey: string): void {
  if (
    !storageKey ||
    storageKey.includes('..') ||
    storageKey.includes('\\') ||
    storageKey.startsWith('/') ||
    storageKey.includes('\0') ||
    !SAFE_KEY_REGEX.test(storageKey)
  ) {
    throw new BadRequestError('Invalid document storage key');
  }
}

export class LocalPrivateStorageAdapter implements StorageAdapter {
  public readonly provider = 'local' as const;
  private readonly baseDir: string;

  constructor(localDir = env.STORAGE_LOCAL_DIR) {
    this.baseDir = path.resolve(process.cwd(), localDir);
  }

  private resolveSafePath(storageKey: string): string {
    assertSafeStorageKey(storageKey);
    const resolved = path.resolve(this.baseDir, storageKey);
    const relative = path.relative(this.baseDir, resolved);
    if (
      !relative ||
      relative.startsWith('..') ||
      path.isAbsolute(relative)
    ) {
      throw new BadRequestError('Invalid storage path traversal detected');
    }
    return resolved;
  }

  async putObject(input: StoragePutInput): Promise<void> {
    const filePath = this.resolveSafePath(input.storageKey);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, input.buffer, { flag: 'wx' });
  }

  async getObjectBuffer(storageKey: string): Promise<Buffer> {
    const filePath = this.resolveSafePath(storageKey);
    try {
      return await fs.readFile(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        throw new NotFoundError('Document file not found in private storage');
      }
      throw new AppError(
        'Unable to read document from private storage',
        500,
        'STORAGE_READ_ERROR'
      );
    }
  }

  async deleteObject(storageKey: string): Promise<void> {
    const filePath = this.resolveSafePath(storageKey);
    try {
      await fs.unlink(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err;
      }
    }
  }
}

export class S3PrivateStorageAdapter implements StorageAdapter {
  public readonly provider = 's3' as const;
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor() {
    if (
      !env.S3_BUCKET ||
      !env.S3_REGION ||
      !env.S3_ACCESS_KEY_ID ||
      !env.S3_SECRET_ACCESS_KEY
    ) {
      throw new AppError(
        'S3 private storage is not fully configured. Set S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.',
        500,
        'STORAGE_CONFIG_ERROR'
      );
    }

    this.bucket = env.S3_BUCKET;
    this.client = new S3Client({
      region: env.S3_REGION,
      ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
    });
  }

  async putObject(input: StoragePutInput): Promise<void> {
    assertSafeStorageKey(input.storageKey);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: input.storageKey,
        Body: input.buffer,
        ContentType: input.mimeType,
      })
    );
  }

  async getObjectBuffer(storageKey: string): Promise<Buffer> {
    assertSafeStorageKey(storageKey);
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: storageKey,
        })
      );
      if (!response.Body) {
        throw new NotFoundError('Document file not found in private storage');
      }
      const bytes = await response.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch (err) {
      if (err instanceof AppError) throw err;
      const name = (err as { name?: string })?.name;
      if (name === 'NoSuchKey' || name === 'NotFound') {
        throw new NotFoundError('Document file not found in private storage');
      }
      throw new AppError(
        'Unable to read document from S3 private storage',
        500,
        'STORAGE_READ_ERROR'
      );
    }
  }

  async deleteObject(storageKey: string): Promise<void> {
    assertSafeStorageKey(storageKey);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
      })
    );
  }

  async getSignedAccessUrl(params: {
    storageKey: string;
    fileName: string;
    mimeType: string;
    disposition: 'inline' | 'attachment';
    expiresInSeconds?: number;
  }): Promise<string> {
    assertSafeStorageKey(params.storageKey);
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: params.storageKey,
      ResponseContentType: params.mimeType,
      ResponseContentDisposition: `${params.disposition}; filename="${params.fileName}"`,
    });
    return getSignedUrl(this.client, command, {
      expiresIn: params.expiresInSeconds ?? 120,
    });
  }
}

export function createStorageAdapter(): StorageAdapter {
  if (env.STORAGE_PROVIDER === 's3') {
    return new S3PrivateStorageAdapter();
  }
  return new LocalPrivateStorageAdapter();
}

let cachedAdapter: StorageAdapter | null = null;

export function getStorageAdapter(): StorageAdapter {
  if (!cachedAdapter || cachedAdapter.provider !== env.STORAGE_PROVIDER) {
    cachedAdapter = createStorageAdapter();
  }
  return cachedAdapter;
}
