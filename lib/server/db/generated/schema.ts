import { pgTable, foreignKey, unique, pgPolicy, check, uuid, text, timestamp, inet, index, integer, pgSchema, uniqueIndex, varchar, jsonb, boolean, smallint, bigint, doublePrecision, numeric, primaryKey } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"

export const auth = pgSchema("auth");
export const aalLevelInAuth = auth.enum("aal_level", ['aal1', 'aal2', 'aal3'])
export const codeChallengeMethodInAuth = auth.enum("code_challenge_method", ['s256', 'plain'])
export const factorStatusInAuth = auth.enum("factor_status", ['unverified', 'verified'])
export const factorTypeInAuth = auth.enum("factor_type", ['totp', 'webauthn', 'phone', 'recovery_code'])
export const oauthAuthorizationStatusInAuth = auth.enum("oauth_authorization_status", ['pending', 'approved', 'denied', 'expired'])
export const oauthClientTypeInAuth = auth.enum("oauth_client_type", ['public', 'confidential'])
export const oauthRegistrationTypeInAuth = auth.enum("oauth_registration_type", ['dynamic', 'manual'])
export const oauthResponseTypeInAuth = auth.enum("oauth_response_type", ['code'])
export const oneTimeTokenTypeInAuth = auth.enum("one_time_token_type", ['confirmation_token', 'reauthentication_token', 'recovery_token', 'email_change_token_new', 'email_change_token_current', 'phone_change_token'])

export const refreshTokensIdSeqInAuth = auth.sequence("refresh_tokens_id_seq", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })

export const instantBookConsents = pgTable("instant_book_consents", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	hostUserId: uuid("host_user_id").notNull(),
	templateVersion: text("template_version").notNull(),
	signedName: text("signed_name").notNull(),
	acceptedAt: timestamp("accepted_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	ip: inet(),
	userAgent: text("user_agent"),
}, (table) => [
	foreignKey({
			columns: [table.hostUserId],
			foreignColumns: [accounts.id],
			name: "instant_book_consents_host_user_id_fkey"
		}).onDelete("restrict"),
	unique("instant_book_consents_host_user_id_template_version_key").on(table.hostUserId, table.templateVersion),
	pgPolicy("instant_book_consents: el Host lee los suyos", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(host_user_id = ( SELECT auth.uid() AS uid))` }),
	check("instant_book_consents_signed_name_check", sql`(char_length(signed_name) >= 1) AND (char_length(signed_name) <= 120)`),
	check("instant_book_consents_template_version_check", sql`(char_length(template_version) >= 1) AND (char_length(template_version) <= 64)`),
	check("instant_book_consents_user_agent_check", sql`char_length(user_agent) <= 500`),
]);

export const contracts = pgTable("contracts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	quoteId: uuid("quote_id").notNull(),
	conversationId: uuid("conversation_id").notNull(),
	listingId: uuid("listing_id").notNull(),
	clientUserId: uuid("client_user_id").notNull(),
	hostUserId: uuid("host_user_id").notNull(),
	projectId: uuid("project_id"),
	status: text().default('awaiting_host').notNull(),
	startsAt: timestamp("starts_at", { withTimezone: true, mode: 'string' }).notNull(),
	endsAt: timestamp("ends_at", { withTimezone: true, mode: 'string' }).notNull(),
	bufferMinutes: integer("buffer_minutes").notNull(),
	blockedUntil: timestamp("blocked_until", { withTimezone: true, mode: 'string' }).notNull(),
	calendarBlockId: uuid("calendar_block_id"),
	language: text().notNull(),
	templateVersion: text("template_version").notNull(),
	instantConsentId: uuid("instant_consent_id"),
	storagePath: text("storage_path"),
	sha256: text(),
	pdfGeneratedAt: timestamp("pdf_generated_at", { withTimezone: true, mode: 'string' }),
	hostSignDueAt: timestamp("host_sign_due_at", { withTimezone: true, mode: 'string' }).notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	hostSignedAt: timestamp("host_signed_at", { withTimezone: true, mode: 'string' }),
	clientSignedAt: timestamp("client_signed_at", { withTimezone: true, mode: 'string' }),
	paidAt: timestamp("paid_at", { withTimezone: true, mode: 'string' }),
	expiredAt: timestamp("expired_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("contracts_client_user_id_idx").using("btree", table.clientUserId.asc().nullsLast().op("uuid_ops")),
	index("contracts_conversation_id_idx").using("btree", table.conversationId.asc().nullsLast().op("uuid_ops")),
	index("contracts_host_sign_due_idx").using("btree", table.hostSignDueAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(status = 'awaiting_host'::text)`),
	index("contracts_host_user_id_idx").using("btree", table.hostUserId.asc().nullsLast().op("uuid_ops")),
	index("contracts_listing_id_idx").using("btree", table.listingId.asc().nullsLast().op("uuid_ops")),
	index("contracts_open_due_idx").using("btree", table.expiresAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(status = ANY (ARRAY['awaiting_host'::text, 'awaiting_client'::text, 'awaiting_payment'::text]))`),
	index("contracts_pending_pdf_idx").using("btree", table.createdAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(sha256 IS NULL)`),
	foreignKey({
			columns: [table.calendarBlockId],
			foreignColumns: [listingCalendarBlocks.id],
			name: "contracts_calendar_block_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.clientUserId],
			foreignColumns: [accounts.id],
			name: "contracts_client_user_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.conversationId],
			foreignColumns: [conversations.id],
			name: "contracts_conversation_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.hostUserId],
			foreignColumns: [accounts.id],
			name: "contracts_host_user_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.instantConsentId],
			foreignColumns: [instantBookConsents.id],
			name: "contracts_instant_consent_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "contracts_listing_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.quoteId],
			foreignColumns: [quotes.id],
			name: "contracts_quote_id_fkey"
		}).onDelete("restrict"),
	unique("contracts_quote_id_key").on(table.quoteId),
	unique("contracts_calendar_block_id_key").on(table.calendarBlockId),
	pgPolicy("contracts: las dos partes leen el suyo", { as: "permissive", for: "select", to: ["authenticated"], using: sql`((client_user_id = ( SELECT auth.uid() AS uid)) OR (host_user_id = ( SELECT auth.uid() AS uid)))` }),
	check("contracts_buffer_minutes_check", sql`(buffer_minutes >= 0) AND (buffer_minutes <= 480)`),
	check("contracts_check", sql`starts_at < ends_at`),
	check("contracts_check1", sql`blocked_until >= ends_at`),
	check("contracts_check2", sql`host_sign_due_at <= expires_at`),
	check("contracts_check3", sql`((storage_path IS NULL) = (sha256 IS NULL)) AND ((sha256 IS NULL) = (pdf_generated_at IS NULL))`),
	check("contracts_check4", sql`(status = 'paid'::text) = (paid_at IS NOT NULL)`),
	check("contracts_check5", sql`(status = 'expired'::text) = (expired_at IS NOT NULL)`),
	check("contracts_check6", sql`(status <> ALL (ARRAY['awaiting_client'::text, 'awaiting_payment'::text, 'paid'::text])) OR (host_signed_at IS NOT NULL)`),
	check("contracts_check7", sql`(status <> ALL (ARRAY['awaiting_payment'::text, 'paid'::text])) OR (client_signed_at IS NOT NULL)`),
	check("contracts_check8", sql`(host_signed_at IS NULL) OR (sha256 IS NOT NULL)`),
	check("contracts_language_check", sql`language = ANY (ARRAY['es'::text, 'en'::text, 'bilingual'::text])`),
	check("contracts_sha256_check", sql`sha256 ~ '^[0-9a-f]{64}$'::text`),
	check("contracts_status_check", sql`status = ANY (ARRAY['awaiting_host'::text, 'awaiting_client'::text, 'awaiting_payment'::text, 'paid'::text, 'expired'::text])`),
	check("contracts_template_version_check", sql`(char_length(template_version) >= 1) AND (char_length(template_version) <= 64)`),
]);

export const contractSignatures = pgTable("contract_signatures", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	contractId: uuid("contract_id").notNull(),
	party: text().notNull(),
	userId: uuid("user_id").notNull(),
	method: text().notNull(),
	signedName: text("signed_name").notNull(),
	signedAt: timestamp("signed_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	ip: inet(),
	userAgent: text("user_agent"),
	identityVerificationId: uuid("identity_verification_id").notNull(),
	pdfSha256: text("pdf_sha256").notNull(),
	instantConsentId: uuid("instant_consent_id"),
}, (table) => [
	index("contract_signatures_user_id_idx").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.contractId],
			foreignColumns: [contracts.id],
			name: "contract_signatures_contract_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.identityVerificationId],
			foreignColumns: [identityVerifications.id],
			name: "contract_signatures_identity_verification_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.instantConsentId],
			foreignColumns: [instantBookConsents.id],
			name: "contract_signatures_instant_consent_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [accounts.id],
			name: "contract_signatures_user_id_fkey"
		}).onDelete("restrict"),
	unique("contract_signatures_contract_id_party_key").on(table.contractId, table.party),
	check("contract_signatures_check", sql`(method = 'instant_consent'::text) = (instant_consent_id IS NOT NULL)`),
	check("contract_signatures_check1", sql`(method = 'click'::text) OR (party = 'host'::text)`),
	check("contract_signatures_method_check", sql`method = ANY (ARRAY['click'::text, 'instant_consent'::text])`),
	check("contract_signatures_party_check", sql`party = ANY (ARRAY['host'::text, 'client'::text])`),
	check("contract_signatures_pdf_sha256_check", sql`pdf_sha256 ~ '^[0-9a-f]{64}$'::text`),
	check("contract_signatures_signed_name_check", sql`(char_length(signed_name) >= 1) AND (char_length(signed_name) <= 120)`),
	check("contract_signatures_user_agent_check", sql`char_length(user_agent) <= 500`),
]);

