import type { Metadata } from "next";
import Link from "next/link";
import { BackHome } from "@/components/back-home";
import { isAdmin } from "@/lib/admin";
import { giftLabel, unopened } from "@/lib/support";
import { listSupporters, paidNotes, sentNotes } from "@/lib/support-server";
import { AdminLogin } from "../challenges/review";
import styles from "../challenges/admin.module.css";
import { ApproveForm, SentRow } from "./approve";

export const metadata: Metadata = { title: "후원 확인", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

/**
 * 운영자 — 코코 후원 확인(12/27, 12/30 개편). 후원자가 "보냈어요"를 누르면 폰에 알림이 오고 맨 위에 뜬다.
 * 은행 앱에서 입금만 확인하고 "선물 보내기" 한 번이면 선물 상자가 가고 그 사람 폰에도 알림이 간다.
 */
export default async function AdminSupportPage() {
  if (!(await isAdmin())) {
    return (
      <main className="shell">
        <BackHome />
        <h1 className={styles.title}>후원 확인</h1>
        <AdminLogin next="/admin/support" />
      </main>
    );
  }
  const [rows, sent, paid] = await Promise.all([listSupporters(), sentNotes(), paidNotes()]);
  const approved = (rows ?? []).filter((r) => r.times > 0);
  const waiting = (rows ?? []).filter((r) => r.times === 0);
  // 승인되면 times 가 늘어 옛 "보냈어요"는 저절로 빠진다. 한 사람은 가장 최근 것 하나만.
  const seen = new Set<string>();
  const todo = sent.filter((n) => rows?.some((r) => r.code === n.code && r.times === n.times) && !seen.has(n.code) && seen.add(n.code));
  const paidBy = new Map<string, number>();
  for (const p of paid) paidBy.set(p.code, (paidBy.get(p.code) ?? 0) + p.amount);
  const total = paid.reduce((n, p) => n + p.amount, 0);
  return (
    <main className="shell">
      <BackHome />
      <h1 className={styles.title}>후원 확인</h1>
      <p className={styles.sub}>은행 앱에서 입금 시간과 금액이 맞으면 「선물 보내기」만 누르세요. 입금자명은 코드가 아닐 수 있어요. 확인 전에 여러 번 보냈으면 합친 금액으로 떠요.</p>
      {rows === null && <p className={styles.error}>supporters 표가 아직 없어요 — npx supabase db push (마이그레이션 42)</p>}
      <h2 className={styles.h2}>🔔 보냈대요 {todo.length}명</h2>
      {todo.length === 0 && <p className={styles.empty}>지금은 없어요</p>}
      <ul className={styles.list}>
        {todo.map((n) => (
          <SentRow key={`${n.code}.${n.times}`} code={n.code} times={n.times} amount={n.amount} when={when(n.at)} />
        ))}
      </ul>

      <h2 className={styles.h2}>코드로 직접 보내기</h2>
      <ApproveForm />
      <p className={styles.sub} style={{ marginTop: 10 }}>
        <Link href="/ear?gift=demo" style={{ color: "var(--volt)" }}>
          🎁 상자 여는 화면 미리 보기
        </Link>
      </p>

      <h2 className={styles.h2}>
        후원자 {approved.length}명 · 받은 금액 {total.toLocaleString()}원 (12/30부터)
      </h2>
      {approved.length === 0 && <p className={styles.empty}>아직 없어요</p>}
      <ul className={styles.list}>
        {approved.map((r) => (
          <li key={r.code} className={styles.row}>
            <div className={styles.rowHead}>
              <b className={styles.name}>🍪 {r.code}</b>
              <span className={styles.meta}>
                {r.times}번 · 마지막 {when(r.approved_at)}
              </span>
            </div>
            <p className={styles.line}>
              마지막 선물 {unopened({ code: r.code, times: r.times, skins: [], lives: r.lives, gift: r.last_gift }, r.times - 1).map((g) => giftLabel(g, "ko")).join(", ") || "—"} · 남은 목숨 {r.lives}
              {paidBy.has(r.code) ? ` · ${paidBy.get(r.code)!.toLocaleString()}원` : ""}
            </p>
          </li>
        ))}
      </ul>

      <h2 className={styles.h2}>코드만 받고 아직 확인 전 {waiting.length}명</h2>
      <ul className={styles.list}>
        {waiting.slice(0, 60).map((r) => (
          <li key={r.code} className={styles.row}>
            <div className={styles.rowHead}>
              <b className={styles.name}>{r.code}</b>
              <span className={styles.meta}>코드 받은 때 {when(r.created_at)}</span>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
