// The fixtures, checked against the contracts the apps parse. Run at startup, so a stand-in that has drifted
// from `@komtru/shared-types` or `@komtru/api-client` refuses to serve instead of serving a shape the app will
// reject.
import {
  comparisonSchema,
  evidenceItemSchema,
  getFile,
  disputeDetailSchema,
  disputeEvidenceSchema,
  disputeSchema,
  getDeliveryDeadline,
  getInspection,
  getPassport,
  getTradeRating,
  getPayoutSummary,
  listPassportRatings,
  listBanks,
  listStateCities,
  listStates,
  getShipOptions,
  listPayouts,
  listTradeRefunds,
  listTradeActivity,
  listTradeTermsVersions,
  merchantApplicationSchema,
  meSchema,
  paymentStatusSchema,
  payoutAccountSchema,
  timelineEntrySchema,
  tradeStandardSchema,
  tradeViewSchema,
  verificationStatusSchema,
  listNotifications,
} from '@komtru/api-client';
import { addressSchema, tradeListItemSchema, viewerFactsSchema } from '@komtru/shared-types';

import {
  addressesFor,
  deliveryDeadlineFor,
  disputeDetailFor,
  disputeEvidenceFor,
  disputesFor,
  disputeTimelineFor,
  tradeRefundsFor,
  evidenceComparisonFor,
  fileFor,
  geoCitiesOf,
  geoStates,
  inspectionFor,
  tradeRatingFor,
  notificationsFor,
  meFor,
  merchantApplicationFor,
  myPassportFor,
  myRatingsFor,
  PASSPORT_SLUG,
  passportFor,
  passportRatingsFor,
  paymentStatusFor,
  payoutAccountsFor,
  payoutBanks,
  payoutSummaryFor,
  payoutsFor,
  shipOptionsFor,
  tradeActivityFor,
  termsVersionsFor,
  STANDARD_VERSION_IDS_LIST,
  tradeEvidenceFor,
  tradeFor,
  tradeStandardFor,
  tradesFor,
  verificationStatusFor,
  viewerFactsFor,
} from './fixtures.ts';
import { checkLogisticsFixtures } from './logistics.ts';
import { checkTeamOpsFixtures } from './teamOps.ts';
import { checkParkAgentFixtures } from './parkAgent.ts';
import { checkDisputeOpsFixtures } from './disputesOps.ts';
import { checkRiskOpsFixtures } from './riskOps.ts';
import {
  PERSONA_IDS,
  SCENARIO_IDS,
  isConsumerPersona,
  type ConsumerPersonaId,
  type ScenarioId,
} from './personas.ts';

/** The part of a zod schema this check reads: whether it parsed, and why not. */
interface Checkable {
  safeParse: (value: unknown) => { success: boolean; error?: { message: string } };
}

/** Records a failure, named, when the value does not parse. */
function check(failures: string[], label: string, schema: Checkable, value: unknown): void {
  const parsed = schema.safeParse(value);
  if (!parsed.success) failures.push(`${label}: ${parsed.error?.message ?? 'does not parse'}`);
}

/** Throws with every drifted fixture named, not just the first. */
export function checkFixtures(): void {
  const failures: string[] = [];
  for (const versionId of STANDARD_VERSION_IDS_LIST) {
    check(failures, `trade standard ${versionId}`, tradeStandardSchema, tradeStandardFor(versionId));
  }
  for (const persona of PERSONA_IDS) {
    check(failures, `viewer facts for ${persona}`, viewerFactsSchema, viewerFactsFor(persona));
    for (const scenario of SCENARIO_IDS) {
      const where = `${persona}/${scenario}`;
      tradesFor(persona, scenario).forEach((trade, index) => {
        check(failures, `trade ${index} for ${where}`, tradeListItemSchema, trade);
      });
      // Staff and couriers have no consumer account, so no consumer read exists for them to check.
      if (!isConsumerPersona(persona)) continue;
      checkConsumerReads(failures, persona, scenario, where);
    }
  }
  // F-040 merchant verification lists
  check(failures, 'geo states', listStates.schema.response, { items: geoStates(), nextCursor: null });
  for (const state of geoStates()) {
    check(failures, `cities of ${state.name}`, listStateCities.schema.response, {
      items: geoCitiesOf(state.id),
      nextCursor: null,
    });
  }
  check(failures, 'payout banks', listBanks.schema.response, { banks: payoutBanks() });
  // F-016 the Trust Passport
  check(failures, 'the public passport', getPassport.schema.response, passportFor(PASSPORT_SLUG));
  check(failures, 'the public ratings', listPassportRatings.schema.response, {
    items: passportRatingsFor(PASSPORT_SLUG),
    nextCursor: null,
  });
  for (const persona of PERSONA_IDS.filter(isConsumerPersona)) {
    check(failures, `my passport for ${persona}`, getPassport.schema.response, myPassportFor(persona));
    check(failures, `my ratings for ${persona}`, listPassportRatings.schema.response, {
      items: myRatingsFor(persona),
      nextCursor: null,
    });
  }
  checkLogisticsFixtures(failures, check);
  checkParkAgentFixtures(failures, check);
  checkDisputeOpsFixtures(failures, check);
  checkRiskOpsFixtures(failures, check);
  checkTeamOpsFixtures(failures, check);
  if (failures.length > 0) {
    throw new Error(
      `Stand-in fixtures no longer match @komtru/shared-types or @komtru/api-client:\n${failures.join('\n')}`,
    );
  }
}

