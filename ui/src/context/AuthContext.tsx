import { useState, useEffect, useCallback } from "react";
import type { ReactNode } from "react";
import {
  type AuthUser,
  type AuthRole,
  getMe,
  logoutApi,
  exchangeHandoff,
  takeHandoffFromLocation,
} from "../services/auth";
import { clearToken, getStoredToken, storeToken, tokenStoredElsewhere } from "../services/tokenStore";
import { markHubJustCreated } from "../utils/hubJustCreated";
import { AuthContext } from "./authState";
import { applyAppearance, forgetAppearance } from "../config/appearance";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [role, setRole] = useState<AuthRole>(null);
  const [authorLabel, setAuthorLabel] = useState<string | null>(null);
  const [official, setOfficial] = useState<
    { type: string; title: string } | null
  >(null);
  const [loading, setLoading] = useState(true);

  // Try to restore session from localStorage on mount. A creator arriving
  // from the start page brings a handoff token instead (session 4b): swap it
  // for a session first, then restore as usual.
  useEffect(() => {
    function restore() {
      const stored = getStoredToken();
      if (stored) {
        getMe(stored)
          .then(({ user: u, role: r, author_label, official_type, official_title }) => {
            setUser(u);
            setRole(r ?? null);
            setAuthorLabel(author_label ?? null);
            setOfficial(
              official_type && official_title
                ? { type: official_type, title: official_title }
                : null,
            );
            setToken(stored);
          })
          .catch((err) => {
            const status = (err as { status?: number }).status;
            if (status === 401 || status === 403) {
              clearToken();
            } else {
              setToken(stored);
            }
          })
          .finally(() => setLoading(false));
      } else {
        setLoading(false);
      }
    }

    const handoff = takeHandoffFromLocation();
    const ready = handoff
      ? exchangeHandoff(handoff)
          .then(({ token: t }) => {
            storeToken(t);
            markHubJustCreated();
          })
          .catch(() => undefined) // expired or spent: the page shows signed out
      : Promise.resolve();
    void ready.then(restore);
  }, []);

  // The signed-in person's look follows their account (design pass, decision
  // 9): mirrored into this browser so the next first paint is right.
  useEffect(() => {
    if (user) applyAppearance(user.appearance ?? "light");
  }, [user]);

  // Global 401 handler: the API client dispatches "civic:auth-expired" when a
  // request returns 401 (dead/expired session). Drop to logged-out state so
  // the user is prompted to sign in again instead of every action failing
  // silently with a stale token.
  useEffect(() => {
    const onExpired = () => {
      clearToken();
      setToken(null);
      setUser(null);
      setRole(null);
      setAuthorLabel(null);
      setOfficial(null);
    };
    window.addEventListener("civic:auth-expired", onExpired);
    return () => window.removeEventListener("civic:auth-expired", onExpired);
  }, []);

  // Signed in in another tab (the email's "Sign in" link opens one): this tab
  // signs in too, so a sign-in box still open here closes by itself and the
  // vote, comment or draft waiting behind it goes on, on the page the person
  // was on (Adam, 2026-12-15). Only while this tab is signed out: another
  // tab's sign-in never swaps the account in use here.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      const stored = tokenStoredElsewhere(e);
      if (!stored || user) return;
      getMe(stored)
        .then(({ user: u, role: r, author_label, official_type, official_title }) => {
          if (getStoredToken() !== stored) return;
          setRole(r ?? null);
          setAuthorLabel(author_label ?? null);
          setOfficial(official_type && official_title ? { type: official_type, title: official_title } : null);
          setToken(stored);
          setUser(u);
        })
        .catch(() => undefined); // this tab stays signed out; the next load reads the token
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [user]);

  const login = useCallback(
    (
      newToken: string,
      newUser: AuthUser,
      newRole: AuthRole = null,
      newAuthorLabel: string | null = null,
      newOfficial: { type: string; title: string } | null = null,
    ) => {
      storeToken(newToken);
      setToken(newToken);
      setUser(newUser);
      setRole(newRole);
      setAuthorLabel(newAuthorLabel);
      setOfficial(newOfficial);
    },
    [],
  );

  const updateUser = useCallback((updatedUser: AuthUser) => {
    setUser(updatedUser);
  }, []);

  const logout = useCallback(() => {
    if (token) {
      logoutApi(token).catch(() => {});
    }
    clearToken();
    forgetAppearance();
    setToken(null);
    setUser(null);
    setRole(null);
    setAuthorLabel(null);
    setOfficial(null);
  }, [token]);

  const actorId = user?.id ?? null;
  // Participation requires a real name on file (required-name policy).
  // Accounts that pre-date it fail this check, which routes them into
  // the AuthModal's add-your-name step via useRequireAuth.
  const canParticipate =
    !!user && user.email_verified && user.is_resident && !!user.full_name;
  const isAdmin = role === "admin";
  const canPostAnnouncements = role === "admin" || role === "author";

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        actorId,
        canParticipate,
        role,
        authorLabel,
        official,
        isAdmin,
        canPostAnnouncements,
        login,
        updateUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
