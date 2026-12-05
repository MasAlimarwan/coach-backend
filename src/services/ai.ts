import OpenAI from 'openai';
import { z } from 'zod';
import { config } from '../config';
import type { TextMetrics } from './metrics';

export const PROMPT_VERSION = 'v1';

export interface AnalysisInput {
  transcript: string;
  metrics: TextMetrics;
  exercise: { title: string; instructions: string };
  dimensions: { code: string; name: string }[];
}

export interface AnalysisResult {
  provider: string;
  modelVersion: string;
  promptVersion: string;
  overallScore: number;
  scores: { code: string; score: number; evidence: string }[];
  feedback: { severity: 'STRENGTH' | 'IMPROVEMENT'; message: string }[];
  raw: unknown;
}

const client = config.AI_MODE === 'openai' ? new OpenAI({ apiKey: config.OPENAI_API_KEY }) : null;

const outputSchema = z.object({
  scores: z.array(
    z.object({
      dimension: z.string(),
      score: z.coerce.number(),
      evidence: z.string().optional().default(''),
    }),
  ),
  feedback: z.array(
    z.object({ severity: z.enum(['strength', 'improvement']), message: z.string() }),
  ),
});

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

function buildPrompt(input: AnalysisInput) {
  const dims = input.dimensions.map((d) => `- "${d.code}": ${d.name}`).join('\n');
  const system =
    'Kamu adalah pelatih komunikasi profesional yang objektif dan suportif. ' +
    'Nilai transkrip latihan bicara dalam Bahasa Indonesia. Balas HANYA dengan JSON valid.';
  const user = `Latihan: ${input.exercise.title}
Instruksi latihan: ${input.exercise.instructions}

Metrik objektif: ${JSON.stringify(input.metrics)}
(wpm ideal sekitar 110-150; filler_count tinggi mengurangi kepercayaan diri)

Transkrip:
"""
${input.transcript}
"""

Beri skor 0-100 untuk setiap dimensi berikut:
${dims}

Format JSON yang wajib:
{
  "scores": [{"dimension": "<kode dimensi>", "score": 0-100, "evidence": "kutipan singkat dari transkrip sebagai bukti"}],
  "feedback": [{"severity": "strength" | "improvement", "message": "saran personal, spesifik, 1-2 kalimat"}]
}
Berikan 2-3 feedback "strength" dan 2-3 feedback "improvement".`;
  return { system, user };
}

export async function analyze(input: AnalysisInput): Promise<AnalysisResult> {
  if (!client) return mockAnalysis(input);

  const { system, user } = buildPrompt(input);
  const res = await client.chat.completions.create({
    model: config.ANALYSIS_MODEL,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  });
  const raw = JSON.parse(res.choices[0]?.message?.content ?? '{}');
  const parsed = outputSchema.parse(raw);

  const known = new Set(input.dimensions.map((d) => d.code));
  const scores = parsed.scores
    .filter((s) => known.has(s.dimension))
    .map((s) => ({ code: s.dimension, score: clamp(s.score), evidence: s.evidence }));
  if (!scores.length) throw new Error('Respons AI tidak berisi skor dimensi yang dikenal');

  return {
    provider: 'openai',
    modelVersion: config.ANALYSIS_MODEL,
    promptVersion: PROMPT_VERSION,
    overallScore: clamp(scores.reduce((s, x) => s + x.score, 0) / scores.length),
    scores,
    feedback: parsed.feedback.map((f) => ({
      severity: f.severity === 'strength' ? ('STRENGTH' as const) : ('IMPROVEMENT' as const),
      message: f.message,
    })),
    raw,
  };
}

// Mode demo tanpa API key: skor dihitung sederhana dari metrik.
function mockAnalysis(input: AnalysisInput): AnalysisResult {
  const { word_count, filler_count, wpm } = input.metrics;
  const fillerRate = word_count ? filler_count / word_count : 0;
  const paceScore = wpm ? 100 - Math.abs(wpm - 130) * 0.8 : 70;
  const base: Record<string, number> = {
    clarity: 85 - fillerRate * 150,
    structure: 70 + Math.min(15, word_count / 10),
    pace: paceScore,
    confidence: 90 - fillerRate * 250,
  };
  const scores = input.dimensions.map((d) => ({
    code: d.code,
    score: clamp(base[d.code] ?? 70),
    evidence: input.transcript.slice(0, 80),
  }));
  const feedback: AnalysisResult['feedback'] = [
    { severity: 'STRENGTH', message: 'Pembukaan sopan dan penyampaian poin disusun berurutan.' },
    { severity: 'STRENGTH', message: 'Kesimpulan jelas dan ditutup dengan baik.' },
    { severity: 'IMPROVEMENT', message: `Kurangi kata pengisi (terdeteksi ${filler_count} kali) dengan jeda singkat.` },
    { severity: 'IMPROVEMENT', message: 'Sebutkan data atau contoh konkret untuk memperkuat poin utama.' },
  ];
  return {
    provider: 'mock',
    modelVersion: 'mock-analysis-1',
    promptVersion: PROMPT_VERSION,
    overallScore: clamp(scores.reduce((s, x) => s + x.score, 0) / scores.length),
    scores,
    feedback,
    raw: { mock: true, scores, feedback },
  };
}
