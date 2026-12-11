"use client";

/**
 * A lesson's reading, for young students (owner, 2026-12-11): one section per screen with a progress bar and
 * one big Next button, then "I finished reading!" → a star and "Open my homework". A lesson already read
 * opens on "You read this!" with its parts listed, and "Read it again" walks it once more.
 *
 * The data and the rules are the same as before: the homework id arrives only once it is released AND
 * earned (``require_read_confirmation``), so the page never offers a homework the server withholds.
 */

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, BookOpen, Check, RefreshCw, Star } from "lucide-react";

import { Skeleton } from "@/components/ui";
import type { RoadmapReading, RoadmapSection } from "./readingApi";
import { isValidDeliveryId, useMarkRoadmapRead, useRoadmapReading } from "./hooks";

/**
 * A stored passage, as paragraphs.
 *
 * The body is PLAIN TEXT by decision — blank lines separate paragraphs and nothing else is
 * interpreted. Storing HTML would put author-supplied markup on a student's page, and this
 * repo already has a `SafeHtml` component and a written set of rules about the few places
 * that is allowed. A reading page is not a good place to add another entrance.
 */
function Passage({ body }: { body: string }) {
  const paragraphs = useMemo(
    () => body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean),
    [body],
  );
  return (
    <>
      {paragraphs.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </>
  );
}

/** A video, as an iframe for a link and a player for an uploaded file. */
function Video({ url }: { url: string }) {
  // Only the embeddable hosts get an iframe. Anything else — including an R2 signed URL for
  // an uploaded file — is played by the browser's own <video>, which is also the honest
  // fallback: dropping an arbitrary URL into an iframe is how a page ends up framing
  // something nobody meant to embed.
  const embed = toEmbedUrl(url);
  if (embed) {
    return (
      <div style={{ position: "relative", width: "100%", paddingTop: "56.25%", overflow: "hidden", borderRadius: 18 }}>
        <iframe
          src={embed}
          title="Lesson video"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }}
        />
      </div>
    );
  }
  return <video controls preload="metadata" src={url} style={{ width: "100%", background: "#000" }} />;
}

/** YouTube and Vimeo watch links → their embed form. Anything else → null. */
function toEmbedUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^www\./, "");
    if (host === "youtu.be") return `https://www.youtube.com/embed${url.pathname}`;
    if (host === "youtube.com" || host === "m.youtube.com") {
      const id = url.searchParams.get("v");
      if (id) return `https://www.youtube.com/embed/${id}`;
      if (url.pathname.startsWith("/embed/")) return raw;
    }
    if (host === "vimeo.com") return `https://player.vimeo.com/video${url.pathname}`;
    return null;
  } catch {
    return null;
  }
}

function sectionName(section: RoadmapSection, i: number): string {
  if (section.heading) return section.heading;
  if (section.kind === "VIDEO") return "Lesson video";
  if (section.kind === "IMAGE") return section.caption || "Picture";
  return `Part ${i + 1}`;
}

function Section({ section }: { section: RoadmapSection }) {
  return (
    <div className="rk-card rk-section">
      {section.heading ? <h3>{section.heading}</h3> : null}
      {section.kind === "TEXT" && <Passage body={section.body} />}
      {section.kind === "IMAGE" && section.image_url && (
        <figure>
          {/* `unoptimized`: the bucket is private, so this is a signed URL that expires in
              an hour — Next's optimizer would cache a copy that 403s once it lapses. */}
          <Image
            src={section.image_url}
            alt={section.caption || ""}
            width={1200}
            height={800}
            unoptimized
            style={{ width: "100%", height: "auto", objectFit: "contain" }}
          />
          {section.caption && <figcaption>{section.caption}</figcaption>}
        </figure>
      )}
      {section.kind === "VIDEO" && section.video_url && <Video url={section.video_url} />}
    </div>
  );
}

function Shell({ badge, children }: { badge?: string; children: React.ReactNode }) {
  return (
    <div className="rmap rk-read">
      <div className="rk-top">
        <Link href="/roadmap" className="rk-back">
          <ArrowLeft size={18} strokeWidth={2.8} aria-hidden /> Map
        </Link>
        {badge ? <span className="rk-badge">{badge}</span> : null}
      </div>
      {children}
    </div>
  );
}

