"use client";

import { useEffect, useState } from "react";
import { Coco } from "@/components/brand/coco";
import { FxBurst } from "@/components/gift/fx";
import styles from "@/components/gift/gift.module.css";
import { MyCoco } from "@/components/gift/my-coco";
import { GiftOpener } from "@/components/gift/opener";
import { useLang, useT } from "@/components/lang";
import { useViewer } from "@/components/viewer";
import { clientId, mergeCarriedId } from "@/lib/client-id";
import { enablePush, pushState, readPrefs, type PushState } from "@/lib/push-client";
import {
  equip,
  giftLabel,
  isEquipped,
  hasDraft,
  loadSent,
  loadSupport,
  markGiftSeen,
  MAX_AMOUNT,
  MIN_AMOUNT,
  oddsFor,
  saveSent,
  saveSupport,
  seenGifts,
  setDraft,
  unopened,
  type OwnedId,
  type Sent,
  type SupportStatus,
} from "@/lib/support";
import { track } from "@/lib/track";

/**
 * 후원 카드(12/27, 12/30 잭팟 개편, 1/3 "서버 터질 거 같아요" 문구) — 음감 결과의 스토리 버튼 바로 위 · 연습실 결과와 첫 화면.
 * 결과 화면마다 띄우고, 기분 좋은 판(새 기록·친구 이김·지난 판보다 오름)엔 loud — 크게.
 *
 *  ask     잭팟 선물 셋을 눌러 미리 본다 → 보내기
 *  account 토스로 보내기 / 계좌 복사 → 보낸 금액 적고 "보냈어요". 금액 단계는 없다(100원 이상 마음대로).
 *          입금자명 바꾸기는 안 시킨다 — 운영자가 시간·금액으로 맞춘다. 코드는 적고 싶은 사람만
 *  wait    보냄 → 코코가 확인 중 → 상자 도착. 기다리는 중에도 또 보낼 수 있다(금액이 합쳐진다)
 *  gift    운영자가 /admin/support 에서 승인하면 상자 열기(GiftOpener)
 *  fan     받은 꾸미기 켜고 끄기 · 남은 목숨 · 또 보내기
 *
 * 어느 단계에서도 후원 버튼은 사라지지 않는다 — 닫으면 하루 동안 한 줄 버튼으로 줄어들 뿐이다.
 * show="gift": 선물이 왔거나 기다리는 중(또는 계좌만 복사해 두고 돌아왔을 때)만 — 음감 게임 첫 화면 · 나 탭 위쪽
 * show="give": 그 반대일 때만 — 나 탭 아래쪽(위쪽 카드와 겹치지 않게)
 * /ear?gift=demo 는 저장 없이 상자 여는 화면만 보여 준다(운영자 미리 보기).
 */
/** 후원 계좌 */
const BANK = "카카오뱅크";
const ACCOUNT = "3333088303373";
const HOLDER = "권규민";
const SHOWN = "3333-08-8303373";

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