export const usersInAuth = auth.table("users", {
	instanceId: uuid("instance_id"),
	id: uuid().notNull(),
	aud: varchar({ length: 255 }),
	role: varchar({ length: 255 }),
	email: varchar({ length: 255 }),
	encryptedPassword: varchar("encrypted_password", { length: 255 }),
	emailConfirmedAt: timestamp("email_confirmed_at", { withTimezone: true, mode: 'string' }),
	invitedAt: timestamp("invited_at", { withTimezone: true, mode: 'string' }),
	confirmationToken: varchar("confirmation_token", { length: 255 }),
	confirmationSentAt: timestamp("confirmation_sent_at", { withTimezone: true, mode: 'string' }),
	recoveryToken: varchar("recovery_token", { length: 255 }),
	recoverySentAt: timestamp("recovery_sent_at", { withTimezone: true, mode: 'string' }),
	emailChangeTokenNew: varchar("email_change_token_new", { length: 255 }),
	emailChange: varchar("email_change", { length: 255 }),
	emailChangeSentAt: timestamp("email_change_sent_at", { withTimezone: true, mode: 'string' }),
	lastSignInAt: timestamp("last_sign_in_at", { withTimezone: true, mode: 'string' }),
	rawAppMetaData: jsonb("raw_app_meta_data"),
	rawUserMetaData: jsonb("raw_user_meta_data"),
	isSuperAdmin: boolean("is_super_admin"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }),
	phone: text().default(sql`NULL`),
	phoneConfirmedAt: timestamp("phone_confirmed_at", { withTimezone: true, mode: 'string' }),
	phoneChange: text("phone_change").default(''),
	phoneChangeToken: varchar("phone_change_token", { length: 255 }).default(''),
	phoneChangeSentAt: timestamp("phone_change_sent_at", { withTimezone: true, mode: 'string' }),
	confirmedAt: timestamp("confirmed_at", { withTimezone: true, mode: 'string' }).generatedAlwaysAs(sql`LEAST(email_confirmed_at, phone_confirmed_at)`),
	emailChangeTokenCurrent: varchar("email_change_token_current", { length: 255 }).default(''),
	emailChangeConfirmStatus: smallint("email_change_confirm_status").default(0),
	bannedUntil: timestamp("banned_until", { withTimezone: true, mode: 'string' }),
	reauthenticationToken: varchar("reauthentication_token", { length: 255 }).default(''),
	reauthenticationSentAt: timestamp("reauthentication_sent_at", { withTimezone: true, mode: 'string' }),
	isSsoUser: boolean("is_sso_user").default(false).notNull(),
	deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'string' }),
	isAnonymous: boolean("is_anonymous").default(false).notNull(),
}, (table) => [
	uniqueIndex("confirmation_token_idx").using("btree", table.confirmationToken.asc().nullsLast().op("text_ops")).where(sql`((confirmation_token)::text !~ '^[0-9 ]*$'::text)`),
	uniqueIndex("email_change_token_current_idx").using("btree", table.emailChangeTokenCurrent.asc().nullsLast().op("text_ops")).where(sql`((email_change_token_current)::text !~ '^[0-9 ]*$'::text)`),
	uniqueIndex("email_change_token_new_idx").using("btree", table.emailChangeTokenNew.asc().nullsLast().op("text_ops")).where(sql`((email_change_token_new)::text !~ '^[0-9 ]*$'::text)`),
	index("idx_users_created_at_desc").using("btree", table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	index("idx_users_email").using("btree", table.email.asc().nullsLast().op("text_ops")),
	index("idx_users_last_sign_in_at_desc").using("btree", table.lastSignInAt.desc().nullsFirst().op("timestamptz_ops")),
	index("idx_users_name").using("btree", sql`((raw_user_meta_data ->> 'name'::text))`).where(sql`((raw_user_meta_data ->> 'name'::text) IS NOT NULL)`),
	uniqueIndex("reauthentication_token_idx").using("btree", table.reauthenticationToken.asc().nullsLast().op("text_ops")).where(sql`((reauthentication_token)::text !~ '^[0-9 ]*$'::text)`),
	uniqueIndex("recovery_token_idx").using("btree", table.recoveryToken.asc().nullsLast().op("text_ops")).where(sql`((recovery_token)::text !~ '^[0-9 ]*$'::text)`),
	uniqueIndex("users_email_partial_key").using("btree", table.email.asc().nullsLast().op("text_ops")).where(sql`(is_sso_user = false)`),
	index("users_instance_id_email_idx").using("btree", sql`instance_id`, sql`lower((email)::text)`),
	index("users_instance_id_idx").using("btree", table.instanceId.asc().nullsLast().op("uuid_ops")),
	index("users_is_anonymous_idx").using("btree", table.isAnonymous.asc().nullsLast().op("bool_ops")),
	check("users_email_change_confirm_status_check", sql`(email_change_confirm_status >= 0) AND (email_change_confirm_status <= 2)`),
]);

export const payments = pgTable("payments", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	contractId: uuid("contract_id").notNull(),
	quoteId: uuid("quote_id").notNull(),
	clientUserId: uuid("client_user_id").notNull(),
	hostUserId: uuid("host_user_id").notNull(),
	amountCents: integer("amount_cents").notNull(),
	priceCents: integer("price_cents").notNull(),
	clientFeeCents: integer("client_fee_cents").notNull(),
	platformFeeCents: integer("platform_fee_cents").notNull(),
	hostNetCents: integer("host_net_cents").notNull(),
	currency: text().default('usd').notNull(),
	transferGroup: text("transfer_group").notNull(),
	status: text().default('pending').notNull(),
	stripeCustomerId: text("stripe_customer_id"),
	stripePaymentIntentId: text("stripe_payment_intent_id"),
	stripeChargeId: text("stripe_charge_id"),
	stripePaymentMethodId: text("stripe_payment_method_id"),
	lastErrorCode: text("last_error_code"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	succeededAt: timestamp("succeeded_at", { withTimezone: true, mode: 'string' }),
	canceledAt: timestamp("canceled_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("payments_client_user_id_idx").using("btree", table.clientUserId.asc().nullsLast().op("uuid_ops")),
	index("payments_host_user_id_idx").using("btree", table.hostUserId.asc().nullsLast().op("uuid_ops")),
	index("payments_open_idx").using("btree", table.contractId.asc().nullsLast().op("uuid_ops")).where(sql`(status = ANY (ARRAY['pending'::text, 'requires_action'::text, 'processing'::text]))`),
	index("payments_quote_id_idx").using("btree", table.quoteId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.clientUserId],
			foreignColumns: [accounts.id],
			name: "payments_client_user_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.contractId],
			foreignColumns: [contracts.id],
			name: "payments_contract_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.hostUserId],
			foreignColumns: [accounts.id],
			name: "payments_host_user_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.quoteId],
			foreignColumns: [quotes.id],
			name: "payments_quote_id_fkey"
		}).onDelete("restrict"),
	unique("payments_contract_id_key").on(table.contractId),
	unique("payments_transfer_group_key").on(table.transferGroup),
	unique("payments_stripe_payment_intent_id_key").on(table.stripePaymentIntentId),
	check("payments_amount_cents_check", sql`amount_cents > 0`),
	check("payments_check", sql`amount_cents = (price_cents + client_fee_cents)`),
	check("payments_check1", sql`host_net_cents = (price_cents - platform_fee_cents)`),
	check("payments_check2", sql`(status = 'succeeded'::text) = (succeeded_at IS NOT NULL)`),
	check("payments_check3", sql`(status = 'canceled'::text) = (canceled_at IS NOT NULL)`),
	check("payments_check4", sql`(status = 'pending'::text) OR (stripe_payment_intent_id IS NOT NULL)`),
	check("payments_client_fee_cents_check", sql`client_fee_cents >= 0`),
	check("payments_currency_check", sql`currency = 'usd'::text`),
	check("payments_host_net_cents_check", sql`host_net_cents >= 0`),
	check("payments_last_error_code_check", sql`char_length(last_error_code) <= 100`),
	check("payments_platform_fee_cents_check", sql`platform_fee_cents >= 0`),
	check("payments_price_cents_check", sql`price_cents > 0`),
	check("payments_status_check", sql`status = ANY (ARRAY['pending'::text, 'requires_action'::text, 'processing'::text, 'succeeded'::text, 'canceled'::text])`),
	check("payments_stripe_charge_id_check", sql`char_length(stripe_charge_id) <= 100`),
	check("payments_stripe_customer_id_check", sql`char_length(stripe_customer_id) <= 100`),
	check("payments_stripe_payment_intent_id_check", sql`char_length(stripe_payment_intent_id) <= 100`),
	check("payments_stripe_payment_method_id_check", sql`char_length(stripe_payment_method_id) <= 100`),
	check("payments_transfer_group_check", sql`char_length(transfer_group) <= 100`),
]);

