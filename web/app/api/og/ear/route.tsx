import { ImageResponse } from "next/og";
import { Coco } from "@/components/brand/coco";
import { svgToString } from "@/lib/svg-string";
import { tr } from "@/lib/i18n";
import { centsLabel, readCard, titleById, TITLES, type Title } from "@/lib/ear";

/**
 * 음감 게임 도전장 미리보기(1200×630). 카톡·인스타 DM 에 링크를 붙이면 이 그림이 뜬다.
 * 점수와 칭호가 크게, "같은 문제 그대로"가 한 줄. 카드 없이 부르면 게임 소개 그림.
 */
export const contentType = "image/png";

const VOLT = "#FFC93C";
const PINK = "#FF7A45";
const ASH = "#8A8A92";
const HOST = "mimic-web-omega.vercel.app/ear";

async function subsetFont(family: string, text: string): Promise<ArrayBuffer | null> {
  try {
    const css = await fetch(
      `https://fonts.googleapis.com/css2?family=${family}&text=${encodeURIComponent(text)}`,
      { headers: { "User-Agent": "Mozilla/5.0" } },
    ).then((r) => r.text());
    const url = css.match(/src:\s*url\(([^)]+)\)/)?.[1];
    if (!url) return null;
    return await fetch(url).then((r) => r.arrayBuffer());
  } catch {
    return null;
  }
}

const dataUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const card = readCard(q);
  const ui = q.get("ui");
  const lang = ui === "en" || ui === "ko" ? ui : (card?.lang ?? "ko");
  const t = tr(lang);
  const title = card ? (titleById(card.title) ?? TITLES[0]) : null;

  const kicker = t("음감 게임", "EAR GAME");
  const who = card?.name ? t(`${card.name}의 귀`, `${card.name}'s ears`) : t("내 귀는", "My ears");
  const headline = title ? `${title.emoji} ${t(title.ko, title.en)}` : t("1분 청음 테스트", "1-minute ear test");
  const score = card ? card.score.toLocaleString("en-US") : "";
  const scoreLabel = card ? t("점", "pts") : "";
  const cta = card ? t("⚔️ 같은 문제 그대로 · 탭 한 번에 시작", "⚔️ Same questions · one tap to start") : t("두 음 중 높은 쪽만 고르면 끝 · 마이크 X", "Pick the higher note · no mic");
  const ladder = TITLES.map((x) => `${x.emoji}`).join(" ");
  const text = `${kicker}${who}${headline}${score}${scoreLabel}${cta}${HOST}MIMIC0123456789,`;
  const font = await subsetFont("Black+Han+Sans", text);
  const fonts = font ? [{ name: "Display", data: font, weight: 400 as const, style: "normal" as const }] : [];
  const coco = dataUri(svgToString(<Coco mood={card ? "wow" : "sing"} size={230} />));

  if (card && title && q.get("story") === "1") return story(q, card.score, title, card.name, lang);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          padding: "46px 56px",
          background: "#16141A",
          backgroundImage:
            "radial-gradient(circle at 15% 20%, rgba(255,201,60,0.2), transparent 55%), radial-gradient(circle at 95% 95%, rgba(255,122,69,0.18), transparent 55%)",
          color: "#F5F5F7",
          fontFamily: font ? "Display" : "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={coco} width={230} height={246} alt="" />
          <div style={{ display: "flex", flexDirection: "column", marginLeft: 40, flex: 1 }}>
            <div style={{ display: "flex", fontSize: 28, letterSpacing: 6, color: ASH }}>{kicker}</div>
            {card ? (
              <div style={{ display: "flex", alignItems: "baseline", marginTop: 4 }}>
                <div style={{ display: "flex", fontSize: 150, lineHeight: 1, color: VOLT }}>{score}</div>
                <div style={{ display: "flex", fontSize: 44, color: ASH, marginLeft: 14 }}>{scoreLabel}</div>
              </div>
            ) : null}
            <div style={{ display: "flex", fontSize: card ? 30 : 34, color: ASH, marginTop: card ? 10 : 6 }}>{who}</div>
            <div style={{ display: "flex", fontSize: card ? 64 : 88, lineHeight: 1.1, color: card ? "#F5F5F7" : VOLT }}>{headline}</div>
          </div>
        </div>
        <div style={{ display: "flex", flex: 1 }} />
        {!card ? <div style={{ display: "flex", fontSize: 54, letterSpacing: 10, marginBottom: 18 }}>{ladder}</div> : null}
        <div style={{ display: "flex", alignItems: "baseline" }}>
          <div style={{ display: "flex", fontSize: 40, color: PINK }}>{cta}</div>
          <div style={{ display: "flex", flex: 1 }} />
          <div style={{ display: "flex", fontSize: 24, letterSpacing: 6, color: ASH }}>MIMIC</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": "public, max-age=86400, s-maxage=86400" }, fonts, emoji: "twemoji" },
  );
}

