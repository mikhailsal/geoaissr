import { StorageError } from '../storage/identity.ts';
import type { RateLimiter } from '../net/rate-limit.ts';
import type { Account, AccountStore } from './store.ts';
import { HttpError, optionalText, readObject, reply, text, trustedOrigin } from './http-request.ts';
import { createSessions, readSession, sessionCookie } from './session.ts';

type Accounts = AccountStore;
type Identity = { account: Account; sessionId: string };
type Body = Record<string, unknown>;
interface Options {
  accounts: Accounts;
  rateLimiter: RateLimiter;
  publicOrigin: string | null;
  onRevoke: (id: string) => void;
  onHostRevoked: (id: string) => void;
}

const prefix = '/api/account/';
const credentialRoutes = new Set(['login', 'enroll', 'password', 'reset']);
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

async function credentials(
  accounts: Accounts,
  sessions: ReturnType<typeof createSessions>,
  route: string,
  body: Body,
  secure: boolean,
  actor?: Identity,
) {
  if (route === 'password') {
    if (!actor) throw noLogin();
    await accounts.changePassword(
      actor.account.profileId,
      text(body, 'oldPassword'),
      text(body, 'newPassword'),
    );
    sessions.revokeAll(actor.account.profileId);
    return reply({ ok: true }, 200, sessionCookie('', secure));
  }
  const password = text(body, 'password');
  if (route === 'reset') {
    sessions.revokeAll(await accounts.resetPassword(text(body, 'token'), password));
    return reply({ ok: true });
  }
  const login = text(body, 'login');
  const account =
    route === 'login'
      ? await accounts.login(login, password)
      : await accounts.enroll({
          login,
          password,
          bootstrap: optionalText(body, 'bootstrap'),
          code: optionalText(body, 'code'),
          invite: optionalText(body, 'invite'),
          nick: optionalText(body, 'nick'),
        });
  if (actor) sessions.revoke(actor.sessionId);
  return reply({ account }, 200, sessionCookie(sessions.issue(account.profileId), secure));
}

function failure(route: string, error: unknown) {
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

export function createAccountHttp(opts: Options) {
  const { accounts, rateLimiter, publicOrigin } = opts;
  const sessions = createSessions(opts.onRevoke);
  const allowedOrigin = (req: Request) => trustedOrigin(req, publicOrigin);
  const secure = (req: Request) => publicOrigin !== null || new URL(req.url).protocol === 'https:';
  // Serialize password operations so a login with an old password cannot race a reset.
  let hashing = false;
  function identify(req: Request) {
    const sessionId = readSession(req, secure(req));
    if (!sessionId) return undefined;
    const id = sessions.lookup(sessionId);
    const account = id ? accounts.get(id) : undefined;
    return account ? { account, sessionId } : undefined;
  }
  async function dispatch(req: Request, route: string, socketIp?: string) {
    const ip = rateLimiter.extractClientIp(req, socketIp);
    try {
      if (route === 'me' || route === 'players') {
        if (req.method !== 'GET') throw new HttpError(405, 'Ожидается GET.');
        const actor = identify(req);
        if (!actor) throw noLogin();
        if (route === 'me') return reply({ account: actor.account });
        if (!actor.account.isOwner) throw denied();
        return reply({ players: accounts.list() });
      }
      if (!credentialRoutes.has(route) && !adminRoutes.has(route) && route !== 'logout')
        throw new HttpError(404, 'Адрес не найден.');
      if (req.method !== 'POST') throw new HttpError(405, 'Ожидается POST.');
      if (!allowedOrigin(req)) throw new HttpError(403, 'Запрос с этого адреса запрещён.');
      if (route !== 'logout' && rateLimiter.isBlocked(ip)) throw busy();
      const body = await readObject(req);
      const actor = identify(req);
      if (credentialRoutes.has(route)) {
        if (hashing || rateLimiter.isBlocked(ip)) throw busy();
        hashing = true;
        try {
          return await credentials(accounts, sessions, route, body, secure(req), actor);
        } finally {
          hashing = false;
        }
      }
      if (!actor) throw noLogin();
      if (route !== 'logout') return await administer(opts, actor.account, route, body);
      sessions.revoke(actor.sessionId);
      return reply({ ok: true }, 200, sessionCookie('', secure(req)));
    } catch (err) {
      if (
        (credentialRoutes.has(route) || adminRoutes.has(route)) &&
        !(err instanceof HttpError && [405, 403, 429].includes(err.status))
      )
        rateLimiter.recordAuthFailure(ip);
      return failure(route, err);
    }
  }
  function handle(req: Request, url: URL, socketIp?: string) {
    if (!url.pathname.startsWith(prefix)) return undefined;
    return dispatch(req, url.pathname.slice(prefix.length), socketIp);
  }
  return {
    handle,
    identify,
    valid: (id: string) => sessions.lookup(id) !== undefined,
    allowedOrigin,
  };
}
