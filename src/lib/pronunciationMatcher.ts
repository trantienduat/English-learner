export interface WordPronunciationFeedback {
  word: string;
  status: 'correct' | 'close' | 'missed';
  noteVi?: string;
}

export interface SpokenTokenWithConfidence {
  token: string;
  probability?: number;
}

export interface EvaluationOptions {
  words?: SpokenTokenWithConfidence[];
  defaultProbability?: number;
  noSpeechProb?: number;
  avgLogprob?: number;
}

export interface MatchedEvaluationResult {
  score: number;
  transcript: string;
  feedbackVi: string;
  words: WordPronunciationFeedback[];
}

const NUMBER_WORDS: Readonly<Record<string, string>> = {
  '0': 'zero',
  '1': 'one',
  '2': 'two',
  '3': 'three',
  '4': 'four',
  '5': 'five',
  '6': 'six',
  '7': 'seven',
  '8': 'eight',
  '9': 'nine',
  '10': 'ten',
  '11': 'eleven',
  '12': 'twelve',
  '13': 'thirteen',
  '14': 'fourteen',
  '15': 'fifteen',
  '16': 'sixteen',
  '17': 'seventeen',
  '18': 'eighteen',
  '19': 'nineteen',
  '20': 'twenty',
  '30': 'thirty',
  '40': 'forty',
  '50': 'fifty',
  '60': 'sixty',
  '70': 'seventy',
  '80': 'eighty',
  '90': 'ninety',
  '100': 'hundred',
};

const HOMOPHONE_GROUPS: readonly (readonly string[])[] = [
  ['to', 'too', 'two'],
  ['for', 'four'],
  ['one', 'won'],
  ['i', 'eye'],
  ['you', 'u'],
  ['are', 'r'],
  ['be', 'bee'],
  ['see', 'sea', 'c'],
  ['here', 'hear'],
  ['there', 'their', 'theyre'],
  ['where', 'wear'],
  ['write', 'right'],
  ['know', 'no'],
  ['knew', 'new'],
  ['buy', 'by', 'bye'],
  ['hour', 'our'],
  ['son', 'sun'],
  ['meat', 'meet'],
  ['week', 'weak'],
  ['would', 'wood'],
];

const HOMOPHONE_MAP = new Map<string, number>();
HOMOPHONE_GROUPS.forEach((group, groupId) => {
  for (const w of group) {
    HOMOPHONE_MAP.set(w, groupId);
  }
});

const FILLER_STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'to',
  'of',
  'in',
  'on',
  'at',
  'is',
  'am',
  'it',
  'or',
  'so',
  'uh',
  'um',
  'oh',
  'ah',
]);

const ONSET_COMPATIBLE_GROUPS: readonly ReadonlySet<string>[] = [
  new Set(['T', 't', 's', 'd', 'z']), // th/t/d/s/z
  new Set(['S', 's', 'C']),           // sh/s/ch
  new Set(['r', 'l']),                // r/l
  new Set(['v', 'w', 'b', 'f']),      // v/w/b/f
  new Set(['p', 'b']),                // p/b
  new Set(['k', 'c', 'g']),           // k/c/g
];

