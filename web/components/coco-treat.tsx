"use client";

import { useEffect, useRef, useState } from "react";
import { Coco } from "@/components/brand/coco";
import { useLang, useT } from "@/components/lang";
import { useViewer } from "@/components/viewer";
import { ACCOUNT, BANK, HOLDER, SHOWN } from "@/components/support-card";
import { clientId } from "@/lib/client-id";
import { cocoSkinColor, giftLabel, loadSupport, markGiftSeen, saveSupport, seenGifts, type SupportStatus } from "@/lib/support";
import { track } from "@/lib/track";

/**
 * 코코 간식 사 주기 — 결과 화면의 후원 카드(12/27). 인스타 스토리 버튼 바로 위.
 * 결과 화면마다 띄우고, 기분 좋은 판(새 기록·친구 이김·지난 판보다 오름)엔 loud — 크게.
 *
 *  사 주기 → 후원 코드 발급(/api/support) → "입금자명을 코드로 바꿔 보내 주세요" + 계좌
 *  → 운영자가 /admin/support 에서 승인 → 다음 결과 화면에서 🎁 선물 열기(랜덤: 헤드셋 색 · 후원 목숨 3개)
 *  → 그 뒤엔 "🍪 코코 후원자" 작은 카드(또 사 주기 가능)
 *
 * 닫으면 하루 동안 안 띄운다. 코드 표(마이그레이션 42)가 없으면 계좌만 보여 준다.
 */
const KEY = "mimic:support";
const DAY = 86_400_000;
/** 확인 전(코드만 받음)이면 결과 화면 열 때마다, 후원자면 10분에 한 번 상태를 새로 받는다 */
const REFRESH_MS = 10 * 60_000;
const CHECKED = "mimic:support.checked";

function hiddenUntil(): number {
  try {
    return Number(JSON.parse(localStorage.getItem(KEY) || "{}").until ?? 0);
  } catch {
    return 0;
  }
}
function hideFor(ms: number) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ until: Date.now() + ms }));
  } catch {}
}

async function copyText(text: string, fallbackLabel: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return window.prompt(fallbackLabel, text) !== null;
  }
}

type Step = "ask" | "account" | "gift" | "fan";

