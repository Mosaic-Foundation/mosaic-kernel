// The end-date line under every process page's header (Adam, 2026-12-01):
// "Ends January 9, 2027 at 2:41 PM", in the hub's time zone. Drawn by the
// kernel for any type that declares a deadline (votes, proposals,
// conversations today, and any type added later), from GET
// /process/:id/ends, so no package draws or words its own. Nothing while
// it loads, on a failed read, or for a type without a deadline.

import { useEffect } from "react";
import { useHub } from "../config/hub";
import { useApi } from "../hooks/useApi";
import { getProcessEnds } from "../services/api";
import { onWrite } from "../services/http";
import { endsLine } from "./processEnds";
import "./ProcessEnds.css";

/** How long after a write (Close early, say) to read the line again. */
const REREAD_AFTER_WRITE_MS = 1500;

export default function ProcessEnds({ processId }: { processId: string }) {
  const hub = useHub();
  const { data, reload } = useApi(`process/${processId}/ends`, (signal) => getProcessEnds(processId, signal), {
    refreshOnVisible: true,
  });
  // An admin's Close early on this page changes the line: read it again
  // once the write has landed.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onWrite(() => {
      clearTimeout(timer);
      timer = setTimeout(reload, REREAD_AFTER_WRITE_MS);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [reload]);

  const line = endsLine(data, hub.timeZone);
  if (!line || !data?.at) return null;
  return (
    <p className={`process-ends process-ends--${data.state}`} data-testid="process-ends">
      <svg className="process-ends-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <rect x="3.5" y="5" width="17" height="15.5" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M3.5 10h17M8 3v4M16 3v4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      <time dateTime={data.at}>{line}</time>
    </p>
  );
}
