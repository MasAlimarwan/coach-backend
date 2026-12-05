// Metrik objektif yang dihitung langsung dari teks (tidak bergantung pada AI).

const FILLERS = [
  'eee', 'eh', 'em', 'emm', 'ehm', 'hmm', 'anu', 'kayak', 'kayaknya',
  'gitu', 'apa namanya', 'pokoknya', 'jadi', 'sort of', 'you know',
];

export interface TextMetrics {
  word_count: number;
  filler_count: number;
  wpm?: number;
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[.,!?;:"()]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function computeMetrics(text: string, durationSeconds?: number | null): TextMetrics {
  const norm = normalize(text);
  const words = norm ? norm.split(' ') : [];
  let filler = 0;
  const padded = ` ${norm} `;
  for (const f of FILLERS) {
    const m = padded.match(new RegExp(` ${f} `, 'g')); // pola spasi-spasi agar tidak tumpang tindih
    filler += m ? m.length : 0;
  }
  const out: TextMetrics = { word_count: words.length, filler_count: filler };
  if (durationSeconds && durationSeconds > 0) {
    out.wpm = Math.round((words.length / durationSeconds) * 60);
  }
  return out;
}
