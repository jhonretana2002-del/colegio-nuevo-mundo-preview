CREATE TABLE IF NOT EXISTS admin_recovery_codes (
  user_id CHAR(36) NOT NULL,
  slot TINYINT UNSIGNED NOT NULL,
  code_hash BINARY(32) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (user_id, slot),
  CONSTRAINT fk_recovery_user FOREIGN KEY (user_id) REFERENCES admin_users(id) ON DELETE CASCADE,
  CONSTRAINT ck_recovery_slot CHECK (slot IN (1, 2))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
