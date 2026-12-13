"use client";

import { useCallback, useEffect, useState } from "react";
import { useT } from "@/components/lang";
import { diagnosePush, enablePush, testPush, type PushDiag } from "@/lib/push-client";
import styles from "./push-check.module.css";

/**
 * 알림 점검 카드(11/29) — "알림이 안 와요"를 그 자리에서 가린다.
 *
 * 예전엔 테스트 버튼이 "알림 켜짐"일 때 여는 시트 안에만 있었고, 지원 안 되는 환경(카톡 안 브라우저 등)에선
 * 🔔 버튼까지 통째로 숨어서 왜 안 되는지 알 길이 없었다. 여기선 늘 보이고, 막힌 단계와 고치는 법을 보여 준다.
 */
type Step = { ok: boolean; ko: string; en: string; fixKo?: string; fixEn?: string };

export function PushCheck() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<PushDiag | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const run = useCallback(() => {
    void diagnosePush().then(setD);
  }, []);

  useEffect(() => {
    if (open) run();
  }, [open, run]);

  const steps: Step[] = d
    ? [
        {
          ok: !d.inApp,
          ko: d.inApp ? `${d.inApp} 안의 브라우저예요` : "일반 브라우저예요",
          en: d.inApp ? "In-app browser" : "Regular browser",
          fixKo: "카톡·인스타 안에서 연 화면은 알림을 못 받아요. 오른쪽 위 ⋮ → '다른 브라우저로 열기'(크롬·사파리)로 열어 주세요.",
          fixEn: "In-app browsers can't receive alerts. Open this page in Chrome or Safari.",
        },
        ...(d.ios
          ? [
              {
                ok: d.standalone,
                ko: d.standalone ? "홈 화면에 설치한 앱이에요" : "사파리에서 열었어요",
                en: d.standalone ? "Installed app" : "Opened in Safari",
                fixKo: "아이폰은 사파리 공유 버튼 → '홈 화면에 추가'로 설치한 뒤, 그 앱에서 알림을 켜야 와요.",
                fixEn: "On iPhone, Share → Add to Home Screen, then turn alerts on inside that app.",
              },
            ]
          : []),
        {
          ok: d.supported,
          ko: d.supported ? "이 브라우저는 알림을 지원해요" : "이 브라우저는 알림을 지원하지 않아요",
          en: d.supported ? "Push supported" : "Push not supported",
          fixKo: "안드로이드는 크롬, 아이폰은 홈 화면에 설치한 앱에서 열어 주세요.",
          fixEn: "Use Chrome on Android, or the installed app on iPhone.",
        },
        ...(d.noKey
          ? [{ ok: false, ko: "서버 알림 키가 설정돼 있지 않아요", en: "Server push key missing", fixKo: "운영자가 고쳐야 하는 문제예요. 운영자에게 알려 주세요.", fixEn: "Admin needs to fix this." }]
          : []),
        {
          ok: d.permission === "granted",
          ko: d.permission === "granted" ? "알림 권한 허용됨" : d.permission === "denied" ? "알림 권한이 차단돼 있어요" : "알림 권한을 아직 안 받았어요",
          en: d.permission === "granted" ? "Permission granted" : d.permission === "denied" ? "Permission blocked" : "Permission not asked yet",
          fixKo:
            d.permission === "denied"
              ? "주소창 왼쪽 자물쇠(또는 폰 설정 → 앱 → 크롬 → 알림)에서 이 사이트 알림을 '허용'으로 바꿔 주세요."
              : "아래 '알림 켜기'를 눌러 허용해 주세요.",
          fixEn: d.permission === "denied" ? "Allow notifications for this site in browser/phone settings." : "Tap 'Turn on' below and allow.",
        },
        {
          ok: d.subscribed,
          ko: d.subscribed ? "이 기기가 알림에 연결돼 있어요" : "이 기기가 알림에 연결돼 있지 않아요",
          en: d.subscribed ? "Device connected" : "Device not connected",
          fixKo: "아래 '알림 켜기'를 누르면 연결돼요.",
          fixEn: "Tap 'Turn on' below to connect.",
        },
      ]
    : [];
  const firstBad = steps.findIndex((x) => !x.ok);
  const blockedHard = d ? Boolean(d.inApp) || !d.supported || d.noKey || (d.ios && !d.standalone) || d.permission === "denied" : true;
  const ready = d ? !blockedHard && d.permission === "granted" && d.subscribed : false;

  const connect = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const s = await enablePush();
      if (s !== "on") setMsg(t("연결하지 못했어요. 위 단계를 확인해 주세요.", "Couldn't connect. Check the steps above."));
    } catch {
      setMsg(t("연결이 늦어요. 잠시 뒤 다시 눌러 주세요.", "Slow to connect. Try again shortly."));
    } finally {
      setBusy(false);
      run();
    }
  };

  const test = async (later = false) => {
    setBusy(true);
    setMsg(t("보내는 중…", "Sending…"));
    try {
      const { result, status } = await testPush(true, later);
      const m: Record<string, string> = {
        sent: t(
          "보냈어요! 몇 초 안에 폰 알림 창에 떠야 해요. 안 뜨면: 폰 설정 → 알림 → 크롬(또는 MIMIC 앱) 알림이 켜져 있는지, 방해 금지 모드인지 봐 주세요.",
          "Sent! It should pop up in seconds. If not, check phone notification settings for Chrome/the app and Do Not Disturb.",
        ),
        scheduled: t(
          "15초 뒤에 보내요. 지금 앱을 닫고(홈 화면으로) 화면을 끄고 기다려 보세요. 앱을 다시 열어야만 뜬다면: 폰 설정 → 배터리 → 백그라운드 사용 제한에서 크롬(또는 MIMIC 앱)을 '절전 안 함/제한 없음'으로 바꿔 주세요.",
          "Sending in 15s. Close the app and lock your screen now. If it only shows up when you reopen the app, set Chrome (or the app) to 'Unrestricted' in battery settings.",
        ),
        off: t("이 기기는 알림이 꺼져 있어요.", "Alerts are off on this device."),
        "not-saved": t("서버에 이 기기 연결이 저장이 안 돼 있어요. '알림 켜기'를 다시 눌러 주세요.", "Not registered on the server. Tap 'Turn on' again."),
        expired: t("연결이 만료됐어요. '알림 켜기'를 다시 눌러 주세요.", "Link expired. Tap 'Turn on' again."),
        "no-keys": t("서버 알림 키가 없어요 (운영자 확인 필요).", "Server push keys missing (admin)."),
        rejected: t(`푸시 서버가 거절했어요 (코드 ${status ?? "?"}). 이 코드를 운영자에게 알려 주세요.`, `Push service refused (code ${status ?? "?"}).`),
        error: t("보내지 못했어요. 잠시 뒤 다시 눌러 주세요.", "Couldn't send. Try again shortly."),
      };
      setMsg(m[result] ?? m.error);
    } finally {
      setBusy(false);
      run();
    }
  };

  if (!open) {
    return (
      <button type="button" className={styles.toggle} onClick={() => setOpen(true)}>
        {t("🩺 알림이 안 와요? 알림 점검", "🩺 Not getting alerts? Check")}
      </button>
    );
  }

  return (
    <section className={styles.card} aria-label={t("알림 점검", "Alert check")}>
      <h3 className={styles.title}>{t("🩺 알림 점검", "🩺 Alert check")}</h3>
      {!d ? (
        <p className={styles.muted}>{t("확인하는 중…", "Checking…")}</p>
      ) : (
        <ol className={styles.steps}>
          {steps.map((x, i) => (
            <li key={i} className={x.ok ? styles.ok : i === firstBad ? styles.bad : styles.wait}>
              <span aria-hidden="true">{x.ok ? "✅" : i === firstBad ? "❌" : "⏺"}</span>
              <span>
                <b>{t(x.ko, x.en)}</b>
                {!x.ok && i === firstBad && x.fixKo && <small>{t(x.fixKo, x.fixEn ?? x.fixKo)}</small>}
              </span>
            </li>
          ))}
        </ol>
      )}
      {msg && <p className={styles.msg}>{msg}</p>}
      {d && !blockedHard && !ready && (
        <button type="button" className={styles.primary} onClick={() => void connect()} disabled={busy}>
          {busy ? t("잠깐만요…", "One sec…") : t("알림 켜기", "Turn on")}
        </button>
      )}
      {ready && (
        <>
          <button type="button" className={styles.primary} onClick={() => void test()} disabled={busy}>
            {t("🔔 테스트 알림 보내기", "🔔 Send a test alert")}
          </button>
          <button type="button" className={styles.toggle} onClick={() => void test(true)} disabled={busy}>
            {t("📴 앱 닫고 받아 보기 (15초 뒤)", "📴 Test with the app closed (in 15s)")}
          </button>
        </>
      )}
    </section>
  );
}
