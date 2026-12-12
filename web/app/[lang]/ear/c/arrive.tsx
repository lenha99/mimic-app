"use client";

import { useEffect } from "react";
import { track } from "@/lib/track";

/** 도전장 링크로 들어옴 — via 에 보낸 사람 기기(앞 16자). 도전장 하나가 몇 명을 데려오는지 이걸로 센다. */
export function Arrive({ from }: { from: string }) {
  useEffect(() => {
    track("ear_challenge_view", { via: from || "unknown" });
  }, [from]);
  return null;
}
