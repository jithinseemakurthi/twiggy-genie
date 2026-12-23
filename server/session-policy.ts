export function browserSessionPolicy(secure: boolean, oauth = false) {
  return {
    path: "/",
    httpOnly: true,
    secure,
    sameSite: oauth ? ("lax" as const) : ("strict" as const),
  };
}

// An explicit Authorization header always selects bearer authentication.
export function sessionCredential(
  authorization: string | undefined,
  cookie: unknown,
) {
  const token = authorization
    ? /^Bearer ([a-f0-9]{64})$/i.exec(authorization)?.[1]
    : cookie;
  return typeof token === "string" && /^[a-f0-9]{64}$/.test(token)
    ? token
    : undefined;
}

// Browser cookies are ambient credentials. Native clients without browser
// fetch metadata still use the normal session and JSON checks.
export function allowBrowserWrite(
  site: string | undefined,
  origin: string | undefined,
  expected?: string,
) {
  return (
    (origin === undefined || (origin !== "null" && origin === expected)) &&
    (!site || site === "same-origin" || site === "none")
  );
}
