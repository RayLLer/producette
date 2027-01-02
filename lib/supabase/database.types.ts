export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      accounts: {
        Row: {
          active_mode: string
          anonymized_at: string | null
          created_at: string
          id: string
          identity_verified_at: string | null
          preferred_locale: string
          referred_by_host_id: string | null
          stripe_customer_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active_mode?: string
          anonymized_at?: string | null
          created_at?: string
          id: string
          identity_verified_at?: string | null
          preferred_locale?: string
          referred_by_host_id?: string | null
          stripe_customer_id?: string | null
          updated_at?: string
        }
        Update: {
          active_mode?: string
          anonymized_at?: string | null
          created_at?: string
          id?: string
          identity_verified_at?: string | null
          preferred_locale?: string
          referred_by_host_id?: string | null
          stripe_customer_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "accounts_referred_by_host_id_fkey"
            columns: ["referred_by_host_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_role: string
          actor_user_id: string
          created_at: string
          data: NonNullable<Json>
          entity_id: string | null
          entity_type: string
          id: number
          reason: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_role: string
          actor_user_id: string
          created_at?: string
          data?: NonNullable<Json>
          entity_id?: string | null
          entity_type: string
          id?: never
          reason: string
        }
        Update: {
          action?: string
          actor_role?: string
          actor_user_id?: string
          created_at?: string
          data?: NonNullable<Json>
          entity_id?: string | null
          entity_type?: string
          id?: never
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_requests: {
        Row: {
          client_user_id: string
          closed_at: string | null
          conversation_id: string
          created_at: string
          ends_at: string
          expired_reason: string | null
          host_user_id: string
          id: string
          listing_id: string
          people: number
          production_type_key: string
          responded_at: string | null
          response_due_at: string
          starts_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          client_user_id: string
          closed_at?: string | null
          conversation_id: string
          created_at?: string
          ends_at: string
          expired_reason?: string | null
          host_user_id: string
          id?: string
          listing_id: string
          people: number
          production_type_key: string
          responded_at?: string | null
          response_due_at: string
          starts_at: string
          status?: string
        }
        Update: {
          client_user_id?: string
          closed_at?: string | null
          conversation_id?: string
          created_at?: string
          ends_at?: string
          expired_reason?: string | null
          host_user_id?: string
          id?: string
          listing_id?: string
          people?: number
          production_type_key?: string
          responded_at?: string | null
          response_due_at?: string
          starts_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_requests_client_user_id_fkey"
            columns: ["client_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_requests_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_requests_host_user_id_fkey"
            columns: ["host_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_requests_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_requests_production_type_key_fkey"
            columns: ["production_type_key"]
            isOneToOne: false
            referencedRelation: "production_types"
            referencedColumns: ["key"]
          },
        ]
      }
      contract_signatures: {
        Row: {
          contract_id: string
          id: string
          identity_verification_id: string
          instant_consent_id: string | null
          ip: unknown
          method: string
          party: string
          pdf_sha256: string
          signed_at: string
          signed_name: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          contract_id: string
          id?: string
          identity_verification_id: string
          instant_consent_id?: string | null
          ip?: unknown
          method: string
          party: string
          pdf_sha256: string
          signed_at?: string
          signed_name: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          contract_id?: string
          id?: string
          identity_verification_id?: string
          instant_consent_id?: string | null
          ip?: unknown
          method?: string
          party?: string
          pdf_sha256?: string
          signed_at?: string
          signed_name?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contract_signatures_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_signatures_identity_verification_id_fkey"
            columns: ["identity_verification_id"]
            isOneToOne: false
            referencedRelation: "identity_verifications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_signatures_instant_consent_id_fkey"
            columns: ["instant_consent_id"]
            isOneToOne: false
            referencedRelation: "instant_book_consents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_signatures_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      contracts: {
        Row: {
          blocked_until: string
          buffer_minutes: number
          calendar_block_id: string | null
          client_signed_at: string | null
          client_user_id: string
          conversation_id: string
          created_at: string
          ends_at: string
          expired_at: string | null
          expires_at: string
          host_sign_due_at: string
          host_signed_at: string | null
          host_user_id: string
          id: string
          instant_consent_id: string | null
          language: string
          listing_id: string
          paid_at: string | null
          pdf_generated_at: string | null
          project_id: string | null
          quote_id: string
          sha256: string | null
          starts_at: string
          status: string
          storage_path: string | null
          template_version: string
        }
        ComputedFields: never
        Insert: {
          blocked_until: string
          buffer_minutes: number
          calendar_block_id?: string | null
          client_signed_at?: string | null
          client_user_id: string
          conversation_id: string
          created_at?: string
          ends_at: string
          expired_at?: string | null
          expires_at: string
          host_sign_due_at: string
          host_signed_at?: string | null
          host_user_id: string
          id?: string
          instant_consent_id?: string | null
          language: string
          listing_id: string
          paid_at?: string | null
          pdf_generated_at?: string | null
          project_id?: string | null
          quote_id: string
          sha256?: string | null
          starts_at: string
          status?: string
          storage_path?: string | null
          template_version: string
        }
        Update: {
          blocked_until?: string
          buffer_minutes?: number
          calendar_block_id?: string | null
          client_signed_at?: string | null
          client_user_id?: string
          conversation_id?: string
          created_at?: string
          ends_at?: string
          expired_at?: string | null
          expires_at?: string
          host_sign_due_at?: string
          host_signed_at?: string | null
          host_user_id?: string
          id?: string
          instant_consent_id?: string | null
          language?: string
          listing_id?: string
          paid_at?: string | null
          pdf_generated_at?: string | null
          project_id?: string | null
          quote_id?: string
          sha256?: string | null
          starts_at?: string
          status?: string
          storage_path?: string | null
          template_version?: string
        }
        Relationships: [
          {
            foreignKeyName: "contracts_calendar_block_id_fkey"
            columns: ["calendar_block_id"]
            isOneToOne: true
            referencedRelation: "listing_calendar_blocks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_client_user_id_fkey"
            columns: ["client_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_host_user_id_fkey"
            columns: ["host_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_instant_consent_id_fkey"
            columns: ["instant_consent_id"]
            isOneToOne: false
            referencedRelation: "instant_book_consents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contracts_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: true
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          client_last_read_at: string | null
          client_user_id: string
          created_at: string
          host_last_read_at: string | null
          host_user_id: string
          id: string
          last_activity_at: string
          message_count: number
        }
        ComputedFields: never
        Insert: {
          client_last_read_at?: string | null
          client_user_id: string
          created_at?: string
          host_last_read_at?: string | null
          host_user_id: string
          id?: string
          last_activity_at?: string
          message_count?: number
        }
        Update: {
          client_last_read_at?: string | null
          client_user_id?: string
          created_at?: string
          host_last_read_at?: string | null
          host_user_id?: string
          id?: string
          last_activity_at?: string
          message_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "conversations_client_user_id_fkey"
            columns: ["client_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_host_user_id_fkey"
            columns: ["host_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      email_outbox: {
        Row: {
          attempts: number
          created_at: string
          dedupe_key: string | null
          id: string
          last_error: string | null
          lease_until: string | null
          next_attempt_at: string
          props: NonNullable<Json>
          resend_id: string | null
          sent_at: string | null
          skip_reason: string | null
          status: string
          template: string
          to_user_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          dedupe_key?: string | null
          id?: string
          last_error?: string | null
          lease_until?: string | null
          next_attempt_at?: string
          props?: NonNullable<Json>
          resend_id?: string | null
          sent_at?: string | null
          skip_reason?: string | null
          status?: string
          template: string
          to_user_id: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          dedupe_key?: string | null
          id?: string
          last_error?: string | null
          lease_until?: string | null
          next_attempt_at?: string
          props?: NonNullable<Json>
          resend_id?: string | null
          sent_at?: string | null
          skip_reason?: string | null
          status?: string
          template?: string
          to_user_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_outbox_to_user_id_fkey"
            columns: ["to_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_settings: {
        Row: {
          client_bps: number
          created_at: string
          created_by: string | null
          effective_from: string
          founder_bps: number
          id: number
          provider_bps: number
          referral_bps: number
        }
        ComputedFields: never
        Insert: {
          client_bps: number
          created_at?: string
          created_by?: string | null
          effective_from?: string
          founder_bps: number
          id?: never
          provider_bps: number
          referral_bps: number
        }
        Update: {
          client_bps?: number
          created_at?: string
          created_by?: string | null
          effective_from?: string
          founder_bps?: number
          id?: never
          provider_bps?: number
          referral_bps?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_settings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      host_stripe_accounts: {
        Row: {
          created_at: string
          requirements_status: string | null
          stripe_account_id: string
          stripe_synced_at: string | null
          transfers_status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          requirements_status?: string | null
          stripe_account_id: string
          stripe_synced_at?: string | null
          transfers_status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          requirements_status?: string | null
          stripe_account_id?: string
          stripe_synced_at?: string | null
          transfers_status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "host_stripe_accounts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      identity_verifications: {
        Row: {
          created_at: string
          id: string
          last_error_code: string | null
          status: string
          stripe_session_id: string | null
          updated_at: string
          user_id: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_error_code?: string | null
          status?: string
          stripe_session_id?: string | null
          updated_at?: string
          user_id: string
          verified_at?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          last_error_code?: string | null
          status?: string
          stripe_session_id?: string | null
          updated_at?: string
          user_id?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "identity_verifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      instant_book_consents: {
        Row: {
          accepted_at: string
          host_user_id: string
          id: string
          ip: unknown
          signed_name: string
          template_version: string
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          host_user_id: string
          id?: string
          ip?: unknown
          signed_name: string
          template_version: string
          user_agent?: string | null
        }
        Update: {
          accepted_at?: string
          host_user_id?: string
          id?: string
          ip?: unknown
          signed_name?: string
          template_version?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "instant_book_consents_host_user_id_fkey"
            columns: ["host_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      job_runs: {
        Row: {
          error: string | null
          finished_at: string | null
          id: number
          job: string
          processed: number | null
          started_at: string
        }
        ComputedFields: never
        Insert: {
          error?: string | null
          finished_at?: string | null
          id?: never
          job: string
          processed?: number | null
          started_at?: string
        }
        Update: {
          error?: string | null
          finished_at?: string | null
          id?: never
          job?: string
          processed?: number | null
          started_at?: string
        }
        Relationships: []
      }
      legal_acceptances: {
        Row: {
          accepted_at: string
          document: string
          id: number
          ip: unknown
          user_agent: string | null
          user_id: string
          version: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          document: string
          id?: never
          ip?: unknown
          user_agent?: string | null
          user_id: string
          version: string
        }
        Update: {
          accepted_at?: string
          document?: string
          id?: never
          ip?: unknown
          user_agent?: string | null
          user_id?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "legal_acceptances_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_calendar_blocks: {
        Row: {
          blocked: unknown
          blocked_until: string
          created_at: string
          ends_at: string
          id: string
          kind: string
          listing_id: string
          starts_at: string
        }
        ComputedFields: never
        Insert: {
          blocked?: never
          blocked_until: string
          created_at?: string
          ends_at: string
          id?: string
          kind: string
          listing_id: string
          starts_at: string
        }
        Update: {
          blocked?: never
          blocked_until?: string
          created_at?: string
          ends_at?: string
          id?: string
          kind?: string
          listing_id?: string
          starts_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "listing_calendar_blocks_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_feature_links: {
        Row: {
          feature_key: string
          listing_id: string
        }
        ComputedFields: never
        Insert: {
          feature_key: string
          listing_id: string
        }
        Update: {
          feature_key?: string
          listing_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "listing_feature_links_feature_key_fkey"
            columns: ["feature_key"]
            isOneToOne: false
            referencedRelation: "listing_features"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "listing_feature_links_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_features: {
        Row: {
          active: boolean
          applies_to: string
          created_at: string
          feature_group: string
          key: string
          name_en: string
          name_es: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          applies_to?: string
          created_at?: string
          feature_group: string
          key: string
          name_en: string
          name_es: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          applies_to?: string
          created_at?: string
          feature_group?: string
          key?: string
          name_en?: string
          name_es?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      listing_locations: {
        Row: {
          address: string
          created_at: string
          lat: number
          listing_id: string
          lng: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address: string
          created_at?: string
          lat: number
          listing_id: string
          lng: number
          updated_at?: string
        }
        Update: {
          address?: string
          created_at?: string
          lat?: number
          listing_id?: string
          lng?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "listing_locations_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: true
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_photos: {
        Row: {
          approved: boolean
          created_at: string
          height: number
          id: string
          listing_id: string
          position: number
          width: number
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          created_at?: string
          height: number
          id: string
          listing_id: string
          position: number
          width: number
        }
        Update: {
          approved?: boolean
          created_at?: string
          height?: number
          id?: string
          listing_id?: string
          position?: number
          width?: number
        }
        Relationships: [
          {
            foreignKeyName: "listing_photos_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_rankings: {
        Row: {
          components: NonNullable<Json>
          computed_at: string
          listing_id: string
          score: number
        }
        ComputedFields: never
        Insert: {
          components: NonNullable<Json>
          computed_at?: string
          listing_id: string
          score: number
        }
        Update: {
          components?: NonNullable<Json>
          computed_at?: string
          listing_id?: string
          score?: number
        }
        Relationships: [
          {
            foreignKeyName: "listing_rankings_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: true
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_reports: {
        Row: {
          created_at: string
          description: string
          id: string
          listing_id: string
          reporter_user_id: string
          resolution_reason: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description: string
          id?: string
          listing_id: string
          reporter_user_id: string
          resolution_reason?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          listing_id?: string
          reporter_user_id?: string
          resolution_reason?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "listing_reports_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listing_reports_reporter_user_id_fkey"
            columns: ["reporter_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listing_reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_revisions: {
        Row: {
          address: string | null
          approx_lat: number | null
          approx_lng: number | null
          covers_all_miami: boolean
          created_at: string
          decided_at: string | null
          description_en: string | null
          description_es: string | null
          id: string
          lat: number | null
          listing_id: string
          lng: number | null
          primary_locale: string
          rejection_reason: string | null
          service_zones: string[]
          status: string
          submitted_at: string | null
          title_en: string | null
          title_es: string | null
          updated_at: string
          zone_key: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          approx_lat?: number | null
          approx_lng?: number | null
          covers_all_miami?: boolean
          created_at?: string
          decided_at?: string | null
          description_en?: string | null
          description_es?: string | null
          id?: string
          lat?: number | null
          listing_id: string
          lng?: number | null
          primary_locale: string
          rejection_reason?: string | null
          service_zones?: string[]
          status?: string
          submitted_at?: string | null
          title_en?: string | null
          title_es?: string | null
          updated_at?: string
          zone_key?: string | null
        }
        Update: {
          address?: string | null
          approx_lat?: number | null
          approx_lng?: number | null
          covers_all_miami?: boolean
          created_at?: string
          decided_at?: string | null
          description_en?: string | null
          description_es?: string | null
          id?: string
          lat?: number | null
          listing_id?: string
          lng?: number | null
          primary_locale?: string
          rejection_reason?: string | null
          service_zones?: string[]
          status?: string
          submitted_at?: string | null
          title_en?: string | null
          title_es?: string | null
          updated_at?: string
          zone_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "listing_revisions_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listing_revisions_zone_key_fkey"
            columns: ["zone_key"]
            isOneToOne: false
            referencedRelation: "listing_zones"
            referencedColumns: ["key"]
          },
        ]
      }
      listing_service_zones: {
        Row: {
          listing_id: string
          zone_key: string
        }
        ComputedFields: never
        Insert: {
          listing_id: string
          zone_key: string
        }
        Update: {
          listing_id?: string
          zone_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "listing_service_zones_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listing_service_zones_zone_key_fkey"
            columns: ["zone_key"]
            isOneToOne: false
            referencedRelation: "listing_zones"
            referencedColumns: ["key"]
          },
        ]
      }
      listing_types: {
        Row: {
          active: boolean
          created_at: string
          key: string
          kind: string
          name_en: string
          name_es: string
          page_intro_en: string | null
          page_intro_es: string | null
          page_title_en: string | null
          page_title_es: string | null
          slug_en: string
          slug_es: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          key: string
          kind: string
          name_en: string
          name_es: string
          page_intro_en?: string | null
          page_intro_es?: string | null
          page_title_en?: string | null
          page_title_es?: string | null
          slug_en: string
          slug_es: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          key?: string
          kind?: string
          name_en?: string
          name_es?: string
          page_intro_en?: string | null
          page_intro_es?: string | null
          page_title_en?: string | null
          page_title_es?: string | null
          slug_en?: string
          slug_es?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      listing_weekly_hours: {
        Row: {
          created_at: string
          duration_minutes: number
          id: string
          listing_id: string
          start_minute: number
          weekday: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration_minutes: number
          id?: string
          listing_id: string
          start_minute: number
          weekday: number
        }
        Update: {
          created_at?: string
          duration_minutes?: number
          id?: string
          listing_id?: string
          start_minute?: number
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "listing_weekly_hours_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_zones: {
        Row: {
          active: boolean
          created_at: string
          key: string
          name_en: string
          name_es: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          key: string
          name_en: string
          name_es: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          key?: string
          name_en?: string
          name_es?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      listings: {
        Row: {
          approx_lat: number | null
          approx_lng: number | null
          buffer_minutes: number
          capacity: number | null
          cleaning_fee_cents: number | null
          covers_all_miami: boolean
          created_at: string
          daily_price_cents: number | null
          description_en: string | null
          description_es: string | null
          extras_en: string | null
          extras_es: string | null
          has_filming_permits: boolean
          host_user_id: string
          hourly_price_cents: number | null
          id: string
          instant_book: boolean
          kind: string
          loading_access_en: string | null
          loading_access_es: string | null
          min_hours: number | null
          overtime_hourly_cents: number | null
          ownership_declared_at: string | null
          panel_pause_reason: string | null
          panel_paused_at: string | null
          parking_en: string | null
          parking_es: string | null
          primary_locale: string
          published_at: string | null
          rejection_reason: string | null
          requires_coi: boolean
          rules_en: string | null
          rules_es: string | null
          status: string
          submitted_at: string | null
          title_en: string | null
          title_es: string | null
          type_key: string
          updated_at: string
          zone_key: string | null
        }
        ComputedFields: never
        Insert: {
          approx_lat?: number | null
          approx_lng?: number | null
          buffer_minutes?: number
          capacity?: number | null
          cleaning_fee_cents?: number | null
          covers_all_miami?: boolean
          created_at?: string
          daily_price_cents?: number | null
          description_en?: string | null
          description_es?: string | null
          extras_en?: string | null
          extras_es?: string | null
          has_filming_permits?: boolean
          host_user_id: string
          hourly_price_cents?: number | null
          id?: string
          instant_book?: boolean
          kind: string
          loading_access_en?: string | null
          loading_access_es?: string | null
          min_hours?: number | null
          overtime_hourly_cents?: number | null
          ownership_declared_at?: string | null
          panel_pause_reason?: string | null
          panel_paused_at?: string | null
          parking_en?: string | null
          parking_es?: string | null
          primary_locale: string
          published_at?: string | null
          rejection_reason?: string | null
          requires_coi?: boolean
          rules_en?: string | null
          rules_es?: string | null
          status?: string
          submitted_at?: string | null
          title_en?: string | null
          title_es?: string | null
          type_key: string
          updated_at?: string
          zone_key?: string | null
        }
        Update: {
          approx_lat?: number | null
          approx_lng?: number | null
          buffer_minutes?: number
          capacity?: number | null
          cleaning_fee_cents?: number | null
          covers_all_miami?: boolean
          created_at?: string
          daily_price_cents?: number | null
          description_en?: string | null
          description_es?: string | null
          extras_en?: string | null
          extras_es?: string | null
          has_filming_permits?: boolean
          host_user_id?: string
          hourly_price_cents?: number | null
          id?: string
          instant_book?: boolean
          kind?: string
          loading_access_en?: string | null
          loading_access_es?: string | null
          min_hours?: number | null
          overtime_hourly_cents?: number | null
          ownership_declared_at?: string | null
          panel_pause_reason?: string | null
          panel_paused_at?: string | null
          parking_en?: string | null
          parking_es?: string | null
          primary_locale?: string
          published_at?: string | null
          rejection_reason?: string | null
          requires_coi?: boolean
          rules_en?: string | null
          rules_es?: string | null
          status?: string
          submitted_at?: string | null
          title_en?: string | null
          title_es?: string | null
          type_key?: string
          updated_at?: string
          zone_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "listings_host_user_id_fkey"
            columns: ["host_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listings_type_key_fkey"
            columns: ["type_key"]
            isOneToOne: false
            referencedRelation: "listing_types"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "listings_zone_key_fkey"
            columns: ["zone_key"]
            isOneToOne: false
            referencedRelation: "listing_zones"
            referencedColumns: ["key"]
          },
        ]
      }
      message_blocks: {
        Row: {
          conversation_id: string
          created_at: string
          id: string
          kinds: string[]
          message_id: string
          original_body: string
          reviewed_at: string | null
          reviewed_by: string | null
          sender_user_id: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          created_at?: string
          id?: string
          kinds: string[]
          message_id: string
          original_body: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          sender_user_id: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          id?: string
          kinds?: string[]
          message_id?: string
          original_body?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          sender_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_blocks_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_blocks_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_blocks_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_blocks_sender_user_id_fkey"
            columns: ["sender_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      message_photos: {
        Row: {
          conversation_id: string
          created_at: string
          height: number
          id: string
          message_id: string | null
          uploader_user_id: string
          width: number
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          created_at?: string
          height: number
          id: string
          message_id?: string | null
          uploader_user_id: string
          width: number
        }
        Update: {
          conversation_id?: string
          created_at?: string
          height?: number
          id?: string
          message_id?: string | null
          uploader_user_id?: string
          width?: number
        }
        Relationships: [
          {
            foreignKeyName: "message_photos_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_photos_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_photos_uploader_user_id_fkey"
            columns: ["uploader_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string
          conversation_id: string
          created_at: string
          id: string
          masked: boolean
          photo_ids: string[]
          quote_id: string | null
          sender_user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          conversation_id: string
          created_at?: string
          id?: string
          masked?: boolean
          photo_ids?: string[]
          quote_id?: string | null
          sender_user_id: string
        }
        Update: {
          body?: string
          conversation_id?: string
          created_at?: string
          id?: string
          masked?: boolean
          photo_ids?: string[]
          quote_id?: string | null
          sender_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_user_id_fkey"
            columns: ["sender_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          created_at: string
          id: string
          kind: string
          link: string | null
          params: NonNullable<Json>
          read_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          link?: string | null
          params?: NonNullable<Json>
          read_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          link?: string | null
          params?: NonNullable<Json>
          read_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      panel_users: {
        Row: {
          active: boolean
          created_at: string
          role: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          role: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "panel_users_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount_cents: number
          canceled_at: string | null
          client_fee_cents: number
          client_user_id: string
          contract_id: string
          created_at: string
          currency: string
          host_net_cents: number
          host_user_id: string
          id: string
          last_error_code: string | null
          platform_fee_cents: number
          price_cents: number
          quote_id: string
          status: string
          stripe_charge_id: string | null
          stripe_customer_id: string | null
          stripe_payment_intent_id: string | null
          stripe_payment_method_id: string | null
          succeeded_at: string | null
          transfer_group: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          canceled_at?: string | null
          client_fee_cents: number
          client_user_id: string
          contract_id: string
          created_at?: string
          currency?: string
          host_net_cents: number
          host_user_id: string
          id?: string
          last_error_code?: string | null
          platform_fee_cents: number
          price_cents: number
          quote_id: string
          status?: string
          stripe_charge_id?: string | null
          stripe_customer_id?: string | null
          stripe_payment_intent_id?: string | null
          stripe_payment_method_id?: string | null
          succeeded_at?: string | null
          transfer_group: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          canceled_at?: string | null
          client_fee_cents?: number
          client_user_id?: string
          contract_id?: string
          created_at?: string
          currency?: string
          host_net_cents?: number
          host_user_id?: string
          id?: string
          last_error_code?: string | null
          platform_fee_cents?: number
          price_cents?: number
          quote_id?: string
          status?: string
          stripe_charge_id?: string | null
          stripe_customer_id?: string | null
          stripe_payment_intent_id?: string | null
          stripe_payment_method_id?: string | null
          succeeded_at?: string | null
          transfer_group?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_client_user_id_fkey"
            columns: ["client_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: true
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_host_user_id_fkey"
            columns: ["host_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      production_types: {
        Row: {
          active: boolean
          created_at: string
          key: string
          name_en: string
          name_es: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          key: string
          name_en: string
          name_es: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          key?: string
          name_en?: string
          name_es?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          bio: string | null
          created_at: string
          display_name: string | null
          founder_number: number | null
          host_fee_bps: number | null
          id: string
          referral_code: string | null
          segment: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bio?: string | null
          created_at?: string
          display_name?: string | null
          founder_number?: number | null
          host_fee_bps?: number | null
          id?: string
          referral_code?: string | null
          segment: string
          updated_at?: string
          user_id: string
        }
        Update: {
          bio?: string | null
          created_at?: string
          display_name?: string | null
          founder_number?: number | null
          host_fee_bps?: number | null
          id?: string
          referral_code?: string | null
          segment?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_lines: {
        Row: {
          description: string
          id: string
          kind: string
          position: number
          quantity: number
          quote_id: string
          unit_cents: number
        }
        ComputedFields: never
        Insert: {
          description?: string
          id?: string
          kind: string
          position: number
          quantity: number
          quote_id: string
          unit_cents: number
        }
        Update: {
          description?: string
          id?: string
          kind?: string
          position?: number
          quantity?: number
          quote_id?: string
          unit_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "quote_lines_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      quotes: {
        Row: {
          applied_client_bps: number
          applied_platform_bps: number
          clause: string | null
          client_favorite_at: string | null
          client_fee_cents: number
          client_total_cents: number
          client_user_id: string
          closed_at: string | null
          conversation_id: string
          created_at: string
          ends_at: string
          host_net_cents: number
          host_user_id: string
          id: string
          kind: string
          listing_id: string
          note: string | null
          people: number | null
          platform_fee_cents: number
          previous_quote_id: string | null
          price_cents: number
          production_type_key: string | null
          reject_note: string | null
          reject_reason: string | null
          request_id: string | null
          responded_at: string | null
          sent_at: string | null
          starts_at: string
          status: string
          title: string
          valid_until: string | null
          validity_days: number | null
          version: number
          viewed_at: string | null
        }
        ComputedFields: never
        Insert: {
          applied_client_bps: number
          applied_platform_bps: number
          clause?: string | null
          client_favorite_at?: string | null
          client_fee_cents: number
          client_total_cents: number
          client_user_id: string
          closed_at?: string | null
          conversation_id: string
          created_at?: string
          ends_at: string
          host_net_cents: number
          host_user_id: string
          id?: string
          kind?: string
          listing_id: string
          note?: string | null
          people?: number | null
          platform_fee_cents: number
          previous_quote_id?: string | null
          price_cents: number
          production_type_key?: string | null
          reject_note?: string | null
          reject_reason?: string | null
          request_id?: string | null
          responded_at?: string | null
          sent_at?: string | null
          starts_at: string
          status?: string
          title: string
          valid_until?: string | null
          validity_days?: number | null
          version?: number
          viewed_at?: string | null
        }
        Update: {
          applied_client_bps?: number
          applied_platform_bps?: number
          clause?: string | null
          client_favorite_at?: string | null
          client_fee_cents?: number
          client_total_cents?: number
          client_user_id?: string
          closed_at?: string | null
          conversation_id?: string
          created_at?: string
          ends_at?: string
          host_net_cents?: number
          host_user_id?: string
          id?: string
          kind?: string
          listing_id?: string
          note?: string | null
          people?: number | null
          platform_fee_cents?: number
          previous_quote_id?: string | null
          price_cents?: number
          production_type_key?: string | null
          reject_note?: string | null
          reject_reason?: string | null
          request_id?: string | null
          responded_at?: string | null
          sent_at?: string | null
          starts_at?: string
          status?: string
          title?: string
          valid_until?: string | null
          validity_days?: number | null
          version?: number
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quotes_client_user_id_fkey"
            columns: ["client_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_host_user_id_fkey"
            columns: ["host_user_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_previous_quote_id_fkey"
            columns: ["previous_quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_production_type_key_fkey"
            columns: ["production_type_key"]
            isOneToOne: false
            referencedRelation: "production_types"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "quotes_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "booking_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      stripe_events: {
        Row: {
          attempts: number
          error: string | null
          id: string
          outcome: string | null
          payload: NonNullable<Json>
          processed_at: string | null
          received_at: string
          source: string
          stripe_account_id: string | null
          type: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          error?: string | null
          id: string
          outcome?: string | null
          payload: NonNullable<Json>
          processed_at?: string | null
          received_at?: string
          source: string
          stripe_account_id?: string | null
          type: string
        }
        Update: {
          attempts?: number
          error?: string | null
          id?: string
          outcome?: string | null
          payload?: NonNullable<Json>
          processed_at?: string | null
          received_at?: string
          source?: string
          stripe_account_id?: string | null
          type?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
