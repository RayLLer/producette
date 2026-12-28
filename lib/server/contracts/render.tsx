import 'server-only';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { createFormatter } from 'next-intl';
import { formatUsd } from '@/lib/format';
import { CONTRACT_TEXT, fillTemplate, type ContractText } from '@/lib/domain/contract-template';
import type { ContractLanguage } from '@/lib/domain/contracts';
import type { LineKind } from '@/lib/domain/quotes';

// The contract PDF (N8; skill producette-archivos). Built only from the stored quote and the
// accounts, never from the browser. Geist, the brand's font (lib/server/contracts/fonts, SIL OFL
// 1.1), in the two weights the document uses; both cover á é í ó ú ñ ¿ ¡.

const FONTS = path.join(process.cwd(), 'lib/server/contracts/fonts');
Font.register({
  family: 'Geist',
  fonts: [
    { src: path.join(FONTS, 'Geist-Regular.ttf'), fontWeight: 400 },
    { src: path.join(FONTS, 'Geist-SemiBold.ttf'), fontWeight: 600 },
  ],
});
// Words are never split with hyphens (names and addresses read badly that way).
Font.registerHyphenationCallback((word) => [word]);

const TIME_ZONE = 'America/New_York';

export interface ContractLine {
  kind: LineKind;
  description: string;
  quantity: number;
  unitCents: number;
  amountCents: number;
}

/** Everything the document shows. The Host's commission and net are not in it: the Client signs it too. */
export interface ContractData {
  id: string;
  language: ContractLanguage;
  templateVersion: string;
  generatedAt: Date;
  clientName: string;
  hostName: string;
  listing: { title: string; kind: 'location' | 'service'; area: { es: string; en: string } | null };
  startsAt: Date;
  endsAt: Date;
  people: number | null;
  productionType: { es: string; en: string } | null;
  /** The Host's words, in their original language (CLAUDE.md: no translation). */
  title: string;
  lines: ContractLine[];
  clause: string | null;
  priceCents: number;
  clientFeeCents: number;
  clientTotalCents: number;
}

const s = StyleSheet.create({
  page: { fontFamily: 'Geist', fontSize: 10, lineHeight: 1.45, color: '#111111', paddingTop: 48, paddingBottom: 56, paddingHorizontal: 52 },
  brand: { fontSize: 9, fontWeight: 600, letterSpacing: 1, color: '#555555' },
  title: { fontSize: 18, fontWeight: 600, marginTop: 6 },
  draft: { marginTop: 6, fontSize: 9, color: '#9a3412' },
  header: { marginTop: 12, fontSize: 11, fontWeight: 600 },
  section: { marginTop: 16 },
  h2: { fontSize: 11, fontWeight: 600, marginBottom: 6, paddingBottom: 3, borderBottomWidth: 0.75, borderBottomColor: '#dddddd' },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 2 },
  label: { color: '#555555', width: '40%' },
  value: { width: '60%', textAlign: 'right' },
  lineDesc: { width: '70%' },
  lineAmount: { width: '30%', textAlign: 'right' },
  total: { fontWeight: 600 },
  muted: { color: '#555555' },
  paragraph: { marginBottom: 6 },
  footer: { position: 'absolute', bottom: 24, left: 52, right: 52, fontSize: 8, color: '#777777' },
});

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={s.row} wrap={false}>
      <Text style={[s.label, strong ? s.total : {}]}>{label}</Text>
      <Text style={[s.value, strong ? s.total : {}]}>{value}</Text>
    </View>
  );
}