export const accounts = pgTable("accounts", {
	id: uuid().primaryKey().notNull(),
	preferredLocale: text("preferred_locale").default('es').notNull(),
	stripeCustomerId: text("stripe_customer_id"),
	referredByHostId: uuid("referred_by_host_id"),
	anonymizedAt: timestamp("anonymized_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	activeMode: text("active_mode").default('client').notNull(),
	identityVerifiedAt: timestamp("identity_verified_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("accounts_referred_by_host_id_idx").using("btree", table.referredByHostId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.id],
			foreignColumns: [usersInAuth.id],
			name: "accounts_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.referredByHostId],
			foreignColumns: [table.id],
			name: "accounts_referred_by_host_id_fkey"
		}).onDelete("restrict"),
	unique("accounts_stripe_customer_id_key").on(table.stripeCustomerId),
	pgPolicy("accounts: cada usuario actualiza la suya", { as: "permissive", for: "update", to: ["authenticated"], using: sql`(id = ( SELECT auth.uid() AS uid))`, withCheck: sql`(id = ( SELECT auth.uid() AS uid))`  }),
	pgPolicy("accounts: cada usuario lee la suya", { as: "permissive", for: "select", to: ["authenticated"] }),
	check("accounts_active_mode_check", sql`active_mode = ANY (ARRAY['client'::text, 'host'::text])`),
	check("accounts_preferred_locale_check", sql`preferred_locale = ANY (ARRAY['es'::text, 'en'::text])`),
]);

export const feeSettings = pgTable("fee_settings", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "fee_settings_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	providerBps: integer("provider_bps").notNull(),
	clientBps: integer("client_bps").notNull(),
	founderBps: integer("founder_bps").notNull(),
	referralBps: integer("referral_bps").notNull(),
	effectiveFrom: timestamp("effective_from", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("fee_settings_created_by_idx").using("btree", table.createdBy.asc().nullsLast().op("uuid_ops")),
	index("fee_settings_effective_from_idx").using("btree", table.effectiveFrom.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [accounts.id],
			name: "fee_settings_created_by_fkey"
		}).onDelete("restrict"),
	check("fee_settings_client_bps_check", sql`(client_bps >= 0) AND (client_bps <= 10000)`),
	check("fee_settings_founder_bps_check", sql`(founder_bps >= 0) AND (founder_bps <= 10000)`),
	check("fee_settings_provider_bps_check", sql`(provider_bps >= 0) AND (provider_bps <= 10000)`),
	check("fee_settings_referral_bps_check", sql`(referral_bps >= 0) AND (referral_bps <= 10000)`),
]);

export const panelUsers = pgTable("panel_users", {
	userId: uuid("user_id").primaryKey().notNull(),
	role: text().notNull(),
	active: boolean().default(true).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [accounts.id],
			name: "panel_users_user_id_fkey"
		}).onDelete("restrict"),
	check("panel_users_role_check", sql`role = ANY (ARRAY['admin'::text, 'soporte'::text, 'finanzas'::text])`),
]);

export const auditLog = pgTable("audit_log", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "audit_log_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	actorUserId: uuid("actor_user_id").notNull(),
	actorRole: text("actor_role").notNull(),
	action: text().notNull(),
	entityType: text("entity_type").notNull(),
	entityId: text("entity_id"),
	reason: text().notNull(),
	data: jsonb().default({}).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("audit_log_actor_user_id_idx").using("btree", table.actorUserId.asc().nullsLast().op("uuid_ops")),
	index("audit_log_entity_idx").using("btree", table.entityType.asc().nullsLast().op("text_ops"), table.entityId.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.actorUserId],
			foreignColumns: [accounts.id],
			name: "audit_log_actor_user_id_fkey"
		}).onDelete("restrict"),
	check("audit_log_actor_role_check", sql`actor_role = ANY (ARRAY['admin'::text, 'soporte'::text, 'finanzas'::text, 'system'::text])`),
	check("audit_log_reason_check", sql`length(TRIM(BOTH FROM reason)) > 0`),
]);

export const stripeEvents = pgTable("stripe_events", {
	id: text().primaryKey().notNull(),
	type: text().notNull(),
	source: text().notNull(),
	stripeAccountId: text("stripe_account_id"),
	payload: jsonb().notNull(),
	receivedAt: timestamp("received_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	processedAt: timestamp("processed_at", { withTimezone: true, mode: 'string' }),
	outcome: text(),
	attempts: integer().default(0).notNull(),
	error: text(),
}, (table) => [
	index("stripe_events_pending_idx").using("btree", table.receivedAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(processed_at IS NULL)`),
	index("stripe_events_type_idx").using("btree", table.type.asc().nullsLast().op("text_ops")),
	check("stripe_events_attempts_check", sql`attempts >= 0`),
	check("stripe_events_check", sql`(processed_at IS NULL) = (outcome IS NULL)`),
	check("stripe_events_outcome_check", sql`outcome = ANY (ARRAY['processed'::text, 'ignored'::text])`),
	check("stripe_events_source_check", sql`source = ANY (ARRAY['platform'::text, 'connect'::text, 'v2'::text])`),
]);

export const hostStripeAccounts = pgTable("host_stripe_accounts", {
	userId: uuid("user_id").primaryKey().notNull(),
	stripeAccountId: text("stripe_account_id").notNull(),
	transfersStatus: text("transfers_status").default('pending').notNull(),
	requirementsStatus: text("requirements_status"),
	stripeSyncedAt: timestamp("stripe_synced_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [accounts.id],
			name: "host_stripe_accounts_user_id_fkey"
		}).onDelete("restrict"),
	unique("host_stripe_accounts_stripe_account_id_key").on(table.stripeAccountId),
	pgPolicy("host_stripe_accounts: el Host lee la suya", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(user_id = ( SELECT auth.uid() AS uid))` }),
	check("host_stripe_accounts_requirements_status_check", sql`requirements_status = ANY (ARRAY['currently_due'::text, 'eventually_due'::text, 'past_due'::text])`),
	check("host_stripe_accounts_transfers_status_check", sql`transfers_status = ANY (ARRAY['active'::text, 'pending'::text, 'rejected'::text, 'restricted'::text, 'unsupported'::text])`),
]);

export const jobRuns = pgTable("job_runs", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "job_runs_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	job: text().notNull(),
	startedAt: timestamp("started_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	finishedAt: timestamp("finished_at", { withTimezone: true, mode: 'string' }),
	processed: integer(),
	error: text(),
}, (table) => [
	index("job_runs_job_started_at_idx").using("btree", table.job.asc().nullsLast().op("text_ops"), table.startedAt.desc().nullsFirst().op("text_ops")),
	index("job_runs_running_idx").using("btree", table.startedAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(finished_at IS NULL)`),
	check("job_runs_check", sql`(finished_at IS NOT NULL) OR ((processed IS NULL) AND (error IS NULL))`),
	check("job_runs_processed_check", sql`processed >= 0`),
]);

export const profiles = pgTable("profiles", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	segment: text().notNull(),
	displayName: text("display_name"),
	bio: text(),
	hostFeeBps: integer("host_fee_bps"),
	founderNumber: integer("founder_number"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	referralCode: text("referral_code"),
}, (table) => [
	index("profiles_user_id_idx").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [accounts.id],
			name: "profiles_user_id_fkey"
		}).onDelete("restrict"),
	unique("profiles_user_id_segment_key").on(table.userId, table.segment),
	unique("profiles_founder_number_key").on(table.founderNumber),
	unique("profiles_referral_code_key").on(table.referralCode),
	pgPolicy("profiles: cada usuario actualiza los suyos", { as: "permissive", for: "update", to: ["authenticated"], using: sql`(user_id = ( SELECT auth.uid() AS uid))`, withCheck: sql`(user_id = ( SELECT auth.uid() AS uid))`  }),
	pgPolicy("profiles: cada usuario lee los suyos", { as: "permissive", for: "select", to: ["authenticated"] }),
	check("profiles_check", sql`(segment = 'host'::text) OR ((host_fee_bps IS NULL) AND (founder_number IS NULL))`),
	check("profiles_founder_number_check", sql`founder_number > 0`),
	check("profiles_host_fee_bps_check", sql`(host_fee_bps >= 0) AND (host_fee_bps <= 10000)`),
	check("profiles_referral_code_check", sql`referral_code ~ '^[a-z0-9]{8,16}$'::text`),
	check("profiles_referral_code_host_only", sql`(segment = 'host'::text) = (referral_code IS NOT NULL)`),
	check("profiles_segment_check", sql`segment = ANY (ARRAY['client'::text, 'host'::text])`),
]);

export const emailOutbox = pgTable("email_outbox", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	template: text().notNull(),
	toUserId: uuid("to_user_id").notNull(),
	props: jsonb().default({}).notNull(),
	dedupeKey: text("dedupe_key"),
	status: text().default('pending').notNull(),
	attempts: integer().default(0).notNull(),
	nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	leaseUntil: timestamp("lease_until", { withTimezone: true, mode: 'string' }),
	lastError: text("last_error"),
	skipReason: text("skip_reason"),
	resendId: text("resend_id"),
	sentAt: timestamp("sent_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("email_outbox_pending_idx").using("btree", table.nextAttemptAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(status = 'pending'::text)`),
	index("email_outbox_to_user_id_idx").using("btree", table.toUserId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.toUserId],
			foreignColumns: [accounts.id],
			name: "email_outbox_to_user_id_fkey"
		}).onDelete("restrict"),
	unique("email_outbox_dedupe_key_key").on(table.dedupeKey),
	check("email_outbox_attempts_check", sql`attempts >= 0`),
	check("email_outbox_check", sql`(status = 'sent'::text) = (sent_at IS NOT NULL)`),
	check("email_outbox_check1", sql`(status = 'skipped'::text) = (skip_reason IS NOT NULL)`),
	check("email_outbox_status_check", sql`status = ANY (ARRAY['pending'::text, 'sent'::text, 'skipped'::text, 'failed'::text])`),
]);

