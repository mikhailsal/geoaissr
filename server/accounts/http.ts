import { createHmac } from 'node:crypto';
import { StorageError } from '../storage/identity.ts';
import type { RateLimiter } from '../net/rate-limit.ts';
import { DiagnosticsRequired, type Account, type AccountStore } from './store.ts';
import { HttpError, optionalText, readObject, reply, text, trustedOrigin } from './http-request.ts';
import { Claims, PendingClaim } from './http-claim.ts';
import { sessionStorage, type SessionFile } from './session-file.ts';
import { createSessions, readSession, sessionCookie } from './session.ts';

type Accounts = AccountStore;
type Identity = { account: Account; sessionId: string };
type Body = Record<string, unknown>;
interface Options {
  accounts: Accounts;
  sessionFile?: SessionFile;
  now?: () => number;
  rateLimiter: RateLimiter;
  publicOrigin: string | null;
  onRevoke: (id: string) => void;
  onHostRevoked: (id: string) => void;
}

const prefix = '/api/account/';
const credentialRoutes = new Set(['login', 'enroll', 'password', 'reset']);
const sessionRoutes = new Set(['activity', 'logout', 'logout-all', 'diagnostics']);
const adminRoutes = new Set(['invite', 'revoke-invite', 'host', 'issue-reset']);
const noLogin = () => new HttpError(401, 'Сначала войдите в аккаунт.');
const denied = () => new HttpError(403, 'Недостаточно прав.');
const busy = () => new HttpError(429, 'Слишком много попыток. Попробуйте позже.');

async function administer(opts: Options, actor: Account, route: string, body: Body) {
  const { accounts } = opts;
  const id = actor.profileId;
  if (!actor.canHost && !actor.isOwner) throw denied();
  if (route === 'invite') return reply({ token: await accounts.createInvite(id) });
  if (route === 'revoke-invite') {
    await accounts.revokeInvite(id, text(body, 'token'));
    return reply({ ok: true });
  }
  if (!actor.isOwner) throw denied();
  const target = text(body, 'profileId');
  if (route === 'issue-reset') return reply({ token: await accounts.issueReset(id, target) });
  const grant = body.canHost;
  if (typeof grant !== 'boolean') throw new HttpError(400, 'Укажите право на создание комнат.');
  await accounts.setHost(id, target, grant);
  if (!grant) opts.onHostRevoked(target);
  return reply({ ok: true });
}

// The challenge identifies the exact login, without exposing its bearer cookie.
function challenge({ account, sessionId }: Identity) {
  return createHmac('sha256', sessionId).update(`diagnostics:${account.profileId}`).digest('hex');
}

function sessionView(accounts: Accounts, actor: Identity) {
  return accounts.hasAccepted(actor.account.profileId)
    ? { account: actor.account }
    : { account: actor.account, diagnosticsChallenge: challenge(actor) };
}

const stale = () => new HttpError(409, 'Сеанс изменился. Проверьте, в какой аккаунт вы вошли.');

async function confirmDiagnostics(
  accounts: Accounts,
  sessions: ReturnType<typeof createSessions>,
  body: Body,
  actor?: Identity,
) {
  if (!actor || body.challenge !== challenge(actor)) throw stale();
  if (body.diagnosticsAccepted !== true) throw new DiagnosticsRequired();
  const { profileId } = actor.account;
  const current = () => sessions.lookup(actor.sessionId) === profileId;
  try {
    // Logout or a replacement login may run while this write is queued.
    await accounts.acceptDiagnostics(profileId, current);
  } catch (error) {
    if (!current()) throw stale();
    if (error instanceof StorageError) throw error;
    throw new HttpError(503, 'Не удалось сохранить согласие. Попробуйте ещё раз.');
  }
  if (!current()) throw stale();
  return reply({ account: accounts.get(profileId) });
}

