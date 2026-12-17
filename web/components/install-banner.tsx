"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { detectInstallEnv, promptInstall, subscribeInstallPrompt, type InstallEnv } from "@/lib/install";
import styles from "./install-banner.module.css";
import { useT } from "@/components/lang";
import { track } from "@/lib/track";

const DISMISS_KEY = "mimic:install-dismissed";
const DISMISS_FOR = 14 * 86_400_000;

/**
 * 홈 맨 위 한 줄 — "앱으로 설치". 안드로이드 크롬이면 그 자리에서 설치 창을 띄우고,
 * 나머지는 /install 안내로 보낸다. 닫으면 2주 동안 안 보인다.
 * 이미 설치해서 연 경우와 데스크톱에선 그리지 않는다.
 */
/** skipInapp: 앱 안 브라우저면 그리지 않는다(그 자리엔 InappBar 가 있다). */
/**
 * variant="card": 결과 화면 같은 "지금 설치할 이유가 생긴" 자리에 크게(12/18). 닫기는 자리마다 따로(dismissKey) —
 * 홈에서 한 번 닫았다고 결과 화면에서까지 사라지면 안 된다.
 */
export function InstallBanner({
  note,
  skipInapp,
  variant = "bar",
  place = "home",
  dismissKey = DISMISS_KEY,
  heading,
}: { note?: string; skipInapp?: boolean; variant?: "bar" | "card"; place?: string; dismissKey?: string; heading?: string } = {}) {
  const t = useT();
  const [env, setEnv] = useState<InstallEnv | null>(null);
  const [canPrompt, setCanPrompt] = useState(false);

  useEffect(() => {
    const e = detectInstallEnv();
    if (e.kind === "installed" || e.kind === "desktop" || (skipInapp && e.kind === "inapp") || dismissedRecently(dismissKey)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEnv(e);
    return subscribeInstallPrompt(setCanPrompt);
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

  const tap = () => track("install_tap", { via: `${place}.${env.kind}`.slice(0, 16) });
  const label = heading ??
    (env.kind === "inapp"
      ? t("브라우저로 열어서 앱처럼 설치하기", "Open in browser & install as an app")
      : t("홈 화면에 앱으로 설치하기", "Install on your home screen"));
  const body = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192.png" alt="" width={36} height={36} className={styles.icon} />
      <span className={styles.text}>
        <b>{label}</b>
        <small>{note ?? t("아이콘 한 번 탭이면 바로 도전 · 무료", "One tap to play · free")}</small>
      </span>
      <span className={styles.go}>{t("설치", "Install")}</span>
    </>
  );

  return (
    <div className={`${styles.bar} ${variant === "card" ? styles.card : ""}`}>
      {/* 크롬이 아닌 안드로이드 브라우저는 그 자리에서 설치시키지 않는다 — /install 이 크롬으로 보낸다. */}
      {canPrompt && !(env.kind === "android" && !env.chrome) ? (
        <button
          type="button"
          className={styles.main}
          onClick={async () => {
            tap();
            if ((await promptInstall()) === "accepted") setEnv(null);
          }}
        >
          {body}
        </button>
      ) : (
        <Link href="/install" className={styles.main} onClick={tap}>
          {body}
        </Link>
      )}
      <button type="button" className={styles.close} onClick={close} aria-label={t("닫기", "Close")}>
        ×
      </button>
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
