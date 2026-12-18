// The `video` adapter's fake (ADR-012): a fixed transcript, or none for a URL
// containing "no-transcript"; a URL containing "no-captions" has no captions
// but can be made into a transcript (at once, or as a job for one containing
// "slow-job").

import { NO_CAPTIONS, type GeneratedTranscript, type TranscriptSegment, type VideoTranscripts } from "../video.js";

const LINES: TranscriptSegment[] = [
  { start: 0, text: "Test transcript: the meeting is called to order." },
  { start: 60, text: "Test transcript: the meeting is adjourned." },
];

export function fakeVideo(): VideoTranscripts & { asked: string[]; generated: string[] } {
  const asked: string[] = [];
  const generated: string[] = [];
  return {
    name: "fake",
    asked,
    generated,
    async transcript(videoUrl: string): Promise<TranscriptSegment[]> {
      asked.push(videoUrl);
      if (videoUrl.includes("no-transcript")) throw new Error("fake video: no transcript for this video");
      if (videoUrl.includes("no-captions")) {
        throw Object.assign(new Error("fake video: this video has no captions"), { code: NO_CAPTIONS });
      }
      return LINES;
    },
    async generateTranscript(videoUrl: string): Promise<GeneratedTranscript> {
      generated.push(videoUrl);
      if (videoUrl.includes("slow-job")) return { status: "pending", jobId: "fake-job", credits: 360 };
      return { status: "done", segments: LINES, credits: 360 };
    },
    async generatedTranscript(): Promise<GeneratedTranscript> {
      return { status: "done", segments: LINES, credits: 0 };
    },
  };
}
