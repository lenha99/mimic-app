import type { NextConfig } from "next";

type Has = { type: "cookie" | "header"; key: string; value: string };

/**
 * 손님 언어 — `/x` 를 `/ko/x` · `/en/x` 로. lib/i18n 의 pickLang 과 같은 순서로, 먼저 맞는 줄이 이긴다.
 * proxy.ts 가 하던 일인데 화면마다 함수가 돌아 CPU 를 먹었다. 여기 규칙은 CDN 이 처리해 CPU 0.
 * proxy 가 이미 바꾼 주소(/ko/…)는 PAGE 에서 빠져 두 번 바뀌지 않는다.
 */
const LANG_RULES: { lang: "ko" | "en"; has?: Has[] }[] = [
  { lang: "ko", has: [{ type: "cookie", key: "mimic_lang", value: "ko" }] },
  { lang: "en", has: [{ type: "cookie", key: "mimic_lang", value: "en" }] },
  { lang: "ko", has: [{ type: "header", key: "accept-language", value: "\\s*[kK][oO].*" }] },
  { lang: "en", has: [{ type: "header", key: "accept-language", value: "\\s*[^,\\s].*" }] },
  { lang: "ko" },
];
/** 화면 주소만 — API·로그인 콜백·내부 주소·확장자 있는 파일은 그대로 지나간다(proxy 의 isPage). */
const PAGE = "/:path((?!api$|api/|auth/|_next/|_vercel/|ko$|ko/|en$|en/)(?!.*\\.[A-Za-z0-9]+$).+)";

const nextConfig: NextConfig = {
  async rewrites() {
    return {
      beforeFiles: LANG_RULES.flatMap(({ lang, has }) => [
        { source: "/", destination: `/${lang}`, has },
        { source: PAGE, destination: `/${lang}/:path`, has },
      ]),
      afterFiles: [],
      fallback: [],
    };
  },
  // 브라우저 안 페이지 캐시 — 기본 5분이면 방금 올린 목소리가 홈·갤러리에 5분 늦게 뜬다(11/4). 30초로.
  experimental: { staleTimes: { static: 30 } },
  // 서비스 워커는 브라우저가 캐시하면 고친 게 안 퍼진다. 항상 새로 받게 한다.
  // 예전 밈 랭킹·투표는 주간 챌린지의 블라인드 배틀로 합쳤다. 공유된 옛 링크가 404 가 되지 않게.
  async redirects() {
    return [
      { source: "/rank", destination: "/weekly", permanent: false },
      { source: "/vote", destination: "/weekly", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
    ];
  },
};

export default nextConfig;
