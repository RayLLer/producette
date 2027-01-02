import { relations } from "drizzle-orm/relations";
import { accounts, instantBookConsents, listingCalendarBlocks, contracts, conversations, listings, quotes, contractSignatures, identityVerifications, payments, usersInAuth, feeSettings, panelUsers, auditLog, hostStripeAccounts, profiles, emailOutbox, legalAcceptances, notifications, listingTypes, listingZones, listingRevisions, listingPhotos, listingLocations, listingWeeklyHours, listingReports, listingRankings, bookingRequests, productionTypes, messages, messageBlocks, messagePhotos, quoteLines, listingServiceZones, listingFeatures, listingFeatureLinks } from "./schema";

export const instantBookConsentsRelations = relations(instantBookConsents, ({one, many}) => ({
	account: one(accounts, {
		fields: [instantBookConsents.hostUserId],
		references: [accounts.id]
	}),
	contracts: many(contracts),
	contractSignatures: many(contractSignatures),
}));

export const accountsRelations = relations(accounts, ({one, many}) => ({
	instantBookConsents: many(instantBookConsents),
	contracts_clientUserId: many(contracts, {
		relationName: "contracts_clientUserId_accounts_id"
	}),
	contracts_hostUserId: many(contracts, {
		relationName: "contracts_hostUserId_accounts_id"
	}),
	contractSignatures: many(contractSignatures),
	payments_clientUserId: many(payments, {
		relationName: "payments_clientUserId_accounts_id"
	}),
	payments_hostUserId: many(payments, {
		relationName: "payments_hostUserId_accounts_id"
	}),
	usersInAuth: one(usersInAuth, {
		fields: [accounts.id],
		references: [usersInAuth.id]
	}),
	account: one(accounts, {
		fields: [accounts.referredByHostId],
		references: [accounts.id],
		relationName: "accounts_referredByHostId_accounts_id"
	}),
	accounts: many(accounts, {
		relationName: "accounts_referredByHostId_accounts_id"
	}),
	feeSettings: many(feeSettings),
	panelUsers: many(panelUsers),
	auditLogs: many(auditLog),
	hostStripeAccounts: many(hostStripeAccounts),
	profiles: many(profiles),
	emailOutboxes: many(emailOutbox),
	legalAcceptances: many(legalAcceptances),
	identityVerifications: many(identityVerifications),
	notifications: many(notifications),
	listings: many(listings),
	listingReports_reporterUserId: many(listingReports, {
		relationName: "listingReports_reporterUserId_accounts_id"
	}),
	listingReports_resolvedBy: many(listingReports, {
		relationName: "listingReports_resolvedBy_accounts_id"
	}),
	bookingRequests_clientUserId: many(bookingRequests, {
		relationName: "bookingRequests_clientUserId_accounts_id"
	}),
	bookingRequests_hostUserId: many(bookingRequests, {
		relationName: "bookingRequests_hostUserId_accounts_id"
	}),
	messages: many(messages),
	conversations_clientUserId: many(conversations, {
		relationName: "conversations_clientUserId_accounts_id"
	}),
	conversations_hostUserId: many(conversations, {
		relationName: "conversations_hostUserId_accounts_id"
	}),
	messageBlocks_reviewedBy: many(messageBlocks, {
		relationName: "messageBlocks_reviewedBy_accounts_id"
	}),
	messageBlocks_senderUserId: many(messageBlocks, {
		relationName: "messageBlocks_senderUserId_accounts_id"
	}),
	messagePhotos: many(messagePhotos),
	quotes_clientUserId: many(quotes, {
		relationName: "quotes_clientUserId_accounts_id"
	}),
	quotes_hostUserId: many(quotes, {
		relationName: "quotes_hostUserId_accounts_id"
	}),
}));