export const legalAcceptances = pgTable("legal_acceptances", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "legal_acceptances_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	userId: uuid("user_id").notNull(),
	document: text().notNull(),
	version: text().notNull(),
	acceptedAt: timestamp("accepted_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	ip: inet(),
	userAgent: text("user_agent"),
}, (table) => [
	index("legal_acceptances_user_id_idx").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [accounts.id],
			name: "legal_acceptances_user_id_fkey"
		}).onDelete("restrict"),
	unique("legal_acceptances_user_id_document_version_key").on(table.userId, table.document, table.version),
	check("legal_acceptances_document_check", sql`document = ANY (ARRAY['terms'::text, 'privacy'::text, 'adult'::text])`),
	check("legal_acceptances_user_agent_check", sql`length(user_agent) <= 512`),
	check("legal_acceptances_version_check", sql`(length(version) >= 1) AND (length(version) <= 40)`),
]);

export const identityVerifications = pgTable("identity_verifications", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	stripeSessionId: text("stripe_session_id"),
	status: text().default('created').notNull(),
	lastErrorCode: text("last_error_code"),
	verifiedAt: timestamp("verified_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("identity_verifications_user_id_idx").using("btree", table.userId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [accounts.id],
			name: "identity_verifications_user_id_fkey"
		}).onDelete("restrict"),
	unique("identity_verifications_stripe_session_id_key").on(table.stripeSessionId),
	check("identity_verifications_check", sql`(status = 'verified'::text) = (verified_at IS NOT NULL)`),
	check("identity_verifications_status_check", sql`status = ANY (ARRAY['created'::text, 'requires_input'::text, 'processing'::text, 'verified'::text, 'canceled'::text])`),
]);

export const notifications = pgTable("notifications", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	kind: text().notNull(),
	params: jsonb().default({}).notNull(),
	link: text(),
	readAt: timestamp("read_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("notifications_unread_idx").using("btree", table.userId.asc().nullsLast().op("uuid_ops")).where(sql`(read_at IS NULL)`),
	index("notifications_user_created_idx").using("btree", table.userId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [accounts.id],
			name: "notifications_user_id_fkey"
		}).onDelete("restrict"),
	check("notifications_kind_check", sql`(length(kind) >= 1) AND (length(kind) <= 60)`),
	check("notifications_link_check", sql`(link ~~ '/%'::text) AND (length(link) <= 300)`),
]);

export const listingFeatures = pgTable("listing_features", {
	key: text().primaryKey().notNull(),
	featureGroup: text("feature_group").notNull(),
	appliesTo: text("applies_to").default('both').notNull(),
	nameEs: text("name_es").notNull(),
	nameEn: text("name_en").notNull(),
	sortOrder: integer("sort_order").default(0).notNull(),
	active: boolean().default(true).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("listing_features_group_idx").using("btree", table.featureGroup.asc().nullsLast().op("int4_ops"), table.sortOrder.asc().nullsLast().op("int4_ops")),
	pgPolicy("listing_features: lectura pública", { as: "permissive", for: "select", to: ["anon", "authenticated"], using: sql`true` }),
	check("listing_features_applies_to_check", sql`applies_to = ANY (ARRAY['location'::text, 'service'::text, 'both'::text])`),
	check("listing_features_feature_group_check", sql`feature_group = ANY (ARRAY['amenity'::text, 'equipment'::text])`),
	check("listing_features_key_check", sql`(key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (length(key) <= 40)`),
	check("listing_features_name_en_check", sql`(length(TRIM(BOTH FROM name_en)) >= 1) AND (length(TRIM(BOTH FROM name_en)) <= 60)`),
	check("listing_features_name_es_check", sql`(length(TRIM(BOTH FROM name_es)) >= 1) AND (length(TRIM(BOTH FROM name_es)) <= 60)`),
	check("listing_features_sort_order_check", sql`(sort_order >= 0) AND (sort_order <= 9999)`),
]);

