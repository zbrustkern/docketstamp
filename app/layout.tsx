import type { Metadata } from "next";
import { Inter, Merriweather, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/context/AuthContext";
import { AttributionTracker } from "@/components/AttributionTracker";
import { MarketingTags } from "@/components/MarketingTags";
import MarketingConsentPreferences from "@/src/components/marketing/MarketingConsentPreferences";
import { getPublicOrigin, publicShareMetadata, SHARE_IMAGES, HOME_SHARE_TITLE, HOME_SHARE_DESCRIPTION } from "@/src/lib/docket/share-metadata";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const merriweather = Merriweather({
  weight: "variable",
  subsets: ["latin"],
  variable: "--font-merriweather",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

const appUrl = getPublicOrigin();
const isStaging =
  process.env.ENVIRONMENT === "staging" ||
  appUrl.includes("staging") ||
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.includes("staging");

// Public Search Console proof for the canonical HTTPS property only.
const verifySearchConsole = process.env.ENVIRONMENT === "production" && !isStaging &&
  process.env.NEXT_PUBLIC_APP_URL === "https://docketstamp.com";
const metaDomainVerification = process.env.NEXT_PUBLIC_META_DOMAIN_VERIFICATION;

const rootShareMetadata = publicShareMetadata({
  title: HOME_SHARE_TITLE,
  description: HOME_SHARE_DESCRIPTION,
  path: "/",
  image: SHARE_IMAGES.home,
});

export const metadata: Metadata = {
  ...rootShareMetadata,
  metadataBase: new URL(appUrl),
  title: {
    default: "Make it formal. We’ll print and mail it. | DocketStamp",
    template: "%s | DocketStamp",
  },
  description: HOME_SHARE_DESCRIPTION,
  applicationName: "DocketStamp",
  authors: [{ name: "Western Amalgamated" }],
  creator: "Western Amalgamated",
  publisher: "DocketStamp",
  keywords: [
    "certified mail online",
    "formal notice preparation",
    "security deposit demand letter",
    "notice of intent to vacate",
    "credit-report dispute request",
    "debt-dispute information request",
    "usps certified mail service",
    "document preparation service",
    "written contract cancellation",
  ],
  robots: isStaging
    ? {
        index: false,
        follow: false,
        nocache: true,
      }
    : {
        index: true,
        follow: true,
      },
  verification: {
    ...(verifySearchConsole ? { google: "aumAiUdkbXWnLrh619aqp-oNF_mi5CBNb0Wt1FJqs7c" } : {}),
    ...(metaDomainVerification ? { other: { "facebook-domain-verification": metaDomainVerification } } : {}),
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  manifest: "/site.webmanifest",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${merriweather.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        {/* Schema.org Semantic Data */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@graph": [
                { "@type": "Organization", "@id": `${appUrl}/#organization`, name: "DocketStamp", url: appUrl },
                { "@type": "WebSite", "@id": `${appUrl}/#website`, name: "DocketStamp", url: appUrl, publisher: { "@id": `${appUrl}/#organization` } },
              ],
            }),
          }}
        />
      </head>
      <body className="min-h-screen bg-slate-900 text-slate-100 font-sans antialiased selection:bg-amber-100 selection:text-amber-900">
        <AuthProvider>
          <MarketingTags />
          <AttributionTracker />
          {children}
          <MarketingConsentPreferences />
        </AuthProvider>
      </body>
    </html>
  );
}