export const contractsRelations = relations(contracts, ({one, many}) => ({
	listingCalendarBlock: one(listingCalendarBlocks, {
		fields: [contracts.calendarBlockId],
		references: [listingCalendarBlocks.id]
	}),
	account_clientUserId: one(accounts, {
		fields: [contracts.clientUserId],
		references: [accounts.id],
		relationName: "contracts_clientUserId_accounts_id"
	}),
	conversation: one(conversations, {
		fields: [contracts.conversationId],
		references: [conversations.id]
	}),
	account_hostUserId: one(accounts, {
		fields: [contracts.hostUserId],
		references: [accounts.id],
		relationName: "contracts_hostUserId_accounts_id"
	}),
	instantBookConsent: one(instantBookConsents, {
		fields: [contracts.instantConsentId],
		references: [instantBookConsents.id]
	}),
	listing: one(listings, {
		fields: [contracts.listingId],
		references: [listings.id]
	}),
	quote: one(quotes, {
		fields: [contracts.quoteId],
		references: [quotes.id]
	}),
	contractSignatures: many(contractSignatures),
	payments: many(payments),
}));

export const listingCalendarBlocksRelations = relations(listingCalendarBlocks, ({one, many}) => ({
	contracts: many(contracts),
	listing: one(listings, {
		fields: [listingCalendarBlocks.listingId],
		references: [listings.id]
	}),
}));

export const conversationsRelations = relations(conversations, ({one, many}) => ({
	contracts: many(contracts),
	bookingRequests: many(bookingRequests),
	messages: many(messages),
	account_clientUserId: one(accounts, {
		fields: [conversations.clientUserId],
		references: [accounts.id],
		relationName: "conversations_clientUserId_accounts_id"
	}),
	account_hostUserId: one(accounts, {
		fields: [conversations.hostUserId],
		references: [accounts.id],
		relationName: "conversations_hostUserId_accounts_id"
	}),
	messageBlocks: many(messageBlocks),
	messagePhotos: many(messagePhotos),
	quotes: many(quotes),
}));

export const listingsRelations = relations(listings, ({one, many}) => ({
	contracts: many(contracts),
	account: one(accounts, {
		fields: [listings.hostUserId],
		references: [accounts.id]
	}),
	listingType: one(listingTypes, {
		fields: [listings.typeKey],
		references: [listingTypes.key]
	}),
	listingZone: one(listingZones, {
		fields: [listings.zoneKey],
		references: [listingZones.key]
	}),
	listingRevisions: many(listingRevisions),
	listingPhotos: many(listingPhotos),
	listingLocations: many(listingLocations),
	listingWeeklyHours: many(listingWeeklyHours),
	listingReports: many(listingReports),
	listingCalendarBlocks: many(listingCalendarBlocks),
	listingRankings: many(listingRankings),
	bookingRequests: many(bookingRequests),
	quotes: many(quotes),
	listingServiceZones: many(listingServiceZones),
	listingFeatureLinks: many(listingFeatureLinks),
}));

export const quotesRelations = relations(quotes, ({one, many}) => ({
	contracts: many(contracts),
	payments: many(payments),
	messages: many(messages),
	account_clientUserId: one(accounts, {
		fields: [quotes.clientUserId],
		references: [accounts.id],
		relationName: "quotes_clientUserId_accounts_id"
	}),
	conversation: one(conversations, {
		fields: [quotes.conversationId],
		references: [conversations.id]
	}),
	account_hostUserId: one(accounts, {
		fields: [quotes.hostUserId],
		references: [accounts.id],
		relationName: "quotes_hostUserId_accounts_id"
	}),
	listing: one(listings, {
		fields: [quotes.listingId],
		references: [listings.id]
	}),
	quote: one(quotes, {
		fields: [quotes.previousQuoteId],
		references: [quotes.id],
		relationName: "quotes_previousQuoteId_quotes_id"
	}),
	quotes: many(quotes, {
		relationName: "quotes_previousQuoteId_quotes_id"
	}),
	productionType: one(productionTypes, {
		fields: [quotes.productionTypeKey],
		references: [productionTypes.key]
	}),
	bookingRequest: one(bookingRequests, {
		fields: [quotes.requestId],
		references: [bookingRequests.id]
	}),
	quoteLines: many(quoteLines),
}));

export const contractSignaturesRelations = relations(contractSignatures, ({one}) => ({
	contract: one(contracts, {
		fields: [contractSignatures.contractId],
		references: [contracts.id]
	}),
	identityVerification: one(identityVerifications, {
		fields: [contractSignatures.identityVerificationId],
		references: [identityVerifications.id]
	}),
	instantBookConsent: one(instantBookConsents, {
		fields: [contractSignatures.instantConsentId],
		references: [instantBookConsents.id]
	}),
	account: one(accounts, {
		fields: [contractSignatures.userId],
		references: [accounts.id]
	}),
}));

