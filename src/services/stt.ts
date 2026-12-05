import { createHash } from 'node:crypto';
import OpenAI, { toFile } from 'openai';
import { config } from '../config';

export interface SttResult {
  text: string;
  provider: string;
  modelVersion: string;
  confidence: number | null; // 0 - 1
}

const client = config.AI_MODE === 'openai' ? new OpenAI({ apiKey: config.OPENAI_API_KEY }) : null;

const failedOnce = new Set<string>();

const MOCK_TEXT =
  'Selamat pagi semua, eee, terima kasih sudah hadir. Hari ini saya ingin menyampaikan progres proyek kami. ' +
  'Pertama, fitur utama sudah selesai dikerjakan. Kedua, kami masih menghadapi kendala pada integrasi, jadi, kayaknya perlu waktu tambahan. ' +
  'Terakhir, langkah berikutnya adalah pengujian bersama pengguna. Sekian dan terima kasih.';

export async function transcribe(buffer: Buffer, filename: string, languageCode: string): Promise<SttResult> {
  if (!client) {
    // Hook uji (hanya mode mock): audio berawalan "FAIL_ONCE" gagal pada percobaan pertama, berhasil saat diulang.
    if (buffer.subarray(0, 9).toString() === 'FAIL_ONCE') {
      const key = createHash('sha1').update(buffer).digest('hex');
      if (!failedOnce.has(key)) {
        failedOnce.add(key);
        throw new Error('Kegagalan simulasi (mock)');
      }
    }
    return { text: MOCK_TEXT, provider: 'mock', modelVersion: 'mock-stt-1', confidence: 0.9 };
  }

  const verbose = config.STT_MODEL === 'whisper-1';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r: any = await client.audio.transcriptions.create({
    file: await toFile(buffer, filename),
    model: config.STT_MODEL,
    language: languageCode.split('-')[0],
    ...(verbose ? { response_format: 'verbose_json' as const } : {}),
  });

  let confidence: number | null = null;
  if (Array.isArray(r.segments) && r.segments.length) {
    const avg = r.segments.reduce((s: number, x: { avg_logprob: number }) => s + x.avg_logprob, 0) / r.segments.length;
    confidence = Math.max(0, Math.min(1, Math.exp(avg)));
  }
  return { text: String(r.text ?? '').trim(), provider: 'openai', modelVersion: config.STT_MODEL, confidence };
}