async function credentials(
  accounts: Accounts,
  sessions: ReturnType<typeof createSessions>,
  route: string,
  body: Body,
  secure: boolean,
  claim: ReturnType<Claims['request']>,
  actor?: Identity,
) {
  if (route === 'password') {
    if (!actor) throw noLogin();
    await accounts.changePassword(
      actor.account.profileId,
      text(body, 'oldPassword'),
      text(body, 'newPassword'),
    );
    sessions.passwordChanged(actor.account.profileId);
    return reply({ ok: true }, 200, sessionCookie('', secure));
  }
  const password = text(body, 'password');
  if (route === 'reset') {
    const profileId = await accounts.resetPassword(text(body, 'token'), password);
    sessions.passwordChanged(profileId);
    const clear = actor?.account.profileId === profileId ? sessionCookie('', secure) : undefined;
    return reply({ ok: true }, 200, clear);
  }
  const login = text(body, 'login');
  let account: Account;
  if (route === 'login') account = await accounts.login(login, password);
  else {
    const input = {
      login,
      password,
      diagnosticsAccepted: body.diagnosticsAccepted === true,
      bootstrap: optionalText(body, 'bootstrap'),
      code: optionalText(body, 'code'),
      invite: optionalText(body, 'invite'),
      nick: optionalText(body, 'nick'),
    };
    const current = () => !actor || sessions.lookup(actor.sessionId) === actor.account.profileId;
    const authorize = claim.authorize(input, body.claimChallenge, actor?.sessionId, current);
    account = await accounts.enroll(input, authorize);
    claim.invalidate();
  }
  let token: string;
  try {
    token = sessions.issue(account.profileId, actor?.sessionId);
  } catch (error) {
    if (route !== 'enroll') throw error;
    // Enrollment already consumed the proof. Only sign-in should be retried.
    return reply(
      {
        accountCreated: true,
        error:
          'Аккаунт создан, но войти не удалось. Перейдите ко входу и введите выбранные логин и пароль.',
        code: error instanceof StorageError ? error.code : undefined,
        blocker: error instanceof StorageError ? error.blocker : undefined,
      },
      503,
    );
  }
  return reply(
    sessionView(accounts, { account, sessionId: token }),
    200,
    sessionCookie(token, secure),
  );
}

function sessionAction(
  sessions: ReturnType<typeof createSessions>,
  route: string,
  actor: Identity,
  secure: boolean,
) {
  if (route === 'activity') {
    if (!sessions.renew(actor.sessionId)) throw noLogin();
    return reply({ ok: true }, 200, sessionCookie(actor.sessionId, secure));
  }
  if (route === 'logout-all') sessions.revokeAll(actor.account.profileId);
  else sessions.revoke(actor.sessionId);
  return reply({ ok: true }, 200, sessionCookie('', secure));
}

function failure(route: string, error: unknown) {
  if (error instanceof DiagnosticsRequired)
    return reply(
      {
        error: 'Для входа требуется согласие на отправку диагностики.',
        code: 'diagnostics_required',
        claimChallenge: error instanceof PendingClaim ? error.claimChallenge : undefined,
      },
      428,
      error instanceof PendingClaim ? error.cookie : undefined,
    );
  if (error instanceof StorageError)
    return reply(
      {
        error: 'Не удалось сохранить изменения. Сообщите владельцу сервера.',
        code: error.code,
        blocker: error.blocker,
      },
      503,
    );
  if (error instanceof HttpError) return reply({ error: error.message }, error.status);
  if (route === 'login') return reply({ error: 'Неверный логин или пароль.' }, 401);
  if (route === 'enroll')
    return reply({ error: 'Регистрация не удалась. Проверьте логин, пароль и код.' }, 400);
  if (route === 'reset' || route === 'password')
    return reply({ error: 'Не удалось изменить пароль. Проверьте данные.' }, 400);
  return reply({ error: 'Не удалось выполнить запрос.' }, 400);
}

