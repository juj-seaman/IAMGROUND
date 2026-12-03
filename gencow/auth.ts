/**
 * gencow/auth.ts
 *
 * Auth 설정 파일. 이 파일을 수정하여 인증 동작을 커스터마이즈할 수 있습니다.
 * shadcn처럼 이 파일은 사용자가 소유합니다 — 자유롭게 수정하세요.
 * 생성된 schema-auth.gen.ts는 직접 수정하지 마세요. 앱 소유 schema를
 * 연결할 때는 재내보내기 또는 별도 schema fork 중 하나만 사용하고,
 * fork한 뒤에는 이후 codegen 변경을 직접 병합해야 합니다.
 * Google clientSecret은 backend 환경변수로만 설정하고 브라우저에 노출하지 마세요.
 *
 * @example Email Verification 활성화:
 *   1. `pnpm add resend`
 *   2. 아래 emailVerification 블록 주석 해제
 *   3. `gencow env set RESEND_API_KEY re_xxxx`
 *
 * @see https://docs.gencow.com/auth
 */
import { defineAuth } from "@gencow/core";

export default defineAuth({
  // This is an internal administrator-only file cabinet. Do not allow public
  // self-signup to claim one of the server-side allowlisted administrator emails.
  betterAuth: (defaults) => ({
    ...defaults,
    emailAndPassword: {
      ...(defaults.emailAndPassword ?? {}),
      disableSignUp: true,
    },
  }),
  // ── Custom User Fields (선택) ──────────────────────
  // `gencow codegen`이 이 설정을 읽어 gencow/generated/schema-auth.gen.ts를 재생성합니다.
  // role 같은 app-owned 필드는 기본적으로 signup input에서 받을 수 없습니다.
  //
  // user: {
  //     additionalFields: {
  //         role: { type: "text", default: "user" },
  //     },
  // },
  //
  // ── better-auth Plugins / Options (선택) ───────────────
  // better-auth 플러그인을 추가하면 `gencow codegen`이 플러그인 스키마까지 반영합니다.
  //
  // betterAuth: (defaults) => ({
  //     ...defaults,
  //     plugins: [
  //         ...((defaults.plugins as unknown[]) ?? []),
  //         // better-auth plugin instances
  //     ],
  // }),
  // ── Email Verification (선택) ──────────────────────
  // 아래 주석을 해제하면 가입 시 이메일 인증이 활성화됩니다.
  //
  // emailVerification: {
  //     sendVerificationEmail: async ({ user, url }) => {
  //         const { Resend } = await import("resend");
  //         const resend = new Resend(process.env.RESEND_API_KEY);
  //         await resend.emails.send({
  //             from: "noreply@yourapp.com",
  //             to: user.email,
  //             subject: "이메일 인증",
  //             html: `<a href="${url}">인증하기</a>`,
  //         });
  //     },
  // },
  // ── Google SSO (선택) ───────────────────────────────
  // 빠른 설정은 `gencow add sso`를 사용하세요.
  // 구현은 better-auth native socialProviders.google을 사용합니다.
  //
  // Google Cloud Console에는 backend callback URL을 등록하세요:
  // https://your-app.gencow.app/api/auth/callback/google
  // Frontend와 backend 도메인이 다르면 APP_PUBLIC_DOMAIN=your-frontend.com 또는 oauth.callbackURL도 설정하세요.
  //
  // oauth: {
  //   callbackURL: "https://your-frontend.com/auth/callback",
  //   allowedCallbackURLs: ["http://localhost:3000/auth/callback"],
  // },
  //
  // socialProviders: {
  //   google: {
  //     clientId: process.env.GOOGLE_CLIENT_ID!,
  //     clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
  //   },
  // },
  //
  // Kakao/Naver/Apple/GitHub는 후속 provider expansion 범위입니다.
});
