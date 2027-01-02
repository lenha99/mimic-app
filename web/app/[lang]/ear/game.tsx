"use client";

import Link from "next/link";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CocoMood } from "@/components/brand/coco";
import { FxBurst } from "@/components/gift/fx";
import { MyCoco } from "@/components/gift/my-coco";
import { useLang, useT } from "@/components/lang";
import { useViewer } from "@/components/viewer";
import { useToast } from "@/components/weekly/toast";
import { buzz, shareLink } from "@/components/weekly/use-weekly";
import { clientId } from "@/lib/client-id";
import {
  EAR_DEFAULTS,
  answer,
  cardQuery,
  centsLabel,
  effortBadge,
  fever,
  loadConfig,
  loadStats,
  makeQuestion,
  pitched,
  stepsOf,
  readCard,
  newRun,
  newSeed,
  recordPlay,
  saveConfig,
  timeFor,
  titleFor,
  type EarConfig,
  type EarStats,
  type Question,
  type Run,
} from "@/lib/ear";
import { playSteps, sfx, unlockAudio } from "@/lib/ear-audio";
import { track } from "@/lib/track";
import { decidePop, liveRank, loadRankName, newPopState, topPct, type Board, type RankPop } from "@/lib/ear-rank";
import { IntroRank, NameEdit, NextTitle, RankCard, loadBoard, submitRun, type Submitted } from "./rank-card";
import { arrivedFromInapp, InstallBanner } from "@/components/install-banner";
import { InappBar } from "@/components/inapp-bar";
import { AppLoginCard } from "@/components/app-login-card";
import { CocoTreat } from "@/components/coco-treat";
import { answerFx, loadSupport, saveSupport, type FxKind } from "@/lib/support";
import { detectInstallEnv } from "@/lib/install";
import { StoryShare, readStory, returnHref, type StoryData } from "./story-share";
import styles from "./ear.module.css";

type Phase = "intro" | "listen" | "answer" | "feedback" | "continue" | "over";
type Feedback = { ok: boolean; points: number; text: string; pick: string | null };
type Vs = { score: number; name: string; seed: number };
type Result = { run: Run; before: EarStats; after: EarStats; rankBefore: number | null };

/** 이어하기 — 목숨이 다 떨어지면 한 판에 한 번, 도전장을 보내면 ❤️ 하나로 이어 간다. 생각할 시간은 이만큼. */
const CONTINUE_S = 8;

const TYPE_TITLE: Record<Question["type"], [string, string]> = {
  high: ["더 높은 소리는?", "Which one is higher?"],
  same: ["두 소리, 같아요?", "Same or different?"],
  contour: ["멜로디가 어떻게 가요?", "Where does it go?"],
  name: ["‘도’ 다음 이 음은?", "After ‘C’, which note?"],
  judge: ["🎤 이 목소리, 음정 맞았어요?", "🎤 Was the singer in tune?"],
  tune: ["음 나간 건 몇 번째?", "Which note is off?"],
  poly: ["동시에 몇 개 울렸어요?", "How many notes at once?"],
  melody: ["‘도’ 다음 두 음은?", "After ‘C’, which two notes?"],
};