export const listings = pgTable("listings", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	hostUserId: uuid("host_user_id").notNull(),
	kind: text().notNull(),
	typeKey: text("type_key").notNull(),
	status: text().default('draft').notNull(),
	primaryLocale: text("primary_locale").notNull(),
	titleEs: text("title_es"),
	titleEn: text("title_en"),
	descriptionEs: text("description_es"),
	descriptionEn: text("description_en"),
	rulesEs: text("rules_es"),
	rulesEn: text("rules_en"),
	extrasEs: text("extras_es"),
	extrasEn: text("extras_en"),
	parkingEs: text("parking_es"),
	parkingEn: text("parking_en"),
	loadingAccessEs: text("loading_access_es"),
	loadingAccessEn: text("loading_access_en"),
	hourlyPriceCents: integer("hourly_price_cents"),
	minHours: integer("min_hours"),
	dailyPriceCents: integer("daily_price_cents"),
	overtimeHourlyCents: integer("overtime_hourly_cents"),
	cleaningFeeCents: integer("cleaning_fee_cents"),
	capacity: integer(),
	instantBook: boolean("instant_book").default(false).notNull(),
	hasFilmingPermits: boolean("has_filming_permits").default(false).notNull(),
	requiresCoi: boolean("requires_coi").default(false).notNull(),
	zoneKey: text("zone_key"),
	approxLat: doublePrecision("approx_lat"),
	approxLng: doublePrecision("approx_lng"),
	coversAllMiami: boolean("covers_all_miami").default(false).notNull(),
	ownershipDeclaredAt: timestamp("ownership_declared_at", { withTimezone: true, mode: 'string' }),
	submittedAt: timestamp("submitted_at", { withTimezone: true, mode: 'string' }),
	publishedAt: timestamp("published_at", { withTimezone: true, mode: 'string' }),
	rejectionReason: text("rejection_reason"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	bufferMinutes: integer("buffer_minutes").default(0).notNull(),
	panelPausedAt: timestamp("panel_paused_at", { withTimezone: true, mode: 'string' }),
	panelPauseReason: text("panel_pause_reason"),
}, (table) => [
	index("listings_host_user_id_idx").using("btree", table.hostUserId.asc().nullsLast().op("uuid_ops")),
	index("listings_status_kind_idx").using("btree", table.status.asc().nullsLast().op("text_ops"), table.kind.asc().nullsLast().op("text_ops")),
	index("listings_type_key_idx").using("btree", table.typeKey.asc().nullsLast().op("text_ops")),
	index("listings_zone_key_idx").using("btree", table.zoneKey.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.hostUserId],
			foreignColumns: [accounts.id],
			name: "listings_host_user_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.typeKey],
			foreignColumns: [listingTypes.key],
			name: "listings_type_key_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.zoneKey],
			foreignColumns: [listingZones.key],
			name: "listings_zone_key_fkey"
		}).onDelete("restrict"),
	pgPolicy("listings: el Host lee las suyas", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(host_user_id = ( SELECT auth.uid() AS uid))` }),
	pgPolicy("listings: lectura pública de publicadas", { as: "permissive", for: "select", to: ["anon", "authenticated"] }),
	check("listings_approx_lat_check", sql`(approx_lat >= ('-90'::integer)::double precision) AND (approx_lat <= (90)::double precision)`),
	check("listings_approx_lng_check", sql`(approx_lng >= ('-180'::integer)::double precision) AND (approx_lng <= (180)::double precision)`),
	check("listings_buffer_minutes_check", sql`((buffer_minutes >= 0) AND (buffer_minutes <= 480)) AND ((buffer_minutes % 30) = 0)`),
	check("listings_capacity_check", sql`(capacity >= 1) AND (capacity <= 5000)`),
	check("listings_check", sql`((primary_locale = 'es'::text) AND (title_es IS NOT NULL)) OR ((primary_locale = 'en'::text) AND (title_en IS NOT NULL))`),
	check("listings_check1", sql`(approx_lat IS NULL) = (approx_lng IS NULL)`),
	check("listings_check2", sql`(kind = 'location'::text) OR ((zone_key IS NULL) AND (approx_lat IS NULL) AND (capacity IS NULL) AND (cleaning_fee_cents IS NULL))`),
	check("listings_check3", sql`(kind = 'service'::text) OR (covers_all_miami = false)`),
	check("listings_cleaning_fee_cents_check", sql`cleaning_fee_cents >= 0`),
	check("listings_daily_price_cents_check", sql`daily_price_cents > 0`),
	check("listings_description_en_check", sql`length(description_en) <= 4000`),
	check("listings_description_es_check", sql`length(description_es) <= 4000`),
	check("listings_extras_en_check", sql`length(extras_en) <= 500`),
	check("listings_extras_es_check", sql`length(extras_es) <= 500`),
	check("listings_hourly_price_cents_check", sql`hourly_price_cents > 0`),
	check("listings_kind_check", sql`kind = ANY (ARRAY['location'::text, 'service'::text])`),
	check("listings_loading_access_en_check", sql`length(loading_access_en) <= 200`),
	check("listings_loading_access_es_check", sql`length(loading_access_es) <= 200`),
	check("listings_min_hours_check", sql`(min_hours >= 1) AND (min_hours <= 24)`),
	check("listings_overtime_hourly_cents_check", sql`overtime_hourly_cents > 0`),
	check("listings_panel_pause_check", sql`(panel_paused_at IS NULL) = (panel_pause_reason IS NULL)`),
	check("listings_panel_pause_reason_check", sql`(panel_pause_reason IS NULL) OR ((length(TRIM(BOTH FROM panel_pause_reason)) >= 1) AND (length(TRIM(BOTH FROM panel_pause_reason)) <= 1000))`),
	check("listings_panel_pause_status_check", sql`(panel_paused_at IS NULL) OR (status = 'paused'::text)`),
	check("listings_parking_en_check", sql`length(parking_en) <= 200`),
	check("listings_parking_es_check", sql`length(parking_es) <= 200`),
	check("listings_primary_locale_check", sql`primary_locale = ANY (ARRAY['es'::text, 'en'::text])`),
	check("listings_rules_en_check", sql`length(rules_en) <= 2000`),
	check("listings_rules_es_check", sql`length(rules_es) <= 2000`),
	check("listings_status_check", sql`status = ANY (ARRAY['draft'::text, 'in_review'::text, 'published'::text, 'paused'::text, 'rejected'::text])`),
	check("listings_title_en_check", sql`length(title_en) <= 80`),
	check("listings_title_es_check", sql`length(title_es) <= 80`),
]);

export const listingZones = pgTable("listing_zones", {
	key: text().primaryKey().notNull(),
	nameEs: text("name_es").notNull(),
	nameEn: text("name_en").notNull(),
	sortOrder: integer("sort_order").default(0).notNull(),
	active: boolean().default(true).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	pgPolicy("listing_zones: lectura pública", { as: "permissive", for: "select", to: ["anon", "authenticated"], using: sql`true` }),
	check("listing_zones_key_check", sql`(key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (length(key) <= 40)`),
	check("listing_zones_name_en_check", sql`(length(TRIM(BOTH FROM name_en)) >= 1) AND (length(TRIM(BOTH FROM name_en)) <= 60)`),
	check("listing_zones_name_es_check", sql`(length(TRIM(BOTH FROM name_es)) >= 1) AND (length(TRIM(BOTH FROM name_es)) <= 60)`),
	check("listing_zones_sort_order_check", sql`(sort_order >= 0) AND (sort_order <= 9999)`),
]);

export const listingTypes = pgTable("listing_types", {
	key: text().primaryKey().notNull(),
	kind: text().notNull(),
	nameEs: text("name_es").notNull(),
	nameEn: text("name_en").notNull(),
	sortOrder: integer("sort_order").default(0).notNull(),
	active: boolean().default(true).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	slugEs: text("slug_es").notNull(),
	slugEn: text("slug_en").notNull(),
	pageTitleEs: text("page_title_es"),
	pageTitleEn: text("page_title_en"),
	pageIntroEs: text("page_intro_es"),
	pageIntroEn: text("page_intro_en"),
}, (table) => [
	index("listing_types_kind_idx").using("btree", table.kind.asc().nullsLast().op("text_ops"), table.sortOrder.asc().nullsLast().op("int4_ops")),
	unique("listing_types_slug_es_key").on(table.slugEs),
	unique("listing_types_slug_en_key").on(table.slugEn),
	pgPolicy("listing_types: lectura pública", { as: "permissive", for: "select", to: ["anon", "authenticated"], using: sql`true` }),
	check("listing_types_key_check", sql`(key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (length(key) <= 40)`),
	check("listing_types_kind_check", sql`kind = ANY (ARRAY['location'::text, 'service'::text])`),
	check("listing_types_name_en_check", sql`(length(TRIM(BOTH FROM name_en)) >= 1) AND (length(TRIM(BOTH FROM name_en)) <= 60)`),
	check("listing_types_name_es_check", sql`(length(TRIM(BOTH FROM name_es)) >= 1) AND (length(TRIM(BOTH FROM name_es)) <= 60)`),
	check("listing_types_page_intro_en_check", sql`(length(TRIM(BOTH FROM page_intro_en)) >= 1) AND (length(TRIM(BOTH FROM page_intro_en)) <= 400)`),
	check("listing_types_page_intro_es_check", sql`(length(TRIM(BOTH FROM page_intro_es)) >= 1) AND (length(TRIM(BOTH FROM page_intro_es)) <= 400)`),
	check("listing_types_page_title_en_check", sql`(length(TRIM(BOTH FROM page_title_en)) >= 1) AND (length(TRIM(BOTH FROM page_title_en)) <= 80)`),
	check("listing_types_page_title_es_check", sql`(length(TRIM(BOTH FROM page_title_es)) >= 1) AND (length(TRIM(BOTH FROM page_title_es)) <= 80)`),
	check("listing_types_slug_en_check", sql`(slug_en ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (length(slug_en) <= 60)`),
	check("listing_types_slug_es_check", sql`(slug_es ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (length(slug_es) <= 60)`),
	check("listing_types_sort_order_check", sql`(sort_order >= 0) AND (sort_order <= 9999)`),
]);

export const listingRevisions = pgTable("listing_revisions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	listingId: uuid("listing_id").notNull(),
	status: text().default('draft').notNull(),
	primaryLocale: text("primary_locale").notNull(),
	titleEs: text("title_es"),
	titleEn: text("title_en"),
	descriptionEs: text("description_es"),
	descriptionEn: text("description_en"),
	zoneKey: text("zone_key"),
	address: text(),
	lat: doublePrecision(),
	lng: doublePrecision(),
	approxLat: doublePrecision("approx_lat"),
	approxLng: doublePrecision("approx_lng"),
	coversAllMiami: boolean("covers_all_miami").default(false).notNull(),
	serviceZones: text("service_zones").array().default(sql`'{}'`).notNull(),
	rejectionReason: text("rejection_reason"),
	submittedAt: timestamp("submitted_at", { withTimezone: true, mode: 'string' }),
	decidedAt: timestamp("decided_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("listing_revisions_listing_id_idx").using("btree", table.listingId.asc().nullsLast().op("uuid_ops")),
	uniqueIndex("listing_revisions_open_idx").using("btree", table.listingId.asc().nullsLast().op("uuid_ops")).where(sql`(status = ANY (ARRAY['draft'::text, 'in_review'::text]))`),
	index("listing_revisions_status_idx").using("btree", table.status.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "listing_revisions_listing_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.zoneKey],
			foreignColumns: [listingZones.key],
			name: "listing_revisions_zone_key_fkey"
		}).onDelete("restrict"),
	pgPolicy("listing_revisions: solo su Host", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(EXISTS ( SELECT 1
   FROM listings l
  WHERE ((l.id = listing_revisions.listing_id) AND (l.host_user_id = ( SELECT auth.uid() AS uid)))))` }),
	check("listing_revisions_address_check", sql`(address IS NULL) OR ((length(TRIM(BOTH FROM address)) >= 5) AND (length(TRIM(BOTH FROM address)) <= 300))`),
	check("listing_revisions_approx_lat_check", sql`(approx_lat >= ('-90'::integer)::double precision) AND (approx_lat <= (90)::double precision)`),
	check("listing_revisions_approx_lng_check", sql`(approx_lng >= ('-180'::integer)::double precision) AND (approx_lng <= (180)::double precision)`),
	check("listing_revisions_check", sql`((primary_locale = 'es'::text) AND (title_es IS NOT NULL)) OR ((primary_locale = 'en'::text) AND (title_en IS NOT NULL))`),
	check("listing_revisions_check1", sql`(lat IS NULL) = (lng IS NULL)`),
	check("listing_revisions_check2", sql`(approx_lat IS NULL) = (approx_lng IS NULL)`),
	check("listing_revisions_description_en_check", sql`length(description_en) <= 4000`),
	check("listing_revisions_description_es_check", sql`length(description_es) <= 4000`),
	check("listing_revisions_lat_check", sql`(lat >= ('-90'::integer)::double precision) AND (lat <= (90)::double precision)`),
	check("listing_revisions_lng_check", sql`(lng >= ('-180'::integer)::double precision) AND (lng <= (180)::double precision)`),
	check("listing_revisions_primary_locale_check", sql`primary_locale = ANY (ARRAY['es'::text, 'en'::text])`),
	check("listing_revisions_status_check", sql`status = ANY (ARRAY['draft'::text, 'in_review'::text, 'approved'::text, 'discarded'::text])`),
	check("listing_revisions_title_en_check", sql`length(title_en) <= 80`),
	check("listing_revisions_title_es_check", sql`length(title_es) <= 80`),
]);

export const listingPhotos = pgTable("listing_photos", {
	id: uuid().primaryKey().notNull(),
	listingId: uuid("listing_id").notNull(),
	position: integer().notNull(),
	width: integer().notNull(),
	height: integer().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	approved: boolean().default(true).notNull(),
}, (table) => [
	index("listing_photos_listing_id_idx").using("btree", table.listingId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "listing_photos_listing_id_fkey"
		}).onDelete("restrict"),
	unique("listing_photos_position_key").on(table.listingId, table.position),
	pgPolicy("listing_photos: aprobadas de publicadas", { as: "permissive", for: "select", to: ["anon", "authenticated"], using: sql`(approved AND (EXISTS ( SELECT 1
   FROM listings l
  WHERE ((l.id = listing_photos.listing_id) AND (l.status = 'published'::text)))))` }),
	pgPolicy("listing_photos: su Host ve todas", { as: "permissive", for: "select", to: ["authenticated"] }),
	check("listing_photos_height_check", sql`height > 0`),
	check("listing_photos_position_check", sql`("position" >= 0) AND ("position" <= 99)`),
	check("listing_photos_width_check", sql`width > 0`),
]);

