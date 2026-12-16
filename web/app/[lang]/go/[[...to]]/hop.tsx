"use client";

import { useEffect } from "react";
import { Coco } from "@/components/brand/coco";
import { markArrival } from "@/lib/arrival";
import { track } from "@/lib/track";

export function Hop({ to, via }: { to: string; via: string }) {
  useEffect(() => {
    markArrival("ig");
    track("arrive_ig", { via });
    // 뒤로 가기에 /go 가 남지 않게 replace.
    location.replace(to);
  }, [to, via]);
  return (
    <main className="shell" style={{ display: "grid", placeItems: "center", minHeight: "70vh" }}>
      <Coco mood="happy" size={96} />
    </main>
  );
}
