"use client";

export type AuthResponse =
  | { ok: true }
  | { ok: false; code: string; message: string };

const USE_REAL_BACKEND = false;

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000").replace(/\/+$/, "");

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!res.ok) {
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new Error(`Request failed with status ${res.status}`);
    }
    const message = typeof body === "object" && body !== null && "message" in body
      ? (Array.isArray((body as Record<string, unknown>).message)
          ? ((body as Record<string, unknown>).message as string[]).join(" ")
          : String((body as Record<string, unknown>).message))
      : `Request failed with status ${res.status}`;
    const code = typeof body === "object" && body !== null && "code" in body
      ? String((body as Record<string, unknown>).code)
      : undefined;
    throw { ok: false, code: code ?? `HTTP_${res.status}`, message } as AuthResponse;
  }
  return res.json() as Promise<T>;
}

async function stub<T>(ms: number, data: T): Promise<T> {
  await new Promise((r) => setTimeout(r, ms));
  return data;
}

function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  return `${local[0]}${"•".repeat(Math.max(2, local.length - 1))}@${domain}`;
}

export const authApi = {
  async login(email: string, password: string): Promise<AuthResponse> {
    if (!validateEmail(email)) return { ok: false, code: "INVALID_EMAIL", message: "Enter a valid email address." };
    if (!password) return { ok: false, code: "EMPTY_PASSWORD", message: "Enter your password." };
    if (USE_REAL_BACKEND) {
      return requestJson<AuthResponse>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), password }),
      });
    }
    return stub(700, { ok: true });
  },

  async forgotPassword(email: string): Promise<AuthResponse & { maskedEmail?: string }> {
    if (!validateEmail(email)) return { ok: false, code: "INVALID_EMAIL", message: "Enter the email linked to your account." };
    if (USE_REAL_BACKEND) {
      return requestJson<AuthResponse & { maskedEmail?: string }>("/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: email.trim() }),
      });
    }
    await stub(700, undefined);
    return { ok: true, maskedEmail: maskEmail(email) };
  },

  async verifyOtp(email: string, code: string): Promise<AuthResponse> {
    if (!/^\d{6}$/.test(code)) return { ok: false, code: "INVALID_OTP", message: "Enter all 6 digits." };
    if (USE_REAL_BACKEND) {
      return requestJson<AuthResponse>("/auth/verify-otp", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), code }),
      });
    }
    return stub(700, { ok: true });
  },

  async resetPassword(email: string, code: string, newPassword: string): Promise<AuthResponse> {
    if (!/^\d{6}$/.test(code)) return { ok: false, code: "INVALID_OTP", message: "Invalid code." };
    if (newPassword.length < 8) return { ok: false, code: "WEAK_PASSWORD", message: "Use at least 8 characters." };
    if (USE_REAL_BACKEND) {
      return requestJson<AuthResponse>("/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), code, newPassword }),
      });
    }
    return stub(700, { ok: true });
  },
};