import { automatedAgent, igAutomationHeader, isHubTelemetry } from '@/lib/social/ig-automation';
import { isIgEvent, igProperties } from '@/lib/social/ig-contract';
import { igEnabled } from '@/lib/social/ig-enabled';
import { validSelection } from '@/lib/social/ig-hub';
import { sanitizeAcquisition } from '@/lib/acquisition';
import { NextRequest, NextResponse } from "next/server";
import crypto from 'node:crypto';
import { ingestTelemetryEvent } from "@/lib/metrics-rollup";
import { TelemetryEvent, TelemetryEventName } from "@/lib/types";
import { AttributionTouchSchema, EventEnvelopeSchema } from "@/lib/admin-console/contracts";
import { acceptBusinessEvent, recordMeasurementDiagnostic } from "@/lib/admin-console/measurement/store";
import { serverEnvironment } from "@/lib/admin-console/commands/access";
import { resolveNoticeReporting } from "@/lib/notice-reporting";
import {
  isAuthorityEvent,
  ALLOWED_BROWSER_EVENT_NAMES,
  sanitizeMetadata,
  sanitizeUrlOrPath,
  sanitizeAttribution,
  validateDeviceType,
  sanitizeScreenResolution,
  sanitizeGoogleClientId,
} from "@/lib/telemetry-schema";

const MAX_BODY_BYTES = 4096; // 4KB

// Sliding window rate limiter for telemetry ingestion
const ipStore = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const MAX_REQUESTS_PER_WINDOW = 60; // 60 telemetry pings per minute per IP

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  if (ipStore.size > 2000) {
    for (const [k, timestamps] of ipStore.entries()) {
      const active = timestamps.filter((t) => t > windowStart);
      if (active.length === 0) {
        ipStore.delete(k);
      } else {
        ipStore.set(k, active);
      }
    }
  }

  const timestamps = (ipStore.get(ip) || []).filter((t) => t > windowStart);
  if (timestamps.length >= MAX_REQUESTS_PER_WINDOW) {
    return true;
  }
  timestamps.push(now);
  ipStore.set(ip, timestamps);
  return false;
}

