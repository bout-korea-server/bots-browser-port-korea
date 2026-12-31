import { timingSafeEqual } from 'node:crypto';

const LOOPBACK_HOST_RE = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
const SAFE_HOST_RE = /^[a-zA-Z0-9._-]+(:\d+)?$/;

export function isLoopbackAddress(remoteAddress = '') {
  const addr = String(remoteAddress ?? '').trim().toLowerCase();
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function splitForwardedValues(headerValue) {
  if (headerValue === undefined || headerValue === null) return [];
  const raw = Array.isArray(headerValue) ? headerValue.join(',') : String(headerValue);
  return raw.split(',').map(s => s.trim()).filter(Boolean);
}

function lastForwardedValue(headerValue) {
  const values = splitForwardedValues(headerValue);
  return values.length ? values[values.length - 1] : '';
}

function tokensMatch(expected, supplied) {
  if (!expected || typeof supplied !== 'string') return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(supplied, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function createOriginPolicy({
  publicPlay = process.env.BOTS_PUBLIC_PLAY === '1' || process.env.BOTS_WEB_HOST === '0.0.0.0',
  trustProxy = process.env.BOTS_TRUST_PROXY === '1',
  allowedHosts = process.env.BOTS_ALLOWED_HOSTS
    ? String(process.env.BOTS_ALLOWED_HOSTS).split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
    : [],
  adminToken = process.env.BOTS_ADMIN_TOKEN ?? '',
} = {}) {
  const hasExplicitAllowedHosts = allowedHosts.length > 0;
  const allowRemote = Boolean(publicPlay || hasExplicitAllowedHosts);

  function isTrustedProxyRequest(req) {
    if (!trustProxy) return false;
    const remoteIp = req?.socket?.remoteAddress ?? req?.connection?.remoteAddress;
    if (remoteIp === undefined) return true;
    return isLoopbackAddress(remoteIp);
  }

  function isHostValueAllowed(host) {
    if (!host) return false;
    if (!allowRemote) {
      return LOOPBACK_HOST_RE.test(host);
    }
    if (LOOPBACK_HOST_RE.test(host)) return true;
    if (hasExplicitAllowedHosts) {
      const hostNoPort = host.split(':')[0].toLowerCase();
      return allowedHosts.includes(host.toLowerCase()) || allowedHosts.includes(hostNoPort);
    }
    return SAFE_HOST_RE.test(host);
  }

  function resolveEffectiveHost(req) {
    const rawHost = String(req?.headers?.host ?? '').trim();
    if (isTrustedProxyRequest(req) && req?.headers?.['x-forwarded-host'] !== undefined) {
      const fwdHost = lastForwardedValue(req.headers['x-forwarded-host']);
      if (!fwdHost) return '';
      if (!allowRemote && !LOOPBACK_HOST_RE.test(rawHost)) return '';
      return fwdHost;
    }
    return rawHost;
  }

  function isHttps(req) {
    if (isTrustedProxyRequest(req) && req?.headers?.['x-forwarded-proto'] !== undefined) {
      const proto = lastForwardedValue(req.headers['x-forwarded-proto']).toLowerCase();
      if (proto === 'https') return true;
      if (proto === 'http') return false;
    }
    return Boolean(req?.socket?.encrypted);
  }

  function isHostAllowed(req) {
    const host = resolveEffectiveHost(req);
    if (!isHostValueAllowed(host)) return false;
    if (!allowRemote) {
      const rawHost = String(req?.headers?.host ?? '').trim();
      if (!LOOPBACK_HOST_RE.test(rawHost)) return false;
    }
    return true;
  }

  function expectedOrigins(req) {
    const host = resolveEffectiveHost(req);
    if (!isHostValueAllowed(host)) return [];
    if (!allowRemote) {
      return [`http://${host}`];
    }
    const origins = [`http://${host}`, `https://${host}`];
    const rawHost = String(req?.headers?.host ?? '').trim();
    if (rawHost && rawHost !== host && isHostValueAllowed(rawHost)) {
      origins.push(`http://${rawHost}`, `https://${rawHost}`);
    }
    return origins;
  }

  function isOriginAllowed(req, { requireHeader = false } = {}) {
    const origin = req?.headers?.origin;
    if (!origin) return !requireHeader;
    if (!isHostAllowed(req)) return false;
    return expectedOrigins(req).includes(origin);
  }

  function hasValidAdminToken(req) {
    return tokensMatch(adminToken, req?.headers?.['x-bots-admin-token']);
  }

  function isAdminAllowed(req) {
    const remoteIp = req?.socket?.remoteAddress ?? req?.connection?.remoteAddress ?? '';
    if (isLoopbackAddress(remoteIp)) {
      if (!trustProxy) return true;
      let forwardedLoopback = true;
      for (const headerName of ['x-forwarded-for', 'x-real-ip', 'cf-connecting-ip']) {
        const value = req?.headers?.[headerName];
        if (value === undefined) continue;
        const entries = splitForwardedValues(value);
        if (entries.length === 0 || !entries.every(isLoopbackAddress)) {
          forwardedLoopback = false;
          break;
        }
      }
      if (forwardedLoopback) return true;
    }
    if (tokensMatch(adminToken, req?.headers?.['x-bots-admin-token'])) {
      return true;
    }
    return false;
  }

  return {
    publicPlay: allowRemote,
    trustProxy,
    isHttps,
    isHostAllowed,
    isOriginAllowed,
    hasValidAdminToken,
    isAdminAllowed,
  };
}
