// Follow / Following on an item's share row (2026-12-24). You already follow
// what you made, supported or commented on; this is for following something
// you haven't taken part in yet, or for stopping. What's new on the things you
// follow comes in your digest under "Things you follow". Signed-in only.

import { useEffect, useState } from "react";
import { getFollow, setFollow } from "../services/api";
import { useAuth } from "../context/authState";

export default function FollowButton({ processId }: { processId: string }) {
  const { actorId } = useAuth();
  const [following, setFollowing] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!actorId) return;
    let live = true;
    getFollow(processId)
      .then((s) => live && setFollowing(s.following))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [actorId, processId]);

  if (!actorId || following === null) return null;

  async function toggle() {
    const next = !following;
    setBusy(true);
    setFollowing(next);
    try {
      await setFollow(processId, next);
    } catch {
      setFollowing(!next);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      className={`follow-btn${following ? " is-following" : ""}`}
      onClick={toggle}
      disabled={busy}
      aria-pressed={following}
      title={following ? "You'll see what's new on this in your digest. Click to stop." : "See what's new on this in your digest"}
    >
      {following ? "Following" : "Follow"}
    </button>
  );
}
