"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { giftLabel } from "@/lib/support";
import styles from "../challenges/admin.module.css";

export function ApproveForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !code.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/support", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setMsg(`⚠️ ${j.error ?? res.status}`);
      else {
        setMsg(`✓ ${j.status.code} 승인 — ${j.status.times}번째 · 선물 ${giftLabel(j.status.gift, "ko")}`);
        setCode("");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={styles.login} onSubmit={submit}>
      <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="코코7K3F" autoCapitalize="characters" autoComplete="off" />
      <button type="submit" disabled={busy}>
        {busy ? "…" : "입금 확인 · 승인"}
      </button>
      {msg && <p>{msg}</p>}
    </form>
  );
}
