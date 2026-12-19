"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { getDummyHash, verifyPassword } from "@/lib/auth/password";
import { isLoginLimited, recordLoginAttempt } from "@/lib/auth/rate-limit";
import { createSession, destroySession } from "@/lib/auth/session";

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(256),
});

export type LoginState = { error?: string };

// One generic message for every failure so the form never reveals which emails exist.
const GENERIC_ERROR = "Invalid email or password.";

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: GENERIC_ERROR };

  const { email, password } = parsed.data;
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const key = `${email}|${ip}`;

  if (await isLoginLimited(key)) {
    return { error: "Too many failed attempts. Try again in 15 minutes." };
  }

  const user = await db.user.findUnique({ where: { email } });
  // Always run one scrypt verification so response time does not depend on whether the email exists.
  const ok = await verifyPassword(password, user?.passwordHash ?? (await getDummyHash()));

  if (!user || !ok) {
    await recordLoginAttempt(key, false);
    return { error: GENERIC_ERROR };
  }

  await recordLoginAttempt(key, true);
  await createSession(user.id);
  redirect("/trips");
}

export async function logoutAction(): Promise<void> {
  await destroySession();
  redirect("/login");
}
