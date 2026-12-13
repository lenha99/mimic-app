import { clientId } from "./client-id";

/**
 * 웹 푸시 켜기 — 브라우저 전용.
 *
 * 안드로이드 크롬은 그냥 되고, 아이폰은 홈 화면에 설치한 앱에서만 된다(iOS 16.4+).
 * 안 되는 환경이면 "unsupported"/"needs-install" 을 돌려줘서 화면이 설치 안내로 보낸다.
 */
export type PushState = "on" | "off" | "denied" | "unsupported" | "needs-install";

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

function supported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && !!KEY;
}

function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function standalone(): boolean {
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

/**
 * 브라우저 푸시 API 는 가끔 대답 없이 멈춘다(서비스 워커가 아직 안 깼거나 푸시 서버가 느릴 때).
 * 그대로 기다리면 버튼이 "잠깐만요…"에 멈춰 앱이 굳은 것처럼 보인다 — 시간을 정해 끊는다.
 */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
}

/** 화면에 버튼이 여러 개여도 한 번만 묻는다. */
let stateOnce: Promise<PushState> | null = null;
export function pushState(): Promise<PushState> {
  if (typeof window === "undefined") return Promise.resolve("unsupported");
  if (!supported()) return Promise.resolve(isIos() && !standalone() ? "needs-install" : "unsupported");
  if (Notification.permission === "denied") return Promise.resolve("denied");
  if (Notification.permission !== "granted") return Promise.resolve("off");
  stateOnce ??= within(
    (async (): Promise<PushState> => {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      return sub ? "on" : "off";
    })(),
    3000,
  ).catch((): PushState => "off");
  return stateOnce;
}

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** 알림 종류별 켜기/끄기 — 기기에 남기고 서버(push_subs)에도 보낸다. */
export type PushPrefs = { newEntries: boolean; mine: boolean; dm: boolean };
const PREFS_KEY = "mimic.push.prefs";
export function readPrefs(): PushPrefs {
  const all: PushPrefs = { newEntries: true, mine: true, dm: true };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null") as Partial<PushPrefs> | null;
    if (raw) return { ...all, ...raw };
    if (localStorage.getItem("mimic.push.new") === "off") return { ...all, newEntries: false };
  } catch {}
  return all;
}
function writePrefs(p: PushPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {}
}

/** 이미 켠 기기에서 종류만 바꿀 때 — 권한을 다시 묻지 않는다. */
export async function savePrefs(p: PushPrefs): Promise<boolean> {
  writePrefs(p);
  try {
    const reg = await within(navigator.serviceWorker.getRegistration("/"), 3000);
    const sub = reg ? await within(reg.pushManager.getSubscription(), 3000) : null;
    if (!sub) return false;
    const res = await fetch("/api/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subscription: sub.toJSON(), client: clientId(), ...p }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** 권한을 묻고 구독해서 서버에 저장한다. 버튼을 누른 순간에만 부를 것(브라우저 규칙). */
export async function enablePush(prefs: PushPrefs = readPrefs()): Promise<PushState> {
  writePrefs(prefs);
  if (!supported()) return isIos() && !standalone() ? "needs-install" : "unsupported";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "denied" : "off";
  stateOnce = null;
  const reg = await within(
    (async () => {
      const r = (await navigator.serviceWorker.getRegistration("/")) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
      await navigator.serviceWorker.ready;
      return r;
    })(),
    8000,
  );
  const sub = await within(
    (async () =>
      (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(KEY) })))(),
    10000,
  );
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch("/api/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subscription: sub.toJSON(), client: clientId(), ...prefs }),
      signal: ctrl.signal,
    });
    return res.ok ? "on" : "off";
  } finally {
    clearTimeout(timer);
  }
}

export async function disablePush(): Promise<PushState> {
  stateOnce = null;
  const reg = await within(navigator.serviceWorker.getRegistration("/"), 3000).catch(() => undefined);
  const sub = reg ? await within(reg.pushManager.getSubscription(), 3000).catch(() => null) : null;
  if (sub) {
    // 서버 정리는 기다리지 않는다 — 꺼진 건 화면에 바로 보여야 한다.
    void fetch("/api/push", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint }),
      keepalive: true,
    }).catch(() => {});
    await within(sub.unsubscribe(), 3000).catch(() => {});
  }
  return "off";
}

