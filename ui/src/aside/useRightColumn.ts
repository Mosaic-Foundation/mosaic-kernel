// Whether this page draws the right column now: the Three columns layout, a
// page that has one (asidePages.ts), at 1280px or wider. The same rule
// App.tsx draws it by (outside Admin, where pageHasAside is false). Where it
// isn't drawn, a feature's feed top stands in for its card (Home.tsx).

import { navLayout } from "../config/navigation";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { pageHasAside, THREE_COLUMN_QUERY } from "./asidePages";

export function useRightColumn(pathname: string): boolean {
  const wide = useMediaQuery(THREE_COLUMN_QUERY);
  return navLayout() === "three_columns" && pageHasAside(pathname) && wide;
}