export const listingLocations = pgTable("listing_locations", {
	listingId: uuid("listing_id").primaryKey().notNull(),
	address: text().notNull(),
	lat: doublePrecision().notNull(),
	lng: doublePrecision().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "listing_locations_listing_id_fkey"
		}).onDelete("restrict"),
	pgPolicy("listing_locations: solo su Host", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(EXISTS ( SELECT 1
   FROM listings l
  WHERE ((l.id = listing_locations.listing_id) AND (l.host_user_id = ( SELECT auth.uid() AS uid)))))` }),
	check("listing_locations_address_check", sql`(length(TRIM(BOTH FROM address)) >= 5) AND (length(TRIM(BOTH FROM address)) <= 300)`),
	check("listing_locations_lat_check", sql`(lat >= ('-90'::integer)::double precision) AND (lat <= (90)::double precision)`),
	check("listing_locations_lng_check", sql`(lng >= ('-180'::integer)::double precision) AND (lng <= (180)::double precision)`),
]);

export const listingWeeklyHours = pgTable("listing_weekly_hours", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	listingId: uuid("listing_id").notNull(),
	weekday: smallint().notNull(),
	startMinute: integer("start_minute").notNull(),
	durationMinutes: integer("duration_minutes").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("listing_weekly_hours_listing_id_idx").using("btree", table.listingId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "listing_weekly_hours_listing_id_fkey"
		}).onDelete("restrict"),
	pgPolicy("listing_weekly_hours: de publicadas o propias", { as: "permissive", for: "select", to: ["anon", "authenticated"], using: sql`(EXISTS ( SELECT 1
   FROM listings l
  WHERE ((l.id = listing_weekly_hours.listing_id) AND ((l.status = 'published'::text) OR (l.host_user_id = ( SELECT auth.uid() AS uid))))))` }),
	check("listing_weekly_hours_duration_minutes_check", sql`((duration_minutes >= 30) AND (duration_minutes <= 1440)) AND ((duration_minutes % 30) = 0)`),
	check("listing_weekly_hours_start_minute_check", sql`((start_minute >= 0) AND (start_minute <= 1410)) AND ((start_minute % 30) = 0)`),
	check("listing_weekly_hours_weekday_check", sql`(weekday >= 1) AND (weekday <= 7)`),
]);

export const listingReports = pgTable("listing_reports", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	listingId: uuid("listing_id").notNull(),
	reporterUserId: uuid("reporter_user_id").notNull(),
	description: text().notNull(),
	status: text().default('open').notNull(),
	resolutionReason: text("resolution_reason"),
	resolvedBy: uuid("resolved_by"),
	resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("listing_reports_listing_id_idx").using("btree", table.listingId.asc().nullsLast().op("uuid_ops")),
	uniqueIndex("listing_reports_open_idx").using("btree", table.listingId.asc().nullsLast().op("uuid_ops"), table.reporterUserId.asc().nullsLast().op("uuid_ops")).where(sql`(status = 'open'::text)`),
	index("listing_reports_reporter_user_id_idx").using("btree", table.reporterUserId.asc().nullsLast().op("uuid_ops")),
	index("listing_reports_status_idx").using("btree", table.status.asc().nullsLast().op("text_ops"), table.createdAt.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "listing_reports_listing_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.reporterUserId],
			foreignColumns: [accounts.id],
			name: "listing_reports_reporter_user_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.resolvedBy],
			foreignColumns: [accounts.id],
			name: "listing_reports_resolved_by_fkey"
		}).onDelete("restrict"),
	pgPolicy("listing_reports: quien reporta lee los suyos", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(reporter_user_id = ( SELECT auth.uid() AS uid))` }),
	check("listing_reports_check", sql`(status = 'open'::text) = (resolved_at IS NULL)`),
	check("listing_reports_check1", sql`(status = 'open'::text) = (resolution_reason IS NULL)`),
	check("listing_reports_check2", sql`(status = 'open'::text) = (resolved_by IS NULL)`),
	check("listing_reports_description_check", sql`(length(TRIM(BOTH FROM description)) >= 10) AND (length(TRIM(BOTH FROM description)) <= 1000)`),
	check("listing_reports_resolution_reason_check", sql`(resolution_reason IS NULL) OR ((length(TRIM(BOTH FROM resolution_reason)) >= 1) AND (length(TRIM(BOTH FROM resolution_reason)) <= 1000))`),
	check("listing_reports_status_check", sql`status = ANY (ARRAY['open'::text, 'dismissed'::text, 'paused'::text])`),
]);

export const listingCalendarBlocks = pgTable("listing_calendar_blocks", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	listingId: uuid("listing_id").notNull(),
	kind: text().notNull(),
	startsAt: timestamp("starts_at", { withTimezone: true, mode: 'string' }).notNull(),
	endsAt: timestamp("ends_at", { withTimezone: true, mode: 'string' }).notNull(),
	blockedUntil: timestamp("blocked_until", { withTimezone: true, mode: 'string' }).notNull(),
	// TODO: failed to parse database type 'tstzrange'
	blocked: text("blocked").generatedAlwaysAs(sql`tstzrange(starts_at, blocked_until, '[)'::text)`),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("listing_calendar_blocks_blocked_idx").using("gist", table.blocked.asc().nullsLast().op("range_ops")),
	index("listing_calendar_blocks_listing_id_idx").using("btree", table.listingId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "listing_calendar_blocks_listing_id_fkey"
		}).onDelete("restrict"),
	pgPolicy("listing_calendar_blocks: solo su Host", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(EXISTS ( SELECT 1
   FROM listings l
  WHERE ((l.id = listing_calendar_blocks.listing_id) AND (l.host_user_id = ( SELECT auth.uid() AS uid)))))` }),
	check("listing_calendar_blocks_check", sql`starts_at < ends_at`),
	check("listing_calendar_blocks_check1", sql`blocked_until >= ends_at`),
	check("listing_calendar_blocks_check2", sql`(kind = 'booking'::text) OR (blocked_until = ends_at)`),
	check("listing_calendar_blocks_kind_check", sql`kind = ANY (ARRAY['manual'::text, 'booking'::text])`),
]);

export const listingRankings = pgTable("listing_rankings", {
	listingId: uuid("listing_id").primaryKey().notNull(),
	score: numeric({ precision: 8, scale:  2 }).notNull(),
	components: jsonb().notNull(),
	computedAt: timestamp("computed_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("listing_rankings_computed_at_idx").using("btree", table.computedAt.asc().nullsLast().op("timestamptz_ops")),
	index("listing_rankings_score_idx").using("btree", table.score.desc().nullsFirst().op("numeric_ops")),
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "listing_rankings_listing_id_fkey"
		}).onDelete("cascade"),
]);

export const productionTypes = pgTable("production_types", {
	key: text().primaryKey().notNull(),
	nameEs: text("name_es").notNull(),
	nameEn: text("name_en").notNull(),
	sortOrder: integer("sort_order").default(0).notNull(),
	active: boolean().default(true).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	pgPolicy("production_types: lectura pública", { as: "permissive", for: "select", to: ["anon", "authenticated"], using: sql`true` }),
	check("production_types_key_check", sql`(key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (length(key) <= 40)`),
	check("production_types_name_en_check", sql`(length(TRIM(BOTH FROM name_en)) >= 1) AND (length(TRIM(BOTH FROM name_en)) <= 60)`),
	check("production_types_name_es_check", sql`(length(TRIM(BOTH FROM name_es)) >= 1) AND (length(TRIM(BOTH FROM name_es)) <= 60)`),
	check("production_types_sort_order_check", sql`(sort_order >= 0) AND (sort_order <= 9999)`),
]);

export const bookingRequests = pgTable("booking_requests", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	conversationId: uuid("conversation_id").notNull(),
	listingId: uuid("listing_id").notNull(),
	clientUserId: uuid("client_user_id").notNull(),
	hostUserId: uuid("host_user_id").notNull(),
	startsAt: timestamp("starts_at", { withTimezone: true, mode: 'string' }).notNull(),
	endsAt: timestamp("ends_at", { withTimezone: true, mode: 'string' }).notNull(),
	people: integer().notNull(),
	productionTypeKey: text("production_type_key").notNull(),
	status: text().default('open').notNull(),
	responseDueAt: timestamp("response_due_at", { withTimezone: true, mode: 'string' }).notNull(),
	respondedAt: timestamp("responded_at", { withTimezone: true, mode: 'string' }),
	expiredReason: text("expired_reason"),
	closedAt: timestamp("closed_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("booking_requests_client_user_id_idx").using("btree", table.clientUserId.asc().nullsLast().op("uuid_ops"), table.createdAt.desc().nullsFirst().op("uuid_ops")),
	index("booking_requests_conversation_id_idx").using("btree", table.conversationId.asc().nullsLast().op("uuid_ops")),
	index("booking_requests_due_idx").using("btree", table.responseDueAt.asc().nullsLast().op("timestamptz_ops")).where(sql`((status = 'open'::text) AND (responded_at IS NULL))`),
	index("booking_requests_host_user_id_idx").using("btree", table.hostUserId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	uniqueIndex("booking_requests_open_idx").using("btree", table.listingId.asc().nullsLast().op("uuid_ops"), table.clientUserId.asc().nullsLast().op("uuid_ops")).where(sql`(status = 'open'::text)`),
	index("booking_requests_open_starts_idx").using("btree", table.startsAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(status = 'open'::text)`),
	index("booking_requests_production_type_key_idx").using("btree", table.productionTypeKey.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.clientUserId],
			foreignColumns: [accounts.id],
			name: "booking_requests_client_user_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.conversationId],
			foreignColumns: [conversations.id],
			name: "booking_requests_conversation_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.hostUserId],
			foreignColumns: [accounts.id],
			name: "booking_requests_host_user_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "booking_requests_listing_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.productionTypeKey],
			foreignColumns: [productionTypes.key],
			name: "booking_requests_production_type_key_fkey"
		}).onDelete("restrict"),
	pgPolicy("booking_requests: Cliente y Host la leen", { as: "permissive", for: "select", to: ["authenticated"], using: sql`((client_user_id = ( SELECT auth.uid() AS uid)) OR (host_user_id = ( SELECT auth.uid() AS uid)))` }),
	check("booking_requests_closed_check", sql`(status = 'open'::text) = (closed_at IS NULL)`),
	check("booking_requests_expired_check", sql`(status = 'expired'::text) = (expired_reason IS NOT NULL)`),
	check("booking_requests_expired_reason_check", sql`expired_reason = ANY (ARRAY['no_response'::text, 'date_passed'::text, 'slot_taken'::text])`),
	check("booking_requests_people_check", sql`(people >= 1) AND (people <= 999)`),
	check("booking_requests_range_check", sql`(ends_at > starts_at) AND ((ends_at - starts_at) <= '24:00:00'::interval)`),
	check("booking_requests_status_check", sql`status = ANY (ARRAY['open'::text, 'declined'::text, 'withdrawn'::text, 'expired'::text, 'quoted'::text])`),
	check("booking_requests_two_people_check", sql`client_user_id <> host_user_id`),
]);