/** One full version of the contract, in one language. */
function Version({ data, locale, text }: { data: ContractData; locale: 'es' | 'en'; text: ContractText }) {
  const format = createFormatter({ locale: locale === 'en' ? 'en-US' : 'es-US', timeZone: TIME_ZONE });
  const money = (cents: number) => formatUsd(cents, locale);
  const hours = Math.round((data.endsAt.getTime() - data.startsAt.getTime()) / 3_600_000);
  const when = format.dateTimeRange(data.startsAt, data.endsAt, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const hoursText = hours === 1 ? text.hourOne : fillTemplate(text.hoursOther, { count: String(hours) });

  return (
    <Page size="LETTER" style={s.page}>
      <Text style={s.brand}>PRODUCETTE</Text>
      <Text style={s.title}>{text.title}</Text>
      <Text style={s.draft}>{text.draftNotice}</Text>
      <Text style={s.header}>{fillTemplate(text.header, { client: data.clientName, host: data.hostName })}</Text>

      <View style={s.section}>
        <Text style={s.h2}>{text.partiesTitle}</Text>
        <Row label={text.clientLabel} value={data.clientName} />
        <Row label={text.hostLabel} value={data.hostName} />
        <Text style={[s.muted, { marginTop: 4 }]}>{text.facilitatorNote}</Text>
      </View>

      <View style={s.section}>
        <Text style={s.h2}>{text.bookingTitle}</Text>
        <Row label={text.listingLabel} value={`${data.listing.title} · ${data.listing.kind === 'location' ? text.kindLocation : text.kindService}`} />
        {data.listing.area && <Row label={text.areaLabel} value={data.listing.area[locale]} />}
        <Row label={text.whenLabel} value={`${when} · ${hoursText}`} />
        {data.people !== null && <Row label={text.peopleLabel} value={String(data.people)} />}
        {data.productionType && <Row label={text.productionLabel} value={data.productionType[locale]} />}
        <Row label={text.descriptionLabel} value={data.title} />
        <Text style={[s.muted, { marginTop: 4 }]}>{text.addressNote}</Text>
      </View>

      <View style={s.section}>
        <Text style={s.h2}>{text.priceTitle}</Text>
        {data.lines.map((l, i) => (
          <View key={i} style={s.row} wrap={false}>
            <Text style={s.lineDesc}>
              {l.description || text.lineKinds[l.kind]} · {l.quantity} × {money(l.unitCents)}
            </Text>
            <Text style={s.lineAmount}>{money(l.amountCents)}</Text>
          </View>
        ))}
        <View style={{ marginTop: 6 }}>
          <Row label={text.priceLabel} value={money(data.priceCents)} />
          <Row label={text.protectionLabel} value={money(data.clientFeeCents)} />
          <Row label={text.totalLabel} value={money(data.clientTotalCents)} strong />
        </View>
        <Text style={[s.muted, { marginTop: 4 }]}>{text.paymentClause}</Text>
      </View>

      <View style={s.section}>
        <Text style={s.h2}>{text.clausesTitle}</Text>
        {text.clauses.map((c, i) => (
          <Text key={i} style={s.paragraph}>
            {i + 1}. {c}
          </Text>
        ))}
        {data.language === 'bilingual' && (
          <Text style={s.paragraph}>
            {text.clauses.length + 1}. {text.languageClause}
          </Text>
        )}
      </View>

      <View style={s.section}>
        <Text style={s.h2}>{text.extraClauseTitle}</Text>
        {/* Agreed in the chat, in its original language. */}
        <Text>{data.clause?.trim() ? data.clause : text.noExtraClause}</Text>
      </View>

      <View style={s.section} wrap={false}>
        <Text style={s.h2}>{text.signaturesTitle}</Text>
        <Text>{text.signaturesText}</Text>
      </View>

      <Text style={s.footer} fixed>
        {fillTemplate(text.footer, {
          id: data.id,
          version: data.templateVersion,
          date: format.dateTime(data.generatedAt, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }),
        })}
      </Text>
    </Page>
  );
}

/** Bilingual: the English version (which prevails) first, then the Spanish one. */
export function versionsOf(language: ContractLanguage): ('es' | 'en')[] {
  return language === 'bilingual' ? ['en', 'es'] : [language];
}

export async function renderContract(data: ContractData): Promise<{ buffer: Buffer; sha256: string }> {
  const doc = (
    <Document title={`${CONTRACT_TEXT[versionsOf(data.language)[0]!].title} ${data.id}`} author="Producette" creator="Producette" producer="Producette">
      {versionsOf(data.language).map((locale) => (
        <Version key={locale} data={data} locale={locale} text={CONTRACT_TEXT[locale]} />
      ))}
    </Document>
  );
  const buffer = await renderToBuffer(doc);
  return { buffer, sha256: createHash('sha256').update(buffer).digest('hex') };
}