export function CocoTreat({ loud, place, show: only }: { loud: boolean; place: string; show?: "gift" | "give" }) {
  const t = useT();
  const lang = useLang();
  const giftOnly = only === "gift";
  const [open, setOpen] = useState(false);
  const [small, setSmall] = useState(false);
  const [step, setStep] = useState<Step>("ask");
  const [status, setStatus] = useState<SupportStatus | null>(null);
  const [copied, setCopied] = useState<"" | "account" | "code">("");
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState("");
  const [failed, setFailed] = useState(false);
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
      const next: Step = s && unopened(s, seenGifts()).length ? "gift" : hasDraft() ? "account" : waitingFor(s) ? "wait" : s && s.times > 0 ? "fan" : "ask";
      const mine = next === "gift" || next === "wait" || next === "account";
      if (only && mine !== giftOnly) return;
      setSmall(next === "ask" && hiddenUntil() > Date.now());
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
  const pending = waitingFor(status)?.amount ?? 0;
  const amount = Number(typed) || 0;
  const valid = amount >= MIN_AMOUNT && amount <= MAX_AMOUNT;

  /** 후원 줄을 만들거나(처음) 지금 상태를 새로 받는다. 못 받으면 null. */
  const fetchStatus = async (): Promise<SupportStatus | null> => {
    try {
      const r = await fetch("/api/support", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client: clientId() }),
      });
      const j = r.ok ? ((await r.json()) as { status: SupportStatus }) : null;
      if (!j?.status) return null;
      saveSupport(j.status);
      setStatus(j.status);
      return j.status;
    } catch {
      return null;
    }
  };

  const start = async () => {
    track("support_tap", { via });
    setPreview(null);
    setSmall(false);
    setTyped("");
    setFailed(false);
    setCopied("");
    setStep("account");
    const had = Boolean(status?.code);
    const s = await fetchStatus();
    if (s && !had) track("support_code", { via });
    // 그 사이 선물이 와 있었으면 그것부터.
    if (s && unopened(s, seenGifts()).length) setStep("gift");
  };

  const copy = async (what: "account" | "code") => {
    const text = what === "account" ? `${BANK} ${ACCOUNT} ${HOLDER}` : (status?.code ?? "");
    if (!text) return;
    if (what === "account") setDraft(true);
    if (!(await copyText(text, t("길게 눌러 복사해 주세요", "Copy this")))) return;
    track(what === "account" ? "support_copy" : "support_copy_code", { via });
    setCopied(what);
  };

  /** 토스 앱을 계좌가 채워진 채로 연다. 앱이 없어도 이어서 보낼 수 있게 계좌도 복사해 둔다. */
  const openToss = () => {
    setDraft(true);
    track("support_copy", { via: `${via}.toss` });
    void navigator.clipboard?.writeText(`${BANK} ${ACCOUNT} ${HOLDER}`).then(() => setCopied("account"), () => {});
    const q = `send?bank=${encodeURIComponent(BANK)}&accountNo=${ACCOUNT}&origin=qr`;
    location.href = /Android/i.test(navigator.userAgent) ? `intent://${q}#Intent;scheme=supertoss;package=viva.republica.toss;end` : `supertoss://${q}`;
  };

  /** 운영자는 이 기록으로 입금을 맞춘다 — 서버에 적힌 걸 확인한 뒤에만 "기다리는 중"으로 넘어간다. */
  const sentIt = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const s = status ?? (await fetchStatus());
      if (!s) throw new Error("no status");
      const r = await fetch("/api/support", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client: clientId(), action: "sent", amount, more: pending > 0 }),
      });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { amount: number };
      track("support_sent", { via: String(amount) });
      saveSent({ amount: j.amount, at: Date.now(), times: s.times });
      setDraft(false);
      setStep("wait");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const dismiss = () => {
    track("support_close", { via: `${via}.${step}` });
    setDraft(false);
    // 기다리던 사람·후원자는 원래 카드로, 나머지는 하루 동안 한 줄로 줄인다.
    if (pending > 0) return setStep("wait");
    if (giftOnly) return setOpen(false);
    if (!first) return setStep("fan");
    hideFor(DAY);
    setStep("ask");
    setSmall(true);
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
        <button type="button" style={ghost} onClick={() => void start()}>
          {t("🍪 또 보내기", "🍪 Send more")}
        </button>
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
        </div>
        <button type="button" style={bigGo} onClick={() => void start()}>
          {t("🙏 한 번 더 후원하고 상품 받기", "🙏 Chip in again for a prize")}
        </button>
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
  if (small && step === "ask") {
    return (
      <button type="button" style={ghost} onClick={() => setSmall(false)}>
        {t("🙏 서버 살리기 · 후원하고 상품 받기", "🙏 Save the server, get a prize")}
      </button>
    );
  }
  const odds = oddsFor(amount + pending, first);
  const touch = /Android|iPhone|iPad/i.test(navigator.userAgent);
  const cocoSize = loud ? 64 : 50;
  return (
    <div style={loud || step === "account" ? { ...card, ...loudCard } : card}>
      <div style={row}>
        <span style={{ position: "relative", flex: "none", lineHeight: 0 }}>
          {preview?.gift === "item:coco_gold" ? <Coco mood="wow" size={cocoSize} look="gold" /> : <MyCoco mood={loud || preview ? "wow" : "think"} size={cocoSize} />}
          {preview && preview.gift !== "item:coco_gold" && <FxBurst key={preview.n} kind={preview.gift === "item:fx_money" ? "money" : "hearts"} count={18} />}
        </span>
        <span style={{ display: "grid", gap: 2, flex: 1, minWidth: 0 }}>
          <b style={{ fontSize: loud ? 17 : 15, wordBreak: "keep-all" }}>
            {t("서버 터질 거 같아요 ㅜㅠ 제발 후원 좀 해주세요!", "Our server is about to burst 😭 Please chip in!")}
          </b>
          <small style={sub}>{t("상품도 드릴게요 🎁 100원부터, 많이 보낼수록 좋은 상품이 나올 확률이 올라가요", "You get a prize 🎁 from 100 won. The more you send, the better your odds")}</small>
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
          <button type="button" style={bigGo} onClick={() => void start()}>
            {t("후원하고 상품 받기 🎁", "Chip in, get a prize 🎁")}
          </button>
          {/* 연습실만 쓰는 사람은 상품이 뭔지 모른다 — 보내기 전에 알린다 */}
          {place.startsWith("practice") && <small style={{ ...sub, textAlign: "center" }}>{t("상품은 음감 게임 목숨과 코코 꾸미기 중 하나예요. 황금·무지개 코코는 연습실에도 나와요", "Prizes are Ear Game lives or Coco looks. Golden and Rainbow Coco show up here too")}</small>}
          <small style={{ ...sub, textAlign: "center" }}>{t("광고 없이 혼자 만들어요. 후원은 서버비에 보태요", "Made by one person with no ads. Your support helps pay for servers")}</small>
        </>
      )}

      {step === "account" && (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10 }}>
          <p style={howTo}>{t("① 보내고 싶은 만큼 보내 주세요 (100원 이상)", "① Send any amount you like (100 won or more)")}</p>
          {touch && (
            <button type="button" style={bigGo} onClick={openToss}>
              {t("토스로 보내기", "Send with Toss")}
            </button>
          )}
          <button type="button" style={account} onClick={() => void copy("account")}>
            <span>
              {BANK} <b>{SHOWN}</b> {HOLDER}
            </span>
            <small style={copyTag}>{copied === "account" ? t("완료", "Done") : t("복사", "Copy")}</small>
          </button>
          <form
            style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}
            onSubmit={(e) => {
              e.preventDefault();
              void sentIt();
            }}
          >
            <label htmlFor={`support-amount-${place}`} style={howTo}>
              {pending > 0 ? t("② 이번에 더 보낸 금액을 적어 주세요", "② Enter how much more you sent") : t("② 보낸 금액을 적어 주세요", "② Enter the amount you sent")}
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <span className={styles.money}>
                <input
                  id={`support-amount-${place}`}
                  value={typed && Number(typed).toLocaleString()}
                  onChange={(e) => setTyped(e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 7))}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="100"
                />
                {t("원", "won")}
              </span>
              <button type="submit" style={{ ...go, opacity: valid && !busy ? 1 : 0.45 }} disabled={!valid || busy}>
                {busy ? "…" : t("보냈어요", "I sent it")}
              </button>
            </div>
            <small style={sub} aria-live="polite">
              {failed
                ? t("⚠️ 전달이 안 됐어요. 다시 한 번 눌러 주세요", "⚠️ That didn't go through. Please tap again")
                : amount > MAX_AMOUNT
                  ? t("금액을 다시 확인해 주세요", "Please check the amount")
                  : valid
                    ? t(`🎰 잭팟 확률 ${odds.jackpot}% · 24시간 안에 선물 상자가 와요`, `🎰 ${odds.jackpot}% jackpot chance · your box arrives within 24 hours`)
                    : typed
                      ? t("100원부터 선물이 가요", "Gifts start at 100 won")
                      : t("입금을 확인하면 24시간 안에 선물 상자가 와요 🎁", "Once we see the transfer, a gift box arrives within 24 hours 🎁")}
            </small>
          </form>
          {status?.code && (
            <button type="button" style={textBtn} onClick={() => void copy("code")}>
              {copied === "code" ? t("✓ 복사됨", "✓ Copied") : t(`선택: 입금자명을 ${status.code} 로 적으면 더 정확해요`, `Optional: use ${status.code} as the sender name`)}
            </button>
          )}
          <Odds first={first} />
        </div>
      )}
    </div>
  );
}

