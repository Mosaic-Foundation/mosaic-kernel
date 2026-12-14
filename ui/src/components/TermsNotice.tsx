/**
 * The line beside the "I agree" button that records a person's agreement to
 * the three documents. Each link opens the document, which starts with a
 * short plain-language summary ("In short"). New tabs, so a half-finished
 * sign-up is still there when the person comes back.
 *
 * History: a terms checkbox until the sign-in slice (Adam, 2026-10-13), then
 * "By joining you agree to …" beside Join. Since legal 1.6 (2026-12-14) the
 * Terms open "By creating an account and selecting 'I agree'", so the button
 * says I agree and this line says what selecting it does: on joining, that
 * it creates the account too.
 */
export default function TermsNotice({ joining = false }: { joining?: boolean }) {
  const link = (href: string, label: string) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );
  return (
    <p className="auth-terms-notice">
      By selecting “I agree”, you {joining ? "create your account and agree" : "agree"} to the{" "}
      {link("/code-of-conduct", "Code of Conduct")}, {link("/privacy", "Privacy Policy")} and{" "}
      {link("/terms", "Terms")}.
    </p>
  );
}
