import { describe, expect, it } from 'vitest';
import { SaveBomSchema, bomRequirements, costRollup, explodeBom, ProductionReportSchema, yieldReport, type BomShape } from './production';

const A = '00000000-0000-7000-8000-00000000000a';
const B = '00000000-0000-7000-8000-00000000000b';

describe('BOM requirements and explosion', () => {
  it('scales from the output quantity and grosses up line and process scrap, rounding up', () => {
    const bom: BomShape = { outputQty: '10', scrapPct: '2', lines: [{ componentId: 'clay', quantity: '135', scrapPct: '5' }, { componentId: 'glaze', quantity: '1.5' }] };
    // 100 boxes = 10× the BOM; ×1.02 process; clay ×1.05 → 135×10×1.02×1.05 = 1445.85
    expect(bomRequirements(bom, '100')).toEqual([{ componentId: 'clay', quantity: '1445.85' }, { componentId: 'glaze', quantity: '15.3' }]);
    expect(bomRequirements({ outputQty: '3', lines: [{ componentId: 'x', quantity: '1' }] }, '1')).toEqual([{ componentId: 'x', quantity: '0.333334' }]);
  });

  it('explodes multi-level BOMs to bought-in items and lists sub-assemblies deepest first', () => {
    const boms: Record<string, BomShape> = {
      kit: { outputQty: '1', lines: [{ componentId: 'tile', quantity: '4' }, { componentId: 'box', quantity: '1' }] },
      tile: { outputQty: '1', lines: [{ componentId: 'body', quantity: '1' }, { componentId: 'glaze', quantity: '0.1' }] },
      body: { outputQty: '1', lines: [{ componentId: 'clay', quantity: '3' }] },
    };
    const out = explodeBom('kit', '10', (id) => boms[id]);
    expect(out.bought).toEqual(expect.arrayContaining([
      { productId: 'clay', quantity: '120' }, { productId: 'glaze', quantity: '4' }, { productId: 'box', quantity: '10' },
    ]));
    expect(out.made).toEqual([{ productId: 'body', quantity: '40' }, { productId: 'tile', quantity: '40' }]);
  });

  it('refuses a BOM cycle instead of recursing forever', () => {
    const boms: Record<string, BomShape> = { a: { outputQty: '1', lines: [{ componentId: 'b', quantity: '1' }] }, b: { outputQty: '1', lines: [{ componentId: 'a', quantity: '1' }] } };
    expect(() => explodeBom('a', '1', (id) => boms[id])).toThrow(/cycle: a → b → a/);
  });

  it('rejects self-reference and duplicate components', () => {
    const base = { productId: A, outputQty: '1', lines: [{ componentId: B, quantity: '1' }] };
    expect(SaveBomSchema.safeParse(base).success).toBe(true);
    expect(SaveBomSchema.safeParse({ ...base, lines: [{ componentId: A, quantity: '1' }] }).success).toBe(false);
    expect(SaveBomSchema.safeParse({ ...base, lines: [{ componentId: B, quantity: '1' }, { componentId: B, quantity: '2' }] }).success).toBe(false);
  });
});

describe('production reporting', () => {
  it('computes yield against good + scrap and flags below tolerance', () => {
    expect(yieldReport('100', '96', '4')).toEqual({ yieldPct: '96.00', planAttainmentPct: '96.00', flagged: false });
    expect(yieldReport('100', '90', '10')).toMatchObject({ yieldPct: '90.00', flagged: true });
    expect(yieldReport('100', '0', '0')).toMatchObject({ yieldPct: '0.00', flagged: false });
  });

  it('spreads material and conversion cost over good output only', () => {
    expect(costRollup([{ quantity: '1445.85', unitCost: '4.20' }, { quantity: '15.3', unitCost: '180' }], '2500', '96'))
      .toEqual({ material: '8826.57', conversion: '2500.00', total: '11326.57', unitCost: '117.9851' });
    expect(costRollup([], '0', '0').unitCost).toBeNull();
  });

  it('requires a reason for scrap and some quantity', () => {
    expect(ProductionReportSchema.safeParse({ version: 1, producedQty: '0', scrapQty: '0' }).success).toBe(false);
    expect(ProductionReportSchema.safeParse({ version: 1, producedQty: '10', scrapQty: '1' }).success).toBe(false);
    expect(ProductionReportSchema.safeParse({ version: 1, producedQty: '10', scrapQty: '1', scrapReason: 'Cracked in kiln' }).success).toBe(true);
  });
});
