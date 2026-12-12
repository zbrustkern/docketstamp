"use client";

import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { US_STATE_CODES, CREDIT_HOLD_SLUG, GEOGRAPHIC_EXCLUSIONS, GEOGRAPHIC_AVAILABILITY_MESSAGE, effectiveAllowedStates, withGeographicExclusions } from "@/src/lib/docket/template-policy";
import type {
  AdminTemplateCatalogEntry,
  AdminTemplatesResponse,
  GeoRule,
  GlobalTemplatePolicy,
  ReviewStatus,
  TemplateSettings,
  TemplateSource,
} from "@/src/lib/docket/template-policy";

type DraftReview = { status: ReviewStatus; reviewer: string; reviewBy: string; evidenceUrl: string; notes: string };
type MutationBody = Record<string, unknown>;
type PendingMutation = { body: MutationBody; confirmation: string };
type DraftSource = TemplateSource & { originalIndex?: number };
type Scope = "global" | "template";
type LeaveGuard = React.Ref<() => boolean>;

const card = "min-w-0 rounded-2xl border border-stone-200 bg-white p-4 sm:p-5 shadow-sm";
const input = "mt-1 min-h-11 min-w-0 w-full max-w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base sm:text-sm text-stone-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-200 disabled:bg-stone-100";
const button = "inline-flex min-h-11 items-center justify-center rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50";
const primaryButton = "inline-flex min-h-11 items-center justify-center rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-black disabled:cursor-not-allowed disabled:opacity-50";

function parseStates(value: string): string[] {
  return [...new Set(value.split(/[\s,]+/).map((state) => state.trim().toUpperCase()).filter(Boolean))];
}

function invalidStateTokens(value: string): string[] {
  const allowed = new Set<string>(US_STATE_CODES);
  return [...new Set(value.split(/[\s,]+/).map((state) => state.trim().toUpperCase()).filter((state) => state && !allowed.has(state)))];
}

function describeGeoRule(rule: GeoRule): string {
  if (rule.mode === "all") return "all jurisdictions";
  if (!rule.states.length) return rule.mode === "allowlist" ? "none" : "all jurisdictions";
  const states = rule.states.join(", ");
  return rule.mode === "allowlist" ? `only ${states}` : `all except ${states}`;
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
}

function safeHttpUrl(value: string): string | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

const detail = "border-t border-stone-200 py-1 open:pb-4";
const summary = "cursor-pointer py-3 text-sm font-semibold text-stone-800";
const checkbox = "h-5 w-5 shrink-0 accent-sky-800";
const warning = "rounded-lg bg-amber-50 p-3 text-sm text-amber-950";
const errorBox = "rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900";

function allowedSummary(rules: GeoRule[]) {
  const allowed = effectiveAllowedStates(rules);
  const excluded = US_STATE_CODES.filter(code => !allowed.includes(code));
  if (!allowed.length) return "None";
  if (!excluded.length) return "All 50 states and DC";
  return allowed.length <= excluded.length ? allowed.join(", ") : `All except ${excluded.join(", ")}`;
}

function coverageSummary(entry: AdminTemplateCatalogEntry, global: GlobalTemplatePolicy, settings: GlobalTemplatePolicy = entry.policy, review?: DraftReview) {
  const residence = allowedSummary([global.residence, settings.residence]);
  const property = entry.category === "tenant" ? allowedSummary([global.property, settings.property]) : null;
  const current = review ? review.status === "approved" && !!review.reviewer.trim() && !!safeHttpUrl(review.evidenceUrl) && Date.parse(review.reviewBy) > Date.now() : entry.reviewCurrent;
  const status = !global.enabled ? "All letters paused" : !settings.enabled ? "Paused"
    : (review?.status ?? entry.policy.review.status) === "hold" ? "Review hold"
    : (global.requireCurrentReview || settings.requireCurrentReview) && !current ? "Review required"
    : residence === "None" || property === "None" ? "No eligible locations" : "Available";
  return { status, residence, property };
}

function Coverage({ value }: { value: ReturnType<typeof coverageSummary> }) {
  return <div className="space-y-1 text-sm">
    <strong className={value.status === "Available" ? "text-emerald-800" : "text-amber-900"}>{value.status}</strong>
    <div>Residence · {value.residence}</div>
    {value.property && <div>Rental property · {value.property}</div>}
  </div>;
}

