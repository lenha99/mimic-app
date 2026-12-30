import { redirect } from "next/navigation";
import { PassCard } from "@/components/pass/pass-card";
import { signAudio } from "@/lib/audio-url";
import { normalizeAvatar } from "@/lib/avatar";
import { createClient } from "@/lib/supabase/server";
import { SignOutButton } from "./sign-out-button";
import { NicknameEditor } from "./nickname-editor";
import { ClaimPending } from "./claim-pending";
import { DeleteAccount } from "./delete-account";
import Link from "next/link";
import { VoiceAvatar } from "@/components/voice-avatar";
import { MyChallenges, type MyChallenge } from "./my-challenges";
import { MyRecordings, type MyRecording } from "./my-recordings";
import { isAdmin } from "@/lib/admin";
import { createServiceClient } from "@/lib/supabase/service";
import { followerCount } from "@/lib/social-server";
import { AdminLinks } from "./admin-links";
import { MySocial } from "./my-social";
import { MyWeekly } from "./my-weekly";
import { myAwards, myEntries } from "@/lib/weekly-server";
import { ScreenTour } from "@/components/onboarding/tours";
import { TourHelp } from "@/components/onboarding/tour";
import { getLang } from "@/lib/i18n-server";
import { tr } from "@/lib/i18n";
import { memeText } from "@/lib/meme-i18n";
import { LangSwitch } from "@/components/lang";
import { CocoTreat } from "@/components/coco-treat";
import { LoungeCard } from "@/components/lounge";
import styles from "./profile.module.css";

/**
 * TODO(Dev A): 내 순위 뱃지.
 * profiles row는 /auth/callback의 ensureProfile()이 첫 로그인 때 만들어줌.
 */
export default async function ProfilePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");
  const lang = await getLang();
  const t = tr(lang);

  const [{ data: profile }, { data: recordings }, { data: memes }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase
      .from("recordings")
      .select("id, meme_id, score, grade, is_public, shared, hidden, audio_path, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("memes").select("id, title"),
  ]);
  // 내 챌린지 (RLS: 내 것은 상태와 상관없이 보인다).
  const { data: challenges } = await supabase
    .from("challenges")
    .select("id, title, emoji, line, status")
    .eq("creator_id", user.id)
    .order("created_at", { ascending: false })
    .limit(30);

  const [admin, awards, weeklyEntries, social] = await Promise.all([
    adminCounts(),
    myAwards(user.id).catch(() => []),
    myEntries(user.id).catch(() => []),
    socialCounts(user.id).catch(() => ({ followers: 0, unread: 0, dmUnread: 0 })),
  ]);

  // 내 녹음만 조회했으니(user_id 조건 + RLS) 서명해도 된다.
  const urls = await signAudio((recordings ?? []).map((r) => r.audio_path));
  const items: MyRecording[] = (recordings ?? []).map((r) => ({
    id: r.id,
    memeTitle: memeText({ id: r.meme_id, title: memes?.find((m) => m.id === r.meme_id)?.title ?? r.meme_id, source: "" }, lang).title,
    score: r.score,
    grade: r.grade,
    isPublic: r.is_public,
    shared: Boolean(r.shared),
    hidden: r.hidden,
    audioUrl: urls.get(r.audio_path) ?? null,
    createdAt: r.created_at,
  }));

  return (
    <main className="shell">
      <div className={styles.head}>
        <div>
          <div className="eyebrow">{t("마이 프로필", "My profile")}</div>
          <p className={styles.email}>
            {/* 아이디 가입자의 이메일은 내부 주소라 보여줄 이유가 없다 (lib/id-account.ts). */}
            {typeof user.user_metadata?.username === "string"
              ? `@${user.user_metadata.username}`
              : (user.email ?? user.id)}
          </p>
        </div>
        <span className={styles.headRight}>
          <TourHelp id="profile" />
          <SignOutButton />
        </span>
      </div>

      <ClaimPending />

      {profile ? (
        <div className={styles.stack}>
          {admin && <AdminLinks pending={admin.pending} feedback={admin.feedback} reported={admin.reported} support={admin.support} />}
          <PassCard />
          <LoungeCard via="profile" />
          <MySocial
            nickname={profile.nickname}
            followers={social.followers}
            unread={social.unread}
            dmUnread={social.dmUnread}
            dmPolicy={(profile as { dm_policy?: "followers" | "off" }).dm_policy ?? "followers"}
          />
          <div className={styles.card} data-tour="profile-nick">
            <p className={styles.nickname}>{profile.nickname}</p>
            <NicknameEditor userId={user.id} initialNickname={profile.nickname} />
          </div>
          <Link href="/avatar" className={styles.avatarCard} data-tour="profile-avatar">
            <VoiceAvatar avatar={normalizeAvatar(profile.avatar)} size={72} />
            <span>
              <strong>{t("내 캐릭터", "My character")}</strong>
              <em>{t("버럭이·할머니·MZ… 꾸미러 가기 →", "Grumpy, Grandma, Gen Z… customize →")}</em>
            </span>
          </Link>
          {/* 동적 페이지라 요청 시각이 곧 지금이다. */}
          <div data-tour="profile-weekly">
            {/* eslint-disable-next-line react-hooks/purity */}
            <MyWeekly awards={awards} entries={weeklyEntries} now={Date.now()} />
          </div>
          <div data-tour="profile-challenges">
            <MyChallenges items={(challenges ?? []) as MyChallenge[]} />
          </div>
          <div data-tour="profile-recordings">
            <MyRecordings items={items} />
          </div>
          <Link href="/?tour=1" className={styles.guideLink}>
            {t("사용법 다시 보기 →", "Replay the tour →")}
          </Link>
          <p className={styles.lang}>
            <LangSwitch />
          </p>
          <DeleteAccount />
        </div>
      ) : (
        <p className={styles.warn}>
          {t(
            "프로필을 불러오지 못했어요. 로그아웃했다가 다시 로그인해 주세요.",
            "Couldn't load your profile. Please log out and log back in.",
          )}
        </p>
      )}
      <CocoTreat place="me" loud={false} show="gift" />
      <div style={{ marginTop: 20 }}>
        <CocoTreat place="me.give" loud={false} show="give" />
      </div>
      <ScreenTour id="profile" />
    </main>
  );
}

