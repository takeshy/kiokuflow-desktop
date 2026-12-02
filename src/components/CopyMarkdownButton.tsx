import { useEffect, useState } from "react";
import { Check, CircleAlert, Copy } from "lucide-react";
import { useI18n } from "../i18n/context";

export function CopyMarkdownButton({ content }: { content: string | undefined }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  useEffect(() => {
    if (status !== "copied" && status !== "failed") return;
    const timer = window.setTimeout(() => setStatus("idle"), 2000);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    if (content === undefined) return;
    setStatus("copying");
    try {
      if (window.runtime?.ClipboardSetText) {
        await window.runtime.ClipboardSetText(content);
      } else {
        await navigator.clipboard.writeText(content);
      }
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  const Icon = status === "copied" ? Check : status === "failed" ? CircleAlert : Copy;
  const feedback = status === "copied" ? t("memo.copied") : status === "failed" ? t("memo.copyFailed") : "";
  const title = feedback || t("widget.copyMarkdown");
  return (
    <button type="button" className="widget-icon-button widget-copy-markdown"
      onClick={copy} disabled={content === undefined || status === "copying"} title={title} aria-label={title}>
      <Icon size={15} aria-hidden="true" />
      <span className="widget-copy-label">{feedback || t("widget.copyAll")}</span>
      <span className="widget-copy-feedback" role="status">{feedback}</span>
    </button>
  );
}
