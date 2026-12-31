-- Account ownership and fractional joint assets (Phases 1-2).
--
-- `owners` stores user-defined household/economic owners (e.g. Alice, Bob,
-- Trust), orthogonal to multi-user delegation (`account_delegate_grants`).
-- `account_ownerships` maps an account to one or more owners with positive
-- percentages summing to 100.0000% (enforced inside `withScopedDb` under row
-- lock); zero rows means unassigned.
--
-- Expand only: two new tables, each with its RLS policy and enable.

CREATE TABLE IF NOT EXISTS owners (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    color VARCHAR(7),
    icon VARCHAR(50),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_owners_id_user UNIQUE (id, user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_owners_user_lower_name
    ON owners (user_id, LOWER(name));

CREATE INDEX IF NOT EXISTS idx_owners_user_id
    ON owners (user_id);

DROP TRIGGER IF EXISTS update_owners_updated_at ON owners;
CREATE TRIGGER update_owners_updated_at
  BEFORE UPDATE ON owners
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP POLICY IF EXISTS owners_isolation ON owners;
CREATE POLICY owners_isolation ON owners
  USING (
    user_id = (SELECT app_current_user_id()) OR (SELECT app_bypass_rls())
  )
  WITH CHECK (
    user_id = (SELECT app_current_user_id()) OR (SELECT app_bypass_rls())
  );

ALTER TABLE owners ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS account_ownerships (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_id UUID NOT NULL,
    owner_id UUID NOT NULL,
    share_percent NUMERIC(7, 4) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_account_ownerships_share_percent
        CHECK (share_percent > 0 AND share_percent <= 100),
    CONSTRAINT uq_account_ownerships_account_owner
        UNIQUE (account_id, owner_id),
    CONSTRAINT fk_account_ownerships_account
        FOREIGN KEY (account_id, user_id)
        REFERENCES accounts (id, user_id)
        ON DELETE CASCADE,
    CONSTRAINT fk_account_ownerships_owner
        FOREIGN KEY (owner_id, user_id)
        REFERENCES owners (id, user_id)
        ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_account_ownerships_user_owner
    ON account_ownerships (user_id, owner_id);

CREATE INDEX IF NOT EXISTS idx_account_ownerships_account
    ON account_ownerships (account_id);

DROP TRIGGER IF EXISTS update_account_ownerships_updated_at ON account_ownerships;
CREATE TRIGGER update_account_ownerships_updated_at
  BEFORE UPDATE ON account_ownerships
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP POLICY IF EXISTS account_ownerships_isolation ON account_ownerships;
CREATE POLICY account_ownerships_isolation ON account_ownerships
  USING (
    user_id = (SELECT app_current_user_id()) OR (SELECT app_bypass_rls())
  )
  WITH CHECK (
    user_id = (SELECT app_current_user_id()) OR (SELECT app_bypass_rls())
  );

ALTER TABLE account_ownerships ENABLE ROW LEVEL SECURITY;
