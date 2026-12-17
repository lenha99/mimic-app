"use client";

import { useEffect, useState } from "react";
import { useT } from "@/components/lang";
import { clientId } from "@/lib/client-id";
import { detectInstallEnv, openInBrowser, type InstallEnv } from "@/lib/install";
import { track } from "@/lib/track";

type Inapp = Extract<InstallEnv, { kind: "inapp" }>;

/**
 * 인스타·카톡 등 앱 안 브라우저에서 첫 화면 맨 위에 띄우는 한 줄(12/17).
 * 앱 안에서는 공유 창·설치가 막히고 기록도 그 앱 안에만 남는다 — 바깥 브라우저로 먼저 내보낸다.
 * 안드로이드·카톡은 버튼 한 번, 아이폰 인스타는 메뉴 위치를 짚어 준다.
 * 주소에 기기값(cid)을 실어 둬서 메뉴로 옮겨 가도 랭킹 기록이 이어진다.
 */
/** href: 바깥 브라우저에서 열 주소. 결과 화면은 결과를 실은 주소(/ear?me=)를 넘겨 판이 이어지게 한다. */
export function InappBar({ href }: { href?: string } = {}) {
  const t = useT();
  const [env, setEnv] = useState<Inapp | null>(null);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const e = detectInstallEnv();
    if (e.kind !== "inapp") return;
    const cid = clientId();
    const u = new URL(location.href);
    if (cid && u.searchParams.get("cid") !== cid) {
      u.searchParams.set("cid", cid);
      history.replaceState(history.state, "", u);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEnv(e);
    track("inapp_bar", { via: `${e.app}.${e.os}` });
  }, []);

  if (!env) return null;
  const browser = env.os === "ios" ? "Safari" : "Chrome";
  const jump = () => {
    track("inapp_open", { via: `${env.app}.${env.os}` });
    if (!openInBrowser(env, href)) setHelp(true);
  };

  return (
    <div style={bar}>
      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.4 }}>
        <b>{t(`${env.app === "kakao" ? "카톡" : "인스타"} 안에서는 랭킹 저장·공유·설치가 막혀요`, "Ranking, sharing and install are blocked in this in-app browser")}</b>
        <br />
        <span style={{ color: "var(--ash)" }}>{t(`${browser}로 열고 → "설치" 버튼을 누르면 앱이 돼요. 기록은 그대로 이어져요`, `Open in ${browser} → tap "Install". Your record carries over`)}</span>
      </p>
      {help ? (
        <p style={{ margin: 0, fontSize: 13, color: "var(--volt)" }}>
          {t(`오른쪽 위 ⋯ 를 누르고 → "외부 브라우저에서 열기"`, `Tap ⋯ (top right) → "Open in external browser"`)}
        </p>
      ) : (
        <button type="button" onClick={jump} style={btn}>
          {t(`${browser}로 열기`, `Open in ${browser}`)}
        </button>
      )}
    </div>
  );
}

const bar: React.CSSProperties = {
  display: "grid",
  gap: 8,
  width: "100%",
  padding: "12px 14px",
  borderRadius: 16,
  border: "1px solid var(--rule)",
  background: "var(--panel)",
  color: "var(--white)",
  textAlign: "left",
};
const btn: React.CSSProperties = {
  padding: "10px 12px",
  borderRadius: 12,
  border: 0,
  background: "var(--volt)",
  color: "var(--on-accent)",
  fontWeight: 800,
  fontSize: 15,
};