/**
 * 인스타 스토리용 세로 카드(1080×1920) — 결과 화면 "인스타 스토리에 올리기".
 * 12/18 개편: "나 절대음감임" 자랑 카드는 유치하다는 피드백 → 건강검진 결과지 같은 담백한 "청음 리포트".
 * 크림 종이 + 먹색 활자 + 주황 하나. 숫자는 사실만(상위 % · 순위 · 들은 가장 작은 차이), 문구는 판정 한 줄.
 * 스토리 위아래 250px 은 인스타 UI 가 덮으므로 비워 두고, 아래쪽은 링크 스티커 자리로 남긴다.
 */
async function story(q: URLSearchParams, scoreN: number, title: Title, who: string, lang: "ko" | "en") {
  const t = tr(lang);
  const rank = Number(q.get("r")) || 0;
  const total = Number(q.get("tot")) || 0;
  const pct = Number(q.get("p")) || 0;
  const fc = Number(q.get("fc")) || 0;
  const ok = Number(q.get("ok")) || 0;
  const n = Number(q.get("n2")) || 0;
  const combo = Number(q.get("c")) || 0;
  const name = t(title.ko, title.en);
  const sub = t(title.subKo, title.subEn);
  const idx = Math.max(0, TITLES.findIndex((x) => x.id === title.id));
  const d = new Date(Date.now() + 9 * 3600_000);
  const date = `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${String(d.getUTCDate()).padStart(2, "0")}`;
  const no = String(scoreN % 10000).padStart(4, "0");

  // 네 칸 — 순위가 없으면(랭킹 표 없음·실패) 정답 수·콤보로 채운다.
  const cells: [string, string][] = [
    pct ? [t("상위", "TOP"), `${pct}%`] : [t("정답", "CORRECT"), n ? `${ok}/${n}` : "—"],
    rank ? [t("이번 주 순위", "THIS WEEK"), t(`${rank}위`, `#${rank}`)] : [t("최고 콤보", "BEST COMBO"), String(combo)],
    [t("점수", "SCORE"), scoreN.toLocaleString("en-US")],
    [t("구분한 가장 작은 차이", "FINEST GAP"), fc ? centsLabel(fc, lang) : "—"],
  ];
  const rankFoot = rank && total ? t(`${total}명 중`, `of ${total}`) : "";
  const head = t("MIMIC 청음 리포트", "MIMIC EAR REPORT");
  const verdict = t("판정", "RESULT");
  const who2 = who ? ` · ${who}` : "";
  const lo = t(TITLES[0].ko, TITLES[0].en);
  const hi = t(TITLES[TITLES.length - 1].ko, TITLES[TITLES.length - 1].en);
  const foot = t("같은 문제로 테스트하기", "Take the same test");
  const host = HOST.replace("/ear", "/go");
  const all = `${head}${verdict}${who2}${name}${sub}${cells.flat().join("")}${rankFoot}${lo}${hi}${foot}${host}${date}No.${no}0123456789%/·—↗`;
  const [display, body] = await Promise.all([subsetFont("Black+Han+Sans", all), subsetFont("IBM+Plex+Sans+KR:wght@600", all)]);
  const fonts = [
    ...(display ? [{ name: "Display", data: display, weight: 400 as const, style: "normal" as const }] : []),
    ...(body ? [{ name: "Body", data: body, weight: 600 as const, style: "normal" as const }] : []),
  ];
  const PAPER = "#F2EEE5";
  const INK = "#141217";
  const MUTE = "#7C7682";
  const HOT = "#FF5A1F";
  const D = display ? "Display" : "sans-serif";
  const B = body ? "Body" : "sans-serif";
  const rule = { display: "flex", height: 3, background: INK, width: "100%" } as const;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: "250px 84px 0", background: PAPER, color: INK, fontFamily: B }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 30, letterSpacing: 2 }}>
          <div style={{ display: "flex" }}>{head}</div>
          <div style={{ display: "flex", color: MUTE }}>{`${date} · No.${no}`}</div>
        </div>
        <div style={{ ...rule, marginTop: 22 }} />

        <div style={{ display: "flex", fontSize: 30, color: MUTE, marginTop: 56 }}>{`${verdict}${who2}`}</div>
        <div style={{ display: "flex", alignItems: "center", marginTop: 14 }}>
          <div style={{ display: "flex", fontFamily: D, fontSize: name.length > 6 ? 118 : 138, lineHeight: 1.05, letterSpacing: -2 }}>{name}</div>
          <div style={{ display: "flex", fontSize: 96, marginLeft: 24 }}>{title.emoji}</div>
        </div>
        <div style={{ display: "flex", fontSize: 40, marginTop: 18 }}>
          <div style={{ display: "flex", background: HOT, color: PAPER, padding: "6px 18px" }}>{sub}</div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", marginTop: 64, borderTop: `3px solid ${INK}` }}>
          {cells.map(([k, v], i) => (
            <div
              key={k}
              style={{
                display: "flex",
                flexDirection: "column",
                width: "50%",
                padding: "26px 0 30px",
                paddingLeft: i % 2 ? 32 : 0,
                borderBottom: `2px solid ${INK}`,
                borderLeft: i % 2 ? `2px solid ${INK}` : "none",
              }}
            >
              <div style={{ display: "flex", fontSize: 28, color: MUTE }}>{k}</div>
              <div style={{ display: "flex", alignItems: "baseline", marginTop: 6 }}>
                <div style={{ display: "flex", fontFamily: D, fontSize: v.length > 7 ? 56 : 84, lineHeight: 1.1, color: i === 0 && pct ? HOT : INK }}>{v}</div>
                {i === 1 && rankFoot ? <div style={{ display: "flex", fontSize: 30, color: MUTE, marginLeft: 12 }}>{rankFoot}</div> : null}
              </div>
            </div>
          ))}
        </div>

        {/* 사다리 — 여덟 칸 중 지금 자리 */}
        <div style={{ display: "flex", marginTop: 60 }}>
          {TITLES.map((x, i) => (
            <div key={x.id} style={{ display: "flex", flex: 1, height: 26, marginRight: i < TITLES.length - 1 ? 8 : 0, background: i < idx ? INK : i === idx ? HOT : "#D9D3C7" }} />
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 26, color: MUTE, marginTop: 12 }}>
          <div style={{ display: "flex" }}>{lo}</div>
          <div style={{ display: "flex" }}>{hi}</div>
        </div>

        <div style={{ display: "flex", flex: 1 }} />
        {/* 링크 스티커 자리 — 비워 두고, 스티커를 안 붙여도 주소가 읽히게 아래에 작게 */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginBottom: 280 }}>
          <div style={{ display: "flex", fontSize: 34 }}>{`${foot} ↗`}</div>
          <div style={{ display: "flex", fontSize: 26, color: MUTE, marginTop: 10, letterSpacing: 1 }}>{host}</div>
        </div>
      </div>
    ),
    { width: 1080, height: 1920, headers: { "cache-control": "public, max-age=3600, s-maxage=3600" }, fonts, emoji: "twemoji" },
  );
}
