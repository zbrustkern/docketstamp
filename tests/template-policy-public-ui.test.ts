import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { ALL_DOCUMENT_TEMPLATES } from '../src/lib/docket/notices';
import type { GeoRule, PublicAvailabilityResponse } from '../src/lib/docket/template-policy';
import { GeographicAvailabilitySection } from '../src/components/docket/GeographicAvailability';
import { InteractiveHomeWorkbench } from '../src/components/docket/InteractiveHomeWorkbench';
import { CompanyDirectoryClient } from '../src/components/docket/CompanyDirectoryClient';
import { LetterLibraryClient } from '../src/components/docket/LetterLibraryClient';
import { OfferCoverage, OfferLocationDetails, PublicTemplateGate } from '../src/components/docket/PublicTemplateGate';

const restricted: GeoRule = { mode: 'blocklist', states: ['AZ', 'CA', 'NC'] };
const all: GeoRule = { mode: 'all', states: [] };
function policy(rule: GeoRule): PublicAvailabilityResponse {
  return {
    revision: 1,
    templates: ALL_DOCUMENT_TEMPLATES.map(({ slug, title, category }) => ({
      slug, title, category, contentDigest: 'a'.repeat(64),
      available: slug !== 'credit-report-dispute-request', reason: null, reasonCode: null,
      requiresResidence: rule.mode !== 'all', residenceRules: [rule],
      requiresProperty: category === 'tenant' && rule.mode !== 'all', propertyRules: category === 'tenant' ? [rule] : [],
    })),
  };
}

test('geographic disclosure follows the effective rules and never claims coverage during policy failure or pause', () => {
  const render = (initialAvailability: PublicAvailabilityResponse | null) => renderToStaticMarkup(
    React.createElement(GeographicAvailabilitySection, { initialAvailability, number: 5 }),
  );
  assert.doesNotMatch(render(policy(all)), /47 states|Arizona|California|North Carolina/);
  const data = policy(restricted);
  const standard = render(data);
  assert.match(standard, /47 states and Washington, D\.C\./);
  assert.match(standard, /Arizona, California, and North Carolina/);
  assert.match(standard, /rental property/);
  assert.match(standard, /recipient’s state/);
  data.templates.find(item => item.category === 'tenant')!.propertyRules.push({ mode: 'allowlist', states: ['IL'] });
  assert.doesNotMatch(render(data), /47 states/);
  assert.match(render(data), /Arizona, California, and North Carolina/);
  data.templates.forEach(item => { item.available = false; });
  assert.match(render(data), /temporarily unavailable/);
  assert.doesNotMatch(render(data), /47 states/);
  assert.match(render(null), /Try again/);
  assert.doesNotMatch(render(null), /47 states/);
});

test('public homepage renders the Texas sample with its registry citation and keeps examples out of links', () => {
  const initialAvailability = policy(restricted);
  const render = () => renderToStaticMarkup(React.createElement(AppRouterContext.Provider,
    { value: {} as AppRouterInstance }, React.createElement(InteractiveHomeWorkbench, { initialAvailability }),
  ));
  const home = render();
  assert.match(home, /Austin, TX 78701/);
  assert.match(home, /Tex\. Prop\. Code Ann\. § 92\.103 \/ § 92\.109/);
  assert.match(home, /Showing 8 available letters/);
  assert.doesNotMatch(home, /Santa Monica|Equifax|credit-bureau-dispute-letter|href="[^"]*(?:field\.|Jordan|Austin|78701)/);
  initialAvailability.templates.find(item => item.slug === 'security-deposit-accounting-request')!
    .propertyRules.push({ mode: 'blocklist', states: ['TX'] });
  assert.doesNotMatch(render(), /Austin, TX 78701|Tex\. Prop\. Code Ann\.|47 states/);
});

test('directory counts and links withdraw credit bureaus while keeping compatible out-of-state recipients', () => {
  const html = renderToStaticMarkup(React.createElement(CompanyDirectoryClient, { initialAvailability: policy(restricted) }));
  assert.match(html, /All recipients<\/span><span[^>]*>35<\/span>/);
  assert.match(html, /Roku/);
  assert.match(html, /debt-dispute-information-request/);
  assert.doesNotMatch(html, /Credit bureaus|Equifax|credit-report-dispute-request/);
});

test('the offer, required declarations and library follow the same publication decision', () => {
  const initialAvailability = policy(restricted);
  const render = (noticeSlug: string, includesPropertyState = false) => renderToStaticMarkup(
    React.createElement(PublicTemplateGate, {
      initialAvailability, noticeSlug,
      children: React.createElement(React.Fragment, null,
        React.createElement(OfferCoverage, { className: 'coverage' }),
        React.createElement('ul', null, React.createElement(OfferLocationDetails, { includesPropertyState })),
        React.createElement('a', { href: '/prepare' }, 'Prepare'),
      ),
    }),
  );
  assert.match(render('tenant-notice-of-intent-to-vacate'), /State where you live.*State where the rental property is located/);
  assert.doesNotMatch(render('security-deposit-accounting-request', true), /State where the rental property is located/);
  assert.doesNotMatch(render('debt-dispute-information-request'), /rental property/);
  const held = render('credit-report-dispute-request');
  assert.doesNotMatch(held, /47 states|href="\/prepare"/);
  assert.match(held, /DOCUMENT PREPARATION RECORD/);
  const library = renderToStaticMarkup(React.createElement(LetterLibraryClient, { initialAvailability }));
  assert.match(library, /47 states and Washington, D\.C\./);
  assert.match(library, /\/send\/debt-validation-letter/);
  assert.doesNotMatch(library, /credit-bureau-dispute-letter/);
});
