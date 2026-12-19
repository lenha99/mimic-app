"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/components/lang";
import { useViewer } from "@/components/viewer";
import { detectInstallEnv } from "@/lib/install";
import { track } from "@/lib/track";

/**
 * 설치한 앱으로 연 손님에게 — "로그인하고 기록 지키기"(12/20).
 * 설치까지 한 사람은 다시 올 사람이다. 로그인해 두면 폰을 바꿔도 이름·순위가 남고 알림도 받는다.
 * 아이폰 홈 화면 앱은 사파리와 저장소가 달라 로그인 말고는 기록을 이을 길이 없다.
 * 브라우저(설치 전)에서는 안 띄운다 — 거기선 설치가 먼저다.
 */
export function AppLoginCard({ place, next = "/ear" }: { place: string; next?: string }) {
  const t = useT();
  const viewer = useViewer();
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInstalled(detectInstallEnv().kind === "installed");
  }, []);

  if (!installed || !viewer || viewer.loggedIn) return null;
  return (
    <Link
      href={`/login?next=${encodeURIComponent(next)}`}
      onClick={() => track("app_login_tap", { via: place })}
      style={card}
    >
      <span style={{ fontSize: 26 }} aria-hidden="true">
        🔐
      </span>
      <span style={{ display: "grid", gap: 2, flex: 1, minWidth: 0 }}>
        <b style={{ fontSize: 15 }}>{t("로그인하고 내 기록 지키기", "Log in to keep your record")}</b>
        <small style={{ fontSize: 12.5, color: "var(--ash)", wordBreak: "keep-all" }}>
          {t("폰을 바꿔도 이름·순위 그대로 · 카카오로 3초", "Same name & rank on any phone · 3 seconds")}
        </small>
      </span>
      <span style={go}>{t("로그인", "Log in")}</span>
    </Link>
  );
}

const card: React.CSSProperties = {
  width: "100%",
  display: "flex",
  alignItems: "center",
  gap: 12,
  padding: "14px 14px",
  borderRadius: 18,
  border: "1px solid rgba(255, 201, 60, 0.45)",
  background: "linear-gradient(120deg, rgba(255, 201, 60, 0.18), rgba(255, 122, 69, 0.08) 70%), var(--panel)",
  color: "var(--white)",
  textAlign: "left",
  textDecoration: "none",
};
const go: React.CSSProperties = {
  flex: "none",
  padding: "8px 14px",
  borderRadius: 14,
  background: "var(--volt)",
  color: "var(--on-accent, var(--stage))",
  fontSize: 14,
  fontWeight: 800,
};
