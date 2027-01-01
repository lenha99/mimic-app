import { expect, test } from "@playwright/test";

/**
 * 언어 고르기 — 손님은 next.config.ts 의 rewrites, 로그인한 사람은 proxy.ts 가 정한다.
 * 모든 접속이 지나는 길목이라 둘이 같은 답을 내는지 본다. 읽기만 한다.
 */
const GUEST = "";
// 가짜 로그인 쿠키 — 세션으로 읽히지 않지만 proxy 는 지나간다.
const MEMBER = "sb-smoke-auth-token=x";

const CASES: [name: string, lang: "ko" | "en", accept: string, cookie: string][] = [
  ["한국어 브라우저", "ko", "ko-KR,ko;q=0.9,en;q=0.8", ""],
  ["영어 브라우저(한국어는 둘째)", "en", "en-US,en;q=0.9,ko;q=0.8", ""],
  ["일본어 브라우저", "en", "ja", ""],
  ["대문자 KO", "ko", "KO", ""],
  ["쿠키 en 이 한국어 브라우저를 이긴다", "en", "ko-KR", "mimic_lang=en"],
  ["쿠키 ko 가 영어 브라우저를 이긴다", "ko", "en-US", "a=1; mimic_lang=ko; b=2"],
  ["모르는 쿠키 값은 브라우저 언어로", "en", "en-US", "mimic_lang=fr"],
];

for (const [who, login] of [["손님", GUEST], ["로그인", MEMBER]] as const) {
  for (const [name, lang, accept, cookie] of CASES) {
    test(`${who}: ${name}`, async ({ request }) => {
      const headers = { "accept-language": accept, cookie: [cookie, login].filter(Boolean).join("; ") };
      for (const path of ["/", "/ear", "/weekly?tab=x", "/practice/muyaho", `/practice/my_${encodeURIComponent("코코")}`]) {
        const res = await request.get(path, { headers });
        expect(await res.text(), path).toContain(`<html lang="${lang}"`);
      }
    });
  }

  test(`${who}: /en · /ko · ?lang= 은 쿠키로 굳히고 맨 주소로`, async ({ request }) => {
    const headers = { "accept-language": "ko", cookie: login };
    for (const [path, to, lang] of [
      ["/en", "/", "en"],
      ["/ko", "/", "ko"],
      ["/en/ear", "/ear", "en"],
      ["/?lang=en", "/", "en"],
      ["/ear?lang=ko", "/ear", "ko"],
    ]) {
      const res = await request.get(path, { headers, maxRedirects: 0 });
      expect(res.status(), path).toBe(307);
      expect(new URL(res.headers()["location"], "http://x").pathname, path).toBe(to);
      expect(res.headers()["set-cookie"], path).toContain(`mimic_lang=${lang}`);
    }
  });

  test(`${who}: 파일·API·없는 주소`, async ({ request }) => {
    const headers = { "accept-language": "ko", cookie: login };
    for (const [path, status] of [
      ["/manifest.webmanifest", 200],
      ["/sw.js", 200],
      ["/icon.svg", 200],
      ["/api/ear/rank", 200],
      ["/robots.txt", 404],
      ["/nope", 404],
    ] as const) {
      expect((await request.get(path, { headers })).status(), path).toBe(status);
    }
  });
}

test("화면 안에서 옮겨 다녀도 언어·주소가 그대로", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("mimic.internal", "on"));
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.evaluate(() => Object.assign(window, { __same: true }));
  // 첫 방문 안내가 탭을 덮으므로 좌표 클릭 대신 이벤트로
  await page.locator('a[href="/practice"]').last().dispatchEvent("click");
  await expect(page).toHaveURL(/\/practice$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "ko");
  // 전체 새로고침 없이 옮겨졌는가
  expect(await page.evaluate(() => "__same" in window)).toBe(true);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  expect(errors).toEqual([]);
});
