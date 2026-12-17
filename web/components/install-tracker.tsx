"use client";

import { useEffect } from "react";
import { track } from "@/lib/track";

/**
 * 설치를 센다(12/18) — 그 전엔 몇 명이 설치했는지, 설치한 사람이 다시 오는지 알 길이 없었다.
 *   app_installed: 이 탭에서 설치가 끝남(크롬 appinstalled, 아이폰은 이벤트가 없어서 안 잡힌다)
 *   app_open: 홈 화면 아이콘으로 연 방문 — 탭(세션)당 한 번. 아이폰 설치도 이걸로 드러난다.
 */
export function InstallTracker() {
  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    if (standalone) {
      try {
        if (!sessionStorage.getItem("mimic.app_open")) {
          sessionStorage.setItem("mimic.app_open", "1");
          track("app_open", { via: /iPhone|iPad/.test(navigator.userAgent) ? "ios" : "android" });
        }
      } catch {}
    }
    const onInstalled = () => track("app_installed", { via: location.pathname.slice(0, 16) });
    window.addEventListener("appinstalled", onInstalled);
    return () => window.removeEventListener("appinstalled", onInstalled);
  }, []);
  return null;
}
