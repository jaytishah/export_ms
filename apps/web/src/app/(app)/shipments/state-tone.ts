import type { ShipmentState } from '@jahaaz/shared';

export const STATE_TONE: Record<ShipmentState, 'neutral' | 'teal' | 'ok' | 'warn'> = {
  planned: 'neutral', booked: 'teal', ready: 'teal', stuffed: 'teal', in_transit: 'teal', arrived: 'warn', delivered: 'ok', closed: 'ok',
};