export function CocoTreat({ loud, place }: { loud: boolean; place: string }) {
  const t = useT();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("ask");
  const [status, setStatus] = useState<SupportStatus | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState<"" | "account" | "code">("");
  const [busy, setBusy] = useState(false);
  const via = `${place}.${loud ? "loud" : "quiet"}`;
  const viewer = useViewer();
  /** 로그인 여부를 알 때까지(null) 기다린다 — 다른 폰에서 후원한 계정이면 서버에 물어야 해서 */
  const loggedIn = viewer === null ? null : viewer.loggedIn;
  const done = useRef(false);

  useEffect(() => {
    if (loggedIn === null || done.current) return;
    done.current = true;
    const local = loadSupport();
    const pick = (s: SupportStatus | null) => {
      if (s && s.times > seenGifts()) return "gift" as const;
      if (s && s.times > 0) return "fan" as const;
      return null;
    };
    const show = (s: SupportStatus | null) => {
      const special = pick(s);
      if (!special && hiddenUntil() > Date.now()) return;
      setStatus(s);
      setStep(special ?? "ask");
      setOpen(true);
      track(special === "gift" ? "support_gift_view" : "support_view", { via });
    };
    // 서버에 묻는 건 코드를 받아 둔 사람, 또는 이 기기에 기록이 없는 로그인 계정(탭당 한 번) —
    // 모든 결과 화면에서 부르면 서버 일이 는다.
    const askAccount = !local && loggedIn && !sessionStorage.getItem(CHECKED);
    if ((!local && !askAccount) || (local && local.times > 0 && Date.now() - local.at < REFRESH_MS)) {
      show(local);
      return;
    }
    if (askAccount) sessionStorage.setItem(CHECKED, "1");
    let alive = true;
    fetch(`/api/support?client=${clientId()}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { status: SupportStatus | null } | null) => {
        if (!alive) return;
        if (j?.status) saveSupport(j.status);
        show(j?.status ?? local);
      })
      .catch(() => alive && show(local));
    return () => {
      alive = false;
    };
    // 결과 화면이 뜰 때(로그인 여부를 안 뒤) 한 번
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn]);

  if (!open) return null;

  const getCode = async () => {
    track("support_tap", { via });
    setStep("account");
    if (status?.code) return;
    setBusy(true);
    try {
      const r = await fetch("/api/support", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client: clientId() }),
      });
      const j = r.ok ? ((await r.json()) as { status: SupportStatus }) : null;
      if (j?.status) {
        saveSupport(j.status);
        setStatus(j.status);
        track("support_code", { via });
      }
    } catch {
      // 코드 없이 계좌만 보여 준다.
    } finally {
      setBusy(false);
    }
  };

  const copy = async (what: "account" | "code") => {
    const text = what === "account" ? `${BANK} ${ACCOUNT} ${HOLDER}` : (status?.code ?? "");
    if (!text) return;
    if (!(await copyText(text, t("길게 눌러 복사해 주세요", "Copy this")))) return;
    track(what === "account" ? "support_copy" : "support_copy_code", { via });
    setCopied(what);
  };

  const dismiss = () => {
    track("support_close", { via: `${via}.${step}` });
    hideFor(DAY);
    setOpen(false);
  };

  const openGift = () => {
    if (!status) return;
    track("support_gift", { via: status.gift });
    markGiftSeen(status.times);
    setRevealed(true);
  };

  const big = loud || step === "gift";
  const skin = typeof window !== "undefined" ? cocoSkinColor() : undefined;

  /* 선물 상자 / 후원자 카드 ------------------------------------------------------- */
  if (step === "gift" && status) {
    return (
      <div style={{ ...card, ...loudCard }}>
        <div style={row}>
          <Coco mood="wow" size={60} headsetColor={revealed ? skin : undefined} />
          <span style={{ display: "grid", gap: 2, flex: 1, minWidth: 0 }}>
            <b style={{ fontSize: 17 }}>{revealed ? t("선물 도착!", "Your gift!") : t("후원 고마워요! 🎁 선물이 왔어요", "Thank you! 🎁 A gift for you")}</b>
            <small style={sub}>
              {revealed
                ? `${giftLabel(status.gift, lang)} · ${t("랭킹 이름 옆엔 🍪", "🍪 next to your rank name")}`
                : t("코코가 랜덤 선물을 골랐어요", "Coco picked a random gift")}
            </small>
          </span>
          {!revealed && (
            <button type="button" style={go} onClick={openGift}>
              {t("열기", "Open")}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (step === "fan" && status) {
    return (
      <div style={card}>
        <div style={row}>
          <Coco mood="happy" size={40} headsetColor={skin} />
          <span style={{ display: "grid", gap: 2, flex: 1, minWidth: 0 }}>
            <b style={{ fontSize: 14 }}>🍪 {t("코코 후원자", "Coco supporter")}</b>
            <small style={sub}>
              {status.lives > 0
                ? t(`후원 목숨 ${status.lives}개 남음 · 목숨이 다 떨어지면 쓸 수 있어요`, `${status.lives} bonus lives left · use when you run out`)
                : t("코코가 계속 노래할 수 있어요, 고마워요!", "Coco keeps singing thanks to you!")}
            </small>
          </span>
          <button type="button" style={ghost} onClick={() => void getCode()}>
            {t("또 사 주기", "Treat again")}
          </button>
        </div>
      </div>
    );
  }

  /* 사 주기 → 계좌·코드 ------------------------------------------------------------ */
  return (
    <div style={big ? { ...card, ...loudCard } : card}>
      <div style={row}>
        <Coco mood={loud ? "wow" : "happy"} size={loud ? 60 : 40} headsetColor={skin} />
        <span style={{ display: "grid", gap: 2, flex: 1, minWidth: 0 }}>
          <b style={{ fontSize: loud ? 17 : 14 }}>
            {loud ? t("기록 올랐다! 코코한테 간식 하나? 🍪", "Nice run! Treat Coco? 🍪") : t("코코가 계속 노래할 수 있게 도와주세요 🍪", "Help Coco keep singing 🍪")}
          </b>
          <small style={sub}>{t("후원하면 랜덤 선물 드림! 🎁 배지·코코 헤드셋·목숨", "Random gift for supporters! 🎁 badge · headset · lives")}</small>
        </span>
        {step === "ask" && (
          <button type="button" style={go} onClick={() => void getCode()}>
            {t("사 주기", "Treat")}
          </button>
        )}
        {step !== "fan" && (
          <button type="button" aria-label={t("닫기", "Close")} style={close} onClick={dismiss}>
            ×
          </button>
        )}
      </div>
      {step === "account" && (
        <div style={{ display: "grid", gap: 8 }}>
          {status?.code ? (
            <>
              <p style={howTo}>
                {t("① 입금자명을 이 코드로 바꿔서 보내 주세요", "① Put this code as the sender name")}
              </p>
              <button type="button" style={codeBox} onClick={() => void copy("code")}>
                <b style={{ fontSize: 20, letterSpacing: 1 }}>{status.code}</b>
                <small style={copyTag}>{copied === "code" ? t("✓ 복사됨", "✓ Copied") : t("복사", "Copy")}</small>
              </button>
              <p style={howTo}>{t("② 아래 계좌로 · 확인되면 다음 판 끝에 선물이 와요", "② Send to this account · your gift arrives after we check")}</p>
            </>
          ) : busy ? (
            <p style={howTo}>{t("코드 만드는 중…", "Making your code…")}</p>
          ) : null}
          <button type="button" style={account} onClick={() => void copy("account")}>
            <span>
              {BANK} <b>{SHOWN}</b> {HOLDER}
            </span>
            <small style={copyTag}>{copied === "account" ? t("✓ 복사됨", "✓ Copied") : t("복사", "Copy")}</small>
          </button>
        </div>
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
const howTo: React.CSSProperties = { margin: 0, fontSize: 13, color: "var(--white)", wordBreak: "keep-all" };
const copyTag: React.CSSProperties = { color: "var(--volt)", fontWeight: 800 };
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
const ghost: React.CSSProperties = {
  ...go,
  background: "transparent",
  border: "1px solid rgba(255, 201, 60, 0.6)",
  color: "var(--volt)",
  fontSize: 13,
  padding: "6px 10px",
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
const codeBox: React.CSSProperties = { ...account, border: "1.5px solid var(--volt)", background: "rgba(255, 201, 60, 0.1)" };
