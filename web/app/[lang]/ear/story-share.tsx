"use client";

import { useEffect, useRef, useState } from "react";
import { useLang, useT } from "@/components/lang";
import { buzz } from "@/components/weekly/use-weekly";
import { clientId } from "@/lib/client-id";
import { cardQuery, type EarCard } from "@/lib/ear";
import { detectInstallEnv, openInBrowser } from "@/lib/install";
import { track } from "@/lib/track";
import styles from "./ear.module.css";

/** 스토리 카드에 실을 숫자. 순위는 랭킹에 올라갔을 때만. */
export type StoryData = EarCard & { rank?: number; total?: number; pct?: number | null; fc?: number | null; ok: number; n: number };

/** 스토리 카드 주소 쿼리 — 결과 화면과, 앱 안 브라우저에서 넘어온 뒤(/ear?me=)가 같은 값을 쓴다. */
export function storyQuery(d: StoryData): string {
  const q = new URLSearchParams(cardQuery(d));
  if (d.rank) q.set("r", String(d.rank));
  if (d.total) q.set("tot", String(d.total));
  if (d.pct) q.set("p", String(d.pct));
  if (d.fc) q.set("fc", String(d.fc));
  q.set("ok", String(d.ok));
  q.set("n2", String(d.n));
  return q.toString();
}

export function readStory(q: URLSearchParams, card: EarCard): StoryData {
  const num = (k: string) => {
    const v = Number(q.get(k));
    return Number.isFinite(v) && v > 0 ? Math.round(v) : undefined;
  };
  return { ...card, rank: num("r"), total: num("tot"), pct: num("p") ?? null, fc: num("fc") ?? null, ok: num("ok") ?? 0, n: num("n2") ?? 0 };
}

/** 앱 안 브라우저에서 바깥 브라우저로 넘길 때 결과를 그대로 들고 가는 주소. */
export function returnHref(d: StoryData): string {
  return `${location.origin}/ear?me=${encodeURIComponent(storyQuery(d))}`;
}

/**
 * "인스타 스토리에 올리기" — 릴스에서 온 사람을 다시 인스타로 돌려보내는 길(12/18).
 * 릴스는 링크를 못 누르지만 스토리는 링크 스티커가 된다. 그래서:
 *   누르는 순간 도전장 링크를 클립보드에 넣고(같은 문제 · utm_source=ig) → 카드 이미지를 공유 창으로.
 *   올린 뒤엔 "스티커 → 링크 → 붙여넣기" 세 칸만 보여 준다.
 * 이미지는 화면이 뜰 때 미리 받아 둔다 — 아이폰은 탭과 공유 창 사이에 기다림이 끼면 공유를 막는다.
 * 앱 안 브라우저(인스타)는 사진 공유가 막혀서 결과를 들고 바깥 브라우저로 넘긴다.
 */
export function StoryShare({ data, toast, place }: { data: StoryData; toast: (s: string) => void; place: "result" | "return" }) {
  const t = useT();
  const lang = useLang();
  const file = useRef<File | null>(null);
  const [done, setDone] = useState(false);
  /** 카드 그림 — loading 동안 누르면 기다려 달라고만 한다(공유 창은 탭 직후에만 열린다). */
  const [ready, setReady] = useState<"loading" | "ok" | "failed">("loading");
  const img = `/api/og/ear?${storyQuery(data)}&story=1&ui=${lang}`;

  useEffect(() => {
    let alive = true;
    file.current = null;
    // 앱 안 브라우저(인스타·카톡)는 사진 공유가 막혀 버튼을 누르면 바깥 브라우저로 넘기기만 한다 — 그림을 미리 만들 필요가 없다.
    // 카드 그림은 서버 CPU 를 가장 많이 먹는다(12/20: 결과 1,305번 중 스토리 버튼 77번, 대부분 인스타 안).
    if (detectInstallEnv().kind === "inapp") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setReady("ok");
      return;
    }
    setReady("loading");
    fetch(img)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (!alive) return;
        if (b) file.current = new File([b], "mimic-ear-report.png", { type: "image/png" });
        setReady(b ? "ok" : "failed");
      })
      .catch(() => alive && setReady("failed"));
    return () => {
      alive = false;
    };
  }, [img]);

  const link = () => {
    const q = new URLSearchParams(cardQuery(data, clientId().slice(0, 12)));
    q.set("utm_source", "ig");
    q.set("utm_medium", "story");
    return `${location.origin}/ear/c?${q}`;
  };

  const go = async () => {
    buzz(10);
    track("ear_share", { via: `story.${place}` });
    // 링크는 먼저 — 공유 창이 뜨면 이 탭이 뒤로 가서 복사가 막힐 수 있다. 기다리지 않는다.
    navigator.clipboard?.writeText(link()).catch(() => {});

    const env = detectInstallEnv();
    if (env.kind === "inapp") {
      if (!openInBrowser(env, returnHref(data))) {
        toast(t(`인스타 안에서는 사진 공유가 막혀요 — 오른쪽 위 ⋯ → "외부 브라우저에서 열기"`, `Photo sharing is blocked here — tap ⋯ → "Open in external browser"`));
      }
      return;
    }

    // 공유 창은 탭 직후(사용자 동작 안)에만 열린다 — 그림을 여기서 기다리면 아이폰이 막는다.
    if (ready === "loading") {
      toast(t("카드 만드는 중… 1초 뒤에 다시 눌러 주세요", "Making your card… tap again in a second"));
      return;
    }
    const f = file.current;
    if (f && navigator.canShare?.({ files: [f] })) {
      try {
        await navigator.share({ files: [f] });
        track("ear_story_done", { via: place });
        setDone(true);
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
    // 공유 창이 없는 곳(PC 등) — 그림을 열어 저장하게.
    window.open(img, "_blank");
    setDone(true);
  };

  return (
    <div className={styles.storyBox}>
      <button type="button" className={styles.storyBtn} onClick={() => void go()}>
        {t("인스타 스토리에 올리기", "Post to Instagram Story")}
        <small>{ready === "loading" ? t("카드 만드는 중…", "Making your card…") : t("청음 리포트 카드 · 링크는 자동 복사", "Ear report card · link auto-copied")}</small>
      </button>
      {done ? (
        <ol className={styles.storySteps}>
          <li>{t("스토리 편집 화면에서 스티커", "In the story editor, tap Stickers")}</li>
          <li>{t("🔗 링크 고르고 붙여넣기", "Pick 🔗 Link and paste")}</li>
          <li>{t("누르면 친구도 같은 문제로 시작", "Friends get the exact same test")}</li>
        </ol>
      ) : (
        <p className={styles.storyHint}>{t("링크 스티커 붙이면 친구가 같은 문제로 바로 들어와요", "Add a link sticker — friends land on the same test")}</p>
      )}
    </div>
  );
}
