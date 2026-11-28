-- Browser Dials — MySQL / MariaDB schema
-- Run with: mysql -u <user> -p <dbname> < schema.sql

SET FOREIGN_KEY_CHECKS = 0;

-- ─── Users ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS `users` (
  `id`            VARCHAR(36)  NOT NULL,
  `username`      VARCHAR(100) NOT NULL,
  `email`         VARCHAR(255) NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `totp_secret`   VARCHAR(64)  NULL,
  `totp_enabled`  TINYINT(1)   NOT NULL DEFAULT 0,
  `totp_last_step` BIGINT      NULL,
  `is_active`     TINYINT(1)   NOT NULL DEFAULT 1,
  `is_admin`      TINYINT(1)   NOT NULL DEFAULT 0,
  `settings_json` LONGTEXT     NULL,
  `created_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_username` (`username`),
  UNIQUE KEY `uq_users_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Profiles ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS `profiles` (
  `id`         VARCHAR(36)  NOT NULL,
  `user_id`    VARCHAR(36)  NOT NULL,
  `name`       VARCHAR(100) NOT NULL,
  `position`   INT          NOT NULL DEFAULT 0,
  `properties_json` LONGTEXT NULL,
  `created_at` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_profiles_user` (`user_id`),
  KEY `idx_profiles_user_position` (`user_id`, `position`, `created_at`),
  CONSTRAINT `fk_profiles_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Server settings (single row) ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS `server_settings` (
  `id`                    TINYINT(1)  NOT NULL DEFAULT 1,
  `registration_enabled`  TINYINT(1)  NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT IGNORE INTO `server_settings` (`id`, `registration_enabled`) VALUES (1, 1);

-- ─── Sessions ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS `sessions` (
  `id`           VARCHAR(36) NOT NULL,
  `user_id`      VARCHAR(36) NOT NULL,
  `token_hash`   CHAR(64)    NOT NULL,
  `created_at`   DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at`   DATETIME    NOT NULL,
  `last_used_at` DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `revoked_at`   DATETIME    NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_sessions_token_hash` (`token_hash`),
  KEY `idx_sessions_user_id` (`user_id`),
  CONSTRAINT `fk_sessions_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Password reset tokens ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS `password_reset_tokens` (
  `id`         VARCHAR(36) NOT NULL,
  `user_id`    VARCHAR(36) NOT NULL,
  `token_hash` CHAR(64)    NOT NULL,
  `created_at` DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at` DATETIME    NOT NULL,
  `used_at`    DATETIME    NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_reset_token_hash` (`token_hash`),
  KEY `idx_reset_user_id` (`user_id`),
  CONSTRAINT `fk_reset_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── MFA recovery codes (one-time, hashed) ───────────────────────────────────
CREATE TABLE IF NOT EXISTS `mfa_recovery_codes` (
  `id`         VARCHAR(36) NOT NULL,
  `user_id`    VARCHAR(36) NOT NULL,
  `code_hash`  CHAR(64)    NOT NULL,
  `created_at` DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `used_at`    DATETIME    NULL,
  PRIMARY KEY (`id`),
  KEY `idx_recovery_user_hash` (`user_id`, `code_hash`),
  CONSTRAINT `fk_recovery_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Passkeys (WebAuthn credentials) ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS `webauthn_credentials` (
  `id`            VARCHAR(36)  NOT NULL,
  `user_id`       VARCHAR(36)  NOT NULL,
  `credential_id` VARCHAR(512) NOT NULL,
  `public_key`    TEXT         NOT NULL,
  `counter`       BIGINT       NOT NULL DEFAULT 0,
  `transports`    VARCHAR(255) NULL,
  `name`          VARCHAR(100) NOT NULL DEFAULT 'Passkey',
  `created_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_used_at`  DATETIME     NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_webauthn_credential_id` (`credential_id`),
  KEY `idx_webauthn_user` (`user_id`),
  CONSTRAINT `fk_webauthn_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Short-lived auth challenges (MFA tickets, passkey ceremonies, hand-off) ─
CREATE TABLE IF NOT EXISTS `auth_challenges` (
  `id`         VARCHAR(36)  NOT NULL,
  `kind`       VARCHAR(32)  NOT NULL,
  `user_id`    VARCHAR(36)  NULL,
  `token_hash` CHAR(64)     NOT NULL,
  `challenge`  VARCHAR(255) NULL,
  `data`       VARCHAR(255) NULL,
  `attempts`   INT          NOT NULL DEFAULT 0,
  `created_at` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at` DATETIME     NOT NULL,
  `used_at`    DATETIME     NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_auth_challenges_token_hash` (`token_hash`),
  KEY `idx_auth_challenges_expires` (`expires_at`),
  CONSTRAINT `fk_auth_challenges_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Dials ────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS `dials` (
  `id`         VARCHAR(36)  NOT NULL,
  `profile_id` VARCHAR(36)  NOT NULL,
  `title`      VARCHAR(200) NOT NULL DEFAULT '',
  `url`        VARCHAR(2048) NOT NULL,
  `position`   INT           NOT NULL DEFAULT 0,
  `icon_path`  VARCHAR(512)  NULL,
  `settings_json` LONGTEXT   NULL,
  `created_at` DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_dials_profile_position` (`profile_id`, `position`, `created_at`),
  CONSTRAINT `fk_dials_profile`
    FOREIGN KEY (`profile_id`) REFERENCES `profiles` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET FOREIGN_KEY_CHECKS = 1;
