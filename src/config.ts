import 'dotenv/config';
import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.string().default('development'),
    PORT: z.coerce.number().default(3000),
    CORS_ORIGIN: z.string().default('*'),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(16, 'JWT_SECRET minimal 16 karakter'),
    JWT_EXPIRES_IN: z.string().default('7d'),
    AI_MODE: z.enum(['mock', 'openai']).default('mock'),
    OPENAI_API_KEY: z.string().optional(),
    STT_MODEL: z.string().default('whisper-1'),
    ANALYSIS_MODEL: z.string().default('gpt-4o-mini'),
    STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
    LOCAL_STORAGE_DIR: z.string().default("storage"),
    S3_ENDPOINT: z.string().optional(),
    S3_REGION: z.string().default('us-east-1'),
    S3_BUCKET: z.string().default('audio'),
    S3_ACCESS_KEY: z.string().optional(),
    S3_SECRET_KEY: z.string().optional(),
    AUDIO_RETENTION_DAYS: z.coerce.number().min(0).default(7),
    MAX_AUDIO_MB: z.coerce.number().default(25),
    MIN_AUDIO_SECONDS: z.coerce.number().default(5),
    // true = satu akun hanya boleh aktif di satu perangkat ("Akun sedang aktif di perangkat lain")
    SINGLE_DEVICE_LOGIN: z.enum(['true', 'false']).default('false'),
    SESSION_IDLE_HOURS: z.coerce.number().positive().default(12),
    // Lama audio disimpan agar proses yang gagal bisa diulang tanpa rekam ulang
    RETRY_WINDOW_HOURS: z.coerce.number().positive().default(24),
    // false = hanya HR/Admin yang bisa membuat akun (sesuai desain: "akun disediakan oleh tim HR")
    ALLOW_SELF_REGISTRATION: z.enum(['true', 'false']).default('true'),
    ORGANIZATION_NAME: z.string().default('Perusahaan Demo'),
    ADMIN_EMAIL: z.string().optional(),
    ADMIN_PASSWORD: z.string().min(8).optional().or(z.literal('')),
    SEED_DEMO: z.enum(['true', 'false']).default('false'),
  })
  .refine((c) => c.AI_MODE !== 'openai' || !!c.OPENAI_API_KEY, {
    message: 'OPENAI_API_KEY wajib diisi jika AI_MODE=openai',
    path: ['OPENAI_API_KEY'],
  })
  .refine((c) => c.STORAGE_DRIVER !== "s3" || (!!c.S3_ACCESS_KEY && !!c.S3_SECRET_KEY), {
    message: "S3_ACCESS_KEY dan S3_SECRET_KEY wajib diisi jika STORAGE_DRIVER=s3",
    path: ["S3_ACCESS_KEY"],
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Konfigurasi .env tidak valid:');
  for (const i of parsed.error.issues) console.error(` - ${i.path.join('.')}: ${i.message}`);
  process.exit(1);
}

export const config = parsed.data;