export const messages = pgTable("messages", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	conversationId: uuid("conversation_id").notNull(),
	senderUserId: uuid("sender_user_id").notNull(),
	body: text().notNull(),
	masked: boolean().default(false).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	photoIds: uuid("photo_ids").array().default(sql`'{}'`).notNull(),
	quoteId: uuid("quote_id"),
}, (table) => [
	index("messages_conversation_id_idx").using("btree", table.conversationId.asc().nullsLast().op("uuid_ops"), table.createdAt.asc().nullsLast().op("timestamptz_ops")),
	index("messages_quote_id_idx").using("btree", table.quoteId.asc().nullsLast().op("uuid_ops")),
	index("messages_sender_user_id_idx").using("btree", table.senderUserId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.conversationId],
			foreignColumns: [conversations.id],
			name: "messages_conversation_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.quoteId],
			foreignColumns: [quotes.id],
			name: "messages_quote_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.senderUserId],
			foreignColumns: [accounts.id],
			name: "messages_sender_user_id_fkey"
		}).onDelete("restrict"),
	pgPolicy("messages: las dos personas de la conversación los leen", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(EXISTS ( SELECT 1
   FROM conversations c
  WHERE ((c.id = messages.conversation_id) AND ((c.client_user_id = ( SELECT auth.uid() AS uid)) OR (c.host_user_id = ( SELECT auth.uid() AS uid))))))` }),
	check("messages_body_check", sql`(length(TRIM(BOTH FROM body)) <= 4000) AND ((length(TRIM(BOTH FROM body)) >= 1) OR (cardinality(photo_ids) >= 1) OR (quote_id IS NOT NULL))`),
	check("messages_photo_ids_check", sql`cardinality(photo_ids) <= 5`),
]);

export const conversations = pgTable("conversations", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	clientUserId: uuid("client_user_id").notNull(),
	hostUserId: uuid("host_user_id").notNull(),
	lastActivityAt: timestamp("last_activity_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	messageCount: integer("message_count").default(0).notNull(),
	clientLastReadAt: timestamp("client_last_read_at", { withTimezone: true, mode: 'string' }),
	hostLastReadAt: timestamp("host_last_read_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("conversations_host_user_id_idx").using("btree", table.hostUserId.asc().nullsLast().op("timestamptz_ops"), table.lastActivityAt.desc().nullsFirst().op("uuid_ops")),
	foreignKey({
			columns: [table.clientUserId],
			foreignColumns: [accounts.id],
			name: "conversations_client_user_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.hostUserId],
			foreignColumns: [accounts.id],
			name: "conversations_host_user_id_fkey"
		}).onDelete("restrict"),
	unique("conversations_pair_key").on(table.clientUserId, table.hostUserId),
	pgPolicy("conversations: las dos personas la leen", { as: "permissive", for: "select", to: ["authenticated"], using: sql`((client_user_id = ( SELECT auth.uid() AS uid)) OR (host_user_id = ( SELECT auth.uid() AS uid)))` }),
	check("conversations_message_count_check", sql`message_count >= 0`),
	check("conversations_two_people_check", sql`client_user_id <> host_user_id`),
]);

export const messageBlocks = pgTable("message_blocks", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	messageId: uuid("message_id").notNull(),
	conversationId: uuid("conversation_id").notNull(),
	senderUserId: uuid("sender_user_id").notNull(),
	originalBody: text("original_body").notNull(),
	kinds: text().array().notNull(),
	reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: 'string' }),
	reviewedBy: uuid("reviewed_by"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("message_blocks_conversation_id_idx").using("btree", table.conversationId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.asc().nullsLast().op("uuid_ops")),
	index("message_blocks_sender_user_id_idx").using("btree", table.senderUserId.asc().nullsLast().op("uuid_ops")),
	index("message_blocks_unreviewed_idx").using("btree", table.conversationId.asc().nullsLast().op("uuid_ops")).where(sql`(reviewed_at IS NULL)`),
	foreignKey({
			columns: [table.conversationId],
			foreignColumns: [conversations.id],
			name: "message_blocks_conversation_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.messageId],
			foreignColumns: [messages.id],
			name: "message_blocks_message_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.reviewedBy],
			foreignColumns: [accounts.id],
			name: "message_blocks_reviewed_by_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.senderUserId],
			foreignColumns: [accounts.id],
			name: "message_blocks_sender_user_id_fkey"
		}).onDelete("restrict"),
	unique("message_blocks_message_id_key").on(table.messageId),
	check("message_blocks_check", sql`(reviewed_at IS NULL) = (reviewed_by IS NULL)`),
	check("message_blocks_kinds_check", sql`(cardinality(kinds) > 0) AND (kinds <@ ARRAY['phone'::text, 'email'::text, 'handle'::text, 'app'::text])`),
	check("message_blocks_original_body_check", sql`(length(TRIM(BOTH FROM original_body)) >= 1) AND (length(TRIM(BOTH FROM original_body)) <= 2000)`),
]);

export const messagePhotos = pgTable("message_photos", {
	id: uuid().primaryKey().notNull(),
	conversationId: uuid("conversation_id").notNull(),
	uploaderUserId: uuid("uploader_user_id").notNull(),
	messageId: uuid("message_id"),
	width: integer().notNull(),
	height: integer().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("message_photos_conversation_id_idx").using("btree", table.conversationId.asc().nullsLast().op("uuid_ops")),
	index("message_photos_message_id_idx").using("btree", table.messageId.asc().nullsLast().op("uuid_ops")),
	index("message_photos_unsent_idx").using("btree", table.createdAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(message_id IS NULL)`),
	index("message_photos_uploader_user_id_idx").using("btree", table.uploaderUserId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.conversationId],
			foreignColumns: [conversations.id],
			name: "message_photos_conversation_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.messageId],
			foreignColumns: [messages.id],
			name: "message_photos_message_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.uploaderUserId],
			foreignColumns: [accounts.id],
			name: "message_photos_uploader_user_id_fkey"
		}).onDelete("restrict"),
	check("message_photos_height_check", sql`(height >= 1) AND (height <= 20000)`),
	check("message_photos_width_check", sql`(width >= 1) AND (width <= 1600)`),
]);