function StateCard({
  tone,
  icon,
  title,
  text,
  children,
}: {
  tone: "blue" | "orange";
  icon: React.ReactNode;
  title: string;
  text: string;
  children?: React.ReactNode;
}) {
  const pic =
    tone === "blue"
      ? { background: "#e8f0fc", color: "#1f5fbf" }
      : { background: "#fff3ee", color: "#c2410c" };
  return (
    <div className="rk-state">
      <span className="rk-state-pic" style={pic}>
        {icon}
      </span>
      <h2>{title}</h2>
      <p>{text}</p>
      {children}
    </div>
  );
}

export function RoadmapReadingPage({ deliveryId }: { deliveryId: number }) {
  const reading = useRoadmapReading(deliveryId);

  // The invalid-id branch first, and not one of the four: a disabled react-query v5 query
  // reports "pending" forever, so a bad URL would render skeletons that never resolve.
  if (!isValidDeliveryId(deliveryId)) {
    return (
      <Shell>
        <StateCard
          tone="blue"
          icon={<BookOpen size={56} aria-hidden />}
          title="That isn't a lesson link"
          text="The address is missing a lesson number."
        />
      </Shell>
    );
  }

  if (reading.isPending) {
    return (
      <Shell>
        <Skeleton className="h-12 rounded-2xl" />
        <Skeleton className="h-72 rounded-3xl" />
      </Shell>
    );
  }

  if (reading.isError) {
    const status = (reading.error as { response?: { status?: number } })?.response?.status;
    return (
      <Shell>
        {status === 404 ? (
          <StateCard
            tone="blue"
            icon={<BookOpen size={56} aria-hidden />}
            title="Nothing to read here"
            text="This lesson isn't one of yours, or it hasn't reached your class yet."
          />
        ) : (
          // A dropped request is not "no reading". Saying so would send a student away
          // from a page that is sitting there perfectly fine.
          <StateCard
            tone="orange"
            icon={<RefreshCw size={52} aria-hidden />}
            title="Oops! It didn't load"
            text="Nothing is lost. Check your internet and try again."
          >
            <button type="button" className="rk-go" onClick={() => void reading.refetch()}>
              Try again
            </button>
          </StateCard>
        )}
      </Shell>
    );
  }

  return <Reading data={reading.data} deliveryId={deliveryId} />;
}