export default function EarGame() {
  const t = useT();
  const lang = useLang();
  const viewer = useViewer();
  const [toast, showToast] = useToast();

  const [cfg, setCfg] = useState<EarConfig>(EAR_DEFAULTS);
  const [tune, setTune] = useState(false);
  const [vs, setVs] = useState<Vs | null>(null);
  const [stats, setStats] = useState<EarStats | null>(null);
  const [phase, setPhase] = useState<Phase>("intro");
  const [run, setRun] = useState<Run | null>(null);
  const [q, setQ] = useState<Question | null>(null);
  const [tone, setTone] = useState(-1);
  const [left, setLeft] = useState(1); // 남은 시간 비율
  const [fb, setFb] = useState<Feedback | null>(null);
  const [pop, setPop] = useState<{ n: number; text: string } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  /** 후원 선물 "돈벼락·불꽃놀이" — 판을 시작할 때 읽어 둔다 */
  const [fx, setFx] = useState<FxKind | null>(null);
  const [passedVs, setPassedVs] = useState(false);
  const [replays, setReplays] = useState(0);
  const [cdLeft, setCdLeft] = useState(CONTINUE_S); // 이어하기 남은 초
  const [sharing, setSharing] = useState(false);
  /** 도전장을 보내 ❤️ 를 받았다 — 바로 시작하지 않고 "이어서 하기"를 누를 때까지 기다린다(공유하고 돌아온 사이 문제가 지나가지 않게). */
  const [revived, setRevived] = useState(false);
  /** 이번 주 랭킹 — 처음 들어올 때 한 번. 판 도중 "지금 몇 등"과 추월 알림에 쓴다. 표가 없으면 null(랭킹만 숨김). */
  const [board, setBoard] = useState<Board | null>(null);
  const [submitted, setSubmitted] = useState<Submitted | null>(null);
  const [pop2, setPop2] = useState<(RankPop & { n: number }) | null>(null);
  const popState = useRef(newPopState());
  /** 앱 안 브라우저(인스타)에서 결과를 들고 넘어왔다(/ear?me=) — 시작 화면 위에 그 결과와 스토리·설치를 먼저 보여 준다. */
  const [carried, setCarried] = useState<StoryData | null>(null);
  /** 인스타 안에서 "크롬으로 열고 설치"를 눌러 막 넘어왔다 — 맨 위에 큰 설치 판. ios 면 기록 이어짐은 약속하지 않는다. */
  const [arrived, setArrived] = useState<"android" | "ios" | null>(null);

  const endMs = useRef(0);
  const deadline = useRef(0);
  const raf = useRef(0);
  const alive = useRef(true);
  const runRef = useRef<Run | null>(null);
  const qRef = useRef<Question | null>(null);
  const phaseRef = useRef<Phase>("intro");
  const cfgRef = useRef(cfg);
  /** 시간 초과 때 부를 답 처리 — listen 이 pick 보다 먼저 만들어져서 ref 로 잇는다. */
  const pickRef = useRef<(id: string | null) => Promise<void>>(async () => {});
  /** 이번 판에 이어하기를 썼나(한 판에 한 번) */
  const continued = useRef(false);
  useEffect(() => {
    cfgRef.current = cfg;
  }, [cfg]);

  const go = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  useEffect(() => {
    alive.current = true;
    const qs = new URLSearchParams(location.search);
    const isTune = qs.get("tune") === "1";
    // 주소·기기 저장값은 브라우저에서만 안다 — 첫 그림 뒤에 한 번 맞춘다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTune(isTune);
    setCfg(isTune ? loadConfig() : EAR_DEFAULTS);
    setStats(loadStats());
    const seed = Number(qs.get("d"));
    const score = Number(qs.get("vs"));
    if (Number.isInteger(seed) && seed > 0 && Number.isFinite(score)) {
      setVs({ seed, score: Math.max(0, Math.round(score)), name: (qs.get("n") ?? "").slice(0, 16) });
    }
    if (arrivedFromInapp()) setArrived(/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) ? "ios" : "android");
    const me = qs.get("me");
    if (me) {
      const mq = new URLSearchParams(me);
      const card = readCard(mq);
      if (card) setCarried(readStory(mq, card));
    }
    if (!isTune) track("ear_view", { via: qs.get("vs") ? "vs" : me ? "carried" : "solo" });
    // 앱 안 브라우저는 첫 요청이 곧잘 끊긴다 — 두 번 더 해 본다.
    void (async () => {
      for (let i = 0; i < 3 && alive.current; i++) {
        const b = await loadBoard();
        if (b) return void (alive.current && setBoard(b));
        await new Promise((r) => window.setTimeout(r, 1200 * (i + 1)));
      }
    })();
    return () => {
      alive.current = false;
      cancelAnimationFrame(raf.current);
    };
  }, []);

  /* --- 한 문제 ------------------------------------------------------------- */

  /** 답 시계를 지금부터 remainMs 로 돌린다. 반응 시간도 지금부터 잰다. */
  const clock = useCallback((question: Question, remainMs: number) => {
    endMs.current = performance.now();
    deadline.current = endMs.current + remainMs;
    go("answer");
    const tick = () => {
      if (!alive.current || phaseRef.current !== "answer" || qRef.current !== question) return;
      const total = timeFor(question.index, cfgRef.current) * 1000;
      const remain = deadline.current - performance.now();
      setLeft(Math.max(0, remain / total));
      if (remain <= 0) {
        void pickRef.current(null);
        return;
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  }, []);

  const listen = useCallback(async (question: Question) => {
    const c = cfgRef.current;
    go("listen");
    const seq = stepsOf(question);
    const end = await playSteps(seq, c.toneS, question.ref !== undefined ? c.gapS + 0.25 : c.gapS, (i) => alive.current && setTone(i));
    if (!alive.current) return;
    await new Promise((r) => window.setTimeout(r, Math.max(0, end - performance.now())));
    if (!alive.current || qRef.current !== question) return;
    clock(question, timeFor(question.index, c) * 1000);
  }, [clock]);


  const ask = useCallback(
    (r: Run) => {
      const question = makeQuestion(r.seed, r.index, r.level, cfgRef.current);
      qRef.current = question;
      setQ(question);
      setFb(null);
      setReplays(0);
      setLeft(1);
      void listen(question);
    },
    [listen],
  );

  const start = async (seed?: number) => {
    await unlockAudio();
    buzz(10);
    const s = seed ?? (vs && !result ? vs.seed : newSeed());
    const r = newRun(s, cfgRef.current);
    runRef.current = r;
    setRun(r);
    setResult(null);
    setFx(answerFx());
    setPassedVs(false);
    continued.current = false;
    popState.current = newPopState();
    setPop2(null);
    setSubmitted(null);
    if (!tune) track(result ? "ear_retry" : "ear_start", { via: vs && s === vs.seed ? "vs" : "solo" });
    window.setTimeout(() => ask(r), 350);
  };

  const finish = useCallback((r: Run) => {
    go("over");
    void sfx("over");
    const title = titleFor(r.finest).id;
    const { before, after } = recordPlay(r.score, title);
    setStats(after);
    setResult({ run: r, before, after, rankBefore: board?.me?.rank ?? null });
    if (tune) return;
    track("ear_end", { meme_id: `${r.score}.${r.correct}.${r.index}.${r.topLevel}.${r.bestCombo}`, via: title });
    // 랭킹판을 못 받았어도(인앱 브라우저 첫 요청 실패 등) 기록은 보낸다 — 실패하면 한 번 더.
    setSubmitted("pending");
    const name = viewer?.nickname ?? loadRankName();
    void submitRun(r, name)
      .then((res) => res ?? new Promise<Submitted>((ok) => window.setTimeout(() => ok(submitRun(r, name)), 1500)))
      .then((res) => {
      if (!alive.current) return;
      setSubmitted(res);
        if (res && res !== "pending" && res.week) setBoard((b) => ({ ...res.week!, others: b?.others }));
      });
  }, [tune, board, viewer]);

  const pick = useCallback(
    async (id: string | null) => {
      const question = qRef.current;
      const r = runRef.current;
      if (!question || !r || phaseRef.current !== "answer") return;
      cancelAnimationFrame(raf.current);
      const ms = id === null ? null : Math.max(0, performance.now() - endMs.current);
      const c = cfgRef.current;
      const out = answer(r, question, id, ms, c);
      runRef.current = out.run;
      setRun(out.run);
      go("feedback");

      let text: string;
      if (out.ok) {
        text = out.feverOn ? t("🔥 FEVER! 점수 2배", "🔥 FEVER! Double points") : out.lifeBack ? t("❤️ 목숨 회복!", "❤️ Extra life!") : t("딩!", "Ding!");
        void sfx(out.feverOn ? "fever" : out.lifeBack ? "life" : "ok", out.run.combo);
        // 판 도중 순위 말풍선 — 드물게(lib/ear-rank decidePop). 숫자 칩은 LiveRank 가 조용히 바꾼다.
        if (board?.others?.length) {
          const p = decidePop(popState.current, board.others, r.score, out.run.score, board.me?.score ?? 0, performance.now());
          if (p) {
            const n = out.run.index;
            setPop2({ ...p, n });
            window.setTimeout(() => alive.current && setPop2((x) => (x && x.n === n ? null : x)), 1800);
          }
        }
        buzz(15);
        setPop({ n: out.run.index, text: `+${out.points}` });
      } else {
        // 아깝게 틀렸으면 아깝다고 — 다시 하게 만드는 가장 강한 말이다.
        const near = pitched(question) && question.cents <= 100;
        text =
          id === null
            ? t("⏰ 시간 초과", "⏰ Time's up")
            : near
              ? t(`아까워요! ${centsLabel(question.cents, "ko")} 차이였어요`, `So close! Only ${centsLabel(question.cents, "en")}`)
              : t("땡! 정답을 다시 들려줄게요", "Nope! Listen again");
        void sfx("bad");
        buzz(60);
      }
      setFb({ ok: out.ok, points: out.points, text, pick: id });

      if (vs && !passedVs && r.seed === vs.seed && out.run.score > vs.score && vs.score > 0) {
        setPassedVs(true);
        showToast(t(`🎉 ${vs.name || "친구"} 기록 돌파!`, `🎉 You beat ${vs.name || "your friend"}!`));
      }

      if (out.ok) {
        await new Promise((res) => window.setTimeout(res, 520));
      } else {
        // 틀리면 같은 소리를 한 번 더 — 1초 남짓. 하다 보면 귀가 익는다.
        await new Promise((res) => window.setTimeout(res, 350));
        if (!alive.current) return;
        const seq = stepsOf(question);
        const end = await playSteps(seq, c.toneS * 0.8, c.gapS, (i) => alive.current && setTone(i));
        await new Promise((res) => window.setTimeout(res, Math.max(0, end - performance.now()) + 450));
      }
      if (!alive.current) return;
      if (out.run.lives <= 0) {
        // 첫 탈락이면 끝내기 전에 한 번 붙잡는다. 맞힌 게 하나도 없으면 아까울 것도 없다.
        if (!tune && !continued.current && out.run.correct > 0) {
          setCdLeft(CONTINUE_S);
          setRevived(false);
          go("continue");
          void sfx("bad");
          buzz(120);
          track("ear_continue_open", { via: String(out.run.score) });
        } else finish(out.run);
      } else ask(out.run);
    },
    [ask, board, finish, passedVs, showToast, t, tune, vs],
  );
  useEffect(() => {
    pickRef.current = pick;
  }, [pick]);

  const replay = async () => {
    const question = qRef.current;
    if (!question || phaseRef.current !== "answer" || replays >= 1) return;
    setReplays(1);
    const c = cfgRef.current;
    const seq = stepsOf(question);
    // 다시 듣는 동안 시계를 세운다 — 귀가 느린 사람을 시간으로 떨어뜨리지 않는다(한 번만).
    // 듣는 중엔 버튼도 잠근다(listen). 다 들으면 남은 시간 그대로, 반응 시간은 다시 들은 뒤부터.
    cancelAnimationFrame(raf.current);
    const remain = Math.max(800, deadline.current - performance.now());
    go("listen");
    const end = await playSteps(seq, c.toneS, question.ref !== undefined ? c.gapS + 0.25 : c.gapS, (i) => alive.current && setTone(i));
    await new Promise((r) => window.setTimeout(r, Math.max(0, end - performance.now())));
    if (!alive.current || qRef.current !== question) return;
    clock(question, remain);
  };

  /* --- 이어하기 ------------------------------------------------------------- */

  // 초읽기 — 공유 시트가 떠 있는 동안은 멈춘다(카톡 고르는 사이에 끝나 버리면 억울하다).
  useEffect(() => {
    if (phase !== "continue" || sharing || revived) return;
    const t0 = performance.now();
    const from = cdLeft;
    const id = window.setInterval(() => {
      const left = Math.max(0, from - (performance.now() - t0) / 1000);
      setCdLeft(left);
      if (left <= 0) {
        window.clearInterval(id);
        const r = runRef.current;
        track("ear_continue_skip", { via: "timeout" });
        if (r) finish(r);
      }
    }, 100);
    return () => window.clearInterval(id);
    // cdLeft 는 시작값으로만 쓴다 — 매 틱마다 다시 걸면 안 된다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, sharing, revived, finish]);

  const challengeUrl = (r: Run) => {
    const title = titleFor(r.finest);
    const query = cardQuery(
      { score: r.score, title: title.id, combo: r.bestCombo, seed: r.seed, name: viewer?.nickname ?? loadRankName(), lang },
      clientId().slice(0, 12),
    );
    return { url: `${location.origin}/ear/c?${query}`, title };
  };

  const revive = async () => {
    const r = runRef.current;
    if (!r || phaseRef.current !== "continue" || sharing || revived) return;
    const { url, title } = challengeUrl(r);
    const text = t(
      `음감 테스트 ${r.score.toLocaleString()}에서 목숨 다 씀 ㅋㅋ 같은 문제임 ${title.emoji}`,
      `Ran out of lives at ${r.score.toLocaleString()} on this ear test lol. Same questions ${title.emoji}`,
    );
    // 이어하기는 "보내기 창에서 카톡 등을 골라 보냈다"만 인정한다(12/17) — 링크 복사로는 안 된다.
    // 웹은 실제로 전송됐는지까지는 알 수 없다. 보내기 창에서 앱을 고르고 끝냈을 때(share 가 성공으로 끝남)를 보낸 것으로 본다.
    if (typeof navigator.share !== "function") {
      showToast(
        detectInstallEnv().kind === "inapp"
          ? t("이 앱 안에서는 보내기 창이 안 열려요 — Safari·Chrome으로 열면 이어할 수 있어요", "No share sheet in this in-app browser — open in Safari/Chrome")
          : t("이 브라우저는 보내기 창이 안 열려요 — 폰에서 하면 이어할 수 있어요", "This browser can't open the share sheet — try on your phone"),
      );
      return;
    }
    setSharing(true);
    let how: "shared" | "failed" = "failed";
    try {
      await navigator.share({ title: "MIMIC", text, url });
      how = "shared";
    } catch {}
    setSharing(false);
    if (!alive.current || phaseRef.current !== "continue") return;
    if (how === "failed") {
      // 보내기 창을 닫았다 — 남은 시간 그대로 다시 고르게.
      showToast(t("카톡 등으로 도전장을 보내야 이어할 수 있어요", "Send the challenge (e.g. via a messenger) to keep going"));
      return;
    }
    continued.current = true;
    track("ear_continue", { via: how });
    track("ear_share", { via: "continue" });
    const next: Run = { ...r, lives: 1 };
    runRef.current = next;
    setRun(next);
    void sfx("life");
    buzz(20);
    setRevived(true);
  };

  /** 후원 목숨 — 도전장 없이 이어하기(한 판에 한 번, 랭킹 검증과 같은 규칙). 서버에서 하나 줄인 뒤에 살린다. */
  const fanLife = async () => {
    const r = runRef.current;
    if (!r || phaseRef.current !== "continue" || sharing || revived) return;
    setSharing(true); // 묻는 동안 초읽기를 멈춘다
    let left = -1;
    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client: clientId(), action: "life" }),
      });
      if (res.ok) left = ((await res.json()) as { left: number }).left;
    } catch {}
    setSharing(false);
    if (!alive.current || phaseRef.current !== "continue") return;
    const st = loadSupport();
    if (left < 0) {
      if (st) saveSupport({ ...st, lives: 0 });
      showToast(t("후원 목숨을 못 썼어요 — 도전장으로 이어할 수 있어요", "Couldn't use a bonus life — send a challenge instead"));
      return;
    }
    if (st) saveSupport({ ...st, lives: left });
    continued.current = true;
    track("ear_continue", { via: "fan" });
    track("support_life", { via: String(left) });
    const next: Run = { ...r, lives: 1 };
    runRef.current = next;
    setRun(next);
    void sfx("life");
    buzz(20);
    setRevived(true);
  };

  const resume = () => {
    const r = runRef.current;
    if (!r || phaseRef.current !== "continue" || !revived) return;
    buzz(10);
    setRevived(false);
    ask(r);
  };

  const giveUp = () => {
    const r = runRef.current;
    if (!r || phaseRef.current !== "continue") return;
    track("ear_continue_skip", { via: "tap" });
    finish(r);
  };

  /* --- 공유 ---------------------------------------------------------------- */

  const share = async () => {
    if (!result) return;
    const title = titleFor(result.run.finest);
    const name = viewer?.nickname ?? loadRankName();
    const query = cardQuery(
      { score: result.run.score, title: title.id, combo: result.run.bestCombo, seed: result.run.seed, name, lang },
      clientId().slice(0, 12),
    );
    const url = `${location.origin}/ear/c?${query}`;
    const text = t(
      `음감 테스트 해봤는데 '${title.ko}' 나옴 ${title.emoji} ${result.run.score.toLocaleString()}점. 이거 같은 문제로 나옴`,
      `Took this ear test, got '${title.en}' ${title.emoji} ${result.run.score.toLocaleString()}. You get the same questions`,
    );
    if (!tune) track("ear_share", { via: title.id });
    const r = await shareLink(url, text);
    if (r === "copied") showToast(t("도전장 링크를 복사했어요. 단톡방에 붙여 넣어 보세요!", "Challenge link copied. Paste it in your group chat!"));
    else if (r === "failed" && detectInstallEnv().kind === "inapp") showToast(t("이 앱 안에서는 공유가 막혀요 — 위의 '브라우저로 열기'로 열어 주세요", "Sharing is blocked here — open in your browser first"));
  };

  /* --- 화면 ---------------------------------------------------------------- */

  const isFever = run ? fever(run, cfg) : false;
  const top = cfg.cents.length - 1;

  if (phase === "intro") {
    return (
      <main className={`shell ${styles.page}`}>
        <nav className={styles.nav}>
          <Link href="/">← {t("홈", "Home")}</Link>
          {stats && stats.best > 0 && <span className={styles.best}>{t(`최고 ${stats.best.toLocaleString()}점`, `Best ${stats.best.toLocaleString()}`)}</span>}
        </nav>
        <section className={styles.intro}>
          {arrived && (
            <InstallBanner
              variant="hero"
              place="ear.arrive"
              dismissKey="mimic:install-dismissed:ear-arrive"
              heading={t("설치하고 랭킹 저장해 봐요!", "Install and keep your rank!")}
              note={
                arrived === "android"
                  ? t("인스타에서 한 기록·이름이 그대로 이어져요 · 아이콘 한 번에 바로 재도전", "Your record and name carry over · replay in one tap")
                  : t("홈 화면 아이콘 한 번에 바로 재도전 · 무료", "Replay from your home screen in one tap · free")
              }
            />
          )}
          {/* 후원 선물이 왔거나 기다리는 중이면 첫 화면에서도 보인다 */}
          <CocoTreat place="ear.intro" loud={false} show="gift" />
          <MyCoco mood="sing" size={132} />
          <p className="eyebrow">{t("듣고 탭만 하면 돼요 · 마이크 X", "Just listen and tap · no mic")}</p>
          <h1 className={styles.title}>{t("음감 게임", "Ear Game")}</h1>
          <p className={styles.sub}>
            {t("두 음 중 높은 쪽만 고르면 끝. 맞힐수록 차이가 미세해져요 — 1분 청음 테스트.", "Just pick the higher note. It gets finer as you go — a 1-minute ear test.")}
          </p>
          {carried && (
            <div className={styles.carried}>
              <p>
                {t("방금 기록", "Your last run")} · <b>{carried.score.toLocaleString()}</b>
              </p>
              <StoryShare data={carried} toast={showToast} place="return" />
              {!arrived && <InstallBanner
                variant="card"
                place="ear.carried"
                dismissKey="mimic:install-dismissed:ear-result"
                heading={t("홈 화면에 MIMIC 두기", "Keep MIMIC on your home screen")}
                note={t("아이콘 한 번에 다시 · 순위·기록 그대로 이어져요", "One tap to replay · rank and record carry over")}
              />}
            </div>
          )}
          {vs && (
            <div className={styles.vsCard}>
              <b>⚔️ {t(`${vs.name || "친구"}의 도전장`, `${vs.name || "A friend"}'s challenge`)}</b>
              <span>{t(`같은 문제로 ${vs.score.toLocaleString()}점을 넘겨 보세요`, `Beat ${vs.score.toLocaleString()} on the same questions`)}</span>
            </div>
          )}
          <ul className={styles.rules}>
            <li>❤️❤️❤️ {t("틀리면 하나씩 줄어요", "Lose one per miss")}</li>
            <li>🔥 {t(`${cfg.feverAt}연속 정답이면 피버 — 점수 2배`, `${cfg.feverAt} in a row = FEVER ×2`)}</li>
            <li>⚡ {t("빨리 누를수록 점수가 더", "Faster taps score more")}</li>
          </ul>
          <InappBar />
          <AppLoginCard place="ear.intro" />
          {!carried && !arrived && <InstallBanner skipInapp place="ear.intro" note={t("아이콘 한 번에 다시 도전 · 내 순위 그대로", "Replay in one tap · keep your rank")} />}
          {board && board.total > 0 ? (
            <IntroRank board={board} />
          ) : (
            <>
              <Link href="/ear/rank" className={styles.introRank}>
                <span>🏆 {t("이번 주 랭킹", "This week's ranking")}</span>
                <b>{t("랭킹 보기 →", "See ranking →")}</b>
              </Link>
              {/* 판이 비어 있어도(월요일 새로 시작) 첫 판 전에 이름을 정할 수 있게. 랭킹 서버가 없으면(board=null) 안 띄운다. */}
              {board && <NameEdit current={loadRankName() || "익명"} anon={!loadRankName()} />}
            </>
          )}
          <button type="button" className={styles.start} onClick={() => void start()}>
            {vs ? t("도전 수락 ▶", "Accept ▶") : t("시작 ▶", "Start ▶")}
          </button>
          <p className={styles.hint}>🎧 {t("이어폰 끼면 더 잘 들려요 · 무음 모드여도 소리 나요", "Earphones help · works in silent mode")}</p>
        </section>
        {tune && <TunePanel cfg={cfg} onChange={setCfg} />}
        {toast}
      </main>
    );
  }

  if (phase === "continue" && run) {
    return (
      <ContinueView
        run={run}
        left={cdLeft}
        sharing={sharing}
        revived={revived}
        onResume={resume}
        vsLeft={vs && run.seed === vs.seed ? vs.score - run.score : null}
        vsName={vs?.name ?? ""}
        onRevive={() => void revive()}
        onFanLife={() => void fanLife()}
        onGiveUp={giveUp}
        toast={toast}
      />
    );
  }

  if (phase === "over" && result) {
    return (
      <ResultView
        result={result}
        vs={vs && result.run.seed === vs.seed ? vs : null}
        onRetry={() => void start(newSeed())}
        onShare={() => void share()}
        submitted={submitted}
        board={board}
        toast={toast}
        showToast={showToast}
        name={viewer?.nickname ?? loadRankName()}
      />
    );
  }

  if (!run || !q) return <main className={`shell ${styles.page}`} />;

  const seq = stepsOf(q);
  const mood: CocoMood = phase === "listen" ? "sing" : fb ? (fb.ok ? (isFever ? "wow" : "happy") : "think") : "idle";
  const vsLeft = vs && run.seed === vs.seed ? vs.score - run.score : null;

  return (
    <main className={`shell ${styles.page} ${styles.play} ${isFever ? styles.fever : ""} ${run.lives === 1 && !isFever ? styles.lastLife : ""}`}>
      <header className={styles.hud}>
        <span className={styles.lives} aria-label={t(`목숨 ${run.lives}개`, `${run.lives} lives`)}>
          {Array.from({ length: cfg.lives }, (_, i) => (i < run.lives ? "❤️" : "🤍")).join("")}
        </span>
        <span className={styles.score}>{run.score.toLocaleString()}</span>
        <span className={styles.combo}>{isFever ? `🔥 FEVER ×2 · ${run.combo}` : run.combo >= 2 ? `${run.combo} COMBO` : ""}</span>
      </header>
      {board?.others && board.others.length > 0 && <LiveRank others={board.others} score={run.score} pop={pop2} />}

      <div className={styles.meter} aria-label={t("귀 레벨", "Ear level")}>
        <span>{t("귀 레벨", "Ear level")}</span>
        <div className={styles.meterBar}>
          <i style={{ width: `${((q.level + 1) / (top + 1)) * 100}%` }} />
        </div>
        <span>
          {q.level + 1}/{top + 1}
        </span>
      </div>
      {vsLeft !== null && (
        <p className={styles.vsLine}>
          {vsLeft > 0
            ? t(`⚔️ ${vs?.name || "친구"} 기록까지 ${vsLeft.toLocaleString()}점`, `⚔️ ${vsLeft.toLocaleString()} to beat ${vs?.name || "your friend"}`)
            : t("🏆 친구 기록 돌파!", "🏆 Friend beaten!")}
        </p>
      )}

      <section className={styles.stage}>
        <div className={styles.coco}>
          <MyCoco mood={mood} size={96} />
          {fx && pop && fb?.ok && <FxBurst key={`fx${pop.n}`} kind={fx} count={isFever ? 26 : 14} />}
          {pop && fb?.ok && (
            <b key={pop.n} className={styles.pop}>
              {pop.text}
            </b>
          )}
        </div>
        <h2 className={styles.ask}>{t(...TYPE_TITLE[q.type])}</h2>
        <div className={styles.dots}>
          {seq.map((st, i) => (
            <span key={i} className={`${styles.dot} ${tone === i ? styles.dotOn : ""}`}>
              {t(...st.label)}
            </span>
          ))}
        </div>
        <div className={styles.timer}>
          <i style={{ width: `${phase === "answer" ? left * 100 : phase === "listen" ? 100 : 0}%` }} />
        </div>
        <p className={`${styles.fb} ${fb ? (fb.ok ? styles.fbOk : styles.fbBad) : ""}`} aria-live="polite">
          {fb ? fb.text : phase === "listen" ? t("잘 들어 보세요…", "Listen…") : " "}
        </p>
      </section>

      <div className={`${styles.choices} ${q.choices.length > 2 ? styles.choices3 : ""} ${q.choices.length > 4 ? styles.choices6 : ""}`}>
        {q.choices.map((c) => {
          const state = fb ? (c.id === q.answer ? styles.right : c.id === fb.pick ? styles.wrong : "") : "";
          return (
            <button
              key={c.id}
              type="button"
              className={`${styles.choice} ${state}`}
              disabled={phase !== "answer"}
              onClick={() => void pick(c.id)}
            >
              {c.emoji && <span aria-hidden="true">{c.emoji}</span>}
              <b>{lang === "ko" ? c.ko : c.en}</b>
            </button>
          );
        })}
      </div>
      <button type="button" className={styles.replay} disabled={phase !== "answer" || replays >= 1} onClick={() => void replay()}>
        🔁 {replays >= 1 ? t("다시 듣기 썼어요", "Replay used") : t("한 번 더 듣기 (시간 멈춤)", "Replay once (timer pauses)")}
      </button>
      {tune && (
        <p className={styles.debug}>
          {q.type} · {t("칸", "lv")} {q.level} · {q.cents}¢ · {t("제한", "limit")} {timeFor(q.index, cfg).toFixed(1)}s · {t("정답", "ans")} {q.answer}
        </p>
      )}
      {toast}
    </main>
  );
}

