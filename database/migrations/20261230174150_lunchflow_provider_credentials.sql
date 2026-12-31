-- Add Lunch Flow API key credentials without changing existing Enable Banking or SimpleFIN rows.
ALTER TABLE bank_sync_credentials ADD COLUMN IF NOT EXISTS api_key_enc TEXT;
ALTER TABLE bank_sync_credentials DROP CONSTRAINT IF EXISTS ck_bank_sync_credentials_provider;
ALTER TABLE bank_sync_credentials ADD CONSTRAINT ck_bank_sync_credentials_provider CHECK (provider IN ('enable_banking', 'simplefin', 'lunchflow'));
ALTER TABLE bank_sync_connections DROP CONSTRAINT IF EXISTS ck_bank_sync_connections_provider;
ALTER TABLE bank_sync_connections ADD CONSTRAINT ck_bank_sync_connections_provider CHECK (provider IN ('enable_banking', 'simplefin', 'lunchflow'));
ALTER TABLE bank_sync_credentials DROP CONSTRAINT IF EXISTS ck_bank_sync_credentials_shape;
ALTER TABLE bank_sync_credentials ADD CONSTRAINT ck_bank_sync_credentials_shape CHECK ((provider = 'enable_banking' AND application_id IS NOT NULL AND private_key_enc IS NOT NULL AND access_url_enc IS NULL AND api_key_enc IS NULL) OR (provider = 'simplefin' AND application_id IS NULL AND private_key_enc IS NULL AND access_url_enc IS NOT NULL AND api_key_enc IS NULL) OR (provider = 'lunchflow' AND application_id IS NULL AND private_key_enc IS NULL AND access_url_enc IS NULL AND api_key_enc IS NOT NULL));
