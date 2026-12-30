import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

const google = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

/** Verifies a Google ID token. Only the stable account id is kept, never the email address. */
export async function verifySignIn(idToken: string, clientId: string, keys: JWTVerifyGetKey = google): Promise<string | null> {
  if (!clientId || !idToken) return null;
  try {
    const { payload } = await jwtVerify(idToken, keys, { issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: clientId });
    return payload.sub ? `google:${payload.sub}` : null;
  } catch {
    return null;
  }
}
