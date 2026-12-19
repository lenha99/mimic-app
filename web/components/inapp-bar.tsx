"use client";

import { useEffect, useState } from "react";
import { useT } from "@/components/lang";
import { withCarriedId } from "@/lib/client-id";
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
/** name: 랭킹 이름을 정했으면 그 이름으로 부른다("'○○' 기록을 앱에 저장"). */
export function InappBar({ href, name }: { href?: string; name?: string } = {}) {
  const t = useT();
  const [env, setEnv] = useState<Inapp | null>(null);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const e = detectInstallEnv();
    if (e.kind !== "inapp") return;
    // 메뉴로 바깥 브라우저에 옮겨 가도 기록이 이어지게 — 지금 주소에 기기값과 시각을 실어 둔다.
    // 넘긴 시각은 30분만 믿으니(남이 보낸 주소 막기) 오래 머무는 동안 1분마다 새로 찍는다 — 아이폰은 메뉴로 옮겨 간다.
    const stamp = () => history.replaceState(history.state, "", withCarriedId(new URL(location.href)));
    stamp();
    const id = window.setInterval(stamp, 60_000);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEnv(e);
    track("inapp_bar", { via: `${e.app}.${e.os}` });
    return () => window.clearInterval(id);
  }, []);

  if (!env) return null;
  const browser = env.os === "ios" ? "Safari" : "Chrome";
  const where = env.app === "kakao" ? "카톡" : /Instagram/i.test(navigator.userAgent) ? "인스타" : "이 앱";
  const jump = () => {
    track("inapp_open", { via: `${env.app}.${env.os}` });
    if (!openInBrowser(env, href)) setHelp(true);
  };

  return (
    <div style={bar}>
      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>
        <b style={{ fontSize: 15 }}>
          {name
            ? t(`'${name}' 순위를 앱에 저장해 두세요`, `Save '${name}' and your rank in the app`)
            : t("앱으로 하면 내 순위가 저장돼요", "Play in the app to keep your rank")}
        </b>
        <br />
        <span style={{ color: "var(--ash)" }}>
          {t(
            `${where} 안 기록은 사라질 수 있어요. ${browser}에서 설치 한 번이면 아이콘으로 바로 재도전 · 스토리 공유도 바로`,
            `Records here can vanish. Install from ${browser} once — replay in one tap, share stories directly`,
          )}
        </span>
      </p>
      {help ? (
        <p style={{ margin: 0, fontSize: 13, color: "var(--volt)" }}>
          {t(`오른쪽 위 ⋯ 를 누르고 → "외부 브라우저에서 열기"`, `Tap ⋯ (top right) → "Open in external browser"`)}
        </p>
      ) : (
        <button type="button" onClick={jump} style={btn}>
          {t(`${browser}로 열고 앱 설치하기`, `Open in ${browser} & install`)}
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
