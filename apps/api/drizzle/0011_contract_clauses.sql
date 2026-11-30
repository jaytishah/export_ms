-- Standard contract clauses as platform reference data (tenant_id NULL), for databases seeded before they existed.
INSERT INTO "mdm"."term" ("id", "tenant_id", "kind", "code", "name", "printed_text")
SELECT gen_random_uuid(), NULL, 'clause', v.code, v.name, v.printed_text
FROM (VALUES
  ('LAW-ARB-IN', 'Governing law and arbitration', 'This contract is governed by the laws of India. Any dispute that the parties cannot settle within 30 days shall be finally resolved by arbitration under the Arbitration and Conciliation Act, 1996, seated in the city of the seller, in English. (Sample wording: have counsel review before use.)'),
  ('FORCE-MAJ', 'Force majeure', 'Neither party is liable for delay or failure caused by events beyond its reasonable control, including natural disasters, war, epidemics, strikes, port closure or government action, provided it notifies the other party in writing within 7 days and resumes performance as soon as practicable. (Sample wording: have counsel review before use.)'),
  ('QUALITY-CLAIM', 'Quality claims', 'Claims for quality or quantity must be made in writing within 30 days of arrival of goods at the port of discharge, with a survey report from an independent surveyor. Claims are limited to the invoice value of the affected goods. (Sample wording: have counsel review before use.)'),
  ('INSPECTION', 'Inspection', 'Goods may be inspected before shipment by the buyer or its nominated agency at the buyer’s cost. The seller will give at least 5 working days’ notice of readiness. Shipment proceeds if the buyer does not inspect within 7 days of notice. (Sample wording: have counsel review before use.)'),
  ('DOCUMENTS', 'Documents', 'The seller will provide commercial invoice, packing list, bill of lading and certificate of origin, and any other documents agreed in writing, within 7 days of shipment. (Sample wording: have counsel review before use.)')
) AS v(code, name, printed_text)
WHERE NOT EXISTS (SELECT 1 FROM "mdm"."term" t WHERE t.tenant_id IS NULL AND t.kind = 'clause' AND t.code = v.code);