function Reading({ data, deliveryId }: { data: RoadmapReading; deliveryId: number }) {
  const router = useRouter();
  const markRead = useMarkRoadmapRead(deliveryId);
  const sections = data.sections;
  const n = sections.length;
  // -1 = the overview ("You read this!"); 0…n-1 = a section; n = the finish screen.
  const [step, setStep] = useState(data.read && n > 0 ? -1 : 0);
  const [celebrate, setCelebrate] = useState(false);

  const go = (next: number) => {
    setStep(next);
    window.scrollTo({ top: 0 });
  };

  const homeworkHref =
    data.homework_assignment_id != null
      ? `/classes/${data.classroom_id}/assignments/${data.homework_assignment_id}`
      : null;
  const badge = `Lesson ${data.lesson_number}`;

  const homeworkButton = homeworkHref ? (
    <button type="button" className="rk-go" onClick={() => router.push(homeworkHref)}>
      Open my homework <ArrowRight size={22} strokeWidth={2.8} aria-hidden />
    </button>
  ) : (
    // Read, and still nothing to open. Say which of the two reasons it is rather than
    // showing a dead button: "not released yet" and "you haven't confirmed" are
    // different situations and only one of them is the student's to fix.
    <p className="rk-note">
      {data.homework_released
        ? "Your homework isn't open right now."
        : "No homework yet — it comes after your lesson."}
    </p>
  );

  // Nothing written for this lesson.
  if (n === 0) {
    return (
      <Shell badge={badge}>
        <StateCard
          tone="blue"
          icon={<BookOpen size={56} aria-hidden />}
          title="Nothing to read yet"
          text="Your teacher hasn't added the reading. You can still do your homework!"
        >
          <div className="rk-state-act">{homeworkButton}</div>
        </StateCard>
      </Shell>
    );
  }

  // Already read: the overview.
  if (step === -1) {
    return (
      <Shell badge={badge}>
        <h1 className="rk-h1">{data.title}</h1>
        <div className="rk-card rk-read-ok">
          <span className="rk-ok-dot" aria-hidden>
            <Check size={28} strokeWidth={3} />
          </span>
          <span>
            <b className="rk-title">You read this!</b>
            <span className="rk-muted">Read it again any time.</span>
          </span>
        </div>
        <div className="rk-card">
          <span className="rk-kicker is-muted">In this lesson</span>
          <ol className="rk-toc">
            {sections.map((s, i) => (
              <li key={s.id}>
                <span className="rk-dot" aria-hidden>
                  {i + 1}
                </span>
                {sectionName(s, i)}
              </li>
            ))}
          </ol>
        </div>
        <div className="rk-nav">
          {homeworkButton}
          <button type="button" className="rk-ghost" onClick={() => go(0)}>
            Read it again
          </button>
        </div>
      </Shell>
    );
  }

  // The finish screen: the star, then the homework.
  if (step >= n) {
    const needsConfirm = data.require_read_confirmation && !data.read;
    return (
      <Shell badge={badge}>
        <Progress n={n} step={n} />
        {needsConfirm ? (
          <div className="rk-card rk-done-card">
            <BookOpen size={64} color="#1f5fbf" aria-hidden />
            <span className="rk-title rk-big">All done?</span>
            <p className="rk-muted">Press the button and your homework opens.</p>
          </div>
        ) : (
          <div className="rk-card rk-done-card" aria-live="polite">
            <Star size={110} fill="currentColor" className="rk-bigstar" aria-hidden />
            <span className="rk-title rk-big">{celebrate ? "Great reading!" : "You read it all!"}</span>
            <p className="rk-muted">
              {homeworkHref ? "Your homework is open now. Finish it to win your star." : "Well done!"}
            </p>
          </div>
        )}
        {markRead.isError && (
          <p role="alert" className="rk-note is-bad">
            That didn&apos;t save — press the button again.
          </p>
        )}
        <div className="rk-nav">
          {needsConfirm ? (
            <button
              type="button"
              className="rk-go is-green"
              disabled={markRead.isPending}
              onClick={() => markRead.mutate(undefined, { onSuccess: () => setCelebrate(true) })}
            >
              {markRead.isPending ? "Saving…" : "I finished reading!"}
            </button>
          ) : (
            homeworkButton
          )}
          <button type="button" className="rk-ghost" onClick={() => go(n - 1)}>
            Back
          </button>
        </div>
      </Shell>
    );
  }

  // One section.
  const last = step === n - 1;
  return (
    <Shell badge={badge}>
      <Progress n={n} step={step} />
      {step === 0 ? <h1 className="rk-h1">{data.title}</h1> : null}
      <Section section={sections[step]} />
      <div className="rk-nav">
        <button type="button" className="rk-go" onClick={() => go(step + 1)}>
          {last ? "I'm at the end" : "Next"} <ArrowRight size={22} strokeWidth={2.8} aria-hidden />
        </button>
        {step > 0 ? (
          <button type="button" className="rk-ghost" onClick={() => go(step - 1)}>
            Back
          </button>
        ) : null}
      </div>
    </Shell>
  );
}

/** One bar per section plus the finish: green behind, blue for where they are. */
function Progress({ n, step }: { n: number; step: number }) {
  return (
    <div
      className="rk-progress"
      role="progressbar"
      aria-valuemin={1}
      aria-valuemax={n + 1}
      aria-valuenow={step + 1}
      aria-label={`Step ${step + 1} of ${n + 1}`}
    >
      {Array.from({ length: n + 1 }, (_, i) => (
        <i key={i} data-s={i < step ? "done" : i === step ? "now" : "todo"} />
      ))}
    </div>
  );
}
