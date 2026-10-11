"use client";

import { useEffect, useState } from "react";
import { atlasApi, isRegistrationRequired, type AtlasUser, type TokenGetter } from "../../lib/atlas-api";

export function MeScreen({ getToken, onRegistrationRequired }: { getToken: TokenGetter; onRegistrationRequired?: () => void }) {
  const [user, setUser] = useState<AtlasUser | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    void atlasApi<AtlasUser>("/me", getToken).then((profile) => {
      if (active) setUser(profile);
    }).catch((error: unknown) => {
      if (!active) return;
      if (isRegistrationRequired(error)) onRegistrationRequired?.();
      else setMessage(error instanceof Error ? error.message : "Could not load your Atlas profile.");
    });
    return () => { active = false; };
  }, [getToken, onRegistrationRequired]);

  if (message) return <section className="auth-panel" role="alert"><h1>Profile unavailable</h1><p>{message}</p></section>;
  if (!user) return <section className="auth-panel" aria-live="polite"><p>Loading your Atlas profile…</p></section>;

  return (
    <section className="auth-panel profile-panel">
      <div className="auth-eyebrow">YOUR ACCOUNT</div>
      <h1>Welcome, {user.display_name}</h1>
      <p className="auth-lede">This profile is supplied by Atlas.</p>
      <dl className="profile-fields">
        <div><dt>Name</dt><dd>{user.display_name}</dd></div>
        <div><dt>Role</dt><dd>{user.role}</dd></div>
        {user.broker_id && <div><dt>Broker ID</dt><dd>{user.broker_id}</dd></div>}
      </dl>
      {user.role === "BROKER" && !user.broker_id && <p className="auth-error">Your broker profile is missing its Broker ID.</p>}
      <span className="profile-source">Role and profile data are returned by the Atlas API.</span>
    </section>
  );
}
