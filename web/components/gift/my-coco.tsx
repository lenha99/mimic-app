"use client";

import { useEffect, useState } from "react";
import { Coco, type CocoMood } from "@/components/brand/coco";
import { cocoLook, LOOK_EVENT, type CocoLook } from "@/lib/support";

/** 내 코코 — 후원 선물로 받은 모습(황금·무지개·예전 헤드셋 색)을 입고 나온다. */
export function MyCoco({ mood, size, label }: { mood?: CocoMood; size?: number; label?: string }) {
  const [look, setLook] = useState<CocoLook>({});
  useEffect(() => {
    const read = () => setLook(cocoLook());
    read();
    window.addEventListener(LOOK_EVENT, read);
    return () => window.removeEventListener(LOOK_EVENT, read);
  }, []);
  return <Coco mood={mood} size={size} label={label} {...look} />;
}
