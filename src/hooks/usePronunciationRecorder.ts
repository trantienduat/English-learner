import { useCallback, useEffect, useRef, useState } from 'react';
import {
  evaluatePronunciationLocally,
  getRemainingDeepChecks,
  isAudioLikelySilent,
  isMicrophoneRecordingSupported,
  isServerPronInCooldown,
  lookupClientPatternCache,
  pickRecorderMimeType,
  scorePronunciationAudio,
  type PronunciationScoreResult,
} from '../lib/pronunciation';
import { stopSpeech } from '../lib/speech';
import { trackTelemetry } from '../lib/telemetry';

export type RecorderStatus = 'idle' | 'recording' | 'scoring';

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: {
      isFinal?: boolean;
      [index: number]: { transcript: string; confidence?: number };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  return typeof ctor === 'function'
    ? (ctor as new () => SpeechRecognitionLike)
    : null;
}

interface UsePronunciationRecorderOptions {
  targetText: string;
  maxDurationMs?: number;
  onScored?: (result: PronunciationScoreResult) => void;
}

export function usePronunciationRecorder({
  targetText,
  maxDurationMs = 10000,
  onScored,
}: UsePronunciationRecorderOptions) {
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [result, setResult] = useState<PronunciationScoreResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(
    Math.round(maxDurationMs / 1000)
  );

  const recorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const browserTranscriptRef = useRef('');
  const browserConfidenceRef = useRef(0.88);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const autoStopRef = useRef<number | null>(null);
  const countdownRef = useRef<number | null>(null);
  const playbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const recordingUrlRef = useRef<string | null>(null);
  const targetRef = useRef(targetText);
  targetRef.current = targetText;
  const onScoredRef = useRef(onScored);
  onScoredRef.current = onScored;

  const clearTimers = useCallback(() => {
    if (autoStopRef.current !== null) {
      window.clearTimeout(autoStopRef.current);
      autoStopRef.current = null;
    }
    if (countdownRef.current !== null) {
      window.clearInterval(countdownRef.current);
      countdownRef.current = null;
    }
  }, []);

  const stopBrowserRecognition = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
  }, []);

  const releaseStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const revokeRecordingUrl = useCallback(() => {
    if (recordingUrlRef.current) {
      URL.revokeObjectURL(recordingUrlRef.current);
      recordingUrlRef.current = null;
    }
    setRecordingUrl(null);
  }, []);

  const reset = useCallback(() => {
    clearTimers();
    stopBrowserRecognition();
    browserTranscriptRef.current = '';
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    recorderRef.current = null;
    releaseStream();
    revokeRecordingUrl();
    setStatus('idle');
    setResult(null);
    setError(null);
    setSecondsLeft(Math.round(maxDurationMs / 1000));
  }, [
    clearTimers,
    stopBrowserRecognition,
    releaseStream,
    revokeRecordingUrl,
    maxDurationMs,
  ]);

  useEffect(() => {
    return () => {
      clearTimers();
      stopBrowserRecognition();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.onstop = null;
          recorderRef.current.stop();
        } catch {
          // Ignore unmount stop errors
        }
      }
      releaseStream();
      if (recordingUrlRef.current) {
        URL.revokeObjectURL(recordingUrlRef.current);
      }
      if (playbackAudioRef.current) {
        playbackAudioRef.current.pause();
      }
    };
  }, [clearTimers, stopBrowserRecognition, releaseStream]);

  const stopRecording = useCallback(() => {
    clearTimers();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
    }
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      try {
        recorderRef.current.stop();
      } catch {
        releaseStream();
        setStatus('idle');
      }
    }
  }, [clearTimers, releaseStream]);

  const startRecording = useCallback(async () => {
    if (status === 'recording') {
      stopRecording();
      return;
    }
    if (status === 'scoring') return;

    if (!isMicrophoneRecordingSupported()) {
      setError(
        'Trình duyệt này chưa hỗ trợ ghi âm micro. Bạn hãy thử mở bằng Chrome, Edge hoặc Safari nhé.'
      );
      return;
    }

    stopSpeech();
    setError(null);
    setResult(null);
    revokeRecordingUrl();
    browserTranscriptRef.current = '';
    browserConfidenceRef.current = 0.88;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = pickRecorderMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorderRef.current = recorder;

      // Run zero-cost browser SpeechRecognition in parallel for Smart Routing
      const RecCtor = getSpeechRecognitionCtor();
      if (RecCtor) {
        try {
          const rec = new RecCtor();
          rec.lang = 'en-US';
          rec.continuous = true;
          rec.interimResults = true;
          rec.maxAlternatives = 1;
          rec.onresult = (event) => {
            const parts: string[] = [];
            let confSum = 0;
            let confCount = 0;
            for (let i = 0; i < event.results.length; i++) {
              const alt = event.results[i]?.[0];
              if (alt?.transcript) {
                parts.push(alt.transcript.trim());
                if (typeof alt.confidence === 'number' && alt.confidence > 0) {
                  confSum += alt.confidence;
                  confCount += 1;
                }
              }
            }
            const combined = parts.join(' ').trim();
            if (combined) {
              browserTranscriptRef.current = combined;
              if (confCount > 0) {
                browserConfidenceRef.current = confSum / confCount;
              }
            }
          };
          rec.onerror = () => {
            // Silent fallback to server/local audio path
          };
          recognitionRef.current = rec;
          rec.start();
        } catch {
          recognitionRef.current = null;
        }
      }

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        clearTimers();
        releaseStream();
        // Give SpeechRecognition a tiny window to flush final words
        await new Promise((r) => window.setTimeout(r, 120));
        stopBrowserRecognition();

        const blobType = recorder.mimeType || mimeType || 'audio/webm';
        const audioBlob = new Blob(chunksRef.current, { type: blobType });
        chunksRef.current = [];

        if (audioBlob.size < 400) {
          setStatus('idle');
          setError('Bản ghi âm quá ngắn. Bạn hãy bấm micro và đọc to rõ nhé!');
          return;
        }

        const localUrl = URL.createObjectURL(audioBlob);
        recordingUrlRef.current = localUrl;
        setRecordingUrl(localUrl);
        setStatus('scoring');

        const target = targetRef.current;
        const transcript = browserTranscriptRef.current.trim();
        const confidence = browserConfidenceRef.current;

        try {
          // 1. Zero-cost silence filter (avoid sending silent clips to server)
          if (!transcript) {
            const silent = await isAudioLikelySilent(audioBlob);
            if (silent) {
              const silentRes = evaluatePronunciationLocally(target, '', 0);
              trackTelemetry('pronunciation_local');
              setResult(silentRes);
              onScoredRef.current?.(silentRes);
              return;
            }
          }

          // 2. Smart Routing when browser captured a transcript
          if (transcript) {
            // 2a. Client error-pattern cache hit (0ms, 0 API)
            const cachedHit = lookupClientPatternCache(target, transcript);
            if (cachedHit) {
              trackTelemetry('pronunciation_client_cache');
              setResult(cachedHit);
              onScoredRef.current?.(cachedHit);
              return;
            }

            // 2b. Zero-cost local phonetic evaluation
            const localEval = evaluatePronunciationLocally(
              target,
              transcript,
              confidence
            );

            // Already clear & accurate (>=90) OR quota/cooldown active -> return instant 0-cost result!
            if (
              localEval.score >= 90 ||
              getRemainingDeepChecks() <= 0 ||
              isServerPronInCooldown()
            ) {
              trackTelemetry('pronunciation_local');
              setResult(localEval);
              onScoredRef.current?.(localEval);
              return;
            }

            // Ambiguous reading (<90) with quota available -> server checks shared pattern cache first, else deep-scores
            try {
              const deepRes = await scorePronunciationAudio(
                audioBlob,
                target,
                transcript
              );
              setResult(deepRes);
              onScoredRef.current?.(deepRes);
              return;
            } catch {
              // Seamless fallback to local phonetic result on quota/network error
              trackTelemetry('pronunciation_local');
              setResult(localEval);
              onScoredRef.current?.(localEval);
              return;
            }
          }

          // 3. No browser transcript (e.g. Firefox or noisy environment) -> use server deep check if available
          if (getRemainingDeepChecks() > 0 && !isServerPronInCooldown()) {
            const deepRes = await scorePronunciationAudio(audioBlob, target);
            setResult(deepRes);
            onScoredRef.current?.(deepRes);
            return;
          }

          setError(
            'Chấm AI sâu đang tạm nghỉ vì hết hạn mức. Bạn vẫn bấm "Nghe lại giọng bạn" để tự so sánh hoặc mở bằng Chrome/Edge để chấm nhanh 0đ không giới hạn nhé.'
          );
        } catch (err) {
          const msg =
            err instanceof Error && err.message === 'QUOTA_EXCEEDED'
              ? 'Đã chạm giới hạn chấm sâu hôm nay. Hãy mở bằng Chrome/Edge để tiếp tục chấm nhanh miễn phí nhé.'
              : err instanceof Error
              ? err.message
              : 'Không thể chấm điểm phát âm lúc này.';
          setError(msg);
        } finally {
          setStatus('idle');
        }
      };

      const totalSeconds = Math.max(3, Math.round(maxDurationMs / 1000));
      setSecondsLeft(totalSeconds);
      setStatus('recording');
      recorder.start();

      let remaining = totalSeconds;
      countdownRef.current = window.setInterval(() => {
        remaining -= 1;
        setSecondsLeft(Math.max(0, remaining));
      }, 1000);

      autoStopRef.current = window.setTimeout(() => {
        if (recorder.state === 'recording') {
          recorder.stop();
        }
      }, maxDurationMs);
    } catch {
      stopBrowserRecognition();
      releaseStream();
      setStatus('idle');
      setError(
        'Không thể truy cập micro. Hãy cấp quyền Micro cho trình duyệt rồi thử lại nhé.'
      );
    }
  }, [
    status,
    stopRecording,
    stopBrowserRecognition,
    revokeRecordingUrl,
    clearTimers,
    releaseStream,
    maxDurationMs,
  ]);

  const playOwnRecording = useCallback(() => {
    if (!recordingUrlRef.current) return;
    stopSpeech();
    if (!playbackAudioRef.current) {
      playbackAudioRef.current = new Audio();
    }
    playbackAudioRef.current.pause();
    playbackAudioRef.current.src = recordingUrlRef.current;
    playbackAudioRef.current.currentTime = 0;
    playbackAudioRef.current.play().catch(() => {
      // Ignore playback errors
    });
  }, []);

  return {
    status,
    result,
    error,
    recordingUrl,
    secondsLeft,
    startRecording,
    stopRecording,
    playOwnRecording,
    reset,
  };
}
