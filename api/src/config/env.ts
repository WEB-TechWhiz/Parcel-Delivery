import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  JWT_ISSUER: z.string().default('parcel-delivery'),
  JWT_AUDIENCE: z.string().default('parcel-api'),
  PII_ENCRYPTION_KEY: z.string().transform((value, ctx) => {
    const key = Buffer.from(value, 'base64');
    if (key.length !== 32) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must decode to exactly 32 bytes' });
      return z.NEVER;
    }
    return key;
  }),
  PII_INDEX_KEY: z.string().min(32),
  PII_KEY_VERSION: z.coerce.number().int().positive().default(1),
  AWS_REGION: z.string().min(1),
  POD_BUCKET: z.string().min(3),
  POD_UPLOAD_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(300),
  POD_DOWNLOAD_TTL_SECONDS: z.coerce.number().int().min(30).max(300).default(60),
  S3_ENDPOINT: z.string().url().optional().or(z.literal('')),
  S3_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('false').transform(v => v === 'true')
});

export type AppConfig = z.infer<typeof schema>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = schema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}
