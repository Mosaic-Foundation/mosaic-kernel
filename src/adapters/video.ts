// The `video` adapter (ADR-012): a meeting recording's transcript.
// Hosting: src/hosting/youtube.ts (Supadata, then SearchAPI, then the
// public transcript endpoint). Fake: src/adapters/fakes/video.ts.

export interface TranscriptSegment {
  /** Seconds into the video. */
  start: number;
  text: string;
}

/**
 * `code` on the error `transcript` throws when the video has no captions of
 * its own (as opposed to the service failing): the caller may then ask
 * `generateTranscript`, which costs far more.
 */
export const NO_CAPTIONS = "no_captions";

/** A transcript the service makes from the audio: at once, or a job to collect. */
export type GeneratedTranscript =
  | { status: "done"; segments: TranscriptSegment[]; credits: number }
  | { status: "pending"; jobId: string; credits: number }
  | { status: "failed"; error: string; credits: number };

export interface VideoTranscripts {
  readonly name: string;
  /**
   * The video's own captions (YouTube's, never one the service makes: since
   * 2026-12-18, so a video without captions costs one request, not an
   * audio transcription). Throws when none can be had; with
   * `code: NO_CAPTIONS` when the video has none.
   */
  transcript(videoUrl: string): Promise<TranscriptSegment[]>;
  /**
   * Have the service make a transcript from the audio (Supadata: about 2
   * credits a minute). `credits` is its estimate of the cost. Optional: a host
   * without one never pays for it.
   */
  generateTranscript?(videoUrl: string): Promise<GeneratedTranscript>;
  /** A job `generateTranscript` started: pending, done, or failed (or gone). */
  generatedTranscript?(jobId: string): Promise<GeneratedTranscript>;
}
