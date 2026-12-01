import { describe, expect, it } from 'vitest';
import { ShipmentBookingSchema, iso6346CheckDigit, isContainerNumber, portCharges, shipmentState } from './shipping';

describe('container numbers', () => {
  it('computes the ISO 6346 check digit', () => {
    expect(iso6346CheckDigit('CSQU305438')).toBe(3); // CSQU 305438 3
    expect(iso6346CheckDigit('BICU123456')).toBe(5); // BIC's own example
    expect(isContainerNumber('csqu 305438-3')).toBe(true);
    expect(isContainerNumber('CSQU3054384')).toBe(false);
    expect(isContainerNumber('CSQX3054383')).toBe(false);
  });
});

describe('shipment state', () => {
  it('moves to the furthest milestone reached, whatever order they were entered in', () => {
    expect(shipmentState([], false)).toBe('planned');
    expect(shipmentState([], true)).toBe('booked');
    expect(shipmentState(['departed', 'stuffed', 'gate_in'], true)).toBe('in_transit');
    expect(shipmentState(['empty_returned'], true)).toBe('delivered');
  });
});

describe('booking validation', () => {
  it('normalises container numbers and rejects bad dates and duplicates', () => {
    const ok = ShipmentBookingSchema.parse({ version: 1, mode: 'sea_fcl', etd: '2026-12-10', eta: '2027-01-02', containers: [{ number: 'csqu 305438 3', type: '20GP' }] });
    expect(ok.containers[0]!.number).toBe('CSQU3054383');
    expect(ShipmentBookingSchema.safeParse({ version: 1, mode: 'sea_fcl', etd: '2026-12-10', eta: '2026-12-01' }).success).toBe(false);
    expect(ShipmentBookingSchema.safeParse({ version: 1, mode: 'sea_fcl', containers: [{ number: 'CSQU3054383', type: '20GP' }, { number: 'CSQU3054383', type: '20GP' }] }).success).toBe(false);
  });
});

describe('demurrage and detention', () => {
  const free = { demurrage: 5, detention: 7 };
  const rate = { demurrage: '1500', detention: '800' };
  it('charges days beyond free time per container', () => {
    // discharged 1st, gate-out 8th = 8 days, 3 over free; returned 20th = 13 days, 6 over free
    expect(portCharges({ discharged: '2026-12-01', gateOut: '2026-12-08', emptyReturned: '2026-12-20' }, '2026-12-25', free, rate, 2))
      .toEqual({ demurrageDays: 3, detentionDays: 6, demurrageInr: '9000.00', detentionInr: '9600.00', running: false });
  });
  it('keeps counting to today while the container is still out', () => {
    expect(portCharges({ discharged: '2026-12-01' }, '2026-12-04', free, rate, 1)).toMatchObject({ demurrageDays: 0, running: true });
    expect(portCharges({ discharged: '2026-12-01' }, '2026-12-10', free, rate, 1)).toMatchObject({ demurrageDays: 5, demurrageInr: '7500.00' });
    expect(portCharges({}, '2026-12-10', free, rate, 1)).toBeNull();
  });
});