export const quotes = pgTable("quotes", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	conversationId: uuid("conversation_id").notNull(),
	listingId: uuid("listing_id").notNull(),
	requestId: uuid("request_id"),
	previousQuoteId: uuid("previous_quote_id"),
	kind: text().default('quote').notNull(),
	version: integer().default(1).notNull(),
	clientUserId: uuid("client_user_id").notNull(),
	hostUserId: uuid("host_user_id").notNull(),
	status: text().default('draft').notNull(),
	title: text().notNull(),
	startsAt: timestamp("starts_at", { withTimezone: true, mode: 'string' }).notNull(),
	endsAt: timestamp("ends_at", { withTimezone: true, mode: 'string' }).notNull(),
	people: integer(),
	productionTypeKey: text("production_type_key"),
	clause: text(),
	note: text(),
	priceCents: integer("price_cents").notNull(),
	clientFeeCents: integer("client_fee_cents").notNull(),
	clientTotalCents: integer("client_total_cents").notNull(),
	platformFeeCents: integer("platform_fee_cents").notNull(),
	hostNetCents: integer("host_net_cents").notNull(),
	appliedClientBps: integer("applied_client_bps").notNull(),
	appliedPlatformBps: integer("applied_platform_bps").notNull(),
	validityDays: integer("validity_days"),
	validUntil: timestamp("valid_until", { withTimezone: true, mode: 'string' }),
	sentAt: timestamp("sent_at", { withTimezone: true, mode: 'string' }),
	viewedAt: timestamp("viewed_at", { withTimezone: true, mode: 'string' }),
	respondedAt: timestamp("responded_at", { withTimezone: true, mode: 'string' }),
	closedAt: timestamp("closed_at", { withTimezone: true, mode: 'string' }),
	clientFavoriteAt: timestamp("client_favorite_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	rejectReason: text("reject_reason"),
	rejectNote: text("reject_note"),
}, (table) => [
	index("quotes_active_valid_until_idx").using("btree", table.validUntil.asc().nullsLast().op("timestamptz_ops")).where(sql`(status = ANY (ARRAY['sent'::text, 'viewed'::text]))`),
	index("quotes_client_user_id_idx").using("btree", table.clientUserId.asc().nullsLast().op("uuid_ops"), table.createdAt.desc().nullsFirst().op("uuid_ops")),
	index("quotes_conversation_id_idx").using("btree", table.conversationId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.asc().nullsLast().op("uuid_ops")),
	index("quotes_host_user_id_idx").using("btree", table.hostUserId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.desc().nullsFirst().op("uuid_ops")),
	index("quotes_listing_id_idx").using("btree", table.listingId.asc().nullsLast().op("uuid_ops")),
	uniqueIndex("quotes_one_counter_idx").using("btree", table.previousQuoteId.asc().nullsLast().op("uuid_ops")).where(sql`(kind = 'counter'::text)`),
	index("quotes_production_type_key_idx").using("btree", table.productionTypeKey.asc().nullsLast().op("text_ops")),
	index("quotes_request_id_idx").using("btree", table.requestId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.clientUserId],
			foreignColumns: [accounts.id],
			name: "quotes_client_user_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.conversationId],
			foreignColumns: [conversations.id],
			name: "quotes_conversation_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.hostUserId],
			foreignColumns: [accounts.id],
			name: "quotes_host_user_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "quotes_listing_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.previousQuoteId],
			foreignColumns: [table.id],
			name: "quotes_previous_quote_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.productionTypeKey],
			foreignColumns: [productionTypes.key],
			name: "quotes_production_type_key_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.requestId],
			foreignColumns: [bookingRequests.id],
			name: "quotes_request_id_fkey"
		}).onDelete("restrict"),
	pgPolicy("quotes: el Cliente lee las enviadas", { as: "permissive", for: "select", to: ["authenticated"], using: sql`((client_user_id = ( SELECT auth.uid() AS uid)) AND (status <> 'draft'::text))` }),
	pgPolicy("quotes: el Host lee las suyas", { as: "permissive", for: "select", to: ["authenticated"] }),
	check("quotes_applied_client_bps_check", sql`(applied_client_bps >= 0) AND (applied_client_bps <= 10000)`),
	check("quotes_applied_platform_bps_check", sql`(applied_platform_bps >= 0) AND (applied_platform_bps <= 10000)`),
	check("quotes_check", sql`ends_at > starts_at`),
	check("quotes_check1", sql`client_total_cents = (price_cents + client_fee_cents)`),
	check("quotes_check2", sql`host_net_cents = (price_cents - platform_fee_cents)`),
	check("quotes_check3", sql`client_user_id <> host_user_id`),
	check("quotes_check4", sql`(kind = 'quote'::text) OR ((previous_quote_id IS NOT NULL) AND (validity_days IS NULL))`),
	check("quotes_check5", sql`(status = 'draft'::text) = (sent_at IS NULL)`),
	check("quotes_check6", sql`(status = 'draft'::text) OR (valid_until IS NOT NULL)`),
	check("quotes_clause_check", sql`length(clause) <= 2000`),
	check("quotes_client_fee_cents_check", sql`client_fee_cents >= 0`),
	check("quotes_kind_check", sql`kind = ANY (ARRAY['quote'::text, 'counter'::text])`),
	check("quotes_note_check", sql`length(note) <= 500`),
	check("quotes_people_check", sql`people >= 1`),
	check("quotes_platform_fee_cents_check", sql`platform_fee_cents >= 0`),
	check("quotes_price_cents_check", sql`(price_cents >= 100) AND (price_cents <= 99999999)`),
	check("quotes_reject_note_check", sql`length(reject_note) <= 500`),
	check("quotes_reject_only_when_rejected", sql`((reject_reason IS NULL) AND (reject_note IS NULL)) OR (status = 'rejected'::text)`),
	check("quotes_reject_reason_check", sql`reject_reason = ANY (ARRAY['price'::text, 'dates'::text, 'foundOther'::text, 'other'::text])`),
	check("quotes_status_check", sql`status = ANY (ARRAY['draft'::text, 'sent'::text, 'viewed'::text, 'countered'::text, 'accepted'::text, 'rejected'::text, 'withdrawn'::text, 'expired'::text, 'converted'::text])`),
	check("quotes_title_check", sql`(length(TRIM(BOTH FROM title)) >= 1) AND (length(TRIM(BOTH FROM title)) <= 120)`),
	check("quotes_validity_days_check", sql`(validity_days >= 1) AND (validity_days <= 7)`),
	check("quotes_version_check", sql`version >= 1`),
]);

export const quoteLines = pgTable("quote_lines", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	quoteId: uuid("quote_id").notNull(),
	position: smallint().notNull(),
	kind: text().notNull(),
	description: text().default('').notNull(),
	quantity: integer().notNull(),
	unitCents: integer("unit_cents").notNull(),
}, (table) => [
	foreignKey({
			columns: [table.quoteId],
			foreignColumns: [quotes.id],
			name: "quote_lines_quote_id_fkey"
		}).onDelete("restrict"),
	unique("quote_lines_quote_id_position_key").on(table.quoteId, table.position),
	pgPolicy("quote_lines: las dos partes leen las de sus cotizaciones", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(EXISTS ( SELECT 1
   FROM quotes q
  WHERE ((q.id = quote_lines.quote_id) AND ((q.host_user_id = ( SELECT auth.uid() AS uid)) OR ((q.client_user_id = ( SELECT auth.uid() AS uid)) AND (q.status <> 'draft'::text))))))` }),
	check("quote_lines_description_check", sql`length(description) <= 120`),
	check("quote_lines_kind_check", sql`kind = ANY (ARRAY['hours'::text, 'day'::text, 'overtime'::text, 'cleaning'::text, 'extra'::text, 'discount'::text])`),
	check("quote_lines_position_check", sql`("position" >= 0) AND ("position" <= 19)`),
	check("quote_lines_quantity_check", sql`(quantity >= 1) AND (quantity <= 999)`),
	check("quote_lines_unit_cents_check", sql`(unit_cents >= 1) AND (unit_cents <= 99999999)`),
]);

export const listingServiceZones = pgTable("listing_service_zones", {
	listingId: uuid("listing_id").notNull(),
	zoneKey: text("zone_key").notNull(),
}, (table) => [
	index("listing_service_zones_zone_key_idx").using("btree", table.zoneKey.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "listing_service_zones_listing_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.zoneKey],
			foreignColumns: [listingZones.key],
			name: "listing_service_zones_zone_key_fkey"
		}).onDelete("restrict"),
	primaryKey({ columns: [table.listingId, table.zoneKey], name: "listing_service_zones_pkey"}),
	pgPolicy("listing_service_zones: de publicadas o propias", { as: "permissive", for: "select", to: ["anon", "authenticated"], using: sql`(EXISTS ( SELECT 1
   FROM listings l
  WHERE ((l.id = listing_service_zones.listing_id) AND ((l.status = 'published'::text) OR (l.host_user_id = ( SELECT auth.uid() AS uid))))))` }),
]);

export const listingFeatureLinks = pgTable("listing_feature_links", {
	listingId: uuid("listing_id").notNull(),
	featureKey: text("feature_key").notNull(),
}, (table) => [
	index("listing_feature_links_feature_key_idx").using("btree", table.featureKey.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.featureKey],
			foreignColumns: [listingFeatures.key],
			name: "listing_feature_links_feature_key_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.listingId],
			foreignColumns: [listings.id],
			name: "listing_feature_links_listing_id_fkey"
		}).onDelete("restrict"),
	primaryKey({ columns: [table.listingId, table.featureKey], name: "listing_feature_links_pkey"}),
	pgPolicy("listing_feature_links: de publicadas o propias", { as: "permissive", for: "select", to: ["anon", "authenticated"], using: sql`(EXISTS ( SELECT 1
   FROM listings l
  WHERE ((l.id = listing_feature_links.listing_id) AND ((l.status = 'published'::text) OR (l.host_user_id = ( SELECT auth.uid() AS uid))))))` }),
]);
