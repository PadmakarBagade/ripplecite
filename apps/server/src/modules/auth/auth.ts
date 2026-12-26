import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import type { Database } from '../../db/client.js';
import * as schema from '../../db/schema/index.js';
import type { Env } from '../../env.js';
import type { EmailSender } from '../../lib/email.js';

export interface AuthRuntime {
  auth: ReturnType<typeof createBetterAuth>;
  providers: {
    github: boolean;
    google: boolean;
    smtpConfigured: boolean;
    emailVerificationRequired: boolean;
  };
}

export function createBetterAuth(options: { db: Database; env: Env; emailSender: EmailSender }) {
  const { db, env, emailSender } = options;

  const githubEnabled = Boolean(env.GITHUB_APP_CLIENT_ID && env.GITHUB_APP_CLIENT_SECRET);
  const googleEnabled = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  const emailVerificationRequired = Boolean(env.SMTP_URL);

  const socialProviders: Record<string, { clientId: string; clientSecret: string }> = {};
  if (githubEnabled && env.GITHUB_APP_CLIENT_ID && env.GITHUB_APP_CLIENT_SECRET) {
    socialProviders.github = {
      clientId: env.GITHUB_APP_CLIENT_ID,
      clientSecret: env.GITHUB_APP_CLIENT_SECRET,
    };
  }
  if (googleEnabled && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    socialProviders.google = {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
    };
  }

  return betterAuth({
    appName: 'Ripplecite',
    baseURL: env.APP_URL,
    secret: env.BETTER_AUTH_SECRET ?? 'dev-only-better-auth-secret-change-in-production',
    trustedOrigins: [env.APP_URL],
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: emailVerificationRequired,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      async sendResetPassword({ user, url }) {
        await emailSender.send({
          to: user.email,
          subject: 'Reset your Ripplecite password',
          text: `Use this link to reset your Ripplecite password:\n\n${url}\n\nIf you did not request this, you can ignore this message.`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      async sendVerificationEmail({ user, url }) {
        await emailSender.send({
          to: user.email,
          subject: 'Verify your Ripplecite email',
          text: `Verify your Ripplecite email address by opening:\n\n${url}`,
        });
      },
    },
    socialProviders,
    user: {
      deleteUser: {
        enabled: true,
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // 1 day
    },
    advanced: {
      useSecureCookies: env.NODE_ENV === 'production',
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.NODE_ENV === 'production',
      },
    },
  });
}

export function createAuthRuntime(options: {
  db: Database;
  env: Env;
  emailSender: EmailSender;
}): AuthRuntime {
  const auth = createBetterAuth(options);
  return {
    auth,
    providers: {
      github: Boolean(options.env.GITHUB_APP_CLIENT_ID && options.env.GITHUB_APP_CLIENT_SECRET),
      google: Boolean(options.env.GOOGLE_CLIENT_ID && options.env.GOOGLE_CLIENT_SECRET),
      smtpConfigured: options.emailSender.configured,
      emailVerificationRequired: Boolean(options.env.SMTP_URL),
    },
  };
}
