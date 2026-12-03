import { getCloudflareContext } from '@opennextjs/cloudflare';

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function decodeJsonSegment(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

export async function getCloudflareAccessIdentity(request) {
  const { env } = await getCloudflareContext({ async: true });
  const audience = env.CF_ACCESS_AUD;
  const teamDomain = env.CF_ACCESS_TEAM_DOMAIN?.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const token = request.headers.get('Cf-Access-Jwt-Assertion');

  if (!audience || !teamDomain || !token) {
    return null;
  }

  const segments = token.split('.');
  if (segments.length !== 3) return null;

  let header;
  let claims;
  let signature;
  try {
    header = decodeJsonSegment(segments[0]);
    claims = decodeJsonSegment(segments[1]);
    signature = decodeBase64Url(segments[2]);
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;

  const issuer = `https://${teamDomain}`;
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const now = Math.floor(Date.now() / 1000);
  if (
    claims.iss !== issuer ||
    !audiences.includes(audience) ||
    typeof claims.exp !== 'number' ||
    claims.exp <= now ||
    (typeof claims.nbf === 'number' && claims.nbf > now) ||
    typeof claims.email !== 'string'
  ) {
    return null;
  }

  const keyResponse = await fetch(`${issuer}/cdn-cgi/access/certs`);
  if (!keyResponse.ok) {
    throw new Error(`Could not load Cloudflare Access signing keys (${keyResponse.status}).`);
  }

  const keySet = await keyResponse.json();
  const signingKey = keySet.keys?.find((key) => key.kid === header.kid);
  if (!signingKey) return null;

  try {
    const publicKey = await crypto.subtle.importKey(
      'jwk',
      signingKey,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const verified = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      signature,
      new TextEncoder().encode(`${segments[0]}.${segments[1]}`)
    );
    if (!verified) return null;
    return {
      email: claims.email.trim().toLowerCase(),
      name: typeof claims.name === 'string' ? claims.name.trim() : '',
    };
  } catch {
    return null;
  }
}

export async function getAdminRole(request) {
  const identity = await getCloudflareAccessIdentity(request);
  if (!identity) return null;

  const { env } = await getCloudflareContext({ async: true });
  const ownerEmail = env.ADMIN_EMAIL?.trim().toLowerCase();
  if (ownerEmail && identity.email === ownerEmail) {
    return { ...identity, role: 'owner' };
  }
  if (!env.DB) {
    throw new Error('The Cloudflare D1 binding "DB" is not configured.');
  }

  const user = await env.DB
    .prepare(
      `SELECT email, display_name, role FROM admin_users
       WHERE email = ? AND is_active = 1`
    )
    .bind(identity.email)
    .first();
  return user
    ? { email: user.email, name: user.display_name || identity.name, role: user.role }
    : null;
}

export async function isAuthorizedAdmin(request) {
  return Boolean(await getAdminRole(request));
}
