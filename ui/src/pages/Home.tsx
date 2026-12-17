import { useState } from "react";
import { useLocation } from "react-router-dom";
import HubInfo from "../components/HubInfo";
import WelcomeBanner from "../components/WelcomeBanner";
import AdminSetupCard from "../components/AdminSetupCard";
import { useAuth } from "../context/authState";
import HomeShareRow from "../components/HomeShareRow";
import ProcessPicker from "../components/ProcessPicker";
import AuthModal from "../components/AuthModal";
import { useRequireAuth } from "../hooks/useRequireAuth";
import Feed from "../components/Feed";
import FeedFilter from "../components/FeedFilter";
import { useHub } from "../config/hub";
import { feedFilterRequest, surfaceOfKey, useFeedFilter } from "../components/feedFilterState";
import { feedFilters } from "../processes";
import { featureFeedTops } from "../features";
import { useRightColumn } from "../aside/useRightColumn";

export default function Home() {
  // CTA-gate (design decision 2026-08-28): the create buttons are
  // visible to everyone, but clicking one runs the sign-up gate first —
  // the picker opens only for signed-in residents. Direct /…/new URLs
  // keep the softer buffer-then-gate flow for shared links.
  const { requireAuth, showAuthModal, closeAuthModal, handleAuthComplete } =
    useRequireAuth();
  const { active, setActive } = useFeedFilter();
  const hub = useHub();
  const filter = feedFilterRequest(hub, active);
  const [showPicker, setShowPicker] = useState(false);
  const { isAdmin } = useAuth();
  // Where the right column isn't drawn, a feature's card goes above the
  // feed instead (Pinning's Pinned card on a phone; Adam, 2026-12-09).
  const rightColumn = useRightColumn(useLocation().pathname);
  const feedTops = rightColumn ? [] : featureFeedTops(hub.plugins.enabled);
  // What the active pill's type draws above its feed (Meeting summaries' search).
  const FilterTop = active === "all" ? undefined : feedFilters().find((f) => f.surface === surfaceOfKey(active))?.top;

  return (
    <div className="page page-home">
      <div className="home-hero-row">
        {/* The member count (the Members plugin's) and Share this hub sit under the tagline, above
            Raise something on a phone (Adam, 2026-10-14). */}
        <div className="home-hero-main">
          <HubInfo />
          <HomeShareRow />
        </div>
        <button
            type="button"
            className="home-start-btn"
            onClick={() => requireAuth(() => setShowPicker(true))}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M8 3V13M3 8H13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            Raise something
          </button>
      </div>
      {/* An admin's card takes the visitor's place, and stays away once dismissed. */}
      {isAdmin ? <AdminSetupCard /> : <WelcomeBanner />}

      {showAuthModal && (
        <AuthModal onComplete={handleAuthComplete} onDismiss={closeAuthModal} />
      )}
      {showPicker && (
        <ProcessPicker onDismiss={() => setShowPicker(false)} />
      )}

      {feedTops.map(({ feature, Top }) => (
        <Top key={feature} />
      ))}
      <FeedFilter active={active} onChange={setActive} />
      {FilterTop && <FilterTop />}
      <Feed
        surface={filter.surface}
        groups={filter.groups}
        emptyFilteredAction={
          active === "all"
            ? null
            : { label: "Show all activity", onClick: () => setActive("all") }
        }
      />
    </div>
  );
}
