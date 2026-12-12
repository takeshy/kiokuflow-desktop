import { useState } from "react";
import { useI18n } from "../../i18n/context";
import type { LiveWriteReview } from "./live-workspace";

export type PendingReview = LiveWriteReview & { finish: (decision: boolean | string) => void };

// Show only the affected passage, including enough context to locate it in a long note.
function changes(before: string, after: string) {
  const a = before ? before.split("\n") : [];
  const b = after.split("\n");
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a[a.length - end - 1] === b[b.length - end - 1]) end++;
  return {
    above: a.slice(Math.max(0, start - 2), start),
    removed: a.slice(start, a.length - end),
    added: b.slice(start, b.length - end),
    below: a.slice(a.length - end, a.length - end + 2),
  };
}

export function LiveReview({ review }: { review: PendingReview }) {
  const { t } = useI18n();
  const [feedback, setFeedback] = useState("");
  const diff = changes(review.before, review.after);
  return <section className="live-review">
    <strong>{t("live.review")} · {review.path}</strong>
    <pre>{Object.entries(diff).map(([type, lines]) => lines.length > 0 &&
      <span key={type} className={type}>{lines.map(line =>
        (type === "added" ? "+ " : type === "removed" ? "− " : "  ") + line).join("\n")}</span>)}</pre>
    <input aria-label={t("live.revise")} placeholder={t("live.revise")} value={feedback} onChange={event => setFeedback(event.target.value)} />
    <div>
      <button className="speech-secondary-button" type="button" onClick={() => review.finish(false)}>{t("live.cancel")}</button>
      <button className="live-conversation-primary" type="button" onClick={() => review.finish(feedback.trim() || true)}>
        {t(feedback.trim() ? "live.revise" : "live.apply")}
      </button>
    </div>
  </section>;
}
