import { FEATURES } from '@mentroo/shared/constants';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1')
  .optional();

const Env = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  API_PORT: z.coerce.number().int().default(4100),
  INVITE_SMTP_URL: z.url({ protocol: /^smtps?$/ }).optional(),
  INVITE_FROM: z.email().optional(),
  INVITE_REPLY_TO: z.email().default('support@mentroo.com'),
  /** The web app's origin, for CORS and invite links. */
  WEB_URL: z.url().default('http://localhost:3100'),
  DATABASE_URL: z.string().default('postgresql://postgres:postgres@127.0.0.1:55322/postgres'),
  REDIS_URL: z.string().default('redis://127.0.0.1:6380'),
  SUPABASE_URL: z.url().default('http://127.0.0.1:55321'),
  SUPABASE_JWT_SECRET: z.string().optional(),
  /** Signs invite links. Changing it invalidates every link shared so far. */
  INVITE_SECRET: z.string().min(16).default('dev-only-invite-secret-change-me'),

  /** S3 (hosted) or Supabase Storage's S3 endpoint (local). */
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('ap-south-1'),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: bool,
  S3_BUCKET_FILES: z.string().default('board-files'),
  S3_BUCKET_RECORDINGS: z.string().default('recordings'),
  /** PDFs. Browsers upload to it directly, so hosted buckets need CORS (see the README). */
  S3_BUCKET_DOCUMENTS: z.string().default('documents'),

  CLOUDFLARE_SFU_APP_ID: z.string().optional(),
  CLOUDFLARE_SFU_APP_SECRET: z.string().optional(),
  CLOUDFLARE_TURN_KEY_ID: z.string().optional(),
  CLOUDFLARE_TURN_API_TOKEN: z.string().optional(),
});

export type Config = z.infer<typeof Env>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const config = Env.parse(env);
  if (config.NODE_ENV === 'production') {
    const required = ['SUPABASE_URL', 'INVITE_SECRET'];
    if (env.APP_ENV)
      required.push(
        'DATABASE_URL',
        'REDIS_URL',
        'WEB_URL',
        'INVITE_FROM',
        'INVITE_SMTP_URL',
        'S3_BUCKET_FILES',
      );
    if (FEATURES.audioCalls)
      required.push(
        'CLOUDFLARE_SFU_APP_ID',
        'CLOUDFLARE_SFU_APP_SECRET',
        'CLOUDFLARE_TURN_KEY_ID',
        'CLOUDFLARE_TURN_API_TOKEN',
      );
    const missing = required.filter((key) => !env[key]);
    if (missing.length) throw new Error(`Missing required settings: ${missing.join(', ')}`);
  }
  return config;
}
