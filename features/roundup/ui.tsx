// The Roundup feature's UI module (ui/src/features.ts): its panel on the
// Plugins page (how often, which day, the opening line, the places it is
// shared to, and Make one now) and a roundup's public page, which shows
// admins the text to paste and the places to tick off.

import { lazy } from "react";
import type { FeatureUi } from "../../ui/src/features";
import { ChoiceField, TextAreaField, TextField } from "../../ui/src/pages/settings/fields";
import RoundupStatus from "./ui/RoundupStatus";

const RoundupPage = lazy(() => import("./ui/RoundupPage"));

const INTERVAL_LABELS: Record<string, string> = {
  weekly: "Weekly",
  fortnightly: "Every two weeks",
  monthly: "Monthly",
};

const DAY_LABELS: Record<string, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

const roundupUi: FeatureUi = {
  feature: "roundup",
  routes: [
    { path: "/roundup", element: <RoundupPage /> },
    { path: "/roundup/:id", element: <RoundupPage /> },
  ],
  settingsPanel: (f) => (
    <>
      <RoundupStatus on={f.value("plugin.roundup.enabled") === "true"} />
      <ChoiceField
        f={f}
        k="plugin.roundup.interval"
        label="How often"
        labels={INTERVAL_LABELS}
        hint="A roundup lists what's closing soon, what's still open, what's new and what was decided since the last one. When there's none of that, there's no roundup."
      />
      <ChoiceField
        f={f}
        k="plugin.roundup.day"
        label="Which day"
        labels={DAY_LABELS}
        emptyLabel="Thursday"
        hint="It's ready from 8 in the morning, hub time, and admins get an email with the text to paste."
      />
      <TextField
        f={f}
        k="plugin.roundup.opening"
        label="Opening line"
        placeholder="Here's what's happening this week on the hub."
        hint={'The first line of the text you paste. Leave it empty and it names your hub: "Here\'s what\'s happening this week on the [hub name]."'}
      />
      <TextAreaField
        f={f}
        k="plugin.roundup.places"
        label="Places you share it"
        placeholder={"Floyd County Community | https://www.facebook.com/groups/...\nFloyd Press newsletter"}
        rows={4}
        hint="One per line: a name, then | and its link. Each roundup lists them so you can tick off where you've shared it. Apps can't post into Facebook groups, so this step is yours."
      />
    </>
  ),
};

export default roundupUi;