/** 확률 — 서버가 굴리는 것과 같은 oddsFor 숫자. */
function Odds({ first }: { first: boolean }) {
  const t = useT();
  return (
    <details className={styles.odds}>
      <summary>{t("확률 보기", "See the odds")}</summary>
      <table>
        <thead>
          <tr>
            <th>{t("예를 들면", "For example")}</th>
            <th>{t("잭팟", "Jackpot")}</th>
            <th>{t("대박", "Big")}</th>
            <th>{t("기본", "Basic")}</th>
          </tr>
        </thead>
        <tbody>
          {[100, 300, 1000, 3000, 10000].map((won) => {
            const o = oddsFor(won, first);
            return (
              <tr key={won}>
                <td>{t(`${won.toLocaleString()}원`, `₩${won.toLocaleString()}`)}</td>
                <td>{o.jackpot}%</td>
                <td>{o.big}%</td>
                <td>{o.basic}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>{t("잭팟: 목숨 100개 · 황금 코코 · 돈벼락", "Jackpot: 100 lives · Golden Coco · Money rain")}</p>
      <p>{t("대박: 목숨 30개 · 무지개 코코 · 불꽃놀이", "Big: 30 lives · Rainbow Coco · Fireworks")}</p>
      <p>{t("기본: 목숨 10개 · 5개", "Basic: 10 or 5 lives")}</p>
      <p>
        {first ? t("첫 후원이라 잭팟 확률이 20%p 더 높아요. ", "Your first treat gets +20 points of jackpot chance. ") : ""}
        {t(
          "그 사이 금액도 보낸 만큼 확률이 올라가요. 후원 한 번에 선물 하나, 같은 등급 안에서는 똑같은 확률이고 이미 가진 코코·효과는 다시 안 나와요. 확인 전에 여러 번 보내면 합친 금액으로 선물 하나가 와요.",
          "Amounts in between scale smoothly. One gift per treat; gifts in a tier are equally likely, and looks or effects you own won't repeat. Transfers sent before we confirm are added up into one gift.",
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
  gridTemplateColumns: "minmax(0, 1fr)",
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
const copyTag: React.CSSProperties = { flex: "none", color: "var(--volt)", fontWeight: 800 };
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
const bigGo: React.CSSProperties = { ...go, padding: "12px 14px", fontSize: 15 };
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
const textBtn: React.CSSProperties = { border: 0, background: "none", color: "var(--ash)", fontSize: 12.5, textDecoration: "underline", cursor: "pointer" };
