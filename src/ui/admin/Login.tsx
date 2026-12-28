"use client";

import { useState, type FormEvent } from "react";
import { admin } from "@/application/admin/admin";
import { Wordmark } from "@/ui/brand/Wordmark";
import { call, messageOf } from "./api";

export function Login({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("password");
    setBusy(true);
    setError("");
    try {
      await call("POST", "login", { password });
      onDone();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  return (
    <main className="admin-login" data-theme="dark">
      <form onSubmit={submit}>
        <Wordmark className="wordmark" aria-hidden="true" focusable="false" />
        <h1>{admin.login.heading}</h1>
        <label className="field">{admin.login.password}<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p className="admin-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-sm" disabled={busy}>{admin.login.submit}</button>
      </form>
    </main>
  );
}
