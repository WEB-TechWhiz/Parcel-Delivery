import {
  GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client,
  type HeadObjectCommandOutput, ServerSideEncryption
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { AppConfig } from '../config/env.js';

export interface UploadSpec {
  key: string; contentType: string; sizeBytes: number; sha256Hex: string;
}

export interface PodStorage {
  createUploadUrl(spec: UploadSpec): Promise<string>;
  inspect(key: string): Promise<HeadObjectCommandOutput>;
  createDownloadUrl(key: string, filename: string): Promise<string>;
}

export class S3PodStorage implements PodStorage {
  private readonly client: S3Client;

  constructor(private readonly config: AppConfig) {
    this.client = new S3Client({
      region: config.AWS_REGION,
      endpoint: config.S3_ENDPOINT || undefined,
      forcePathStyle: config.S3_FORCE_PATH_STYLE
    });
  }

  async createUploadUrl(spec: UploadSpec): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.config.POD_BUCKET,
      Key: spec.key,
      ContentType: spec.contentType,
      ContentLength: spec.sizeBytes,
      ChecksumSHA256: Buffer.from(spec.sha256Hex, 'hex').toString('base64'),
      ServerSideEncryption: ServerSideEncryption.AES256,
      Metadata: { classification: 'restricted-pii', purpose: 'proof-of-delivery' }
    });
    return getSignedUrl(this.client, command, { expiresIn: this.config.POD_UPLOAD_TTL_SECONDS });
  }

  inspect(key: string): Promise<HeadObjectCommandOutput> {
    return this.client.send(new HeadObjectCommand({ Bucket: this.config.POD_BUCKET, Key: key, ChecksumMode: 'ENABLED' }));
  }

  createDownloadUrl(key: string, filename: string): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.config.POD_BUCKET, Key: key,
      ResponseContentDisposition: `attachment; filename="${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
      ResponseCacheControl: 'private, no-store'
    });
    return getSignedUrl(this.client, command, { expiresIn: this.config.POD_DOWNLOAD_TTL_SECONDS });
  }
}
