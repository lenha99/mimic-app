import { revalidatePath } from "next/cache";
import { LANGS } from "@/lib/i18n";

/**
 * 목소리가 올라가거나 내려가거나 ❤ 를 받으면, 그걸 보여 주는 화면의 캐시를 바로 버린다.
 * 홈은 5분(revalidate 300), 갤러리는 30초 캐시라 "올렸는데 스토리에 안 떠요"가 됐다(11/4).
 * 다음 방문 때 새로 그린다 — 요청이 적어 재생성 비용은 거의 없다.
 */
export function refreshVoicePages(entryId?: string, onHome = false): void {
  try {
    // 홈은 운영자 픽 하나의 ❤ 수만 보여 준다 — ❤ 때는 그 목소리가 픽일 때만 버린다(onHome).
    if (!entryId || onHome) revalidatePath("/[lang]", "page");
    revalidatePath("/[lang]/weekly", "page");
    if (entryId) {
      // ❤ 하나엔 그 목소리 화면만(12/27). 예전엔 모든 출전작 화면을 버려 다음 방문마다 다시 그렸다.
      // 다른 출전작에 보이는 순위는 길어야 10분(revalidate) 늦다.
      for (const lang of LANGS) revalidatePath(`/${lang}/weekly/e/${entryId}`);
    } else {
      revalidatePath("/[lang]/weekly/e/[id]", "page");
    }
    revalidatePath("/[lang]/v/[name]", "page");
  } catch {
    // 캐시를 못 버려도 길어야 몇 분 뒤엔 새로 그려진다.
  }
}
