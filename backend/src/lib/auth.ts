import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { auth } from 'express-oauth2-jwt-bearer';
import { db } from '../prisma/db.js';

// grabs login information from Auth0 access token (email is matched to a user row)
interface Profile {
  userID: number;
  email: string;
  username: string | null;
  name: string | null;
}

export type User =
  | (Profile & { role: 'instructor' })
  | (Profile & { role: 'student'; teamID: number });

declare module 'express-serve-static-core' {
  interface Locals {
    user?: User;
  }
}

export interface AuthConfig {
  domain: string;
  audience: string;
}

// same values the frontend uses (in backend/.env)
export function authConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig | null {
  const domain = env['VITE_AUTH0_DOMAIN']?.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const audience = env['VITE_AUTH0_AUDIENCE']?.trim();
  return domain && audience ? { domain, audience } : null;
}

// parses emails listed in INSTRUCTOR_EMAILS for instructor accounts
export function parseEmailList(value: string | undefined): Set<string> {
  return new Set(
    (value ?? '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export class AuthError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export interface Identity {
  email: string | null;   // a verified email, or null when Auth0 has none/isn't verified
  githubLogin: string | null;   // GitHub username from login
  name: string | null;
}

// caches the identity for a few minutes so repeated API calls don't hit Auth0 every time
const identityCache = new Map<string, { identity: Identity; expires: number }>();
const IDENTITY_TTL_MS = 5 * 60 * 1000;

// converts Auth0 profile into an Identity object
export function identityFromProfile(
  profile: { sub?: string; nickname?: string; email?: string; email_verified?: boolean; name?: string },
): Identity {
  const fromGithub = profile.sub?.startsWith('github|') === true;
  return {
    email: profile.email && profile.email_verified === true ? profile.email.toLowerCase() : null,
    githubLogin: fromGithub && profile.nickname ? profile.nickname.trim().toLowerCase() : null,
    name: profile.name ?? null,
  };
}

// fetches the user's identity from Auth0's /userinfo endpoint and caches it for a few minutes
async function fetchIdentity(domain: string, token: string): Promise<Identity> {
  const cached = identityCache.get(token);
  if (cached && cached.expires > Date.now()) return cached.identity;

  const response = await fetch(`https://${domain}/userinfo`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new AuthError('Could not read Auth0 profile.', 401);

  const profile = (await response.json()) as {
    sub?: string; nickname?: string; email?: string; email_verified?: boolean; name?: string;
  };
  const identity = identityFromProfile(profile);
  if (!identity.email && !identity.githubLogin) {
    throw new AuthError('Auth0 account has no verified email address or GitHub username.', 403);
  }
  identityCache.set(token, { identity, expires: Date.now() + IDENTITY_TTL_MS });
  if (identityCache.size > 500) {
    identityCache.delete(identityCache.keys().next().value!);
  }
  return identity;
}

type UserRow = { userID: number; email: string; username: string | null };

// matches the identity to a user row by GitHub username or email, returning null if no match
export function matchUser<U extends UserRow>(users: readonly U[], identity: Identity): U | null {
  if (identity.githubLogin) {
    const byLogin = users.filter((user) => user.username?.toLowerCase() === identity.githubLogin);
    if (byLogin.length === 1) return byLogin[0]!;
  }
  if (identity.email) {
    return users.find((user) => user.email.toLowerCase() === identity.email) ?? null;
  }
  return null;
}

// turns the identity to a User object, creating a new user row if the email is listed as an instructor
export async function resolveUser(identity: Identity, instructorEmails: Set<string>): Promise<User> {
  const users = await db.orm.public.User.all();
  let user = matchUser(users, identity);
  const isListedInstructor = identity.email !== null && instructorEmails.has(identity.email);

  if (isListedInstructor) {
    user ??= await db.orm.public.User.create({ email: identity.email!, name: identity.name, username: identity.githubLogin });
  }
  if (!user) throw new AuthError('This account is not on any course roster.', 403);

  // if the user has a GitHub login and no username, and no other user has that username, update the user's username to the GitHub login
  if (identity.githubLogin && !user.username && !users.some((other) => other.username?.toLowerCase() === identity.githubLogin)) {
    await db.orm.public.User.where({ userID: user.userID }).update({ username: identity.githubLogin });
  }

  const profile = {
    userID: user.userID,
    email: identity.email ?? user.email,
    username: user.username ?? identity.githubLogin,
    name: user.name ?? identity.name,
  };
  
  const isInstructor = isListedInstructor || await db.orm.public.Instructor.where({ userID: user.userID }).first();
  if (isInstructor) {
    if (isListedInstructor && !(await db.orm.public.Instructor.where({ userID: user.userID }).first())) {
      await db.orm.public.Instructor.create({ userID: user.userID });
    }
    return { role: 'instructor', ...profile };
  }

  const student = await db.orm.public.Student.where({ userID: user.userID }).first();
  if (student) return { role: 'student', ...profile, teamID: student.teamID };

  // if the user is neither an instructor nor a student, throw an error
  throw new AuthError('This account is not on any course roster.', 403);
}

// runs in dev mode when no Auth0 config is set, returns a dev user based on x-dev-user
export function isDevAuth(config: AuthConfig | null = authConfig()): boolean {
  return config === null;
}

// checks that the Auth0 config is set, and throws an error if not
export function assertAuthReady(env: NodeJS.ProcessEnv = process.env): void {
  if (isDevAuth(authConfig(env))) {
    if (env['NODE_ENV'] === 'production') {
      throw new Error('VITE_AUTH0_DOMAIN and VITE_AUTH0_AUDIENCE must be set in production.');
    }
    console.warn('[auth] VITE_AUTH0_AUDIENCE is not set: running WITHOUT authentication (dev mode). Do not deploy like this.');
  }
}

const passThrough: RequestHandler = (_req, _res, next) => next();

// verifies the Bearer token's signature, issuer, audience and expiry against Auth0
export function requireLogin(config: AuthConfig | null = authConfig()): RequestHandler {
  if (!config) return passThrough;
  return auth({
    audience: config.audience,
    issuerBaseURL: `https://${config.domain}/`,
    tokenSigningAlg: 'RS256',
  });
}

// loads the viewer from the Bearer token, or from x-dev-user in dev mode
export function loadViewer(config: AuthConfig | null = authConfig()): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!config) {
        res.locals.user = await devViewer(req.header('x-dev-user'));
        next();
        return;
      }
      const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
      if (!token) {
        throw new AuthError('Sign in to continue.', 401);
      }
      const identity = await fetchIdentity(config.domain, token);
      res.locals.user = await resolveUser(identity, parseEmailList(process.env['INSTRUCTOR_EMAILS']));
      next();
    } catch (err) {
      if (err instanceof AuthError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      next(err);
    }
  };
}

// returns a dev user based on x-dev-user, or a default dev user if no email is provided
async function devViewer(email: string | undefined): Promise<User> {
  if (!email) {
    return { role: 'instructor', userID: 0, email: 'dev@gitview.local', username: null, name: null };
  }
  return resolveUser({ email: email.trim().toLowerCase(), githubLogin: null, name: null }, new Set());
}

// turns the token library's errors into the same JSON as every other error
export const authErrorHandler = (err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err && typeof err === 'object' && 'status' in err && typeof err.status === 'number' && err.status >= 400 && err.status < 500) {
    res.status(err.status).json({ error: err.status === 401 ? 'Sign in to continue.' : 'Not allowed.' });
    return;
  }
  next(err);
};

// only instructors may continue
export const instructorOnly: RequestHandler = (_req, res, next) => {
  if (res.locals.user?.role === 'instructor') return next();
  res.status(403).json({ error: 'Instructors only.' });
};

// instructors may access any team, students can only access their own
export const ownTeamOnly: RequestHandler = (req, res, next) => {
  const user = res.locals.user;
  if (user?.role === 'instructor' || (user?.role === 'student' && user.teamID === Number(req.params['teamId']))) return next();
  res.status(403).json({ error: 'You can only access your own team.' });
};
