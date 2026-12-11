import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

function getR2Config() {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const rawEndpoint = process.env.R2_S3_ENDPOINT?.trim().replace(/\/+$/, "");
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET_NAME?.trim();

  const endpoint =
    rawEndpoint ||
    (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : undefined);

  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error(
      "Missing R2 S3 configuration. Set R2_S3_ENDPOINT (or R2_ACCOUNT_ID), R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME."
    );
  }

  return { endpoint, accessKeyId, secretAccessKey, bucket };
}

let cachedClient: S3Client | null = null;

function getR2Client(): S3Client {
  if (!cachedClient) {
    const { endpoint, accessKeyId, secretAccessKey } = getR2Config();
    cachedClient = new S3Client({
      region: "auto",
      endpoint,
      credentials: { accessKeyId, secretAccessKey },
      // Prevent AWS SDK v3 from injecting x-amz-checksum-crc32=AAAAAA== into R2 presigned URLs
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }
  return cachedClient;
}

export async function createUploadPresignedUrl(params: {
  key: string;
  contentType: string;
}): Promise<string> {
  const { bucket } = getR2Config();
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: params.key,
    ContentType: params.contentType,
  });
  return getSignedUrl(getR2Client(), command, { expiresIn: 3600 });
}

export async function initMultipartUpload(params: {
  key: string;
  contentType: string;
  partCount: number;
}): Promise<{ uploadId: string; partUrls: string[] }> {
  const { bucket } = getR2Config();
  const client = getR2Client();

  const created = await client.send(
    new CreateMultipartUploadCommand({
      Bucket: bucket,
      Key: params.key,
      ContentType: params.contentType,
    })
  );

  if (!created.UploadId) {
    throw new Error("Failed to start S3 multipart upload on R2.");
  }

  const uploadId = created.UploadId;
  const partUrls = await Promise.all(
    Array.from({ length: params.partCount }, (_, idx) =>
      getSignedUrl(
        client,
        new UploadPartCommand({
          Bucket: bucket,
          Key: params.key,
          UploadId: uploadId,
          PartNumber: idx + 1,
        }),
        { expiresIn: 3600 }
      )
    )
  );

  return { uploadId, partUrls };
}

export async function completeMultipartUpload(params: {
  key: string;
  uploadId: string;
  parts: Array<{ PartNumber: number; ETag: string }>;
}): Promise<void> {
  const { bucket } = getR2Config();
  const sortedParts = [...params.parts].sort((a, b) => a.PartNumber - b.PartNumber);
  await getR2Client().send(
    new CompleteMultipartUploadCommand({
      Bucket: bucket,
      Key: params.key,
      UploadId: params.uploadId,
      MultipartUpload: { Parts: sortedParts },
    })
  );
}

export async function abortMultipartUpload(params: {
  key: string;
  uploadId: string;
}): Promise<void> {
  const { bucket } = getR2Config();
  await getR2Client().send(
    new AbortMultipartUploadCommand({
      Bucket: bucket,
      Key: params.key,
      UploadId: params.uploadId,
    })
  );
}

export async function getPlayableVideoUrl(
  key: string,
  allowPublicUrl = true
): Promise<string> {
  const publicBase = allowPublicUrl ? process.env.R2_PUBLIC_URL?.replace(/\/+$/, "") : "";
  if (publicBase) {
    return `${publicBase}/${key}`;
  }
  const { bucket } = getR2Config();
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
  });
  return getSignedUrl(getR2Client(), command, { expiresIn: 3600 });
}

export async function getR2ObjectRange(params: {
  key: string;
  start: number;
  end: number;
}) {
  const { bucket } = getR2Config();
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: params.key,
    Range: `bytes=${params.start}-${params.end}`,
  });
  return getR2Client().send(command);
}

export async function getR2ObjectSize(key: string): Promise<number | null> {
  const { bucket } = getR2Config();
  const res = await getR2Client().send(
    new HeadObjectCommand({
      Bucket: bucket,
      Key: key,
    })
  );
  return typeof res.ContentLength === "number" ? res.ContentLength : null;
}

export async function deleteR2Object(key: string): Promise<void> {
  const { bucket } = getR2Config();
  const command = new DeleteObjectCommand({
    Bucket: bucket,
    Key: key,
  });
  await getR2Client().send(command);
}