function GeoRuleEditor({ title, description, rule, onChange }: {
  title: string; description: string; rule: GeoRule; onChange: (next: GeoRule) => void;
}) {
  const id = React.useId();
  // Keep spaces and punctuation while typing. The parent always sees the latest
  // tokens, including invalid codes, before a save or a navigation attempt.
  const [rawStates, setRawStates] = useState(rule.states.join(", "));
  const invalidStates = invalidStateTokens(rawStates);
  return (
    <fieldset className="min-w-0 space-y-2 rounded-lg bg-stone-50 p-3">
      <legend className="text-sm font-semibold">{title}</legend>
      <p className="text-xs leading-5 text-stone-600">{description}</p>
      <label className="block text-xs font-semibold">Include
        <select className={input} value={rule.mode} onChange={event => {
          const mode = event.target.value as GeoRule["mode"];
          if (mode === "all") { setRawStates(""); onChange({ mode, states: [] }); }
          else onChange({ ...rule, mode });
        }}>
          <option value="all">All jurisdictions</option>
          <option value="allowlist">Only listed jurisdictions</option>
          <option value="blocklist">All except those listed</option>
        </select>
      </label>
      {rule.mode !== "all" && <>
        <label className="block text-xs font-semibold">State codes
          <textarea className={`${input} min-h-16 font-mono`} value={rawStates}
            onChange={event => { setRawStates(event.target.value); onChange({ ...rule, states: parseStates(event.target.value) }); }}
            onBlur={() => { if (!invalidStates.length) setRawStates(rule.states.join(", ")); }}
            aria-invalid={!!invalidStates.length} aria-describedby={id} />
        </label>
        <p id={id} className="text-xs leading-5">
          {invalidStates.length ? <span className="text-rose-800" role="alert">Unknown codes · {invalidStates.join(", ")}</span>
            : "Separate two-letter state codes or DC with commas."}
          {rule.mode === "allowlist" && !rule.states.length && " An empty list blocks all locations."}
        </p>
      </>}
    </fieldset>
  );
}

function SourceEditor({ sources, disabled, onChange }: { sources: DraftSource[]; disabled: boolean; onChange: (sources: DraftSource[]) => void }) {
  const update = (index: number, patch: Partial<TemplateSource>) => onChange(sources.map((source, i) => i === index ? { ...source, ...patch } : source));
  return (
    <section className="space-y-3" aria-labelledby="template-sources-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="template-sources-heading" className="text-sm font-semibold text-stone-900">Source records</h3>
          <p className="text-xs text-stone-600">Recording a source does not make this an official government form.</p>
        </div>
        <button type="button" className={button} disabled={disabled || sources.length >= 20} onClick={() => onChange([...sources, { kind: "original", title: "Original content", url: "", jurisdiction: "", retrievedAt: new Date().toISOString().slice(0, 10), reuseStatus: "unverified", notes: "" }])}>Add source</button>
      </div>
      {sources.length === 0 && <p className="rounded-lg bg-stone-50 p-3 text-xs text-stone-600">No source record added. Existing content is not automatically classified as an official template.</p>}
      {sources.map((source, index) => (
        <fieldset key={`${index}-${source.kind}`} className="grid min-w-0 gap-3 rounded-xl border border-stone-200 p-3 sm:grid-cols-2" disabled={disabled}>
          <legend className="px-1 text-xs font-semibold text-stone-600">Source {index + 1}</legend>
          <label className="text-xs font-semibold text-stone-700">Source kind
            <select className={input} value={source.kind} onChange={(event) => update(index, { kind: event.target.value as TemplateSource["kind"] })}>
              <option value="original">Original content</option><option value="official_guidance">Official guidance</option><option value="official_sample">Official sample</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-stone-700">Title<input className={input} maxLength={160} value={source.title} onChange={(event) => update(index, { title: event.target.value })} /></label>
          <label className="text-xs font-semibold text-stone-700 sm:col-span-2">Source URL<input className={input} type="url" maxLength={500} value={source.url} onChange={(event) => update(index, { url: event.target.value })} placeholder={source.kind === "original" ? "Optional for original content" : "https://…"} /></label>
          {safeHttpUrl(source.url) && <p className="-mt-2 break-all text-xs sm:col-span-2"><a className="text-sky-800 underline" href={safeHttpUrl(source.url) || undefined} target="_blank" rel="noreferrer">Open source: {source.title || source.url}</a></p>}
          <label className="text-xs font-semibold text-stone-700">Jurisdiction<input className={input} maxLength={120} value={source.jurisdiction} onChange={(event) => update(index, { jurisdiction: event.target.value })} placeholder="Federal, CA, etc." /></label>
          <label className="text-xs font-semibold text-stone-700">Retrieved date<input className={input} type="date" value={source.retrievedAt.slice(0, 10)} onChange={(event) => update(index, { retrievedAt: event.target.value })} /></label>
          <label className="text-xs font-semibold text-stone-700">Reproduction status
            <select className={input} value={source.reuseStatus} onChange={(event) => update(index, { reuseStatus: event.target.value as TemplateSource["reuseStatus"] })}>
              <option value="unverified">Unverified</option><option value="permitted">Permitted</option><option value="restricted">Restricted</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-stone-700 sm:col-span-2">Notes<textarea className={`${input} min-h-16`} maxLength={1000} value={source.notes} onChange={(event) => update(index, { notes: event.target.value })} /></label>
          <div className="sm:col-span-2"><button type="button" className="min-h-11 text-sm font-semibold text-rose-700 underline" disabled={disabled}
            onClick={() => {
              if (window.confirm(`Remove “${source.title || "Untitled source"}” from this letter? This change takes effect only after you save.`)) {
                onChange(sources.filter((_, i) => i !== index));
              }
            }}>Remove source record</button></div>
        </fieldset>
      ))}
    </section>
  );
}

