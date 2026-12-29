"use client";

import { useEffect, useState } from "react";
import { Coco } from "@/components/brand/coco";
import { FxBurst } from "@/components/gift/fx";
import styles from "@/components/gift/gift.module.css";
import { MyCoco } from "@/components/gift/my-coco";
import { GiftOpener } from "@/components/gift/opener";
import { useLang, useT } from "@/components/lang";
import { useViewer } from "@/components/viewer";
import { ACCOUNT, BANK, HOLDER, SHOWN } from "@/components/support-card";
import { clientId, mergeCarriedId } from "@/lib/client-id";
import { enablePush, pushState, readPrefs, type PushState } from "@/lib/push-client";
import {
  equip,
  giftLabel,
  isEquipped,
  jackpotChance,
  loadSent,
  loadSupport,
  markGiftSeen,
  PLANS,
  planFor,
  saveSent,
  saveSupport,
  seenGifts,
  unopened,
  type OwnedId,
  type Sent,
  type SupportStatus,
} from "@/lib/support";
import { track } from "@/lib/track";

/**
 * 코코 간식 사 주기 — 결과 화면의 후원 카드(12/27, 12/30 잭팟 개편). 인스타 스토리 버튼 바로 위.
 * 결과 화면마다 띄우고, 기분 좋은 판(새 기록·친구 이김·지난 판보다 오름)엔 loud — 크게.
 *
 *  ask     잭팟 선물 셋을 눌러 미리 본다 → 사 주기
 *  account 금액 고르기(잭팟 확률이 같이 바뀜) → 후원 코드를 입금자명에 → 계좌 → "보냈어요"
 *  wait    보냄 → 코코가 확인 중 → 상자 도착, 어디까지 왔는지 + 도착 알림 켜기
 *  gift    운영자가 /admin/support 에서 승인하면 상자 열기(GiftOpener)
 *  fan     받은 꾸미기 켜고 끄기 · 남은 목숨 · 또 사 주기
 *
 * giftOnly: gift·wait 일 때만 보인다(음감 게임 첫 화면 · 나 탭 — 선물을 찾아 헤매지 않게).
 * /ear?gift=demo 는 저장 없이 상자 여는 화면만 보여 준다(운영자 미리 보기).
 * 닫으면 하루 동안 안 띄운다. 코드 표(마이그레이션 42)가 없으면 계좌만 보여 준다.
 */
const KEY = "mimic:support";
const DAY = 86_400_000;
/** 상태를 새로 받는 간격 — 보내고 기다리는 중이면 30초, 아니면 10분 */
const REFRESH_MS = 10 * 60_000;
const WAIT_REFRESH_MS = 30_000;
/** 보냈다고 하고 이만큼 지나도 안 오면(입금이 없었던 것) 기다리는 화면을 거둔다 */
const WAIT_MAX_MS = 3 * DAY;
const DEMO = ["lives:10", "item:coco_rainbow", "lives:100", "item:fx_money", "item:coco_gold"];
const PRIZES = ["lives:100", "item:coco_gold", "item:fx_money"];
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

type Step = "ask" | "account" | "wait" | "gift" | "fan";

const waitingFor = (s: SupportStatus | null): Sent | null => {
  const sent = loadSent();
  return sent && sent.times === (s?.times ?? 0) && Date.now() - sent.at < WAIT_MAX_MS ? sent : null;
};

