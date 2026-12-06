/* The one way the staff site talks to the LetsNavi API: same-origin cookies, plain-English errors,
   the x-navi-hq header on every staff write, and one request_id per user action that a retry reuses. */

const TIMEOUT_MS = 20000;
const listeners = new Set();
const actionIds = new Map();

export class ApiError extends Error {
  constructor(status, message, {retryAfter = 0, detail = null} = {}) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
    this.detail = detail;
  }
}

/* Called with 'signedout' when any staff read or write gets a 401. */
export function onAuthLost(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/* A request_id for one user action. The same key (for example "create:" plus the form's content)
   returns the same id until settle() is called, so pressing Retry after a dropped connection
   never creates a second task or message. */
export function actionId(key) {
  if (!actionIds.has(key)) actionIds.set(key, newId());
  return actionIds.get(key);
}
export function settle(key) { actionIds.delete(key); }

export function newId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function plainDetail(body) {
  const d = Array.isArray(body?.detail) ? body.detail[0]?.msg : body?.detail;
  return typeof d === 'string' && d ? d.replace(/^Value error, /, '').slice(0, 300) : null;
}

const UNREACHABLE = 'We cannot reach LetsNavi right now. Check your connection and try again.';

export async function api(path, {method = 'GET', body, signal} = {}) {
  const write = method !== 'GET';
  const headers = {Accept: 'application/json'};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (write && path.startsWith('/api/staff/')) headers['x-navi-hq'] = '1';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  if (signal) signal.addEventListener('abort', () => controller.abort(), {once: true});
  let response;
  try {
    response = await fetch(path, {method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin', cache: 'no-store', signal: controller.signal});
  } catch {
    throw new ApiError(0, UNREACHABLE);
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 204) return null;
  const json = (response.headers.get('content-type') || '').includes('application/json');
  // "Accepted" with no body (asking for a password reset code) is a success.
  if (response.status === 202 && !json) return null;
  // An HTML error page comes from hosting, not from a staff permission decision.
  if (!json) throw new ApiError(0, UNREACHABLE);
  const data = await response.json().catch(() => null);
  if (response.ok) return data;
  const detail = plainDetail(data);
  const retryAfter = Math.max(1, Number(response.headers.get('Retry-After')) || 30);
  const s = response.status;
  if (s === 401) {
    if (path !== '/api/auth/login') for (const fn of listeners) fn('signedout');
    throw new ApiError(401, path === '/api/auth/login' ? 'That email, phone or password is not right.' : 'Please sign in again.');
  }
  if (s === 400) throw new ApiError(400, detail || 'Please check the form and try again.', {detail});
  if (s === 403) throw new ApiError(403, detail || 'Your account is not allowed to do this.', {detail});
  if (s === 404) throw new ApiError(404, detail || 'That item is no longer there.', {detail});
  if (s === 409) throw new ApiError(409, 'Someone changed this a moment ago. We loaded the latest version — please try again.', {detail});
  if (s === 422) throw new ApiError(422, detail || 'Please check the form and try again.', {detail});
  if (s === 429) throw new ApiError(429, `Too many changes in a short time. Wait ${retryAfter} seconds and try again.`, {retryAfter, detail});
  if (s === 503) throw new ApiError(503, detail || 'This part of the workspace is not switched on yet.', {detail});
  throw new ApiError(s, 'Something went wrong on our side. Please try again.', {detail});
}

/* Reads that are allowed to be absent: a 403/404/503 (not on, not yours) returns null instead of throwing. */
export async function optional(path) {
  try { return await api(path); } catch (error) {
    if ([403, 404, 405, 503].includes(error.status)) return null;
    throw error;
  }
}
