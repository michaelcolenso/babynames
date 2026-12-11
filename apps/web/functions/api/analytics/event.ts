import { validateAnalyticsEvent } from "@nv/shared";
import type { AnalyticsEvent, AnalyticsEventName } from "@nv/shared";
import type { PagesFunction } from "@cloudflare/workers-types";

// Closed vocabulary — keep identical to AnalyticsEventName in
// packages/shared/src/analytics.ts.
const EVENT_NAMES: readonly AnalyticsEventName[] = [
  "landing",
  "meaningful_content_view",
  "internal_discovery_click",
  "second_content_view",
  "newsletter_signup_start",
  "newsletter_signup_complete",
  "return_visit",
  // Registry-driven decade hubs (stable event vocabulary).
  "decade_hub_view",
  "decade_hub_scroll_depth",
  "decade_hub_engaged_time",
  "decade_hub_internal_click",
  "decade_hub_share",
  "decade_hub_copy_link",
  "ownership_tab_changed",
  "ownership_sort_changed",
  "ownership_name_clicked",
  "ownership_methodology_clicked",
  "classroom_loaded",
  "classroom_name_clicked",
  "classroom_duplicate_clicked",
  "classroom_completed",
  "spelling_family_expanded",
  "spelling_family_chart_interacted",
  "spelling_variant_clicked",
  "spelling_methodology_clicked",
];

type IncomingEvent = AnalyticsEvent & { sessionId?: string };

const MAX_ANALYTICS_BODY_BYTES = 4096;

/**
 * Only accept first-party browser beacons matching the request origin via Origin
 * or Referer. Prevents arbitrary third-party callers from stuffing D1 rows.
 */
export function isSameOriginAnalyticsRequest(request: Request, url: URL): boolean {
  const origin = request.headers.get("origin");
  if (origin) return origin === url.origin;
  const referer = request.headers.get("referer");
  if (referer) {
    try {
      return new URL(referer).origin === url.origin;
    } catch {
      return false;
    }
  }
  return false;
}

export const onRequestPost: PagesFunction<Env> = async (ctx) => {
  const url = new URL(ctx.request.url);
  if (!isSameOriginAnalyticsRequest(ctx.request, url)) {
    return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  let rawText: string;
  try {
    rawText = await ctx.request.text();
  } catch {
    return new Response(null, { status: 204 });
  }
  if (rawText.length > MAX_ANALYTICS_BODY_BYTES) {
    return new Response(null, { status: 413, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const body = JSON.parse(rawText) as IncomingEvent;
    const name = body?.name;

    if (!EVENT_NAMES.includes(name as AnalyticsEventName)) {
      return new Response(null, { status: 204 });
    }

    const event: AnalyticsEvent = {
      name: name as AnalyticsEventName,
      contentId: body.contentId,
      contentType: body.contentType,
      targetContentId: body.targetContentId,
      targetContentType: body.targetContentType,
      sourcePlacement: body.sourcePlacement,
      franchiseId: body.franchiseId,
    };

    const errors = validateAnalyticsEvent(event);
    if (errors.length === 0) {
      const sessionId = String(body.sessionId ?? "").slice(0, 200) || null;
      const contentId = event.contentId ? String(event.contentId).slice(0, 200) : null;
      const contentType = event.contentType ? String(event.contentType).slice(0, 200) : null;
      const targetContentId = event.targetContentId ? String(event.targetContentId).slice(0, 200) : null;
      const targetContentType = event.targetContentType ? String(event.targetContentType).slice(0, 200) : null;
      const sourcePlacement = event.sourcePlacement ? String(event.sourcePlacement).slice(0, 200) : null;
      const franchiseId = event.franchiseId ? String(event.franchiseId).slice(0, 200) : null;

      try {
        await ctx.env.DB.prepare(
          `INSERT INTO analytics_events(name, content_id, content_type, target_content_id, target_content_type, source_placement, franchise_id, session_id)
           VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
        )
          .bind(
            String(event.name).slice(0, 200),
            contentId,
            contentType,
            targetContentId,
            targetContentType,
            sourcePlacement,
            franchiseId,
            sessionId,
          )
          .run();
      } catch {
        // Analytics failures must never surface to the client.
      }
    }
  } catch {
    // Malformed JSON or any other failure — swallow silently.
  }

  return new Response(null, { status: 204 });
};
