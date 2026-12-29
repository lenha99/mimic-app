import styles from "./gift.module.css";

export type BurstKind = "money" | "fire" | "hearts";
const FIRE = ["#FF5FA2", "#FFC93C", "#4FB4FF", "#5FE08A", "#B57BFF", "#FF7A45"];

/**
 * 한 번 터지고 사라지는 효과 — 돈벼락 · 불꽃놀이 · 하트. 다시 터뜨리려면 key 를 바꾼다.
 * 부모는 position: relative. CSS 로만 움직여서 게임 시계(rAF)를 건드리지 않는다.
 */
export function FxBurst({ kind, count = 14, wide = false }: { kind: BurstKind; count?: number; wide?: boolean }) {
  return (
    <span className={styles.burst} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => {
        // 자리는 번호로 정한다(황금각) — 렌더마다 같아서 그리는 중에 튀지 않는다.
        const a = i * 2.39996;
        const far = (wide ? 150 : 84) * (0.55 + ((i * 7) % 10) / 20);
        const x = Math.cos(a) * far;
        const y = Math.sin(a) * far - (kind === "money" ? 34 : 0);
        const style = {
          "--x": `${x.toFixed(1)}px`,
          "--y": `${y.toFixed(1)}px`,
          "--fall": kind === "fire" ? "24px" : `${wide ? 260 : 130}px`,
          animationDelay: `${(i % 5) * 28}ms`,
          ...(kind === "fire" ? { background: FIRE[i % FIRE.length], color: FIRE[i % FIRE.length] } : {}),
        } as React.CSSProperties;
        return (
          <i key={i} className={kind === "money" ? styles.coin : kind === "fire" ? styles.spark : styles.heart} style={style}>
            {kind === "money" ? "₩" : kind === "hearts" ? "❤️" : ""}
          </i>
        );
      })}
    </span>
  );
}
