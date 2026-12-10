// The Pinning plugin's UI module (ui/src/features.ts): the Pin control on
// every item's page, the Pinned card in the right column (urgent pins listed
// first) and, where that column isn't drawn, at the top of the feed (short,
// foldable; 2026-12-09), the /pinned page, Admin → Pinned, and its panel on the Plugins page (who may pin).
// No line across the top of the pages since Adam, 2026-12-01: urgent means
// listed first on the card, nothing more.

import { lazy } from "react";
import type { FeatureUi } from "../../ui/src/features";
import { ChoiceField } from "../../ui/src/pages/settings/fields";
import PinButton from "./ui/PinButton";
import PinnedCard from "./ui/PinnedCard";
import PinnedFeedCard from "./ui/PinnedFeedCard";
import { WHO_CAN_PIN_KEY } from "./rules";

const AdminPinned = lazy(() => import("./ui/AdminPinned"));
const PinnedPage = lazy(() => import("./ui/PinnedPage"));

const WHO_LABELS: Record<string, string> = {
  admins: "Admins only",
  officials: "Admins and officials",
  members: "Every member",
};

const pinningUi: FeatureUi = {
  feature: "pinning",
  routes: [
    { path: "/pinned", element: <PinnedPage /> },
    { path: "/admin/pinned", element: <AdminPinned />, admin: true },
  ],
  adminTab: { label: "Pinned", path: "/admin/pinned", icon: "pin", group: "community" },
  itemAction: PinButton,
  asideCards: [
    {
      id: "pinned",
      name: "Pinned",
      about: "What was pinned, urgent ones first.",
      order: 20,
      Component: PinnedCard,
    },
  ],
  feedTop: PinnedFeedCard,
  settingsPanel: (f) => (
    <ChoiceField
      f={f}
      k={WHO_CAN_PIN_KEY}
      label="Who can pin"
      labels={WHO_LABELS}
      hint="Whoever may pin may also mark a pin urgent, which lists it first on the Pinned card. Admin → Pinned lists everything pinned."
    />
  ),
};

export default pinningUi;
