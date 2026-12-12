BEGIN;
ALTER TABLE "PushToken" ADD COLUMN "endpointHash" TEXT;
-- Legacy tokens can be malformed. Quarantine ambiguous ownership instead of guessing.
DO $$
DECLARE r RECORD; ep TEXT;
BEGIN
  FOR r IN SELECT id, token FROM "PushToken" WHERE platform='web' LOOP
    BEGIN
      ep := r.token::jsonb->>'endpoint';
    EXCEPTION WHEN data_exception THEN ep := NULL;
    END;
    UPDATE "PushToken" SET "endpointHash" = encode(sha256(convert_to(ep, 'UTF8')), 'hex')
      WHERE id=r.id;
  END LOOP;
END $$;
UPDATE "PushToken" SET "disabledAt"=now(), "endpointHash"=NULL
WHERE platform='web' AND ("endpointHash" IS NULL OR "endpointHash" IN
  (SELECT "endpointHash" FROM "PushToken" GROUP BY 1 HAVING count(*) > 1));
CREATE UNIQUE INDEX "PushToken_endpointHash_key" ON "PushToken"("endpointHash");
COMMIT;
