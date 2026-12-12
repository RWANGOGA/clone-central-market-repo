import { z } from 'zod';
import { login, sessionCookie, SESSION_HOURS, MAX_ATTEMPTS, ATTEMPT_WINDOW_MINUTES } from '@/lib/adminAuth';
import { error, json } from '@/lib/http';
import { allow } from '@/lib/rateLimit';
import { getClientIp } from '@/lib/clientIp';

const loginSchema = z.object({
  email: z.string().min(3).max(254),
  password: z.string().min(1).max(100),
});

export async function POST(request: Request) {
  const parsed = loginSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return error('Enter an email and a password', 422);

  const email = parsed.data.email.trim().toLowerCase();
  const ip = getClientIp(request);
  const windowSec = ATTEMPT_WINDOW_MINUTES * 60;
  // Tight per (email, ip) and per-ip limits stop one attacker quickly without
  // letting a third party lock the real administrator out.
  const emailAndIpAllowed = ip
    ? await allow(`admin-login:${email}:${ip}`, MAX_ATTEMPTS, windowSec)
    : true;
  const ipAllowed = ip ? await allow(`admin-login-ip:${ip}`, 30, windowSec) : true;
  // The per-account ceiling always applies, whether or not the client address
  // is known. Without it, a deployment with TRUST_PROXY off (or an attacker
  // spread across many addresses) could guess an admin password forever.
  // It is deliberately looser than the per-ip limit so a lockout needs effort.
  const accountAllowed = await allow(`admin-login-account:${email}`, MAX_ATTEMPTS * 4, windowSec);
  if (!emailAndIpAllowed || !ipAllowed || !accountAllowed) {
    return error('Too many failed attempts. Try again later.', 429);
  }

  const result = await login(
    email,
    parsed.data.password,
    request.headers.get('user-agent'),
  );

  if (!result.ok) {
    return json({ error: result.error }, { status: result.status });
  }

  return json(
    {
      data: {
        admin: result.admin,
        expiresAt: result.expiresAt,
        expiresInHours: SESSION_HOURS,
      },
    },
    {
      status: 200,
      headers: { 'set-cookie': sessionCookie(result.token, result.expiresAt) },
    },
  );
}
