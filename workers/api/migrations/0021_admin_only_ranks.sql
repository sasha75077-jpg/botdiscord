-- Ранги выше рекрутера выдаёт только администратор (роль в Discord),
-- а не «недостижимое» число контрактов.
ALTER TABLE rank_requirements_main ADD COLUMN admin_only INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rank_requirements_alt ADD COLUMN admin_only INTEGER NOT NULL DEFAULT 0;

UPDATE rank_requirements_main
   SET admin_only = 1, family_contracts = 0
 WHERE family_contracts > 1000000;

UPDATE rank_requirements_alt
   SET admin_only = 1, family_contracts = 0, tuning_contracts = 0
 WHERE family_contracts > 1000000 OR tuning_contracts > 1000000;