/** 운영자면 메뉴에 띄울 숫자, 아니면 null. */
async function adminCounts(): Promise<{ pending: number; feedback: number; reported: number; support: { waiting: number; fans: number } } | null> {
  if (!(await isAdmin())) return null;
  const service = createServiceClient();
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [{ count: pending }, { count: feedback }, { count: reported }, { count: waiting }, { count: fans }] = await Promise.all([
    service.from("challenges").select("id", { count: "exact", head: true }).eq("status", "pending"),
    service.from("app_feedback").select("id", { count: "exact", head: true }).gte("created_at", since),
    service.from("weekly_entries").select("id", { count: "exact", head: true }).gt("reports", 0),
    // 후원(마이그레이션 42) — 표가 없으면 0
    service.from("supporters").select("owner", { count: "exact", head: true }).eq("times", 0).gte("created_at", since),
    service.from("supporters").select("owner", { count: "exact", head: true }).gt("times", 0),
  ]);
  return { pending: pending ?? 0, feedback: feedback ?? 0, reported: reported ?? 0, support: { waiting: waiting ?? 0, fans: fans ?? 0 } };
}

/** 내 목소리에 돌아온 것 — 구독자 수, 안 읽은 알림(메시지 제외), 안 읽은 메시지. 표가 아직 없으면 0. */
async function socialCounts(userId: string): Promise<{ followers: number; unread: number; dmUnread: number }> {
  const service = createServiceClient();
  const [{ count: followers }, { count: unread }, { data: threads }] = await Promise.all([
    followerCount(`u:${userId}`, service).then((count) => ({ count })),
    service
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("read_at", null)
      .not("kind", "in", "(dm,dm_request)"),
    service.from("dm_threads").select("id").or(`a.eq.${userId},b.eq.${userId}`).limit(200),
  ]);
  const ids = (threads ?? []).map((x) => x.id);
  const { count: dmUnread } = ids.length
    ? await service.from("dm_messages").select("id", { count: "exact", head: true }).in("thread_id", ids).neq("sender", userId).is("read_at", null)
    : { count: 0 };
  return { followers: followers ?? 0, unread: unread ?? 0, dmUnread: dmUnread ?? 0 };
}
