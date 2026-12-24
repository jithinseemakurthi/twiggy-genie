import React, { useEffect, useRef, useState } from "react";

// Public web client identifier. Its secret remains in Supabase Auth.
const clientId =
  "237012995010-e4hijptrp8tjhg5hlqaf4qbf7fsurfkj.apps.googleusercontent.com";
interface GoogleIdentity {
  initialize(options: {
    client_id: string;
    nonce: string;
    auto_select: false;
    callback: (event: { credential: string }) => void;
  }): void;
  renderButton(
    element: HTMLElement,
    options: { theme: string; size: string; shape: string; text: string },
  ): void;
}
let loading: Promise<GoogleIdentity> | undefined;
function identity() {
  return (loading ??= new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      loading = undefined;
      script.remove();
      reject(
        new Error("Google sign-in could not load. Try again or use email."),
      );
    };
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onerror = fail;
    script.onload = () => {
      const id = (
        window as Window & { google?: { accounts?: { id?: GoogleIdentity } } }
      ).google?.accounts?.id;
      if (id) resolve(id);
      else fail();
    };
    document.head.append(script);
  }));
}

export function GoogleEntry({
  api,
  busy,
  onCredential,
}: {
  api: (path: string, body: object) => Promise<{ nonce: string }>;
  busy: boolean;
  onCredential: (credential: string) => Promise<void>;
}) {
  const target = useRef<HTMLDivElement>(null);
  const handler = useRef(onCredential);
  handler.current = onCredential;
  const [failure, setFailure] = useState("");
  const [attempt, retry] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const root = target.current!;
    let active = true;
    setReady(false);
    setFailure("");
    const fail = (e: Error) => {
      if (active) setFailure(e.message);
    };
    const timeout = window.setTimeout(
      () =>
        fail(
          new Error("Google sign-in is taking too long. Retry or use email."),
        ),
      12000,
    );
    async function render() {
      const { nonce } = await api("auth/google/nonce", {});
      if (!active) return;
      const google = await identity();
      if (!active) return;
      google.initialize({
        client_id: clientId,
        nonce,
        auto_select: false,
        callback: ({ credential }) => {
          if (active) void handler.current(credential).catch(fail);
        },
      });
      google.renderButton(root, {
        theme: "outline",
        size: "large",
        shape: "pill",
        text: "signin_with",
      });
      setReady(true);
    }
    render()
      .catch(fail)
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      root.replaceChildren();
    };
  }, [api, attempt]);
  return (
    <div className="googleEntry">
      <div ref={target} hidden={!!failure} inert={busy} />
      {!ready && !failure && <p role="status">Loading Google sign-in…</p>}
      {failure && (
        <>
          <p role="status">{failure}</p>
          <button type="button" onClick={() => retry((n) => n + 1)}>
            Retry Google sign-in
          </button>
        </>
      )}
    </div>
  );
}
