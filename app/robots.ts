import { MetadataRoute } from "next";
import { ALL_DOCUMENT_TEMPLATES } from "@/src/lib/docket/notices";

export default function robots(): MetadataRoute.Robots {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://docketstamp.com";
  const isStaging =
    process.env.ENVIRONMENT === "staging" ||
    appUrl.includes("staging") ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.includes("staging");

  if (isStaging) {
    return {
      rules: [
        {
          userAgent: "*",
          disallow: "/",
        },
      ],
    };
  }

  const disallow = ['/admin', '/api/admin', '/api/cron', '/order', '/docket', '/account', '/measurement', '/api/docket/stage', '/api/docket/attempts', '/*?stage=', '/*&stage=', '/*?stageId=', '/*&stageId=', '/*?field.', '/*&field.', '/*?sender', '/*&sender', '/*?recipientAddress', '/*&recipientAddress', '/*?recipientFormalName=', '/*&recipientFormalName='];
  const personalKeys = new Set([...ALL_DOCUMENT_TEMPLATES.flatMap(notice => notice.fields.map(field => field.key)), 'consumerResidenceState', 'propertyState', 'senderAddressLine1', 'senderAddressLine2', 'senderCity', 'senderState', 'senderZip', 'recipientAddressLine1', 'recipientAddressLine2', 'recipientCity', 'recipientState', 'recipientZip']);
  for (const key of personalKeys) disallow.push(`/*?${key}=`, `/*&${key}=`);
  return {
    rules: ['*','Googlebot','Google-Extended','Bingbot','OAI-SearchBot','ChatGPT-User','GPTBot','Claude-SearchBot','Claude-User','Claude-Agent','ClaudeBot','PerplexityBot','Perplexity-User','Meta-ExternalAgent','Meta-ExternalFetcher'].map(userAgent=>({userAgent,allow:'/',disallow})),
    sitemap: `${appUrl}/sitemap.xml`,
  };
}
