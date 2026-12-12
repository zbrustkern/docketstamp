# Conversion destination review · December 12, 2026

The production Google Ads connector rejected non-test account access. An authenticated read of the Google Ads campaign and conversion UI verified the following without changing any settings.

- The deposit search pilot ran November 10 through December 5 and shows **Ended**. Its campaign-level Enabled flag does not establish active delivery.
- Under Goals → Conversion actions → DocketStamp Paid Order → Manage → See event snippet, the website event for DocketStamp Paid Order showed the exact destination `AW-18474411963/F26fCPmG2rUdELvPpOlE` configured in `lib/admin-console/advertising/web-purchase.ts`. The shared account has a distinct primary action called Purchase - Verified Payment. The DocketStamp label must remain isolated.
- The DocketStamp action was secondary with Every conversion counting, a 30-day click window, 3-day engaged-view window, 1-day view window and data-driven attribution. Google reported **Misconfigured**. The matching snippet confirms destination identity only. Successful event delivery, deduplication, account-wide campaign isolation and campaign optimization are unverified.
- The legacy audit now accepts one occurrence in the single verified declaration. Other files, labels, contexts and duplicates still fail. No tracking or provider configuration changed.

Before any renewed spend, the account owner should resolve the conversion diagnostic, verify a DocketStamp-only conversion against a reconciled payment, review campaign-specific goals and geographic exclusions, and keep credit dispute promotions off. This release sends no synthetic live conversion.
