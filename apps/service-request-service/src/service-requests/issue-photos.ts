import {
  Injectable,
  BadRequestException,
  ServiceUnavailableException,
  StreamableFile,
} from '@nestjs/common';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
@Injectable()
export class IssuePhotos {
  constructor(private db: PrismaService) {}
  private timer?: NodeJS.Timeout;
  private client?: S3Client;
  private get storage() {
    const e = process.env;
    if (!e.MINIO_ACCESS_KEY || !e.MINIO_SECRET_KEY || !e.MINIO_ENDPOINT)
      throw new ServiceUnavailableException();
    return (this.client ??= new S3Client({
      region: e.MINIO_REGION || 'us-east-1',
      forcePathStyle: true,
      endpoint:
        (e.MINIO_USE_SSL === 'true' ? 'https://' : 'http://') +
        e.MINIO_ENDPOINT +
        ':' +
        (e.MINIO_PORT || 9000),
      credentials: {
        accessKeyId: e.MINIO_ACCESS_KEY,
        secretAccessKey: e.MINIO_SECRET_KEY,
      },
    }));
  }
  private get bucket() {
    return process.env.ISSUE_PHOTO_BUCKET || 'customer-issue-photos';
  }
  onModuleInit() {
    this.timer = setInterval(() => {
      void this.clean().catch(() =>
        console.warn(JSON.stringify({ event: 'issue_photo_cleanup_failed' })),
      );
    }, 3600000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
    this.client?.destroy();
  }
  private async clean() {
    const expired = await this.db.issuePhoto.findMany({
      where: { reportId: null, expiresAt: { lt: new Date() } },
      take: 100,
    });
    for (const { id } of expired) {
      await this.db.$transaction(async (tx) => {
        if (
          (await tx.issuePhoto.deleteMany({ where: { id, reportId: null } }))
            .count
        )
          await this.storage.send(
            new DeleteObjectCommand({ Bucket: this.bucket, Key: id }),
          );
      });
    }
  }
  async upload(
    owner: {
      tenantId: string;
      customerId: string;
      customerSiteId: string;
      reportedBy: string;
    },
    file?: { buffer: Buffer; mimetype: string },
  ) {
    if (!file) throw new BadRequestException();
    const { buffer, mimetype: mime } = file;
    const magic =
      mime === 'image/png'
        ? '89504e470d0a1a0a'
        : mime === 'image/jpeg'
          ? 'ffd8ff'
          : null;
    if (
      !magic ||
      buffer.subarray(0, magic.length / 2).toString('hex') !== magic
    )
      throw new BadRequestException('Ảnh PNG hoặc JPEG không hợp lệ.');
    const id = randomUUID(),
      Bucket = this.bucket;
    await this.storage.send(new CreateBucketCommand({ Bucket })).catch((e) => {
      if (e.name !== 'BucketAlreadyOwnedByYou') throw e;
    });
    await this.db.issuePhoto.create({
      data: {
        ...owner,
        id,
        mime,
        size: buffer.length,
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    await this.storage.send(
      new PutObjectCommand({
        Bucket,
        Key: id,
        Body: buffer,
        ContentType: mime,
      }),
    );
    return { id };
  }
  async download(id: string, mime: string) {
    const { Body } = await this.storage.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: id }),
    );
    if (!Body) throw new ServiceUnavailableException();
    return new StreamableFile(await Body.transformToByteArray(), {
      type: mime,
    });
  }
}
