// Share on every type's item page, from the framework (Adam, 2026-12-04:
// share buttons "should apply to all plugins and all future plugins"). Before,
// each page drew its own ShareButton, so a plugin page that didn't (Events,
// Word cloud) had none. The same move as Archive (archiveSlot.tsx).
//
// App wraps every type's detail route (the route its manifest's detailPath
// names) in <ShareSlotProvider>. The framework draws the share row at the top
// of the page unless:
//   - the page draws its own ShareButton (it takes the slot, so there is
//     never a second row), or
//   - the type decides for itself when its page offers sharing
//     (ProcessUi.share === "own"): Votes and Proposals hide it on purpose
//     once voting closes, and the framework must not put it back; or
//   - the page is not shareable: the row asks the hub's GET /share/meta, the
//     same answer a link preview gets, so a draft, a private item or one
//     still waiting for review gets no row.
// A type added later has the row with nothing to opt into.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import ShareButton from "./ShareButton";
import { ShareSlotContext } from "./shareSlotContext";
import { useApi } from "../hooks/useApi";
import { request } from "../services/http";
import { frameworkShares } from "./shareOwners";
import { JUST_PUBLISHED_TEXT, announceShareMoment, arrivedToShare } from "./shareMomentBus";

interface ShareMeta {
  title: string;
}

function HostShareRow({ id }: { id: string }) {
  const { pathname } = useLocation();
  // The page's own address, as the link preview reads it. Not shareable
  // (404) or unreachable: no row.
  const { data } = useApi<ShareMeta>(`share/meta ${pathname}`, () =>
    request<ShareMeta>("GET", `/share/meta?page=${encodeURIComponent(pathname)}`),
  );
  if (!data?.title) return null;
  return (
    <div className="process-share-row process-share-row--host" data-testid="framework-share-row">
      {/* Its own button must not take the slot it fills. */}
      <ShareSlotContext.Provider value={null}>
        <ShareButton title={data.title} processId={id} />
      </ShareSlotContext.Provider>
    </div>
  );
}

/**
 * "It's live, share it" (Adam, 2026-12-10), for every type at once. Two ways
 * in: an admin or official whose submission went live at once lands here with
 * { justPublished } (reviewDestination), and the "now live" email's Share it
 * button opens the page with ?share=1 (civic.review/email.ts). Either way the
 * page's own share row (or the framework's) shows its callout, as after a
 * vote or an endorsement (shareMomentBus.ts). The marker is then dropped, so
 * the link the person shares, and a refresh, are the plain page.
 */
function useJustPublishedMoment(id: string | undefined): void {
  const location = useLocation();
  const navigate = useNavigate();
  const asked = Boolean(id) && arrivedToShare(location.search, location.state);
  useEffect(() => {
    if (!asked || !id) return;
    announceShareMoment(id, JUST_PUBLISHED_TEXT);
    const params = new URLSearchParams(location.search);
    params.delete("share");
    const search = params.toString();
    navigate(
      { pathname: location.pathname, search: search ? `?${search}` : "", hash: location.hash },
      { replace: true, state: null },
    );
    // Once per arrival: the replace above clears what `asked` read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, id]);
}

/** Wraps a type's detail page; draws the share row above it unless the page or type has its own. */
export function ShareSlotProvider({
  type,
  share,
  children,
}: {
  type: string;
  share?: "own";
  children: ReactNode;
}) {
  const { id } = useParams();
  useJustPublishedMoment(id);
  const [claims, setClaims] = useState(0);
  const claim = useCallback(() => {
    setClaims((n) => n + 1);
    return () => setClaims((n) => n - 1);
  }, []);
  const slot = useMemo(() => ({ claim }), [claim]);
  const draws = Boolean(id) && frameworkShares(type, share);
  return (
    <ShareSlotContext.Provider value={slot}>
      {draws && claims === 0 && <HostShareRow key={id} id={id!} />}
      {children}
    </ShareSlotContext.Provider>
  );
}
