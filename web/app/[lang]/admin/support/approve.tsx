"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { giftLabel, PLANS } from "@/lib/support";
import styles from "../challenges/admin.module.css";

async function post(body: object): Promise<{ ok: boolean; text: string }> {
  try {
    const res = await fetch("/api/admin/support", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, text: `⚠️ ${j.error ?? res.status}` };
    if (!j.gifts) return { ok: true, text: "치웠어요" };
    return {
      ok: true,
      text: `✓ ${j.status.code} 선물 보냄: ${(j.gifts as string[]).map((g) => giftLabel(g, "ko")).join(", ")} · ${j.pushed ? "폰 알림도 보냄" : "폰 알림은 못 보냄(앱을 열면 상자가 보여요)"}`,
    };
  } catch {
    return { ok: false, text: "⚠️ 연결이 끊겼어요. 새로고침해서 승인됐는지 먼저 확인해 주세요" };
  }
}

/** 받은 금액 — 자주 쓰는 금액은 한 번에, 아니면 직접. */
function Amount({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className={styles.actions}>
      {PLANS.map((p) => (
        <button key={p.min} type="button" className={value === String(p.min) ? styles.approve : styles.neutral} onClick={() => onChange(String(p.min))}>
          {p.min.toLocaleString()}원
        </button>
      ))}
      <input
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        inputMode="numeric"
        aria-label="받은 금액"
        style={{ width: 90, padding: "8px 10px", borderRadius: 10, border: "1px solid var(--rule)", background: "var(--panel-hi)", color: "var(--white)", fontSize: 16 }}
      />
      원
    </div>
  );
}

/** "보냈어요"를 누른 사람 한 명 — 금액이 미리 채워져 있어 입금만 맞으면 한 번 누르면 끝. */
export function SentRow({ code, times, amount, when }: { code: string; times: number; amount: number; when: string }) {
  const router = useRouter();
  const [value, setValue] = useState(String(amount));
  const [msg, setMsg] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const run = async (body: object) => {
    setState("busy");
    const r = await post({ code, ...body });
    setMsg(r.text);
    setState(r.ok ? "done" : "idle");
    if (r.ok) window.setTimeout(() => router.refresh(), 4000);
  };
  return (
    <li className={styles.row}>
      <div className={styles.rowHead}>
        <b className={styles.name}>
          {code} · {amount.toLocaleString()}원
        </b>
        <span className={styles.meta}>
          {when} · {times === 0 ? "첫 후원" : `${times + 1}번째`}
        </span>
      </div>
      {state !== "done" && (
        <>
          <Amount value={value} onChange={setValue} />
          <div className={styles.actions}>
            <button type="button" className={styles.approve} disabled={state === "busy"} onClick={() => void run({ amount: Number(value), times })}>
              {state === "busy" ? "…" : "입금 맞아요 · 선물 보내기"}
            </button>
            <button type="button" className={styles.reject} disabled={state === "busy"} onClick={() => void run({ action: "clear" })}>
              입금 없음
            </button>
          </div>
        </>
      )}
      {msg && <p className={styles.line}>{msg}</p>}
    </li>
  );
}

/** 버튼을 안 누르고 보낸 사람 — 입금자명의 코드를 직접 넣는다. */
export function ApproveForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [amount, setAmount] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !code.trim() || !amount) return;
    setBusy(true);
    setMsg(null);
    const r = await post({ code, amount: Number(amount) });
    setMsg(r.text);
    if (r.ok) {
      setCode("");
      setAmount("");
      router.refresh();
    }
    setBusy(false);
  };

  return (
    <form className={styles.row} onSubmit={submit}>
      <input
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder="코코7K3F"
        aria-label="후원 코드"
        autoCapitalize="characters"
        autoComplete="off"
        style={{ padding: "12px 14px", borderRadius: 12, border: "1px solid var(--rule)", background: "var(--panel-hi)", color: "var(--white)", fontSize: 16 }}
      />
      <Amount value={amount} onChange={setAmount} />
      <div className={styles.actions}>
        <button type="submit" className={styles.approve} disabled={busy || !code.trim() || !amount}>
          {busy ? "…" : "선물 보내기"}
        </button>
      </div>
      {msg && <p className={styles.line}>{msg}</p>}
    </form>
  );
}