function createHandler(
  opts: Options,
  sessions: ReturnType<typeof createSessions>,
  session: (req: Request, purpose?: 'me') => Identity | undefined,
  identify: (req: Request) => Identity | undefined,
  secure: (req: Request) => boolean,
  allowedOrigin: (req: Request) => boolean,
) {
  const { accounts, rateLimiter } = opts;
  // Serialize password operations so a login with an old password cannot race a reset.
  const claims = new Claims(opts.now);
  let hashing = false;
  async function dispatch(req: Request, route: string, socketIp?: string) {
    const ip = rateLimiter.extractClientIp(req, socketIp);
    try {
      if (route === 'me' || route === 'players') {
        if (req.method !== 'GET') throw new HttpError(405, 'Ожидается GET.');
        const actor = route === 'me' ? session(req, route) : identify(req);
        if (!actor) throw noLogin();
        if (route === 'me') return reply(sessionView(accounts, actor));
        if (!actor.account.isOwner) throw denied();
        return reply({ players: accounts.list() });
      }
      if (!credentialRoutes.has(route) && !adminRoutes.has(route) && !sessionRoutes.has(route))
        throw new HttpError(404, 'Адрес не найден.');
      if (req.method !== 'POST') throw new HttpError(405, 'Ожидается POST.');
      if (!allowedOrigin(req)) throw new HttpError(403, 'Запрос с этого адреса запрещён.');
      if (!sessionRoutes.has(route) && rateLimiter.isBlocked(ip)) throw busy();
      const body = await readObject(req);
      const actor = session(req);
      if (
        route === 'logout' &&
        body.challenge !== undefined &&
        (!actor || body.challenge !== challenge(actor))
      )
        throw stale();
      if (route === 'diagnostics') return await confirmDiagnostics(accounts, sessions, body, actor);
      if (
        actor &&
        !accounts.hasAccepted(actor.account.profileId) &&
        !['login', 'enroll', 'reset', 'logout'].includes(route)
      )
        throw noLogin();
      const claim = claims.request(req, secure(req));
      if (route === 'logout' || route === 'logout-all') claim.invalidate();
      if (credentialRoutes.has(route)) {
        if (hashing || rateLimiter.isBlocked(ip)) throw busy();
        hashing = true;
        try {
          if (route !== 'enroll' || body.claimChallenge === undefined) claim.invalidate();
          return await credentials(accounts, sessions, route, body, secure(req), claim, actor);
        } finally {
          hashing = false;
        }
      }
      if (!actor) throw noLogin();
      if (sessionRoutes.has(route)) return sessionAction(sessions, route, actor, secure(req));
      return await administer(opts, actor.account, route, body);
    } catch (err) {
      if (
        (credentialRoutes.has(route) || adminRoutes.has(route)) &&
        !(err instanceof DiagnosticsRequired) &&
        !(err instanceof HttpError && [405, 403, 429].includes(err.status))
      )
        rateLimiter.recordAuthFailure(ip);
      return failure(route, err);
    }
  }
  return function handle(req: Request, url: URL, socketIp?: string) {
    if (!url.pathname.startsWith(prefix)) return undefined;
    return dispatch(req, url.pathname.slice(prefix.length), socketIp);
  };
}

export function createAccountHttp(opts: Options) {
  const { accounts, publicOrigin } = opts;
  const sessions = createSessions(opts.onRevoke, {
    storage: opts.sessionFile && sessionStorage(opts.sessionFile, accounts),
    now: opts.now,
  });
  const allowedOrigin = (req: Request) => trustedOrigin(req, publicOrigin);
  const secure = (req: Request) => publicOrigin !== null || new URL(req.url).protocol === 'https:';
  function session(req: Request, purpose?: 'me') {
    const sessionId = readSession(req, secure(req));
    if (!sessionId) return undefined;
    const id = sessions.lookup(sessionId, { reportUnavailable: purpose === 'me' });
    const account = id ? accounts.get(id) : undefined;
    return account ? { account, sessionId } : undefined;
  }
  function identify(req: Request) {
    const actor = session(req);
    return actor && accounts.hasAccepted(actor.account.profileId) ? actor : undefined;
  }
  return {
    handle: createHandler(opts, sessions, session, identify, secure, allowedOrigin),
    identify,
    valid(id: string, expectedProfile?: string) {
      const profileId = sessions.lookup(id);
      return (
        profileId !== undefined &&
        (expectedProfile === undefined || expectedProfile === profileId) &&
        accounts.hasAccepted(profileId)
      );
    },
    allowedOrigin,
    stop: () => {
      sessions.stop();
    },
  };
}