export async function POST(req: NextRequest) {
  try {
    // 1. IP rate limiting
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "anonymous";
    if (isRateLimited(ip)) {
      return NextResponse.json({ error: "Too many telemetry requests" }, { status: 429 });
    }

    // 2. Body size check (reject > 4KB)
    const rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_BODY_BYTES) {
      return NextResponse.json({ error: "Payload exceeds 4KB limit" }, { status: 413 });
    }

    let body: any;
    try {
      body = rawText ? JSON.parse(rawText) : {};
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Payload must be a JSON object" }, { status: 400 });
    }

    // Contract v1 events are stored additively. Legacy payloads continue through the adapter below.
    if (body.schemaVersion === 1) {
      const receivedAt = new Date().toISOString();
      const { acquisition: rawAcquisition, acquisitionV2: rawAcquisitionV2, classification: _untrustedClassification, ...wireEvent } = body;
      const parsed = EventEnvelopeSchema.safeParse({
        ...wireEvent,
        environment: serverEnvironment(),
        receivedAt,
        emitter: 'client',
        requestId: typeof body.requestId === 'string' ? body.requestId : crypto.randomUUID(),
        correlationId: typeof body.correlationId === 'string' ? body.correlationId : crypto.randomUUID(),
      });
      if (!parsed.success) {
        await recordMeasurementDiagnostic({
          code: 'VALIDATION_FAILED', severity: 'warning', retryable: false,
          detailsRedacted: 'Contract v1 event rejected by schema validation.',
        }).catch(() => {});
        return NextResponse.json({ accepted: false, code: 'VALIDATION_FAILED' }, { status: 400 });
      }

      const event = parsed.data;
      const occurredMs = Date.parse(event.occurredAt);
      const ageMs = Date.parse(receivedAt) - occurredMs;
      if (!Number.isFinite(occurredMs) || occurredMs > Date.now() + 5 * 60_000 || ageMs > 24 * 60 * 60_000) {
        await recordMeasurementDiagnostic({
          code: 'CLOCK_SKEW', severity: 'warning', retryable: false,
          correlationId: event.correlationId, detailsRedacted: 'Client event outside allowed time window; excluded from cohort time.',
        }).catch(() => {});
        return NextResponse.json({ accepted: false, code: 'CLOCK_SKEW' }, { status: 202 });
      }

      const userAgent = req.headers.get('user-agent') || '';
      const serverBot = automatedAgent(userAgent);
      const hubBotHint = igEnabled(event.environment) && req.headers.get(igAutomationHeader) === '1' &&
        isHubTelemetry(event.eventName, rawAcquisitionV2);
      const isAutomated = serverBot || hubBotHint;
      const primary = isAutomated
        ? 'suspected_bot'
        : event.environment !== 'production'
        ? 'automated_test'
        : 'customer';
      let acquisition: { original?: unknown; subsequentTouches?: unknown[] } | undefined;
      if (rawAcquisition && typeof rawAcquisition === 'object' && !Array.isArray(rawAcquisition)) {
        const candidate = rawAcquisition as Record<string, unknown>;
        try {
          const original = candidate.original ? AttributionTouchSchema.parse(candidate.original) : undefined;
          const subsequentTouches = Array.isArray(candidate.subsequentTouches)
            ? candidate.subsequentTouches.slice(-20).map((touch) => AttributionTouchSchema.parse(touch))
            : [];
          acquisition = { original, subsequentTouches };
        } catch {
          await recordMeasurementDiagnostic({
            code: 'VALIDATION_FAILED', severity: 'warning', retryable: false,
            correlationId: event.correlationId, detailsRedacted: 'Attribution touch data rejected; event stored without it.',
          }).catch(() => {});
        }
      }

      try {
        if (isIgEvent(event.eventName)) {
          const props = igProperties(event.eventName, event.safeProperties);
          if (!igEnabled(event.environment) || !props || ('kind' in props && props.kind !== 'hub' &&
              !await validSelection(event.environment, props.revision, props.kind, props.content, props.destination))) {
            return NextResponse.json({ accepted: false, code: 'VALIDATION_FAILED' }, { status: 400 });
          }
        }
        const result = await acceptBusinessEvent(event, {
          classification: {
            primary,
            evidenceClass: 'inferred',
            policyVersion: 1,
            evidenceRef: serverBot ? 'server_user_agent_bot_heuristic_v1' : hubBotHint ? 'hub_automation_hint_v1' : event.environment === 'production' ? 'server_non_bot_user_agent_candidate_v1' : 'server_nonproduction_environment_v1',
          },
          acquisition,
          ...(rawAcquisitionV2 ? { acquisitionV2: sanitizeAcquisition(rawAcquisitionV2, event.sessionId, Date.parse(receivedAt)) } : {}),
        });
        if (result === 'conflict') {
          await recordMeasurementDiagnostic({
            code: 'DUPLICATE_CONFLICT', severity: 'error', retryable: false,
            correlationId: event.correlationId, detailsRedacted: 'Event ID was retried with a different logical payload.',
          }).catch(() => {});
          return NextResponse.json({ accepted: false, code: 'DUPLICATE_CONFLICT' }, { status: 409 });
        }
        return NextResponse.json({ accepted: true, disposition: result, eventId: event.eventId }, { status: result === 'accepted' ? 201 : 200 });
      } catch {
        await recordMeasurementDiagnostic({
          code: 'STORAGE_UNAVAILABLE', severity: 'error', retryable: true,
          correlationId: event.correlationId, detailsRedacted: 'Contract v1 event could not be durably stored.',
        }).catch(() => {});
        return NextResponse.json({ accepted: false, code: 'STORAGE_UNAVAILABLE' }, { status: 503 });
      }
    }

    const {
      eventName,
      sessionId,
      step,
      orderId,
      metadata,
      timestamp,
      path,
      experienceVersion,
      draftRevision,
      entrySource,
      noticeSlug,
      recipientId,
      tier,
      deviceCategory,
      dedupeKey,
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      utmTerm,
      gclid,
      fbclid,
      referrer,
      landingPath,
      googleClientId,
      deviceType,
      screenResolution,
    } = body;

    if (!eventName || typeof eventName !== "string" || !sessionId || typeof sessionId !== "string") {
      return NextResponse.json({ error: "Missing required fields (eventName, sessionId)" }, { status: 400 });
    }

    // 3. Purchase authority check: browser POST of authority events is strictly rejected
    if (isAuthorityEvent(eventName)) {
      return NextResponse.json(
        { error: "Forbidden: Authority events cannot be ingested via browser telemetry" },
        { status: 403 }
      );
    }

    // 4. Allowed browser event check
    if (!ALLOWED_BROWSER_EVENT_NAMES.has(eventName as TelemetryEventName)) {
      return NextResponse.json(
        { error: `Unknown or disallowed browser telemetry event: ${eventName}` },
        { status: 400 }
      );
    }

    // 5. Metadata hygiene: per-event allowlist schemas
    const { sanitized: sanitizedMetadata, error: metadataError } = sanitizeMetadata(
      eventName,
      metadata
    );
    if (metadataError) {
      return NextResponse.json({ error: metadataError }, { status: 400 });
    }

    // 6. URL hygiene: path, referrer, landingPath reduced to origin + pathname
    const cleanPath = sanitizeUrlOrPath(path) || "/";
    const cleanReferrer = sanitizeUrlOrPath(referrer);
    const cleanLandingPath = sanitizeUrlOrPath(landingPath);

    // 7. Attribution hygiene: allowlisted keys, length-bounded, email stripped
    const cleanUtmSource = sanitizeAttribution(utmSource);
    const cleanUtmMedium = sanitizeAttribution(utmMedium);
    const cleanUtmCampaign = sanitizeAttribution(utmCampaign);
    const cleanUtmContent = sanitizeAttribution(utmContent);
    const cleanUtmTerm = sanitizeAttribution(utmTerm);
    const cleanGclid = sanitizeAttribution(gclid, 255);
    const cleanFbclid = sanitizeAttribution(fbclid, 255);

    // 8. Common context & Funnel Metadata
    const cleanExpVersion = typeof experienceVersion === "string"
      ? experienceVersion.trim().slice(0, 50)
      : typeof sanitizedMetadata.experienceVersion === "string"
      ? (sanitizedMetadata.experienceVersion as string).trim().slice(0, 50)
      : undefined;

    const cleanDraftRev = typeof draftRevision === "number" && Number.isFinite(draftRevision)
      ? draftRevision
      : typeof sanitizedMetadata.draftRevision === "number" && Number.isFinite(sanitizedMetadata.draftRevision)
      ? (sanitizedMetadata.draftRevision as number)
      : undefined;

    const ALLOWED_ENTRY_SOURCES = new Set([
      "home_chooser",
      "companies_directory",
      "recipient_prefill",
      "staged_draft",
      "direct_notice",
      "unknown",
    ]);
    const rawEntrySource = entrySource || sanitizedMetadata.entrySource;
    const cleanEntrySource = typeof rawEntrySource === "string" && ALLOWED_ENTRY_SOURCES.has(rawEntrySource.trim())
      ? rawEntrySource.trim()
      : undefined;

    const rawNoticeSlug = noticeSlug || sanitizedMetadata.noticeSlug;
    const cleanNoticeSlug = typeof rawNoticeSlug === "string" ? rawNoticeSlug.trim().slice(0, 100) : undefined;
    const reporting = resolveNoticeReporting({ noticeSlug: cleanNoticeSlug, experienceVersion: cleanExpVersion });
    const cleanNoticeCategory = reporting.category;

    const rawRecipientId = recipientId || sanitizedMetadata.recipientId;
    const cleanRecipientId = typeof rawRecipientId === "string" ? rawRecipientId.trim().slice(0, 100) : undefined;

    const rawTier = tier || sanitizedMetadata.tier;
    const cleanTier = typeof rawTier === "string" ? rawTier.trim().slice(0, 50) : undefined;

    const cleanDedupeKey = typeof dedupeKey === "string" ? dedupeKey.trim().slice(0, 100) : undefined;

    const eventId = `evt_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

    // Extract Edge Geo headers (Vercel, Cloudflare, etc.)
    const rawCity =
      req.headers.get("x-vercel-ip-city") ||
      req.headers.get("cf-ipcity") ||
      undefined;
    const ipRegion =
      req.headers.get("x-vercel-ip-country-region") ||
      req.headers.get("cf-region") ||
      undefined;
    const ipCountry =
      req.headers.get("x-vercel-ip-country") ||
      req.headers.get("cf-ipcountry") ||
      undefined;
    const userAgent = req.headers.get("user-agent") || undefined;
    const isBot = /bot|crawler|spider|googlebot|bingbot|yandex|baidu|slurp|duckduckgo|semrush|ahrefs|lighthouse|headless|facebookexternalhit|whatsapp|twitterbot|pingdom|uptimerobot/i.test(
      userAgent || ""
    );

    let ipCity: string | undefined = undefined;
    if (rawCity) {
      try {
        ipCity = decodeURIComponent(rawCity);
      } catch {
        ipCity = rawCity;
      }
    }

    const eventDoc: TelemetryEvent = {
      id: eventId,
      eventName: eventName as TelemetryEventName,
      sessionId: sessionId.trim().slice(0, 100),
      ...(typeof step === "number" && Number.isFinite(step) ? { step } : {}),
      ...(typeof orderId === "string" ? { orderId: orderId.trim().slice(0, 100) } : {}),
      metadata: sanitizedMetadata,
      path: cleanPath,
      timestamp: typeof timestamp === "number" ? timestamp : Date.now(),
      createdAt: Date.now(),
      experienceVersion: cleanExpVersion,
      draftRevision: cleanDraftRev,
      entrySource: cleanEntrySource,
      noticeSlug: cleanNoticeSlug,
      noticeCategory: cleanNoticeCategory,
      cohort: reporting.cohort,
      recipientId: cleanRecipientId,
      tier: cleanTier,
      deviceCategory: validateDeviceType(deviceCategory || deviceType),
      dedupeKey: cleanDedupeKey,
      // Attribution
      utmSource: cleanUtmSource,
      utmMedium: cleanUtmMedium,
      utmCampaign: cleanUtmCampaign,
      utmContent: cleanUtmContent,
      utmTerm: cleanUtmTerm,
      gclid: cleanGclid,
      fbclid: cleanFbclid,
      referrer: cleanReferrer,
      landingPath: cleanLandingPath,
      // Identity & Tech
      googleClientId: sanitizeGoogleClientId(googleClientId),
      deviceType: validateDeviceType(deviceType),
      screenResolution: sanitizeScreenResolution(screenResolution),
      ipCity,
      ipRegion,
      ipCountry,
      userAgent: userAgent ? userAgent.slice(0, 300) : undefined,
      isBot,
    };

    // Persist event and update aggregated summary atomically
    await ingestTelemetryEvent(eventDoc);

    return NextResponse.json({ received: true, eventId });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Error saving telemetry";
    console.error("[Telemetry Ingestion Error]", msg);
    return NextResponse.json({ received: false, error: msg }, { status: 500 });
  }
}