export const identityVerificationsRelations = relations(identityVerifications, ({one, many}) => ({
	contractSignatures: many(contractSignatures),
	account: one(accounts, {
		fields: [identityVerifications.userId],
		references: [accounts.id]
	}),
}));

export const paymentsRelations = relations(payments, ({one}) => ({
	account_clientUserId: one(accounts, {
		fields: [payments.clientUserId],
		references: [accounts.id],
		relationName: "payments_clientUserId_accounts_id"
	}),
	contract: one(contracts, {
		fields: [payments.contractId],
		references: [contracts.id]
	}),
	account_hostUserId: one(accounts, {
		fields: [payments.hostUserId],
		references: [accounts.id],
		relationName: "payments_hostUserId_accounts_id"
	}),
	quote: one(quotes, {
		fields: [payments.quoteId],
		references: [quotes.id]
	}),
}));

export const usersInAuthRelations = relations(usersInAuth, ({many}) => ({
	accounts: many(accounts),
}));

export const feeSettingsRelations = relations(feeSettings, ({one}) => ({
	account: one(accounts, {
		fields: [feeSettings.createdBy],
		references: [accounts.id]
	}),
}));

export const panelUsersRelations = relations(panelUsers, ({one}) => ({
	account: one(accounts, {
		fields: [panelUsers.userId],
		references: [accounts.id]
	}),
}));

export const auditLogRelations = relations(auditLog, ({one}) => ({
	account: one(accounts, {
		fields: [auditLog.actorUserId],
		references: [accounts.id]
	}),
}));

export const hostStripeAccountsRelations = relations(hostStripeAccounts, ({one}) => ({
	account: one(accounts, {
		fields: [hostStripeAccounts.userId],
		references: [accounts.id]
	}),
}));

export const profilesRelations = relations(profiles, ({one}) => ({
	account: one(accounts, {
		fields: [profiles.userId],
		references: [accounts.id]
	}),
}));

export const emailOutboxRelations = relations(emailOutbox, ({one}) => ({
	account: one(accounts, {
		fields: [emailOutbox.toUserId],
		references: [accounts.id]
	}),
}));

export const legalAcceptancesRelations = relations(legalAcceptances, ({one}) => ({
	account: one(accounts, {
		fields: [legalAcceptances.userId],
		references: [accounts.id]
	}),
}));

export const notificationsRelations = relations(notifications, ({one}) => ({
	account: one(accounts, {
		fields: [notifications.userId],
		references: [accounts.id]
	}),
}));

export const listingTypesRelations = relations(listingTypes, ({many}) => ({
	listings: many(listings),
}));

export const listingZonesRelations = relations(listingZones, ({many}) => ({
	listings: many(listings),
	listingRevisions: many(listingRevisions),
	listingServiceZones: many(listingServiceZones),
}));

export const listingRevisionsRelations = relations(listingRevisions, ({one}) => ({
	listing: one(listings, {
		fields: [listingRevisions.listingId],
		references: [listings.id]
	}),
	listingZone: one(listingZones, {
		fields: [listingRevisions.zoneKey],
		references: [listingZones.key]
	}),
}));

export const listingPhotosRelations = relations(listingPhotos, ({one}) => ({
	listing: one(listings, {
		fields: [listingPhotos.listingId],
		references: [listings.id]
	}),
}));

export const listingLocationsRelations = relations(listingLocations, ({one}) => ({
	listing: one(listings, {
		fields: [listingLocations.listingId],
		references: [listings.id]
	}),
}));

export const listingWeeklyHoursRelations = relations(listingWeeklyHours, ({one}) => ({
	listing: one(listings, {
		fields: [listingWeeklyHours.listingId],
		references: [listings.id]
	}),
}));