/* --- 판 도중 순위 칩 ------------------------------------------------------ */

/**
 * 답 시계 때문에 게임 화면은 1초에 수십 번 다시 그려진다 — 칩은 memo 로 점수·말풍선이 바뀔 때만 그린다.
 * 순위가 오르면 숫자만 톡(▲), 이정표일 때만 같은 자리에서 말풍선. 자리를 미리 잡아 화면이 밀리지 않는다.
 */
const LiveRank = memo(function LiveRank({ others, score, pop }: { others: [number, string][]; score: number; pop: (RankPop & { n: number }) | null }) {
  const t = useT();
  // 점수는 오르기만 하니 순위는 바뀌면 늘 오른 것 — 숫자에 key 를 걸어 바뀔 때만 톡.
  const rank = useMemo(() => liveRank(others, score), [others, score]);
  const msg = pop
    ? pop.kind === "no1"
      ? t("👑 이번 주 1등!", "👑 #1 this week!")
      : pop.kind === "top3"
        ? t(`🥉 TOP 3 진입 · ${pop.rank}등`, `🥉 Top 3 · #${pop.rank}`)
        : pop.kind === "top10"
          ? t(`🔟 TOP 10 진입 · ${pop.rank}등`, `🔟 Top 10 · #${pop.rank}`)
          : pop.kind === "best"
            ? t("🔥 내 이번 주 기록 돌파", "🔥 New weekly best")
            : pop.name
              ? t(`↑ ${pop.name} 추월 · ${pop.rank}등`, `↑ Passed ${pop.name} · #${pop.rank}`)
              : t(`↑ ${pop.rank}등`, `↑ #${pop.rank}`)
    : null;
  return (
    <p className={styles.live} aria-live="polite">
      {msg ? (
        <b key={pop!.n} className={styles.livePass}>
          {msg}
        </b>
      ) : (
        <span>
          🏆 {t("이번 주", "This week")}{" "}
          <b key={rank} className={styles.rankTick}>
            {t(`${rank}등`, `#${rank}`)}
          </b>
        </span>
      )}
    </p>
  );
});

