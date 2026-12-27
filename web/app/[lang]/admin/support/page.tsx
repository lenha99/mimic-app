import type { Metadata } from "next";
import { BackHome } from "@/components/back-home";
import { isAdmin } from "@/lib/admin";
import { giftLabel } from "@/lib/support";
import { listSupporters } from "@/lib/support-server";
import { AdminLogin } from "../challenges/review";
import styles from "../challenges/admin.module.css";
import { ApproveForm } from "./approve";

export const metadata: Metadata = { title: "후원 확인", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

/**
 * 운영자 — 코코 후원 확인(12/27). 은행 앱 입금 내역의 입금자명(후원 코드)을 넣고 승인하면
 * 그 사람에게 🍪 배지 + 랜덤 선물(헤드셋 색·후원 목숨 3개)이 간다. 같은 코드로 또 보내면 또 승인.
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
  const rows = await listSupporters();
  const approved = (rows ?? []).filter((r) => r.times > 0);
  const waiting = (rows ?? []).filter((r) => r.times === 0);
  return (
    <main className="shell">
      <BackHome />
      <h1 className={styles.title}>후원 확인</h1>
      <p className={styles.sub}>은행 앱 입금자명에 찍힌 코드(예: 코코7K3F)를 넣고 승인하세요. 이름으로 온 입금은 아래 대기 목록에서 시간으로 맞춰 보세요.</p>
      {rows === null && <p className={styles.error}>supporters 표가 아직 없어요 — npx supabase db push (마이그레이션 42)</p>}
      <ApproveForm />

      <h2 className={styles.h2}>후원자 {approved.length}명</h2>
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
              마지막 선물 {giftLabel(r.last_gift, "ko") || "—"} · 헤드셋 {r.skins.length}개 · 남은 목숨 {r.lives} · {r.owner.startsWith("u:") ? "계정" : "기기"}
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
