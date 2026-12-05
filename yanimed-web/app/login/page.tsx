"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Poppins, Manrope } from "next/font/google";
import "./login.css";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser-client";

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["600", "700"],
  display: "swap",
  variable: "--font-poppins",
});

const manrope = Manrope({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
  variable: "--font-manrope",
});

type View = "login" | "forgot" | "otp" | "reset" | "done";
type Phase = "pending" | "playing" | "out" | "gone";

const EYE_SVG = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ overflow: "visible" }}
  >
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const BACK_SVG = (
  <svg
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M19 12H5" />
    <path d="M12 19l-7-7 7-7" />
  </svg>
);

const CHECK_SVG = (
  <svg
    width="30"
    height="30"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

const STETH_LOGO_SPLASH = (
  <svg className="steth" viewBox="0 0 100 140" aria-hidden="true">
    <path
      className="tube"
      pathLength="1"
      d="M24,14C16,42 22,72 47,84C50,86 50,86 50,90V106C50,128 14,130 14,114C14,100 46,100 68,100M76,14C84,42 78,72 53,84"
    />
    <circle className="ear" cx="22" cy="10" r="6.5" />
    <circle className="ear" cx="78" cy="10" r="6.5" />
    <circle className="chest" cx="80" cy="100" r="10" />
  </svg>
);

const STETH_LOGO_BRAND = (
  <svg className="steth" viewBox="0 0 100 140" aria-hidden="true">
    <path
      className="tube"
      d="M24,14C16,42 22,72 47,84C50,86 50,86 50,90V106C50,128 14,130 14,114C14,100 46,100 68,100M76,14C84,42 78,72 53,84"
    />
    <circle className="ear" cx="22" cy="10" r="6.5" />
    <circle className="ear" cx="78" cy="10" r="6.5" />
    <circle className="chest" cx="80" cy="100" r="10" />
  </svg>
);

const ART_SVG = (
  <svg viewBox="0 0 600 700" preserveAspectRatio="xMidYMid slice">
    <defs>
      <radialGradient id="aP">
        <stop offset="0" stopColor="#FF4F8B" stopOpacity=".22" />
        <stop offset="1" stopColor="#FF4F8B" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="aG">
        <stop offset="0" stopColor="#10A275" stopOpacity=".22" />
        <stop offset="1" stopColor="#10A275" stopOpacity="0" />
      </radialGradient>
      <g
        id="stetho"
        fill="none"
        stroke="#FF4F8B"
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="8" r="90" fill="url(#aP)" stroke="none" />
        <path d="M-34,-62V-20A34,34 0 0 0 34,-20V-62M0,14V44C0,72 50,78 50,56" />
        <circle cx="50" cy="44" r="12" fill="#fff" />
        <circle cx="-34" cy="-68" r="5" fill="#FF4F8B" stroke="none" />
        <circle cx="34" cy="-68" r="5" fill="#FF4F8B" stroke="none" />
      </g>
      <g id="pill">
        <circle r="70" fill="url(#aG)" />
        <path d="M0,-18H-28A18,18 0 0 0-28,18H0Z" fill="#FF4F8B" />
        <path d="M0,-18H28A18,18 0 0 1 28,18H0Z" fill="#10A275" />
        <path
          d="M-30,-9H-14"
          stroke="#fff"
          strokeOpacity=".7"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </g>
      <g id="cross">
        <circle r="64" fill="url(#aG)" />
        <path
          d="M-10,-30h20v20h20v20h-20v20h-20v-20h-20v-20h20z"
          fill="#10A275"
          fillOpacity=".9"
          stroke="#fff"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </g>
      <g id="crossP">
        <circle r="64" fill="url(#aP)" />
        <path
          d="M-10,-30h20v20h20v20h-20v20h-20v-20h-20v-20h20z"
          fill="#FF4F8B"
          fillOpacity=".9"
          stroke="#fff"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </g>
      <path
        id="plus"
        d="M-6,0h12M0,-6v12"
        stroke="#10A275"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </defs>
    <path
      className="ecgline"
      opacity=".2"
      strokeWidth="2"
      d="M-10,500H70l8,0l8,-14l8,14H150l8,0l8,-26l12,84l12,-140l12,98l8,-16H300l8,0l8,-14l8,14H400l8,0l8,-26l12,84l12,-140l12,98l8,-16H610"
    />
    <path
      className="ecgline draw"
      pathLength="1"
      d="M-10,500H70l8,0l8,-14l8,14H150l8,0l8,-26l12,84l12,-140l12,98l8,-16H300l8,0l8,-14l8,14H400l8,0l8,-26l12,84l12,-140l12,98l8,-16H610"
    />
    <use href="#plus" transform="translate(215 70)" opacity=".5" />
    <use href="#plus" transform="translate(395 85) scale(.8)" opacity=".4" />
    <use href="#plus" transform="translate(545 285)" opacity=".45" />
    <use href="#plus" transform="translate(40 215) scale(.8)" opacity=".4" />
    <use href="#plus" transform="translate(235 450)" opacity=".4" />
    <g>
      <g transform="translate(300 250) rotate(-6) scale(1.8)">
        <use
          href="#stetho"
          className="float"
          style={{ animationDuration: "11s" }}
        />
      </g>
      <g transform="translate(105 140) rotate(-35) scale(1.1)">
        <use href="#pill" className="float" style={{ animationDelay: "-3s" }} />
      </g>
      <g transform="translate(500 410) rotate(28) scale(.9)">
        <use href="#pill" className="float" style={{ animationDelay: "-6s" }} />
      </g>
      <g transform="translate(485 135) rotate(12)">
        <use
          href="#cross"
          className="float"
          style={{ animationDelay: "-2s" }}
        />
      </g>
      <g transform="translate(90 400) rotate(-12) scale(.75)">
        <use
          href="#crossP"
          className="float"
          style={{ animationDelay: "-5s" }}
        />
      </g>
    </g>
  </svg>
);

const ECG_BOTTOM_SVG = (
  <svg className="ecg" viewBox="0 0 200 28" preserveAspectRatio="none">
    <polyline points="0,14 50,14 58,14 64,3 72,25 78,14 120,14 128,14 134,8 140,14 200,14" />
  </svg>
);

export default function LoginPage() {
  const router = useRouter();
  const [view, setView] = useState<View>("login");
  const [phase, setPhase] = useState<Phase>("pending");
  const [loading, setLoading] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [otpWrongAttempts, setOtpWrongAttempts] = useState(0);
  const [otpLocked, setOtpLocked] = useState(false);
  const [passwordStrength, setPasswordStrength] = useState(0);
  const [maskedEmail, setMaskedEmail] = useState("");
  const [resetEmail, setResetEmail] = useState("");

  const otpInputsRef = useRef<(HTMLInputElement | null)[]>([]);
  const firstInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const finishTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const finish = useCallback(() => {
    try {
      sessionStorage.setItem("yani-intro", "1");
    } catch {}
    setPhase("out");
    if (finishTimeoutRef.current) {
      clearTimeout(finishTimeoutRef.current);
    }
    finishTimeoutRef.current = setTimeout(() => {
      setPhase("gone");
      firstInputRef.current?.focus({ preventScroll: true });
    }, 600);
  }, []);

  useEffect(() => {
    let seen = false;
    try {
      seen = sessionStorage.getItem("yani-intro") === "1";
    } catch {}

    if (seen) {
      setTimeout(() => setPhase("gone"), 0);
      return;
    }

    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    setTimeout(() => setPhase("playing"), 0);

    finishTimeoutRef.current = setTimeout(finish, reduceMotion ? 600 : 3500);

    const handleKey = () => finish();
    window.addEventListener("keydown", handleKey, { once: true });

    return () => {
      if (finishTimeoutRef.current) {
        clearTimeout(finishTimeoutRef.current);
      }
      window.removeEventListener("keydown", handleKey);
    };
  }, [finish]);

  useEffect(() => {
    if (view === "otp" && resendTimer > 0) {
      const timer = setInterval(() => {
        setResendTimer((t) => {
          if (t <= 1) {
            clearInterval(timer);
            return 0;
          }
          return t - 1;
        });
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [view, resendTimer]);

  const showView = useCallback((v: View) => {
    setView(v);
    setLoading(false);
    if (v === "login" || v === "reset") {
      setTimeout(() => firstInputRef.current?.focus(), 80);
    }
  }, []);

  const setMessage = (id: string, text: string, ok = false) => {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = text;
      el.classList.toggle("ok", ok);
    }
  };

  const clearOtp = () => {
    otpInputsRef.current.forEach((input) => {
      if (input) input.value = "";
    });
    setMessage("m-otp", "");
  };

  const startResendTimer = () => setResendTimer(30);

  const validateEmail = (email: string) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const maskEmail = (email: string) => {
    const [local, domain] = email.split("@");
    return `${local[0]}${"•".repeat(Math.max(2, local.length - 1))}@${domain}`;
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const email = (form.elements.namedItem("email") as HTMLInputElement).value;
    const password = (form.elements.namedItem("pw") as HTMLInputElement).value;
    if (!validateEmail(email))
      return setMessage("m-login", "Enter a valid email address.");
    if (!password) return setMessage("m-login", "Enter your password.");
    setMessage("m-login", "");
    setLoading(true);

    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    setLoading(false);
    if (!error) {
      router.push("/dashboard");
    } else {
      setMessage("m-login", error.message || "Incorrect email or password.");
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const email = (
      form.elements.namedItem("fmail") as HTMLInputElement
    ).value.trim();
    if (!validateEmail(email))
      return setMessage("m-forgot", "Enter the email linked to your account.");
    setMessage("m-forgot", "");
    setLoading(true);

    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email);

    setLoading(false);
    if (!error) {
      setResetEmail(email);
      setMaskedEmail(maskEmail(email));
      clearOtp();
      showView("otp");
      startResendTimer();
    } else {
      setMessage("m-forgot", error.message || "Could not send reset code.");
    }
  };

  const handleOtpInput = (index: number, value: string) => {
    const cleaned = value.replace(/\D/g, "").slice(0, 1);
    if (otpInputsRef.current[index]) {
      otpInputsRef.current[index]!.value = cleaned;
    }
    if (cleaned && index < 5) {
      otpInputsRef.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (
      e.key === "Backspace" &&
      !otpInputsRef.current[index]?.value &&
      index > 0
    ) {
      otpInputsRef.current[index - 1]?.focus();
      if (otpInputsRef.current[index - 1])
        otpInputsRef.current[index - 1]!.value = "";
    } else if (e.key === "ArrowLeft" && index > 0) {
      otpInputsRef.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < 5) {
      otpInputsRef.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent) => {
    const data = (e.clipboardData.getData("text") || "")
      .replace(/\D/g, "")
      .slice(0, 6);
    if (!data) return;
    e.preventDefault();
    [...data].forEach((c, k) => {
      if (otpInputsRef.current[k]) otpInputsRef.current[k]!.value = c;
    });
    otpInputsRef.current[Math.min(data.length, 5)]?.focus();
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otpLocked) return;
    const code = otpInputsRef.current.map((i) => i?.value || "").join("");
    if (code.length < 6) return setMessage("m-otp", "Enter all 6 digits.");
    setMessage("m-otp", "");
    setLoading(true);

    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.auth.verifyOtp({
      email: resetEmail,
      token: code,
      type: "recovery",
    });

    setLoading(false);
    if (!error) {
      showView("reset");
    } else {
      const attempts = otpWrongAttempts + 1;
      setOtpWrongAttempts(attempts);
      if (attempts >= 5) {
        setOtpLocked(true);
        setMessage("m-otp", "Too many attempts. Please request a new code.");
      } else {
        setMessage(
          "m-otp",
          error.message ||
            `Incorrect code. ${5 - attempts} attempts remaining.`,
        );
      }
    }
  };

  const handleResend = async () => {
    clearOtp();
    otpInputsRef.current[0]?.focus();
    startResendTimer();
    setOtpWrongAttempts(0);
    setOtpLocked(false);

    if (resetEmail) {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.resetPasswordForEmail(resetEmail);
    }

    setMessage("m-otp", "A new code was sent.", true);
  };

  const calculateStrength = (password: string) => {
    let score = 0;
    if (password.length >= 8) score++;
    if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
    if (/\d/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;
    return score;
  };

  const handlePasswordInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const strength = calculateStrength(e.target.value);
    setPasswordStrength(strength);
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const pw1 = (form.elements.namedItem("pw1") as HTMLInputElement).value;
    const pw2 = (form.elements.namedItem("pw2") as HTMLInputElement).value;
    if (pw1.length < 8)
      return setMessage("m-reset", "Use at least 8 characters.");
    if (pw1 !== pw2) return setMessage("m-reset", "Passwords do not match.");
    setMessage("m-reset", "");
    setLoading(true);

    const supabase = createSupabaseBrowserClient();
    const { error } = await supabase.auth.updateUser({ password: pw1 });

    setLoading(false);
    if (!error) {
      await supabase.auth.signOut();
      showView("done");
    } else {
      setMessage("m-reset", error.message || "Failed to update password.");
    }
  };

  const togglePassword = (inputId: string, button: HTMLButtonElement) => {
    const input = document.getElementById(inputId) as HTMLInputElement;
    if (!input) return;
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.classList.toggle("on", show);
    button.setAttribute("aria-label", show ? "Hide password" : "Show password");
  };

  const isBooting = phase === "pending" || phase === "playing";

  return (
    <div className={`yl-root ${poppins.variable} ${manrope.variable}`}>
      {phase !== "gone" && (
        <div
          id="splash"
          className={phase === "out" ? "out" : ""}
          role="img"
          aria-label="YaniMed"
          onClick={finish}
        >
          <div className="lock">
            {STETH_LOGO_SPLASH}
            <div className="wm">
              <span>
                an<b className="p">i</b>
                <b className="g">Med</b>
              </span>
            </div>
          </div>
          {phase === "playing" && (
            <video
              ref={videoRef}
              src="/yanimed-logo_final.mp4"
              autoPlay
              muted
              playsInline
              onEnded={finish}
              className="splash-video"
              aria-hidden="true"
            />
          )}
        </div>
      )}

      <main className={`shell ${isBooting ? "booting" : ""}`}>
        <section className="panel">
          <header className="brand" aria-label="YaniMed">
            {STETH_LOGO_BRAND}
            <span>
              an<b className="p">i</b>
              <b className="g">Med</b>
            </span>
          </header>

          <div className="stage">
            <div
              className={`${view === "login" ? "view active" : "view"}`}
              id="v-login"
            >
              <h1>Sign in</h1>
              <p className="sub">
                Welcome back. Pick up your review where you left off.
              </p>
              <form id="f-login" noValidate onSubmit={handleLogin}>
                <label className="fld">
                  <span className="sr">Email</span>
                  <input
                    className="in"
                    id="email"
                    type="email"
                    placeholder="Enter email"
                    autoComplete="username"
                    data-first
                    ref={firstInputRef}
                  />
                </label>
                <label className="fld">
                  <span className="sr">Password</span>
                  <input
                    className="in"
                    id="pw"
                    type="password"
                    placeholder="Enter password"
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    className="eye"
                    aria-label="Show password"
                    onClick={(e) => {
                      e.preventDefault();
                      togglePassword("pw", e.currentTarget);
                    }}
                  >
                    {EYE_SVG}
                  </button>
                </label>
                <div className="row">
                  <label className="chk">
                    <input type="checkbox" id="remember" /> Keep me signed in
                  </label>
                  <button
                    type="button"
                    className="lnk"
                    onClick={() => showView("forgot")}
                  >
                    Forgot password?
                  </button>
                </div>
                <p className="msg" id="m-login" role="alert"></p>
                <button
                  className={`${loading ? "btn load" : "btn"}`}
                  type="submit"
                  disabled={loading}
                >
                  Sign in
                </button>
              </form>
              <p className="note">
                Private workspace. Access is limited to the owner.
              </p>
            </div>

            <div
              className={`${view === "forgot" ? "view active" : "view"}`}
              id="v-forgot"
            >
              <button
                type="button"
                className="back"
                aria-label="Back"
                title="Back"
                onClick={() => showView("login")}
              >
                {BACK_SVG} Back
              </button>
              <h1>Forgot password</h1>
              <p className="sub">
                Enter the email on your account. We will send a 6-digit code to
                verify it&apos;s you.
              </p>
              <form id="f-forgot" noValidate onSubmit={handleForgot}>
                <label className="fld">
                  <span className="sr">Email</span>
                  <input
                    className="in"
                    id="fmail"
                    type="email"
                    placeholder="Enter email"
                    autoComplete="email"
                    data-first
                    ref={firstInputRef}
                  />
                </label>
                <p className="msg" id="m-forgot" role="alert"></p>
                <button
                  className={`${loading ? "btn load" : "btn"}`}
                  type="submit"
                  disabled={loading}
                >
                  Send code
                </button>
              </form>
            </div>

            <div
              className={`${view === "otp" ? "view active" : "view"}`}
              id="v-otp"
            >
              <button
                type="button"
                className="back"
                aria-label="Back"
                title="Back"
                onClick={() => showView("forgot")}
              >
                {BACK_SVG} Back
              </button>
              <h1>Enter code</h1>
              <p className="sub">
                We sent a 6-digit code to <b id="masked">{maskedEmail}</b>. It
                expires in 10 minutes.
              </p>
              <form id="f-otp" noValidate onSubmit={handleOtpSubmit}>
                <div className="otp" role="group" aria-label="6-digit code">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <input
                      key={i}
                      ref={(el) => {
                        otpInputsRef.current[i] = el;
                      }}
                      className="in"
                      inputMode="numeric"
                      maxLength={1}
                      autoComplete={i === 0 ? "one-time-code" : "off"}
                      aria-label={`Digit ${i + 1}`}
                      onChange={(e) => handleOtpInput(i, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(i, e)}
                      onPaste={handleOtpPaste}
                      data-first={i === 0 ? true : undefined}
                    />
                  ))}
                </div>
                <p className="msg" id="m-otp" role="alert"></p>
                <div className="resend">
                  Didn&apos;t get it?{" "}
                  <button
                    type="button"
                    id="resend"
                    className="lnk"
                    onClick={handleResend}
                    disabled={resendTimer > 0}
                  >
                    {resendTimer > 0
                      ? `Resend in ${resendTimer}s`
                      : "Resend code"}
                  </button>
                </div>
                <button
                  className={`${loading ? "btn load" : "btn"}`}
                  type="submit"
                  disabled={loading || otpLocked}
                >
                  Verify code
                </button>
              </form>
            </div>

            <div
              className={`${view === "reset" ? "view active" : "view"}`}
              id="v-reset"
            >
              <button
                type="button"
                className="back"
                aria-label="Back"
                title="Back"
                onClick={() => showView("otp")}
              >
                {BACK_SVG} Back
              </button>
              <h1>New password</h1>
              <p className="sub">
                Choose a password you haven&apos;t used for this account.
              </p>
              <form id="f-reset" noValidate onSubmit={handleReset}>
                <label className="fld">
                  <span className="sr">New password</span>
                  <input
                    className="in"
                    id="pw1"
                    type="password"
                    placeholder="New password"
                    autoComplete="new-password"
                    data-first
                    ref={firstInputRef}
                    onChange={handlePasswordInput}
                  />
                  <button
                    type="button"
                    className="eye"
                    aria-label="Show password"
                    onClick={(e) => {
                      e.preventDefault();
                      togglePassword("pw1", e.currentTarget);
                    }}
                  >
                    {EYE_SVG}
                  </button>
                </label>
                <div
                  className={`${passwordStrength >= 3 ? "meter good" : "meter"}`}
                  aria-hidden="true"
                >
                  <i className={passwordStrength > 0 ? "on" : ""}></i>
                  <i className={passwordStrength > 1 ? "on" : ""}></i>
                  <i className={passwordStrength > 2 ? "on" : ""}></i>
                  <i className={passwordStrength > 3 ? "on" : ""}></i>
                </div>
                <p className="hint">
                  At least 8 characters. Mix upper and lower case, numbers and
                  symbols.
                </p>
                <label className="fld">
                  <span className="sr">Confirm password</span>
                  <input
                    className="in"
                    id="pw2"
                    type="password"
                    placeholder="Confirm password"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="eye"
                    aria-label="Show password"
                    onClick={(e) => {
                      e.preventDefault();
                      togglePassword("pw2", e.currentTarget);
                    }}
                  >
                    {EYE_SVG}
                  </button>
                </label>
                <p className="msg" id="m-reset" role="alert"></p>
                <button
                  className={`${loading ? "btn load" : "btn"}`}
                  type="submit"
                  disabled={loading}
                >
                  Update password
                </button>
              </form>
            </div>

             <div
              className={`${view === "done" ? "view center active" : "view center"}`}
              id="v-done"
            >
              <div className="okmark">{CHECK_SVG}</div>
              <h1>Password updated</h1>
              <p className="sub">Sign in with your new password to continue.</p>
              <button
                type="button"
                className="back"
                aria-label="Back"
                title="Back"
                onClick={() => showView("login")}
              >
                {BACK_SVG} Back
              </button>
            </div>
          </div>
          <footer className="foot">
            AI-generated study aid. Not medical advice.
          </footer>
        </section>

        <aside className="art" aria-hidden="true">
          {ART_SVG}
          <div className="cap">
            <p>Ask questions and take mock tests grounded in your own PDFs.</p>
            {ECG_BOTTOM_SVG}
          </div>
        </aside>
      </main>
    </div>
  );
}