export const listingReportsRelations = relations(listingReports, ({one}) => ({
	listing: one(listings, {
		fields: [listingReports.listingId],
		references: [listings.id]
	}),
	account_reporterUserId: one(accounts, {
		fields: [listingReports.reporterUserId],
		references: [accounts.id],
		relationName: "listingReports_reporterUserId_accounts_id"
	}),
	account_resolvedBy: one(accounts, {
		fields: [listingReports.resolvedBy],
		references: [accounts.id],
		relationName: "listingReports_resolvedBy_accounts_id"
	}),
}));

export const listingRankingsRelations = relations(listingRankings, ({one}) => ({
	listing: one(listings, {
		fields: [listingRankings.listingId],
		references: [listings.id]
	}),
}));

export const bookingRequestsRelations = relations(bookingRequests, ({one, many}) => ({
	account_clientUserId: one(accounts, {
		fields: [bookingRequests.clientUserId],
		references: [accounts.id],
		relationName: "bookingRequests_clientUserId_accounts_id"
	}),
	conversation: one(conversations, {
		fields: [bookingRequests.conversationId],
		references: [conversations.id]
	}),
	account_hostUserId: one(accounts, {
		fields: [bookingRequests.hostUserId],
		references: [accounts.id],
		relationName: "bookingRequests_hostUserId_accounts_id"
	}),
	listing: one(listings, {
		fields: [bookingRequests.listingId],
		references: [listings.id]
	}),
	productionType: one(productionTypes, {
		fields: [bookingRequests.productionTypeKey],
		references: [productionTypes.key]
	}),
	quotes: many(quotes),
}));

export const productionTypesRelations = relations(productionTypes, ({many}) => ({
	bookingRequests: many(bookingRequests),
	quotes: many(quotes),
}));

export const messagesRelations = relations(messages, ({one, many}) => ({
	conversation: one(conversations, {
		fields: [messages.conversationId],
		references: [conversations.id]
	}),
	quote: one(quotes, {
		fields: [messages.quoteId],
		references: [quotes.id]
	}),
	account: one(accounts, {
		fields: [messages.senderUserId],
		references: [accounts.id]
	}),
	messageBlocks: many(messageBlocks),
	messagePhotos: many(messagePhotos),
}));

export const messageBlocksRelations = relations(messageBlocks, ({one}) => ({
	conversation: one(conversations, {
		fields: [messageBlocks.conversationId],
		references: [conversations.id]
	}),
	message: one(messages, {
		fields: [messageBlocks.messageId],
		references: [messages.id]
	}),
	account_reviewedBy: one(accounts, {
		fields: [messageBlocks.reviewedBy],
		references: [accounts.id],
		relationName: "messageBlocks_reviewedBy_accounts_id"
	}),
	account_senderUserId: one(accounts, {
		fields: [messageBlocks.senderUserId],
		references: [accounts.id],
		relationName: "messageBlocks_senderUserId_accounts_id"
	}),
}));

export const messagePhotosRelations = relations(messagePhotos, ({one}) => ({
	conversation: one(conversations, {
		fields: [messagePhotos.conversationId],
		references: [conversations.id]
	}),
	message: one(messages, {
		fields: [messagePhotos.messageId],
		references: [messages.id]
	}),
	account: one(accounts, {
		fields: [messagePhotos.uploaderUserId],
		references: [accounts.id]
	}),
}));

export const quoteLinesRelations = relations(quoteLines, ({one}) => ({
	quote: one(quotes, {
		fields: [quoteLines.quoteId],
		references: [quotes.id]
	}),
}));

export const listingServiceZonesRelations = relations(listingServiceZones, ({one}) => ({
	listing: one(listings, {
		fields: [listingServiceZones.listingId],
		references: [listings.id]
	}),
	listingZone: one(listingZones, {
		fields: [listingServiceZones.zoneKey],
		references: [listingZones.key]
	}),
}));

export const listingFeatureLinksRelations = relations(listingFeatureLinks, ({one}) => ({
	listingFeature: one(listingFeatures, {
		fields: [listingFeatureLinks.featureKey],
		references: [listingFeatures.key]
	}),
	listing: one(listings, {
		fields: [listingFeatureLinks.listingId],
		references: [listings.id]
	}),
}));

export const listingFeaturesRelations = relations(listingFeatures, ({many}) => ({
	listingFeatureLinks: many(listingFeatureLinks),
}));