/* --- 이어하기 화면 ------------------------------------------------------- */

function ContinueView({
  run,
  left,
  sharing,
  revived,
  onResume,
  vsLeft,
  vsName,
  onRevive,
  onFanLife,
  onGiveUp,
  toast,
}: {
  run: Run;
  left: number;
  sharing: boolean;
  revived: boolean;
  onResume: () => void;
  vsLeft: number | null;
  vsName: string;
  onRevive: () => void;
  onFanLife: () => void;
  onGiveUp: () => void;
  toast: React.ReactNode;
}) {
  const t = useT();
  const sec = Math.ceil(left);
  const urgent = left <= 3;
  const best = typeof window !== "undefined" ? loadStats().best : 0;
  const toBest = best > run.score ? best - run.score : 0;
  const [fanLives, setFanLives] = useState(0);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFanLives(loadSupport()?.lives ?? 0);
  }, []);

  // 도전장 보내고 돌아왔다 — 초읽기 없이, 준비되면 누르는 "이어서 하기".
  if (revived) {
    return (
      <main className={`shell ${styles.page} ${styles.cont}`}>
        <section className={styles.contBox} aria-live="polite">
          <p className={styles.contKicker} style={{ color: "var(--lime)" }}>
            ❤️ {t("목숨 하나 받았어요", "Got an extra life")}
          </p>
          <div className={styles.revivedCoco}>
            <MyCoco mood="happy" size={120} />
          </div>
          <p className={styles.contScore}>
            {t("지금", "Now")} <b>{run.score.toLocaleString()}</b>
            {t("점", " pts")}
          </p>
          <p className={styles.contWhy}>{t("준비되면 눌러요 — 누르면 바로 다음 소리가 나와요", "Tap when ready — the next sound plays right away")}</p>
          <button type="button" className={`${styles.revive} ${styles.resume}`} onClick={onResume} autoFocus>
            <span>▶ {t("이어서 하기", "Continue")}</span>
          </button>
        </section>
        {toast}
      </main>
    );
  }

  return (
    <main className={`shell ${styles.page} ${styles.cont} ${urgent ? styles.contUrgent : ""}`}>
      <section className={styles.contBox} aria-live="polite">
        <p className={styles.contKicker}>💔 {t("목숨이 다 떨어졌어요", "Out of lives")}</p>
        <div className={styles.ring} style={{ "--p": `${(left / CONTINUE_S) * 100}%` } as React.CSSProperties}>
          <div className={styles.ringInner}>
            <MyCoco mood="think" size={84} />
            <b key={sec} className={styles.ringNum}>
              {sharing ? "⏸" : sec}
            </b>
          </div>
        </div>
        <p className={styles.contScore}>
          {t("지금", "Now")} <b>{run.score.toLocaleString()}</b>
          {t("점", " pts")}
        </p>
        <p className={styles.contWhy}>
          {vsLeft !== null && vsLeft > 0
            ? t(`⚔️ ${vsName || "친구"} 기록까지 ${vsLeft.toLocaleString()}점 남았어요`, `⚔️ ${vsLeft.toLocaleString()} to beat ${vsName || "your friend"}`)
            : toBest > 0
              ? t(`🏆 내 최고 기록까지 ${toBest.toLocaleString()}점`, `🏆 ${toBest.toLocaleString()} to your best`)
              : run.combo > 0 || run.bestCombo >= 3
                ? t(`🔥 최고 콤보 ${run.bestCombo} — 여기서 끝내긴 아까워요`, `🔥 Best combo ${run.bestCombo} — too good to stop`)
                : t("여기서 끝내긴 아까워요", "Too good to stop here")}
        </p>
        {fanLives > 0 && (
          <button type="button" className={styles.revive} onClick={onFanLife} disabled={sharing} autoFocus>
            <span>🍪 {t("목숨 쓰고 이어하기", "Use a bonus life")}</span>
            <small>❤️ +1 · {t(`${fanLives}개 남음 · 한 판에 한 번`, `${fanLives} left · once per run`)}</small>
          </button>
        )}
        <button type="button" className={styles.revive} onClick={onRevive} disabled={sharing} autoFocus={fanLives === 0}>
          <span>⚔️ {t("도전장 보내고 이어하기", "Send a challenge & continue")}</span>
          <small>❤️ +1 · {t("카톡·DM 등으로 보내면 · 한 판에 한 번", "send via any messenger · once per run")}</small>
        </button>
        <button type="button" className={styles.giveUp} onClick={onGiveUp} disabled={sharing}>
          {t("그만하고 결과 보기", "No thanks, show results")}
        </button>
        <p className={styles.hint}>{t("친구는 지금 이 판과 똑같은 문제를 받아요", "Your friend gets these exact questions")}</p>
      </section>
      {toast}
    </main>
  );
}

