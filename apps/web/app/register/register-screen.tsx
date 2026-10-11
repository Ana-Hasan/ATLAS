"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CURRENT_CONSENT_VERSION } from "@atlas/shared";
import { atlasApi, AtlasApiError, isRegistrationRequired, type AtlasUser, type TokenGetter } from "../../lib/atlas-api";

type RegisterScreenProps = {
  getToken: TokenGetter;
  displayName: string;
  onRegistered?: () => void;
  onAlreadyRegistered?: () => void;
};

export function RegisterScreen({ getToken, displayName, onRegistered, onAlreadyRegistered }: RegisterScreenProps) {
  const [status, setStatus] = useState<"checking" | "ready" | "submitting" | "error">("checking");
  const [role, setRole] = useState<"BUYER" | "SELLER">("BUYER");
  const [accepted, setAccepted] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    void atlasApi<AtlasUser>("/me", getToken).then(() => {
      if (active) onAlreadyRegistered?.();
    }).catch((error: unknown) => {
      if (!active) return;
      if (isRegistrationRequired(error)) setStatus("ready");
      else {
        setStatus("error");
        setMessage(error instanceof Error ? error.message : "Could not check your Atlas profile.");
      }
    });
    return () => { active = false; };
  }, [getToken, onAlreadyRegistered]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accepted || status === "submitting") return;
    setStatus("submitting");
    setMessage("");
    try {
      await atlasApi<AtlasUser>("/auth/register", getToken, {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({
          display_name: displayName.trim() || "Atlas user",
          role,
          consent_version: CURRENT_CONSENT_VERSION,
        }),
      });
      onRegistered?.();
    } catch (error) {
      setStatus("ready");
      setMessage(error instanceof AtlasApiError ? error.message : "Registration could not be completed.");
    }
  }

  if (status === "checking") return <section className="auth-panel" aria-live="polite"><p>Checking your Atlas profile…</p></section>;
  if (status === "error") return <section className="auth-panel" role="alert"><h1>We couldn’t connect</h1><p>{message}</p></section>;

  return (
    <section className="auth-panel">
      <div className="auth-eyebrow">ONE LAST STEP</div>
      <h1>Set up your Atlas profile</h1>
      <p className="auth-lede">Choose how you’ll use Atlas and review the consent version before continuing.</p>
      <form onSubmit={submit}>
        <fieldset className="role-choices">
          <legend>Your role</legend>
          {(["BUYER", "SELLER"] as const).map((option) => (
            <label className={role === option ? "role-choice role-choice--selected" : "role-choice"} key={option}>
              <input type="radio" name="role" value={option} checked={role === option} onChange={() => setRole(option)} />
              <span><strong>{option === "BUYER" ? "Buyer" : "Seller"}</strong><small>{option === "BUYER" ? "I’m looking to purchase a property." : "I’m selling or developing a property."}</small></span>
            </label>
          ))}
        </fieldset>
        <div className="consent-placeholder" role="note">
          <strong>Consent wording placeholder</strong>
          <p>This clearly marked placeholder will be replaced after legal review. It makes no legal claims.</p>
          <span>Version: {CURRENT_CONSENT_VERSION}</span>
        </div>
        <label className="consent-check">
          <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} required />
          <span>I accept the displayed consent placeholder for this version.</span>
        </label>
        {message && <p className="auth-error" role="alert">{message}</p>}
        <button className="auth-submit" type="submit" disabled={!accepted || status === "submitting"}>
          {status === "submitting" ? "Creating profile…" : "Continue to Atlas"}
        </button>
      </form>
    </section>
  );
}
