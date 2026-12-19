"use client";

import { useEffect, useState } from "react";
import { detectInstallEnv, openInBrowser, promptInstall, subscribeInstallPrompt, type InstallEnv } from "@/lib/install";
import styles from "./install-banner.module.css";
import { useT } from "@/components/lang";
import { track } from "@/lib/track";

const DISMISS_KEY = "mimic:install-dismissed";
const DISMISS_FOR = 14 * 86_400_000;

/**
 * "앱으로 설치" — 한 줄(bar) · 큰 카드(card, 결과 화면) · 맨 위 큰 판(hero, 인스타에서 막 넘어온 크롬).
 *
 * 누르면 그 자리에서 끝낸다(12/20). 예전엔 크롬이 설치 창을 아직 안 줬으면 /install 안내 페이지로 보냈는데,
 * 인스타 → 크롬 → 안내 페이지 → 메뉴로 단계가 늘어 대부분 거기서 그만뒀다(설치 버튼 45명 → 설치 13명).
 *  - 크롬이 설치 창을 줬으면 바로 띄운다
 *  - 아직이면(크롬은 페이지를 조금 써야 창을 준다) 같은 자리에 "⋮ → 앱 설치" 두 줄을 펼치고, 창이 준비되면 버튼이 다시 바로 설치가 된다
 *  - 아이폰은 공유 → 홈 화면에 추가 두 줄
 *  - 크롬이 아닌 안드로이드 브라우저·앱 안 브라우저는 크롬으로 보낸다
 * 이미 설치해서 연 경우와 데스크톱에선 그리지 않는다. 닫으면 자리마다(dismissKey) 2주 동안 안 보인다.
 */
