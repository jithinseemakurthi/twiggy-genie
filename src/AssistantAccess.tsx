import React, { useState } from "react";
export function AssistantAccess({
  api,
}: {
  api: (path: string, body: object) => Promise<any>;
}) {
  const [key, setKey] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  async function change(action: "token" | "revoke") {
    setBusy(true);
    setKey("");
    setMessage("");
    try {
      const data = await api("mcp/" + action, {});
      setKey(data.token ?? "");
      setMessage(
        data.token
          ? "Expires at " +
              new Date(data.expires).toLocaleTimeString() +
              " or on sign-out."
          : "Access revoked for this session.",
      );
    } catch (e: any) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      className="assistant-access"
      onToggle={(e) => {
        if (!e.currentTarget.open) {
          setKey("");
          setMessage("");
        }
      }}
    >
      <summary>Connect an AI assistant</summary>
      <p>
        Use Streamable HTTP and bearer authentication. A trusted client can read
        and edit your cart and place, track or cancel simulated orders.
      </p>
      <input
        readOnly
        aria-label="MCP endpoint"
        onFocus={(e) => e.target.select()}
        value={location.origin + "/mcp"}
      />
      <p>
        Creating a token replaces this session’s previous token. Copy it only
        into your client’s private authorization settings.
      </p>
      <div className="tools">
        <button disabled={busy} type="button" onClick={() => change("token")}>
          Create 1-hour token
        </button>
        <button disabled={busy} type="button" onClick={() => change("revoke")}>
          Revoke
        </button>
      </div>
      {key && (
        <>
          <input
            aria-label="MCP bearer token"
            autoComplete="off"
            readOnly
            value={key}
            type="password"
            onFocus={(e) => e.target.select()}
          />
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(key);
                setMessage("Copied. Keep your token private.");
              } catch {
                setMessage("Select the masked field and copy manually.");
              }
            }}
          >
            Copy token
          </button>
        </>
      )}
      <p role="status">{message}</p>
    </details>
  );
}
