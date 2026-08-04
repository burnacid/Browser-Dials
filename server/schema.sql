-- Browser Dials — MySQL / MariaDB schema
-- Run with: mysql -u <user> -p <dbname> < schema.sql

SET FOREIGN_KEY_CHECKS = 0;

-- ─── API keys ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS `api_keys` (
  `id`         VARCHAR(36)  NOT NULL,
  `key_value`  VARCHAR(128) NOT NULL,
  `label`      VARCHAR(100) NOT NULL DEFAULT '',
  `created_at` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_key_value` (`key_value`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─── Users ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS `users` (
  `id`            VARCHAR(36)  NOT NULL,
  `username`      VARCHAR(100) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `is_active`     TINYINT(1)   NOT NULL DEFAULT 1,
  `is_admin`      TINYINT(1)   NOT NULL DEFAULT 0,
  `settings_json` LONGTEXT     NULL,
  `created_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_username` (`username`)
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
