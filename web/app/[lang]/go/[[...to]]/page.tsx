import type { Metadata } from "next";
import { Hop } from "./hop";

/**
 * 릴스·프로필 링크용 짧은 주소 — /go (음감 게임) · /go/anime · /go/practice · /go/voice · /go/home.
 * 릴스마다 영상에 나온 그 화면으로 바로 보낸다(홈을 거치면 첫 미션 시트에 막힌다).
 * 들른 흔적(arrive_ig)을 남기고 곧바로 넘긴다 — 화면은 거의 안 보인다.
 */
export const metadata: Metadata = { title: "MIMIC", robots: { index: false } };

const TARGETS: Record<string, string> = {
  ear: "/ear",
  anime: "/anime",
  practice: "/practice",
  voice: "/voice",
  home: "/",
};

type Props = { params: Promise<{ to?: string[] }> };

/** 미리 만들어 둔다 — 릴스에서 들어오는 첫 화면이 방문마다 서버에서 그려져 CPU 를 먹었다(12/27). */
export function generateStaticParams() {
  return [{ to: [] }, ...Object.keys(TARGETS).map((k) => ({ to: [k] }))];
}

export default async function Go({ params }: Props) {
  const { to } = await params;
  const key = to?.[0] && TARGETS[to[0]] ? to[0] : "ear";
  return <Hop to={TARGETS[key]} via={key} />;
}