function checkConsumerReads(
  failures: string[],
  persona: ConsumerPersonaId,
  scenario: ScenarioId,
  where: string,
): void {
  check(failures, `me for ${where}`, meSchema, meFor(persona, scenario));
  check(
    failures,
    `merchant application for ${where}`,
    merchantApplicationSchema.nullable(),
    merchantApplicationFor(persona, scenario),
  );
  for (const trade of tradesFor(persona, scenario)) {
    check(
      failures,
      `trade ${trade.tradeCode} for ${where}`,
      tradeViewSchema,
      tradeFor(persona, scenario, trade.id),
    );
  }
  check(
    failures,
    `verification status for ${where}`,
    verificationStatusSchema,
    verificationStatusFor(persona),
  );
  check(
    failures,
    `notifications for ${where}`,
    listNotifications.schema.response,
    notificationsFor(persona, scenario),
  );
  payoutAccountsFor(persona).forEach((account, index) => {
    check(failures, `payout account ${index} for ${where}`, payoutAccountSchema, account);
  });
  addressesFor(persona).forEach((address, index) => {
    check(failures, `address ${index} for ${where}`, addressSchema, address);
  });
  for (const trade of tradesFor(persona, scenario)) {
    const payment = paymentStatusFor(persona, scenario, trade.id);
    check(failures, `payment status for ${trade.tradeCode} in ${where}`, paymentStatusSchema, payment);
    check(
      failures,
      `inspection for ${trade.tradeCode} in ${where}`,
      getInspection.schema.response,
      inspectionFor(persona, scenario, trade.id),
    );
    // F-038: whether the trade still offers the rating, and until when.
    check(
      failures,
      `rating offer for ${trade.tradeCode} in ${where}`,
      getTradeRating.schema.response,
      tradeRatingFor(persona, scenario, trade.id),
    );
    // O2 (F-068): the versions DX-13 compares.
    check(
      failures,
      `terms versions for ${trade.tradeCode} in ${where}`,
      listTradeTermsVersions.schema.response,
      { items: termsVersionsFor(persona, scenario, trade.id) ?? [], nextCursor: null },
    );
    // F-069/F-073 deliver & inspect
    check(
      failures,
      `delivery deadline for ${trade.tradeCode} in ${where}`,
      getDeliveryDeadline.schema.response,
      deliveryDeadlineFor(persona, scenario, trade.id),
    );
    check(failures, `refunds for ${trade.tradeCode} in ${where}`, listTradeRefunds.schema.response, {
      refunds: tradeRefundsFor(persona, scenario, trade.id) ?? [],
    });
    for (const item of tradeEvidenceFor(persona, scenario, trade.id, null) ?? []) {
      check(failures, `trade evidence for ${trade.tradeCode} in ${where}`, evidenceItemSchema, item);
    }
  }
  check(failures, 'a file', getFile.schema.response, fileFor('0190b0a0-0000-7000-8000-000000000821'));
  for (const dispute of disputesFor(persona, scenario)) {
    const label = `dispute ${dispute.code} for ${where}`;
    check(failures, label, disputeSchema, dispute);
    check(failures, `${label} detail`, disputeDetailSchema, disputeDetailFor(persona, scenario, dispute.id));
    for (const entry of disputeTimelineFor(persona, scenario, dispute.id) ?? []) {
      check(failures, `${label} timeline`, timelineEntrySchema, entry);
    }
    for (const item of disputeEvidenceFor(persona, scenario, dispute.id) ?? []) {
      check(failures, `${label} evidence`, disputeEvidenceSchema, item);
    }
    check(
      failures,
      `${label} comparison`,
      comparisonSchema,
      evidenceComparisonFor(persona, scenario, dispute.id),
    );
  }
  // F-069/F-073 fulfil & payouts
  check(failures, `payout summary for ${where}`, getPayoutSummary.schema.response, payoutSummaryFor(persona));
  check(failures, `payouts for ${where}`, listPayouts.schema.response, {
    items: payoutsFor(persona),
    nextCursor: null,
  });
  for (const trade of tradesFor(persona, scenario)) {
    // The delivery deadline is checked once, with the deliver & inspect reads above.
    check(
      failures,
      `activity for ${trade.tradeCode} in ${where}`,
      listTradeActivity.schema.response,
      tradeActivityFor(persona, scenario, trade.id),
    );
    const options = shipOptionsFor(persona, scenario, trade.id);
    if (options !== null) {
      check(
        failures,
        `ship options for ${trade.tradeCode} in ${where}`,
        getShipOptions.schema.response,
        options,
      );
    }
  }
}
