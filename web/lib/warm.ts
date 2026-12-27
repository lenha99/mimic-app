/**
 * 채점 서버 예열(/api/warm) — 1분에 한 번만(12/27).
 *
 * 홈·녹음 화면·애니 화면이 열릴 때마다 찔렀는데, 화면을 오가면 몇 초 간격으로 여러 번 불렀다.
 * 채점 컨테이너는 한 번 깨면 90초 떠 있으므로(modal_app scaledown_window) 1분 안에 다시 부를 필요가 없다.
 * 한 번 부를 때마다 Vercel 함수가 돌아 무료 CPU 를 먹는다.
 */
const KEY = "mimic.warmAt";
const GAP = 60_000;

export function warmScorer(): void {
  try {
    const last = Number(localStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < GAP) return;
    localStorage.setItem(KEY, String(Date.now()));
  } catch {
    // 저장소를 못 쓰면 그냥 부른다.
  }
  void fetch("/api/warm", { method: "POST" }).catch(() => {});
}