/* --- 결과 ----------------------------------------------------------------- */

function ResultView({
  result,
  vs,
  onRetry,
  onShare,
  submitted,
  board,
  toast,
  showToast,
  name,
}: {
  result: Result;
  vs: Vs | null;
  onRetry: () => void;
  onShare: () => void;
  submitted: Submitted | null;
  board: Board | null;
  toast: React.ReactNode;
  showToast: (s: string) => void;
  name: string;
}) {
  const t = useT();
  const lang = useLang();
  const { run, before, after } = result;
  const title = titleFor(run.finest);
  const newBest = run.score > before.best && before.plays > 0;
  const diff = before.last !== null ? run.score - before.last : null;
  const badge = effortBadge(before, after, lang);
  const happy = newBest || Boolean(vs && run.score > vs.score) || Boolean(badge) || (diff !== null && diff > 0);
  const [shown, setShown] = useState(0);
  /** 이 화면에서 정한 랭킹 이름 — 인스타 안이면 그 이름으로 "앱에 저장" 안내 */
  const [savedName, setSavedName] = useState("");
  const weekMe = submitted && submitted !== "pending" ? (submitted.week?.me ?? null) : null;
  /** 이번 판 점수의 순위 — 스토리 카드엔 이번 판 점수가 찍히니 순위도 그 점수 것이어야 한다 */
  const weekRun = submitted && submitted !== "pending" && run.score > 0 ? (submitted.week?.run ?? null) : null;
  const rankName = weekMe && !weekMe.anon && !/^익명|^Anon/i.test(weekMe.name) ? weekMe.name : "";
  const story: StoryData = {
    score: run.score,
    title: title.id,
    combo: run.bestCombo,
    seed: run.seed,
    name: name || savedName || rankName,
    lang,
    rank: weekRun?.rank,
    total: weekRun?.total,
    pct: weekRun ? topPct(weekRun.rank, weekRun.total) : null,
    fc: run.finest,
    ok: run.correct,
    n: run.index,
  };
  // 스토리 버튼은 순위 계산이 끝난 뒤에 그린다 — 카드 그림을 한 번만 받게.
  // 랭킹 카드 자리는 순위가 처음 온 순간 한 번 정한다(이름을 정한 뒤 카드가 옮겨 다시 그려지지 않게).
  const [order, setOrder] = useState<"rank" | "story" | null>(null);
  const weekAnon = weekMe ? Boolean(weekMe.anon ?? /^익명|^Anon/i.test(weekMe.name)) : null;
  useEffect(() => {
    if (order !== null || weekAnon === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOrder(weekAnon && !name ? "rank" : "story");
  }, [order, weekAnon, name]);
  const rankFirst = order === "rank";
  const rankCard = submitted ? <RankCard submitted={submitted} board={board} run={run} rankBefore={result.rankBefore} onName={setSavedName} /> : null;

  // 점수가 촤르르 올라간다 — 0.8초.
  useEffect(() => {
    const t0 = performance.now();
    let id = 0;
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / 800);
      setShown(Math.round(run.score * (1 - Math.pow(1 - k, 3))));
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [run.score]);

  return (
    <main className={`shell ${styles.page}`}>
      <section className={styles.result}>
        <MyCoco mood={newBest || (vs && run.score > vs.score) ? "wow" : "happy"} size={104} />
        {newBest && <p className={styles.newBest}>🎉 {t("새 최고 기록!", "New best!")}</p>}
        <p className={styles.bigScore}>{shown.toLocaleString()}</p>
        <p className={styles.unit}>{t("점", "points")}</p>

        <div className={styles.titleCard}>
          <span className={styles.titleEmoji}>{title.emoji}</span>
          <div>
            <b>{lang === "ko" ? title.ko : title.en}</b>
            <small>{lang === "ko" ? title.subKo : title.subEn}</small>
          </div>
        </div>

        <NextTitle finest={run.finest} />

        {/* 아직 이름이 없으면 랭킹(이름 정하기)이 스토리보다 먼저 — 이름이 없으면 남들 판에 안 보이고, 스토리 카드에도 이름이 찍힌다. */}
        {rankFirst && rankCard}
        {/* 후원 카드 — 인스타 스토리 버튼 바로 위. 기분 좋은 판엔 크게 */}
        <CocoTreat place="ear.result" loud={happy} />
        {submitted !== "pending" && <StoryShare data={story} toast={showToast} place="result" />}
        {!rankFirst && rankCard}

        <InappBar href={returnHref(story)} name={savedName || rankName} />
        <AppLoginCard place="ear.result" />
        <InstallBanner
          skipInapp
          variant="card"
          place="ear.result"
          dismissKey="mimic:install-dismissed:ear-result"
          heading={weekMe ? t(`이번 주 ${weekMe.rank}위 — 홈 화면에 두기`, `#${weekMe.rank} this week — keep MIMIC handy`) : t("홈 화면에 MIMIC 두기", "Keep MIMIC on your home screen")}
          note={t("아이콘 한 번에 다시 도전 · 순위·기록 그대로", "One tap to replay · rank and record carry over")}
        />

        {vs && (
          <p className={run.score > vs.score ? styles.vsWin : styles.vsLose}>
            {run.score > vs.score
              ? t(`⚔️ ${vs.name || "친구"}(${vs.score.toLocaleString()}점)를 이겼어요!`, `⚔️ You beat ${vs.name || "your friend"} (${vs.score.toLocaleString()})!`)
              : t(`⚔️ ${vs.name || "친구"} ${vs.score.toLocaleString()}점까지 ${(vs.score - run.score).toLocaleString()}점 모자라요`, `⚔️ ${(vs.score - run.score).toLocaleString()} short of ${vs.name || "your friend"}`)}
          </p>
        )}

        <dl className={styles.stats}>
          <div>
            <dt>{t("맞힌 문제", "Correct")}</dt>
            <dd>
              {run.correct}/{run.index}
            </dd>
          </div>
          <div>
            <dt>{t("최고 콤보", "Best combo")}</dt>
            <dd>{run.bestCombo}</dd>
          </div>
          <div>
            <dt>{t("맞혀 본 가장 작은 차이", "Finest difference")}</dt>
            <dd>{run.finest === null ? "—" : centsLabel(run.finest, lang)}</dd>
          </div>
        </dl>

        {(badge || (diff !== null && diff > 0)) && (
          <p className={styles.growth}>
            {badge ?? t(`📈 지난 판보다 +${diff!.toLocaleString()}점`, `📈 +${diff!.toLocaleString()} vs last run`)}
          </p>
        )}

        {/* 기분 좋은 판(새 기록 · 친구 이김 · 지난 판보다 오름)엔 크게, 한 판 더 바로 위에. 아니면 아래쪽에 작게 */}
        <button type="button" className={styles.start} onClick={onRetry} autoFocus>
          🔁 {t("한 판 더", "Play again")}
        </button>
        <button type="button" className={styles.share} onClick={onShare}>
          ⚔️ {t("DM으로 같은 문제 보내기", "Send the same test by DM")}
        </button>
        <p className={styles.hint}>{t("친구는 이 판과 똑같은 문제를 받아요", "Your friend gets the exact same questions")}</p>
        <Link href="/" className={styles.home}>
          {t("홈으로", "Home")}
        </Link>
      </section>
      {toast}
    </main>
  );
}

/* --- 관리자 테스트 모드 (/ear?tune=1) ------------------------------------- */

function TunePanel({ cfg, onChange }: { cfg: EarConfig; onChange: (c: EarConfig) => void }) {
  const [text, setText] = useState(() => JSON.stringify(cfg, null, 1));
  const [err, setErr] = useState("");
  const apply = () => {
    try {
      const next = JSON.parse(text);
      saveConfig(next);
      onChange(loadConfig());
      setErr("저장됨 (이 기기에만)");
    } catch (e) {
      setErr(String(e));
    }
  };
  return (
    <section className={styles.tune}>
      <h3>🔧 난이도 조절 (테스트 모드 — 통계 안 남김)</h3>
      <p>cents: 칸별 두 음 차이(센트, 100=반음) · unlock: 종류가 섞이는 문제 번호 · time*: 답할 시간(초)</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={18} spellCheck={false} />
      <div>
        <button type="button" onClick={apply}>
          저장
        </button>
        <button
          type="button"
          onClick={() => {
            saveConfig(null);
            onChange(EAR_DEFAULTS);
            setText(JSON.stringify(EAR_DEFAULTS, null, 1));
            setErr("기본값으로 되돌림");
          }}
        >
          기본값
        </button>
      </div>
      {err && <p>{err}</p>}
    </section>
  );
}