/**
 * 이미 켠 구독을 서버에 다시 알린다 — 손님일 때 켜고 나중에 로그인하면 그 구독에 계정을
 * 붙여야 구독·메시지 알림이 온다. 권한을 묻지 않는다. 하루 한 번이면 충분하다.
 */
export async function syncPush(): Promise<void> {
  try {
    if (!supported() || Notification.permission !== "granted") return;
    const day = new Date().toISOString().slice(0, 10);
    if (localStorage.getItem("mimic.push.sync") === day) return;
    const reg = await within(navigator.serviceWorker.getRegistration("/"), 3000);
    const sub = reg ? await within(reg.pushManager.getSubscription(), 3000) : null;
    if (!sub) return;
    const res = await fetch("/api/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subscription: sub.toJSON(), client: clientId(), ...readPrefs() }),
    });
    if (res.ok) localStorage.setItem("mimic.push.sync", day);
  } catch {}
}

/**
 * 테스트 알림 — 서버가 이 기기로 바로 한 통 보낸다. 구독이 서버에 없거나 만료됐으면
 * 한 번 다시 구독하고 다시 보낸다(권한은 이미 있으니 묻지 않는다).
 */
export type TestResult = "sent" | "scheduled" | "off" | "not-saved" | "expired" | "no-keys" | "rejected" | "error";
export async function testPush(retry = true, later = false): Promise<{ result: TestResult; status?: number | null }> {
  try {
    if (!supported() || Notification.permission !== "granted") return { result: "off" };
    const reg = await within(navigator.serviceWorker.getRegistration("/"), 3000);
    const sub = reg ? await within(reg.pushManager.getSubscription(), 3000) : null;
    if (!sub) return { result: "off" };
    const res = await fetch("/api/push/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint, later }),
    });
    const j = (await res.json().catch(() => ({}))) as { reason?: TestResult; status?: number | null };
    const result = j.reason ?? "error";
    if (retry && (result === "not-saved" || result === "expired")) {
      if (result === "expired") await within(sub.unsubscribe(), 3000).catch(() => {});
      stateOnce = null;
      if ((await enablePush()) === "on") return testPush(false, later);
    }
    return { result, status: j.status };
  } catch {
    return { result: "error" };
  }
}

/**
 * 알림 점검(11/29) — 어디서 막히는지 한 단계씩. 버튼이 안 보이는 환경(카톡 안 브라우저 등)에서도
 * 이유를 보여 주려고 따로 둔다.
 */
export type PushDiag = {
  inApp: string | null;
  ios: boolean;
  standalone: boolean;
  supported: boolean;
  /** 서버 알림 공개키가 이 배포에 없다 — 브라우저 탓이 아니다 */
  noKey: boolean;
  permission: NotificationPermission | "unsupported";
  subscribed: boolean;
};

export function inAppBrowser(): string | null {
  const ua = navigator.userAgent;
  if (/KAKAOTALK/i.test(ua)) return "카카오톡";
  if (/Instagram/i.test(ua)) return "인스타그램";
  if (/FBAN|FBAV/i.test(ua)) return "페이스북";
  if (/NAVER\(inapp/i.test(ua)) return "네이버";
  if (/Line\//i.test(ua)) return "라인";
  return null;
}

export async function diagnosePush(): Promise<PushDiag> {
  const capable = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const base = { inApp: inAppBrowser(), ios: isIos(), standalone: standalone(), supported: capable, noKey: !KEY };
  if (!base.supported || base.noKey) return { ...base, permission: "Notification" in window ? Notification.permission : "unsupported", subscribed: false };
  let subscribed = false;
  try {
    const reg = await within(navigator.serviceWorker.getRegistration("/"), 3000);
    subscribed = Boolean(reg && (await within(reg.pushManager.getSubscription(), 3000)));
  } catch {}
  return { ...base, permission: Notification.permission, subscribed };
}
