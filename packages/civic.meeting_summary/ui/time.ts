// Times on the meeting pages: "1:02:05" labels, and a YouTube link that opens
// the recording at that second.

export function youTubeAtTime(watchUrl: string, seconds: number): string {
  // Preserve the v= param and append t=<n>s (YouTube accepts both ?t=NNs
  // and fragment #t=NNs; ?t=NNs is consistent across watch and livestream
  // URLs).
  try {
    const u = new URL(watchUrl);
    u.searchParams.set("t", `${Math.max(0, Math.floor(seconds))}s`);
    return u.toString();
  } catch {
    return watchUrl;
  }
}

export function formatSeconds(total: number): string {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