/** skipInapp: 앱 안 브라우저면 그리지 않는다(그 자리엔 InappBar 가 있다). */
export function InstallBanner({
  note,
  skipInapp,
  variant = "bar",
  place = "home",
  dismissKey = DISMISS_KEY,
  heading,
  skipLabel,
}: {
  note?: string;
  skipInapp?: boolean;
  variant?: "bar" | "card" | "hero";
  place?: string;
  dismissKey?: string;
  heading?: string;
  /** hero 아래 작은 "그냥 하기" 글자. 누르면 닫힌다. */
  skipLabel?: string;
} = {}) {
  const t = useT();
  const [env, setEnv] = useState<InstallEnv | null>(null);
  const [canPrompt, setCanPrompt] = useState(false);
  const [help, setHelp] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const e = detectInstallEnv();
    if (e.kind === "installed" || e.kind === "desktop" || (skipInapp && e.kind === "inapp") || dismissedRecently(dismissKey)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEnv(e);
    const off = subscribeInstallPrompt(setCanPrompt);
    const installed = () => setDone(true);
    window.addEventListener("appinstalled", installed);
    return () => {
      off();
      window.removeEventListener("appinstalled", installed);
    };
  }, [skipInapp, dismissKey]);

  if (!env) return null;

  const close = () => {
    try {
      localStorage.setItem(dismissKey, String(Date.now()));
    } catch {
      // 저장이 막힌 브라우저면 이번 화면에서만 닫는다.
    }
    setEnv(null);
  };

  if (done) {
    return (
      <div className={`${styles.bar} ${variant !== "bar" ? styles.card : ""}`}>
        <p className={styles.done}>
          ✅ {t("설치됐어요! 홈 화면의 MIMIC 아이콘으로 열면 순위가 그대로예요", "Installed! Open MIMIC from your home screen — your rank is there")}
        </p>
      </div>
    );
  }

  const chromeOk = !(env.kind === "android" && !env.chrome) && env.kind !== "inapp";
  const tap = async () => {
    track("install_tap", { via: `${place}.${env.kind}`.slice(0, 16) });
    if (canPrompt && chromeOk) {
      const outcome = await promptInstall();
      if (outcome === "accepted") setDone(true);
      return;
    }
    // 크롬이 아닌 곳은 크롬으로 — 삼성 인터넷 등이 만든 설치 파일은 Play 프로텍트가 막는 일이 있다.
    if (env.kind === "inapp" || (env.kind === "android" && !env.chrome)) {
      if (openInBrowser(env)) return;
    }
    setHelp(true);
    track("install_help", { via: `${place}.${env.kind}`.slice(0, 16) });
  };

  const label =
    heading ??
    (env.kind === "inapp"
      ? t("브라우저로 열어서 앱처럼 설치하기", "Open in browser & install as an app")
      : t("홈 화면에 앱으로 설치하기", "Install on your home screen"));
  const goLabel = canPrompt && chromeOk ? t("설치", "Install") : help ? t("다시", "Retry") : t("설치", "Install");

  const steps = help && (
    <ol className={styles.help}>
      {env.kind === "ios" ? (
        <>
          <li>{t("화면 아래 공유 버튼 ⬆️", "Tap Share ⬆️ at the bottom")}</li>
          <li>{t("'홈 화면에 추가' → 오른쪽 위 '추가'", "'Add to Home Screen' → Add")}</li>
        </>
      ) : env.kind === "inapp" ? (
        <li>{t(`오른쪽 위 ⋯ → "외부 브라우저에서 열기" 후 다시 '설치'`, `Tap ⋯ → "Open in external browser", then Install`)}</li>
      ) : (
        <>
          <li>{t("오른쪽 위 ⋮ 메뉴", "Tap ⋮ (top right)")}</li>
          <li>{t("'앱 설치' (없으면 '홈 화면에 추가')", "'Install app' (or 'Add to Home screen')")}</li>
          <li className={styles.helpNote}>{t("잠깐 둘러보면 위 버튼이 바로 설치로 바뀌어요", "After a moment, the button above installs directly")}</li>
        </>
      )}
    </ol>
  );

  if (variant === "hero") {
    return (
      <div className={styles.hero}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" width={60} height={60} className={styles.heroIcon} />
        <b className={styles.heroTitle}>{label}</b>
        {note && <small className={styles.heroNote}>{note}</small>}
        <button type="button" className={styles.heroGo} onClick={() => void tap()}>
          {canPrompt && chromeOk ? t("지금 설치하기", "Install now") : t("설치하기", "Install")}
        </button>
        {steps}
        <button type="button" className={styles.heroSkip} onClick={close}>
          {skipLabel ?? t("설치 안 하고 계속하기", "Continue without installing")}
        </button>
      </div>
    );
  }

  return (
    <div className={`${styles.bar} ${variant === "card" ? styles.card : ""}`}>
      <button type="button" className={styles.main} onClick={() => void tap()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" width={36} height={36} className={styles.icon} />
        <span className={styles.text}>
          <b>{label}</b>
          <small>{note ?? t("아이콘 한 번 탭이면 바로 도전 · 무료", "One tap to play · free")}</small>
        </span>
        <span className={styles.go}>{goLabel}</span>
      </button>
      <button type="button" className={styles.close} onClick={close} aria-label={t("닫기", "Close")}>
        ×
      </button>
      {steps}
    </div>
  );
}

function dismissedRecently(key: string): boolean {
  // 앱 안 브라우저에서 "설치하러" 넘어온 길(?cid=)이면 예전에 닫았어도 보여 준다.
  if (new URLSearchParams(location.search).has("cid")) return false;
  try {
    const at = Number(localStorage.getItem(key));
    return Boolean(at) && Date.now() - at < DISMISS_FOR;
  } catch {
    return false;
  }
}

/** 앱 안 브라우저에서 "크롬으로 열기"로 막 넘어온 길인지(30분 안). 맨 위에 큰 설치 판을 띄울 때 쓴다. */
export function arrivedFromInapp(): boolean {
  try {
    const q = new URLSearchParams(location.search);
    const at = parseInt(q.get("cidt") ?? "", 36);
    if (!q.get("cid") || !Number.isFinite(at) || Math.abs(Date.now() - at) > 30 * 60_000) return false;
    const e = detectInstallEnv();
    return e.kind === "android" || e.kind === "ios";
  } catch {
    return false;
  }
}
