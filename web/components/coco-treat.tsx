"use client";

import { useEffect, useState } from "react";
import { Coco } from "@/components/brand/coco";
import { useT } from "@/components/lang";
import { ACCOUNT, BANK, HOLDER, SHOWN } from "@/components/support-card";
import { track } from "@/lib/track";

/**
 * 코코 간식 사 주기 — 결과 화면의 후원 카드(12/27). 계좌는 "나" 탭 후원 카드(support-card)와 같다.
 * 결과 화면마다 작게 띄운다. 기분 좋은 판(새 기록·친구 이김·지난 판보다 오름)엔 loud — 크고 위쪽에.
 * 닫으면 하루, 계좌를 복사했으면 30일 동안 안 띄운다 — 매 판 같은 걸 또 닫게 하지 않게.
 */
const KEY = "mimic:support";
const DAY = 86_400_000;

type Seen = { until?: number };

function read(): Seen {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}") as Seen;
  } catch {
    return {};
  }
}
function write(s: Seen) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // 저장 못 하면 다음에 또 뜰 뿐이다.
  }
}

export function CocoTreat({ loud, place }: { loud: boolean; place: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"ask" | "account" | "copied">("ask");

  useEffect(() => {
    if ((read().until ?? 0) > Date.now()) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(true);
    track("support_view", { via: `${place}.${loud ? "loud" : "quiet"}` });
  }, [loud, place]);

  if (!open) return null;

  const dismiss = () => {
    track("support_close", { via: `${place}.${loud ? "loud" : "quiet"}.${step}` });
    write({ ...read(), until: Date.now() + DAY });
    setOpen(false);
  };
  const copy = async () => {
    // 복사가 실제로 됐을 때만 센다 — 클립보드가 막히고 대신 띄운 창도 취소하면 안 센다.
    let ok = false;
    try {
      await navigator.clipboard.writeText(`${BANK} ${ACCOUNT} ${HOLDER}`);
      ok = true;
    } catch {
      ok = window.prompt(t("길게 눌러 복사해 주세요", "Copy this"), `${BANK} ${ACCOUNT}`) !== null;
    }
    if (!ok) return;
    track("support_copy", { via: `${place}.${loud ? "loud" : "quiet"}` });
    write({ ...read(), until: Date.now() + 30 * DAY });
    setStep("copied");
  };

  return (
    <div style={loud ? { ...card, ...loudCard } : card}>
      <div style={row}>
        <Coco mood={loud ? "wow" : "happy"} size={loud ? 60 : 40} />
        <span style={{ display: "grid", gap: 2, flex: 1, minWidth: 0 }}>
          <b style={{ fontSize: loud ? 17 : 14 }}>
            {step === "copied"
              ? t("고마워요! 코코가 냠냠 🍪", "Thank you! Coco says nom 🍪")
              : loud
                ? t("기록 올랐다! 코코한테 간식 하나? 🍪", "Nice run! Treat Coco? 🍪")
                : t("재밌었다면 코코 간식 하나 🍪", "Enjoyed it? Treat Coco 🍪")}
          </b>
          <small style={sub}>
            {step === "copied"
              ? t("계좌를 복사했어요 · 은행 앱에서 보내 주세요", "Account copied · send from your bank app")
              : t("광고 없는 1인 개발 앱 · 1,000원부터", "No ads, made by one person · any amount")}
          </small>
        </span>
        {step === "ask" && (
          <button
            type="button"
            style={go}
            onClick={() => {
              track("support_tap", { via: `${place}.${loud ? "loud" : "quiet"}` });
              setStep("account");
            }}
          >
            {t("사 주기", "Treat")}
          </button>
        )}
        <button type="button" aria-label={t("닫기", "Close")} style={close} onClick={dismiss}>
          ×
        </button>
      </div>
      {step !== "ask" && (
        <button type="button" style={account} onClick={copy}>
          <span>
            {BANK} <b>{SHOWN}</b> {HOLDER}
          </span>
          <small style={{ color: "var(--volt)", fontWeight: 800 }}>{step === "copied" ? t("✓ 복사됨", "✓ Copied") : t("복사", "Copy")}</small>
        </button>
      )}
    </div>
  );
}

const card: React.CSSProperties = {
  width: "100%",
  display: "grid",
  gap: 10,
  padding: "10px 10px 10px 12px",
  borderRadius: 18,
  border: "1px solid rgba(255, 201, 60, 0.45)",
  background: "linear-gradient(120deg, rgba(255, 201, 60, 0.18), rgba(255, 122, 69, 0.08) 70%), var(--panel)",
  color: "var(--white)",
  textAlign: "left",
};
const loudCard: React.CSSProperties = {
  padding: "14px 12px 14px 14px",
  border: "1.5px solid var(--volt)",
  boxShadow: "0 0 0 4px rgba(255, 201, 60, 0.12), 0 8px 24px rgba(255, 160, 40, 0.18)",
};
const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 10 };
const sub: React.CSSProperties = { fontSize: 12.5, color: "var(--ash)", wordBreak: "keep-all" };
const go: React.CSSProperties = {
  flex: "none",
  padding: "8px 14px",
  border: 0,
  borderRadius: 14,
  background: "var(--volt)",
  color: "var(--on-accent, var(--stage))",
  fontSize: 14,
  fontWeight: 800,
  cursor: "pointer",
};
const close: React.CSSProperties = {
  flex: "none",
  width: 28,
  height: 28,
  border: 0,
  background: "transparent",
  color: "var(--ash)",
  fontSize: 20,
  lineHeight: 1,
  cursor: "pointer",
};
const account: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 8,
  padding: "10px 12px",
  borderRadius: 12,
  border: "1px dashed rgba(255, 201, 60, 0.5)",
  background: "rgba(0, 0, 0, 0.2)",
  color: "var(--white)",
  fontSize: 14,
  cursor: "pointer",
};