function LetterDetails({ selected, data }: { selected: AdminTemplateCatalogEntry; data: AdminTemplatesResponse }) {
  return <details className={detail}>
    <summary className={summary}>Letter text, fields and saved review</summary>
    <p className="break-all font-mono text-xs">{selected.slug} · {selected.category}</p>
            <dl className="mt-4 grid gap-2 rounded-xl bg-stone-50 p-3 text-xs sm:grid-cols-2"><div><dt className="font-semibold text-stone-600">Content digest</dt><dd className="mt-1 break-all font-mono text-[10px]">{selected.contentDigest}</dd></div><div><dt className="font-semibold text-stone-600">Review status</dt><dd className="mt-1">{selected.policy.review.status} · {selected.reviewCurrent ? "current" : "not current"}</dd></div><div><dt className="font-semibold text-stone-600">Reviewed by / date</dt><dd className="mt-1">{selected.policy.review.reviewer || "Not recorded"} · {formatDate(selected.policy.review.reviewedAt)}</dd></div><div><dt className="font-semibold text-stone-600">Review by</dt><dd className="mt-1">{formatDate(selected.policy.review.reviewBy)}</dd></div><div className="sm:col-span-2"><dt className="font-semibold text-stone-600">Review evidence</dt><dd className="mt-1 break-all">{safeHttpUrl(selected.policy.review.evidenceUrl) ? <a href={safeHttpUrl(selected.policy.review.evidenceUrl) || undefined} target="_blank" rel="noreferrer" className="text-sky-800 underline">{selected.policy.review.evidenceUrl}</a> : selected.policy.review.evidenceUrl || "No evidence reference"}</dd></div>{selected.policy.review.notes && <div className="sm:col-span-2"><dt className="font-semibold text-stone-600">Review notes</dt><dd className="mt-1 whitespace-pre-wrap">{selected.policy.review.notes}</dd></div>}</dl>
            {selected.policy.review.status === "approved" && !selected.reviewCurrent && <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">Approval record is stale, expired, or incomplete for the current compiled content. It is not counted as current review.</p>}
            <p className="mt-3 font-semibold">Read-only compiled letter and fields</p><p className="mt-2 text-xs text-stone-600">This is the current deterministic source. It cannot be edited here. The mandatory UPL footer is shown exactly as configured.</p><h3 className="mt-4 text-sm font-bold">Printed heading</h3><p className="mt-1 text-sm">{selected.documentHeaderTitle}</p><h3 className="mt-4 text-sm font-bold">Subject line template</h3><p className="mt-1 break-words font-mono text-xs">{selected.reLineTemplate}</p><h3 className="mt-4 text-sm font-bold">Body paragraphs</h3><ol className="mt-2 list-decimal space-y-2 pl-5 text-sm leading-6">{selected.bodyParagraphs.map((paragraph, index) => <li key={`${index}-${paragraph.slice(0, 12)}`} className="break-words">{paragraph}</li>)}</ol><h3 className="mt-4 text-sm font-bold">Fields and fixed options</h3><ul className="mt-2 space-y-2">{selected.fields.map((field) => <li key={field.key} className="rounded-lg bg-stone-50 p-2.5 text-xs"><strong>{field.label}</strong><span className="ml-2 font-mono text-stone-500">{field.key} · {field.inputType}{field.maxLength ? ` · max ${field.maxLength}` : ""}</span>{field.helperText && <p className="mt-1 text-stone-600">{field.helperText}</p>}{field.options && <ul className="mt-1 list-disc pl-5">{field.options.map((option) => <li key={option.value}>{option.label} <span className="break-all font-mono text-stone-500">({option.value})</span></li>)}</ul>}</li>)}</ul><h3 className="mt-4 text-sm font-bold">Mandatory UPL compliance footer</h3><p className="mt-1 rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs leading-5">{data.complianceFooter}</p>
  </details>;
}

function ReviewEditor({ reviewDraft, setReviewDraft, recordReview, setRecordReview }: {
  reviewDraft: DraftReview; setReviewDraft: (draft: DraftReview) => void;
  recordReview: boolean; setRecordReview: (record: boolean) => void;
}) {
  return <>
    <p className="text-xs leading-5 text-stone-600">Approval never enables a paused template or certifies legal suitability.</p>
            <fieldset className="mt-3 min-w-0 rounded-xl border border-sky-200 bg-sky-50/60 p-3 sm:p-4" >
              <legend className="px-1 text-sm font-semibold text-stone-900">Record a review update</legend>
              <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" className={checkbox} checked={recordReview} onChange={(event) => setRecordReview(event.target.checked)} /><span><strong>Explicitly update review record</strong><span className="mt-0.5 block text-xs text-stone-600">If unchecked, existing review metadata is preserved. Recording “approved” is not a legal opinion.</span></span></label>
              {recordReview && <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-stone-700">Review status<select className={input} value={reviewDraft.status} onChange={(event) => setReviewDraft({ ...reviewDraft, status: event.target.value as ReviewStatus })}><option value="unreviewed">Unreviewed</option><option value="in_review">In review</option><option value="approved">Approved · operator-recorded</option><option value="hold">Hold</option></select></label><label className="text-xs font-semibold text-stone-700">Reviewer<input className={input} maxLength={120} value={reviewDraft.reviewer} onChange={(event) => setReviewDraft({ ...reviewDraft, reviewer: event.target.value })} placeholder="Name or role" /></label><label className="text-xs font-semibold text-stone-700">Review by date<input className={input} type="date" value={reviewDraft.reviewBy} onChange={(event) => setReviewDraft({ ...reviewDraft, reviewBy: event.target.value })} /></label><label className="text-xs font-semibold text-stone-700">Evidence URL<input className={input} type="url" maxLength={500} value={reviewDraft.evidenceUrl} onChange={(event) => setReviewDraft({ ...reviewDraft, evidenceUrl: event.target.value })} placeholder="https://…" /></label><label className="text-xs font-semibold text-stone-700 sm:col-span-2">Review notes<textarea className={`${input} min-h-20`} maxLength={2000} value={reviewDraft.notes} onChange={(event) => setReviewDraft({ ...reviewDraft, notes: event.target.value })} /></label><p className="sm:col-span-2 text-xs text-stone-600">Reviewed time, actor, and content digest are recorded by the server when saved.</p></div>}
            </fieldset>
  </>;
}

type Draft = {
  settings: GlobalTemplatePolicy;
  sources: DraftSource[];
  review: DraftReview;
  recordReview: boolean;
  reason: string;
};

function startDraft(data: AdminTemplatesResponse, entry: AdminTemplateCatalogEntry, scope: Scope): Draft {
  const { enabled, requireCurrentReview, residence, property } = scope === "global" ? data.policy.global : entry.policy;
  const review = entry.policy.review;
  return {
    settings: { enabled, requireCurrentReview, residence, property },
    sources: entry.policy.sources.map((source, originalIndex) => ({ ...source, originalIndex })),
    review: { status: review.status, reviewer: review.reviewer, reviewBy: review.reviewBy?.slice(0, 10) || "", evidenceUrl: review.evidenceUrl, notes: review.notes },
    recordReview: false,
    reason: "",
  };
}

function draftChanges(before: Draft, after: Draft, scope: Scope) {
  const lines: string[] = [];
  const saved = before.settings;
  const next = after.settings;
  const target = scope === "global" ? "All letters" : "This letter";
  if (saved.enabled !== next.enabled) lines.push(`${target} · ${next.enabled ? "Paused → Enabled" : "Enabled → Paused"}`);
  if (saved.requireCurrentReview !== next.requireCurrentReview) {
    lines.push(`Require current review · ${next.requireCurrentReview ? "Off → On" : "On → Off"}`);
  }
  for (const key of ["residence", "property"] as const) {
    const oldRule = describeGeoRule(saved[key]);
    const newRule = describeGeoRule(next[key]);
    if (oldRule !== newRule || saved[key].mode !== next[key].mode) {
      lines.push(`${key === "residence" ? "Residence" : "Rental property"} · ${oldRule} → ${newRule}`);
    }
  }
  if (scope === "template") {
    if (after.recordReview) {
      lines.push(`Record new review · ${before.review.status} → ${after.review.status} (${after.review.reviewer || "Reviewer unspecified"}, review by ${after.review.reviewBy || "unscheduled"})`);
    }
    for (const source of before.sources) {
      const proposed = after.sources.find(item => item.originalIndex === source.originalIndex);
      if (!proposed) lines.push(`Remove source #${source.originalIndex! + 1} · ${source.title}`);
      else if (JSON.stringify(proposed) !== JSON.stringify(source)) {
        lines.push(`Edit source #${source.originalIndex! + 1} · ${source.title}${source.title !== proposed.title ? " → " + proposed.title : ""}`);
      }
    }
    for (const source of after.sources) {
      if (source.originalIndex === undefined) lines.push(`Add source · ${source.title || "Untitled"}`);
    }
  }
  return lines;
}

function draftErrors(before: Draft, draft: Draft, data: AdminTemplatesResponse, entry: AdminTemplateCatalogEntry, scope: Scope) {
  const errors: string[] = [];
  const global = scope === "global";
  for (const key of ["residence", "property"] as const) {
    if (!global && key === "property" && entry.category !== "tenant") continue;
    const label = key === "residence" ? "Residence" : "Rental property";
    if (invalidStateTokens(draft.settings[key].states.join(",")).length) {
      errors.push(`Correct unknown codes under Location rules → ${label}.`);
      continue;
    }
    const base = global ? [] : [data.policy.global[key]];
    const previous = effectiveAllowedStates([...base, before.settings[key]]);
    const next = effectiveAllowedStates([...base, draft.settings[key]]);
    const restored = GEOGRAPHIC_EXCLUSIONS.filter(code => !previous.includes(code) && next.includes(code));
    if (restored.length) errors.push(`${label} cannot reopen ${restored.join(", ")}. Keep these exclusions in Location rules.`);
  }
  if (!global) {
    draft.sources.forEach((source, index) => {
      if (!source.title.trim() || !source.jurisdiction.trim()) errors.push(`Source ${index + 1} needs a title and jurisdiction.`);
      if ((source.kind !== "original" || source.url.trim()) && !safeHttpUrl(source.url)) errors.push(`Source ${index + 1} needs an HTTP or HTTPS URL.`);
    });
    if (draft.recordReview) {
      const { status, reviewer, evidenceUrl, reviewBy } = draft.review;
      if ((status === "approved" || evidenceUrl.trim()) && !safeHttpUrl(evidenceUrl)) errors.push("Add a valid HTTP or HTTPS evidence URL under Review.");
      if (status === "approved" && (!reviewer.trim() || !(Date.parse(reviewBy) > Date.now()))) errors.push("Approval needs a reviewer and a future review date under Review.");
      if (entry.slug === CREDIT_HOLD_SLUG && draft.settings.enabled && entry.policy.review.status === "hold" && status !== "hold") errors.push("Pause credit disputes before removing their review hold.");
    }
  }
  return errors;
}

function AllCoverage({ data, proposed }: { data: AdminTemplatesResponse; proposed: GlobalTemplatePolicy }) {
  return <details className={detail}>
    <summary className={summary}>Coverage by letter</summary>
    <p className="text-xs text-stone-600">These results combine the site rules with each letter’s own limits.</p>
    {data.templates.map(entry => <section key={entry.slug} className="mt-3 space-y-2 border-t border-stone-200 py-3">
      <h3 className="font-semibold">{entry.title}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><p className="text-xs text-stone-600">Current</p><Coverage value={coverageSummary(entry, data.policy.global)} /></div>
        <div><p className="text-xs text-stone-600">Proposed</p><Coverage value={coverageSummary(entry, proposed)} /></div>
      </div>
    </section>)}
  </details>;
}

export function TemplateGovernancePanel({ leaveGuard }: { leaveGuard?: LeaveGuard } = {}) {
  const [data, setData] = useState<AdminTemplatesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<PendingMutation | null>(null);
  const [scope, setScope] = useState<Scope>("template");
  const [selectedSlug, setSelectedSlug] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editorResetEpoch, setEditorResetEpoch] = useState(0);
  const request = useRef(0);

  // An editor, its reason and its review are replaced together. A confirmed
  // switch can never carry global fields into a letter mutation or vice versa.
  const reset = useCallback(() => {
    setEditorResetEpoch(epoch => epoch + 1);
    setDraft(null);
    setSaveError("");
    setNotice("");
    setPending(null);
  }, []);

  const reload = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/admin/console/templates", { cache: "no-store" });
      const payload = await response.json() as AdminTemplatesResponse & { error?: string };
      if (id !== request.current) return;
      if (!response.ok || !payload.templates?.length || !payload.policy) throw new Error(payload.error || "Cannot read letter settings.");
      setData(payload);
      setSelectedSlug(current => payload.templates.find(item => item.slug === current)?.slug || payload.templates[0].slug);
      reset();
      return payload;
    } catch (error) {
      if (id === request.current) setLoadError(error instanceof Error ? error.message : "Couldn’t load settings.");
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [reset]);

  useEffect(() => { void reload(); return () => { request.current++; }; }, [reload]);

  const selected = data?.templates.find(item => item.slug === selectedSlug);
  const original = data && selected ? startDraft(data, selected, scope) : null;
  const active = draft ?? original;
  const changes = original && active ? draftChanges(original, active, scope) : [];
  const dirty = Boolean(changes.length || active?.reason.trim() || pending);
  const isGlobal = scope === "global";
  const target = isGlobal ? "all letters" : selected?.title || "this letter";
  const mayLeave = () => {
    if (saving) { window.alert("Wait for this save to finish."); return false; }
    if (pending) return window.confirm("The last save is unconfirmed. Leave this editor and lose the exact retry? Reload the policy to check what was saved.");
    return !dirty || window.confirm(`Discard unsaved changes for ${target}?`);
  };
  useImperativeHandle(leaveGuard, () => mayLeave);
  useEffect(() => {
    if (!dirty && !saving) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving]);

  if (!data || !active || !original || !selected) return <div className={card}>
    {loadError ? <div role="alert">{loadError} <button className={button} onClick={() => void reload()}>Retry</button></div>
      : <p role="status">Loading letter settings…</p>}
  </div>;

  const canWrite = data.canManage && !loadError && !loading && !saving;
  const disabled = !canWrite || !!pending;
  const settings = active.settings;
  const reason = active.reason.trim();
  const errors = draftErrors(original, active, data, selected, scope);
  const creditPaused = data.policy.templates[CREDIT_HOLD_SLUG]?.enabled === false;
  const protectedCredit = !isGlobal && selected.slug === CREDIT_HOLD_SLUG && creditPaused;
  const current = coverageSummary(selected, data.policy.global);
  const proposed = coverageSummary(selected, data.policy.global, settings, active.recordReview ? active.review : undefined);
  const patch = (fields: Partial<Draft>) => {
    setDraft({ ...active, ...fields });
    setSaveError("");
    setNotice("");
  };
  const changeSettings = (fields: Partial<GlobalTemplatePolicy>) => patch({ settings: { ...settings, ...fields } });
  const choose = (next: Scope, slug = selectedSlug) => {
    if (pending || saving || loading || (next === scope && slug === selectedSlug) || !mayLeave()) return;
    reset();
    setSelectedSlug(slug);
    setScope(next);
  };
  const prepareGeographicProposal = async () => {
    if (disabled || !isGlobal || !mayLeave()) return;
    const fresh = await reload();
    if (!fresh || !fresh.canManage) return;
    const global = fresh.policy.global;
    setDraft({ ...startDraft(fresh, fresh.templates[0], "global"), settings: { ...global,
      residence: withGeographicExclusions(global.residence), property: withGeographicExclusions(global.property),
    } });
    setNotice("Proposal ready. Review the changes below before saving.");
  };

  const submit = async () => {
    if (!canWrite || (!pending && (reason.length < 8 || errors.length || !changes.length))) return;
    let next = pending;
    if (!next) {
      const requestId = crypto.randomUUID();
      const base = { expectedRevision: data.policy.revision, reason, requestId };
      const template: TemplateSettings = {
        ...settings,
        sources: active.sources.map(({ originalIndex, ...source }) => source),
      };
      const body: MutationBody = isGlobal
        ? { action: "set_global", ...base, global: settings }
        : { action: "set_template", ...base, slug: selected.slug, expectedContentDigest: selected.contentDigest, settings: template };
      if (!isGlobal && active.recordReview) body.review = { ...active.review, reviewBy: active.review.reviewBy || null };
      const confirmation = [
        `Save changes for ${target}?`,
        `${data.policy.environment} · revision ${data.policy.revision}`,
        "", ...changes, "", `Reason · ${reason}`,
        "", "This affects new preparation and checkout. Existing locks, payments and mailings stay unchanged.",
      ].join("\n");
      next = { body, confirmation };
    }
    if (!window.confirm((pending ? "Retry this exact save?\n\n" : "") + next.confirmation)) return;
    setPending(next);
    setSaving(true);
    setSaveError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/console/templates", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next.body), cache: "no-store",
      });
      const result = await response.json() as { success?: boolean; revision?: number; auditId?: string; duplicate?: boolean; code?: string; error?: string };
      if (response.status === 409 || response.status === 401 || response.status === 403) {
        setPending(null);
        const fresh = await reload();
        const issue = response.status === 409 ? "Someone changed the policy." : "Check your sign-in and permissions.";
        setSaveError(`${issue} Nothing was saved by this attempt. ${fresh ? "We reloaded current settings. Review before reapplying." : "Reload before trying again."}\n\nPrevious proposal for ${target}\n${changes.join("\n")}\nReason · ${reason}`);
        return;
      }
      if (response.status >= 400 && response.status < 500) {
        setPending(null);
        setSaveError(result.error || result.code || "Check your changes and try again.");
        return;
      }
      if (!response.ok || !result.success) throw new Error("Unconfirmed save");
      reset();
      await reload();
      setNotice(`Saved changes for ${target}. Revision ${result.revision} · Audit ${result.auditId || "recorded"}${result.duplicate ? " · Confirmed retry" : ""}`);
    } catch {
      setSaveError("We couldn’t confirm the result. Retry this exact save or reload to check the current policy.");
    } finally {
      setSaving(false);
    }
  };

  const global = data.policy.global;
  const needsExclusions = [global.residence, global.property].some(rule =>
    GEOGRAPHIC_EXCLUSIONS.some(code => effectiveAllowedStates([rule]).includes(code)));
  const showActions = dirty || !!saveError || !!notice;
  const status = isGlobal ? global.enabled ? "Service enabled" : "All letters paused" : current.status;
  const reasonId = isGlobal ? "global-reason" : "letter-reason";

  return <div className="mx-auto max-w-3xl space-y-4 pb-24 text-stone-900 [overflow-wrap:anywhere] [&_label]:min-w-0 [&_summary]:min-h-11 [&_:focus-visible]:outline-sky-700" data-testid="template-governance-panel">
    <header className="flex items-center justify-between gap-2">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Templates &amp; coverage</h1>
        <p className="mt-1 text-xs text-stone-600"><strong className="capitalize">{data.policy.environment}</strong> · Revision {data.policy.revision} · {formatDate(data.policy.updatedAt)}</p>
      </div>
      <button type="button" className={button} onClick={() => { if (mayLeave()) void reload(); }} disabled={loading || saving}>{loading ? "Loading…" : "Reload"}</button>
    </header>
    {loadError && <p className={errorBox} role="alert">Refresh failed. This copy may be outdated. Reload before saving. {loadError}</p>}
    {!data.canManage && <p className={warning}>Read-only access. Your role can view these settings.</p>}
    {!data.policy.revision && <p className={warning}>Default settings are active. No policy has been saved yet.</p>}
    <div role="group" aria-label="What to edit" className="grid grid-cols-2 gap-1 rounded-xl bg-stone-200 p-1">
      {(["template", "global"] as const).map(mode => <button type="button" key={mode}
        aria-pressed={scope === mode} disabled={saving || loading || !!pending} onClick={() => choose(mode)}
        className={`min-h-11 rounded-lg px-2 text-sm font-semibold ${scope === mode ? "bg-white text-stone-950 shadow-sm" : "text-stone-600 hover:bg-stone-100"}`}>
        {mode === "template" ? "One letter" : "All letters"}
      </button>)}
    </div>
    <section className={card} aria-labelledby="policy-target">
      {!isGlobal && <label className="mb-4 block text-sm font-semibold">Choose a letter
        <select className={input} value={selectedSlug} disabled={saving || loading || !!pending} onChange={event => choose("template", event.target.value)}>
          {data.templates.map(item => <option key={item.slug} value={item.slug}>{item.title}</option>)}
        </select>
      </label>}
      <h2 className="text-lg font-bold leading-snug" id="policy-target">{isGlobal ? "Site-wide settings" : selected.title}</h2>
      <div className="my-3 rounded-lg bg-stone-50 px-3 py-3 text-sm" aria-live="polite">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-600">{loadError ? "Last known" : data.policy.revision ? "Saved" : "Default"}</p>
        {isGlobal ? <>
          <strong>{status}</strong>
          <p>Residence · {allowedSummary([global.residence])}</p>
          <p>Rental property · {allowedSummary([global.property])}</p>
          <p>Credit report disputes · {creditPaused ? "Paused nationwide" : "Pause required before rollout"}</p>
        </> : <Coverage value={current} />}
        <p className="mt-1 text-xs text-stone-600">Current review {original.settings.requireCurrentReview ? "required" : !isGlobal && global.requireCurrentReview ? "required site-wide" : "optional"}
          {!isGlobal && ` · ${original.sources.length} source record${original.sources.length === 1 ? "" : "s"}`}</p>
      </div>

      <fieldset key={editorResetEpoch} className="min-w-0" disabled={disabled}>
        <legend className="sr-only">Change settings for {target}</legend>
        <label className="flex min-h-11 items-start gap-3 py-3 text-sm">
          <input type="checkbox" className={checkbox} checked={settings.enabled} disabled={protectedCredit}
            onChange={event => changeSettings({ enabled: event.target.checked })} />
          <span><strong>{isGlobal ? "Enable the service for all letters" : "Enable this letter"}</strong>
            <span className="mt-1 block text-xs leading-5 text-stone-600">
              {isGlobal ? "Uncheck to pause all new letters. Individual letter restrictions still apply when enabled."
                : protectedCredit ? "Credit disputes are protected. Reopening requires a separate review."
                : "Uncheck to pause only this letter. Site-wide restrictions still apply when enabled."}
            </span>
          </span>
        </label>

        {isGlobal && needsExclusions && <div className="mb-4 space-y-2 rounded-lg bg-sky-50 p-3 text-sm">
          <h3 className="font-semibold">Exclude AZ, CA and NC</h3>
          <p>Prepare a proposal for both residence and rental property. This keeps stricter rules in place.</p>
          {creditPaused ? <button type="button" className={button} onClick={() => void prepareGeographicProposal()}>Reload and prepare exclusions</button>
            : <button type="button" className={button} onClick={() => choose("template", CREDIT_HOLD_SLUG)}>Open credit disputes to pause first</button>}
        </div>}

        <details className={detail}>
          <summary className={summary}>Location rules</summary>
          <p className="mb-4 text-sm text-stone-600">{isGlobal ? "These limits apply across all letters." : "These limits can narrow site-wide availability."} Locations are never inferred from IP or recipient address.</p>
          {!needsExclusions && <p className="mb-4 text-sm text-stone-600">{GEOGRAPHIC_AVAILABILITY_MESSAGE}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <GeoRuleEditor title="Residence" description="Where the sender lives." rule={settings.residence} onChange={residence => changeSettings({ residence })} />
            {(isGlobal || selected.category === "tenant") && <GeoRuleEditor title="Rental property" description="Where the rental is located. Tenant letters only." rule={settings.property} onChange={property => changeSettings({ property })} />}
          </div>
        </details>

        <details className={detail}>
          <summary className={summary}>{isGlobal ? "Review requirement" : "Review and evidence"}</summary>
          <label className="mb-3 flex min-h-11 items-start gap-3 text-sm">
            <input className={checkbox} type="checkbox" checked={settings.requireCurrentReview}
              onChange={event => changeSettings({ requireCurrentReview: event.target.checked })} />
            <span><strong>Require current review</strong>
              <span className="mt-1 block text-xs text-stone-600">Blocks {isGlobal ? "each letter" : "this letter"} without a current approval. Turning it off does not remove an explicit hold.</span>
            </span>
          </label>
          {!isGlobal && <ReviewEditor reviewDraft={active.review} setReviewDraft={review => patch({ review })}
            recordReview={active.recordReview} setRecordReview={recordReview => patch({ recordReview })} />}
        </details>

        {!isGlobal && <details className={detail}>
          <summary className={summary}>Sources ({active.sources.length})</summary>
          <SourceEditor sources={active.sources} disabled={disabled} onChange={sources => patch({ sources })} />
        </details>}
      </fieldset>

      {isGlobal ? <AllCoverage data={data} proposed={settings} /> : <LetterDetails selected={selected} data={data} />}
      {showActions && <div className="space-y-3 border-t border-stone-200 pt-4">
        {!!changes.length && <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" aria-live="polite">
          <h3 className="font-bold">Unsaved changes for {target}</h3>
          <ul className="list-disc space-y-1 pl-5">{changes.map((line, index) => <li key={index}>{line}</li>)}</ul>
          {!isGlobal && !errors.length && <div className="border-t border-amber-200 pt-2">
            <p className="text-xs font-semibold">After saving</p><Coverage value={proposed} />
          </div>}
          {isGlobal && !errors.length && <p>{data.templates.filter(item => coverageSummary(item, settings).status === "Available").length} of {data.templates.length} letters would be available.</p>}
        </div>}
        {notice && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{notice}</p>}
        {saveError && <p className={`${errorBox} whitespace-pre-wrap`} role="alert">{saveError}</p>}
        {!!errors.length && <ul role="alert" className={errorBox}>{errors.map(item => <li key={item}>{item}</li>)}</ul>}
        {dirty && <>
          <label className="block text-sm font-semibold" htmlFor={reasonId}>Reason for changing {target}</label>
          <textarea id={reasonId} className={input} maxLength={500} minLength={8} required disabled={disabled}
            value={active.reason} onChange={event => patch({ reason: event.target.value })}
            aria-describedby="reason-hint" aria-invalid={!!reason && reason.length < 8} />
          <p id="reason-hint" className="text-xs text-stone-700" aria-live="polite">
            {reason.length < 8 ? `At least 8 characters required. Enter ${8 - reason.length} more.` : "Saved with the audit history."}
          </p>
          <p className="text-xs leading-5 text-stone-600">Applies to new preparation and checkout. Existing locks can still proceed through payment and dispatch.</p>
          {pending && !saving ? <button type="button" disabled={!canWrite} className={primaryButton} onClick={() => void submit()}>Retry exact save</button>
            : <div className="flex flex-wrap gap-2">
              <button type="button" className={`${primaryButton} flex-auto`} disabled={!canWrite || !changes.length || !!errors.length || reason.length < 8}
                onClick={() => void submit()}>{saving ? "Saving…" : isGlobal ? "Save site-wide settings" : "Save this letter"}</button>
              <button type="button" className={button} disabled={saving || loading} onClick={() => { if (mayLeave()) reset(); }}>Discard edits</button>
            </div>}
        </>}
      </div>}
    </section>

    <details className={`${card} !py-1`}>
      <summary className={summary}>Recent changes ({data.recentChanges.length})</summary>
      {!data.recentChanges.length && <p className="mb-3 text-sm">No recorded changes.</p>}
      <ol className="divide-y divide-stone-200">{data.recentChanges.map(change =>
        <li key={change.auditId} className="space-y-1 py-3 text-sm">
          <strong>Revision {change.revision} · {change.action} · {change.targetId}</strong>
          <p>{change.reason}</p>
          <p className="text-xs text-stone-600">{change.actorId} · {formatDate(change.occurredAt)} · {change.auditId}</p>
        </li>)}</ol>
    </details>
  </div>;
}
