import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ALL_DOCUMENT_TEMPLATES, ALL_NOTICE_CARTRIDGES, DOCKET_PRICING_TIERS, NOTICE_REGISTRY, getNoticeById, getNoticeBySlug } from '../src/lib/docket/notices';
import { CHOOSER_LETTERS, getLetterMetadata } from '../src/lib/docket/chooser-routing';
import { getAllNoticeTemplates } from '../lib/notices/registry';

test('compatibility exports and aliases resolve to the same compiled templates', () => {
  assert.strictEqual(ALL_NOTICE_CARTRIDGES, ALL_DOCUMENT_TEMPLATES);
  assert.strictEqual(getAllNoticeTemplates(), ALL_DOCUMENT_TEMPLATES);
  for (const template of ALL_DOCUMENT_TEMPLATES) {
    assert.strictEqual(getNoticeById(template.id), template);
    for (const slug of [template.slug, ...template.aliases ?? []]) {
      assert.strictEqual(NOTICE_REGISTRY[slug], template, slug);
      assert.strictEqual(getNoticeBySlug(slug), template, slug);
    }
  }
  for (const choice of CHOOSER_LETTERS) {
    assert.strictEqual(getLetterMetadata(choice.cartridgeId), choice);
  }
});

test('the current Master tables track canonical slugs and tier prices in registry order', () => {
  const current = readFileSync('docs/DOCKETSTAMP_MASTER_BUILD_SPEC.md', 'utf8')
    .split('## 2. Current registry and pricing')[1].split('## 3.')[0];
  const rows = current.split('\n').filter(line => line.startsWith('| ')).map(line =>
    line.split('|').slice(1, -1).map(value => value.trim().replaceAll('`', '')));
  assert.deepEqual(rows.filter(row => row.length === 2).slice(2).map(row => row[1]),
    ALL_DOCUMENT_TEMPLATES.map(template => template.slug));
  assert.deepEqual(rows.filter(row => row.length === 4).slice(2),
    Object.values(DOCKET_PRICING_TIERS).map(tier => [tier.id, tier.name, String(tier.priceCents), tier.lobExtraService ?? 'Omitted']));
});

test('workspace and API errors use public template terminology', () => {
  for (const file of ['src/components/docket/DocumentWorkspace.tsx', 'app/.well-known/openapi.json/route.ts']) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /cartridge/i);
  }
});