export function CocoTreat({ loud, place, giftOnly = false }: { loud: boolean; place: string; giftOnly?: boolean }) {
  const t = useT();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("ask");
  const [status, setStatus] = useState<SupportStatus | null>(null);
  const [copied, setCopied] = useState<"" | "account" | "code">("");
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState(PLANS[1].min);
  const [preview, setPreview] = useState<{ gift: string; n: number } | null>(null);
  /** 여는 중인 상자들 */
  const [opening, setOpening] = useState<string[] | null>(null);
  const [demo, setDemo] = useState(false);
  const [, redraw] = useState(0);
  const via = `${place}.${loud ? "loud" : "quiet"}`;
  const viewer = useViewer();
  /** 로그인 여부를 알 때까지(null) 기다린다 — 다른 폰에서 후원한 계정이면 서버에 물어야 해서 */
  const loggedIn = viewer === null ? null : viewer.loggedIn;

  useEffect(() => {
    if (loggedIn === null) return;
    const query = new URLSearchParams(location.search);
    if (giftOnly && query.get("gift") === "demo") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDemo(true);
      setOpening(DEMO);
      return;
    }
    const local = loadSupport();
    const show = (s: SupportStatus | null) => {
      const next: Step = s && unopened(s, seenGifts()).length ? "gift" : waitingFor(s) ? "wait" : s && s.times > 0 ? "fan" : "ask";
      if (giftOnly && next !== "gift" && next !== "wait") return;
      if (next === "ask" && hiddenUntil() > Date.now()) return;
      setStatus(s);
      setStep(next);
      setOpen(true);
      if (next === "gift") track("support_gift_view", { via });
      else if (!giftOnly) track("support_view", { via });
    };
    // 서버에 묻는 건 코드를 받아 둔 사람, 또는 이 기기에 기록이 없는 로그인 계정·인스타에서 막 넘어온 사람(탭당 한 번) —
    // 모든 결과 화면에서 부르면 서버 일이 는다.
    const askOnce = !local && (loggedIn || query.has("cid")) && !sessionStorage.getItem(CHECKED);
    const every = waitingFor(local) ? WAIT_REFRESH_MS : REFRESH_MS;
    if ((!local && !askOnce) || (local && Date.now() - local.at < every)) {
      show(local);
      return;
    }
    if (askOnce) sessionStorage.setItem(CHECKED, "1");
    let alive = true;
    mergeCarriedId()
      .then(() => fetch(`/api/support?client=${clientId()}`, { cache: "no-store" }))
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
    // 화면이 뜰 때(로그인 여부를 안 뒤) 한 번
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn]);

  const closeGift = () => {
    setOpening(null);
    if (demo || !status) return;
    markGiftSeen(status.times, opening ?? []);
    saveSent(null);
    setStep("fan");
    if (giftOnly) setOpen(false);
  };
  if (opening) return <GiftOpener gifts={opening} onDone={closeGift} />;
  if (!open) return null;

  const first = !status?.times;

  const getCode = async () => {
    track("support_tap", { via });
    setPreview(null);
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

  const sentIt = () => {
    if (!status) return;
    track("support_sent", { via: String(amount) });
    saveSent({ amount, at: Date.now(), times: status.times });
    setStep("wait");
    // 운영자 폰에 알린다. 실패해도 입금 내역의 코드로 확인할 수 있으니 기다리는 화면은 그대로 둔다.
    void fetch("/api/support", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client: clientId(), action: "sent", amount }),
      keepalive: true,
    }).catch(() => {});
  };

  const dismiss = () => {
    track("support_close", { via: `${via}.${step}` });
    hideFor(DAY);
    setOpen(false);
  };

  const openGift = () => {
    if (!status) return;
    const gifts = unopened(status, seenGifts());
    if (!gifts.length) return;
    track("support_gift", { via: gifts.join("+").slice(0, 60) });
    setOpening(gifts);
  };

  const tryPrize = (gift: string) => {
    track("support_preview", { via: gift });
    setPreview((p) => ({ gift, n: (p?.n ?? 0) + 1 }));
  };

  /* 선물 도착 --------------------------------------------------------------------- */
  if (step === "gift" && status) {
    const n = unopened(status, seenGifts()).length;
    return (
      <div style={{ ...card, ...loudCard }}>
        <div style={row}>
          <MyCoco mood="wow" size={60} />
          <span style={{ display: "grid", gap: 2, flex: 1, minWidth: 0 }}>
            <b style={{ fontSize: 17 }}>{t(`🎁 선물 상자 ${n}개 도착!`, `🎁 ${n} gift box${n > 1 ? "es" : ""} for you!`)}</b>
            <small style={sub}>{t("후원 고마워요. 안에 뭐가 들었을까요?", "Thank you! What could be inside?")}</small>
          </span>
          <button type="button" style={go} onClick={openGift}>
            {t("열기", "Open")}
          </button>
        </div>
      </div>
    );
  }

  /* 보내고 기다리는 중 -------------------------------------------------------------- */
  if (step === "wait") {
    return (
      <div style={{ ...card, ...loudCard }}>
        <div style={row}>
          <MyCoco mood="happy" size={52} />
          <span style={{ display: "grid", gap: 2, flex: 1, minWidth: 0 }}>
            <b style={{ fontSize: 16 }}>{t("고마워요! 선물 준비 중이에요", "Thank you! Your gift is on its way")}</b>
            <small style={sub}>{t("24시간 안에 이 자리와 게임 첫 화면에 상자가 떠요", "Within 24 hours a box appears here and on the game's first screen")}</small>
          </span>
        </div>
        <ol className={styles.steps}>
          <li>
            <span>✓</span>
            {t("보냈어요", "Sent")}
          </li>
          <li className={styles.now}>
            <span>👀</span>
            {t("코코가 확인 중", "Coco is checking")}
          </li>
          <li>
            <span>🎁</span>
            {t("상자 도착", "Box arrives")}
          </li>
        </ol>
        <GiftAlert />
        {!giftOnly && (
          <button type="button" style={textBtn} onClick={() => setStep("account")}>
            {t("계좌·코드 다시 보기", "Show the account and code again")}
          </button>
        )}
      </div>
    );
  }

  /* 후원자 ------------------------------------------------------------------------ */
  if (step === "fan" && status) {
    return (
      <div style={card}>
        <div style={row}>
          <MyCoco mood="happy" size={46} />
          <span style={{ display: "grid", gap: 2, flex: 1, minWidth: 0 }}>
            <b style={{ fontSize: 14 }}>🍪 {t("코코 후원자", "Coco supporter")}</b>
            <small style={sub}>
              {status.lives > 0
                ? t(`❤️ 목숨 ${status.lives}개 남음 · 다 떨어졌을 때 한 판에 하나씩`, `❤️ ${status.lives} lives left · one per run when you run out`)
                : t("코코가 계속 노래할 수 있어요, 고마워요!", "Coco keeps singing thanks to you!")}
            </small>
          </span>
          <button type="button" style={ghost} onClick={() => void getCode()}>
            {t("또 사 주기", "Treat again")}
          </button>
        </div>
        {status.skins.length > 0 && (
          <div className={styles.items}>
            {status.skins.map((id: OwnedId) => {
              const on = isEquipped(id);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  className={`${styles.item} ${on ? styles.itemOn : ""}`}
                  onClick={() => {
                    equip(id, !on);
                    track("support_equip", { via: `${id}.${on ? "off" : "on"}` });
                    redraw((n) => n + 1);
                  }}
                >
                  {giftLabel(id.includes("_") ? `item:${id}` : `skin:${id}`, lang)} {on ? t("켜짐", "on") : t("꺼짐", "off")}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  /* 사 주기 → 금액 · 계좌 · 코드 ------------------------------------------------------ */
  const plan = planFor(amount);
  const cocoSize = loud ? 64 : 50;
  return (
    <div style={loud || step === "account" ? { ...card, ...loudCard } : card}>
      <div style={row}>
        <span style={{ position: "relative", flex: "none", lineHeight: 0 }}>
          {preview?.gift === "item:coco_gold" ? <Coco mood="wow" size={cocoSize} look="gold" /> : <MyCoco mood={loud || preview ? "wow" : "happy"} size={cocoSize} />}
          {preview && preview.gift !== "item:coco_gold" && <FxBurst key={preview.n} kind={preview.gift === "item:fx_money" ? "money" : "hearts"} count={18} />}
        </span>
        <span style={{ display: "grid", gap: 2, flex: 1, minWidth: 0 }}>
          <b style={{ fontSize: loud ? 17 : 15 }}>
            {loud ? t("기록 올랐다! 코코한테 간식 하나? 🍪", "Nice run! Treat Coco? 🍪") : t("코코가 계속 노래할 수 있게 도와주세요 🍪", "Help Coco keep singing 🍪")}
          </b>
          <small style={sub}>{t("100원 이상 후원하면 랜덤 선물! 🎁", "Support from 100 won — get a random gift! 🎁")}</small>
        </span>
        <button type="button" aria-label={t("닫기", "Close")} style={close} onClick={dismiss}>
          ×
        </button>
      </div>

      {step === "ask" && (
        <>
          <div className={styles.prizes}>
            {PRIZES.map((g) => {
              const label = giftLabel(g, lang);
              const cut = label.indexOf(" ");
              return (
                <button key={g} type="button" className={`${styles.prize} ${preview?.gift === g ? styles.prizeOn : ""}`} onClick={() => tryPrize(g)}>
                  <span>{label.slice(0, cut)}</span>
                  {label.slice(cut + 1)}
                </button>
              );
            })}
          </div>
          <button type="button" style={{ ...go, padding: "12px 14px", fontSize: 15 }} onClick={() => void getCode()}>
            {t("간식 사 주고 상자 열기", "Treat Coco and open a box")}
          </button>
        </>
      )}

      {step === "account" && (
        <div style={{ display: "grid", gap: 10 }}>
          <div className={styles.amounts} role="group" aria-label={t("금액 고르기", "Choose an amount")}>
            {PLANS.map((p) => (
              <button
                key={p.min}
                type="button"
                aria-pressed={amount === p.min}
                className={`${styles.amount} ${amount === p.min ? styles.amountOn : ""}`}
                onClick={() => {
                  setAmount(p.min);
                  track("support_amount", { via: String(p.min) });
                }}
              >
                {t(`${p.min.toLocaleString()}원`, `₩${p.min.toLocaleString()}`)}
                <small>{t(`상자 ${p.boxes}개`, `${p.boxes} box${p.boxes > 1 ? "es" : ""}`)}</small>
                <small>{p.sure ? t("잭팟 확정", "Jackpot sure") : t(`잭팟 ${jackpotChance(p.min, first)}%`, `Jackpot ${jackpotChance(p.min, first)}%`)}</small>
              </button>
            ))}
          </div>
          <Odds first={first} />
          {status?.code ? (
            <>
              <p style={howTo}>{t("① 입금자명을 이 코드로 바꿔 주세요", "① Use this code as the sender name")}</p>
              <button type="button" style={codeBox} onClick={() => void copy("code")}>
                <b style={{ fontSize: 20, letterSpacing: 1 }}>{status.code}</b>
                <small style={copyTag}>{copied === "code" ? t("✓ 복사됨", "✓ Copied") : t("복사", "Copy")}</small>
              </button>
              <p style={howTo}>{t(`② 이 계좌로 ${amount.toLocaleString()}원을 보내 주세요`, `② Send ₩${amount.toLocaleString()} to this account`)}</p>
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
          {status?.code && (
            <>
              <p style={howTo}>{t(`③ 보낸 뒤 눌러 주세요. 24시간 안에 상자 ${plan.boxes}개가 와요 🎁`, `③ Tap after sending. ${plan.boxes} box${plan.boxes > 1 ? "es" : ""} within 24 hours 🎁`)}</p>
              <button type="button" style={{ ...go, padding: "12px 14px", fontSize: 15 }} onClick={sentIt}>
                {t("보냈어요", "I sent it")}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** 확률 — lib/support PLANS 숫자를 그대로. */
function Odds({ first }: { first: boolean }) {
  const t = useT();
  return (
    <details className={styles.odds}>
      <summary>{t("확률 보기", "See the odds")}</summary>
      <table>
        <thead>
          <tr>
            <th>{t("상자 하나", "Per box")}</th>
            <th>{t("잭팟", "Jackpot")}</th>
            <th>{t("대박", "Big")}</th>
            <th>{t("기본", "Basic")}</th>
          </tr>
        </thead>
        <tbody>
          {PLANS.map((p) => {
            const j = first ? p.first : p.jackpot;
            return (
              <tr key={p.min}>
                <td>{t(`${p.min.toLocaleString()}원부터`, `From ₩${p.min.toLocaleString()}`)}</td>
                <td>{j}%</td>
                <td>{p.big}%</td>
                <td>{100 - j - p.big}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>{t("잭팟: 목숨 100개 · 황금 코코 · 돈벼락", "Jackpot: 100 lives · Golden Coco · Money rain")}</p>
      <p>{t("대박: 목숨 30개 · 무지개 코코 · 불꽃놀이", "Big: 30 lives · Rainbow Coco · Fireworks")}</p>
      <p>{t("기본: 목숨 10개 · 5개", "Basic: 10 or 5 lives")}</p>
      <p>
        {first
          ? t("첫 후원이라 잭팟 확률이 더 높아요. ", "Your first treat has better jackpot odds. ")
          : ""}
        {t(
          "같은 등급 안에서는 똑같은 확률이고, 이미 가진 코코·효과는 다시 안 나와요. 5,000원부터는 잭팟이 하나도 없으면 마지막 상자가 잭팟이 돼요. 하루에 여러 번 보내면 합친 금액으로 열려요.",
          "Gifts in a tier are equally likely, and looks or effects you own won't repeat. From ₩5,000, if no box is a jackpot the last one becomes one. Several transfers in a day count as one total.",
        )}
      </p>
    </details>
  );
}

/** 상자가 오면 폰으로 알려 주기 — 알림을 못 켜는 환경(인스타 안 등)이면 안 보인다. */
function GiftAlert() {
  const t = useT();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    pushState()
      .then((s) => alive && setState(s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  if (state === "on") return <small style={{ ...sub, textAlign: "center" }}>{t("🔔 도착하면 알림으로 알려드려요 (밤 11시~아침 8시엔 안 울려요)", "🔔 We'll notify you when it arrives (not 11pm to 8am)")}</small>;
  if (state !== "off") return null;
  const turnOn = async () => {
    setBusy(true);
    // 선물 소식만 받으려는 사람이다 — 새 목소리 알림은 같이 켜지 않는다.
    const s = await enablePush({ ...readPrefs(), newEntries: false }).catch((): PushState => "off");
    setState(s);
    setBusy(false);
  };
  return (
    <button type="button" style={ghost} disabled={busy} onClick={() => void turnOn()}>
      {busy ? "…" : t("🔔 상자가 오면 알림 받기", "🔔 Notify me when it arrives")}
    </button>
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
const textBtn: React.CSSProperties = { border: 0, background: "none", color: "var(--ash)", fontSize: 12.5, textDecoration: "underline", cursor: "pointer" };