export function stripNoiseTags(text: string): string {
  return text
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanWordToken(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9']/g, '');
}

export function expandToNormalizedParts(raw: string): string[] {
  const spaced = raw
    .replace(/(\d+)[.:/-](\d+)/g, '$1 $2')
    .replace(/[.,!?;:"“”‘’()[\]{}]+/g, ' ')
    .replace(/-/g, ' ');
  const parts = spaced
    .toLowerCase()
    .split(/\s+/)
    .map((p) => p.replace(/[^a-z0-9']/g, ''))
    .filter(Boolean);

  const out: string[] = [];
  for (const p of parts) {
    const mapped = NUMBER_WORDS[p];
    if (mapped) {
      out.push(mapped);
    } else if (/^\d{2}$/.test(p) && p[0] !== '0' && p[0] !== '1' && p[1] !== '0') {
      const tens = NUMBER_WORDS[`${p[0]}0`];
      const ones = NUMBER_WORDS[p[1]];
      if (tens && ones) {
        out.push(tens, ones);
      } else {
        out.push(p);
      }
    } else {
      out.push(p);
    }
  }
  return out;
}

export function areHomophones(a: string, b: string): boolean {
  const ga = HOMOPHONE_MAP.get(a);
  const gb = HOMOPHONE_MAP.get(b);
  return ga !== undefined && ga === gb;
}

function normalizedOnset(word: string): string {
  if (word.startsWith('ph')) return 'f';
  if (word.startsWith('kn')) return 'n';
  if (word.startsWith('wr')) return 'r';
  if (word.startsWith('wh')) return 'w';
  if (word.startsWith('qu')) return 'k';
  if (word.startsWith('ch')) return 'C';
  if (word.startsWith('sh')) return 'S';
  if (word.startsWith('th')) return 'T';
  return word[0] || '';
}

function hasCompatibleInitialSound(t: string, s: string): boolean {
  const onT = normalizedOnset(t);
  const onS = normalizedOnset(s);
  if (!onT || !onS) return false;
  if (onT === onS) return true;
  for (const grp of ONSET_COMPATIBLE_GROUPS) {
    if (grp.has(onT) && grp.has(onS)) return true;
  }
  return false;
}

export function phoneticSkeleton(word: string): string {
  return cleanWordToken(word)
    .replace(/oul/g, 'u')
    .replace(/oo/g, 'u')
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/th/g, 't')
    .replace(/sh/g, 's')
    .replace(/z/g, 's')
    .replace(/([a-z])\1+/g, '$1');
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export function buildWordTipVi(word: string): string {
  const clean = cleanWordToken(word);
  if (clean.includes('th')) {
    return 'Đặt nhẹ đầu lưỡi giữa hai răng khi đọc âm "th".';
  }
  if (clean.endsWith('ed')) {
    return 'Bật rõ đuôi "-ed" (/t/, /d/ hoặc /ɪd/) ở cuối động từ.';
  }
  if (clean.includes('sh') || clean.includes('ch')) {
    return 'Chu môi nhẹ và đẩy hơi rõ cho âm "sh" / "ch".';
  }
  if (/^[rl]/.test(clean)) {
    return `Chú ý phân biệt rõ âm đầu "${clean[0]}" khi phát âm.`;
  }
  if (/[stdkpgmnvz]$/.test(clean)) {
    return `Bật rõ âm cuối "${clean.slice(-1)}" ở cuối từ.`;
  }
  if (/(ee|ea|oo)/.test(clean)) {
    return 'Kéo dài rõ nguyên âm chính trong từ này.';
  }
  return 'Nghe chậm lại mẫu rồi đọc rõ từng âm tiết.';
}

type MatchResult = { kind: 'exact' | 'close' | 'none'; sim: number };

export function classifyWordMatch(targetPart: string, spokenPart: string): MatchResult {
  const t = targetPart;
  const s = spokenPart;
  if (!t || !s) return { kind: 'none', sim: 0 };

  if (t === s || areHomophones(t, s)) {
    return { kind: 'exact', sim: 1.0 };
  }

  // Never fuzzy-match filler stopwords against non-identical words
  if (FILLER_STOPWORDS.has(t) || FILLER_STOPWORDS.has(s)) {
    return { kind: 'none', sim: 0 };
  }

  if (t.length <= 2 || s.length <= 2) {
    return { kind: 'none', sim: 0 };
  }

  if (!hasCompatibleInitialSound(t, s)) {
    return { kind: 'none', sim: 0 };
  }

  // Stem / dropped final consonant (e.g. "visited" -> "visit", "iced" -> "ice")
  if (
    (t.startsWith(s) && t.length - s.length <= 2 && s.length >= 3) ||
    (s.startsWith(t) && s.length - t.length <= 2 && t.length >= 3)
  ) {
    return { kind: 'close', sim: 0.60 };
  }

  // Exact phonetic skeleton match for >= 3-char words (e.g. "three" -> "tree")
  const tPhon = phoneticSkeleton(t);
  const sPhon = phoneticSkeleton(s);
  if (tPhon.length >= 2 && tPhon === sPhon) {
    return { kind: 'close', sim: 0.62 };
  }

  const maxLen = Math.max(t.length, s.length);
  const dist = levenshtein(t, s);
  const charSim = 1 - dist / maxLen;

  if (maxLen === 4 && t.length >= 4 && s.length >= 4 && charSim >= 0.75) {
    return { kind: 'close', sim: 0.55 };
  }
  if (maxLen >= 5 && charSim >= 0.74) {
    return { kind: 'close', sim: 0.58 };
  }

  return { kind: 'none', sim: 0 };
}

function normalizeSpokenTokens(
  cleanedTranscript: string,
  options?: EvaluationOptions
): SpokenTokenWithConfidence[] {
  const defaultProb =
    typeof options?.defaultProbability === 'number' &&
    Number.isFinite(options.defaultProbability) &&
    options.defaultProbability > 0
      ? Math.min(1, Math.max(0.05, options.defaultProbability))
      : 0.9;

  if (options?.words && options.words.length > 0) {
    const out: SpokenTokenWithConfidence[] = [];
    for (const w of options.words) {
      const prob =
        typeof w.probability === 'number' && Number.isFinite(w.probability)
          ? Math.min(1, Math.max(0, w.probability))
          : defaultProb;
      for (const part of expandToNormalizedParts(w.token)) {
        out.push({ token: part, probability: prob });
      }
    }
    if (out.length > 0) return out;
  }

  return expandToNormalizedParts(cleanedTranscript).map((token) => ({
    token,
    probability: defaultProb,
  }));
}

interface AlignedPartResult {
  displayIdx: number;
  status: 'correct' | 'close' | 'missed';
  weight: number;
}

/**
 * Shared monotonic sequence-aligned + acoustically weighted pronunciation scorer.
 * Consumes each spoken token at most once, rejects unrelated words, downgrades
 * low-probability Whisper tokens, and penalizes extra/inserted words.
 */
export function evaluatePronunciationStrict(
  targetText: string,
  spokenTranscript: string,
  options?: EvaluationOptions
): MatchedEvaluationResult {
  const displayTokens = targetText.trim().split(/\s+/).filter(Boolean);
  const cleanedTranscript = stripNoiseTags(spokenTranscript);

  // Reject likely Whisper silence/noise hallucinations
  const noSpeech = options?.noSpeechProb ?? 0;
  const avgLogprob = options?.avgLogprob ?? 0;
  if (noSpeech > 0.80 || (noSpeech > 0.65 && avgLogprob < -0.80)) {
    return {
      score: 0,
      transcript: '',
      feedbackVi:
        'Chưa nghe rõ giọng đọc (lẫn tạp âm nền). Bạn hãy để micro gần hơn và đọc to rõ nhé.',
      words: displayTokens.map((w) => ({ word: w, status: 'missed' })),
    };
  }

  const spokenTokens = normalizeSpokenTokens(cleanedTranscript, options);
  if (spokenTokens.length === 0) {
    return {
      score: 0,
      transcript: '',
      feedbackVi:
        'Chưa nghe rõ giọng đọc. Bạn hãy để micro gần hơn và đọc to rõ nhé.',
      words: displayTokens.map((w) => ({ word: w, status: 'missed' })),
    };
  }

  // Expand target display tokens into atomic normalized parts
  const targetParts: Array<{ part: string; displayIdx: number }> = [];
  displayTokens.forEach((raw, displayIdx) => {
    for (const part of expandToNormalizedParts(raw)) {
      targetParts.push({ part, displayIdx });
    }
  });

  if (targetParts.length === 0) {
    return {
      score: 100,
      transcript: cleanedTranscript,
      feedbackVi: 'Phát âm rõ ràng!',
      words: displayTokens.map((w) => ({ word: w, status: 'correct' })),
    };
  }

  const M = targetParts.length;
  const N = spokenTokens.length;

  // Monotonic 1-to-1 dynamic programming alignment (maximum total acoustic weight)
  const pairWeight: number[][] = Array.from({ length: M }, () =>
    new Array<number>(N).fill(0)
  );
  const pairStatus: Array<Array<'correct' | 'close' | 'missed'>> = Array.from(
    { length: M },
    () => new Array<'correct' | 'close' | 'missed'>(N).fill('missed')
  );

  for (let i = 0; i < M; i++) {
    for (let j = 0; j < N; j++) {
      const m = classifyWordMatch(targetParts[i].part, spokenTokens[j].token);
      if (m.kind === 'none') continue;
      const prob = spokenTokens[j].probability ?? 0.9;
      if (prob < 0.20) {
        pairWeight[i][j] = 0;
        pairStatus[i][j] = 'missed';
        continue;
      }
      if (m.kind === 'exact') {
        if (prob >= 0.55) {
          pairStatus[i][j] = 'correct';
          pairWeight[i][j] = 0.84 + 0.16 * Math.min(1, (prob - 0.55) / 0.35);
        } else {
          pairStatus[i][j] = 'close';
          pairWeight[i][j] = 0.45 + 0.18 * ((prob - 0.20) / 0.35);
        }
      } else {
        pairStatus[i][j] = 'close';
        pairWeight[i][j] = m.sim * (0.75 + 0.25 * Math.min(1, prob));
      }
    }
  }

  // dp[i][j] = best weight aligning targetParts[0..i-1] with spokenTokens[0..j-1]
  const dp: number[][] = Array.from({ length: M + 1 }, () =>
    new Array<number>(N + 1).fill(0)
  );
  // backtrack: 0 = skip target, 1 = skip spoken, 2 = match (i-1, j-1)
  const bt: Uint8Array[] = Array.from(
    { length: M + 1 },
    () => new Uint8Array(N + 1)
  );

  for (let i = 1; i <= M; i++) {
    for (let j = 1; j <= N; j++) {
      let best = dp[i - 1][j];
      let dir = 0;

      if (dp[i][j - 1] > best) {
        best = dp[i][j - 1];
        dir = 1;
      }

      const w = pairWeight[i - 1][j - 1];
      if (w > 0 && dp[i - 1][j - 1] + w > best) {
        best = dp[i - 1][j - 1] + w;
        dir = 2;
      }

      dp[i][j] = best;
      bt[i][j] = dir;
    }
  }

  const partResults: AlignedPartResult[] = targetParts.map((tp) => ({
    displayIdx: tp.displayIdx,
    status: 'missed',
    weight: 0,
  }));

  let ci = M;
  let cj = N;
  let matchedSpokenCount = 0;
  while (ci > 0 && cj > 0) {
    const dir = bt[ci][cj];
    if (dir === 2) {
      partResults[ci - 1] = {
        displayIdx: targetParts[ci - 1].displayIdx,
        status: pairStatus[ci - 1][cj - 1],
        weight: pairWeight[ci - 1][cj - 1],
      };
      matchedSpokenCount += 1;
      ci -= 1;
      cj -= 1;
    } else if (dir === 0) {
      ci -= 1;
    } else {
      cj -= 1;
    }
  }

  // Aggregate atomic part results back to display tokens
  const words: WordPronunciationFeedback[] = displayTokens.map(
    (raw, displayIdx) => {
      const associated = partResults.filter((p) => p.displayIdx === displayIdx);
      if (associated.length === 0) {
        return { word: raw, status: 'correct' };
      }
      if (associated.every((p) => p.status === 'correct')) {
        return { word: raw, status: 'correct' };
      }
      if (associated.some((p) => p.status === 'correct' || p.status === 'close')) {
        return {
          word: raw,
          status: 'close',
          noteVi: buildWordTipVi(raw),
        };
      }
      return {
        word: raw,
        status: 'missed',
        noteVi: buildWordTipVi(raw),
      };
    }
  );

  const totalWeight = partResults.reduce((acc, p) => acc + p.weight, 0);
  const recallRatio = totalWeight / Math.max(1, M);
  const unmatchedSpoken = Math.max(0, N - matchedSpokenCount);
  const insertionPenalty = unmatchedSpoken > 0 ? unmatchedSpoken / (M + unmatchedSpoken) : 0;
  const score = Math.max(
    0,
    Math.min(100, Math.round(recallRatio * (1 - 0.68 * insertionPenalty) * 100))
  );

  const weakWords = words
    .filter((w) => w.status !== 'correct')
    .map((w) => w.word);

  let feedbackVi = '';
  if (score >= 90) {
    feedbackVi = 'Phát âm rất rõ ràng và tự nhiên! Giữ vững phong độ nhé.';
  } else if (score >= 70) {
    feedbackVi = weakWords.length
      ? `Đọc khá tốt rồi! Chú ý bật rõ hơn từ: ${weakWords.slice(0, 3).join(', ')}.`
      : 'Đọc khá rõ ràng! Nghe mẫu một lần nữa để trôi chảy hơn nhé.';
  } else if (score === 0) {
    feedbackVi =
      'Chưa khớp với câu mẫu. Bạn hãy bấm "Nghe chậm" rồi đọc đúng từng từ nhé.';
  } else {
    feedbackVi = weakWords.length
      ? `Hãy bấm "Nghe chậm" rồi luyện lại các từ: ${weakWords.slice(0, 3).join(', ')}.`
      : 'Chưa khớp lắm với câu mẫu. Bấm "Nghe chậm" rồi đọc theo từng cụm nhé.';
  }

  return {
    score,
    transcript: cleanedTranscript,
    feedbackVi,
    words,
  };
}
