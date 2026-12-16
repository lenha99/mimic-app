import { ImageResponse } from "next/og";
import { Coco } from "@/components/brand/coco";
import { svgToString } from "@/lib/svg-string";
import { tr } from "@/lib/i18n";
import { centsLabel, readCard, titleById, TITLES, type Title } from "@/lib/ear";

/**
 * 음감 게임 도전장 미리보기(1200×630). 카톡·인스타 DM 에 링크를 붙이면 이 그림이 뜬다.
 * 점수와 칭호가 크게, "이 점수 넘을 수 있어?"가 한 줄. 카드 없이 부르면 게임 소개 그림.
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
  const headline = title ? `${title.emoji} ${t(title.ko, title.en)}` : t("너의 귀는 몇 등급?", "How sharp are your ears?");
  const score = card ? card.score.toLocaleString("en-US") : "";
  const scoreLabel = card ? t("점", "pts") : "";
  const cta = card ? t("⚔️ 같은 문제로, 이 점수 넘을 수 있어?", "⚔️ Same questions — can you beat it?") : t("듣고 탭만 하면 돼요 · 마이크 X", "Just listen and tap · no mic");
  const ladder = TITLES.map((x) => `${x.emoji}`).join(" ");
  const text = `${kicker}${who}${headline}${score}${scoreLabel}${cta}${HOST}MIMIC0123456789,`;
  const font = await subsetFont("Black+Han+Sans", text);
  const fonts = font ? [{ name: "Display", data: font, weight: 400 as const, style: "normal" as const }] : [];
  const coco = dataUri(svgToString(<Coco mood={card ? "wow" : "sing"} size={230} />));

  if (card && title && q.get("story") === "1") return story(q, card.score, title, who, lang);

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
 * 인스타 스토리용 세로 카드(1080×1920) — 결과 화면 "스토리에 자랑하기".
 * 웃기려는 카드가 아니라 "나 이 정도야" 카드: 칭호 · 점수 · 이번 주 순위 · 상위 % · 들은 가장 작은 차이.
 */
async function story(q: URLSearchParams, scoreN: number, title: Title, who: string, lang: "ko" | "en") {
  const t = tr(lang);
  const rank = Number(q.get("r")) || 0;
  const total = Number(q.get("tot")) || 0;
  const pct = Number(q.get("p")) || 0;
  const fc = Number(q.get("fc")) || 0;
  const score = scoreN.toLocaleString("en-US");
  const rankLine = rank ? t(`이번 주 ${rank}등 / ${total}명`, `#${rank} of ${total} this week`) : "";
  const pctLine = pct ? t(`상위 ${pct}%`, `TOP ${pct}%`) : "";
  const finest = fc ? t(`${centsLabel(fc, "ko")} 차이까지 들음`, `Heard down to ${centsLabel(fc, "en")}`) : "";
  const name = t(title.ko, title.en);
  const cta = t("너는 몇 등? → 음감 게임", "Your rank? → Ear Game");
  const text = `${t("음감 게임", "EAR GAME")}${who}${name}${score}${t("점", "pts")}${rankLine}${pctLine}${finest}${cta}${HOST.replace("/ear", "/go")}MIMIC0123456789,%/`;
  const font = await subsetFont("Black+Han+Sans", text);
  const fonts = font ? [{ name: "Display", data: font, weight: 400 as const, style: "normal" as const }] : [];
  const coco = dataUri(svgToString(<Coco mood="wow" size={300} />));
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          padding: "150px 80px 130px",
          background: "#16141A",
          backgroundImage:
            "radial-gradient(circle at 50% 18%, rgba(255,201,60,0.28), transparent 45%), radial-gradient(circle at 50% 100%, rgba(255,122,69,0.25), transparent 50%)",
          color: "#F5F5F7",
          fontFamily: font ? "Display" : "sans-serif",
        }}
      >
        <div style={{ display: "flex", fontSize: 40, letterSpacing: 12, color: ASH }}>{t("음감 게임", "EAR GAME")}</div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={coco} width={300} height={321} alt="" style={{ marginTop: 50 }} />
        <div style={{ display: "flex", fontSize: 44, color: ASH, marginTop: 40 }}>{who}</div>
        <div style={{ display: "flex", fontSize: 96, marginTop: 6 }}>{`${title.emoji} ${name}`}</div>
        <div style={{ display: "flex", alignItems: "baseline", marginTop: 40 }}>
          <div style={{ display: "flex", fontSize: 200, lineHeight: 1, color: VOLT }}>{score}</div>
          <div style={{ display: "flex", fontSize: 56, color: ASH, marginLeft: 16 }}>{t("점", "pts")}</div>
        </div>
        {rankLine ? <div style={{ display: "flex", fontSize: 60, marginTop: 50 }}>{rankLine}</div> : null}
        {pctLine ? (
          <div style={{ display: "flex", fontSize: 64, marginTop: 24, padding: "14px 44px", borderRadius: 999, background: VOLT, color: "#16141A" }}>{pctLine}</div>
        ) : null}
        {finest ? <div style={{ display: "flex", fontSize: 40, color: ASH, marginTop: 34 }}>{finest}</div> : null}
        <div style={{ display: "flex", flex: 1 }} />
        <div style={{ display: "flex", fontSize: 52, color: PINK }}>{cta}</div>
        <div style={{ display: "flex", fontSize: 30, letterSpacing: 4, color: ASH, marginTop: 18 }}>{HOST.replace("/ear", "/go")}</div>
      </div>
    ),
    { width: 1080, height: 1920, headers: { "cache-control": "public, max-age=3600, s-maxage=3600" }, fonts, emoji: "twemoji" },
  );
}
